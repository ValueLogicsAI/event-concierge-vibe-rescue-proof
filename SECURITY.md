# Security & Secret Handling

## What this package contains

This package is a **proof artifact**: a frozen application source tree plus validation evidence (reports, JSON manifests, screenshots, and documentation). It contains no running services, no databases, and no credentials.

## What was scanned for and excluded

Before packaging, the complete contents of this package were scanned for:

- API keys and access tokens
- Passwords and password hashes
- Session cookies and session tokens
- Private keys and certificates
- `.env` file contents
- Cloudflare account/zone identifiers that should not be public
- Personal email addresses not required for this case study
- Absolute local filesystem paths inside public-facing documents (README, architecture, runbook)

None were found. If any had been found, packaging would have stopped and the issue would have been reported rather than silently fixed or shipped.

## Test credentials referenced in documentation

The reproduction runbook (`docs/REPRODUCTION_RUNBOOK.md`) references a **local-only, self-provisioned** test account for exercising the login flow. You create that account yourself against your own local backend instance, using the runbook's placeholder instructions.

### Disclosed: a pre-filled demo login value in the application's own source

`app/src/pages/Login.tsx` ships with its login form's email and password fields **pre-filled** with a placeholder value (`admin@example.com` / a placeholder password string). This is not a secret introduced by this packaging process — it is the original, pristine, AI-built application's own convenience default (a common pattern in demo/admin-dashboard templates: pre-filling a suggested login so a reviewer can try the app immediately), present before this project began and preserved unmodified, since modifying application source is out of scope for this handoff.

This value:
- Grants access to nothing by itself — it is only meaningful against a local backend instance you provision yourself; there is no shared, hosted, or production system it authenticates against.
- Was reviewed as part of this package's secret scan and judged **not** a credential leak (no real system is reachable with it), but is called out here explicitly rather than silently passed over.
- Should be treated as a template value to replace, not reuse, if this application is ever adapted toward a real deployment.

## Local-only backend

The backend this application was validated against runs entirely locally (`wrangler dev --local`, a local D1 SQLite instance) for the purposes of this proof package. Nothing in this package deploys, connects to, or references a production or publicly reachable service.

## Reporting a concern

If you find anything in this package that looks like a credential, secret, or sensitive internal identifier that was missed during scanning, treat it as sensitive and do not use it — report it through your organization's normal security-disclosure process rather than committing further changes on top of it.
