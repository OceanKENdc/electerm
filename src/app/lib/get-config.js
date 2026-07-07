const { dbAction } = require('./db')
const defaultSetting = require('../common/config-default')
const getPort = require('./get-port')
const { userConfigId, userNoEncryptConfigId } = require('../common/constants')
const generate = require('../common/uid')
const globalState = require('./glob-state')
const { migrateDefaults } = require('./migrate-defaults')

exports.getConfig = async (inited) => {
  const userConfig = await dbAction('data', 'findOne', {
    _id: userConfigId
  }) || {}
  const requireAuth = userConfig.hashedPassword
  delete userConfig._id
  delete userConfig.host
  delete userConfig.terminalTypes
  delete userConfig.tokenElecterm
  delete userConfig.hashedPassword
  delete userConfig.salt

  // 一次性默认值漂移：老用户 db 里的旧内置默认值覆盖了新 defaultSetting，
  // 导致新功能（3024 Day 主题、qwen3 体验 AI）不可见。
  // 只漂移"仍等于旧内置默认"的字段，用户自定义过的绝不碰。
  // 漂移后直接 db 写回（不走 saveUserConfig，避免循环依赖）。
  const { config: migrated, changed } = migrateDefaults(userConfig)
  if (changed) {
    // 读完整 db 记录（含 hashedPassword/salt 等 getConfig 已删的字段），
    // 只覆盖漂移过的字段，避免 REPLACE INTO 丢掉密码保护等敏感字段。
    const fullRow = await dbAction('data', 'findOne', {
      _id: userConfigId
    }) || {}
    await dbAction('data', 'update', {
      _id: userConfigId
    }, {
      ...fullRow,
      ...migrated
    }, {
      upsert: true
    })
  }

  const port = inited
    ? globalState.get('config').port
    : await getPort()
  const config = {
    ...defaultSetting,
    ...migrated,
    requireAuth,
    port,
    tokenElecterm: inited ? globalState.get('config').tokenElecterm : generate()
  }
  return {
    userConfig: migrated,
    config
  }
}

exports.getDbConfig = async () => {
  const userConfig = await dbAction('data', 'findOne', {
    _id: userConfigId
  }) || {}
  return userConfig
}

exports.getUserConfigNoEnc = async () => {
  const userConfig = await dbAction('data', 'findOne', {
    _id: userNoEncryptConfigId
  }) || {}
  return userConfig
}
