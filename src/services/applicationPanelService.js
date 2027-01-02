import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ModalBuilder, PermissionFlagsBits, TextInputBuilder, TextInputStyle } from 'discord.js';
import { createEmbed } from '../utils/embeds.js';
import { getApplicationStatusColor, getDefaultApplicationQuestions } from '../config/bot.js';
import {
    getApplicationRoles,
    getApplicationRoleSettings,
    getApplicationSettings,
    getUserApplications,
} from '../utils/database.js';
import ApplicationService from './applicationService.js';
import { publishPanel } from './panelMessageService.js';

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

export function buildPanel(applications, { title, text, open = true } = {}) {
    const available = open ? applications.slice(0, MAX_PANEL_APPLICATIONS) : [];
    const embed = createEmbed({
        title: title || '📋 Solliciteren',
        description: available.length
            ? [
                text || 'Wil je het team versterken? Kies hieronder waarvoor je wilt solliciteren.',
                '',
                '**Zo werkt het**',
                '1️⃣ Klik op de knop van je keuze',
                '2️⃣ Vul het korte formulier in',
                '3️⃣ Je krijgt een privébericht zodra er een beslissing is',
            ].join('\n')
            : 'Sollicitaties zijn op dit moment **gesloten**. Houd dit kanaal in de gaten.',
        fields: available.map((app) => ({
            name: app.name,
            value: `${app.description ? `${cut(app.description, 100)}\n` : ''}<@&${app.roleId}>`,
            inline: true,
        })),
        footer: 'Zet privéberichten aan, dan hoor je de uitslag.',
    });

    const rows = [];
    for (let i = 0; i < available.length; i += 5) {
        rows.push(new ActionRowBuilder().addComponents(available.slice(i, i + 5).map((app) => new ButtonBuilder()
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

/** Posts the panel in `channel` (or updates the one already there) and remembers where it is. */
export async function publishApplicationPanel(client, guild, channel) {
    const settings = await getApplicationSettings(client, guild.id);
    const applications = await getOpenApplications(client, guild);
    const payload = buildPanel(applications, { title: settings.panelTitle, text: settings.panelText, open: settings.enabled });
    const message = await publishPanel(guild, channel, payload, {
        channelId: settings.panelChannelId,
        messageId: settings.panelMessageId,
    });
    await ApplicationService.updateSettings(client, guild.id, { panelChannelId: channel.id, panelMessageId: message.id });
    return message;
}

/** Updates a posted panel after a setting changed. Does nothing when there is none. */
export async function refreshApplicationPanel(client, guild) {
    const { panelChannelId } = await getApplicationSettings(client, guild.id);
    if (!panelChannelId) return;
    const channel = await guild.channels.fetch(panelChannelId).catch(() => null);
    if (channel) await publishApplicationPanel(client, guild, channel);
}

/**
 * Accepting an application hands out its role, so setting one up must not let
 * anyone give away more than they hold. Returns why the role is refused, or null.
 */
export function applicationRoleProblem(member, role, { adminRole, adminRoles = [], isTrusted }) {
    const { guild } = member;
    const protectedAdminRoles = new Set([adminRole, ...adminRoles].filter(Boolean));
    if (role.id === guild.id || role.managed) return '@everyone en botrollen kunnen niet gebruikt worden.';
    if (role.permissions.has(PermissionFlagsBits.Administrator)) return 'Een rol met **Administrator** kun je niet via een sollicitatie uitdelen.';
    if (protectedAdminRoles.has(role.id) && !isTrusted) return 'Alleen de eigenaar of een Administrator kan een adminrol openstellen.';
    if (guild.ownerId !== member.id && role.position >= member.roles.highest.position) return 'Die rol staat niet onder jouw hoogste rol.';
    if (role.position >= guild.members.me.roles.highest.position) return 'Die rol staat boven de mijne, ik kan hem niet geven. Zet mijn rol hoger.';
    return null;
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
