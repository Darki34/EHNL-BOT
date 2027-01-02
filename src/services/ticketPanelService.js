// Everything the public ticket panel shows: its categories, the message itself and where it lives.
import { ActionRowBuilder, ButtonBuilder, ButtonStyle } from 'discord.js';
import { createEmbed } from '../utils/embeds.js';
import { getGuildConfig, updateGuildConfig } from './config/guildConfig.js';
import { publishPanel } from './panelMessageService.js';

export const MAX_TICKET_TYPES = 8;

export const DEFAULT_TICKET_TYPES = [
    { emoji: '❓', name: 'Question', description: 'Something you would like to know about the server' },
    { emoji: '🛠️', name: 'Technical issue', description: 'Something is not working as expected' },
    { emoji: '🚨', name: 'Report a user', description: 'Someone is breaking the rules' },
    { emoji: '💬', name: 'Other', description: 'Anything else' },
];

const LEGACY_TICKET_TRANSLATIONS = {
    'vraag': { name: 'Question', description: 'Anything you would like to know about the server' },
    'probleem': { name: 'Technical issue', description: "Something isn't working as expected" },
    'speler melden': { name: 'Report a player', description: 'Someone is breaking the rules' },
    'report a user': { name: 'Report a player', description: 'Someone is breaking the rules' },
    'overig': { name: 'Other', description: 'Anything else' },
};

export const getTicketTypes = (config) => {
    const types = config.ticketTypes?.length ? config.ticketTypes : DEFAULT_TICKET_TYPES;
    return types.map((type) => {
        const translated = LEGACY_TICKET_TRANSLATIONS[String(type.name || '').trim().toLowerCase()];
        return translated ? { ...type, ...translated } : type;
    });
};

const EMOJI = /^(<a?:\w+:\d+>|\p{Extended_Pictographic}[\u{FE0F}\u{200D}\p{Extended_Pictographic}\p{Emoji_Modifier}]*)$/u;

/** One category per line: "emoji | name | description". Returns { types } or { error }. */
export function parseTicketTypes(text) {
    const lines = text.split('\n').map((line) => line.trim()).filter(Boolean);
    if (!lines.length) return { error: 'Add at least one ticket type.' };
    if (lines.length > MAX_TICKET_TYPES) return { error: `You can configure up to ${MAX_TICKET_TYPES} ticket types.` };

    const types = [];
    for (const line of lines) {
        const parts = line.split('|').map((part) => part.trim());
        const emoji = EMOJI.test(parts[0]) ? parts.shift() : '🎫';
        const [name, ...rest] = parts;
        if (!name || name.length > 40) return { error: `Each line must have a name between 1 and 40 characters: \`${line.slice(0, 80)}\`` };
        types.push({ emoji, name, description: rest.join(' | ').slice(0, 100) });
    }
    return { types };
}

export const formatTicketTypes = (types) => types.map((type) => `${type.emoji} | ${type.name} | ${type.description}`).join('\n');

export function buildTicketPanel(config) {
    const types = getTicketTypes(config);
    const embed = createEmbed({
        title: (!config.ticketPanelTitle || String(config.ticketPanelTitle).toLowerCase().includes('hulp nodig')) ? '🎫 Need help?' : config.ticketPanelTitle,
        description: [
            (!config.ticketPanelMessage || config.ticketPanelMessage.trim().toLowerCase() === 'maak hier je ticket aan') ? 'Create your ticket here.' : config.ticketPanelMessage,
            '',
            ...types.map((type) => `${type.emoji} **${type.name}**${type.description ? `\n-# ${type.description}` : ''}`),
        ].join('\n'),
        footer: 'You will get a private channel visible only to you and the server owner.',
    });

    const buttons = types.map((type, index) => new ButtonBuilder()
        .setCustomId(`create_ticket:${index}`)
        .setLabel(type.name)
        .setEmoji(type.emoji)
        .setStyle(ButtonStyle.Primary));
    buttons.push(new ButtonBuilder().setCustomId('ticket_mine').setLabel('My tickets').setEmoji('📂').setStyle(ButtonStyle.Secondary));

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
