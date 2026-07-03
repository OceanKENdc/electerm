/**
 * prepare the files to be packed
 */

const pack = require('../../package.json')
const os = require('os')
const { resolve } = require('path')
const { version } = pack
const { mkdir, rm, exec, echo, cp } = require('shelljs')
const dir = 'dist/v' + version
const cwd = process.cwd()

const platform = os.platform()
const isWin = platform === 'win32'

pack.main = 'app.js'
delete pack.scripts
delete pack.standard
delete pack.files
delete pack.engines
delete pack.preferGlobal

if (isWin) {
  delete pack.dependencies['node-bash']
} else {
  delete pack.dependencies['node-powershell']
}
// Test-only dep that leaked into `dependencies` upstream — must never ship.
delete pack.dependencies['@playwright/test']

echo('start pack prepare')
// echo('install test deps')
// exec(`PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 npm i -D -E playwright@1.28.1 --no-save && npm i -D -E @playwright/test@1.28.1 --no-save`)
const timeStart = +new Date()
rm('-rf', dir)
rm('-rf', 'dist/latest')

mkdir('-p', dir)
mkdir('-p', 'dist/latest')
cp('-r', 'src/app', 'work/')
rm('-rf', 'work/app/user-config.json')
rm('-rf', 'work/app/localstorage.json')
rm('-rf', 'work/app/nohup.out')
rm('-rf', 'work/app/assets/js/index*')
rm('-rf', 'work/app/assets/js/*.txt')
rm('-rf', 'node_modules/cpu-features')

require('fs').writeFileSync(
  resolve(__dirname, '../../work/app/package.json'),
  JSON.stringify(
    pack, null, 2
  )
)

const installRes = exec(`cd work/app && npm i --omit=dev --ignore-scripts && cd ${cwd}`)
if (installRes.code !== 0) {
  echo('prepare: FATAL npm install failed in work/app (see stdout/stderr above)')
  process.exit(1)
}

// Reuse root's prebuilt node-pty native binaries instead of letting
// electron-builder's @electron/rebuild recompile node-pty inside work/app.
// node-pty's deps/winpty/src/winpty.gyp runs `cmd /c "cd shared && GetCommitHash.bat"`
// at gyp-load time, which fails under @electron/rebuild. The root copy is already
// built for the correct Electron 41 ABI (x64--145) by build/bin/post-install.js,
// so copying it makes @electron/rebuild see a matching build and skip node-pty.
if (isWin) {
  const fsOk = require('fs')
  const ptySrc = resolve(__dirname, '../../node_modules/node-pty/build')
  const ptyDst = resolve(__dirname, '../../work/app/node_modules/node-pty/build')
  if (fsOk.existsSync(ptySrc)) {
    if (fsOk.existsSync(ptyDst)) {
      rm('-rf', ptyDst)
    }
    cp('-R', ptySrc, ptyDst)
    echo('prepare: copied prebuilt node-pty binaries into work/app (ABI x64--145)')
  } else {
    echo('prepare: WARN root node-pty/build not found — native pty may fail to load')
  }
}
rm('-rf', 'work/app/node_modules/.bin')
// Remove axios browser/ESM builds and unnecessary files (keep only lib/ and node CJS)
rm('-rf', 'work/app/node_modules/axios/dist/esm')
rm('-rf', 'work/app/node_modules/axios/dist/browser')
rm('-rf', 'work/app/node_modules/axios/dist/*.js')
rm('-rf', 'work/app/node_modules/axios/dist/*.map')
rm('-rf', 'work/app/node_modules/axios/dist/node/*.map')
rm('-rf', 'work/app/node_modules/axios/index.d.cts')
rm('-rf', 'work/app/node_modules/axios/lib')

// Remove cpu-features after npm prune to prevent rebuild issues
rm('-rf', 'node_modules/cpu-features')
rm('-rf', 'work/app/node_modules/cpu-features')

// Clean up node-pty platform-specific files to reduce bundle size
if (isWin) {
  // On Windows, remove Unix-specific files
  rm('-rf', 'work/app/node_modules/node-pty/lib/unixTerminal.js')
  rm('-rf', 'work/app/node_modules/node-pty/lib/unixTerminal.js.map')
  rm('-rf', 'work/app/node_modules/node-pty/lib/unixTerminal.test.js')
  rm('-rf', 'work/app/node_modules/node-pty/lib/unixTerminal.test.js.map')
  rm('-rf', 'work/app/node_modules/node-pty/build/pty.target.mk')
  rm('-rf', 'work/app/node_modules/node-pty/build/spawn-helper.target.mk')
  rm('-rf', 'work/app/node_modules/node-pty/build/binding.Makefile')
  rm('-rf', 'work/app/node_modules/node-pty/build/gyp-mac-tool')
} else {
  // On Linux/Mac, remove Windows-specific files
  rm('-rf', 'work/app/node_modules/node-pty/lib/conpty_console_list_agent.js')
  rm('-rf', 'work/app/node_modules/node-pty/lib/conpty_console_list_agent.js.map')
  rm('-rf', 'work/app/node_modules/node-pty/lib/windowsConoutConnection.js')
  rm('-rf', 'work/app/node_modules/node-pty/lib/windowsConoutConnection.js.map')
  rm('-rf', 'work/app/node_modules/node-pty/lib/windowsPtyAgent.js')
  rm('-rf', 'work/app/node_modules/node-pty/lib/windowsPtyAgent.js.map')
  rm('-rf', 'work/app/node_modules/node-pty/lib/windowsPtyAgent.test.js')
  rm('-rf', 'work/app/node_modules/node-pty/lib/windowsPtyAgent.test.js.map')
  rm('-rf', 'work/app/node_modules/node-pty/lib/windowsTerminal.js')
  rm('-rf', 'work/app/node_modules/node-pty/lib/windowsTerminal.js.map')
  rm('-rf', 'work/app/node_modules/node-pty/lib/windowsTerminal.test.js')
  rm('-rf', 'work/app/node_modules/node-pty/lib/windowsTerminal.test.js.map')
  rm('-rf', 'work/app/node_modules/node-pty/deps/winpty')
}

// Remove all test files from node-pty to reduce bundle size
rm('-rf', 'work/app/node_modules/node-pty/lib/*.test.js')
rm('-rf', 'work/app/node_modules/node-pty/lib/*.test.js.map')
rm('-rf', 'work/app/node_modules/node-pty/lib/testUtils.test.js')
rm('-rf', 'work/app/node_modules/node-pty/lib/testUtils.test.js.map')

// yarn auto clean (non-fatal: only shrinks bundle, missing yarn is OK)
cp('-r', 'build/bin/.yarnclean', 'work/app/')
const yarnRes = exec(`cd work/app && yarn generate-lock-entry > yarn.lock && yarn autoclean --force && cd ${cwd}`)
if (yarnRes.code !== 0) {
  echo('prepare: WARN yarn autoclean skipped/failed (non-fatal, bundle may be slightly larger)')
}
rm('-rf', 'work/app/.yarnclean')
rm('-rf', 'work/app/package-lock.json')
rm('-rf', 'work/app/yarn.lock')

// Final gate: EVERY production dependency must actually resolve — not just
// exist as a directory. This blocks the two ways node_modules ends up broken:
//   (a) `npm i` finishing half-installed (root cause of the 7/2 build whose
//       app.asar shipped without electron-log → "Cannot find module
//       'electron-log'" crash on launch);
//   (b) yarn autoclean stripping a package's main entry but leaving its folder.
// require.resolve follows Node's full resolution (main/exports/extensions)
// without executing any code, so it is safe and accurate.
const nmDir = resolve(__dirname, '../../work/app/node_modules')
const allDeps = Object.keys(pack.dependencies || {})
const missing = allDeps.filter(p => {
  try {
    require.resolve(p, { paths: [nmDir] })
    return false
  } catch (e) {
    return true
  }
})
// node-pty's JS entry resolving only proves the package is present; its native
// .node binary must come from the node-pty/build copy step above. Assert it.
if (isWin && !require('fs').existsSync(resolve(nmDir, 'node-pty/build'))) {
  missing.push('node-pty/build (native binaries)')
}
if (missing.length) {
  echo('prepare: FATAL — these production deps failed to resolve in work/app/node_modules:')
  missing.forEach(p => echo('          - ' + p))
  echo('prepare: npm install in work/app was incomplete, or yarn autoclean stripped a needed file.')
  echo('         Delete work/ and re-run `npm run b`. Do NOT build an installer from this state.')
  process.exit(1)
}
echo(`prepare: all ${allDeps.length} production deps verified resolvable in work/app/node_modules`)

require('./clean-empty-folders').main()

const endTime = +new Date()
echo(`done pack prepare in ${(endTime - timeStart) / 1000} s`)
