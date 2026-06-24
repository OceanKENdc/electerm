/**
 * Origin allow-list check for the local WebSocket servers.
 *
 * The session server binds to 127.0.0.1 (loopback) and the query-string token
 * is the primary authentication. This Origin check is a defense-in-depth layer
 * that blocks a local malicious web page (served from an external origin) from
 * opening a CSRF-style WebSocket through the user's browser.
 *
 * Why exact matching instead of substring (origin.includes(...)): a substring
 * check is bypassable by an attacker-controlled origin such as
 * `http://127.0.0.1.evil.com`, which `.includes('127.0.0.1')` would accept.
 */

/**
 * Decide whether an Origin header value is permitted to connect.
 * @param {string|undefined} origin value of the Origin request header
 * @returns {boolean}
 */
function isAllowedOrigin (origin) {
  // Electron's packaged renderer loads from file:// and may send Origin: 'null'
  // or omit the header entirely. Allow both — the token gate still applies.
  if (origin === 'null') return true
  try {
    const { hostname, protocol } = new URL(origin)
    return protocol === 'file:' || hostname === '127.0.0.1' || hostname === 'localhost'
  } catch {
    // Unparseable origin is suspicious; reject rather than trusting anything.
    return false
  }
}

module.exports = { isAllowedOrigin }
