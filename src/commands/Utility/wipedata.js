import { SlashCommandBuilder, MessageFlags } from 'discord.js';
import { createEmbed, errorEmbed, warningEmbed } from '../../utils/embeds.js';
import { getConfirmationButtons } from '../../utils/components.js';
import { logger } from '../../utils/logger.js';

import { InteractionHelper } from '../../utils/interactionHelper.js';
export default {
    slashOnly: true,
    data: new SlashCommandBuilder()
        .setName('wipedata')
        .setDescription('Verwijder al je persoonlijke gegevens uit de bot (definitief)'),

    async execute(interaction, guildConfig, client) {
        const warningMessage = 
            `⚠️ **DIT KAN NIET ONGEDAAN WORDEN!** ⚠️\n\n` +
            `Dit verwijdert definitief **AL** je gegevens van deze server, waaronder:\n` +
            `• 💰 Saldo (portemonnee en bank)\n` +
            `• 📊 Levels en XP\n` +
            `• 🎒 Inventaris\n` +
            `• 🛍️ Aankopen\n` +
            `• 🎂 Verjaardag\n` +
            `• 🔢 Tellergegevens\n` +
            `• 📋 Alle andere persoonlijke gegevens\n\n` +
            `**Dit kan niet worden teruggedraaid. Weet je het heel zeker?**`;

        const embed = warningEmbed('Alle gegevens wissen', warningMessage);

        const confirmButtons = getConfirmationButtons('wipedata');

        await InteractionHelper.safeReply(interaction, {
            embeds: [embed],
            components: [confirmButtons],
            flags: MessageFlags.Ephemeral
        });

        logger.info(`Wipedata command executed - confirmation prompt shown`, {
            userId: interaction.user.id,
            guildId: interaction.guildId
        });
    }
};