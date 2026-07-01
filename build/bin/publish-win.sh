#!/usr/bin/env bash
# Electerm (netops fork) — one-shot Windows NSIS build + publish to self-hosted server.
#
# Usage:
#   PUBLISH_HOST=deploy@itoolcenter.cn npm run pw
#   # optional: PUBLISH_PATH=/var/www/itoolcenter  PUBLISH_BASE_URL=https://itoolcenter.cn
#   # optional: PUBLISH_SSH_PORT=22  PUBLISH_SCP_OPTS="-i ~/.ssh/id_rsa"
#   # or:  source ~/.electerm-publish.env && npm run pw   (env file, do NOT commit it)
#
# Atomic upload order (DO NOT reorder):
#   1. exe   (big, slow; version.html/json still old -> clients see nothing)
#   2. json  (points to new exe; version.html still old -> clients don't trigger)
#   3. version.html (atomic mv -> clients instantly see new version, full chain ready)
set -euo pipefail

# ---- locate repo root (this script lives in build/bin) ----
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$SCRIPT_DIR/../.."

# ---- 0. required env ----
if [ -z "${PUBLISH_HOST:-}" ]; then
  echo "[publish] ERROR: set PUBLISH_HOST, e.g.  PUBLISH_HOST=deploy@itoolcenter.cn npm run pw"
  echo "[publish]        or put it in ~/.electerm-publish.env and 'source' it first."
  exit 1
fi
PUBLISH_PATH="${PUBLISH_PATH:-/var/www/itoolcenter}"
PUBLISH_BASE_URL="${PUBLISH_BASE_URL:-https://itoolcenter.cn}"
SSH_PORT="${PUBLISH_SSH_PORT:-22}"
SCP_OPTS="${PUBLISH_SCP_OPTS:-}"   # e.g. -i /path/to/key  -o StrictHostKeyChecking=no

echo "[publish] host=$PUBLISH_HOST path=$PUBLISH_PATH base=$PUBLISH_BASE_URL"

# ---- 1. read version (single source of truth for the whole run) ----
VERSION="$(node -p "require('./package.json').version")"
FILE_NAME="Teleterm-${VERSION}-win-x64-installer.exe"
DIST_FILE="dist/${FILE_NAME}"
echo "[publish] version=$VERSION file=$FILE_NAME"

# ---- 2. build (reuse the known-good pipeline incl. the 5 fixed pitfalls) ----
echo "[publish] step 1/4 build..."
npm run b
npm run pb
ELECTRON_MIRROR="https://npmmirror.com/mirrors/electron/" \
ELECTRON_BUILDER_BINARIES_MIRROR="https://npmmirror.com/mirrors/electron-builder-binaries/" \
  ./node_modules/.bin/electron-builder \
    --win nsis --publish never \
    --config.win.signAndEditExecutable=false

# ---- 3. verify artifact ----
[ -f "$DIST_FILE" ] || { echo "[publish] ERROR: artifact missing: $DIST_FILE"; exit 1; }
SIZE=$(stat -c%s "$DIST_FILE" 2>/dev/null || stat -f%z "$DIST_FILE")
echo "[publish] built $SIZE bytes -> $DIST_FILE"

# ---- 4. generate version.html + release.json ----
echo "[publish] step 2/4 gen metadata..."
node build/bin/gen-release-meta.js \
  --base-url "$PUBLISH_BASE_URL" \
  --out-dir dist/release-meta

META_DIR="dist/release-meta"
[ -f "$META_DIR/version.html" ] && [ -f "$META_DIR/electerm-github-release.json" ] || {
  echo "[publish] ERROR: metadata not generated"; exit 1
}

# ---- 5. ensure remote dirs (idempotent) ----
echo "[publish] step 3/4 ensure remote dirs..."
ssh -p "$SSH_PORT" $SCP_OPTS "$PUBLISH_HOST" \
  "mkdir -p '$PUBLISH_PATH/data' '$PUBLISH_PATH/releases'"

# ---- 6. atomic upload (exe -> json -> version.html) ----
echo "[publish] step 4/4 upload..."

echo "[publish]   - exe"
scp -P "$SSH_PORT" $SCP_OPTS "$DIST_FILE" \
  "$PUBLISH_HOST:$PUBLISH_PATH/releases/${FILE_NAME}"

echo "[publish]   - release.json"
scp -P "$SSH_PORT" $SCP_OPTS \
  "$META_DIR/electerm-github-release.json" \
  "$PUBLISH_HOST:$PUBLISH_PATH/data/electerm-github-release.json"

echo "[publish]   - version.html (atomic)"
scp -P "$SSH_PORT" $SCP_OPTS \
  "$META_DIR/version.html" \
  "$PUBLISH_HOST:$PUBLISH_PATH/version.html.new"
ssh -p "$SSH_PORT" $SCP_OPTS "$PUBLISH_HOST" \
  "mv -f '$PUBLISH_PATH/version.html.new' '$PUBLISH_PATH/version.html'"

echo "[publish] DONE"
echo "[publish] verify: curl -s $PUBLISH_BASE_URL/version.html"
