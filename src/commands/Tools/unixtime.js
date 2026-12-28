import { SlashCommandBuilder, MessageFlags } from 'discord.js';
import { createEmbed, errorEmbed, successEmbed, infoEmbed, warningEmbed } from '../../utils/embeds.js';
import { logger } from '../../utils/logger.js';
import { getColor } from '../../config/bot.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
export default {
    data: new SlashCommandBuilder()
        .setName('unixtime')
        .setDescription('Bekijk de huidige Unix-timestamp'),

    async execute(interaction) {
        await InteractionHelper.safeExecute(
            interaction,
            async () => {
                const now = new Date();
                const unixTimestamp = Math.floor(now.getTime() / 1000);

                const embed = successEmbed(
                    '⏱️ Huidige Unix-timestamp',
                    `**Seconden sinds Unix Epoch:** \`${unixTimestamp}\`\n` +
                    `**Milliseconden sinds Unix Epoch:** \`${now.getTime()}\`\n\n` +
                    `**Leesbaar (UTC):** ${now.toUTCString()}\n` +
                    `**ISO-notatie:** ${now.toISOString()}`
                );
                embed.setColor(getColor('success'));

                await InteractionHelper.safeEditReply(interaction, {
                    embeds: [embed],
                });
            },
            'Unix-timestamp ophalen mislukt. Probeer het opnieuw.',
            {
                autoDefer: true,
                deferOptions: { flags: MessageFlags.Ephemeral }
            }
        );
    },
};