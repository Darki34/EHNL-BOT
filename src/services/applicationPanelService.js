import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ModalBuilder, TextInputBuilder, TextInputStyle } from 'discord.js';
import { createEmbed } from '../utils/embeds.js';
import { getApplicationStatusColor, getDefaultApplicationQuestions } from '../config/bot.js';
import {
    getApplicationRoles,
    getApplicationRoleSettings,
    getApplicationSettings,
    getUserApplications,
} from '../utils/database.js';
import ApplicationService from './applicationService.js';

// Five rows per message: four for applications, one for the status button.
export const MAX_PANEL_APPLICATIONS = 20;

export const STATUS_LABELS = {
    pending: '🟡 In behandeling',
    approved: '🟢 Aangenomen',
    denied: '🔴 Afgewezen',
};

const cut = (text, max) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

export async function getQuestions(client, guildId, roleId) {
    const settings = await getApplicationSettings(client, guildId);
    const roleSettings = await getApplicationRoleSettings(client, guildId, roleId);
    const questions = roleSettings.questions?.length
        ? roleSettings.questions
        : settings.questions?.length ? settings.questions : getDefaultApplicationQuestions();
    // A Discord form holds at most five inputs.
    return questions.slice(0, 5);
}

export async function getOpenApplications(client, guild) {
    const roles = await getApplicationRoles(client, guild.id);
    return roles.filter((app) => app.enabled !== false && guild.roles.cache.has(app.roleId));
}

export function buildPanel(applications, { title, text } = {}) {
    const embed = createEmbed({
        title: title || '📋 Solliciteren',
        description: [
            text || 'Wil je het team versterken? Kies hieronder waarvoor je wilt solliciteren.',
            '',
            '**Zo werkt het**',
            '1. Klik op de knop van je keuze',
            '2. Vul het formulier in',
            '3. Je krijgt een privébericht zodra er een beslissing is',
            '',
            '**Open sollicitaties**',
            ...applications.map((app) => `• **${app.name}** — <@&${app.roleId}>`),
        ].join('\n'),
        footer: 'Zet privéberichten aan, dan hoor je de uitslag.',
    });

    const rows = [];
    for (let i = 0; i < applications.length; i += 5) {
        rows.push(new ActionRowBuilder().addComponents(applications.slice(i, i + 5).map((app) => new ButtonBuilder()
            .setCustomId(`app_apply:${app.roleId}`)
            .setLabel(cut(app.name, 80))
            .setStyle(ButtonStyle.Primary))));
    }
    rows.push(new ActionRowBuilder().addComponents(new ButtonBuilder()
        .setCustomId('app_status')
        .setLabel('Mijn sollicitaties')
        .setEmoji('🔎')
        .setStyle(ButtonStyle.Secondary)));

    return { embeds: [embed], components: rows };
}

/** Returns why this member cannot apply right now, or null. Checked before the form opens. */
export async function findBlocker(client, member, application) {
    const guildId = member.guild.id;
    const settings = await getApplicationSettings(client, guildId);
    if (!settings.enabled) return 'Sollicitaties staan op dit moment uit.';
    if (!application || application.enabled === false || !member.guild.roles.cache.has(application.roleId)) {
        return 'Deze sollicitatie is niet meer open.';
    }
    if (member.roles.cache.has(application.roleId)) return 'Je hebt deze rol al.';
    const own = await getUserApplications(client, guildId, member.id);
    if (own.some((entry) => entry.status === 'pending')) {
        return 'Je hebt al een open sollicitatie. Wacht tot die is beoordeeld.';
    }
    const readyAt = ApplicationService.cooldownEndsAt(guildId, member.id);
    if (readyAt) return `Je kunt <t:${Math.ceil(readyAt / 1000)}:R> weer solliciteren.`;
    return null;
}

export function buildApplicationModal(application, questions) {
    const modal = new ModalBuilder()
        .setCustomId(`app_modal_${application.roleId}`)
        .setTitle(cut(`Sollicitatie: ${application.name}`, 45));

    questions.forEach((question, index) => {
        const input = new TextInputBuilder()
            .setCustomId(`q${index}`)
            .setLabel(cut(question, 45))
            .setStyle(TextInputStyle.Paragraph)
            .setRequired(true)
            .setMaxLength(1000);
        if (question.length > 45) input.setPlaceholder(cut(question, 100));
        modal.addComponents(new ActionRowBuilder().addComponents(input));
    });

    return modal;
}

export function buildReviewMessage(application, member) {
    const embed = createEmbed({
        title: cut(`📋 Sollicitatie: ${application.roleName}`, 256),
        description: [
            `**Van:** <@${application.userId}> (${application.username})`,
            `**Rol:** <@&${application.roleId}>`,
            `**Account gemaakt:** <t:${Math.floor(member.user.createdTimestamp / 1000)}:R>`,
            ...(member.joinedTimestamp ? [`**In de server sinds:** <t:${Math.floor(member.joinedTimestamp / 1000)}:R>`] : []),
        ].join('\n'),
        // "Status" stays the first field: deciding replaces it.
        fields: [
            { name: 'Status', value: STATUS_LABELS.pending },
            ...application.answers.map((item, index) => ({
                name: cut(`${index + 1}. ${item.question}`, 256),
                value: cut(item.answer, 950),
            })),
        ],
        footer: `ID: ${application.id}`,
        thumbnail: application.avatar,
    }).setColor(getApplicationStatusColor('pending'));

    const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`app_decide:approve:${application.id}`).setLabel('Aannemen').setEmoji('✅').setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId(`app_decide:deny:${application.id}`).setLabel('Afwijzen').setEmoji('✖️').setStyle(ButtonStyle.Danger),
    );

    return { embeds: [embed], components: [row], allowedMentions: { parse: [] } };
}
