# PRESERVE_UI Gate 6B.3.1 — Transactional Regeneration Correction Report v1.0

**Scope:** Correct the two Gate 6B.3 defects (App.tsx misclassification, glued-line formatting) at the generic generator level, then transactionally regenerate `source_snapshot_gate6b_patched/` from the pristine `source_snapshot/` using the approved Gate 6B.2C plan (40 patches, 1 replace). Per the governing instruction, this report is the final deliverable — no visual parity, browser interaction testing, or deployment was performed after it.

---

## 1. Exact generator files changed

Both changes are in `/Users/anthonysarno/Projects/KV_Codegentsx/kv-gencode/preserve_ui/` — the generic, project-agnostic generator package. Neither introduces any Event-Concierge-specific branch.

1. **`classifier.py`**
   - Added `reconcile_patched_dispositions(classification, patched_files)`: promotes a file's disposition from `preserve` to `patch` if it is a member of the caller-supplied `patched_files` set; leaves `patch`/`replace`/`unsupported` untouched. `classify()` itself is unchanged and remains pure glob-matching, with no patch-plan awareness — this preserves the correctness of `PATCH_TARGETS_PRESERVE_FILE` validation, which must never see a reconciled result (see item 15 for the regression-guard test proving this).

2. **`transactional_pipeline.py`**
   - In the `ATOMIC_WRITE` step, immediately after `files_to_write` is computed and before the write loop, added: `classification = reconcile_patched_dispositions(classification, patched_files)`. This runs strictly after `PATCH_VALIDATION` has already executed against the raw glob-only classification, so the correction only affects what is reported (manifests, `TransactionalPipelineResult.classification`, `FileAccountingEntry.disposition`) — never what is validated.

3. **`reconstruction.py`**
   - In `reconstruct_file()`'s ordinary-patch branch, added the same trailing-newline normalization the additive-patch branch already had: `if not replacement.endswith("\n"): replacement += "\n"`. Root cause of both glued-line defects: `replacement_source` had no guaranteed trailing newline, so it spliced directly onto the next preserved line with zero separation. `verify_reconstruction_preserves_original_bytes()` required no change (it operates on `expected_original_content`, not `replacement_source`).

No files outside `preserve_ui/` were modified to implement either correction.

## 2. Exact tests added or changed

New file: `/Users/anthonysarno/Projects/KV_Codegentsx/kv-gencode/tests/preserve_ui/test_gate6b3_1_corrections.py` (12 tests, all new; no existing test file was modified):

- `test_preserve_file_with_no_patch_stays_preserve`
- `test_preserve_file_that_received_a_patch_becomes_patch`
- `test_already_patch_classified_file_is_unaffected`
- `test_replace_and_unsupported_files_are_never_touched`
- `test_reconciliation_returns_a_new_object_original_is_unmutated`
- `test_files_with_patch_now_includes_the_reconciled_preserve_file`
- `test_replacement_source_with_no_trailing_newline_does_not_glue_to_the_next_line`
- `test_replacement_source_already_ending_in_newline_is_not_double_newlined`
- `test_jsx_sibling_line_replacement_does_not_glue_to_the_next_sibling`
- `test_ordinary_and_additive_normalization_are_now_symmetric`
- `test_transactional_pipeline_reports_App_as_patch_not_preserve_and_produces_no_glued_lines` (full `run_transactional_pipeline()` integration test on a synthetic App.tsx-shaped fixture)
- `test_reconciliation_does_not_weaken_PATCH_TARGETS_PRESERVE_FILE` (regression guard, see item 15)

All fixtures are synthetic/generic — none reference Event Concierge.

## 3. App.tsx final classification

**`patch`** in both the promoted output's `preservation_manifest.json`/`patch_manifest.json` and `TransactionalPipelineResult.classification.dispositions["src/App.tsx"]`, in both determinism runs. App.tsx received 2 additive patches (`app_router_import_insertion`, `app_router_guard_insertion` — the route-guard import and the `<RequireAuthGate>` insertion), which is exactly why it is no longer `preserve`.

## 4. Newline defects corrected

- **AuthContext.tsx** (`logout` ordinary-patch replacement, previously merging into `const updateProfile`): confirmed in the promoted output — `logout` is on its own multi-line block, immediately followed by `const updateProfile = (patch: Partial<User>) =>` on its own line, no glue.
- **Administrators.tsx** (jsx_literal_span replacement near line ~190, previously merging into the next sibling `<DropdownMenuItem>`): confirmed in the promoted output — each `<DropdownMenuItem>` is on its own line, no glue.
- Both confirmed via direct inspection of the promoted files and via automated glued-line-marker assertions (`};const`, `};  const`, `}const`, `</Item><Item`, `</Item>  <Item`) run against both determinism runs' output — zero matches.

## 5. First-run output hash

Aggregate tree SHA-256 (relative-path convention, `"{relpath}:{sha256}"` per file, sorted, joined, hashed): `01ce5e65af093b120ba435737944f00f47d2fa35cd412d8aa3ed742e52aaad8e`

## 6. Second-run output hash

`01ce5e65af093b120ba435737944f00f47d2fa35cd412d8aa3ed742e52aaad8e`

## 7. Proof the hashes match

Identical in item 5/6. Additionally verified:
- `filecmp.dircmp()` recursive walk between the two runs' `output_root` trees: zero left-only files, zero right-only files, zero differing files, at every directory level.
- `run1.classification.dispositions == run2.classification.dispositions` (dict equality, all 88 source-tree entries).
- The entire two-run regeneration was executed **twice** as an independent end-to-end check (two full script invocations, each internally running the pipeline twice): all four resulting trees produced the identical aggregate hash `01ce5e65af093b120ba435737944f00f47d2fa35cd412d8aa3ed742e52aaad8e`.
- `source_snapshot/` and `target_v2_gate5d/` aggregate hashes (`find . -type f -print0 | sort -z | xargs -0 shasum -a 256 | shasum -a 256`, relative-path convention) were captured before and after every run and confirmed unchanged — the pipeline mutated neither.
- After regeneration, all 78 files classified `preserve` were confirmed byte-identical to their `source_snapshot/` counterparts (direct byte comparison, 0 mismatches).

## 8. Preserved-file count

**78**

## 9. Patched-file count

**9**: `src/App.tsx`, `src/contexts/AuthContext.tsx`, `src/pages/Activities.tsx`, `src/pages/Administrators.tsx`, `src/pages/Groups.tsx`, `src/pages/Login.tsx`, `src/pages/Messages.tsx`, `src/pages/Profile.tsx`, `src/pages/Users.tsx`.

(The approved Gate 6B.2C plan's own raw glob classification reports 79 preserved / 8 patched — the count named in the task's plan restatement. The 78/9 split above is the *corrected* count after `reconcile_patched_dispositions()` moves App.tsx from preserve to patch, which is precisely the fix task item 1 required. Total non-generated files — 78 + 9 + 1 replace = 88 — is unchanged from the plan.)

## 10. Replaced-file count

**1**: `vite.config.ts`.

## 11. Generated-file count

**8**: `src/generated/api/activities.ts`, `src/generated/api/administrators.ts`, `src/generated/api/attendees.ts`, `src/generated/api/groups.ts`, `src/generated/api/messages.ts`, `src/generated/api/profile.ts`, `src/generated/api/session.ts`, `src/components/auth/RequireAuthGate.tsx`. Zero lifecycle-hook files (matching the approved plan's `lifecycle_bindings: []`).

Promoted tree total: 78 + 9 + 1 + 8 = 96 files, matching the promoted file count.

## 12. Regression-test totals

- Full kv-gencode `preserve_ui` regression suite + `test_react_typescript_adapter.py` (all gates, including Gate 4B/4C): **276 passed, 0 failed** (264 pre-existing tests + 12 new Gate 6B.3.1 tests). Zero regressions from either fix.
- Gate 6B.3.1-specific test file alone: **12 passed, 0 failed**.
- All 19 transactional-pipeline QA gates passed on both determinism runs: `UI_STRATEGY_SELECTED`, `UI_CLASSIFIED`, `PATCH_CONFIG_VALID`, `GENERATED_COMPONENTS_CONFIG_VALID`, `LIFECYCLE_BINDINGS_CONFIG_VALID`, `PATCH_PLAN_COMPLETENESS`, `SOURCE_ADAPTER_CAPABILITY`, `TARGET_ADAPTER_CAPABILITY`, `TARGET_API_SURFACE_VALID`, `FIELD_MAPPINGS_VALID`, `REPLACE_SPECS_VALID`, `PATCH_VALIDATION`, `ATOMIC_WRITE`, `REPLACE_WRITE`, `GENERATED_OUTPUT_INVENTORY_CHECKED`, `API_ADAPTERS_GENERATED`, `ROUTE_GUARD_COMPONENTS_GENERATED`, `LIFECYCLE_BINDINGS_GENERATED`, `PROMOTED`.
- Preservation-validation proof (task item 5): 0 stale hashes, 0 invalid anchors, 0 overlapping patches, 0 unapproved changed spans, 0 glued-line artifacts, 0 unsupported local-only mutations, 0 missing adapter references, 0 blocked adapter references, 0 unused generated files — all confirmed via the passing QA gates above plus the dedicated assertions run against both determinism runs.

## 13. TypeScript result

**PASS.** `npx tsc --noEmit -p tsconfig.json` against the regenerated `source_snapshot_gate6b_patched/` tree: zero errors, zero output.

## 14. Build result

**PASS.** `npm run build` (Vite) against the regenerated tree: `✓ 1784 modules transformed`, `✓ built in 1.97s`. Only a non-blocking advisory warning (main chunk >500kB, standard Vite guidance about code-splitting) — not an error. Dependencies were installed via `npm ci` against the pre-existing `package-lock.json` (no upgrades; `package-lock.json` unchanged, confirmed by hash before/after). Build artifacts (`node_modules/`, `dist/`) were removed after the build so the promoted tree stays exactly the 96 files the pipeline produced — re-verified aggregate hash after cleanup: `01ce5e65af093b120ba435737944f00f47d2fa35cd412d8aa3ed742e52aaad8e`, unchanged from item 5/6.

## 15. Files modified outside approved paths

**None.** All changes were confined to:
- `/Users/anthonysarno/Projects/KV_Codegentsx/kv-gencode/preserve_ui/classifier.py`
- `/Users/anthonysarno/Projects/KV_Codegentsx/kv-gencode/preserve_ui/transactional_pipeline.py`
- `/Users/anthonysarno/Projects/KV_Codegentsx/kv-gencode/preserve_ui/reconstruction.py`
- `/Users/anthonysarno/Projects/KV_Codegentsx/kv-gencode/tests/preserve_ui/test_gate6b3_1_corrections.py` (new)
- `/Users/anthonysarno/Projects/golden-tests/event-concierge/source_snapshot_gate6b_patched/` (deleted and transactionally regenerated — the explicit target of this gate)
- This report file.

`source_snapshot/` and `target_v2_gate5d/` were verified byte-unchanged (aggregate hash identical before/after every run). No backend behavior, visual baseline, or Event-Concierge-specific generator branch was touched. A regression-guard test (`test_reconciliation_does_not_weaken_PATCH_TARGETS_PRESERVE_FILE`) explicitly proves the classification fix does not weaken `PATCH_TARGETS_PRESERVE_FILE`: an ordinary patch targeting a true preserve-classified file still fails closed with that exact reason code.

## 16. Deployment performed

**NO.**

## 17. Visual baseline modified

**NO.**

## 18. Final Gate 6B.3.1 result

**PASS.**

---

*Per the governing instruction, work stops here — no visual parity, browser interaction testing, or deployment was begun.*
