import { PermissionFlagsBits } from 'discord.js';
import { createEmbed } from '../utils/embeds.js';
import { logger } from '../utils/logger.js';

const key = (guildId) => `guild:${guildId}:security`;
const DEFAULTS = { antiSpam: false, antiInvite: false, antiRaid: false, logChannelId: null };

export const SPAM = { messages: 6, windowMs: 5_000, timeoutMs: 5 * 60_000 };
export const RAID = { joins: 8, windowMs: 30_000, timeoutMs: 10 * 60_000, alertEveryMs: 5 * 60_000 };
const INVITE = /(discord\.(gg|io|me|li)|discord(app)?\.com\/invite)\/[\w-]+/i;

const recentMessages = new Map();
const recentJoins = new Map();
const lastRaidAlert = new Map();

export async function getSecurityConfig(client, guildId) {
  return { ...DEFAULTS, ...(await client.db.get(key(guildId))) };
}

/** Admins may switch protections on, but only the server owner may switch them off. */
export const PROTECTIONS = ['antiSpam', 'antiInvite', 'antiRaid'];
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

/** Returns true when the message was blocked, so nothing else should handle it. */
export async function checkMessage(message, client, { edited = false } = {}) {
  const { guild, member, author, channel } = message;
  if (!guild || !member || author.bot) return false;
  if (member.permissions.has(PermissionFlagsBits.ManageMessages)) return false;

  const config = await getSecurityConfig(client, guild.id);

  if (config.antiInvite && INVITE.test(message.content)) {
    const deleted = await message.delete().then(() => true, () => false);
    await report(guild, config, '🔗 Uitnodigingslink', `${author} plaatste een uitnodigingslink in ${channel}. ${deleted ? 'Het bericht is verwijderd.' : 'Ik kon het bericht niet verwijderen.'}`);
    return deleted;
  }

  if (!config.antiSpam || edited) return false;

  const id = `${guild.id}:${author.id}`;
  const now = Date.now();
  const recent = (recentMessages.get(id) || []).filter((entry) => now - entry.at < SPAM.windowMs);
  recent.push({ at: now, message });
  recentMessages.set(id, recent);
  if (recentMessages.size > 5000) recentMessages.delete(recentMessages.keys().next().value);
  if (recent.length < SPAM.messages) return false;

  recentMessages.delete(id);
  const timedOut = await timeout(member, SPAM.timeoutMs, 'Beveiliging: spam');
  await Promise.all(recent.map((entry) => entry.message.delete().catch(() => null)));
  await report(guild, config, '🚫 Spam', `${author} stuurde ${recent.length} berichten in enkele seconden in ${channel}. ${timedOut ? 'Time-out van 5 minuten gegeven.' : 'Ik kon geen time-out geven.'}`);
  return true;
}

export async function checkJoin(member) {
  const { guild, client } = member;
  const config = await getSecurityConfig(client, guild.id);
  if (!config.antiRaid) return;

  const now = Date.now();
  const joins = (recentJoins.get(guild.id) || []).filter((entry) => now - entry.at < RAID.windowMs);
  joins.push({ at: now, member, handled: false });
  recentJoins.set(guild.id, joins);
  if (joins.length < RAID.joins) return;

  const fresh = joins.filter((entry) => !entry.handled);
  fresh.forEach((entry) => { entry.handled = true; });
  await Promise.all(fresh.map((entry) => timeout(entry.member, RAID.timeoutMs, 'Beveiliging: mogelijke raid')));

  if (now - (lastRaidAlert.get(guild.id) || 0) < RAID.alertEveryMs) return;
  lastRaidAlert.set(guild.id, now);
  await report(guild, config, '🚨 Mogelijke raid', `${joins.length} leden kwamen binnen ${RAID.windowMs / 1000} seconden binnen. Nieuwe leden krijgen zolang dit duurt een time-out van 10 minuten.`);
}
