import { PermissionFlagsBits } from 'discord.js';
import { createError, ErrorTypes } from '../utils/errorHandler.js';

/**
 * Keeps one copy of a public panel: edits it when it is already in `channel`,
 * otherwise posts it there and removes the old one.
 */
export async function publishPanel(guild, channel, payload, previous = {}) {
    const needed = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks];
    if (!channel.permissionsFor(guild.members.me)?.has(needed)) {
        const text = `Ik heb **Kanaal bekijken**, **Berichten sturen** en **Links insluiten** nodig in <#${channel.id}>.`;
        throw createError('Missing permissions for panel channel', ErrorTypes.PERMISSION, text);
    }

    const oldChannel = previous.channelId ? await guild.channels.fetch(previous.channelId).catch(() => null) : null;
    const old = previous.messageId ? await oldChannel?.messages.fetch(previous.messageId).catch(() => null) : null;
    if (old && oldChannel.id === channel.id) return old.edit(payload);

    const sent = await channel.send(payload);
    await old?.delete().catch(() => null);
    return sent;
}
