// Runs before every module (see metro.config.js). Hermes in React Native
// 0.88 has the other ES2023 array methods, but not `toSorted`, which code
// shared with the desktop uses.
function toSorted(compare) {
  if (compare !== undefined && typeof compare !== 'function') {
    throw new TypeError('The comparison function must be either a function or undefined')
  }
  return Array.prototype.sort.call(Array.from(this), compare)
}

if (!('toSorted' in Array.prototype)) {
  // oxlint-disable-next-line no-extend-native
  Object.defineProperty(Array.prototype, 'toSorted', {
    value: toSorted,
    writable: true,
    configurable: true,
  })
}
