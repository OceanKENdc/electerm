const dec = (str) => {
  if (typeof str !== 'string') {
    return str
  }
  return str.split('').map((s, i) => {
    return String.fromCharCode((s.charCodeAt(0) - i - 1 + 65536) % 65536)
  }).join('')
}

/**
 * dec password
 * @param {object} obj
 */
export function decObj (obj) {
  if (obj.passwordEncrypted && obj.password) {
    console.warn('[deprecation] pass-enc legacy encoding detected. Please migrate to safe-storage (v2:safe:). See pass-enc.js.')
    obj.password = dec(obj.password)
    delete obj.passwordEncrypted
  }
  return obj
}
