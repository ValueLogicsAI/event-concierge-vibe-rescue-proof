#!/bin/bash
# deploy.sh — Event Concierge Production Platform
# Generated: 2026-07-28T02:17:41Z by emit_saas_platform.py v1.1.0
# Trade Secret / Confidential: ValueLogics.ai LLC
#
# Usage:
#   chmod +x deploy.sh
#   ./deploy.sh              — deploy everything
#   ./deploy.sh --db-only    — only run D1 migrations
#   ./deploy.sh --dry-run    — validate without deploying

set -e
GREEN='\033[0;32m'; YELLOW='\033[1;33m'; RED='\033[0;31m'; NC='\033[0m'
log()  { echo -e "${GREEN}[DEPLOY]${NC} $1"; }
warn() { echo -e "${YELLOW}[WARN]${NC} $1"; }
fail() { echo -e "${RED}[FAIL]${NC} $1"; exit 1; }

DRY_RUN=false; DB_ONLY=false
for arg in "$@"; do
  case $arg in --dry-run) DRY_RUN=true ;; --db-only) DB_ONLY=true ;; esac
done

command -v wrangler >/dev/null 2>&1 || fail "wrangler not found: npm install -g wrangler"

log "Event Concierge Production Platform Deploy"
log "App ID: event_concierge"
echo ""

# Step 1: D1 Database
log "Step 1: D1 schema..."
if [ "$DRY_RUN" = false ]; then
  wrangler d1 create event-concierge-db 2>/dev/null || warn "D1 may already exist"
  wrangler d1 execute event-concierge-db --file=d1_schema.sql --remote
  log "✓ D1 schema applied"
else
  warn "DRY RUN: skipping D1"
fi

[ "$DB_ONLY" = true ] && { log "DB-only complete"; exit 0; }

# Step 2: Auth Worker
log "Step 2: Auth worker..."
if [ "$DRY_RUN" = false ]; then
  wrangler deploy --name event-concierge-auth-worker --config wrangler.toml
  log "✓ Auth worker deployed"
else
  warn "DRY RUN: would deploy auth worker"
fi

# Step 3: Provisioning Worker
log "Step 3: Provisioning worker..."
if [ "$DRY_RUN" = false ]; then
  wrangler deploy --name event-concierge-provisioning-worker --config wrangler-provisioning.toml 2>/dev/null || warn "Create wrangler-provisioning.toml first"
  log "✓ Provisioning worker deployed"
fi

# Step 4: Static portals to CF Pages
log "Step 4: Portals to CF Pages..."
mkdir -p ./portal-dist
cp customer-portal.html ./portal-dist/index.html
cp admin-portal.html    ./portal-dist/admin.html

if [ "$DRY_RUN" = false ]; then
  wrangler pages deploy ./portal-dist/ \
    --project-name event-concierge-portals \
    --branch main
  log "✓ Portals deployed"
else
  warn "DRY RUN: would deploy portals"
fi

echo ""
log "=========================================="
log "Deploy complete: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
log "=========================================="
echo ""
log "Routes:"
echo "  event-concierge.valuelogics.ai/auth/*       → auth worker"
echo "  event-concierge.valuelogics.ai/provision/*  → provisioning worker"
echo "  event-concierge.valuelogics.ai/admin        → admin portal"
echo "  event-concierge.valuelogics.ai/portal/:slug → customer portal"
echo ""
log "Next steps:"
echo "  1. Update wrangler.toml with real D1 database ID"
echo "  2. Set JWT_SECRET, STRIPE_WEBHOOK_SECRET, SENDGRID_API_KEY"
echo "  3. Configure DNS in Cloudflare dashboard"
echo "  4. Test: POST event-concierge.valuelogics.ai/provision/manual"
