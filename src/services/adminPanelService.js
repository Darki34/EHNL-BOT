import {
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    PermissionFlagsBits,
    RoleSelectMenuBuilder,
    StringSelectMenuBuilder,
    UserSelectMenuBuilder,
} from 'discord.js';
import { createEmbed } from '../utils/embeds.js';
import { getApplications } from '../utils/database.js';
import { getAbsences } from './absenceService.js';
import { canDisableSecurity, getSecurityConfig } from './securityService.js';
import { WarningService } from './moderation/warningService.js';
import { getGuildConfig } from './config/guildConfig.js';

export const BOT_OWNER_IDS = new Set(['1459478449638084729', '1563489965503938654']);
export const isBotOwner = (userId) => BOT_OWNER_IDS.has(userId);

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

export const canManageAdminRoles = (member) => member.guild.ownerId === member.id || isBotOwner(member.id);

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
        .setPlaceholder('Select admin roles...')
        .setMinValues(0)
        .setMaxValues(25);
    if (adminRoles.length) roleSelect.setDefaultRoles(...adminRoles);
    const security = await getSecurityConfig(client, guild.id);
    const absences = Object.keys(await getAbsences(client, guild.id)).length;
    const pending = (await getApplications(client, guild.id, { status: 'pending' })).length;
    const locked = isLocked(channel);
    const botDisabled = Boolean(config.botDisabled);
    const ownerServers = isBotOwner(viewer?.id)
        ? [...client.guilds.cache.values()].sort((a, b) => a.name.localeCompare(b.name)).slice(0, 25)
        : [];
    const ownerServerOptions = await Promise.all(ownerServers.map(async (server) => {
        const serverConfig = server.id === guild.id ? config : await getGuildConfig(client, server.id);
        return {
            label: server.name.slice(0, 100),
            description: serverConfig.botDisabled ? 'Bot is currently OFF' : 'Bot is currently ON',
            value: server.id,
        };
    }));
    const securityEntries = Object.entries(SECURITY_TOGGLES);
    const securityRows = [];

    for (let index = 0; index < securityEntries.length; index += 4) {
        const rowButtons = securityEntries.slice(index, index + 4).map(([field, label]) =>
            button(`toggle:${field}`, `${label}: ${security[field] ? 'aan' : 'uit'}`, security[field] ? ButtonStyle.Success : ButtonStyle.Secondary)
                .setDisabled(security[field] && !(viewer && canDisableSecurity(viewer))),
        );
        if (index + 4 >= securityEntries.length) {
            rowButtons.push(button('home', 'Refresh', ButtonStyle.Primary));
        }
        securityRows.push(new ActionRowBuilder().addComponents(...rowButtons));
    }

    const embed = createEmbed({
        title: '🛠️ Admin Panel',
        description: `Manage **${guild.name}** using the buttons below, or select a member at the bottom.`,
        fields: [
            { name: 'Members', value: `${guild.memberCount}`, inline: true },
            ...(isBotOwner(viewer?.id) ? [{ name: 'Bot in this server', value: botDisabled ? '🔴 Disabled' : '🟢 Enabled', inline: true }] : []),
            { name: 'Admin roles', value: adminRoles.length ? adminRoles.map((roleId) => `<@&${roleId}>`).join(', ') : 'Not configured', inline: true },
            { name: 'Pending applications', value: `${pending}`, inline: true },
            { name: 'Absent members', value: `${absences}`, inline: true },
            {
                name: 'Security',
                value: Object.entries(SECURITY_TOGGLES)
                    .map(([field, label]) => `${security[field] ? '🟢' : '🔴'} ${label}`)
                    .join('\n'),
            },
            { name: 'Current channel', value: `<#${channel.id}> is ${locked ? '🔒 locked' : '🔓 unlocked'}` },
        ],
        footer: security.logChannelId ? null : 'Set a security log channel with /security set.',
    });

    return {
        embeds: [embed],
        components: [
            ...securityRows,
            new ActionRowBuilder().addComponents(
                button('lock', locked ? 'Unlock channel' : 'Lock channel', locked ? ButtonStyle.Success : ButtonStyle.Danger),
                button('purge', 'Delete messages', ButtonStyle.Danger),
                button('absences', 'View absences'),
                ...(viewer && (viewer.id === guild.ownerId || isBotOwner(viewer.id))
                    ? [
                        new ButtonBuilder().setCustomId('panel_btn:tickets:open').setLabel('Ticket Manager').setEmoji('🎫').setStyle(ButtonStyle.Primary),
                        new ButtonBuilder().setCustomId('panel_btn:apps:open').setLabel('Applications').setEmoji('📋').setStyle(ButtonStyle.Primary),
                    ]
                    : []),
            ),
            ...(viewer && (viewer.id === guild.ownerId || isBotOwner(viewer.id))
                ? [new ActionRowBuilder().addComponents(
                    button('status', 'Bot status', ButtonStyle.Success),
                    button('serverinfo', 'Server info', ButtonStyle.Secondary),
                )]
                : []),
            ...(isBotOwner(viewer?.id) && ownerServerOptions.length ? [new ActionRowBuilder().addComponents(
                new StringSelectMenuBuilder()
                    .setCustomId('admin_guild_toggle')
                    .setPlaceholder('Select another server to enable / disable the bot...')
                    .addOptions(ownerServerOptions),
            )] : []),
            new ActionRowBuilder().addComponents(
                new UserSelectMenuBuilder().setCustomId('admin_user').setPlaceholder('Select a member to manage...'),
            ),
            ...(viewer && canManageAdminRoles(viewer) && !isBotOwner(viewer.id) ? [new ActionRowBuilder().addComponents(roleSelect)] : []),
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
                button('home', 'Back'),
            ),
        ],
    };
}
