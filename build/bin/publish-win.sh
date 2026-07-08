#!/usr/bin/env bash
# Electerm (netops fork) — one-shot Windows NSIS build + publish via self-hosted HTTP API.
#
# Usage:
#   source ~/.electerm-publish.env && npm run pw
#
# 打包产物固定在 dist/ 目录:
#   dist/Teleterm-{version}-win-x64-installer.exe  ← 安装包
#   dist/release-meta/                             ← version.html + release.json
#
# 如果 dist/ 被锁(Windows 常见: app.asar 被某进程占用):
#   自动改用 dist-output/ 输出,打包完成后把 exe + 元数据拷回 dist/。
#   用户始终从 dist/ 拿产物,路径固定不变。
set -euo pipefail

# ---- locate repo root ----
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$SCRIPT_DIR/../.."

# ---- 0. required env ----
PUBLISH_BASE_URL="${PUBLISH_BASE_URL:-https://itoolcenter.cn}"
UPLOAD_URL="${PUBLISH_BASE_URL%/}/api/release-upload"
: "${PUBLISH_TOKEN:?PUBLISH_TOKEN is required - set it to the shared secret from Django settings}"

echo "[publish] base=$PUBLISH_BASE_URL endpoint=$UPLOAD_URL"

# ---- 1. read version ----
VERSION="$(node -e 'console.log(require("./package.json").version)')"
FILE_NAME="Teleterm-${VERSION}-win-x64-installer.exe"
echo "[publish] version=$VERSION file=$FILE_NAME"

# ---- 2. clean ----
echo "[publish] step 0/5 clean previous build artifacts..."

# 2a. Kill running Teleterm processes (they lock app.asar)
if tasklist 2>/dev/null | grep -qi "Teleterm"; then
  echo "[publish]   killing running Teleterm processes..."
  taskkill //F //IM Teleterm.exe 2>/dev/null || true
  sleep 3
fi

# 2b. Remove all dist-* leftover directories from previous runs
for dir in dist-output dist-v2 dist-rebuild dist3 dist-loong64 dist-fix dist-clean; do
  if [ -d "$dir" ]; then
    echo "[publish]   removing leftover $dir/..."
    rm -rf "$dir" 2>/dev/null || true
  fi
done

# 2c. Remove root electron-builder.json copy (prepare-electron-build.js creates it each time)
rm -f electron-builder.json 2>/dev/null

# 2d. Try to clean the main dist/ directory
#     On Windows, dist/win-unpacked/resources/app.asar may be locked by a
#     lingering process (explorer preview, search indexer, antivirus, etc.)
#     even after taskkill. Strategy:
#       1. rm -rf dist/          → if works, great
#       2. mv dist dist-locked-*  → if works, great (old dir saved for later manual cleanup)
#       3. give up on dist/ → use dist-output/ as fallback
USE_FALLBACK_OUTPUT=false
if [ -d "dist" ]; then
  echo "[publish]   removing dist/..."
  if rm -rf dist 2>/dev/null && [ ! -d "dist" ]; then
    echo "[publish]   dist/ removed."
  elif mv dist "dist-locked-$(date +%Y%m%d%H%M%S)" 2>/dev/null; then
    echo "[publish]   dist/ had locked files, moved to dist-locked-*/"
  else
    echo "[publish]   WARN: dist/ is locked and cannot be moved. Using dist-output/ as fallback."
    USE_FALLBACK_OUTPUT=true
    # Clean whatever we can inside dist/ (exe, meta, etc. — not the locked win-unpacked)
    rm -rf dist/latest dist/v* dist/release-meta dist/*.exe dist/*.blockmap dist/*.yml 2>/dev/null || true
  fi
fi

echo "[publish]   clean done."

# ---- 3. build ----
echo "[publish] step 1/5 build..."
npm run b
npm run pb

# Decide output directory: prefer dist/, fall back to dist-output/
if [ "$USE_FALLBACK_OUTPUT" = true ]; then
  # Temporarily change output in the root electron-builder.json
  sed -i 's/"output": "dist"/"output": "dist-output"/' electron-builder.json
  BUILD_DIR="dist-output"
  echo "[publish]   output → dist-output/ (dist/ was locked)"
else
  BUILD_DIR="dist"
fi

export WORKFLOW_NAME="${WORKFLOW_NAME:-latest}"
ELECTRON_MIRROR="https://npmmirror.com/mirrors/electron/" \
ELECTRON_BUILDER_BINARIES_MIRROR="https://npmmirror.com/mirrors/electron-builder-binaries/" \
  ./node_modules/.bin/electron-builder \
    --win nsis --publish never \
    --config.win.forceCodeSigning=false

# Restore electron-builder.json if we changed it
if [ "$USE_FALLBACK_OUTPUT" = true ]; then
  sed -i 's/"output": "dist-output"/"output": "dist"/' electron-builder.json
fi

# If we built to dist-output/, copy the exe and meta back to dist/ for consistent path
if [ "$USE_FALLBACK_OUTPUT" = true ]; then
  mkdir -p dist
  cp "dist-output/${FILE_NAME}" "dist/" 2>/dev/null || true
  BUILD_DIR="dist"  # metadata generation reads from dist/
fi

# ---- 4. verify artifact ----
DIST_FILE="dist/${FILE_NAME}"
[ -f "$DIST_FILE" ] || { echo "[publish] ERROR: artifact missing: $DIST_FILE"; exit 1; }
SIZE=$(stat -c%s "$DIST_FILE" 2>/dev/null || stat -f%z "$DIST_FILE")
echo "[publish] built $SIZE bytes -> $DIST_FILE"

# ---- 5. generate metadata ----
echo "[publish] step 2/5 gen metadata..."
node build/bin/gen-release-meta.js \
  --base-url "$PUBLISH_BASE_URL" \
  --out-dir "dist/release-meta"

META_DIR="dist/release-meta"
[ -f "$META_DIR/version.html" ] && [ -f "$META_DIR/electerm-github-release.json" ] || {
  echo "[publish] ERROR: metadata not generated"; exit 1
}

# ---- 6. upload (atomic order: exe -> json -> version) ----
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
