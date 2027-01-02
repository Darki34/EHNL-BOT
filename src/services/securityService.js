import { PermissionFlagsBits } from 'discord.js';
import { createEmbed } from '../utils/embeds.js';
import { logger } from '../utils/logger.js';

const key = (guildId) => `guild:${guildId}:security`;
const DEFAULTS = {
  antiSpam: false,
  antiInvite: false,
  antiLinks: false,
  antiMentionSpam: false,
  antiCaps: false,
  antiDuplicate: false,
  antiRaid: false,
  antiNewAccounts: false,
  warningEscalation: false,
  warningThreshold: 3,
  warningTimeoutMs: 10 * 60_000,
  logChannelId: null,
};

export const SPAM = { messages: 6, windowMs: 5_000, timeoutMs: 5 * 60_000 };
export const RAID = { joins: 8, windowMs: 30_000, timeoutMs: 10 * 60_000, alertEveryMs: 5 * 60_000 };
export const MENTION_SPAM = { mentions: 5 };
export const CAPS_SPAM = { minLetters: 15, uppercaseRatio: 0.8 };
export const DUPLICATE_SPAM = {
  messages: 3,
  windowMs: 20_000,
  minLength: 20,
  timeoutMs: 5 * 60_000,
  maxEntries: 5_000,
};
export const NEW_ACCOUNT = { maxAgeMs: 24 * 60 * 60_000, timeoutMs: 10 * 60_000 };
const INVITE = /(discord\.(gg|io|me|li)|discord(app)?\.com\/invite)\/[\w-]+/i;
const URL = /(?:https?:\/\/|www\.)[^\s<]+/i;
const MENTION = /<@!?[0-9]+>|<@&[0-9]+>/g;
const LETTER = /\p{L}/gu;
const UPPERCASE_LETTER = /\p{Lu}/gu;

const recentMessages = new Map();
const recentDuplicateMessages = new Map();
const recentJoins = new Map();
const lastRaidAlert = new Map();

export async function getSecurityConfig(client, guildId) {
  return { ...DEFAULTS, ...(await client.db.get(key(guildId))) };
}

/** Admins may switch protections on, but only the server owner may switch them off. */
export const PROTECTIONS = [
  'antiSpam',
  'antiInvite',
  'antiLinks',
  'antiMentionSpam',
  'antiCaps',
  'antiDuplicate',
  'antiRaid',
  'antiNewAccounts',
];
export const canDisableSecurity = (member) => member.guild.ownerId === member.id;

export async function saveSecurityConfig(client, guildId, changes) {
  const config = { ...(await getSecurityConfig(client, guildId)), ...changes };
  await client.db.set(key(guildId), config);
  return config;
}

async function report(guild, config, title, description) {
  if (!config.logChannelId) return;
  const channel = await guild.channels.fetch(config.logChannelId).catch(() => null);
  await channel?.send({ embeds: [createEmbed({ title, description, color: 'warning' })], allowedMentions: { parse: [] } })
    .catch((error) => logger.warn(`Security log failed in ${guild.id}: ${error.message}`));
}

async function timeout(member, ms, reason) {
  if (!member?.moderatable) return false;
  return member.timeout(ms, reason).then(() => true, () => false);
}

function trimMap(map, maxEntries) {
  while (map.size > maxEntries) {
    map.delete(map.keys().next().value);
  }
}

async function blockMessage(message, config, title, details) {
  const deleted = await message.delete().then(() => true, () => false);
  await report(
    message.guild,
    config,
    title,
    `${message.author} ${details} in ${message.channel}. ${deleted ? 'Het bericht is verwijderd.' : 'Ik kon het bericht niet verwijderen.'}`,
  );
  return true;
}

async function blockRepeatedMessages(entries, member, config, title, details, timeoutMs) {
  const deleted = await Promise.all(
    entries.map((entry) => entry.message.delete().then(() => true, () => false)),
  );
  const timedOut = await timeout(member, timeoutMs, `Beveiliging: ${title}`);
  const deletedCount = deleted.filter(Boolean).length;

  await report(
    member.guild,
    config,
    title,
    `${member} ${details}. ${deletedCount}/${entries.length} berichten verwijderd. ${timedOut ? `Time-out van ${Math.round(timeoutMs / 60_000)} minuten gegeven.` : 'Ik kon geen time-out geven.'}`,
  );
}

/** Returns true when the message was blocked, so nothing else should handle it. */
export async function checkMessage(message, client, { edited = false } = {}) {
  const { guild, member, author, channel } = message;
  if (!guild || !member || author.bot) return false;
  if (member.permissions.has(PermissionFlagsBits.ManageMessages)) return false;

  const config = await getSecurityConfig(client, guild.id);
  const content = typeof message.content === 'string' ? message.content : '';

  if (config.antiInvite && INVITE.test(content)) {
    return blockMessage(message, config, '🔗 Uitnodigingslink', 'plaatste een uitnodigingslink');
  }

  if (config.antiLinks && URL.test(content)) {
    return blockMessage(message, config, '🔗 Link geblokkeerd', 'plaatste een link');
  }

  const mentionCount = content.match(MENTION)?.length || 0;
  if (config.antiMentionSpam && (message.mentions.everyone || mentionCount >= MENTION_SPAM.mentions)) {
    const details = message.mentions.everyone
      ? 'plaatste @everyone/@here'
      : `plaatste ${mentionCount} vermeldingen`;
    return blockMessage(message, config, '📣 Mention-spam', details);
  }

  const letters = content.match(LETTER) || [];
  const uppercaseLetters = content.match(UPPERCASE_LETTER) || [];
  if (
    config.antiCaps
    && letters.length >= CAPS_SPAM.minLetters
    && uppercaseLetters.length / letters.length >= CAPS_SPAM.uppercaseRatio
  ) {
    return blockMessage(message, config, '🔠 Hoofdletterspam', 'plaatste een bericht dat grotendeels uit hoofdletters bestaat');
  }

  if (!edited && config.antiDuplicate) {
    const normalized = content.trim().replace(/\s+/g, ' ').toLocaleLowerCase();
    if (normalized.length >= DUPLICATE_SPAM.minLength) {
      const duplicateKey = `${guild.id}:${author.id}:${channel.id}:${normalized}`;
      const now = Date.now();
      const repeated = (recentDuplicateMessages.get(duplicateKey) || [])
        .filter((entry) => now - entry.at < DUPLICATE_SPAM.windowMs);
      repeated.push({ at: now, message });
      recentDuplicateMessages.set(duplicateKey, repeated);
      trimMap(recentDuplicateMessages, DUPLICATE_SPAM.maxEntries);

      if (repeated.length >= DUPLICATE_SPAM.messages) {
        recentDuplicateMessages.delete(duplicateKey);
        recentMessages.delete(`${guild.id}:${author.id}`);
        await blockRepeatedMessages(
          repeated,
          member,
          config,
          '🔁 Herhaalspam',
          `stuurde ${repeated.length} keer hetzelfde bericht in ${channel}`,
          DUPLICATE_SPAM.timeoutMs,
        );
        return true;
      }
    }
  }

  if (!config.antiSpam || edited) return false;

  const id = `${guild.id}:${author.id}`;
  const now = Date.now();
  const recent = (recentMessages.get(id) || []).filter((entry) => now - entry.at < SPAM.windowMs);
  recent.push({ at: now, message });
  recentMessages.set(id, recent);
  trimMap(recentMessages, DUPLICATE_SPAM.maxEntries);
  if (recent.length < SPAM.messages) return false;

  recentMessages.delete(id);
  await blockRepeatedMessages(
    recent,
    member,
    config,
    '🚫 Spam',
    `stuurde ${recent.length} berichten in enkele seconden in ${channel}`,
    SPAM.timeoutMs,
  );
  return true;
}

export async function checkJoin(member) {
  const { guild, client } = member;
  const config = await getSecurityConfig(client, guild.id);
  const now = Date.now();
  let raidDetected = false;

  if (config.antiRaid) {
    const joins = (recentJoins.get(guild.id) || []).filter((entry) => now - entry.at < RAID.windowMs);
    joins.push({ at: now, member, handled: false });
    recentJoins.set(guild.id, joins);
    raidDetected = joins.length >= RAID.joins;

    if (raidDetected) {
      const fresh = joins.filter((entry) => !entry.handled);
      fresh.forEach((entry) => { entry.handled = true; });
      const timeoutResults = await Promise.all(
        fresh.map((entry) => timeout(entry.member, RAID.timeoutMs, 'Beveiliging: mogelijke raid')),
      );

      if (now - (lastRaidAlert.get(guild.id) || 0) >= RAID.alertEveryMs) {
        lastRaidAlert.set(guild.id, now);
        const timedOutCount = timeoutResults.filter(Boolean).length;
        await report(
          guild,
          config,
          '🚨 Mogelijke raid',
          `${joins.length} leden kwamen binnen ${RAID.windowMs / 1000} seconden binnen. ${timedOutCount}/${fresh.length} nieuwe leden kregen een time-out van 10 minuten.`,
        );
      }
    }
  }

  const accountAge = now - member.user.createdTimestamp;
  if (config.antiNewAccounts && !raidDetected && accountAge >= 0 && accountAge < NEW_ACCOUNT.maxAgeMs) {
    const timedOut = await timeout(member, NEW_ACCOUNT.timeoutMs, 'Beveiliging: nieuw account');
    const ageHours = Math.max(1, Math.floor(accountAge / 3_600_000));
    await report(
      guild,
      config,
      '🆕 Nieuw account',
      `${member} is lid geworden met een account van ongeveer ${ageHours} uur oud. ${timedOut ? 'Time-out van 10 minuten gegeven.' : 'Ik kon geen time-out geven.'}`,
    );
  }
}
