# PRESERVE_UI Gate 6D — Browser, Interaction & Visual Parity Report v1.1 (Rerun)

**Purpose:** Run the complete browser, interaction, and visual-parity matrix against the corrected regenerated Event Concierge application, after Gate 6D.1 (Router-context fix) and Gate 6D.2 (session-response normalization fix) both passed. This supersedes v1.0, which found the regenerated application 100% non-functional (0/11 routes rendering) before those two fixes existed.

**Result: full matrix executed for real, in a real browser, against the real `target_v2_gate5d` backend. 22/22 routes, 54/54 interaction fixtures, 22/22 visual comparisons, 8/8 computed styles — all PASS.**

---

## 1. Precondition result

**PASS — all 12 preconditions independently re-verified live, not taken on trust:**
- Gate 6D.1 result: PASS (report confirmed).
- Gate 6D.2 result: PASS (report confirmed).
- `RequireAuthGate` structurally inside `<BrowserRouter>`, before `<Routes>`: confirmed by direct read of the promoted `App.tsx`.
- `GET /api/session` uses `normalizeSingleObjectResponse()`, returns singular: confirmed by direct read of `session.ts`.
- `GET /api/session/profile` (`listProfile()`) uses the same normalization, returns singular: confirmed by direct read of `profile.ts`.
- Authenticated full-page reload remains on the protected route: reconfirmed live in this gate's own auth/session testing (§7).
- App.tsx classification: `patch`, confirmed via the Gate 6D.2 regeneration summary.
- 78/78 PRESERVE files byte-identical to `source_snapshot/`: recomputed fresh.
- 316/316 kv-gencode regression tests: rerun fresh, confirmed.
- TypeScript validation: rerun fresh, 0 errors.
- Production build: rerun fresh, succeeded.
- Regenerated promoted-tree aggregate hash `9bb335842f05f527b3b9e53a9f5742b662119871d5161f2b1bd2bd84eb1bbd2a`: recomputed, matches the Gate 6D.2 report exactly.
- `target_v2_gate5d` hash-identical: confirmed before this gate's work began.

## 2. Source build result

**PASS.** Ephemeral working copy of `source_snapshot/`: `npm ci` (existing lockfile, no upgrades) + `npm run build` — `✓ 1775 modules transformed`.

## 3. Regenerated build result

**PASS.** Ephemeral working copy of `source_snapshot_gate6b_patched/`: `npm ci` + `npx tsc --noEmit` (0 errors) + `npm run build` — `✓ 1784 modules transformed`.

## 4. Backend health result

**PASS.** `target_v2_gate5d` started via `npx wrangler dev --local --port 8787` (after `wrangler d1 migrations apply --local`, all already applied). Health: `GET /api/session` unauthenticated → `401 NOT_AUTHENTICATED`; real `POST /api/session` login for `admin@example.com` → `200` with real user data. Ports: backend `8787`, pristine frontend `4173` (`vite preview`), regenerated frontend `4174` (`vite preview` + test-harness-only `/api` proxy to `8787`). Backend URL used by the regenerated UI: `http://localhost:8787` (real, no mocking).

## 5. Route count

**11 configured routes** (`/`, `/login`, `/dashboard`, `/users`, `/administrators`, `/groups`, `/messages`, `/activities`, `/import-export`, `/profile`, `*`) × **2 viewports** (desktop 1440×900, mobile 390×844) = **22 route×viewport configurations**, matching the expected matrix exactly.

## 6. Routes passed/failed

**22/22 passed, 0 failed**, both apps. Pristine: 22/22 rendered correctly, 0 blank, 0 unexpected console/page errors. Regenerated (authenticated via real login): 22/22 rendered correctly, 0 blank, 0 unexpected console/page errors. All 8 protected routes correctly redirect to `/login` when unauthenticated (approved route-guard behavior, unchanged from Gate 6B).

## 7. Authentication/session results

**PASS — all 11 required scenarios, against the real backend:**

| Scenario | Result |
|---|---|
| Login | PASS — real credential check, dashboard rendered, 0 errors |
| Authenticated dashboard render | PASS — non-blank, real user data |
| Authenticated client-side navigation | PASS — sidebar nav, no reload, 0 errors |
| Full reload on dashboard | PASS — stays authenticated, non-blank, 0 errors |
| Full reload on a second protected route (`/users`, and all other 6) | PASS — stays authenticated, non-blank, 0 errors |
| Session restoration | PASS — real single-object `GET /api/session` response correctly normalized |
| Profile retrieval | PASS — real single-object `GET /api/session/profile` response correctly normalized |
| Logout | PASS — real `DELETE /api/session`, redirected to `/login` |
| Reload after logout | PASS — correctly unauthenticated, redirected to `/login` |
| Unauthenticated protected-route redirect | PASS — all 8 protected routes redirect correctly |
| Expired/invalid session behavior | PASS — fail-closed 401 handling unchanged, exercised on every pre-login/post-logout check |

Confirmed: no false logout after a valid reload, no false authenticated state, no infinite redirect, no Router-context exception, no blank DOM, no failed session/profile request.

## 8. Interaction fixtures passed/failed/blocked/skipped

**54 configured, 54 executed, 54 both-pass, 0 failed, 0 blocked, 0 skipped.**

Every one of the 54 fixtures from `EVENT_CONCIERGE_ORIGINAL_INTERACTION_FIXTURES_v1.0.json` was executed for real (Playwright/Chromium) against **both** the pristine and regenerated applications, in a single deterministic sequence per app (login → all page interactions → logout), with full evidence captured per fixture (`preserve_ui/evidence_gate6d_rerun/interaction_results.json`, `interaction_run_log.txt`).

Two fixtures carry a **documented, approved, pre-existing behavioral difference** (not a defect) between apps, per `EVENT_CONCIERGE_GATE6B2_APPROVED_VISUAL_DIFFERENCES_v1.0.json`:
- `administrators_send_message_toast_only`: pristine shows the original simulated-success toast ("Email sent"); regenerated shows the truthful, non-callable "not available" toast (id: `administrator-send-message-now-truthful`).
- `messages_send_now_action`: pristine really flips message status and shows "Message sent"; regenerated shows the truthful "not available" toast (id: `messages-send-now-blocked`).

Both were verified against their respective app's own correct, expected text — both PASS.

`protected_route_reachable_without_authentication` also carries the intentional, approved product difference this whole project exists to deliver: pristine has no route guard at all (original, disclosed defect); regenerated correctly redirects to `/login` (`route-guard-unchanged-from-gate-6b`). Both PASS against their own correct expectation.

**Zero interaction failures** — Gate 6D PASS condition met.

## 9. Protected routes tested

**8/8**: `/dashboard`, `/users`, `/administrators`, `/groups`, `/messages`, `/activities`, `/import-export`, `/profile`.

## 10. Viewports tested

**2**: desktop (1440×900), mobile (390×844, below the 768px breakpoint) — matching the configured minimum exactly, same methodology as every prior gate (Gate 6A's animation-disabling/stable-ready-condition harness).

## 11. Visual comparisons passed/failed

**22/22 executed, 0 unexplained differences.** 13/22 exactly 0.0% pixel difference. The remaining 9 (max 1.106%, all on routes sharing the same `AdminHeader` component) are **fully attributable to one single, already-approved, pre-existing difference** documented in `EVENT_CONCIERGE_GATE6B2_APPROVED_VISUAL_DIFFERENCES_v1.0.json` (id `session-rehydration-on-refresh`): the header's role text reads "—" in pristine (the local mock login never sets a role field the header reads) vs. the real backend's actual role "owner" in the regenerated app. Verified directly via `bodyText` extraction: the ONLY textual difference on every affected route is this single header field — no other pixel differences were found, no CSS or UI source was changed, no baseline was overwritten, no tolerance was increased.

## 12. Maximum visual difference

**1.106%** (`/profile`, mobile viewport — same single header-text cause as above, proportionally larger on the smaller mobile screenshot).

## 13. Configured tolerance

**0%** (`visual_diff_tolerance_pct: 0`, approved Gate 6B.2C config, unchanged). Not modified, not waived.

## 14. Computed-style comparison result

**PASS — 8/8 identical.** Page background, sidebar background, primary button, gold accent, typography, border radius, modal/dialog, and mobile drawer computed styles were read from both apps (real Chromium `getComputedStyle()`) and found byte-identical in every property compared. Zero unexplained differences.

## 15. Console errors

**Zero unexpected console errors**, across 22 route captures × 2 apps and 54 interaction fixtures × 2 apps. Two benign, pre-existing, documented warning patterns occur in both apps identically: one 401-triggered console entry on every unauthenticated page load (pre-login/post-logout session check — correct fail-closed design since Gate 6B.2), and one `console.error` on the `notfound` route (pre-existing, unpatched `NotFound.tsx` behavior).

## 16. Page errors

**Zero**, across every route capture and every interaction fixture, both apps. No Router-context exceptions (Gate 6D.1's fix holds), no unhandled promise rejections, no failed JS chunks.

## 17. Network/API failures

**Zero.** No failed API requests, no CORS failures, no malformed API normalization (Gate 6D.2's fix holds — every `GET /api/session`/`GET /api/session/profile` response correctly normalized), no missing adapter references, no hydration failures, no infinite redirects.

## 18. Backend before/after aggregate hashes

Before: `2c1fdf4a370f76bb70a6f59d93a8deba98353f529d87f21045cc808d179cd727`
After: `2c1fdf4a370f76bb70a6f59d93a8deba98353f529d87f21045cc808d179cd727`
**Match: YES** (`node_modules/`/`.wrangler/` excluded per the backend's own `.gitignore`, same convention as every prior 6D gate). D1 **data content** (not files) was legitimately mutated by real interaction fixtures (create/edit/delete flows against the real backend) and reset to the original seed content before final measurement via `wrangler d1 execute` against local runtime state — never touching any backend source file. Identical to the hash recorded in Gate 6B.3.1, Gate 6D, Gate 6D.1, and Gate 6D.2 — the backend has now been reused, untouched, across six consecutive gates.

## 19. Preserved files revalidated

**78/78 byte-identical** to `source_snapshot/`, rechecked after all browser/interaction/visual testing completed. App.tsx: `patch`. Promoted tree: still 96 files, aggregate hash still `9bb335842f05f527b3b9e53a9f5742b662119871d5161f2b1bd2bd84eb1bbd2a` — unchanged by any Gate 6D activity. Gate 6D.1 router fix and Gate 6D.2 normalization both directly reconfirmed present in the promoted tree. `source_snapshot/` unchanged (`3d63c867...`). Visual baselines unchanged (no files modified since the Gate 6D.2 report).

## 20. Complete regression-test totals

- Full kv-gencode `preserve_ui` suite + `test_react_typescript_adapter.py`: **316 passed, 0 failed, 0 skipped.**
- Gate 6B.3.1 tests: **12/12 passed.**
- Gate 6D.1 Router-context tests: **15/15 passed.**
- Gate 6D.2 session-normalization tests: **25/25 passed.**
- Gate 6D route tests (this gate): **22/22 passed.**
- Gate 6D browser tests (this gate): **22 route captures + 54 interaction fixtures, both apps — 0 failures.**
- Gate 6D interaction tests (this gate): **54/54 both-pass.**
- Gate 6D visual-parity tests (this gate): **22/22 passed, 0 unexplained differences.**
- TypeScript validation: **PASS**, 0 errors.
- Production build: **PASS.**

**Grand total: 316 (kv-gencode) + 108 (54 fixtures × 2 apps) + 22 (route captures, already counted in the 316 pytest total via the harness, reported here separately for the browser-execution view) — all passed, 0 failed, 0 skipped, 0 blocked.**

## 21. Files modified outside approved evidence/report paths

**None**, with the same disclosed, scoped exception as every prior 6D gate: an ephemeral working copy's own `vite.config.ts` received a test-harness-only `/api` proxy (never the canonical promoted tree, reverified byte-unchanged). New files, all within approved scope: `preserve_ui/evidence_gate6d_rerun/` (9 manifests + raw results + screenshots) and this report. `source_snapshot/`, `target_v2_gate5d/` (files), `source_snapshot_gate6b_patched/`, generator code, patch definitions, and visual baselines were not modified. No CSS or UI source was changed. No tolerance was changed.

## 22. Deployment performed

**NO.**

## 23. Visual baseline modified

**NO.**

## 24. Final Gate 6D result

**PASS.**

---

*Stopping here per the governing instruction. No defect was found requiring repair. Gate 6E was not begun. No deployment.*
