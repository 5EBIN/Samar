#!/usr/bin/env bash
# Two real builds for tests/e2e/update-reload.spec.ts: build A and build B, which differ only in their build id.
#   bash scripts/update-e2e-builds.sh [dir]   (default .cache/update-e2e) then
#   LK_UPDATE_A=<dir>/a LK_UPDATE_B=<dir>/b npx playwright test tests/e2e/update-reload.spec.ts --project=chromium
set -euo pipefail
cd "$(dirname "$0")/.."
dir="${1:-.cache/update-e2e}"
mkdir -p "$dir"
for id in a b; do
  LK_BUILD_ID="e2e-$id" npm run build >/dev/null
  rm -rf "${dir:?}/$id" && cp -r out "$dir/$id"
done
node scripts/build-id.mjs >/dev/null # put the normal id back for the next build
echo "LK_UPDATE_A=$dir/a LK_UPDATE_B=$dir/b"
