-- ValueLogics Production SaaS Platform — D1 Schema
-- App: Event Concierge (event_concierge)
-- Generated: 2026-07-28T02:17:41Z by emit_saas_platform.py v1.1.0
-- Trade Secret / Confidential: ValueLogics.ai LLC

-- ── Party Core (canonical identity + relationships — always emitted) ─────────
--
-- Mandatory, provider/tenant-agnostic identity layer. tenants.owner_organization_
-- party_id, users.person_party_id, subscription_account.subscriber_party_id, and
-- entitlements.entitled_party_id all reference this layer. relationship_type is
-- constrained to this blueprint's validated Party Core vocabulary
-- (['administrator_of', 'member_of']); an "extended" profile widens that list,
-- never a hand-edit of this file.

CREATE TABLE IF NOT EXISTS party (
  party_id TEXT PRIMARY KEY,
  party_type TEXT NOT NULL CHECK (party_type IN ('person','organization')),
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL,
  updated_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_party_type ON party(party_type);
CREATE INDEX IF NOT EXISTS idx_party_status ON party(status);

CREATE TABLE IF NOT EXISTS person (
  party_id TEXT PRIMARY KEY REFERENCES party(party_id),
  email TEXT,
  display_name TEXT
);
CREATE INDEX IF NOT EXISTS idx_person_email ON person(email);

CREATE TABLE IF NOT EXISTS organization (
  party_id TEXT PRIMARY KEY REFERENCES party(party_id),
  legal_name TEXT NOT NULL,
  domain TEXT
);
CREATE INDEX IF NOT EXISTS idx_organization_domain ON organization(domain);

CREATE TABLE IF NOT EXISTS party_relationship (
  relationship_id TEXT PRIMARY KEY,
  from_party_id TEXT NOT NULL REFERENCES party(party_id),
  to_party_id TEXT NOT NULL REFERENCES party(party_id),
  relationship_type TEXT NOT NULL CHECK (relationship_type IN ('administrator_of', 'member_of')),
  status TEXT NOT NULL DEFAULT 'active',
  tenant_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_party_relationship ON party_relationship(from_party_id, to_party_id, relationship_type, tenant_id);
CREATE INDEX IF NOT EXISTS idx_party_relationship_from ON party_relationship(from_party_id);
CREATE INDEX IF NOT EXISTS idx_party_relationship_to ON party_relationship(to_party_id);
CREATE INDEX IF NOT EXISTS idx_party_relationship_type ON party_relationship(relationship_type);
CREATE INDEX IF NOT EXISTS idx_party_relationship_tenant ON party_relationship(tenant_id);

-- ── Core multi-tenant tables ──────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS tenants (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT UNIQUE NOT NULL,
  plan TEXT DEFAULT 'starter',
  status TEXT DEFAULT 'active',
  stripe_customer_id TEXT,
  stripe_subscription_id TEXT,
  seat_limit INTEGER DEFAULT 5,
  seat_used INTEGER DEFAULT 0,
  created_at TEXT NOT NULL,
  trial_ends_at TEXT,
  billing_email TEXT,
  owner_organization_party_id TEXT REFERENCES party(party_id)
);
CREATE INDEX IF NOT EXISTS idx_tenants_owner_org_party ON tenants(owner_organization_party_id);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  email TEXT NOT NULL,
  name TEXT,
  role TEXT DEFAULT 'member',     -- admin | member | viewer
  api_key TEXT UNIQUE,
  jwt_secret TEXT,
  status TEXT DEFAULT 'active',
  created_at TEXT NOT NULL,
  last_login_at TEXT,
  person_party_id TEXT REFERENCES party(party_id)
);
CREATE INDEX IF NOT EXISTS idx_users_tenant ON users(tenant_id);
CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);
CREATE INDEX IF NOT EXISTS idx_users_api_key ON users(api_key);
CREATE INDEX IF NOT EXISTS idx_users_person_party ON users(person_party_id);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  tenant_id TEXT NOT NULL,
  token_hash TEXT UNIQUE NOT NULL,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  ip TEXT,
  user_agent TEXT
);
CREATE INDEX IF NOT EXISTS idx_sessions_token ON sessions(token_hash);

CREATE TABLE IF NOT EXISTS entitlements (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  feature TEXT NOT NULL,
  limit_value INTEGER DEFAULT -1,   -- -1 = unlimited
  used_value INTEGER DEFAULT 0,
  reset_at TEXT,
  entitlement_status TEXT NOT NULL DEFAULT 'enabled',   -- enabled | disabled
  source_provider TEXT,                                 -- e.g. 'stripe'
  source_subscription_id TEXT,
  entitled_party_id TEXT REFERENCES party(party_id),    -- Party Core: the party this entitlement is owned by
  created_at TEXT NOT NULL,
  updated_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_entitlements_tenant ON entitlements(tenant_id);
CREATE INDEX IF NOT EXISTS idx_entitlements_tenant_feature ON entitlements(tenant_id, feature);
CREATE INDEX IF NOT EXISTS idx_entitlements_status ON entitlements(entitlement_status);
CREATE INDEX IF NOT EXISTS idx_entitlements_entitled_party ON entitlements(entitled_party_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_entitlements_tenant_feature ON entitlements(tenant_id, feature);

-- ── Billing (Stripe) — canonical event ledger + subscription state ───────────

CREATE TABLE IF NOT EXISTS billing_event_log (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL,                    -- 'stripe'
  provider_event_id TEXT NOT NULL UNIQUE,    -- Stripe event.id — idempotency key
  event_type TEXT NOT NULL,
  tenant_id TEXT,
  provider_customer_id TEXT,
  provider_subscription_id TEXT,
  payload_hash TEXT,
  processing_status TEXT NOT NULL,           -- received | processed | failed
  error_message TEXT,
  created_at TEXT NOT NULL,
  processed_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_billing_event_provider_event ON billing_event_log(provider_event_id);
CREATE INDEX IF NOT EXISTS idx_billing_event_tenant ON billing_event_log(tenant_id);
CREATE INDEX IF NOT EXISTS idx_billing_event_customer ON billing_event_log(provider_customer_id);
CREATE INDEX IF NOT EXISTS idx_billing_event_subscription ON billing_event_log(provider_subscription_id);
CREATE INDEX IF NOT EXISTS idx_billing_event_status ON billing_event_log(processing_status);

CREATE TABLE IF NOT EXISTS subscription_account (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL UNIQUE REFERENCES tenants(id),
  provider TEXT NOT NULL,                    -- 'stripe'
  provider_customer_id TEXT,
  provider_subscription_id TEXT,
  plan_code TEXT,
  billing_status TEXT NOT NULL,              -- active|trialing|past_due|unpaid|canceled|incomplete_expired
  current_period_end TEXT,
  cancel_at_period_end INTEGER DEFAULT 0,
  subscriber_party_id TEXT REFERENCES party(party_id),  -- Party Core: the party this subscription belongs to
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_subscription_account_tenant ON subscription_account(tenant_id);
CREATE INDEX IF NOT EXISTS idx_subscription_account_customer ON subscription_account(provider_customer_id);
CREATE INDEX IF NOT EXISTS idx_subscription_account_subscription ON subscription_account(provider_subscription_id);
CREATE INDEX IF NOT EXISTS idx_subscription_account_status ON subscription_account(billing_status);
CREATE INDEX IF NOT EXISTS idx_subscription_account_subscriber_party ON subscription_account(subscriber_party_id);

CREATE TABLE IF NOT EXISTS audit_log (
  id TEXT PRIMARY KEY,
  tenant_id TEXT,
  user_id TEXT,
  action TEXT NOT NULL,
  resource_type TEXT,
  resource_id TEXT,
  payload TEXT,
  ip TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audit_tenant ON audit_log(tenant_id);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_log(created_at DESC);

-- ── ROI / Measurement tables ──────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS business_cases (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  user_id TEXT,
  app_id TEXT DEFAULT 'event_concierge',
  status TEXT DEFAULT 'active',
  baseline_value REAL,
  projected_value REAL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_bc_tenant ON business_cases(tenant_id);

CREATE TABLE IF NOT EXISTS actual_measures (
  id TEXT PRIMARY KEY,
  business_case_id TEXT NOT NULL REFERENCES business_cases(id),
  tenant_id TEXT NOT NULL,
  period_number INTEGER,
  actual_value REAL,
  notes TEXT,
  sha256_hash TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_am_bc ON actual_measures(business_case_id);

CREATE TABLE IF NOT EXISTS driftwatch (
  id TEXT PRIMARY KEY,
  business_case_id TEXT NOT NULL REFERENCES business_cases(id),
  tenant_id TEXT NOT NULL,
  status TEXT DEFAULT 'on_track',
  last_checked_at TEXT,
  on_track_threshold REAL DEFAULT 0.95,
  at_risk_threshold REAL DEFAULT 0.70
);

-- ── Agent execution log ───────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS agent_executions (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  agent_id TEXT NOT NULL,
  trigger_event TEXT,
  input_payload TEXT,
  output_payload TEXT,
  status TEXT DEFAULT 'pending',
  duration_ms INTEGER,
  roi_value REAL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_agent_tenant ON agent_executions(tenant_id);
CREATE INDEX IF NOT EXISTS idx_agent_id ON agent_executions(agent_id);

-- ── Detected app object tables (from Lovable forms) ───────────────────────────

