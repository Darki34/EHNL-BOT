import {
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    PermissionFlagsBits,
    RoleSelectMenuBuilder,
    UserSelectMenuBuilder,
} from 'discord.js';
import { createEmbed } from '../utils/embeds.js';
import { getApplications } from '../utils/database.js';
import { getAbsences } from './absenceService.js';
import { canDisableSecurity, getSecurityConfig } from './securityService.js';
import { WarningService } from './moderation/warningService.js';
import { getGuildConfig } from './config/guildConfig.js';

export const SECURITY_TOGGLES = {
    antiSpam: 'Anti-spam',
    antiInvite: 'Discord-uitnodigingen',
    antiLinks: 'Websitelinks',
    antiMentionSpam: 'Anti-mention-spam',
    antiCaps: 'Hoofdletterspam',
    antiDuplicate: 'Herhaalspam',
    antiRaid: 'Anti-raid',
    antiNewAccounts: 'Nieuwe accounts',
};

const button = (id, label, style = ButtonStyle.Secondary) =>
    new ButtonBuilder().setCustomId(`admin_btn:${id}`).setLabel(label).setStyle(style);

export function isLocked(channel) {
    const everyone = channel.permissionOverwrites?.cache.get(channel.guild.id);
    return Boolean(everyone?.deny.has(PermissionFlagsBits.SendMessages));
}

/** The owner and administrators are trusted when opening applications for protected roles. */
export const canSetAdminRole = (member) =>
    member.guild.ownerId === member.id || member.permissions.has(PermissionFlagsBits.Administrator);

export const canManageAdminRoles = (member) => member.guild.ownerId === member.id;

export function getAdminRoleIds(config) {
    const roles = Array.isArray(config?.adminRoles) && config.adminRoles.length
        ? config.adminRoles
        : config?.adminRole ? [config.adminRole] : [];
    return [...new Set(roles)];
}

export async function hasAdminRole(client, member) {
    const config = await getGuildConfig(client, member.guild.id);
    return getAdminRoleIds(config).some((roleId) => member.roles.cache.has(roleId));
}

export async function buildHome(client, guild, channel, viewer) {
    const config = await getGuildConfig(client, guild.id);
    const adminRoles = getAdminRoleIds(config).filter((roleId) => guild.roles.cache.has(roleId));
    const roleSelect = new RoleSelectMenuBuilder()
        .setCustomId('admin_role')
        .setPlaceholder('Kies adminrollen...')
        .setMinValues(0)
        .setMaxValues(25);
    if (adminRoles.length) roleSelect.setDefaultRoles(...adminRoles);
    const security = await getSecurityConfig(client, guild.id);
    const absences = Object.keys(await getAbsences(client, guild.id)).length;
    const pending = (await getApplications(client, guild.id, { status: 'pending' })).length;
    const locked = isLocked(channel);
    const securityEntries = Object.entries(SECURITY_TOGGLES);
    const securityRows = [];

    for (let index = 0; index < securityEntries.length; index += 4) {
        const rowButtons = securityEntries.slice(index, index + 4).map(([field, label]) =>
            button(`toggle:${field}`, `${label}: ${security[field] ? 'aan' : 'uit'}`, security[field] ? ButtonStyle.Success : ButtonStyle.Secondary)
                .setDisabled(security[field] && !(viewer && canDisableSecurity(viewer))),
        );
        if (index + 4 >= securityEntries.length) {
            rowButtons.push(button('home', 'Vernieuwen', ButtonStyle.Primary));
        }
        securityRows.push(new ActionRowBuilder().addComponents(...rowButtons));
    }

    const embed = createEmbed({
        title: '🛠️ Adminpaneel',
        description: `Beheer **${guild.name}** met de knoppen hieronder, of kies onderaan een lid.`,
        fields: [
            { name: 'Leden', value: `${guild.memberCount}`, inline: true },
            { name: 'Adminrollen', value: adminRoles.length ? adminRoles.map((roleId) => `<@&${roleId}>`).join(', ') : 'niet ingesteld', inline: true },
            { name: 'Open sollicitaties', value: `${pending}`, inline: true },
            { name: 'Ziek of afwezig', value: `${absences}`, inline: true },
            {
                name: 'Beveiliging',
                value: Object.entries(SECURITY_TOGGLES)
                    .map(([field, label]) => `${security[field] ? '🟢' : '🔴'} ${label}`)
                    .join('\n'),
            },
            { name: 'Dit kanaal', value: `<#${channel.id}> is ${locked ? '🔒 vergrendeld' : '🔓 open'}` },
        ],
        footer: security.logChannelId ? null : 'Meldkanaal voor beveiliging stel je in met /security set.',
    });

    return {
        embeds: [embed],
        components: [
            ...securityRows,
            new ActionRowBuilder().addComponents(
                button('lock', locked ? 'Kanaal openen' : 'Kanaal vergrendelen', locked ? ButtonStyle.Success : ButtonStyle.Danger),
                button('purge', 'Berichten wissen', ButtonStyle.Danger),
                button('absences', 'Wie is er weg'),
                ...(viewer?.id === guild.ownerId
                    ? [
                        new ButtonBuilder().setCustomId('panel_btn:tickets:open').setLabel('Tickets').setEmoji('🎫').setStyle(ButtonStyle.Primary),
                        new ButtonBuilder().setCustomId('panel_btn:apps:open').setLabel('Sollicitaties').setEmoji('📋').setStyle(ButtonStyle.Primary),
                    ]
                    : []),
            ),
            new ActionRowBuilder().addComponents(
                new UserSelectMenuBuilder().setCustomId('admin_user').setPlaceholder('Kies een lid om te beheren...'),
            ),
            ...(viewer && canManageAdminRoles(viewer) ? [new ActionRowBuilder().addComponents(roleSelect)] : []),
        ],
    };
}

export async function buildMemberView(member, notice) {
    const warnings = await WarningService.getWarnings(member.guild.id, member.id);
    const timedOut = member.isCommunicationDisabled();
    const embed = createEmbed({
        title: `👤 ${member.user.tag}`,
        description: notice || 'Kies wat je met dit lid wilt doen.',
        thumbnail: member.user.displayAvatarURL(),
        fields: [
            { name: 'Lid', value: `<@${member.id}>`, inline: true },
            { name: 'Waarschuwingen', value: `${warnings.length}`, inline: true },
            { name: 'Time-out', value: timedOut ? `tot <t:${Math.floor(member.communicationDisabledUntilTimestamp / 1000)}:f>` : 'geen', inline: true },
            ...(member.joinedTimestamp ? [{ name: 'In de server sinds', value: `<t:${Math.floor(member.joinedTimestamp / 1000)}:R>`, inline: true }] : []),
            { name: 'Account gemaakt', value: `<t:${Math.floor(member.user.createdTimestamp / 1000)}:R>`, inline: true },
        ],
    });

    return {
        embeds: [embed],
        components: [
            new ActionRowBuilder().addComponents(
                button(`warn:${member.id}`, 'Waarschuwen', ButtonStyle.Primary),
                timedOut
                    ? button(`untimeout:${member.id}`, 'Time-out opheffen', ButtonStyle.Success)
                    : button(`timeout:${member.id}`, 'Time-out', ButtonStyle.Primary),
                button(`kick:${member.id}`, 'Kick', ButtonStyle.Danger),
                button(`ban:${member.id}`, 'Ban', ButtonStyle.Danger),
                button('home', 'Terug'),
            ),
        ],
    };
}
