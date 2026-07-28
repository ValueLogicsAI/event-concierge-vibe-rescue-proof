/**
 * provisioning-worker.ts — Event Concierge Customer Provisioning + Billing Lifecycle v1.1.0
 * Generated: 2026-07-28T02:17:41Z by emit_saas_platform.py v1.1.0
 *
 * Handles:
 *   POST /provision/stripe-webhook   — Stripe checkout + subscription lifecycle
 *   POST /provision/warriorplus      — WarriorPlus IPN
 *   POST /provision/manual           — Manual provisioning (admin)
 *
 * Party Core (mandatory, additive on top of Stripe v1.1.0 behavior):
 *   Every tenant is owned by exactly one organization party
 *   (tenants.owner_organization_party_id). Every user maps to exactly one
 *   person party (users.person_party_id). Tenant admins get an
 *   administrator_of party_relationship from person → organization.
 *   subscription_account/entitlements are attributed to the resolved
 *   subscriber party (organization) via subscriber_party_id /
 *   entitled_party_id. Party resolution never duplicates a party/user/tenant/
 *   relationship/subscription/entitlement on a retried webhook.
 *
 * Stripe webhook processing:
 *   1. Verify Stripe-Signature (HMAC-SHA256 over "{timestamp}.{body}").
 *   2. Hash the raw body; insert a billing_event_log row keyed by the
 *      Stripe event.id BEFORE any mutation — a retried delivery of the same
 *      event.id is caught here and short-circuits with
 *      { received: true, duplicate: true } (HTTP 200), never re-running
 *      provisioning or entitlement logic.
 *   3. Resolve the tenant by provider_customer_id, then
 *      provider_subscription_id, then normalized purchaser email (only when
 *      no provider mapping exists yet) — never creates a second tenant for
 *      an already-provisioned purchaser.
 *   4. Apply the documented billing-status → entitlement policy. Unknown
 *      event types are recorded/acknowledged with HTTP 200 and perform no
 *      tenant or entitlement mutation.
 *
 * Trade Secret / Confidential: ValueLogics.ai LLC
 */

export interface Env {
  DB: D1Database;
  STRIPE_WEBHOOK_SECRET: string;
  SENDGRID_API_KEY: string;
  JWT_SECRET: string;
  APP_BASE_URL: string;
  AUTH_WORKER_URL: string;
}

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type, Stripe-Signature' };

const PLANS: Record<string, { name: string; seats: number; agents: number; price: number }> = {
    'starter': { name: 'Starter', seats: 3, agents: 3, price: 97 },
  'pro': { name: 'Pro', seats: 10, agents: 10, price: 297 },
  'agency': { name: 'Agency', seats: 50, agents: 50, price: 997 },
};

// Canonical feature code for paid-plan access. Must match auth-worker.ts.
const PAID_ENTITLEMENT_FEATURE = 'paid_access';

// ── Party Core config (baked in at generation time from blueprint.party_model) ─
// Must match the SAME constants in auth-worker.ts — both workers are
// generated from the same blueprint, so they always agree.

// The relationship_type automatically created between a tenant's admin user
// (person party) and the tenant's owner organization party.
const ADMIN_RELATIONSHIP_TYPE = 'administrator_of';

// The full validated relationship-type vocabulary for this blueprint (core:
// just {default_relationship, admin_relationship}; extended: the
// configured list). upsertPartyRelationship() fails closed on anything else
// — this generator never auto-creates a 'delegates_entitlement_to' (or any
// other) relationship; only ADMIN_RELATIONSHIP_TYPE is ever created
// automatically. Delegation, if the deployed app wants it, must be an
// explicit, separate action outside this automatic provisioning flow.
const ALLOWED_RELATIONSHIP_TYPES = new Set(['administrator_of', 'member_of']);

// Whether the subscriber/entitled party is the tenant's owner organization
// or the admin user's person party (blueprint.party_model.subscriber_party_type).
const SUBSCRIBER_PARTY_KIND: 'organization' | 'person' = 'organization';

// Stripe billing statuses that enable the paid entitlement.
const ENABLING_BILLING_STATUSES = new Set(['active', 'trialing']);
// Statuses that disable the paid entitlement outright.
const DISABLING_BILLING_STATUSES = new Set(['unpaid', 'canceled', 'incomplete_expired', 'deleted']);
// past_due is intentionally in neither set: it records billing risk without
// silently granting new access or silently revoking existing access.

function id(prefix = 'id'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2,8)}`;
}
function slug(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}
function now(): string { return new Date().toISOString(); }
function generateApiKey(): string {
  return 'vl_' + Array.from(crypto.getRandomValues(new Uint8Array(24))).map(b => b.toString(16).padStart(2,'0')).join('');
}

async function sha256Hex(data: string): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(data));
  return Array.from(new Uint8Array(hash)).map(b => b.toString(16).padStart(2,'0')).join('');
}

function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function sanitizeErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  return raw.replace(/sk_[a-zA-Z0-9_]+/g, '[redacted]').replace(/whsec_[a-zA-Z0-9_]+/g, '[redacted]').slice(0, 500);
}

// ── Party Core helpers (mandatory identity + relationship layer) ──────────────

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
// legitimately be an administrator_of multiple organizations — this is what
// makes that possible) or creates exactly one new person party otherwise.
async function resolveOrCreatePersonParty(env: Env, email: string, displayName?: string | null): Promise<string> {
  const normalized = email.trim().toLowerCase();
  const existing = await findPersonPartyIdByEmail(env, normalized);
  if (existing) return existing;
  return createPersonParty(env, normalized, displayName);
}

// A new tenant always gets a brand-new organization party — organizations
// are never reused across tenants (tenant identity IS the reuse boundary;
// see resolveTenantId()'s provider_customer_id/provider_subscription_id/
// email resolution order in the Stripe webhook section below).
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
// (from_party_id, to_party_id, relationship_type, tenant_id) unique index) —
// a retried webhook can call this any number of times without ever
// duplicating a relationship row. Fails closed on any relationship_type
// outside this blueprint's validated Party Core vocabulary.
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

// Resolves the party that subscription_account/entitlements are attributed
// to for a given (already-provisioned) tenant, per blueprint.party_model.
// subscriber_party_type — the tenant's owner organization party, or (if
// configured) its admin user's person party. Works uniformly for both a
// brand-new tenant and an already-existing one being re-mutated by a later
// Stripe lifecycle event.
async function resolveSubscriberPartyId(env: Env, tenantId: string): Promise<string | null> {
  if (SUBSCRIBER_PARTY_KIND === 'organization') {
    const row = await env.DB.prepare(
      'SELECT owner_organization_party_id FROM tenants WHERE id = ?'
    ).bind(tenantId).first<{ owner_organization_party_id: string | null }>();
    return row ? row.owner_organization_party_id : null;
  }
  const row = await env.DB.prepare(
    `SELECT person_party_id FROM users WHERE tenant_id = ? AND role = 'admin' ORDER BY created_at ASC LIMIT 1`
  ).bind(tenantId).first<{ person_party_id: string | null }>();
  return row ? row.person_party_id : null;
}

// ── Core provision function (provider-agnostic: Stripe / WarriorPlus / manual) ─

async function provisionTenant(env: Env, params: {
  company: string;
  email: string;
  name?: string;
  plan: string;
  source: string;
  transaction_id?: string;
}): Promise<{
  tenant_id: string; user_id: string; api_key: string; portal_url: string; bc_id: string;
  organization_party_id: string; person_party_id: string;
}> {

  // Idempotency check
  if (params.transaction_id) {
    const existing = await env.DB.prepare(
      'SELECT t.id as tenant_id FROM tenants t JOIN users u ON u.tenant_id = t.id WHERE u.email = ? LIMIT 1'
    ).bind(params.email).first<{ tenant_id: string }>();
    if (existing) throw new Error('already_provisioned');
  }

  const plan      = PLANS[params.plan] || PLANS.starter;
  const tenant_id = id('tnt');
  const user_id   = id('usr');
  const api_key   = generateApiKey();
  const bc_id     = id('bc');
  const ts        = now();
  const t_slug    = slug(params.company) + '-' + Math.random().toString(36).slice(2,6);

  // Party Core: reuse-or-create one person party (by normalized email —
  // the same human may already administer a different organization), then
  // always create exactly one new organization party for this new tenant.
  const normalizedEmail    = params.email.trim().toLowerCase();
  const personPartyId      = await resolveOrCreatePersonParty(env, normalizedEmail, params.name || null);
  const organizationPartyId = await createOrganizationParty(env, params.company, normalizedEmail.split('@')[1] || null);

  await env.DB.prepare(`
    INSERT INTO tenants (id, name, slug, plan, status, seat_limit, seat_used, created_at, billing_email, owner_organization_party_id)
    VALUES (?, ?, ?, ?, 'active', ?, 1, ?, ?, ?)
  `).bind(tenant_id, params.company, t_slug, params.plan, plan.seats, ts, params.email, organizationPartyId).run();

  await env.DB.prepare(`
    INSERT INTO users (id, tenant_id, email, name, role, api_key, status, created_at, person_party_id)
    VALUES (?, ?, ?, ?, 'admin', ?, 'active', ?, ?)
  `).bind(user_id, tenant_id, params.email, params.name || params.company, api_key, ts, personPartyId).run();

  // The admin user's person party is always related to the tenant's owner
  // organization via ADMIN_RELATIONSHIP_TYPE — idempotent, so a retried
  // webhook never creates a duplicate relationship row.
  await upsertPartyRelationship(env, {
    fromPartyId: personPartyId, toPartyId: organizationPartyId,
    relationshipType: ADMIN_RELATIONSHIP_TYPE, tenantId: tenant_id,
  });

  await env.DB.prepare(`
    INSERT INTO business_cases (id, tenant_id, user_id, app_id, status, created_at)
    VALUES (?, ?, ?, 'event_concierge', 'active', ?)
  `).bind(bc_id, tenant_id, user_id, ts).run();

  await env.DB.prepare(`
    INSERT INTO driftwatch (id, business_case_id, tenant_id, status)
    VALUES (?, ?, ?, 'on_track')
  `).bind(id('dw'), bc_id, tenant_id).run();

  // Entitlements are owned by the resolved subscriber party (organization or
  // person, per blueprint.party_model.subscriber_party_type).
  const entitledPartyId = await resolveSubscriberPartyId(env, tenant_id);

  // Entitlements — paid_access starts enabled: provisionTenant only ever
  // runs after a completed purchase/admin action on every lane (Stripe
  // checkout completed, WarriorPlus active/completed sale, manual admin
  // grant). Stripe subscription lifecycle events reconcile paid_access
  // afterward via applyEntitlementPolicy().
  for (const [feature, limit] of [['agents', plan.agents], ['seats', plan.seats], ['api_calls', -1], [PAID_ENTITLEMENT_FEATURE, -1]] as [string,number][]) {
    await env.DB.prepare(`
      INSERT INTO entitlements (id, tenant_id, feature, limit_value, used_value, entitlement_status, entitled_party_id, created_at, updated_at)
      VALUES (?, ?, ?, ?, 0, 'enabled', ?, ?, ?)
    `).bind(id('ent'), tenant_id, feature, limit, entitledPartyId, ts, ts).run();
  }

  await env.DB.prepare(`
    INSERT INTO audit_log (id, tenant_id, user_id, action, resource_type, resource_id, payload, created_at)
    VALUES (?, ?, ?, 'tenant_provisioned', 'tenant', ?, ?, ?)
  `).bind(id('aud'), tenant_id, user_id, tenant_id, JSON.stringify({ source: params.source, plan: params.plan }), ts).run();

  const portal_url = `${env.APP_BASE_URL}/portal/${t_slug}`;

  // Delivery email — best-effort; a SendGrid outage must never fail
  // provisioning or turn into a Stripe webhook retry storm.
  try {
    await sendDeliveryEmail(env, {
      email:      params.email,
      name:       params.name || params.company,
      company:    params.company,
      plan:       plan.name,
      api_key,
      portal_url,
      bc_id,
      app_name:   'Event Concierge',
    });
  } catch { /* delivery email is best-effort; provisioning already succeeded */ }

  return { tenant_id, user_id, api_key, portal_url, bc_id, organization_party_id: organizationPartyId, person_party_id: personPartyId };
}

// ── Delivery email ────────────────────────────────────────────────────────────

async function sendDeliveryEmail(env: Env, p: {
  email: string; name: string; company: string; plan: string;
  api_key: string; portal_url: string; bc_id: string; app_name: string;
}): Promise<void> {
  const html = `<!DOCTYPE html>
<html><body style="font-family:Inter,sans-serif;max-width:600px;margin:0 auto;padding:32px;color:#0c1a2a">
  <div style="background:#0c1a2a;padding:24px;border-radius:8px 8px 0 0;border-bottom:3px solid #c4952d">
    <span style="font-size:20px;font-weight:700;color:#fff">Value Logics</span>
    <span style="font-size:20px;font-weight:700;color:#c4952d">.ai</span>
  </div>
  <div style="background:#fff;border:1px solid #e6ecf2;border-top:none;padding:32px;border-radius:0 0 8px 8px">
    <h1 style="font-size:20px">Your ${p.app_name} platform is live</h1>
    <p style="color:#556a82">Hi ${p.name}, your ${p.plan} account for ${p.company} is ready.</p>
    <div style="background:#f4f6f9;border-radius:8px;padding:20px;margin:20px 0">
      <div style="font-size:11px;font-weight:700;text-transform:uppercase;color:#c4952d;margin-bottom:8px">YOUR API KEY</div>
      <code style="display:block;background:#0c1a2a;color:#a3e635;padding:12px;border-radius:6px;font-size:12px;word-break:break-all">${p.api_key}</code>
      <p style="font-size:11px;color:#8d9db0;margin-top:8px">Save this — it won't be shown again.</p>
    </div>
    <a href="${p.portal_url}" style="display:block;padding:14px;background:#0c1a2a;color:#fff;text-decoration:none;border-radius:8px;font-weight:700;text-align:center;margin-bottom:12px">Open Your Portal →</a>
    <p style="font-size:11px;color:#8d9db0">ROI tracking starts automatically. You'll receive monthly check-in emails.</p>
  </div>
  <p style="font-size:10px;color:#8d9db0;text-align:center;margin-top:16px">ValueLogics.ai LLC · Lake Worth Beach, FL · as@valuelogics.ai</p>
</body></html>`;

  await fetch('https://api.sendgrid.com/v3/mail/send', {
    method:  'POST',
    headers: { 'Authorization': `Bearer ${env.SENDGRID_API_KEY}`, 'Content-Type': 'application/json' },
    body:    JSON.stringify({
      personalizations: [{ to: [{ email: p.email, name: p.name }] }],
      from:    { email: 'as@valuelogics.ai', name: 'Value Logics' },
      subject: `Your ${p.app_name} platform is live — ${p.plan} plan`,
      content: [{ type: 'text/html', value: html }],
    }),
  });
}

// ── Tenant resolution (idempotent reuse across retries) ───────────────────────

async function resolveTenantId(env: Env, params: {
  customerId?: string | null;
  subscriptionId?: string | null;
  email?: string | null;
}): Promise<string | null> {
  if (params.customerId) {
    const row = await env.DB.prepare(
      'SELECT tenant_id FROM subscription_account WHERE provider_customer_id = ?'
    ).bind(params.customerId).first<{ tenant_id: string }>();
    if (row) return row.tenant_id;
  }
  if (params.subscriptionId) {
    const row = await env.DB.prepare(
      'SELECT tenant_id FROM subscription_account WHERE provider_subscription_id = ?'
    ).bind(params.subscriptionId).first<{ tenant_id: string }>();
    if (row) return row.tenant_id;
  }
  if (params.email) {
    const normalized = params.email.trim().toLowerCase();
    const row = await env.DB.prepare(
      'SELECT tenant_id FROM users WHERE lower(email) = ? LIMIT 1'
    ).bind(normalized).first<{ tenant_id: string }>();
    if (row) return row.tenant_id;
  }
  return null;
}

async function upsertSubscriptionAccount(env: Env, tenantId: string, params: {
  customerId?: string | null;
  subscriptionId?: string | null;
  planCode?: string | null;
  billingStatus: string;
  currentPeriodEnd?: string | null;
  cancelAtPeriodEnd?: boolean;
  subscriberPartyId?: string | null;
  provider?: string;
}): Promise<void> {
  const ts = now();
  const provider = params.provider || 'stripe';
  await env.DB.prepare(`
    INSERT INTO subscription_account (
      id, tenant_id, provider, provider_customer_id, provider_subscription_id,
      plan_code, billing_status, current_period_end, cancel_at_period_end, subscriber_party_id, created_at, updated_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(tenant_id) DO UPDATE SET
      provider_customer_id     = COALESCE(excluded.provider_customer_id, subscription_account.provider_customer_id),
      provider_subscription_id = COALESCE(excluded.provider_subscription_id, subscription_account.provider_subscription_id),
      plan_code                = COALESCE(excluded.plan_code, subscription_account.plan_code),
      billing_status            = excluded.billing_status,
      current_period_end       = COALESCE(excluded.current_period_end, subscription_account.current_period_end),
      cancel_at_period_end     = excluded.cancel_at_period_end,
      subscriber_party_id      = COALESCE(excluded.subscriber_party_id, subscription_account.subscriber_party_id),
      updated_at                = excluded.updated_at
  `).bind(
    id('sub'), tenantId, provider, params.customerId || null, params.subscriptionId || null, params.planCode || null,
    params.billingStatus, params.currentPeriodEnd || null, params.cancelAtPeriodEnd ? 1 : 0, params.subscriberPartyId || null, ts, ts,
  ).run();
}

async function setEntitlementStatus(env: Env, tenantId: string, status: 'enabled' | 'disabled', source: { subscriptionId?: string | null; entitledPartyId?: string | null }): Promise<void> {
  const ts = now();
  await env.DB.prepare(`
    INSERT INTO entitlements (
      id, tenant_id, feature, limit_value, used_value, entitlement_status,
      source_provider, source_subscription_id, entitled_party_id, created_at, updated_at
    )
    VALUES (?, ?, ?, -1, 0, ?, 'stripe', ?, ?, ?, ?)
    ON CONFLICT(tenant_id, feature) DO UPDATE SET
      entitlement_status     = excluded.entitlement_status,
      source_provider        = excluded.source_provider,
      source_subscription_id = excluded.source_subscription_id,
      entitled_party_id      = COALESCE(excluded.entitled_party_id, entitlements.entitled_party_id),
      updated_at              = excluded.updated_at
  `).bind(id('ent'), tenantId, PAID_ENTITLEMENT_FEATURE, status, source.subscriptionId || null, source.entitledPartyId || null, ts, ts).run();
}

// Applies the documented billing-status → entitlement policy to exactly ONE
// tenant (the one resolved by the caller) — never touches any other tenant.
async function applyEntitlementPolicy(env: Env, tenantId: string, billingStatus: string, source: { subscriptionId?: string | null; entitledPartyId?: string | null }): Promise<void> {
  if (ENABLING_BILLING_STATUSES.has(billingStatus)) {
    await setEntitlementStatus(env, tenantId, 'enabled', source);
    return;
  }
  if (DISABLING_BILLING_STATUSES.has(billingStatus)) {
    await setEntitlementStatus(env, tenantId, 'disabled', source);
    return;
  }
  // past_due (or any other transitional status): billing_status is recorded
  // by the caller via upsertSubscriptionAccount(); entitlement rows are
  // deliberately left untouched — no silent grant, no silent revoke.
}

// ── Billing event ledger (Stripe event.id idempotency) ────────────────────────

async function recordBillingEventIfNew(env: Env, params: {
  providerEventId: string;
  eventType: string;
  payloadHash: string;
}): Promise<{ duplicate: boolean }> {
  const existing = await env.DB.prepare(
    'SELECT id FROM billing_event_log WHERE provider_event_id = ?'
  ).bind(params.providerEventId).first();
  if (existing) return { duplicate: true };

  try {
    await env.DB.prepare(`
      INSERT INTO billing_event_log (id, provider, provider_event_id, event_type, payload_hash, processing_status, created_at)
      VALUES (?, 'stripe', ?, ?, ?, 'received', ?)
    `).bind(id('bevt'), params.providerEventId, params.eventType, params.payloadHash, now()).run();
    return { duplicate: false };
  } catch {
    // UNIQUE(provider_event_id) violation — a concurrent retry already
    // inserted this event. Treat as duplicate, never as a processing error.
    return { duplicate: true };
  }
}

async function markBillingEventProcessed(env: Env, providerEventId: string, resolved: {
  tenantId: string | null; customerId: string | null; subscriptionId: string | null;
}): Promise<void> {
  await env.DB.prepare(`
    UPDATE billing_event_log
    SET processing_status = 'processed', processed_at = ?, tenant_id = ?, provider_customer_id = ?, provider_subscription_id = ?
    WHERE provider_event_id = ?
  `).bind(now(), resolved.tenantId, resolved.customerId, resolved.subscriptionId, providerEventId).run();
}

async function markBillingEventFailed(env: Env, providerEventId: string, message: string): Promise<void> {
  await env.DB.prepare(`
    UPDATE billing_event_log SET processing_status = 'failed', processed_at = ?, error_message = ? WHERE provider_event_id = ?
  `).bind(now(), message, providerEventId).run();
}

// ── Stripe signature verification ──────────────────────────────────────────────

async function verifyStripeSignature(body: string, signatureHeader: string, secret: string): Promise<boolean> {
  if (!signatureHeader || !secret) return false;
  const parts = Object.fromEntries(signatureHeader.split(',').map(p => p.split('=')));
  if (!parts.t || !parts.v1) return false;
  const payload = `${parts.t}.${body}`;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payload));
  const computed = Array.from(new Uint8Array(sig)).map(b => b.toString(16).padStart(2,'0')).join('');
  return timingSafeEqualHex(computed, parts.v1);
}

// ── Stripe lifecycle event handlers ────────────────────────────────────────────
// Each handler resolves at most ONE tenant and mutates only that tenant's
// subscription_account/entitlements rows.

type StripeEventOutcome = {
  tenantId: string | null;
  customerId: string | null;
  subscriptionId: string | null;
  response: Record<string, unknown>;
};

function extractId(value: unknown): string | null {
  if (typeof value === 'string') return value;
  if (value && typeof value === 'object' && 'id' in (value as Record<string, unknown>)) {
    const inner = (value as Record<string, unknown>).id;
    return typeof inner === 'string' ? inner : null;
  }
  return null;
}

async function handleCheckoutSessionCompleted(env: Env, session: any): Promise<StripeEventOutcome> {
  const metadata       = session.metadata || {};
  const email          = (session.customer_details?.email || metadata.email || '').trim();
  const customerId     = extractId(session.customer);
  const subscriptionId = extractId(session.subscription);
  const plan           = metadata.plan || 'starter';
  const company        = metadata.company || (email ? email.split('@')[1] : null) || 'My Company';

  if (!email) throw new Error('checkout_session_missing_email');

  // Reuse policy: provider_customer_id, then provider_subscription_id, then
  // normalized email — only when no provider mapping exists yet. Never
  // creates a second tenant/user for an already-provisioned purchaser.
  const existingTenantId = await resolveTenantId(env, { customerId, subscriptionId, email });

  let tenantId: string;
  let response: Record<string, unknown>;

  if (existingTenantId) {
    tenantId = existingTenantId;
    response = { tenant_id: tenantId, reused: true };
  } else {
    const result = await provisionTenant(env, { company, email, name: metadata.name, plan, source: 'stripe' });
    tenantId = result.tenant_id;
    response = { ...result, reused: false };
  }

  const subscriberPartyId = await resolveSubscriberPartyId(env, tenantId);
  await upsertSubscriptionAccount(env, tenantId, { customerId, subscriptionId, planCode: plan, billingStatus: 'active', subscriberPartyId });
  await applyEntitlementPolicy(env, tenantId, 'active', { subscriptionId, entitledPartyId: subscriberPartyId });

  return { tenantId, customerId, subscriptionId, response };
}

async function handleSubscriptionUpsert(env: Env, subscription: any): Promise<StripeEventOutcome> {
  const customerId       = extractId(subscription.customer);
  const subscriptionId   = subscription.id || null;
  const status           = subscription.status || 'active';
  const currentPeriodEnd = typeof subscription.current_period_end === 'number'
    ? new Date(subscription.current_period_end * 1000).toISOString()
    : null;
  const cancelAtPeriodEnd = !!subscription.cancel_at_period_end;
  const planCode = subscription.items?.data?.[0]?.price?.lookup_key
    || subscription.items?.data?.[0]?.plan?.id
    || null;

  const tenantId = await resolveTenantId(env, { customerId, subscriptionId });
  if (!tenantId) {
    return { tenantId: null, customerId, subscriptionId, response: { acknowledged: true, tenant_resolved: false } };
  }

  const subscriberPartyId = await resolveSubscriberPartyId(env, tenantId);
  await upsertSubscriptionAccount(env, tenantId, { customerId, subscriptionId, planCode, billingStatus: status, currentPeriodEnd, cancelAtPeriodEnd, subscriberPartyId });
  await applyEntitlementPolicy(env, tenantId, status, { subscriptionId, entitledPartyId: subscriberPartyId });

  return { tenantId, customerId, subscriptionId, response: { tenant_id: tenantId, billing_status: status } };
}

async function handleSubscriptionDeleted(env: Env, subscription: any): Promise<StripeEventOutcome> {
  const customerId     = extractId(subscription.customer);
  const subscriptionId = subscription.id || null;

  const tenantId = await resolveTenantId(env, { customerId, subscriptionId });
  if (!tenantId) {
    return { tenantId: null, customerId, subscriptionId, response: { acknowledged: true, tenant_resolved: false } };
  }

  const subscriberPartyId = await resolveSubscriberPartyId(env, tenantId);
  await upsertSubscriptionAccount(env, tenantId, { customerId, subscriptionId, billingStatus: 'canceled', subscriberPartyId });
  await applyEntitlementPolicy(env, tenantId, 'canceled', { subscriptionId, entitledPartyId: subscriberPartyId });

  return { tenantId, customerId, subscriptionId, response: { tenant_id: tenantId, billing_status: 'canceled' } };
}

async function handleInvoicePaid(env: Env, invoice: any): Promise<StripeEventOutcome> {
  const customerId     = extractId(invoice.customer);
  const subscriptionId = extractId(invoice.subscription);

  const tenantId = await resolveTenantId(env, { customerId, subscriptionId });
  if (!tenantId) {
    return { tenantId: null, customerId, subscriptionId, response: { acknowledged: true, tenant_resolved: false } };
  }

  const subscriberPartyId = await resolveSubscriberPartyId(env, tenantId);
  await upsertSubscriptionAccount(env, tenantId, { customerId, subscriptionId, billingStatus: 'active', subscriberPartyId });
  await applyEntitlementPolicy(env, tenantId, 'active', { subscriptionId, entitledPartyId: subscriberPartyId });

  return { tenantId, customerId, subscriptionId, response: { tenant_id: tenantId, billing_status: 'active' } };
}

async function handleInvoicePaymentFailed(env: Env, invoice: any): Promise<StripeEventOutcome> {
  const customerId     = extractId(invoice.customer);
  const subscriptionId = extractId(invoice.subscription);

  const tenantId = await resolveTenantId(env, { customerId, subscriptionId });
  if (!tenantId) {
    return { tenantId: null, customerId, subscriptionId, response: { acknowledged: true, tenant_resolved: false } };
  }

  // Records billing risk via subscription_account.billing_status only —
  // applyEntitlementPolicy('past_due') deliberately never mutates entitlements.
  const subscriberPartyId = await resolveSubscriberPartyId(env, tenantId);
  await upsertSubscriptionAccount(env, tenantId, { customerId, subscriptionId, billingStatus: 'past_due', subscriberPartyId });
  await applyEntitlementPolicy(env, tenantId, 'past_due', { subscriptionId, entitledPartyId: subscriberPartyId });

  return { tenantId, customerId, subscriptionId, response: { tenant_id: tenantId, billing_status: 'past_due' } };
}

async function handleChargeRefunded(env: Env, charge: any): Promise<StripeEventOutcome> {
  const customerId = extractId(charge.customer);

  const tenantId = await resolveTenantId(env, { customerId });
  if (!tenantId) {
    return { tenantId: null, customerId, subscriptionId: null, response: { acknowledged: true, tenant_resolved: false } };
  }

  const amount         = typeof charge.amount === 'number' ? charge.amount : 0;
  const amountRefunded = typeof charge.amount_refunded === 'number' ? charge.amount_refunded : 0;
  const isFullRefund   = amount > 0 && amountRefunded >= amount;

  // Isolated to this ONE resolved tenant. Partial refunds are recorded in
  // billing_event_log only and do not change entitlement state.
  if (isFullRefund) {
    const subscriberPartyId = await resolveSubscriberPartyId(env, tenantId);
    await applyEntitlementPolicy(env, tenantId, 'canceled', { subscriptionId: null, entitledPartyId: subscriberPartyId });
  }

  return { tenantId, customerId, subscriptionId: null, response: { tenant_id: tenantId, full_refund: isFullRefund } };
}

async function processStripeEvent(env: Env, event: any): Promise<StripeEventOutcome> {
  switch (event.type) {
    case 'checkout.session.completed':
      return handleCheckoutSessionCompleted(env, event.data.object);
    case 'customer.subscription.created':
    case 'customer.subscription.updated':
      return handleSubscriptionUpsert(env, event.data.object);
    case 'customer.subscription.deleted':
      return handleSubscriptionDeleted(env, event.data.object);
    case 'invoice.paid':
      return handleInvoicePaid(env, event.data.object);
    case 'invoice.payment_failed':
      return handleInvoicePaymentFailed(env, event.data.object);
    case 'charge.refunded':
      return handleChargeRefunded(env, event.data.object);
    default:
      // Unknown/unsupported event type: recorded in billing_event_log by the
      // caller, safely acknowledged, no tenant or entitlement mutation.
      return { tenantId: null, customerId: null, subscriptionId: null, response: { acknowledged: true, handled: false } };
  }
}

// ── Stripe webhook entrypoint ───────────────────────────────────────────────────

async function handleStripeWebhook(request: Request, env: Env): Promise<Response> {
  const rawBody   = await request.text();
  const signature = request.headers.get('Stripe-Signature') || '';

  const signatureValid = await verifyStripeSignature(rawBody, signature, env.STRIPE_WEBHOOK_SECRET);
  if (!signatureValid) {
    return Response.json({ error: 'invalid_signature' }, { status: 401, headers: CORS });
  }

  let event: any;
  try {
    event = JSON.parse(rawBody);
  } catch {
    return Response.json({ error: 'invalid_payload' }, { status: 400, headers: CORS });
  }

  const eventId   = event?.id;
  const eventType = event?.type;
  if (!eventId || !eventType) {
    return Response.json({ error: 'malformed_event' }, { status: 400, headers: CORS });
  }

  const payloadHash = await sha256Hex(rawBody);

  // Insert-before-mutate idempotency gate: a retried delivery of the SAME
  // event.id is caught here and never reaches provisioning/entitlement logic
  // again, even if the first attempt already failed.
  const dedupe = await recordBillingEventIfNew(env, { providerEventId: eventId, eventType, payloadHash });
  if (dedupe.duplicate) {
    return Response.json({ received: true, duplicate: true }, { status: 200, headers: CORS });
  }

  try {
    const outcome = await processStripeEvent(env, event);
    await markBillingEventProcessed(env, eventId, outcome);
    return Response.json({ received: true, ...outcome.response }, { status: 200, headers: CORS });
  } catch (err) {
    await markBillingEventFailed(env, eventId, sanitizeErrorMessage(err));
    // Non-2xx so Stripe retries a genuine processing failure — failure
    // details are recorded (sanitized) without exposing secrets.
    return Response.json({ received: true, error: 'processing_failed' }, { status: 500, headers: CORS });
  }
}

// ── WarriorPlus IPN ───────────────────────────────────────────────────────────

async function handleWarriorPlusIPN(request: Request, env: Env): Promise<Response> {
  const body     = await request.text();
  const params   = new URLSearchParams(body);
  const email    = params.get('customer_email') || '';
  const name     = params.get('customer_name')  || '';
  const txn_id   = params.get('transaction_id') || '';
  const product  = params.get('product_id')     || 'starter';
  const status   = params.get('sale_status')    || '';

  if (status !== 'active' && status !== 'completed') {
    return Response.json({ skipped: true, status });
  }

  const plan = product.includes('agency') ? 'agency' : product.includes('pro') ? 'pro' : 'starter';
  const company = name || email.split('@')[1] || 'My Company';

  try {
    const result = await provisionTenant(env, { company, email, name, plan, source: 'warriorplus', transaction_id: txn_id });
    return Response.json({ success: true, ...result });
  } catch(err) {
    if (String(err).includes('already_provisioned')) return Response.json({ success: true, message: 'already_provisioned' });
    return Response.json({ error: String(err) }, { status: 500 });
  }
}

// ── Manual provisioning (admin) ───────────────────────────────────────────────

async function handleManualProvision(request: Request, env: Env): Promise<Response> {
  const authHeader = request.headers.get('Authorization') || '';
  if (!authHeader.startsWith('Bearer ')) return Response.json({ error: 'admin_auth_required' }, { status: 401 });

  const body = await request.json() as { company: string; email: string; name?: string; plan?: string };
  if (!body.company || !body.email) return Response.json({ error: 'company and email required' }, { status: 400 });

  const result = await provisionTenant(env, { ...body, plan: body.plan || 'starter', source: 'manual' });

  // Manual signup also gets a subscription_account (provider: 'manual', no
  // Stripe customer/subscription ids) so it participates in the same
  // entitlement/subscriber-party model as Stripe-provisioned tenants.
  const subscriberPartyId = await resolveSubscriberPartyId(env, result.tenant_id);
  await upsertSubscriptionAccount(env, result.tenant_id, {
    billingStatus: 'active', planCode: body.plan || 'starter', subscriberPartyId, provider: 'manual',
  });

  return Response.json({ success: true, ...result }, { status: 201 });
}

// ── Main router ───────────────────────────────────────────────────────────────

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url  = new URL(request.url);
    const path = url.pathname;

    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    if (path === '/health') return Response.json({ status: 'ok', service: 'provisioning-worker', app: 'event_concierge', v: '1.0.0' }, { headers: CORS });

    if (path === '/provision/stripe-webhook'   && request.method === 'POST') return handleStripeWebhook(request, env);
    if (path === '/provision/warriorplus'      && request.method === 'POST') return handleWarriorPlusIPN(request, env);
    if (path === '/provision/manual'           && request.method === 'POST') return handleManualProvision(request, env);

    return Response.json({ error: 'not_found' }, { status: 404, headers: CORS });
  },
};
