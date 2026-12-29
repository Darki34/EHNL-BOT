// Everything the public ticket panel shows: its categories, the message itself and where it lives.
import { ActionRowBuilder, ButtonBuilder, ButtonStyle } from 'discord.js';
import { createEmbed } from '../utils/embeds.js';
import { getGuildConfig, updateGuildConfig } from './config/guildConfig.js';
import { publishPanel } from './panelMessageService.js';

export const MAX_TICKET_TYPES = 8;

export const DEFAULT_TICKET_TYPES = [
    { emoji: '❓', name: 'Vraag', description: 'Iets wat je wilt weten over de server' },
    { emoji: '🛠️', name: 'Probleem', description: 'Iets werkt niet zoals het hoort' },
    { emoji: '🚨', name: 'Speler melden', description: 'Iemand overtreedt de regels' },
    { emoji: '💬', name: 'Overig', description: 'Al het andere' },
];

export const getTicketTypes = (config) => (config.ticketTypes?.length ? config.ticketTypes : DEFAULT_TICKET_TYPES);

const EMOJI = /^(<a?:\w+:\d+>|\p{Extended_Pictographic}[\u{FE0F}\u{200D}\p{Extended_Pictographic}\p{Emoji_Modifier}]*)$/u;

/** One category per line: "emoji | name | description". Returns { types } or { error }. */
export function parseTicketTypes(text) {
    const lines = text.split('\n').map((line) => line.trim()).filter(Boolean);
    if (!lines.length) return { error: 'Zet minstens één soort ticket neer.' };
    if (lines.length > MAX_TICKET_TYPES) return { error: `Maximaal ${MAX_TICKET_TYPES} soorten tickets.` };

    const types = [];
    for (const line of lines) {
        const parts = line.split('|').map((part) => part.trim());
        const emoji = EMOJI.test(parts[0]) ? parts.shift() : '🎫';
        const [name, ...rest] = parts;
        if (!name || name.length > 40) return { error: `Geef elke regel een naam van 1 tot 40 tekens: \`${line.slice(0, 80)}\`` };
        types.push({ emoji, name, description: rest.join(' | ').slice(0, 100) });
    }
    return { types };
}

export const formatTicketTypes = (types) => types.map((type) => `${type.emoji} | ${type.name} | ${type.description}`).join('\n');

export function buildTicketPanel(config) {
    const types = getTicketTypes(config);
    const embed = createEmbed({
        title: config.ticketPanelTitle || '🎫 Hulp nodig?',
        description: [
            config.ticketPanelMessage || 'Ons team staat voor je klaar. Kies hieronder waar het over gaat.',
            '',
            ...types.map((type) => `${type.emoji} **${type.name}**${type.description ? `\n-# ${type.description}` : ''}`),
        ].join('\n'),
        footer: 'Je krijgt een privékanaal dat alleen jij en het team kunnen zien.',
    });

    const buttons = types.map((type, index) => new ButtonBuilder()
        .setCustomId(`create_ticket:${index}`)
        .setLabel(type.name)
        .setEmoji(type.emoji)
        .setStyle(ButtonStyle.Primary));
    buttons.push(new ButtonBuilder().setCustomId('ticket_mine').setLabel('Mijn tickets').setEmoji('📂').setStyle(ButtonStyle.Secondary));

    const rows = [];
    for (let i = 0; i < buttons.length; i += 5) rows.push(new ActionRowBuilder().addComponents(buttons.slice(i, i + 5)));
    return { embeds: [embed], components: rows };
}

/** Posts the panel in `channel` (or updates the one already there) and remembers where it is. */
export async function publishTicketPanel(client, guild, channel) {
    const config = await getGuildConfig(client, guild.id);
    const message = await publishPanel(guild, channel, buildTicketPanel(config), {
        channelId: config.ticketPanelChannelId,
        messageId: config.ticketPanelMessageId,
    });
    await updateGuildConfig(client, guild.id, { ticketPanelChannelId: channel.id, ticketPanelMessageId: message.id });
    return message;
}

/** Updates a posted panel after a setting changed. Does nothing when there is none. */
export async function refreshTicketPanel(client, guild) {
    const config = await getGuildConfig(client, guild.id);
    if (!config.ticketPanelChannelId) return;
    const channel = await guild.channels.fetch(config.ticketPanelChannelId).catch(() => null);
    if (channel) await publishTicketPanel(client, guild, channel);
}
