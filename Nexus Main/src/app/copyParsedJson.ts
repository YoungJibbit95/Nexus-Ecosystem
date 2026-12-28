// Only for parsed JSON trees. Detach every container, but share immutable
// strings instead of encoding entire documents again. Object spread keeps
// "__proto__" as an ordinary own property, just like JSON.parse.
export function copyParsedJson<T>(value: T): T {
  if (value === null || typeof value !== 'object') return value
  if (Array.isArray(value)) return value.map(copyParsedJson) as T
  const copy = { ...value }
  for (const key in copy) {
    if (Object.prototype.hasOwnProperty.call(copy, key) && typeof copy[key] === 'object') {
      copy[key] = copyParsedJson(copy[key])
    }
  }
  return copy
}
