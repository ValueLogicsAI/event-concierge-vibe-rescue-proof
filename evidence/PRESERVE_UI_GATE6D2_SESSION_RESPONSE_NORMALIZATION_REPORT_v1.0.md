# PRESERVE_UI Gate 6D.2 — Session Response Normalization Report v1.0

**Scope:** Fix the confirmed generated session-adapter defect disclosed by Gate 6D.1 (`listSession()` treats a single-object backend response as an array, causing an authenticated user to be incorrectly logged out on a full-page reload), add generic regression tests, transactionally regenerate, and prove the fix end-to-end against the real `target_v2_gate5d` backend — then stop, per the governing instruction, before rerunning the full Gate 6D matrix.

---

## 1. Exact backend session response shape

`GET /api/session` (real `target_v2_gate5d` backend, confirmed via direct `curl`): a **single JSON object**, e.g. `{"id":"user_...","email":"admin@example.com","name":null,"role":"owner","tenant_id":"tenant_..."}` — never an array, never wrapped. Confirmed identically for the structurally-analogous `GET /api/session/profile`.

## 2. Exact generated adapter defect

`api_adapter_emitter.py`'s `_render_resource_module()` had exactly one rule for any GET route with no `{id}`/`:id` path parameter: treat it as a collection and generate `Promise<T[]>` with `rows.map(...)`. This is correct for a true REST collection (`GET /api/attendees`), but both `GET /api/session` and `GET /api/session/profile` are id-less **singular** "current resource" endpoints — the emitter had no way to distinguish the two cases, so `listSession()`/`listProfile()` both called `.map()` on a plain object, throwing `TypeError: rows.map is not a function` at runtime. `AuthContext.tsx`'s `.catch(() => setUser(null))` silently swallowed the throw, flipping an authenticated user to logged-out on every full-page reload.

## 3. Exact generator files changed

- **`preserve_ui/api_adapter_emitter.py`**: added `validate_single_object_get_routes()` (generation-time, fail-closed validation that a config entry names a real, id-less GET route) and `_render_normalize_helper()` (emits a small, generic `normalizeSingleObjectResponse<T>()` runtime guard, included in a module only when that module declares a singular route). The GET-without-id-param branch now checks whether the route was declared singular; if so, it emits `Promise<T>` with the normalizer instead of `Promise<T[]>` with `.map()`. `generate_api_adapters()` gained an optional `single_object_get_routes` parameter, validated once before any file is rendered.
- **`preserve_ui/transactional_pipeline.py`**: threads `config.single_object_get_routes` through to `generate_api_adapters()`; catches `SingularRouteNotFoundError` and fails the `API_ADAPTERS_GENERATED` gate closed (no file written) on a bad config entry.
- **`preserve_ui/config.py`**: added `single_object_get_routes: List[Dict[str, str]]` to `PreserveUiConfig`.
- **`preserve_ui/errors.py`**: added `SingularRouteNotFoundError` (`SINGULAR_ROUTE_NOT_FOUND`).
- **`specs/preserve_ui/PRESERVE_UI_FILE_POLICY_SCHEMA_v1.0.json`**: added the `single_object_get_routes` top-level property (array of `{resource, path, identity_field?}`, default `[]`).
- **`build_plan2.py`** (Gate 6B.2B's patch-plan definition, inherited by `build_plan3.py`, the plan used for regeneration): added two `single_object_get_routes` entries — `{resource: "session", path: "/api/session"}` and `{resource: "profile", path: "/api/session/profile"}` — the project-specific config declaring which routes are singular. No Event-Concierge-specific literal was added to any generator source file; every project-specific name lives in this config file, exactly like `protected_routes`/`replace_specs`/etc.

`listProfile()` (the structurally identical, previously-undiscovered twin defect) is fixed by the same generic mechanism, in the same pass.

## 4. Exact tests added

New file `tests/preserve_ui/test_gate6d2_session_response_normalization.py` (**25 tests**):
- **Generation-time validation** (6): valid entry, explicit `identity_field`, unknown resource, id-bearing route, nonexistent path, empty config.
- **Generated-code shape** (4): singular route → `Promise<T>` + normalizer present, no `.map()`; non-singular resource byte-identical to pre-fix output (regression guard); `generate_api_adapters()` end-to-end shape; fails closed on bad config.
- **Pipeline integration** (1): `run_transactional_pipeline()` fails closed with `SINGULAR_ROUTE_NOT_FOUND` on a bad `single_object_get_routes` entry, before any file is written.
- **Real Node execution of the actual generated TypeScript** (9, via `node --experimental-strip-types`, no transpiler dependency): single valid session object, array containing one valid session, empty array (rejected), multi-element array (rejected, never guesses), null response (rejected), malformed object missing identity field (rejected), unauthorized/non-2xx (rejected before the normalizer runs), expired session (same code path, asserted separately as an explicitly named scenario), never fabricates a session from a garbage primitive.
- **Real browser end-to-end** (5, Python Playwright/Chromium, new isolated fixture `tests/fixtures/synth_fixture_router_guard/{AppSession.tsx, SessionAuthContext.tsx, SessionRouteGuard.tsx, mock_backend.mjs, serve_session_dist.mjs}` — a real, generic, non-Event-Concierge login/session/logout app with a REAL generated `session.ts`, written fresh via the real emitter at test time, never hand-authored): login + dashboard render, full reload with valid authentication survives, protected-route reload survives, logout then reload loses access, no false-authenticated-state for a fresh visitor.

Also fixed a real cross-test regression this work introduced: extending the shared `synth_fixture_router_guard` fixture broke Gate 6D.1's own `npm run build` (it now needs `src/generated/api/session.ts` to exist, since the whole `src/` tree is type-checked together). Fixed by having `test_gate6d1_router_context.py`'s own fixture generate-and-clean-up that file too, and excluding `src/generated/**` from both files' read-only-fixture hash guards.

## 5. Normalization behavior

`normalizeSingleObjectResponse<T>(raw, identityField)` — generic, emitted once per module that declares a singular route:
- A bare object with a non-null `identityField` value → accepted, used directly.
- A one-element array → unwrapped, the single element validated the same way (defensive tolerance for either shape a real backend might send).
- Anything else is **rejected** (throws, never fabricates a record).

## 6. Malformed-response behavior

Every case below throws (never resolves), confirmed by real Node execution of the actual generated code:
- Empty array → rejected.
- Multi-element array → rejected (never arbitrarily picks element `[0]`).
- `null` → rejected.
- Object missing the identity field → rejected with a message naming the missing field.
- Non-object primitive (e.g. a bare string) → rejected.
- Non-2xx HTTP status (unauthorized, expired session) → rejected by the pre-existing `handleJsonResponse()` before the normalizer ever runs — unchanged, correct, pre-existing behavior.

## 7. Deterministic run-one hash

`9bb335842f05f527b3b9e53a9f5742b662119871d5161f2b1bd2bd84eb1bbd2a`

## 8. Deterministic run-two hash

`9bb335842f05f527b3b9e53a9f5742b662119871d5161f2b1bd2bd84eb1bbd2a`

Match confirmed — identical file inventories, identical classifications, identical per-file hashes, `filecmp.dircmp()` shows zero differences at every level. `source_snapshot/` (`3d63c867...`) and `target_v2_gate5d/` (`08e6b9ba...`, this gate's own excluding-node_modules/.wrangler convention) aggregate hashes were unchanged before/after both runs.

## 9. Regression-test totals

- Full kv-gencode `preserve_ui` suite + `test_react_typescript_adapter.py`: **316 passed, 0 failed, 0 skipped** (291 pre-existing + 25 new Gate 6D.2 tests). Zero regressions.
- Gate 6D.1 tests (`test_gate6d1_router_context.py`): **15/15 passed** (including after the cross-fixture regression fix above).
- New Gate 6D.2 tests: **25/25 passed.**

## 10. TypeScript result

**PASS.** `npx tsc --noEmit -p tsconfig.json` against the regenerated `source_snapshot_gate6b_patched/`: 0 errors.

## 11. Build result

**PASS.** `npm run build` (Vite): `✓ 1784 modules transformed`, built in ~2s.

## 12. Login result

**PASS.** Real login (`admin@example.com` / `Admin@2026`) against the real `target_v2_gate5d` backend: reached `/dashboard`, 36,698 chars of rendered HTML, 0 page errors. One expected, benign console 401 (the pre-login unauthenticated session check — same pattern documented in the Gate 6D.1 report).

## 13. Authenticated reload result

**PASS — the core fix, fully confirmed.** Full-page reload of `/dashboard` while authenticated: stayed on `/dashboard` (no redirect), 34,566 chars rendered, **zero console errors, zero page errors**, a single clean `200 GET /api/session`. Directly contrasts with the pre-fix defect (redirected to `/login`).

## 14. Protected-route reload result

**PASS.** Full-page reload of `/users` (a different protected route) while authenticated: stayed on `/users`, 43,280 chars rendered, zero console/page errors, clean `200` responses for `/api/session` and `/api/attendees`. Authenticated client-side navigation (sidebar link to `/groups`, no reload) also confirmed clean: 42,473 chars, zero errors.

## 15. Logout/reload result

**PASS.** Logout (header user-menu → Logout) correctly returned to `/login` (3,259 chars, zero errors, clean `200 DELETE /api/session`). A subsequent full-page navigation to `/dashboard` correctly redirected back to `/login` (real, non-false unauthenticated state) — one expected, benign console 401 (the genuinely-unauthenticated session check, correct fail-closed behavior, not a defect).

## 16. Console and page errors

**Zero unexpected console errors, zero page errors, across every scenario.** The only console 401 entries occur exactly where being unauthenticated is the correct, expected state (the pre-login check and the post-logout check) — both pre-existing, benign, documented patterns, not defects. Verified with per-step-isolated event listeners (an earlier draft of the proof script had accumulating listeners across steps, misattributing an earlier step's expected 401 to a later step; the corrected script confirms the authenticated-reload steps are 100% clean with no console output at all).

## 17. Preserved-file count

**78/78**, rechecked byte-identical to `source_snapshot/` after regeneration and all browser testing.

## 18. Backend before/after hash

Before: `2c1fdf4a370f76bb70a6f59d93a8deba98353f529d87f21045cc808d179cd727`
After: `2c1fdf4a370f76bb70a6f59d93a8deba98353f529d87f21045cc808d179cd727`
**Match: YES** — identical to every prior gate's recorded value (Gate 6B.3.1, Gate 6D, Gate 6D.1). The backend has now been reused, untouched, across five consecutive gates.

## 19. Files changed outside approved paths

None, with the same disclosed, scoped exception as prior gates: an ephemeral working copy's own `vite.config.ts` received a test-harness-only `/api` proxy (never the canonical promoted tree, reverified byte-unchanged). New files, all within approved scope: `preserve_ui/api_adapter_emitter.py`, `transactional_pipeline.py`, `config.py`, `errors.py` (generator, kv-gencode); the JSON schema; `test_gate6d2_session_response_normalization.py` + new fixture files under `tests/fixtures/synth_fixture_router_guard/` (kv-gencode tests); a small, disclosed regression fix to `test_gate6d1_router_context.py`'s own fixture (necessitated by sharing that fixture directory); `preserve_ui/evidence_gate6d2/`; this report; and the `single_object_get_routes` addition to `build_plan2.py` (a scratchpad-resident patch-plan definition file, not part of any approved/promoted output). `source_snapshot/`, `target_v2_gate5d/`, and the visual baselines were not modified.

## 20. Deployment performed

**NO.**

## 21. Visual baseline modified

**NO.**

## 22. Final Gate 6D.2 result

**PASS.**

---

*Stopping here per the governing instruction. The full Gate 6D visual and interaction matrix was not rerun. No deployment.*
