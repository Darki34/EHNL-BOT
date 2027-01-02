import assert from 'node:assert/strict';
import test from 'node:test';
import {
  checkJoin,
  checkMessage,
  DUPLICATE_SPAM,
  getSecurityConfig,
  NEW_ACCOUNT,
  RAID,
} from '../src/services/securityService.js';

function createMessage({ content, everyone = false, canDelete = true }) {
  return {
    guild: { id: 'guild-test' },
    member: { permissions: { has: () => false } },
    author: { id: 'user-test', bot: false },
    channel: { id: 'channel-test', toString: () => '#general' },
    content,
    mentions: { everyone },
    delete: async () => {
      if (!canDelete) throw new Error('Missing ManageMessages permission');
    },
  };
}

function createClient(security) {
  return { db: { get: async () => security } };
}

test('security protections default to disabled for existing servers', async () => {
  const security = await getSecurityConfig(createClient(null), 'defaults-test');

  for (const protection of [
    'antiSpam',
    'antiInvite',
    'antiLinks',
    'antiMentionSpam',
    'antiCaps',
    'antiDuplicate',
    'antiRaid',
    'antiNewAccounts',
  ]) {
    assert.equal(security[protection], false);
  }
});

test('anti-mention-spam counts repeated mentions and blocks the message', async () => {
  const message = createMessage({
    content: '<@123456789012345678> '.repeat(5),
  });
  let deleted = false;
  message.delete = async () => { deleted = true; };

  const blocked = await checkMessage(message, createClient({ antiMentionSpam: true }));

  assert.equal(blocked, true);
  assert.equal(deleted, true);
});

test('anti-mention-spam blocks @everyone even if deletion fails', async () => {
  const message = createMessage({
    content: '@everyone',
    everyone: true,
    canDelete: false,
  });

  assert.equal(
    await checkMessage(message, createClient({ antiMentionSpam: true })),
    true,
  );
});

test('anti-mention-spam leaves messages alone while disabled', async () => {
  const message = createMessage({
    content: '<@123456789012345678> '.repeat(5),
  });
  let deleted = false;
  message.delete = async () => { deleted = true; };

  assert.equal(
    await checkMessage(message, createClient({ antiMentionSpam: false })),
    false,
  );
  assert.equal(deleted, false);
});

test('anti-invite blocks the message even if deletion fails', async () => {
  const message = createMessage({
    content: 'Join my server: https://discord.gg/example',
    canDelete: false,
  });

  assert.equal(
    await checkMessage(message, createClient({ antiInvite: true })),
    true,
  );
});

test('anti-links removes website links when enabled', async () => {
  const message = createMessage({ content: 'Bekijk https://example.com' });
  let deleted = false;
  message.delete = async () => { deleted = true; };

  assert.equal(await checkMessage(message, createClient({ antiLinks: true })), true);
  assert.equal(deleted, true);
});

test('anti-caps removes long messages written mostly in uppercase', async () => {
  const message = createMessage({ content: 'DIT IS EEN ZEER LANGE TEST MET VEEL HOOFDLETTERS' });
  let deleted = false;
  message.delete = async () => { deleted = true; };

  assert.equal(await checkMessage(message, createClient({ antiCaps: true })), true);
  assert.equal(deleted, true);
});

test('anti-duplicate deletes repeated messages and applies the configured timeout', async () => {
  const content = 'This repeated message is long enough to detect.';
  const messages = Array.from({ length: DUPLICATE_SPAM.messages }, () => createMessage({ content }));
  let timeoutDuration;
  for (const message of messages) {
    message.guild.id = 'duplicate-test-guild';
    message.member.guild = message.guild;
    message.member.moderatable = true;
    message.member.timeout = async (duration) => { timeoutDuration = duration; };
  }

  assert.equal(await checkMessage(messages[0], createClient({ antiDuplicate: true })), false);
  assert.equal(await checkMessage(messages[1], createClient({ antiDuplicate: true })), false);
  assert.equal(await checkMessage(messages[2], createClient({ antiDuplicate: true })), true);
  assert.equal(timeoutDuration, DUPLICATE_SPAM.timeoutMs);
});

test('anti-new-accounts applies a timeout to accounts younger than 24 hours', async () => {
  const client = createClient({ antiNewAccounts: true });
  const guild = { id: 'new-account-test-guild' };
  let timeoutDuration;
  const member = {
    guild,
    client,
    user: { createdTimestamp: Date.now() - 60 * 60_000 },
    moderatable: true,
    timeout: async (duration) => { timeoutDuration = duration; },
  };

  await checkJoin(member);

  assert.equal(timeoutDuration, NEW_ACCOUNT.timeoutMs);
});

test('anti-raid times out each new member when the join threshold is reached', async () => {
  const client = createClient({ antiRaid: true });
  const guild = { id: 'raid-test-guild' };
  const timedOutMembers = [];

  for (let index = 0; index < RAID.joins; index += 1) {
    const member = {
      id: `raid-user-${index}`,
      guild,
      client,
      user: { createdTimestamp: Date.now() - 30 * 24 * 60 * 60_000 },
      moderatable: true,
      timeout: async () => { timedOutMembers.push(member.id); },
    };
    await checkJoin(member);
  }

  assert.equal(timedOutMembers.length, RAID.joins);
});
