// English-only command registration. Keep this compatibility module because
// older command handlers still import these helper functions.
export function localizeCommandData(commandData) {
  const { name_localizations, description_localizations, ...englishCommand } = commandData;
  return englishCommand;
}

export function resolveDutchCommandName(commandName) {
  return commandName;
}

export function getDutchCommandLocalization() {
  return null;
}
