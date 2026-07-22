// export install src
const {
  isWin,
  isMac
} = require('../common/runtime-constants')

// All current build assets are x64-only; macOS ARM uses the x64 dmg via
// Rosetta. Note: deliberately NOT including `isArm` in the Mac branch —
// otherwise a Linux ARM host (e.g. Raspberry Pi 64-bit) would be wrongly
// routed to mac-x64.dmg and break the auto-upgrade flow.
let init = 'not-inited'
if (isWin) {
  init = 'win-x64-installer.exe'
} else if (isMac) {
  init = 'mac-x64.dmg'
} else {
  init = 'linux-x64.tar.gz'
}
module.exports = init
