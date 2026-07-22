/**
 * download upgrade class
 */

const fs = require('fs')
const { resolve } = require('path')
const _ = require('../lib/lodash.js')
const rp = require('axios')
const { packInfo, tempDir } = require('../common/runtime-constants')
const installSrc = require('../lib/install-src')
const { fsExport } = require('../lib/fs')
const { createProxyAgent } = require('../lib/proxy-agent')
const { openFile, rmrf } = fsExport
const log = require('../common/log')
const globalState = require('./global-state')
const compare = require('../common/version-compare')

rp.defaults.proxy = false

// Legal semantic version: optional v prefix + x.y.z. Used to filter out proxy
// interception pages / empty content / malformed tag_name values.
const VERSION_RE = /^v?\d+\.\d+\.\d+$/

function isValidVersion (s) {
  return typeof s === 'string' && VERSION_RE.test(s.trim())
}

// Decide whether to proceed with the download. Returns true only when the
// remote version is strictly newer than the local one. If either version is
// invalid we conservatively fall through to download (preserves the original
// best-effort behavior instead of silently blocking upgrades).
function shouldDownload (localVersion, remoteVersion) {
  if (!isValidVersion(remoteVersion) || !isValidVersion(localVersion)) {
    return true
  }
  const remote = remoteVersion.trim().replace(/^v/, '')
  const local = String(localVersion).trim().replace(/^v/, '')
  return compare(remote, local) > 0
}

function getReleaseInfo (
  filter, releaseInfoUrl, agent
) {
  const conf = {
    url: releaseInfoUrl,
    timeout: 15000
  }
  if (agent) {
    conf.httpsAgent = agent
  }
  return rp(conf)
    .then((res) => {
      const release = res.data && res.data.release
      if (!release) {
        return undefined
      }
      // Attach the matched asset so callers can read both tag_name (for
      // version comparison) and the browser_download_url / size.
      const asset = (release.assets || []).filter(filter)[0]
      return asset ? { release, asset } : undefined
    })
}

class Upgrade {
  constructor (options) {
    this.options = options
  }

  async init () {
    const {
      id,
      ws,
      proxy
    } = this.options
    const agent = createProxyAgent(proxy)
    const releaseInfoUrl = `${packInfo.homepage}/data/electerm-github-release.json?_=${+new Date()}`
    const filter = r => {
      return r.name.endsWith(installSrc)
    }
    // if (isWin) {
    //   filter = r => /electerm-\d+\.\d+\.\d+-win-x64\.tar\.gz/.test(r.name)
    // } else if (isArm) {
    //   filter = r => {
    //     return /arm64\.dmg$/.test(r.name)
    //   }
    // } else if (isMac) {
    //   filter = r => {
    //     return /mac\.dmg$/.test(r.name)
    //   }
    // }
    const releaseInfo = await getReleaseInfo(filter, releaseInfoUrl, agent)
      .catch(err => this.onError(err, id, ws))
    if (!releaseInfo) {
      return
    }
    const { release, asset } = releaseInfo
    // Version gate: never download when the remote release is not strictly
    // newer than the running build. Prevents accidental "upgrades" to the
    // same version (wasted bandwidth) or to an older one (regression).
    if (!shouldDownload(packInfo.version, release.tag_name)) {
      ws.s({
        id: 'upgrade:up-to-date:' + id,
        data: {
          local: packInfo.version,
          remote: release.tag_name
        }
      })
      return
    }
    const localPath = resolve(tempDir, asset.name)
    const remotePath = asset.browser_download_url
    await rmrf(localPath).catch(log.error)
    const { size } = asset
    this.id = id
    this.localPath = localPath
    this.expectedSize = size
    const readSteam = await rp({
      url: remotePath,
      httpsAgent: agent,
      responseType: 'stream',
      timeout: 1000 * 60 * 5
    })
      .then(r => r.data)
      .catch(err => {
        this.onError(err, id, ws)
      })
    if (!readSteam) {
      return
    }
    const writeSteam = fs.createWriteStream(localPath)

    let count = 0

    this.pausing = false

    this.onData = _.throttle((count) => {
      if (this.onDestroy) {
        return
      }

      ws.s({
        id: 'upgrade:data:' + id,
        data: Math.floor(count * 100 / size)
      })
    }, 1000)

    readSteam.on('data', chunk => {
      const res = writeSteam.write(chunk)
      if (res) {
        count += chunk.length
        this.onData(count)
      } else {
        readSteam.pause()
        writeSteam.once('drain', () => {
          count += chunk.length
          this.onData(count)
          if (!this.pausing) {
            readSteam.resume()
          }
        })
      }
    })

    readSteam.on('close', () => {
      writeSteam.end('', () => this.onEnd(id, ws))
    })

    readSteam.on('error', (err) => this.onError(err, id, ws))

    this.readSteam = readSteam
    this.writeSteam = writeSteam
    this.ws = ws
    this.destroy = this.destroy.bind(this)
  }

  onEnd (id, ws) {
    if (this.onDestroy) {
      return
    }
    // Validate the downloaded file size against the value declared in the
    // release manifest. A mismatch indicates a truncated / corrupt download
    // (network drop, proxy truncation, disk full). Abort instead of opening
    // a broken installer.
    try {
      const stats = fs.statSync(this.localPath)
      if (this.expectedSize && stats.size !== this.expectedSize) {
        this.onError(
          new Error(`Download size mismatch: expected ${this.expectedSize}, got ${stats.size}`),
          id,
          ws
        )
        return
      }
    } catch (err) {
      this.onError(err, id, ws)
      return
    }
    openFile(this.localPath)
    process.send({
      showFileInFolder: this.localPath
    })
    ws.s({
      id: 'transfer:end:' + id,
      data: this.dir
    })
  }

  onError (err, id, ws) {
    ws.s({
      wid: 'upgrade:err:' + id,
      error: {
        message: err.message,
        stack: process.env.NODE_ENV === 'development' ? err.stack : undefined
      }
    })
  }

  pause () {
    this.pausing = true
    this.readSteam.pause()
  }

  resume () {
    this.pausing = false
    this.readSteam.resume()
  }

  destroy () {
    this.onDestroy = true
    this.readSteam && this.readSteam.destroy()
    this.ws && this.ws.close()
    globalState.removeUpgradeInst(this.id)
  }

  // end
}

exports.Upgrade = Upgrade
exports.shouldDownload = shouldDownload
exports.isValidVersion = isValidVersion
