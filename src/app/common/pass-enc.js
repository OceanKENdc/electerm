// DEPRECATED: This is reversible obfuscation, NOT encryption.
// New code should use safe-storage (v2:safe: prefix) via src/app/lib/safe-storage.js.
// Schedule removal of enc/dec paths within 2 releases.
exports.enc = (str) => {
  if (typeof str !== 'string') {
    return str
  }
  return str.split('').map((s, i) => {
    return String.fromCharCode((s.charCodeAt(0) + i + 1) % 65536)
  }).join('')
}

exports.dec = (str) => {
  if (typeof str !== 'string') {
    return str
  }
  return str.split('').map((s, i) => {
    return String.fromCharCode((s.charCodeAt(0) - i - 1 + 65536) % 65536)
  }).join('')
}
