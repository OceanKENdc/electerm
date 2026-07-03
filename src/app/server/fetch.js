/**
 * node fetch in server side
 */

const { createProxyAgent } = require('../lib/proxy-agent')

function fetch (options) {
  const rp = require('axios')
  rp.defaults.proxy = false
  return rp(options)
    .then((res) => {
      return res.data
    })
    .catch(error => {
      return {
        error
      }
    })
}

async function wsFetchHandler (ws, msg) {
  const { id, options, proxy } = msg
  let agent = createProxyAgent(proxy)
  // 兜底:用户未手动配置代理时,尝试系统环境变量代理
  // (公司内网常经 HTTPS_PROXY 下发代理;下方 axios proxy=false 会绕过它,这里补回)
  if (!agent) {
    const envProxy = process.env.HTTPS_PROXY || process.env.https_proxy ||
      process.env.HTTP_PROXY || process.env.http_proxy
    if (envProxy) {
      agent = createProxyAgent(envProxy)
    }
  }
  if (agent) {
    options.httpsAgent = agent
  }
  const res = await fetch(options)
  if (res.error) {
    console.log(res.error)
    ws.s({
      error: res.error.message,
      id
    })
  } else {
    ws.s({
      data: res,
      id
    })
  }
}

module.exports = wsFetchHandler
