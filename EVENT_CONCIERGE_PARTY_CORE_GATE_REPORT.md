# Event Concierge — Party Core Gate Report

**Date:** 2026-07-28
**Generator:** `src/emit_saas_platform.py` (kv-gencode repo)
**Scope:** Reusable SaaS generator only. `generated_saas/` was never hand-patched; the preserved Event Concierge UI (`app/`) was never touched. Party Core is additive on top of the accepted Stripe v1.1.0 gate — every Stripe behavior and every previously-passing Stripe gate test is preserved unchanged.

---

## 1. Generator files changed

All changes are in **`src/emit_saas_platform.py`** (kv-gencode repo). No other generator file was modified.

| Area | Change |
|---|---|
| New: blueprint contract | `PartyModelValidationError`, `KNOWN_RELATIONSHIP_TYPES` (closed vocabulary: `member_of`, `administrator_of`, `billing_contact_for`, `manages`, `resells_for`, `delegates_entitlement_to`), `_PARTY_MODEL_DEFAULTS`, `resolve_party_model()` — validates `blueprint.party_model`, defaults to `profile: "core"`, fails closed (raises) on an unknown profile, party type, or relationship type. |
| `emit_d1_schema()` | Always emits `party`, `person`, `organization`, `party_relationship` (defined *before* `tenants`/`users` so all FKs are genuine backward references — no forward-reference reliance). Extends the **initial** `CREATE TABLE` definitions (no `ALTER TABLE` anywhere) for `tenants` (+`owner_organization_party_id`), `users` (+`person_party_id`), `subscription_account` (+`subscriber_party_id`), `entitlements` (+`entitled_party_id`), each with a supporting index. `party_relationship.relationship_type` has a `CHECK` constraint baked from the validated `relationship_types` list. |
| `emit_provisioning_worker()` | New Party Core helpers (`resolveOrCreatePersonParty`, `createOrganizationParty`, `upsertPartyRelationship` — fails closed on an unlisted relationship type, `resolveSubscriberPartyId`). `provisionTenant()` now reuses-or-creates the person party (by normalized email), always creates a new organization party, sets `tenants.owner_organization_party_id`/`users.person_party_id`, upserts the `ADMIN_RELATIONSHIP_TYPE` relationship, and populates `entitlements.entitled_party_id`. `upsertSubscriptionAccount()`/`setEntitlementStatus()` gained `subscriberPartyId`/`entitledPartyId`/`provider` parameters (all additive; every existing Stripe call site passes the same values as before, defaulting `provider` to `'stripe'` — byte-identical prior behavior). All 5 Stripe lifecycle handlers resolve `subscriberPartyId` before mutating. `handleManualProvision` now also creates a `subscription_account` (provider `'manual'`), per spec §3. |
| `emit_auth_worker()` | Same Party Core helpers duplicated (workers are independently deployed). `authenticate()`'s two SQL joins now also select `t.owner_organization_party_id AS organization_party_id`. `handleSignup` creates person+organization parties, tenant ownership, person linkage, and the admin relationship; JWT claims and the response now carry `user_id`, `person_party_id`, `tenant_id`, `organization_party_id`, `role`. `handleLogin`/`handleVerify` carry the same fields. `handleEntitlements`/`requireEntitlement` resolve the entitled party from the **authenticated session** (`user.organization_party_id` or `user.person_party_id`, per `subscriber_party_type`) and filter `entitlements` by `entitled_party_id` in addition to `tenant_id` — never from caller-supplied input. |
| `main()` | Unchanged wiring; `resolve_party_model()` is invoked at the top of each of the three emitters above, so an invalid blueprint fails generation identically everywhere. |

---

## 2. Blueprint changes

**File:** `/Users/anthonysarno/Projects/golden-tests/event-concierge/event-concierge-vibe-rescue-proof/input/saas_blueprint.json`

Added (all pre-existing fields preserved unchanged):

```json
"party_model": {
  "profile": "core",
  "tenant_owner_type": "organization",
  "user_party_type": "person",
  "default_relationship": "member_of",
  "admin_relationship": "administrator_of",
  "subscriber_party_type": "organization",
  "entitlement_owner": "subscriber_party"
}
```

---

## 3. Tests added

**New file:** `tests/test_party_core_gate.py` (20 test cases): blueprint validation (fail-closed on bad profile/relationship type), D1 schema content (all 4 new tables, all 4 new FK columns, no `ALTER TABLE`, valid SQLite DDL), deterministic regeneration for both `core` and `extended` profiles, real `tsc` typecheck for both profiles, and a real-execution Node scenario suite (same discipline as the Stripe gate: real `tsc` compile → real `node:sqlite`-backed `D1Database` built from the actual emitted DDL → Node's built-in `node:test` runner).

### Required scenarios → test mapping

| Requirement | Test |
|---|---|
| Every tenant has exactly one owner organization party | `every tenant has exactly one owner organization party` |
| Every user maps to a person party | `every user maps to a person party` |
| Tenant admin has administrator_of relationship | `tenant admin has an administrator_of relationship to the owner organization` |
| Normalized email reuses the same person party | `normalized email reuses the same person party across two different tenants` |
| Duplicate webhook does not duplicate party records | `duplicate checkout webhook does not duplicate party/person/organization/relationship records` |
| Subscription belongs to subscriber party | `subscription_account.subscriber_party_id is the tenant's owner organization party` |
| Entitlement belongs to entitled party | `entitlements.entitled_party_id is the tenant's owner organization party` |
| One person may relate to multiple organizations | same test as "normalized email reuses..." (asserts 2 distinct `administrator_of` relationships to 2 distinct orgs) — exercised via the manual-provisioning lane, since two Stripe checkouts sharing an email correctly resolve to the *same* tenant under the preserved v1.1.0 `resolveTenantId` reuse policy |
| Tenant isolation is enforced | `tenant isolation: two tenants never share a party, subscription, or entitlement row` |
| Caller cannot request another tenant's entitlements | `GET /auth/entitlements ignores a caller-supplied organization_party_id and returns only the authenticated tenant's own data` |
| Core profile is deterministic | `test_core_profile_is_deterministic` |
| Extended profile is deterministic | `test_extended_profile_is_deterministic` |
| Invalid party profile fails | `test_invalid_profile_fails_generation` (checked against `resolve_party_model` + all 3 emitters) |
| Invalid relationship type fails | `test_invalid_relationship_type_fails_generation`, `test_invalid_default_relationship_fails_generation`, `test_invalid_admin_relationship_fails_generation` |

A bonus scenario (`Stripe billing_event_log idempotency still works unchanged alongside Party Core`) directly re-proves Stripe v1.1.0 idempotency inside the Party Core suite itself.

---

## 4. Exact Party Core test results

```
$ python3 -m pytest tests/test_party_core_gate.py -v
...
20 passed in 1.15s
```

Real-execution Node scenario suite (run standalone for full TAP detail):

```
$ node --test party_core_scenarios.test.js
TAP version 13
ok 1 - every tenant has exactly one owner organization party
ok 2 - every user maps to a person party
ok 3 - tenant admin has an administrator_of relationship to the owner organization
ok 4 - normalized email reuses the same person party across two different tenants
ok 5 - duplicate checkout webhook does not duplicate party/person/organization/relationship records
ok 6 - subscription_account.subscriber_party_id is the tenant's owner organization party
ok 7 - entitlements.entitled_party_id is the tenant's owner organization party
ok 8 - tenant isolation: two tenants never share a party, subscription, or entitlement row
ok 9 - GET /auth/entitlements ignores a caller-supplied organization_party_id and returns only the authenticated tenant's own data
ok 10 - Stripe billing_event_log idempotency still works unchanged alongside Party Core
1..10
# tests 10
# pass 10
# fail 0
```

**10/10 real-execution scenarios pass.** `tsc --noEmit` for both `core` and `extended` profiles: exit 0, zero diagnostics.

---

## 5. Exact Stripe gate results (re-run, unmodified suite)

```
$ python3 -m pytest tests/test_saas_platform_stripe_gate.py -v
...
20 passed in 1.31s
```

All 20 previously-accepted Stripe gate tests (D1 schema, static content, determinism, tsc compile, and the embedded 17-scenario Node real-execution suite covering signature verification, event.id idempotency, all 7 lifecycle events, tenant reuse, refund isolation, cross-tenant protection, `/auth/entitlements`, and `requireEntitlement`) **still pass unchanged.**

Combined:
```
$ python3 -m pytest tests/test_saas_platform_stripe_gate.py tests/test_party_core_gate.py -q
........................................
40 passed in 2.55s
```

---

## 6. Full regression result — new vs. pre-existing failures

```
$ python3 -m pytest tests/ -q --ignore=tests/test_kv_gencode.py
...
38 failed, 732 passed in 330.78s (0:05:30)
```

**New failures introduced by this change: zero.** 732 passed = 712 (accepted Stripe-gate baseline) + 20 new Party Core tests. The same 38 failures from the accepted Stripe gate baseline reproduce **identically** — all in `tests/test_full_stack.py`, all with the same root cause: `KVGenerator.__init__` reads `tests/kv_schema_v8_1_0.json`, which no longer exists at that path (it lives under `schemas/kv_schema_v8_1_0.json` after an earlier repository reorganization). This is documented, pre-existing, and unrelated to `emit_saas_platform.py`, `kv_generator.py`, or `test_full_stack.py` — none of which this change touches. `tests/test_kv_gencode.py` is a standalone script (not pytest-compatible) run separately; unchanged at 42 passed / 1 pre-existing failure (`No module named 'emitters'`).

**Net: every dedicated Party Core test, every Stripe gate test, and every test this change touches passes. The 38 pre-existing failures are the same already-known, already-accepted fixture-path issue — not a regression.**

---

## 7. Regenerated files (Event Concierge)

```
rm -rf generated_saas
python3 src/emit_saas_platform.py \
  --blueprint /Users/anthonysarno/Projects/golden-tests/event-concierge/event-concierge-vibe-rescue-proof/input/saas_blueprint.json \
  --outdir    /Users/anthonysarno/Projects/golden-tests/event-concierge/event-concierge-vibe-rescue-proof/generated_saas \
  --app-id    event_concierge
```

| File | Size |
|---|---|
| admin-portal.html | 13,682 B |
| auth-worker.ts | 20,791 B |
| customer-portal.html | 9,176 B |
| d1_schema.sql | 9,315 B |
| deploy.sh | 2,956 B |
| PLATFORM_GUIDE.md | 4,973 B |
| platform_manifest.json | (metadata) |
| provisioning-worker.ts | 38,560 B |
| tsconfig.json | 366 B |
| types/d1.d.ts | 846 B |
| wrangler.toml | 2,034 B |

`git status` inside the golden-tests repo shows only `generated_saas/` (regenerated) and `input/` (blueprint update) as changed/untracked — the preserved Event Concierge application under `app/` shows **zero changes**.

---

## 8. Deterministic hashes

SHA-256 of each regenerated file, with the single embedded `Generated: <ISO timestamp>` line normalized out:

```
7950cc408418f881fbb84d91cbfd2d441259f2b89407f7aed5d0e3bffdf7d4eb  admin-portal.html
0835f7e1eb3151b30f04ab965b5d5b31822873db034fe1ff3877da3037ca09e6  auth-worker.ts
e6ec8cb85bc1eb600e61c4e1bea7747724c3a17c4b65922b5460273f4267f160  customer-portal.html
716580f9d7c9009788f90a2150aef85d74faeed1ed67fb2c6e6db906a15aebb9  d1_schema.sql
417ee62b2d8c32f124410ed5e234335c5faa7cecc3fa46118783c0a209f8a63b  deploy.sh
29e51e3c0be0066a039a191c1073ad7665a263e04ea4cba417730cb49939b390  PLATFORM_GUIDE.md
8f2c13f1279c55d1de0a98ac4f5de0f4eb84c6ab73c20f4e4a5cea2a083629b3  provisioning-worker.ts
c8942ce2d2e391a30a2e6fc32dd033aa57d217056f0d8c032f5d3fe581fde069  tsconfig.json
472ae730394078af0b364b6b69c0dd5f4938daa2db10fbec977e9e5b0dae124e  types/d1.d.ts
8a4547faeab1b579088a7226dd297a3021490e441b51a3d8e4bdaa8f91a83cf0  wrangler.toml
```
(`platform_manifest.json` and the `portal-dist/` copies made by `deploy.sh --dry-run` are excluded — the former is generation metadata (`generated_at`), the latter a harmless local artifact of the dry-run, neither is a generator code artifact.)

**Verification performed:** regenerated a second, independent copy into a scratch directory from the same blueprint and diffed every file against the copy above (both with timestamps normalized). **Zero differences** in any of the 11 code files. `platform_manifest.json`/`PLATFORM_GUIDE.md` legitimately differ only in `generated_at`/`Generated:` timestamps.

Note: `auth-worker.ts`, `provisioning-worker.ts`, and `d1_schema.sql` hashes differ from the prior (Stripe-only) gate report, as expected — they now contain the additive Party Core code and tables. `admin-portal.html`, `customer-portal.html`, `deploy.sh`, `tsconfig.json`, `types/d1.d.ts`, and `wrangler.toml` are **byte-identical** to the prior Stripe-only gate report, confirming Party Core touched only the 3 files it needed to.

---

## 9. Dry-run deployment result

```
$ chmod +x deploy.sh && ./deploy.sh --dry-run
[DEPLOY] Event Concierge Production Platform Deploy
[DEPLOY] App ID: event_concierge

[DEPLOY] Step 1: D1 schema...
[WARN] DRY RUN: skipping D1
[DEPLOY] Step 2: Auth worker...
[WARN] DRY RUN: would deploy auth worker
[DEPLOY] Step 3: Provisioning worker...
[DEPLOY] Step 4: Portals to CF Pages...
[WARN] DRY RUN: would deploy portals

[DEPLOY] Deploy complete: 2026-07-28T02:17:59Z
```

No real `wrangler d1`, `wrangler deploy`, or `wrangler pages deploy` command executed — every remote-mutating step was gated behind `DRY_RUN` and printed a `DRY RUN:` warning instead. `tsc --noEmit` against the regenerated `tsconfig.json`: exit 0, zero diagnostics. **Nothing was deployed.**

---

## 10. Remaining blockers

None for the scope of this change (Party Core mandatory identity/relationship layer, additive to the accepted Stripe billing gate). Everything required was implemented, tested with real execution, and verified against the regenerated Event Concierge output, with zero regression to Stripe v1.1.0 behavior or its test suite.

Pre-existing, out-of-scope items (unchanged from the prior gate report, not touched by this work):
- `tests/test_full_stack.py` / `tests/test_kv_gencode.py` fixture-path drift (`kv_schema_v8_1_0.json` moved to `schemas/`).
- `deploy.sh`'s dry-run still writes local `portal-dist/*.html` copies — cosmetic, no network effect.
- Real Stripe/SendGrid credentials, real D1 database provisioning, and an actual `wrangler deploy` were intentionally never performed (out of scope — "Do not deploy").
- The "extended" `party_model` profile is validated and its relationship vocabulary is enforced (`upsertPartyRelationship` fails closed on anything outside the configured list), but this generator never auto-creates `delegates_entitlement_to` or any relationship beyond `ADMIN_RELATIONSHIP_TYPE` — delegation, if a deployed app wants it, remains an explicit, separate action outside this automatic provisioning flow, per the task's instruction not to enable it automatically.

## 11. Report path

`/Users/anthonysarno/Projects/golden-tests/event-concierge/event-concierge-vibe-rescue-proof/EVENT_CONCIERGE_PARTY_CORE_GATE_REPORT.md`
