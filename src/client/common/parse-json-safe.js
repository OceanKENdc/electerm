/**
 * safe parse json
 */
export default str => {
  // Empty/whitespace strings are common on first run (nothing stored yet).
  // Bail out before JSON.parse to avoid noisy "Unexpected end of JSON input"
  // errors. Caller behavior is unchanged: a string is returned, which
  // getItemJSON treats as "use the default value".
  if (!str || !str.trim()) {
    return str
  }
  try {
    return JSON.parse(str)
  } catch (e) {
    console.error('JSON.parse fails', e.stack)
    return str
  }
}
