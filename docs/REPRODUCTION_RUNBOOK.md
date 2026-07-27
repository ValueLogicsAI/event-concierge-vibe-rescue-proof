# Reproduction Runbook

All commands below use placeholders for environment-specific paths:

- `<APP_DIR>` — the `app/` directory in this package (the frozen, validated application).
- `<BACKEND_DIR>` — a local checkout of the reused backend (`target_v2_gate5d`). Not included in this package; obtain it separately.
- `<GENERATOR_DIR>` — a local checkout of the `kv-gencode` generator toolchain at the commit recorded in `PROVENANCE_MANIFEST_v1.0.json`.

No secret values are required for anything below. Every command uses local-only, non-production configuration.

## 1. Install dependencies from existing lockfiles

Never upgrades — installs exactly what each lockfile specifies.

```bash
cd <APP_DIR>
npm ci

cd <BACKEND_DIR>
npm ci
```

## 2. Run TypeScript validation

```bash
cd <APP_DIR>
npx tsc --noEmit -p tsconfig.json
```

Expected: zero errors, zero output.

## 3. Build the application

```bash
cd <APP_DIR>
npm run build
```

Expected: a successful Vite production build (a single advisory chunk-size notice is expected and not an error).

## 4. Run generator regression tests

```bash
cd <GENERATOR_DIR>
python3 -m pytest tests/preserve_ui/ tests/test_react_typescript_adapter.py -q
```

Expected: 316 passed, 0 failed, 0 skipped.

To run only the tests specific to the two defects this project's browser validation found and fixed:

```bash
python3 -m pytest tests/preserve_ui/test_gate6d1_router_context.py -q   # Router-context fix: 15 tests
python3 -m pytest tests/preserve_ui/test_gate6d2_session_response_normalization.py -q   # session-normalization fix: 25 tests
```

## 5. Start the local backend

```bash
cd <BACKEND_DIR>
npx wrangler d1 migrations apply <YOUR_D1_DATABASE_NAME> --local
npx wrangler dev --local --port 8787
```

Health check:

```bash
curl -i http://localhost:8787/api/session
# expect: 401 {"error":"not authenticated","code":"NOT_AUTHENTICATED"}
```

## 6. Start the regenerated UI

The application's generated API adapters call relative `/api/*` paths. For local testing, add a proxy to the backend port in a **copy** of `vite.config.ts` (never edit the package's own frozen copy) — this is test-harness wiring, not an application change:

```ts
// vite.config.ts (local test copy only)
export default defineConfig({
  // ...existing config...
  preview: {
    proxy: { "/api": { target: "http://localhost:8787", changeOrigin: true } },
  },
});
```

Then:

```bash
cd <APP_DIR>
npm run build
npx vite preview --port 4174 --strictPort
```

Open `http://localhost:4174/login` in a browser. Default credentials shown on the form are placeholders for the seeded local test account you provision yourself — no real credentials are included in this package.

## 7. Rerun focused browser tests

The generator's own test suite includes real, Playwright-driven browser tests (Python `playwright` bindings) that exercise this exact class of defect:

```bash
cd <GENERATOR_DIR>
python3 -m pytest tests/preserve_ui/test_gate6d1_router_context.py -k "route_guard_shaped" -q
python3 -m pytest tests/preserve_ui/test_gate6d2_session_response_normalization.py -k "e2e" -q
```

These launch a real headless Chromium browser against isolated, generic synthetic fixtures (not the Event Concierge application itself) and assert on actual rendered DOM state — not text matching.

To reproduce the full Gate 6D route/interaction/visual matrix against this specific application, you will need both the backend (step 5) and the UI (step 6) running, plus a pristine-source comparison instance built and served the same way from a checkout of the original application. The exact scripts used are not included in this package (they are test-harness code, not application or generator code); the evidence they produced is in `evidence/gate6d_rerun/`.

## 8. Locate the full Gate 6D evidence

```
evidence/PRESERVE_UI_GATE6D_BROWSER_INTERACTION_VISUAL_PARITY_REPORT_v1.1.md   <- start here
evidence/gate6d_rerun/*.json                                                    <- machine-readable manifests
evidence/gate6d_rerun/screenshots/                                              <- visual proof
```

## 9. Verify file and package checksums

Every file in this package is listed with its SHA-256 in `SHA256SUMS.txt` (repository root) and in `PROVENANCE_MANIFEST_v1.0.json`.

```bash
# From the root of this package:
shasum -a 256 -c SHA256SUMS.txt
```

Expected: every line reports `OK`.

To verify the frozen application tree matches the hash recorded in the provenance manifest and the Gate 6D report:

```bash
cd app
find . -type f -print0 | sort -z | xargs -0 shasum -a 256 > /tmp/app_check.txt
# Compare per-file hashes in /tmp/app_check.txt against PROVENANCE_MANIFEST_v1.0.json's "app_files" list.
```

To verify the distributed ZIP itself (if you received `Event_Concierge_Vibe_Rescue_Proof_v1.0.zip`):

```bash
shasum -a 256 -c Event_Concierge_Vibe_Rescue_Proof_v1.0.zip.sha256
unzip -t Event_Concierge_Vibe_Rescue_Proof_v1.0.zip
```
