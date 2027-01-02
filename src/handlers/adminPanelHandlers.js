import {
    ActionRowBuilder,
    MessageFlags,
    ModalBuilder,
    PermissionFlagsBits,
    TextInputBuilder,
    TextInputStyle,
} from 'discord.js';
import { createEmbed } from '../utils/embeds.js';
import { logger } from '../utils/logger.js';
import { logEvent, logModerationAction } from '../utils/moderation.js';
import { getApplications } from '../utils/database.js';
import { ABSENCE_TYPES, getAbsences } from '../services/absenceService.js';
import { canDisableSecurity, getSecurityConfig, saveSecurityConfig } from '../services/securityService.js';
import { ModerationService } from '../services/moderation/moderationService.js';
import { WarningService } from '../services/moderation/warningService.js';
import { getGuildConfig, updateGuildConfig } from '../services/config/guildConfig.js';
import { SECURITY_TOGGLES, buildHome, buildMemberView, canManageAdminRoles, hasAdminRole, isBotOwner, isLocked } from '../services/adminPanelService.js';

const P = PermissionFlagsBits;
// Every action checks the clicker again: the panel stays usable after roles change.
const REQUIRED = {
    home: [P.ManageGuild, 'Manage Server'],
    status: [P.ManageGuild, 'Manage Server'],
    disablebot: [P.ManageGuild, 'Manage Server'],
    serverinfo: [P.ManageGuild, 'Manage Server'],
    toggle: [P.ManageGuild, 'Server beheren'],
    absences: [P.ManageGuild, 'Server beheren'],
    applications: [P.ManageGuild, 'Server beheren'],
    lock: [P.ManageChannels, 'Kanalen beheren'],
    purge: [P.ManageMessages, 'Berichten beheren'],
    warn: [P.ModerateMembers, 'Leden time-outen'],
    timeout: [P.ModerateMembers, 'Leden time-outen'],
    untimeout: [P.ModerateMembers, 'Leden time-outen'],
    kick: [P.KickMembers, 'Leden kicken'],
    ban: [P.BanMembers, 'Leden verbannen'],
};

const tell = (interaction, content) => {
    const payload = { content, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } };
    return interaction.deferred || interaction.replied ? interaction.followUp(payload) : interaction.reply(payload);
};

async function guarded(interaction, client, action, run) {
    const [flag, name] = REQUIRED[action] ?? [];
    if (!flag) return tell(interaction, 'Deze knop bestaat niet meer.');
    try {
        if (action === 'disablebot' && !isBotOwner(interaction.user.id)) {
            return await tell(interaction, 'Only the bot owner can remove the bot from a server.');
        }
        if (action === 'ban' && interaction.guild.ownerId !== interaction.user.id && !isBotOwner(interaction.user.id)) {
            return await tell(interaction, 'Alleen de eigenaar van de server kan leden verbannen.');
        }
        if (!isBotOwner(interaction.user.id) && interaction.guild?.ownerId !== interaction.user.id && !interaction.memberPermissions?.has(flag) && !(await hasAdminRole(client, interaction.member))) {
            return await tell(interaction, `Je hebt **${name}** of de adminrol nodig voor deze actie.`);
        }
        return await run();
    } catch (error) {
        logger.warn(`Admin panel action ${action} failed: ${error.message}`);
        return tell(interaction, error.userMessage || 'Dat is niet gelukt. Controleer mijn rechten en de rolvolgorde.');
    }
}

const fetchMember = (interaction, userId) => interaction.guild.members.fetch(userId).catch(() => null);

function input(id, label, { style = TextInputStyle.Short, value, max = 500 } = {}) {
    const field = new TextInputBuilder().setCustomId(id).setLabel(label).setStyle(style).setRequired(true).setMaxLength(max);
    if (value) field.setValue(value);
    return new ActionRowBuilder().addComponents(field);
}

function actionModal(action, target) {
    const titles = { warn: 'Lid waarschuwen', timeout: 'Time-out geven', kick: 'Lid kicken', ban: 'Lid verbannen', purge: 'Berichten wissen' };
    const rows = action === 'purge'
        ? [input('amount', 'Hoeveel berichten? (1-100)', { value: '10', max: 3 })]
        : [
                ...(action === 'timeout' ? [input('minutes', 'Hoeveel minuten? (max. 40320)', { value: '10', max: 5 })] : []),
                input('reason', 'Reden', { style: TextInputStyle.Paragraph }),
            ];
    return new ModalBuilder()
        .setCustomId(`admin_modal:${action}:${target}`)
        .setTitle(titles[action])
        .addComponents(...rows);
}

async function toggleLock(interaction, client) {
    const { channel, guild } = interaction;
    if (!channel.permissionOverwrites) return tell(interaction, 'Dit kanaal kan niet vergrendeld worden (bijvoorbeeld een thread).');
    await interaction.deferUpdate();
    const locked = isLocked(channel);
    await channel.permissionOverwrites.edit(guild.roles.everyone, { SendMessages: locked ? null : false }, {
        reason: `Adminpaneel: ${interaction.user.tag}`,
    });
    await logEvent({ client, guild, event: {
        action: locked ? 'Kanaal ontgrendeld' : 'Kanaal vergrendeld',
        target: channel.toString(),
        executor: `${interaction.user.tag} (${interaction.user.id})`,
        metadata: { channelId: channel.id, moderatorId: interaction.user.id },
    } });
    return interaction.editReply(await buildHome(client, guild, channel, interaction.member));
}

export const adminButton = {
    name: 'admin_btn',
    async execute(interaction, client, [action, target]) {
        return guarded(interaction, client, action, async () => {
            const { guild, channel } = interaction;

            if (action === 'serverinfo') {
                if (guild.ownerId !== interaction.user.id && !isBotOwner(interaction.user.id)) {
                    return tell(interaction, 'Only the server owner or bot owner can view server information.');
                }
                await interaction.reply({
                    embeds: [createEmbed({
                        title: '🏠 Server Information',
                        thumbnail: guild.iconURL(),
                        fields: [
                            { name: 'Server', value: guild.name, inline: true },
                            { name: 'Server ID', value: guild.id, inline: true },
                            { name: 'Owner', value: `<@${guild.ownerId}>`, inline: true },
                            { name: 'Members', value: `${guild.memberCount}`, inline: true },
                            { name: 'Channels', value: `${guild.channels.cache.size}`, inline: true },
                            { name: 'Roles', value: `${guild.roles.cache.size}`, inline: true },
                            { name: 'Created', value: `<t:${Math.floor(guild.createdTimestamp / 1000)}:F>`, inline: false },
                        ],
                    })],
                    flags: MessageFlags.Ephemeral,
                });
                return;
            }

            if (action === 'disablebot') {
                if (!isBotOwner(interaction.user.id)) return tell(interaction, 'Only the bot owner can disable the bot in a server.');
                const config = await getGuildConfig(client, guild.id);
                const disabled = !config.botDisabled;
                await updateGuildConfig(client, guild.id, { botDisabled: disabled });
                await interaction.deferUpdate();
                return interaction.editReply(await buildHome(client, guild, channel, interaction.member));
            }

            if (action === 'status') {
                if (guild.ownerId !== interaction.user.id && !isBotOwner(interaction.user.id)) {
                    return tell(interaction, 'Only the server owner or bot owner can view bot status.');
                }
                const uptime = Math.floor((client.uptime || 0) / 1000);
                const days = Math.floor(uptime / 86400);
                const hours = Math.floor((uptime % 86400) / 3600);
                const minutes = Math.floor((uptime % 3600) / 60);
                await interaction.reply({
                    embeds: [createEmbed({
                        title: '🤖 Bot Status',
                        fields: [
                            { name: 'Status', value: '🟢 Online', inline: true },
                            { name: 'Latency', value: `${Math.round(client.ws.ping)} ms`, inline: true },
                            { name: 'Servers', value: `${client.guilds.cache.size}`, inline: true },
                            { name: 'Uptime', value: `${days}d ${hours}h ${minutes}m`, inline: true },
                        ],
                    })],
                    flags: MessageFlags.Ephemeral,
                });
                return;
            }

            if (action === 'home') {
                await interaction.deferUpdate();
                return interaction.editReply(await buildHome(client, guild, channel, interaction.member));
            }
            if (action === 'toggle') {
                if (!SECURITY_TOGGLES[target]) return tell(interaction, 'Deze instelling bestaat niet.');
                const security = await getSecurityConfig(client, guild.id);
                if (security[target] && !canDisableSecurity(interaction.member)) {
                    return tell(interaction, `Alleen de eigenaar van de server kan ${SECURITY_TOGGLES[target].toLowerCase()} uitzetten.`);
                }
                await interaction.deferUpdate();
                await saveSecurityConfig(client, guild.id, { [target]: !security[target] });
                return interaction.editReply(await buildHome(client, guild, channel, interaction.member));
            }
            if (action === 'lock') return toggleLock(interaction, client);

            if (action === 'absences') {
                await interaction.deferReply({ flags: MessageFlags.Ephemeral });
                const lines = Object.entries(await getAbsences(client, guild.id)).map(([userId, entry]) =>
                    `${ABSENCE_TYPES[entry.type].emoji} <@${userId}> — ${entry.reason.slice(0, 100)}${entry.until ? ` (tot ${entry.until})` : ''}`);
                return interaction.editReply({ embeds: [createEmbed({ title: 'Ziek en afwezig', description: lines.slice(0, 20).join('\n') || 'Iedereen is beschikbaar.' })] });
            }
            if (action === 'applications') {
                if (guild.ownerId !== interaction.user.id && !isBotOwner(interaction.user.id)) return tell(interaction, 'Only the server owner or bot owner can view applications.');
                await interaction.deferReply({ flags: MessageFlags.Ephemeral });
                const lines = (await getApplications(client, guild.id, { status: 'pending' })).slice(0, 20).map((app) =>
                    `**${app.roleName}** — <@${app.userId}>, <t:${Math.floor(new Date(app.createdAt) / 1000)}:R> ${app.logMessageId ? ` — [beoordelen](https://discord.com/channels/${guild.id}/${app.logChannelId}/${app.logMessageId})` : ''}`);
                return interaction.editReply({ embeds: [createEmbed({ title: 'Open sollicitaties', description: lines.join('\n') || 'Er zijn geen open sollicitaties.' })] });
            }

            if (action === 'untimeout') {
                await interaction.deferUpdate();
                const member = await fetchMember(interaction, target);
                if (!member) return tell(interaction, 'Dit lid zit niet meer in de server.');
                await ModerationService.removeTimeoutUser({ guild, member, moderator: interaction.member });
                return interaction.editReply(await buildMemberView(await member.fetch(true), 'De time-out is opgeheven.'));
            }

            return interaction.showModal(actionModal(action, target ?? channel.id));
        });
    },
};

export const adminGuildSelect = {
    name: 'admin_guild_toggle',
    async execute(interaction, client) {
        if (!isBotOwner(interaction.user.id)) {
            return tell(interaction, 'Only the bot owner can manage the bot in other servers.');
        }
        const targetGuildId = interaction.values?.[0];
        const targetGuild = client.guilds.cache.get(targetGuildId);
        if (!targetGuild) return tell(interaction, 'That server is no longer available to the bot.');
        const config = await getGuildConfig(client, targetGuild.id);
        const disabled = !config.botDisabled;
        await updateGuildConfig(client, targetGuild.id, { botDisabled: disabled });
        await interaction.deferUpdate();
        await interaction.editReply(await buildHome(client, interaction.guild, interaction.channel, interaction.member));
        return interaction.followUp({
            content: `The bot has been ${disabled ? 'disabled' : 'enabled'} in **${targetGuild.name}**.`,
            flags: MessageFlags.Ephemeral,
        });
    },
};

export const adminUserSelect = {
    name: 'admin_user',
    async execute(interaction, client) {
        return guarded(interaction, client, 'home', async () => {
            await interaction.deferUpdate();
            const member = await fetchMember(interaction, interaction.values[0]);
            if (!member) return tell(interaction, 'Deze gebruiker zit niet in de server.');
            return interaction.editReply(await buildMemberView(member));
        });
    },
};

export const adminRoleSelect = {
    name: 'admin_role',
    async execute(interaction, client) {
        const { guild, channel, member } = interaction;
        if (!canManageAdminRoles(member)) return tell(interaction, 'Only the server owner or bot owner can manage admin roles.');
        const roleIds = [...new Set(interaction.values)];
        if (roleIds.some((roleId) => {
            const role = interaction.roles.get(roleId);
            return roleId === guild.id || !role || role.managed;
        })) {
            return tell(interaction, '@everyone en botrollen kunnen niet als adminrol worden ingesteld.');
        }
        await interaction.deferUpdate();
        await updateGuildConfig(client, guild.id, { adminRoles: roleIds, adminRole: roleIds[0] ?? null });
        return interaction.editReply(await buildHome(client, guild, channel, member));
    },
};

export const adminModal = {
    name: 'admin_modal',
    async execute(interaction, client, [action, target]) {
        return guarded(interaction, client, action, async () => {
            const { guild, channel, user } = interaction;
            await interaction.deferReply({ flags: MessageFlags.Ephemeral });

            if (action === 'purge') {
                const amount = Number(interaction.fields.getTextInputValue('amount').trim());
                if (!Number.isInteger(amount) || amount < 1 || amount > 100) return interaction.editReply('Vul een getal van 1 tot 100 in.');
                // Messages older than 14 days are skipped: Discord refuses to bulk delete them.
                const deleted = await channel.bulkDelete(amount, true);
                await logEvent({ client, guild, event: {
                    action: 'Berichten gewist',
                    target: `${channel} (${deleted.size} messages)`,
                    executor: `${user.tag} (${user.id})`,
                    reason: `${deleted.size} berichten verwijderd`,
                    metadata: { channelId: channel.id, messageCount: deleted.size, moderatorId: user.id },
                } });
                return interaction.editReply(`${deleted.size} berichten verwijderd.`);
            }


            const reason = interaction.fields.getTextInputValue('reason').trim();
            if (!reason) return interaction.editReply('Vul een reden in.');
            const moderator = interaction.member;
            const member = await fetchMember(interaction, target);
            if (!member) return interaction.editReply('Dit lid zit niet meer in de server.');
            if (member.id === user.id) return interaction.editReply('Dit kun je niet bij jezelf doen.');

            if (action === 'warn') {
                ModerationService.assertModerationHierarchy(moderator, member, 'warn');
                const { id, totalCount } = await WarningService.addWarning({ guildId: guild.id, userId: member.id, moderatorId: user.id, reason, timestamp: Date.now() });
                await logModerationAction({ client, guild, event: {
                    action: 'Gebruiker gewaarschuwd',
                    target: `${member.user.tag} (${member.id})`,
                    executor: `${user.tag} (${user.id})`,
                    reason,
                    metadata: { userId: member.id, moderatorId: user.id, totalWarns: totalCount, warningNumber: totalCount, warningId: id },
                } });
                return interaction.editReply(`${member.user.tag} is gewaarschuwd (totaal ${totalCount}).`);
            }
            if (action === 'timeout') {
                const minutes = Number(interaction.fields.getTextInputValue('minutes').trim());
                if (!Number.isInteger(minutes) || minutes < 1 || minutes > 40320) return interaction.editReply('Vul een aantal minuten in tussen 1 en 40320.');
                await ModerationService.timeoutUser({ guild, member, moderator, durationMs: minutes * 60_000, reason });
                return interaction.editReply(`${member.user.tag} heeft een time-out van ${minutes} minuten.`);
            }
            if (action === 'kick') {
                await ModerationService.kickUser({ guild, member, moderator, reason });
                return interaction.editReply(`${member.user.tag} is gekickt.`);
            }
            await ModerationService.banUser({ guild, user: member.user, moderator, reason });
            return interaction.editReply(`${member.user.tag} is verbannen.`);
        });
    },
};
