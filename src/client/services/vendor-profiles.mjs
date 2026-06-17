// 厂商元数据 — 单一来源,被 vendor-detector / command-gate / device-output-handler / AI 系统提示共享
// 不穷举命令表;commonReadCommands 只列高频只读命令,具体命令靠 AI + diagnoseGuide

export const vendorProfiles = {
  huawei: {
    label: '华为',
    detect: {
      resourceTypes: ['NE40E', 'MA5680T', 'MA5683T', 'MA5608T', 'MA5800', 'AR', 'S5700'],
      promptKeywords: ['Huawei', 'VRP', 'Versatile Routing Platform']
    },
    promptPatterns: [/^<[^>]+>$/, /^\[[^\]]+\]$/], // <> 用户视图 / [] 系统视图
    pager: 'screen-length 0 temporary',
    dangerVerbs: ['shutdown', 'undo', 'reset', 'reboot', 'clear', 'force', 'delete', 'format'],
    commonReadCommands: [
      'display version', 'display current-configuration', 'display ip interface brief',
      'display interface brief', 'display device', 'display logbuffer',
      'display cpu-usage', 'display memory-usage', 'display alarm all',
      'display ont info', 'display access-user'
    ],
    diagnoseGuide: '排查思路:display cpu-usage / memory / alarm all → display interface brief → display logbuffer'
  },
  hillstone: {
    label: '山石',
    detect: {
      resourceTypes: ['SG-6000', 'SG6000'],
      promptKeywords: ['Hillstone', 'StoneOS']
    },
    promptPatterns: [/^[^>#\s]+>$/, /^[^>#\s]+#$/],
    pager: 'page off',
    dangerVerbs: ['shutdown', 'no', 'clear', 'reboot', 'delete', 'exec', 'format'],
    commonReadCommands: [
      'show version', 'show running-config', 'show interface',
      'show cpu', 'show memory', 'show session', 'show logging'
    ],
    diagnoseGuide: '排查思路:show cpu / memory / session → show interface → show logging'
  },
  ciscoH3cRuijie: {
    label: '思科/H3C/锐捷',
    detect: {
      resourceTypes: ['CISCO', 'H3C', 'WS-C', 'S55', 'S57', 'RG-'],
      promptKeywords: ['Cisco', 'H3C', 'Ruijie', 'IOS']
    },
    promptPatterns: [/^[^>#\s]+>$/, /^[^>#\s]+#$/],
    pager: 'terminal length 0',
    dangerVerbs: ['shutdown', 'no', 'reload', 'clear', 'erase', 'delete', 'write'],
    commonReadCommands: [
      'show version', 'show running-config', 'show ip interface brief',
      'show interface', 'show processes cpu', 'show log'
    ],
    diagnoseGuide: '排查思路:show processes cpu / memory → show interface → show log'
  },
  zte: {
    label: '中兴',
    detect: {
      resourceTypes: ['ZXR10', 'ZTE', 'C300', 'C320', 'C350'],
      promptKeywords: ['ZTE', 'ZXR10']
    },
    promptPatterns: [/^[^>#\s]+>$/, /^[^>#\s]+#$/],
    pager: 'terminal length 0',
    dangerVerbs: ['shutdown', 'no', 'reboot', 'clear', 'delete', 'reset'],
    commonReadCommands: [
      'show version', 'show running-config', 'show interface',
      'show card', 'show cpu', 'show ont info'
    ],
    diagnoseGuide: '排查思路:show cpu / card → show interface → show log'
  },
  fhBell: {
    label: '烽火/贝尔/瑞斯康达',
    detect: {
      resourceTypes: ['AN5516', 'FH', 'Alcatel', 'Raisecom', 'SmartAX'],
      promptKeywords: ['Fiberhome', 'Alcatel', 'Raisecom', '烽火']
    },
    promptPatterns: [/^[^>#\s]+>$/, /^[^>#\s]+#$/, /^\([^)]+\)$/],
    pager: 'terminal page-break disable',
    dangerVerbs: ['shutdown', 'no', 'reboot', 'clear', 'delete', 'reset', 'format'],
    commonReadCommands: [
      'show version', 'show running-config', 'show interface',
      'show card', 'show cpu', 'show ont info'
    ],
    diagnoseGuide: '排查思路:show card / cpu → show interface → show log'
  }
}

export function getVendorProfile (vendorKey) {
  return vendorProfiles[vendorKey] || null
}

export function listVendorKeys () {
  return Object.keys(vendorProfiles)
}
