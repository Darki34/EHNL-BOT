import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DUTCH_COMMAND_LOCALIZATIONS,
  localizeCommandData,
  resolveDutchCommandName,
} from '../src/config/commands/dutchLocalizations.js';
import { resolveCommandAlias } from '../src/config/commands/commandAliases.js';

test('Dutch command localizations keep the existing command identifier', () => {
  const localized = localizeCommandData({
    name: 'help',
    description: 'Old description',
    name_localizations: { 'en-US': 'help' },
  });

  assert.equal(localized.name, 'help');
  assert.equal(localized.name_localizations.nl, 'hulp');
  assert.equal(localized.name_localizations['en-US'], 'help');
  assert.equal(localized.description_localizations.nl, DUTCH_COMMAND_LOCALIZATIONS.help.description);
});

test('Dutch-visible command names resolve to their existing command handlers', () => {
  for (const [commandName, localization] of Object.entries(DUTCH_COMMAND_LOCALIZATIONS)) {
    assert.equal(resolveDutchCommandName(localization.name), commandName);
    assert.equal(resolveCommandAlias(localization.name), commandName);
  }

  assert.equal(resolveCommandAlias('help'), 'help');
});
