// JSON object boundary for HTTP API; preserve empty-body semantics.
export function parseJsonObject(bytes) {
  if (!bytes.length) return {};
  const value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new TypeError('JSON_OBJECT_REQUIRED');
  return value;
}
