import { ActionRowBuilder, ButtonBuilder, ButtonStyle, PermissionFlagsBits as P } from 'discord.js';
import { createEmbed } from '../utils/embeds.js';

const key = (guildId) => `guild:${guildId}:ingame`;

// Anyone can press the button, so the role must not carry moderation or management rights.
const DANGEROUS = [
  P.Administrator, P.ManageGuild, P.ManageRoles, P.ManageChannels, P.ManageWebhooks, P.ManageMessages,
  P.ModerateMembers, P.KickMembers, P.BanMembers, P.MentionEveryone,
];

export const isDangerousRole = (role) => DANGEROUS.some((flag) => role.permissions.has(flag, false));

export async function getIngame(client, guildId) {
  return { roleId: null, logChannelId: null, sessions: {}, totals: {}, ...(await client.db.get(key(guildId))) };
}

const queues = new Map();

/** Changes run one at a time per server, so two quick presses cannot overwrite each other. */
export function updateIngame(client, guildId, change) {
  const run = (queues.get(guildId) ?? Promise.resolve()).then(async () => {
    const data = await getIngame(client, guildId);
    const result = await change(data);
    await client.db.set(key(guildId), data);
    return result;
  });
  queues.set(guildId, run.catch(() => {}));
  return run;
}

/** Stops a running timer and adds it to the total. Returns the session length, or null. */
export function endSession(data, userId) {
  const session = data.sessions[userId];
  if (!session) return null;
  const duration = Date.now() - session.since;
  data.totals[userId] = (data.totals[userId] ?? 0) + duration;
  delete data.sessions[userId];
  return duration;
}

export function formatDuration(ms) {
  const minutes = Math.floor(ms / 60000);
  if (minutes < 1) return 'minder dan een minuut';
  const hours = Math.floor(minutes / 60);
  return hours ? `${hours} uur en ${minutes % 60} min` : `${minutes} min`;
}

export function buildIngamePanel(data) {
  const sessions = Object.entries(data.sessions).sort(([, a], [, b]) => a.since - b.since);
  const lines = sessions.slice(0, 40).map(([userId, { since }]) => `🟢 <@${userId}> — gestart <t:${Math.floor(since / 1000)}:R>`);
  if (sessions.length > lines.length) lines.push(`… en nog ${sessions.length - lines.length}`);

  return {
    embeds: [createEmbed({
      title: '🎮 Ingame',
      description: 'Ga je de game in? Druk op de knop: je timer start en je krijgt de ingame-rol.\n'
        + 'Ga je eruit? Druk nog een keer: de timer stopt en de rol gaat weg.\n\n'
        + `**Nu ingame (${sessions.length})**\n${lines.join('\n') || 'Niemand'}`,
    })],
    components: [new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('ingame_btn').setLabel('Ingame / uit de game').setEmoji('🎮').setStyle(ButtonStyle.Primary),
    )],
    allowedMentions: { parse: [] },
  };
}
