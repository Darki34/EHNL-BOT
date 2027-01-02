import { successEmbed } from '../../../utils/embeds.js';

import ConfigService from '../../../services/config/configService.js';
import { MessageFlags } from 'discord.js';
import { logger } from '../../../utils/logger.js';
import { ErrorTypes, replyUserError } from '../../../utils/errorHandler.js';

function extractId(value) {
    if (!value || typeof value !== 'string') return null;

    const channelMention = value.match(/^<#(\d+)>$/);
    if (channelMention) return channelMention[1];

    const roleMention = value.match(/^<@&(\d+)>$/);
    if (roleMention) return roleMention[1];

    const digits = value.match(/^(\d{17,19})$/);
    if (digits) return digits[1];

    return null;
}

function parseValue(key, rawValue) {
    const value = rawValue.trim();

    if (['modRole', 'adminRole', 'autoRole', 'logChannelId'].includes(key)) {
        if (value.toLowerCase() === 'none') {
            return null;
        }
        const id = extractId(value);
        if (!id) {
            throw new Error('Please provide a valid mention or ID.');
        }
        return id;
    }

    if (key === 'dmOnClose') {
        if (['ja', 'aan', 'yes', 'true', 'enabled', 'enable'].includes(value.toLowerCase())) {
            return true;
        }
        if (['nee', 'uit', 'no', 'false', 'disabled', 'disable'].includes(value.toLowerCase())) {
            return false;
        }
        throw new Error('Voer ja of nee in.');
    }

    if (key === 'prefix') {
        if (value.length < 1 || value.length > 10 || /\s/.test(value)) {
            throw new Error('Het voorvoegsel moet 1-10 tekens zijn, zonder spaties.');
        }
        return value;
    }

    return value;
}

function resolveModalValue(key, interaction) {
    if (key === 'logChannelId') {
        const channelId = interaction.fields.getField('log_channel')?.values?.[0];
        if (!channelId) {
            throw new Error('Kies een logkanaal.');
        }
        return channelId;
    }

    if (key === 'modRole') {
        const roleId = interaction.fields.getField('mod_role')?.values?.[0];
        if (!roleId) {
            throw new Error('Kies een moderatorrol.');
        }
        return roleId;
    }

    const rawValue = interaction.fields.getTextInputValue('value');
    return parseValue(key, rawValue);
}

function buildSuccessMessage(key, value, guild) {
    if (key === 'logChannelId') {
        const channel = guild?.channels?.cache?.get(value);
        return `Logkanaal ingesteld op ${channel ?? `<#${value}>`}.`;
    }

    if (key === 'modRole') {
        const role = guild?.roles?.cache?.get(value);
        return `Moderatorrol ingesteld op ${role ?? `<@&${value}>`}.`;
    }

    return `De instelling \`${key}\` is bijgewerkt.`;
}

export default {
    name: 'config_modal',
    async execute(interaction) {
        const [key, guildId] = interaction.customId.split(':').slice(1);

        try {
            if (key === 'adminRole' && interaction.guild?.ownerId !== interaction.user.id) {
                throw new Error('Alleen de eigenaar van de server kan de adminrol wijzigen.');
            }
            const value = resolveModalValue(key, interaction);
            await ConfigService.updateSetting(interaction.client, guildId, key, value, interaction.user.id);

            await interaction.reply({
                embeds: [successEmbed('Instellingen bijgewerkt', buildSuccessMessage(key, value, interaction.guild))],
                flags: MessageFlags.Ephemeral,
            });
        } catch (error) {
            logger.error('Config modal handler error:', error);
            await replyUserError(interaction, { type: ErrorTypes.CONFIGURATION, message: error.message || 'Probeer het opnieuw.' });
        }
    },
};
