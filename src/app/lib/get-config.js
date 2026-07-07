const { dbAction } = require('./db')
const defaultSetting = require('../common/config-default')
const getPort = require('./get-port')
const { userConfigId, userNoEncryptConfigId } = require('../common/constants')
const generate = require('../common/uid')
const globalState = require('./glob-state')
const log = require('../common/log')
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
  // 漂移结果含 defaultsMigrated 标记：写回 db 防止下次重复漂移（尤其防止用户主动选回旧默认后被反复改回）。
  const { userConfig: migrated, changed } = migrateDefaults(userConfig)
  if (changed) {
    // 写回 db 失败不应阻断启动：用内存中的 migrated 继续构造 config 返回，下次启动再尝试。
    try {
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
      log.info('[migrate-defaults] 一次性默认值漂移已写回 db')
    } catch (e) {
      log.error('[migrate-defaults] 漂移写回 db 失败，本次跳过，下次启动重试', e)
    }
  }

  // defaultsMigrated 是 db 内部标记，不应进入运行时 config
  const { defaultsMigrated, ...userConfigForMerge } = migrated

  const port = inited
    ? globalState.get('config').port
    : await getPort()
  const config = {
    ...defaultSetting,
    ...userConfigForMerge,
    requireAuth,
    port,
    tokenElecterm: inited ? globalState.get('config').tokenElecterm : generate()
  }
  return {
    userConfig: userConfigForMerge,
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
