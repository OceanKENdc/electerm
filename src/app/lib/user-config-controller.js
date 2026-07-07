/**
 * user-controll.json controll
 */

const { dbAction } = require('./db')
const { userConfigId, userNoEncryptConfigId } = require('../common/constants')
const { getDbConfig } = require('./get-config')
const globalState = require('./glob-state')

const configNoEncryptFields = ['allowMultiInstance']

function hasNoEncryptFields (userConfig) {
  for (const f of configNoEncryptFields) {
    if (f in userConfig) {
      return true
    }
  }
  return false
}

// 写 userConfigId 记录的统一入口：内部先 getDbConfig() 读完整 db 记录，
// 再三路合并 {...conf, ...userConfig}，确保 hashedPassword/salt/defaultsMigrated
// 等不在 store.config 里的字段不被 REPLACE INTO 整行覆盖丢失。
// ⚠️ 任何写 userConfigId 的逻辑都必须走本函数，或自行先 findOne 完整记录再合并，
//    严禁直接 dbAction('data','update', {_id: userConfigId}, partial, {upsert:true})——
//    那会整行替换，丢失密码保护与漂移标记。
exports.saveUserConfig = async (userConfig) => {
  const q = {
    _id: userConfigId
  }
  delete userConfig.host
  delete userConfig.terminalTypes
  delete userConfig.tokenElecterm
  delete userConfig.server
  delete userConfig.port
  globalState.update('config', userConfig)
  const conf = await getDbConfig()
  if (hasNoEncryptFields(userConfig)) {
    const q1 = {
      _id: userNoEncryptConfigId
    }
    const noEncryptConfig = {}
    for (const f of configNoEncryptFields) {
      if (f in userConfig) {
        noEncryptConfig[f] = userConfig[f]
      }
    }
    await dbAction('data', 'update', q1, noEncryptConfig, {
      upsert: true
    })
  }
  return dbAction('data', 'update', q, {
    ...q,
    ...conf,
    ...userConfig
  }, {
    upsert: true
  })
}
