// Observe only a website response that the normal UI already received. Never
// retain the response, challenge material, identifiers, cookies or signatures.
function readProviderFailure(raw) {
  if (typeof raw !== 'string' || raw.length > 1024 * 1024) return null;
  let code, message = '', verification = false;
  const visit = (value, depth = 0) => {
    if (depth > 10 || value == null) return;
    if (typeof value === 'string') { try { visit(JSON.parse(value), depth + 1); } catch {} return; }
    if (typeof value !== 'object') return;
    for (const [key, item] of Object.entries(value)) {
      if (/^(?:error_code|errcode|code)$/.test(key) && /^\d{3,12}$/.test(String(item))) code ||= String(item);
      if (/^(?:message|msg)$/.test(key) && typeof item === 'string' && item.length < 240) message ||= item;
      if (key === 'type' && item === 'verify') verification = true;
      if (['event_data', 'error_detail', 'error', 'ext', 'decision', 'data'].includes(key)) visit(item, depth + 1);
    }
  };
  for (const line of raw.split(/\r?\n/)) { if (line.startsWith('data:')) visit(line.slice(5).trim()); }
  if (!code) { try { visit(JSON.parse(raw)); } catch {} }
  return code ? { code, message, verification } : null;
}
module.exports = { readProviderFailure };
