// 厂商元数据 — 单一来源,被 vendor-detector / command-gate / device-output-handler / AI 系统提示共享
// 三家主力厂商(华为/思科-H3C-锐捷/中兴)按场景分组,山石/烽火/贝尔保持薄库不变。
// renderCommandsByScene(agent-diagnose-prompt.mjs)兼容数组与分组对象两种结构。

export const vendorProfiles = {
  huawei: {
    label: '华为',
    detect: {
      resourceTypes: ['NE40E', 'NE40', 'NE80', 'MA5680T', 'MA5683T', 'MA5608T', 'MA5800', 'AR', 'AR2200', 'S5700', 'S5731', 'S6730', 'S6720', 'CE6', 'CE8', 'NE40E-M', 'NE8000'],
      promptKeywords: ['Huawei', 'VRP', 'Versatile Routing Platform']
    },
    promptPatterns: [/^<[^>]+>$/, /^\[[^\]]+\]$/], // <> 用户视图 / [] 系统视图
    pager: 'screen-length 0 temporary',
    dangerVerbs: ['shutdown', 'undo', 'reset', 'reboot', 'clear', 'force', 'delete', 'format'],
    commonReadCommands: {
      query: [
        'display interface brief', 'display interface description',
        'display mac-address', 'display arp', 'display arp | include <ip>',
        'display vlan', 'display port vlan', 'display ip interface brief'
      ],
      diagnose: [
        'display logbuffer', 'display trapbuffer',
        'display interface <接口> | include error|drop',
        'display transceiver', 'display transceiver diagnosis',
        'display ospf peer', 'display bgp peer',
        'display cpu-usage', 'display memory-usage'
      ],
      inspect: [
        'display version', 'display device', 'display environment',
        'display power', 'display fan', 'display alarm all', 'display health'
      ],
      config: [
        'display current-configuration', 'display current-configuration | section <模块>',
        'display saved-configuration'
      ]
    },
    diagnoseGuide: '场景化排查:①端口down/错包→display interface brief 找 down 口 → display interface <口> | include error|drop → display transceiver diagnosis 查光功率;②IP找不到端口→display arp | include <ip> 得MAC → display mac-address 定位端口;③邻居/路由异常→display ospf peer / display bgp peer;④告警/日志→display alarm all / display logbuffer / display trapbuffer。'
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
      resourceTypes: ['CISCO', 'H3C', 'WS-C', 'S55', 'S57', 'RG-', 'C9300', 'C9200', 'Catalyst'],
      promptKeywords: ['Cisco', 'H3C', 'Ruijie', 'IOS']
    },
    promptPatterns: [/^[^>#\s]+>$/, /^[^>#\s]+#$/],
    pager: 'terminal length 0',
    dangerVerbs: ['shutdown', 'no', 'reload', 'clear', 'erase', 'delete', 'write'],
    commonReadCommands: {
      query: [
        'show interface', 'show ip interface brief', 'show interface description',
        'show mac address-table', 'show arp', 'show ip arp <ip>',
        'show vlan', 'show vlan brief'
      ],
      diagnose: [
        'show logging', 'show interface <接口> | include error|drop',
        'show interfaces transceiver', 'show ip ospf neighbor', 'show ip bgp summary',
        'show processes cpu', 'show processes memory'
      ],
      inspect: [
        'show version', 'show inventory', 'show env power',
        'show environment', 'show alarms'
      ],
      config: [
        'show running-config', 'show running-config | section <模块>',
        'show startup-config'
      ]
    },
    diagnoseGuide: '命令以 show 为主(思科/锐捷);H3C 多数命令将 show 换为 display。场景:①端口down→show interface brief 找 down → show interface <口> | include error|drop → show interfaces transceiver 查光功率;②IP找端口→show ip arp <ip> 得MAC → show mac address-table 定位;③邻居→show ip ospf neighbor / show ip bgp summary;④告警日志→show alarms / show logging。'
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
    commonReadCommands: {
      query: [
        'show interface', 'show ip interface brief', 'show mac',
        'show arp', 'show vlan'
      ],
      diagnose: [
        'show log', 'show interface <接口>', 'show transceiver',
        'show ospf neighbor', 'show cpu', 'show memory'
      ],
      inspect: [
        'show version', 'show card', 'show power', 'show temperature'
      ],
      config: [
        'show running-config'
      ]
    },
    diagnoseGuide: '场景:①端口down→show interface brief → show interface <口> → show transceiver 查光功率;②IP找端口→show arp 得MAC → show mac 定位端口;③邻居→show ospf neighbor;④告警/巡检→show log / show card / show cpu / show power / show temperature。'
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
