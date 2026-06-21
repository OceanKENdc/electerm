const { exec, execSync } = require('child_process')
const fs = require('fs')
const path = require('path')
const babel = require('@babel/core')
const browserslist = require('browserslist')
const log = require('../common/log')
const { isDev } = require('./config')

function getTargetBrowsers () {
  const supportedBrowsers = browserslist()
  const es6ModuleBrowsers = browserslist('supports es6-module')
  const notSupportEs6Module = supportedBrowsers.filter(
    (item) => !es6ModuleBrowsers.includes(item)
  )
  const chromeVersions = notSupportEs6Module
    .filter((item) => item.startsWith('chrome '))
    .map((item) => item.split(' ')[1])
  return Math.min(...chromeVersions) + 1
}

function esMainModule (v) {
  return v <= getTargetBrowsers()
}

function babelTransform (code) {
  return babel.transformSync(code, {
    presets: [
      ['@babel/preset-react', { runtime: 'automatic' }]
    ],
    plugins: [
      '@babel/plugin-syntax-dynamic-import',
      '@babel/plugin-transform-optional-chaining',
      '@babel/plugin-transform-nullish-coalescing-operator'
    ],
    ast: false,
    compact: false
  }).code
}

function getNonModuleScripts () {
  const gitCommand = process.platform === 'win32' ? 'git.cmd' : 'git'
  const v = Number(
    execSync(`${gitCommand} rev-list --count HEAD`).toString().trim()
  )
  const arr = []
  const needFindModule = !isDev && esMainModule(v)
  const findModule = require('./find-module')
  if (needFindModule) {
    arr.push(findModule)
  }
  return {
    needFindModule,
    arr
  }
}

function getFiles (dir, prefix = '') {
  const entries = fs.readdirSync(dir, { withFileTypes: true })
  const result = []

  for (const entry of entries) {
    const relativePath = prefix ? `${prefix}/${entry.name}` : entry.name
    const fullPath = path.join(dir, entry.name)

    if (entry.isDirectory()) {
      result.push(...getFiles(fullPath, relativePath))
    } else if (entry.name.endsWith('.mjs')) {
      result.push(fullPath)
    }
  }

  return result
}

async function findEntryFile (name) {
  if (isDev) {
    return false
  }
  const { needFindModule } = getNonModuleScripts()
  if (!needFindModule) {
    return false
  }
  const srcPath = path.resolve(__dirname, '../../node_modules', name)
  const distPath = path.resolve(__dirname, '../../work/app', name)

  try {
    const files = getFiles(srcPath)

    for (const file of files) {
      const relativePath = path.relative(srcPath, file)
      const outputPath = path.join(distPath, relativePath.replace('.mjs', '.js'))

      const code = fs.readFileSync(file, 'utf-8')
      const result = babelTransform(code)
      fs.mkdirSync(path.dirname(outputPath), { recursive: true })
      fs.writeFileSync(outputPath, result, 'utf-8')
    }

    log.info(`Processed all .mjs files from ${name} to dist`)
  } catch (e) {
    log.error('error at find-entry-file')
    log.error(e)
  }
}

module.exports = findEntryFile
