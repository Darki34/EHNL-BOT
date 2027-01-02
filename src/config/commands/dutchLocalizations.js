// Remove all locale-specific command metadata so Discord uses the English
// command names and descriptions defined by each command builder.
function stripLocalizations(value) {
  if (Array.isArray(value)) return value.map(stripLocalizations);
  if (!value || typeof value !== 'object') return value;

  const result = {};
  for (const [key, nestedValue] of Object.entries(value)) {
    if (key.toLowerCase().endsWith('_localizations')) continue;
    result[key] = stripLocalizations(nestedValue);
  }
  return result;
}

export function localizeCommandData(commandData) {
  return stripLocalizations(commandData);
}

// Compatibility helpers for older command handlers.
export function resolveDutchCommandName(commandName) {
  return commandName;
}

export function getDutchCommandLocalization() {
  return null;
}
