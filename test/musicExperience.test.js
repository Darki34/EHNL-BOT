import assert from 'node:assert/strict';
import test from 'node:test';
import musicCommand from '../src/commands/Music/music.js';
import { playPreviousTrack } from '../src/services/music/musicActions.js';
import { mapArgumentsToOptions } from '../src/utils/prefixParser.js';
import {
  buildNowPlayingEmbed,
  buildPlayerButtonRows,
  buildProgressBar,
  buildQueueEmbed,
  formatDuration,
} from '../src/services/music/musicEmbeds.js';

test('the unified music command keeps its complete set of localized subcommands', () => {
  const command = musicCommand.data.toJSON();
  const subcommands = command.options.map((option) => option.name);

  for (const required of ['play', 'queue', 'nowplaying', 'previous', 'autoplay', 'pause', 'skip', '247']) {
    assert.ok(subcommands.includes(required), `missing /music ${required}`);
  }
  assert.ok(subcommands.length <= 25);
  assert.equal(command.options.find((option) => option.name === 'play').name_localizations.nl, 'afspelen');
  const prefixOptions = mapArgumentsToOptions(['afspelen', 'song'], musicCommand.data);
  assert.equal(prefixOptions.getSubcommand(), 'play');
  assert.equal(prefixOptions.getString('query'), 'song');
});

test('music durations and progress bars handle zero, bounded progress, and live tracks', () => {
  assert.equal(formatDuration(0), '0:00');
  assert.equal(formatDuration(3_661_000), '1:01:01');
  assert.equal(buildProgressBar(30_000, 60_000, 4), '██|░');
  assert.equal(buildProgressBar(0, 0), '🔴 LIVE');
  assert.equal(buildProgressBar(90_000, 60_000, 4), '███|');
});

test('now-playing panel shows track link, progress, and requester', () => {
  const embed = buildNowPlayingEmbed(
    {
      info: {
        title: 'Track name',
        author: 'Artist',
        uri: 'https://example.com/track',
        length: 60_000,
        requester: { id: 'user-id' },
      },
    },
    { position: 30_000, queue: [], paused: false },
    { volume: 65, loop: 'queue', autoplay: true },
  ).toJSON();

  assert.equal(embed.url, 'https://example.com/track');
  assert.match(embed.description, /0:30 \/ 1:00/);
  assert.match(embed.description, /█+\|░+/);
  assert.ok(embed.fields.some(({ name, value }) => name === 'Aangevraagd door' && value === '<@user-id>'));
  assert.ok(embed.fields.some(({ name, value }) => name === 'Autoplay' && value === 'Aan'));
});

test('player controls fit Discord row limits and reflect current state', () => {
  const rows = buildPlayerButtonRows(
    { paused: true, previous: null },
    { autoplay: true, loop: 'track' },
  );
  const components = rows.map((row) => row.toJSON().components);

  assert.deepEqual(components.map((row) => row.length), [5, 5]);
  assert.equal(components[0][0].disabled, true);
  assert.equal(components[0][1].label, 'Hervatten');
  assert.equal(components[1][0].label, 'Herhaal: Nummer');
  assert.equal(components[1][4].label, 'Autoplay: aan');
});

test('queue view shows the current track and useful upcoming track details', () => {
  const embed = buildQueueEmbed(
    [{ info: { title: 'Next', author: 'Artist', length: 90_000, requester: { id: 'user-id' }, uri: 'https://example.com/next' } }],
    { info: { title: 'Current', length: 45_000 } },
  ).toJSON();

  assert.match(embed.description, /Current/);
  assert.match(embed.description, /Next/);
  assert.match(embed.description, /1:30/);
  assert.match(embed.description, /<@user-id>/);
});

test('previous-track playback queues the previous track before stopping the current one', async () => {
  const previous = { info: { title: 'Previous' } };
  let loopMode = 'track';
  let stopped = false;
  const player = {
    current: { info: { title: 'Current' } },
    previous,
    queue: [],
    voiceChannel: 'voice',
    loop: 'track',
    setLoop(mode) {
      loopMode = mode;
    },
    stop() {
      stopped = true;
    },
  };
  const client = { riffy: { players: new Map([['guild', player]]) } };
  const interaction = {
    guild: { id: 'guild' },
    member: { voice: { channel: { id: 'voice' } } },
  };

  await playPreviousTrack(client, interaction);

  assert.equal(player.queue[0], previous);
  assert.equal(loopMode, 'none');
  assert.equal(stopped, true);
});
