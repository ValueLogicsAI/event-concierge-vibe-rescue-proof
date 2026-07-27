# Architecture

## Pipeline overview

```mermaid
flowchart TD
    A[Pristine AI-built UI<br/>source_snapshot] --> B[PRESERVE_UI classification]
    B --> C[Approved patch plan<br/>40 patches + 1 replace]
    C --> D[Transactional regeneration<br/>staged, validated, promoted atomically]
    D --> E[Reused governed backend<br/>Cloudflare Workers + D1]
    E --> F[Browser + interaction validation<br/>Playwright / Chromium]
    F --> G[Visual-parity proof<br/>pixel diff vs pristine]
    G --> H[Frozen handoff package<br/>this repository]
```

Each stage only reads from the stage before it. Nothing here is a rewrite: the pipeline classifies the existing source, applies a small, reviewed set of changes, and proves the result behaves correctly — it never regenerates the UI from a schema or a prompt.

## File dispositions

Every file under the pristine source tree is classified into exactly one of four dispositions before any output is written. The classification is generic glob-matching, computed with no awareness of the patch plan itself — a file's disposition is a structural fact about the project's configuration, not a judgment call made per-file at write time.

| Disposition | Meaning | Count in this application |
|---|---|---|
| **PRESERVE** | Copied byte-for-byte from the pristine source. Never patched. | 78 |
| **PATCH** | An existing file with one or more precisely-scoped, source-anchored replacements or insertions applied to it. Every patch is hashed against the exact pristine bytes it targets and rejected if that hash doesn't match. | 9 |
| **REPLACE** | An existing file whose content the target platform requires in a different shape than the source (build tooling config). Fully regenerated from an explicit, approved replacement definition — never inferred. | 1 |
| **Generated** | Net-new files with no counterpart in the pristine source: typed API client adapters (one per backend resource actually used) and the authentication-guard component. Produced deterministically from the backend's own declared API contract. | 8 |

96 files total in the regenerated application tree.

### Why App.tsx is PATCH, not PRESERVE

`App.tsx` receives two additive insertions (an import and the authentication-guard component) but its glob pattern would otherwise classify it as a router/entry file kept in `preserve_globs`. The generic classification rule is: **any file that actually receives a patch is reported as PATCH, never PRESERVE** — "preserve" means byte-identical to source, with no exception. This reporting correction (and the two defects it took to prove) is documented in `evidence/PRESERVE_UI_GATE6B3_1_TRANSACTIONAL_REGENERATION_CORRECTION_REPORT_v1.0.md` and `evidence/PRESERVE_UI_GATE6D1_ROUTER_CONTEXT_REPAIR_REPORT_v1.0.md`.

## Reused backend

The backend (`target_v2_gate5d` in the working project; not duplicated into this package) is an independently-built, already-tested Cloudflare Workers + D1 service. The generator never builds a backend from scratch — it reads the backend's own authoritative route contract (`api_surface.json`: paths, methods, request/response fields) and generates typed client adapters strictly from that contract. The backend's source tree was hashed before and after every regeneration and every round of testing in this project; the aggregate hash never changed.

## Evidence artifacts

Every claim in `README.md`'s proof table is backed by a machine-readable manifest and, where applicable, a full raw result log or screenshot, under `evidence/gate6d_rerun/`:

- **`route_parity_manifest.json`** — per-route, per-viewport render results for both applications.
- **`auth_session_manifest.json`** — the 11 authentication/session scenarios and their results.
- **`interaction_parity_manifest.json`** — all 54 interaction fixtures, pristine and regenerated results side by side.
- **`visual_parity_manifest.json`** — all 22 visual comparisons, diff percentages, and the configured tolerance.
- **`computed_style_manifest.json`** — computed CSS values compared element-by-element.
- **`browser_console_network_manifest.json`** — every console/page/network error category, with a zero count in each.
- **`backend_reuse_manifest.json`** — the backend's before/after aggregate hash proof.
- **`preservation_manifest.json`** — the 78-file byte-identity proof and both generator-fix confirmations.
- **`gate6d_qa_manifest.json`** — the roll-up QA summary across every category above.

## What this package intentionally does not include

- The pristine source application (it is the *input* to this pipeline, not part of the proof artifact — referenced by hash in `PROVENANCE_MANIFEST_v1.0.json`, not duplicated here).
- The backend's source code (reused, not modified; referenced by hash, not duplicated here).
- The `kv-gencode` generator toolchain itself (referenced by commit hash; this package proves what it produced, not how it's built).
- Any local runtime state (D1 database files, `.wrangler/`, `node_modules/`, browser profiles).
