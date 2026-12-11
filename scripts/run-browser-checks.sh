#!/usr/bin/env bash
# Localkit pre-launch gate (docs/DECISIONS.md, 2026-12-11). Run on a laptop with network access:
#   bash scripts/run-browser-checks.sh
# It installs Chromium for Playwright 1.65.2, builds the site, serves it with vercel.json's headers, and runs every
# check that needs a real browser. The project is not done until this script ends with "GATE PASSED".
# It never deploys, pushes or publishes anything. Results go to test-results/gate/.
set -uo pipefail
cd "$(dirname "$0")/.."

PORT="${LK_PORT:-4173}"
BASE="http://127.0.0.1:${PORT}"
OUT_DIR="test-results/gate"
mkdir -p "$OUT_DIR"
SUMMARY="$OUT_DIR/summary.txt"
: > "$SUMMARY"
FAILED=0

step() {  # step <name> <command...>
  local name="$1"; shift
  echo; echo "=== $name"
  if "$@" > >(tee "$OUT_DIR/$(echo "$name" | tr ' /' '__').log") 2>&1; then
    echo "PASS  $name" | tee -a "$SUMMARY"
  else
    echo "FAIL  $name" | tee -a "$SUMMARY"; FAILED=1
  fi
}

need() { command -v "$1" >/dev/null || { echo "Missing $1; install it first." >&2; exit 2; }; }
need node; need npm
node -e 'const [a]=process.versions.node.split(".").map(Number);process.exit(a>=22?0:1)' || { echo "Node 22 or newer is required." >&2; exit 2; }

step "install dependencies" npm ci --ignore-scripts
step "install Chromium (Playwright 1.65.2)" npx playwright install chromium
step "build" npm run build
step "lint" npm run lint
step "typecheck" npm run typecheck
step "unit and security tests" npx vitest run
step "licence check" node scripts/license-check.mjs
step "npm audit signatures" npm audit signatures

# The pdf.js CVE-2024-4367 fixture must be present here: the browser test skips without it, and the gate must not.
POC="tests/fixtures/pdf/cve-2024-4367.pdf"
if [ -f "$POC" ]; then
  echo "PASS  pdf.js PoC fixture present ($(shasum -a 256 "$POC" | cut -d' ' -f1))" | tee -a "$SUMMARY"
else
  echo "FAIL  pdf.js PoC fixture missing: see tests/fixtures/pdf/README.md" | tee -a "$SUMMARY"; FAILED=1
fi

# Serve the build with the same headers Vercel will send.
node scripts/serve-with-headers.mjs out "$PORT" > "$OUT_DIR/server.log" 2>&1 &
SERVER=$!
trap 'kill "$SERVER" 2>/dev/null' EXIT
for _ in $(seq 1 50); do curl -fsS "$BASE/" >/dev/null 2>&1 && break; sleep 0.2; done

export LK_PORT="$PORT"
step "Playwright api project (headers, routes, pages)" npx playwright test --project=api
step "Playwright chromium project (zero-network, Trusted Types, offline, PoC, screenshots)" npx playwright test --project=chromium
step "kit check.mjs legacy" env LK_VENDOR=public/vendor node kit/check.mjs legacy .
step "kit check.mjs site (390 and 1280)" node kit/check.mjs site . "$BASE"

echo; echo "Screenshots: test-results/screenshots/  Report: test-results/playwright-report/index.html"
echo; cat "$SUMMARY"
if [ "$FAILED" = 0 ]; then echo "GATE PASSED"; else echo "GATE FAILED"; exit 1; fi
