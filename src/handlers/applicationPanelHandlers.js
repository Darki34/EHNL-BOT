import { ActionRowBuilder, EmbedBuilder, MessageFlags, ModalBuilder, PermissionFlagsBits, TextInputBuilder, TextInputStyle } from 'discord.js';
import { createEmbed } from '../utils/embeds.js';
import { logger } from '../utils/logger.js';
import { getApplicationStatusColor } from '../config/bot.js';
import { getApplication, getApplicationRoles, getUserApplications } from '../utils/database.js';
import ApplicationService from '../services/applicationService.js';
import { getGuildConfig } from '../services/config/guildConfig.js';
import { canSetAdminRole } from '../services/adminPanelService.js';
import {
    STATUS_LABELS,
    buildApplicationModal,
    findBlocker,
    getQuestions,
} from '../services/applicationPanelService.js';

const ephemeral = (interaction, content) => interaction.reply({ content, flags: MessageFlags.Ephemeral });

export const applyButton = {
    name: 'app_apply',
    async execute(interaction, client, [roleId]) {
        const roles = await getApplicationRoles(client, interaction.guildId);
        const application = roles.find((app) => app.roleId === roleId);
        const blocker = await findBlocker(client, interaction.member, application);
        if (blocker) return ephemeral(interaction, blocker);

        const questions = await getQuestions(client, interaction.guildId, roleId);
        return interaction.showModal(buildApplicationModal(application, questions));
    },
};

export const statusButton = {
    name: 'app_status',
    async execute(interaction, client) {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const own = await getUserApplications(client, interaction.guildId, interaction.user.id);
        const lines = own
            .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
            .slice(0, 10)
            .map((app) => `**${app.roleName}** — ${STATUS_LABELS[app.status] ?? app.status}, ingediend <t:${Math.floor(new Date(app.createdAt) / 1000)}:R>`);
        return interaction.editReply({ embeds: [createEmbed({
            title: 'Mijn sollicitaties',
            description: lines.join('\n') || 'Je hebt nog niet gesolliciteerd.',
        })] });
    },
};

export const decideButton = {
    name: 'app_decide',
    async execute(interaction, client, [action, applicationId]) {
        await ApplicationService.checkManagerPermission(client, interaction.guildId, interaction.member);
        const application = await getApplication(client, interaction.guildId, applicationId);
        if (!application) return ephemeral(interaction, 'Deze sollicitatie bestaat niet meer.');
        if (application.status !== 'pending') return ephemeral(interaction, 'Deze sollicitatie is al beoordeeld.');

        const modal = new ModalBuilder()
            .setCustomId(`app_decide_modal:${action}:${applicationId}`)
            .setTitle(action === 'approve' ? 'Sollicitant aannemen' : 'Sollicitant afwijzen')
            .addComponents(new ActionRowBuilder().addComponents(new TextInputBuilder()
                .setCustomId('reason')
                .setLabel('Toelichting voor de sollicitant (optioneel)')
                .setStyle(TextInputStyle.Paragraph)
                .setRequired(false)
                .setMaxLength(500)));
        return interaction.showModal(modal);
    },
};

export const decideModal = {
    name: 'app_decide_modal',
    async execute(interaction, client, [action, applicationId]) {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        // Checked again: permissions can change while the form is open.
        await ApplicationService.checkManagerPermission(client, interaction.guildId, interaction.member);

        const application = await getApplication(client, interaction.guildId, applicationId);
        if (!application || application.status !== 'pending') {
            return interaction.editReply('Deze sollicitatie is al beoordeeld of bestaat niet meer.');
        }

        if (action === 'approve' && !canSetAdminRole(interaction.member)) {
            const role = interaction.guild.roles.cache.get(application.roleId);
            const { adminRole } = await getGuildConfig(client, interaction.guildId);
            if (role && (role.id === adminRole || role.permissions.has(PermissionFlagsBits.Administrator))) {
                return interaction.editReply('Alleen de eigenaar of een Administrator kan iemand voor deze rol aannemen.');
            }
        }

        const reason = interaction.fields.getTextInputValue('reason').trim();
        await ApplicationService.reviewApplication(client, interaction.guildId, applicationId, {
            action,
            reason,
            reviewerId: interaction.user.id,
        });
        const status = action === 'approve' ? 'approved' : 'denied';
        const problems = [];

        if (status === 'approved') {
            try {
                const member = await interaction.guild.members.fetch(application.userId);
                await member.roles.add(application.roleId, `Sollicitatie aangenomen door ${interaction.user.tag}`);
            } catch (error) {
                logger.warn(`Could not give application role: ${error.message}`);
                problems.push('Ik kon de rol niet geven. Controleer of mijn rol erboven staat en geef hem zelf.');
            }
        }

        try {
            const user = await client.users.fetch(application.userId);
            await user.send({ embeds: [createEmbed({
                title: status === 'approved' ? '🎉 Je bent aangenomen' : 'Je sollicitatie is afgewezen',
                description: `Sollicitatie **${application.roleName}** in **${interaction.guild.name}**.${reason ? `\n\n**Toelichting:** ${reason}` : ''}`,
            }).setColor(getApplicationStatusColor(status))] });
        } catch {
            problems.push('De sollicitant heeft geen privébericht ontvangen.');
        }

        const card = interaction.message?.embeds[0];
        if (card) {
            const embed = EmbedBuilder.from(card)
                .setColor(getApplicationStatusColor(status))
                .spliceFields(0, 1, {
                    name: 'Status',
                    value: `${STATUS_LABELS[status]} door <@${interaction.user.id}>${reason ? `\n${reason}` : ''}`,
                });
            // Long answers plus the note can pass Discord's size limit; then only drop the buttons.
            await interaction.message.edit({ embeds: [embed], components: [] })
                .catch(() => interaction.message.edit({ components: [] }))
                .catch((error) => logger.warn(`Could not update review message: ${error.message}`));
        }

        return interaction.editReply([`${STATUS_LABELS[status]}.`, ...problems].join('\n'));
    },
};
