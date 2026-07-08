#!/usr/bin/env bash
# Electerm (netops fork) — one-shot Windows NSIS build + publish via self-hosted HTTP API.
#
# Upload goes to your Django endpoint (POST /api/release-upload/), NOT ssh/scp.
# Server side: a Django view that writes the file into the web root, plus nginx
# `client_max_body_size` raised for the exe.
#
# Usage:
#   PUBLISH_TOKEN=把密钥放这里  npm run pw
#   # optional: PUBLISH_BASE_URL=https://itoolcenter.cn
#   # or:  source ~/.electerm-publish.env && npm run pw   (env file, do NOT commit it)
#
# 打包产物固定输出到 dist/ 目录:
#   dist/Teleterm-{version}-win-x64-installer.exe  ← 安装包
#   dist/release-meta/                             ← version.html + release.json
#
# Atomic upload order (DO NOT reorder):
#   1. exe   (big, slow; version.html/json still old -> clients see nothing)
#   2. json  (points to new exe; version.html still old -> clients don't trigger)
#   3. version.html (server does ns.replace -> clients instantly see new version)
set -euo pipefail

# ---- locate repo root (this script lives in build/bin) ----
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$SCRIPT_DIR/../.."

# ---- 0. required env ----
PUBLISH_BASE_URL="${PUBLISH_BASE_URL:-https://itoolcenter.cn}"
UPLOAD_URL="${PUBLISH_BASE_URL%/}/api/release-upload"
: "${PUBLISH_TOKEN:?PUBLISH_TOKEN is required - set it to the shared secret from Django settings}"

echo "[publish] base=$PUBLISH_BASE_URL endpoint=$UPLOAD_URL"

# ---- 1. read version (single source of truth for the whole run) ----
VERSION="$(node -e 'console.log(require("./package.json").version)')"
FILE_NAME="Teleterm-${VERSION}-win-x64-installer.exe"
DIST_DIR="dist"
DIST_FILE="${DIST_DIR}/${FILE_NAME}"
echo "[publish] version=$VERSION file=$FILE_NAME"

# ---- 2. clean: kill running app + remove all previous build artifacts ----
echo "[publish] step 0/5 clean previous build artifacts..."

# 2a. Kill running Teleterm processes (they lock dist/win-unpacked/resources/app.asar)
if tasklist 2>/dev/null | grep -qi "Teleterm"; then
  echo "[publish]   killing running Teleterm processes..."
  taskkill //F //IM Teleterm.exe 2>/dev/null || true
  sleep 3
fi

# 2b. Remove all dist-* leftover directories from previous runs
for dir in dist-v2 dist-rebuild dist3 dist-loong64 dist-fix dist-clean; do
  if [ -d "$dir" ]; then
    echo "[publish]   removing leftover $dir/..."
    rm -rf "$dir" 2>/dev/null || true
  fi
done

# 2c. Remove root electron-builder.json copy (prepare-electron-build.js creates it each time)
rm -f electron-builder.json 2>/dev/null

# 2d. Clean the main dist/ directory
#     electron-builder requires a clean dist/ to write into.
#     On Windows, dist/win-unpacked/resources/app.asar may still be locked
#     by a lingering process even after taskkill. If rm -rf fails,
#     rename the locked dist/ to dist-locked-{timestamp} and create a fresh one.
if [ -d "$DIST_DIR" ]; then
  echo "[publish]   removing $DIST_DIR/..."
  if rm -rf "$DIST_DIR" 2>/dev/null; then
    echo "[publish]   $DIST_DIR/ removed."
  else
    # rm failed — some file inside dist/ is locked
    TIMESTAMP="$(date +%Y%m%d%H%M%S)"
    LOCKED_DIR="dist-locked-${TIMESTAMP}"
    echo "[publish]   WARN: $DIST_DIR/ has locked files, renaming to $LOCKED_DIR/"
    mv "$DIST_DIR" "$LOCKED_DIR" 2>/dev/null || {
      echo "[publish]   ERROR: cannot rename $DIST_DIR/ either. Close all apps that may lock it and retry."
      exit 1
    }
    echo "[publish]   locked dir saved as $LOCKED_DIR/ (safe to delete later when unlocked)"
  fi
fi

echo "[publish]   clean done."

# ---- 3. build (reuse the known-good pipeline) ----
echo "[publish] step 1/5 build..."
npm run b
npm run pb

# electron-builder.json 的 win/mac/linux publish.channel 是 "${env.WORKFLOW_NAME}";
# 即便带 --publish never,electron-builder 在构建期仍会展开该占位符,未定义则报
# "cannot expand pattern ${env.WORKFLOW_NAME}: env WORKFLOW_NAME is not defined"。
# 本地/手动发布一律取 latest(与 GitHub provider 默认 channel 一致)。
export WORKFLOW_NAME="${WORKFLOW_NAME:-latest}"
ELECTRON_MIRROR="https://npmmirror.com/mirrors/electron/" \
ELECTRON_BUILDER_BINARIES_MIRROR="https://npmmirror.com/mirrors/electron-builder-binaries/" \
  ./node_modules/.bin/electron-builder \
    --win nsis --publish never \
    --config.win.forceCodeSigning=false

# ---- 4. verify artifact ----
[ -f "$DIST_FILE" ] || { echo "[publish] ERROR: artifact missing: $DIST_FILE"; exit 1; }
SIZE=$(stat -c%s "$DIST_FILE" 2>/dev/null || stat -f%z "$DIST_FILE")
echo "[publish] built $SIZE bytes -> $DIST_FILE"

# ---- 5. generate version.html + release.json ----
echo "[publish] step 2/5 gen metadata..."
node build/bin/gen-release-meta.js \
  --base-url "$PUBLISH_BASE_URL" \
  --out-dir "${DIST_DIR}/release-meta"

META_DIR="${DIST_DIR}/release-meta"
[ -f "$META_DIR/version.html" ] && [ -f "$META_DIR/electerm-github-release.json" ] || {
  echo "[publish] ERROR: metadata not generated"; exit 1
}

# ---- 6. upload via HTTP (atomic order: exe -> json -> version) ----
echo "[publish] step 3/5 upload exe..."
curl -fsS -X POST "$UPLOAD_URL" \
  -H "Authorization: Bearer $PUBLISH_TOKEN" \
  -F "target=exe" \
  -F "file=@${DIST_FILE}" \
  --max-time 600

echo "[publish] step 4/5 upload json..."
curl -fsS -X POST "$UPLOAD_URL" \
  -H "Authorization: Bearer $PUBLISH_TOKEN" \
  -F "target=json" \
  -F "file=@${META_DIR}/electerm-github-release.json"

echo "[publish] step 5/5 upload version.html (atomic commit)..."
curl -fsS -X POST "$UPLOAD_URL" \
  -H "Authorization: Bearer $PUBLISH_TOKEN" \
  -F "target=version" \
  -F "file=@${META_DIR}/version.html"

echo "[publish] DONE"
echo "[publish] artifact: $DIST_FILE"
echo "[publish] verify: curl -s $PUBLISH_BASE_URL/version.html"
