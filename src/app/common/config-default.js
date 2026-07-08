const defaultSettings = require('./default-setting')

module.exports = exports.default = {
  keepaliveInterval: 10000,
  rightClickSelectsWord: false,
  pasteWhenContextMenu: false,
  ctrlOrMetaOpenTerminalLink: false,
  ...defaultSettings,
  terminalTimeout: 5000,
  enableGlobalProxy: false,
  zoom: 1,
  debug: false,
  theme: '3024day',
  aiMode: 'trial', // 'trial' 内置体验 API | 'custom' 用户自定义配置
  syncSetting: {
    lastUpdateTime: Date.now(),
    autoSync: false,
    autoSyncInterval: 0,
    autoSyncDirection: 'upload'
  },
  commandGate: {
    strictness: 'standard', // 'strict' | 'standard' | 'loose'
    dangerVerbs: [], // 用户自定义高危动词(叠加厂商/全局默认)
    whitelist: [] // 免确认命令(整命令精确匹配,忽略大小写)
  },
  keyword2FA: 'verification code,otp,one-time,two-factor,2fa,totp,authenticator,duo,yubikey,security code,mfa,passcode',

  host: '127.0.0.1'
}
