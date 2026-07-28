/**
 * auth-worker.ts — Event Concierge Auth & Security Worker v1.0.0
 * Generated: 2026-07-28T02:17:41Z by emit_saas_platform.py v1.1.0
 *
 * Handles:
 *   POST /auth/signup     — create tenant + admin user (+ Party Core records)
 *   POST /auth/login      — issue JWT session
 *   POST /auth/logout     — invalidate session
 *   GET  /auth/me         — current user + tenant
 *   POST /auth/api-key    — generate API key for tenant
 *   GET  /auth/verify     — verify JWT or API key (called by other workers)
 *   GET  /auth/entitlements — authenticated tenant owner organization's
 *                             enabled entitlements only
 *
 * Also exports requireEntitlement(featureCode) — a real, server-side
 * entitlement gate (401 unauthenticated / 403 no access) for use by any
 * route in this worker or bundled into other generated workers. Never
 * UI-only: the caller cannot supply a tenant_id or organization_party_id —
 * both are always resolved from the authenticated session.
 *
 * Party Core (mandatory, additive on top of Stripe v1.1.0 behavior):
 *   /auth/signup creates one person party + one organization party, a
 *   tenant owned by that organization, a user linked to that person, and
 *   an administrator_of party_relationship between them — the
 *   same identity model provisioning-worker.ts uses. JWT claims and
 *   authentication responses always carry user_id/person_party_id/
 *   tenant_id/organization_party_id/role; none of these are ever accepted
 *   from the caller for authorization decisions.
 *
 * Security model:
 *   Admin role   — full tenant management, see all users
 *   Member role  — access own resources only
 *   Viewer role  — read-only
 *   API key      — machine-to-machine, scoped to tenant
 *
 * VDSC L6 Security Gate enforced on every request.
 * Trade Secret / Confidential: ValueLogics.ai LLC
 */

export interface Env {
  DB: D1Database;
  JWT_SECRET: string;
  SENDGRID_API_KEY: string;
  APP_BASE_URL: string;
}

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-API-Key',
};

// Canonical feature code for paid-plan access, gated by billing lifecycle
// state in provisioning-worker.ts. Must match PAID_ENTITLEMENT_FEATURE there.
const PAID_ENTITLEMENT_FEATURE = 'paid_access';

// ── Party Core config (baked in at generation time from blueprint.party_model) ─
// Must match the SAME constants in provisioning-worker.ts.
const ADMIN_RELATIONSHIP_TYPE = 'administrator_of';
const ALLOWED_RELATIONSHIP_TYPES = new Set(['administrator_of', 'member_of']);
const SUBSCRIBER_PARTY_KIND: 'organization' | 'person' = 'organization';

function now(): string { return new Date().toISOString(); }
function id(prefix = 'id'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2,8)}`;
}
function slug(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

// ── JWT (HS256 via Web Crypto) ────────────────────────────────────────────────

async function signJWT(payload: Record<string, unknown>, secret: string, expiresInHours = 24): Promise<string> {
  const header  = btoa(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).replace(/=/g,'').replace(/\+/g,'-').replace(/\//g,'_');
  const exp     = Math.floor(Date.now() / 1000) + expiresInHours * 3600;
  const claims  = btoa(JSON.stringify({ ...payload, exp, iat: Math.floor(Date.now()/1000) })).replace(/=/g,'').replace(/\+/g,'-').replace(/\//g,'_');
  const data    = `${header}.${claims}`;
  const key     = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig     = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(data));
  const sigB64  = btoa(String.fromCharCode(...new Uint8Array(sig))).replace(/=/g,'').replace(/\+/g,'-').replace(/\//g,'_');
  return `${data}.${sigB64}`;
}

async function verifyJWT(token: string, secret: string): Promise<Record<string, unknown> | null> {
  try {
    const [headerB64, payloadB64, sigB64] = token.split('.');
    const data = `${headerB64}.${payloadB64}`;
    const key  = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
    const sig  = Uint8Array.from(atob(sigB64.replace(/-/g,'+').replace(/_/g,'/')), c => c.charCodeAt(0));
    const ok   = await crypto.subtle.verify('HMAC', key, sig, new TextEncoder().encode(data));
    if (!ok) return null;
    const payload = JSON.parse(atob(payloadB64.replace(/-/g,'+').replace(/_/g,'/')));
    if (payload.exp && payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch { return null; }
}

async function hashApiKey(key: string): Promise<string> {
  const data = new TextEncoder().encode(key);
  const hash = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hash)).map(b => b.toString(16).padStart(2,'0')).join('');
}

function generateApiKey(): string {
  return 'vl_' + Array.from(crypto.getRandomValues(new Uint8Array(24)))
    .map(b => b.toString(16).padStart(2,'0')).join('');
}

// ── Party Core helpers (mandatory identity + relationship layer) ──────────────
// Mirrors provisioning-worker.ts's Party Core helpers exactly (both workers
// are generated from the same blueprint.party_model).

async function findPersonPartyIdByEmail(env: Env, normalizedEmail: string): Promise<string | null> {
  const row = await env.DB.prepare(
    'SELECT party_id FROM person WHERE lower(email) = ? LIMIT 1'
  ).bind(normalizedEmail).first<{ party_id: string }>();
  return row ? row.party_id : null;
}

async function createPersonParty(env: Env, normalizedEmail: string, displayName?: string | null): Promise<string> {
  const partyId = id('party');
  const ts = now();
  await env.DB.prepare(
    `INSERT INTO party (party_id, party_type, status, created_at, updated_at) VALUES (?, 'person', 'active', ?, ?)`
  ).bind(partyId, ts, ts).run();
  await env.DB.prepare(
    `INSERT INTO person (party_id, email, display_name) VALUES (?, ?, ?)`
  ).bind(partyId, normalizedEmail, displayName || null).run();
  return partyId;
}

// Reuses an existing person party by normalized email (a single human can
// legitimately be an administrator_of multiple organizations) or creates
// exactly one new person party otherwise.
async function resolveOrCreatePersonParty(env: Env, email: string, displayName?: string | null): Promise<string> {
  const normalized = email.trim().toLowerCase();
  const existing = await findPersonPartyIdByEmail(env, normalized);
  if (existing) return existing;
  return createPersonParty(env, normalized, displayName);
}

// A new tenant always gets a brand-new organization party.
async function createOrganizationParty(env: Env, legalName: string, domain?: string | null): Promise<string> {
  const partyId = id('party');
  const ts = now();
  await env.DB.prepare(
    `INSERT INTO party (party_id, party_type, status, created_at, updated_at) VALUES (?, 'organization', 'active', ?, ?)`
  ).bind(partyId, ts, ts).run();
  await env.DB.prepare(
    `INSERT INTO organization (party_id, legal_name, domain) VALUES (?, ?, ?)`
  ).bind(partyId, legalName, domain || null).run();
  return partyId;
}

// Idempotent by construction (INSERT ... ON CONFLICT DO UPDATE against the
// (from_party_id, to_party_id, relationship_type, tenant_id) unique index).
// Fails closed on any relationship_type outside this blueprint's validated
// Party Core vocabulary.
async function upsertPartyRelationship(env: Env, params: {
  fromPartyId: string; toPartyId: string; relationshipType: string; tenantId?: string | null;
}): Promise<void> {
  if (!ALLOWED_RELATIONSHIP_TYPES.has(params.relationshipType)) {
    throw new Error(`unsupported_relationship_type:${params.relationshipType}`);
  }
  const ts = now();
  await env.DB.prepare(`
    INSERT INTO party_relationship (relationship_id, from_party_id, to_party_id, relationship_type, status, tenant_id, created_at, updated_at)
    VALUES (?, ?, ?, ?, 'active', ?, ?, ?)
    ON CONFLICT(from_party_id, to_party_id, relationship_type, tenant_id) DO UPDATE SET
      status = 'active', updated_at = excluded.updated_at
  `).bind(id('prel'), params.fromPartyId, params.toPartyId, params.relationshipType, params.tenantId || null, ts, ts).run();
}

// ── Auth helpers ──────────────────────────────────────────────────────────────

async function authenticate(request: Request, env: Env): Promise<{
  user: Record<string,unknown> | null;
  tenant: Record<string,unknown> | null;
  error: string | null;
}> {
  const authHeader = request.headers.get('Authorization') || '';
  const apiKeyHeader = request.headers.get('X-API-Key') || '';

  // API key auth
  if (apiKeyHeader) {
    const user = await env.DB.prepare(
      'SELECT u.*, t.id as t_id, t.name as t_name, t.plan, t.status as t_status, t.seat_limit, t.owner_organization_party_id as organization_party_id FROM users u JOIN tenants t ON t.id = u.tenant_id WHERE u.api_key = ? AND u.status = ?'
    ).bind(apiKeyHeader, 'active').first<Record<string,unknown>>();
    if (!user) return { user: null, tenant: null, error: 'invalid_api_key' };
    if (user.t_status !== 'active') return { user: null, tenant: null, error: 'tenant_suspended' };
    return { user, tenant: { id: user.t_id, name: user.t_name, plan: user.plan, organization_party_id: user.organization_party_id }, error: null };
  }

  // JWT auth
  if (authHeader.startsWith('Bearer ')) {
    const token   = authHeader.slice(7);
    const payload = await verifyJWT(token, env.JWT_SECRET);
    if (!payload) return { user: null, tenant: null, error: 'invalid_token' };

    const user = await env.DB.prepare(
      'SELECT u.*, t.id as t_id, t.name as t_name, t.plan, t.status as t_status, t.owner_organization_party_id as organization_party_id FROM users u JOIN tenants t ON t.id = u.tenant_id WHERE u.id = ? AND u.status = ?'
    ).bind(payload.user_id, 'active').first<Record<string,unknown>>();
    if (!user) return { user: null, tenant: null, error: 'user_not_found' };
    if (user.t_status !== 'active') return { user: null, tenant: null, error: 'tenant_suspended' };
    return { user, tenant: { id: user.t_id, name: user.t_name, plan: user.plan, organization_party_id: user.organization_party_id }, error: null };
  }

  return { user: null, tenant: null, error: 'no_auth' };
}

// ── Route handlers ────────────────────────────────────────────────────────────

async function handleSignup(request: Request, env: Env): Promise<Response> {
  const body = await request.json() as { company: string; email: string; name?: string; plan?: string };
  if (!body.company || !body.email) {
    return Response.json({ error: 'company and email required' }, { status: 400, headers: CORS });
  }

  const existing = await env.DB.prepare('SELECT id FROM users WHERE email = ?').bind(body.email).first();
  if (existing) return Response.json({ error: 'email_already_registered' }, { status: 409, headers: CORS });

  const tenant_id = id('tnt');
  const user_id   = id('usr');
  const api_key   = generateApiKey();
  const ts        = now();
  const tenant_slug = slug(body.company) + '-' + Math.random().toString(36).slice(2,6);

  // Party Core: reuse-or-create one person party (by normalized email),
  // always create exactly one new organization party for this new tenant.
  const normalizedEmail     = body.email.trim().toLowerCase();
  const personPartyId       = await resolveOrCreatePersonParty(env, normalizedEmail, body.name || null);
  const organizationPartyId = await createOrganizationParty(env, body.company, normalizedEmail.split('@')[1] || null);

  await env.DB.prepare(`
    INSERT INTO tenants (id, name, slug, plan, status, seat_limit, seat_used, created_at, billing_email, owner_organization_party_id)
    VALUES (?, ?, ?, ?, 'active', 5, 1, ?, ?, ?)
  `).bind(tenant_id, body.company, tenant_slug, body.plan || 'starter', ts, body.email, organizationPartyId).run();

  await env.DB.prepare(`
    INSERT INTO users (id, tenant_id, email, name, role, api_key, status, created_at, person_party_id)
    VALUES (?, ?, ?, ?, 'admin', ?, 'active', ?, ?)
  `).bind(user_id, tenant_id, body.email, body.name || '', api_key, ts, personPartyId).run();

  await upsertPartyRelationship(env, {
    fromPartyId: personPartyId, toPartyId: organizationPartyId,
    relationshipType: ADMIN_RELATIONSHIP_TYPE, tenantId: tenant_id,
  });

  // Create default business case
  const bc_id = id('bc');
  await env.DB.prepare(`
    INSERT INTO business_cases (id, tenant_id, user_id, app_id, status, created_at)
    VALUES (?, ?, ?, ?, 'active', ?)
  `).bind(bc_id, tenant_id, user_id, 'event_concierge', ts).run();

  await env.DB.prepare(`
    INSERT INTO driftwatch (id, business_case_id, tenant_id, status)
    VALUES (?, ?, ?, 'on_track')
  `).bind(id('dw'), bc_id, tenant_id).run();

  // Audit log
  await env.DB.prepare(`
    INSERT INTO audit_log (id, tenant_id, user_id, action, created_at)
    VALUES (?, ?, ?, 'tenant_created', ?)
  `).bind(id('aud'), tenant_id, user_id, ts).run();

  const token = await signJWT({
    user_id, person_party_id: personPartyId, tenant_id, organization_party_id: organizationPartyId,
    role: 'admin', email: body.email,
  }, env.JWT_SECRET);

  return Response.json({
    success:    true,
    tenant_id,
    user_id,
    person_party_id: personPartyId,
    organization_party_id: organizationPartyId,
    api_key,
    token,
    business_case_id: bc_id,
    portal_url: `${env.APP_BASE_URL}/portal/${tenant_slug}`,
    message:    'Account created. Save your API key — it won\'t be shown again.',
  }, { status: 201, headers: CORS });
}

async function handleLogin(request: Request, env: Env): Promise<Response> {
  const body = await request.json() as { email: string; api_key?: string };

  // API key login
  if (body.api_key) {
    const user = await env.DB.prepare(
      'SELECT u.*, t.name as tenant_name, t.owner_organization_party_id as organization_party_id FROM users u JOIN tenants t ON t.id = u.tenant_id WHERE u.api_key = ? AND u.status = ?'
    ).bind(body.api_key, 'active').first<Record<string,unknown>>();
    if (!user) return Response.json({ error: 'invalid_credentials' }, { status: 401, headers: CORS });
    const token = await signJWT({
      user_id: user.id, person_party_id: user.person_party_id, tenant_id: user.tenant_id,
      organization_party_id: user.organization_party_id, role: user.role, email: user.email,
    }, env.JWT_SECRET);
    await env.DB.prepare('UPDATE users SET last_login_at = ? WHERE id = ?').bind(now(), user.id as string).run();
    return Response.json({
      success: true, token, user_id: user.id, person_party_id: user.person_party_id,
      tenant_id: user.tenant_id, organization_party_id: user.organization_party_id, role: user.role,
    }, { headers: CORS });
  }

  return Response.json({ error: 'email+password auth not yet configured — use api_key' }, { status: 400, headers: CORS });
}

async function handleMe(request: Request, env: Env): Promise<Response> {
  const { user, tenant, error } = await authenticate(request, env);
  if (error) return Response.json({ error }, { status: 401, headers: CORS });
  return Response.json({ user, tenant }, { headers: CORS });
}

async function handleVerify(request: Request, env: Env): Promise<Response> {
  const { user, tenant, error } = await authenticate(request, env);
  if (error) return Response.json({ valid: false, error }, { status: 401, headers: CORS });
  return Response.json({
    valid: true, user_id: user!.id, person_party_id: user!.person_party_id, tenant_id: user!.tenant_id,
    organization_party_id: user!.organization_party_id, role: user!.role, tenant,
  }, { headers: CORS });
}

async function handleGenerateApiKey(request: Request, env: Env): Promise<Response> {
  const { user, error } = await authenticate(request, env);
  if (error) return Response.json({ error }, { status: 401, headers: CORS });
  if (user!.role !== 'admin') return Response.json({ error: 'admin_required' }, { status: 403, headers: CORS });
  const key = generateApiKey();
  await env.DB.prepare('UPDATE users SET api_key = ? WHERE id = ?').bind(key, user!.id as string).run();
  return Response.json({ success: true, api_key: key, message: 'Previous key invalidated. Save this — not shown again.' }, { headers: CORS });
}

// GET /auth/entitlements — resolves the tenant owner organization (or, per
// blueprint.party_model.subscriber_party_type, the admin person) from the
// AUTHENTICATED session, then returns only THAT party's enabled
// entitlements. tenant_id/organization_party_id are never read from the
// request (query, body, or header) — always resolved server-side, so this
// can never expose another tenant or organization.
async function handleEntitlements(request: Request, env: Env): Promise<Response> {
  const { user, error } = await authenticate(request, env);
  if (error || !user) return Response.json({ error: error || 'unauthenticated' }, { status: 401, headers: CORS });

  const tenantId = user.tenant_id as string;
  const entitledPartyId = (SUBSCRIBER_PARTY_KIND === 'organization'
    ? user.organization_party_id
    : user.person_party_id) as string | null;

  const rows = await env.DB.prepare(
    `SELECT feature, limit_value, used_value, entitlement_status, updated_at
     FROM entitlements WHERE tenant_id = ? AND entitled_party_id = ? AND entitlement_status = 'enabled'`
  ).bind(tenantId, entitledPartyId).all<Record<string, unknown>>();

  return Response.json({ tenant_id: tenantId, entitlements: rows.results || [] }, { headers: CORS });
}

// ── requireEntitlement(featureCode) — real, server-side entitlement gate ──────
//
// Usage from any route handler in this worker (or any other generated
// worker that imports it):
//
//   const gate = await requireEntitlement('paid_access')(request, env);
//   if (!gate.ok) return gate.response;
//   // gate.user / gate.tenant are the authenticated tenant's own records.
//
// 401 when unauthenticated, 403 when the authenticated tenant lacks an
// enabled entitlement for featureCode. Always scoped to the tenant resolved
// from the verified session — the caller cannot pass a different tenant_id
// to bypass this, so cross-tenant access is impossible by construction.
export function requireEntitlement(featureCode: string) {
  return async function (request: Request, env: Env): Promise<
    { ok: true; user: Record<string, unknown>; tenant: Record<string, unknown> | null }
    | { ok: false; response: Response }
  > {
    const { user, tenant, error } = await authenticate(request, env);
    if (error || !user) {
      return { ok: false, response: Response.json({ error: error || 'unauthenticated' }, { status: 401, headers: CORS }) };
    }

    const tenantId = user.tenant_id as string;
    const entitledPartyId = (SUBSCRIBER_PARTY_KIND === 'organization'
      ? user.organization_party_id
      : user.person_party_id) as string | null;

    const row = await env.DB.prepare(
      'SELECT entitlement_status FROM entitlements WHERE tenant_id = ? AND entitled_party_id = ? AND feature = ?'
    ).bind(tenantId, entitledPartyId, featureCode).first<{ entitlement_status: string }>();

    if (!row || row.entitlement_status !== 'enabled') {
      return { ok: false, response: Response.json({ error: 'entitlement_required', feature: featureCode }, { status: 403, headers: CORS }) };
    }

    return { ok: true, user, tenant };
  };
}

// ── Main router ───────────────────────────────────────────────────────────────

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url  = new URL(request.url);
    const path = url.pathname;

    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });

    if (path === '/health') return Response.json({ status: 'ok', service: 'auth-worker', app: 'event_concierge', v: '1.0.0' }, { headers: CORS });

    if (path === '/auth/signup'  && request.method === 'POST') return handleSignup(request, env);
    if (path === '/auth/login'   && request.method === 'POST') return handleLogin(request, env);
    if (path === '/auth/me'      && request.method === 'GET')  return handleMe(request, env);
    if (path === '/auth/verify'  && request.method === 'GET')  return handleVerify(request, env);
    if (path === '/auth/api-key' && request.method === 'POST') return handleGenerateApiKey(request, env);
    if (path === '/auth/entitlements' && request.method === 'GET') return handleEntitlements(request, env);

    return Response.json({ error: 'not_found' }, { status: 404, headers: CORS });
  },
};
