import { SlashCommandBuilder, PermissionFlagsBits, PermissionsBitField, ChannelType, MessageFlags } from 'discord.js';
import { createEmbed, errorEmbed, successEmbed, infoEmbed, warningEmbed } from '../../utils/embeds.js';
import { logModerationAction } from '../../utils/moderation.js';
import { logger } from '../../utils/logger.js';
import { WarningService } from '../../services/moderation/warningService.js';
import { ModerationService } from '../../services/moderation/moderationService.js';
import { TitanBotError, ErrorTypes } from '../../utils/errorHandler.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { getSecurityConfig } from '../../services/securityService.js';
export default {
    data: new SlashCommandBuilder()
        .setName("warn")
        .setDescription("Warn a user")
        .addUserOption((o) =>
            o
                .setName("target")
                .setRequired(true)
                .setDescription("User to warn"),
        )
        .addStringOption((o) =>
            o
                .setName("reason")
                .setRequired(true)
                .setDescription("Reason for the warning"),
        )
        .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers),
    category: "moderation",

    async execute(interaction, config, client) {
        const deferSuccess = await InteractionHelper.safeDefer(interaction);
        if (!deferSuccess) {
            logger.warn(`Warn interaction defer failed`, {
                userId: interaction.user.id,
                guildId: interaction.guildId,
                commandName: 'warn'
            });
            return;
        }

        const target = interaction.options.getUser("target");
        const member = interaction.options.getMember("target");
        const reason = interaction.options.getString("reason");
        const moderator = interaction.user;
        const guildId = interaction.guildId;

        if (!target) {
            throw new TitanBotError(
                'Missing target user',
                ErrorTypes.USER_INPUT,
                'Please specify a user to warn.',
                { subtype: 'invalid_user' },
            );
        }

        if (!reason) {
            throw new TitanBotError(
                'Missing warning reason',
                ErrorTypes.VALIDATION,
                'Please provide a reason for the warning.',
                { subtype: 'missing_required' },
            );
        }

        if (!member) {
            throw new TitanBotError(
                "Target not found",
                ErrorTypes.USER_INPUT,
                "This user is not in the server."
            );
        }

        ModerationService.assertModerationHierarchy(interaction.member, member, 'warn');

        const { id, totalCount } = await WarningService.addWarning({
            guildId,
            userId: target.id,
            moderatorId: moderator.id,
            reason,
            timestamp: Date.now()
        });

        await logModerationAction({
            client,
            guild: interaction.guild,
            event: {
                action: "User warned",
                target: `${target.tag} (${target.id})`,
                executor: `${moderator.tag} (${moderator.id})`,
                reason,
                metadata: {
                    userId: target.id,
                    moderatorId: moderator.id,
                    totalWarns: totalCount,
                    warningNumber: totalCount,
                    warningId: id
                }
            }
        });

        const securityConfig = await getSecurityConfig(client, guildId);
        let escalationMessage = '';
        if (
            securityConfig.warningEscalation
            && totalCount === securityConfig.warningThreshold
            && member.moderatable
        ) {
            const timeoutMs = securityConfig.warningTimeoutMs;
            await member.timeout(timeoutMs, `Automatic warning escalation: ${totalCount} warnings`);
            const escalationMinutes = Math.round(timeoutMs / 60_000);
            const escalationCaseId = await logModerationAction({
                client,
                guild: interaction.guild,
                event: {
                    action: "Member Timed Out",
                    target: `${target.tag} (${target.id})`,
                    executor: `${client.user.tag} (${client.user.id})`,
                    reason: `Automatic escalation after ${totalCount} warnings`,
                    duration: `${escalationMinutes} minutes`,
                    metadata: { userId: target.id, moderatorId: client.user.id, warningCount: totalCount, automatic: true }
                }
            });
            escalationMessage = `\\n**Automatic action:** timeout for ${escalationMinutes} minutes (case #${escalationCaseId}).`;
        } else if (securityConfig.warningEscalation && totalCount === securityConfig.warningThreshold && !member.moderatable) {
            escalationMessage = '\\n**Automatic action:** timeout could not be applied because the bot lacks permission or role priority.';
        }

        await InteractionHelper.safeEditReply(interaction, {
            embeds: [
                successEmbed(
                    `⚠️ **Gewaarschuwd:** ${target.tag}`,
                    `**Reason:** ${reason}\n**Total warnings:** ${totalCount}${escalationMessage}`,
                ),
            ],
        });
    }
};