/**
 * Generate update metadata for the self-hosted upgrade channel.
 *
 * Outputs two files into <outDir>:
 *   - version.html                  : plain text "v<version>\n"
 *   - electerm-github-release.json  : the schema consumed by the client's
 *                                      update-check.js / download-upgrade.js
 *
 * Three strings MUST be derived from the SAME version:
 *   VERSION_TAG (version.html body)
 *   fileName    (assets[].name AND the real .exe on disk)
 *   the name inside browser_download_url
 * Any divergence breaks the upgrade — the asserts below enforce it.
 *
 * Usage:
 *   node build/bin/gen-release-meta.js [--base-url URL] [--out-dir DIR] [--changelog-file PATH]
 */

const fs = require('fs')
const path = require('path')
const { execSync } = require('child_process')

const ROOT = path.resolve(__dirname, '../..')
const pack = require(path.join(ROOT, 'package.json'))
const builderConf = require(path.join(ROOT, 'electron-builder.json'))

// ---- parse args ----
function arg (name, def) {
  const i = process.argv.indexOf(name)
  return i >= 0 ? process.argv[i + 1] : def
}

const baseUrl = (arg('--base-url') || pack.homepage || '').replace(/\/+$/, '')
const outDir = path.resolve(ROOT, arg('--out-dir') || 'dist/release-meta')
const changelogFile = arg('--changelog-file')

if (!baseUrl) {
  console.error('[gen-meta] missing --base-url and package.json has no homepage')
  process.exit(1)
}

// ---- derive the three canonical strings from ONE version ----
const VERSION = pack.version
const VERSION_TAG = 'v' + VERSION
const PRODUCT = builderConf.productName
const FILE_NAME = `${PRODUCT}-${VERSION}-win-x64-installer.exe`

// hard invariants — abort rather than emit broken metadata
if (!/^\d+\.\d+\.\d+/.test(VERSION)) {
  console.error(`[gen-meta] invalid version: ${VERSION}`)
  process.exit(1)
}
if (!FILE_NAME.endsWith('win-x64-installer.exe')) {
  // download-upgrade.js filter is: r.name.endsWith('win-x64-installer.exe')
  console.error(`[gen-meta] fileName does not end with win-x64-installer.exe: ${FILE_NAME}`)
  process.exit(1)
}

const DIST_DIR_NAME = builderConf.directories.output || 'dist'
const DIST_FILE = path.join(ROOT, DIST_DIR_NAME, FILE_NAME)
if (!fs.existsSync(DIST_FILE)) {
  console.error(`[gen-meta] dist artifact not found: ${DIST_FILE}`)
  console.error('[gen-meta] run `npm run b && npm run pb` + electron-builder first.')
  process.exit(1)
}
const SIZE = fs.statSync(DIST_FILE).size // MUST be the real on-disk size

// ---- changelog resolution (priority order) ----
function resolveChangelog () {
  if (changelogFile && fs.existsSync(changelogFile)) {
    return fs.readFileSync(changelogFile, 'utf8').trim()
  }
  const mdPath = path.join(ROOT, 'CHANGELOG.md')
  if (fs.existsSync(mdPath)) {
    // take the first section under the top heading matching this version, if present;
    // otherwise the whole file is fine as a best-effort body.
    const txt = fs.readFileSync(mdPath, 'utf8')
    return txt.trim()
  }
  // fallback: git log since last tag, one line per commit
  try {
    const log = execSync(
      'git log --no-merges --format=%s -20',
      { cwd: ROOT, encoding: 'utf8' }
    ).trim()
    return log || `release ${VERSION_TAG}`
  } catch (e) {
    return `release ${VERSION_TAG}`
  }
}

const body = resolveChangelog()
const publishedAt = new Date().toISOString()

// ---- emit version.html (plain text, trailing newline) ----
fs.mkdirSync(outDir, { recursive: true })
fs.writeFileSync(path.join(outDir, 'version.html'), VERSION_TAG + '\n', 'utf8')

// ---- emit electerm-github-release.json ----
// Schema is dictated by:
//   src/client/common/update-check.js   -> res.release.body, res.release.published_at
//   src/app/server/download-upgrade.js  -> release.assets[].{name,size,browser_download_url}
const releaseJson = {
  release: {
    name: VERSION_TAG,
    tag_name: VERSION_TAG,
    body,
    published_at: publishedAt,
    assets: [
      {
        name: FILE_NAME,
        size: SIZE,
        browser_download_url: `${baseUrl}/releases/${FILE_NAME}`,
        content_type: 'application/octet-stream'
      }
    ]
  }
}
fs.writeFileSync(
  path.join(outDir, 'electerm-github-release.json'),
  JSON.stringify(releaseJson, null, 2),
  'utf8'
)

console.log('[gen-meta] version    :', VERSION_TAG)
console.log('[gen-meta] file       :', FILE_NAME)
console.log('[gen-meta] size       :', SIZE, 'bytes')
console.log('[gen-meta] download   :', `${baseUrl}/releases/${FILE_NAME}`)
console.log('[gen-meta] out        :', outDir)
console.log('[gen-meta] changelog  :', body.split('\n').length, 'lines')
