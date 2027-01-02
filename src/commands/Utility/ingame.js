import { ChannelType, MessageFlags, PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';
import { createEmbed } from '../../utils/embeds.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { getGuildConfig } from '../../services/config/guildConfig.js';
import { canSetAdminRole } from '../../services/adminPanelService.js';
import { applicationRoleProblem } from '../../services/applicationPanelService.js';
import { buildIngamePanel, formatDuration, getIngame, isDangerousRole, updateIngame } from '../../services/ingameService.js';

const NEEDED = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks];

export default {
  // Discord's 100 global commands are all taken.
  guildScoped: true,
  slashOnly: true,
  data: new SlashCommandBuilder()
    .setName('ingame')
    .setDescription('Bijhouden wie ingame is')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setDMPermission(false)
    .addSubcommand((sub) => sub
      .setName('panel')
      .setDescription('Zet hier het ingame-paneel neer')
      .addRoleOption((option) => option.setName('rol').setDescription('Rol die je krijgt zolang je ingame bent').setRequired(true))
      .addChannelOption((option) => option
        .setName('log')
        .setDescription('Kanaal waar start, stop en tijd in komen (optioneel)')
        .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)))
    .addSubcommand((sub) => sub.setName('tijden').setDescription('Bekijk hoelang iedereen ingame is geweest')),

  async execute(interaction, config, client) {
    const respond = (content) => InteractionHelper.safeReply(interaction, {
      ...(typeof content === 'string' ? { content } : content),
      flags: MessageFlags.Ephemeral,
      allowedMentions: { parse: [] },
    });

    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
      return respond('Je hebt **Server beheren** nodig voor dit commando.');
    }

    if (interaction.options.getSubcommand() === 'tijden') {
      const { totals } = await getIngame(client, interaction.guildId);
      const lines = Object.entries(totals).sort(([, a], [, b]) => b - a).slice(0, 25)
        .map(([userId, ms], index) => `${index + 1}. <@${userId}> — ${formatDuration(ms)}`);
      return respond({ embeds: [createEmbed({ title: 'Ingame-tijden', description: lines.join('\n') || 'Nog geen tijden.' })] });
    }

    const { guild, channel, member } = interaction;
    const role = guild.roles.cache.get(interaction.options.getRole('rol').id);
    const log = interaction.options.getChannel('log');
    const me = guild.members.me;

    const { adminRole, adminRoles = [] } = await getGuildConfig(client, guild.id);
    const protectedAdminRoles = new Set([adminRole, ...adminRoles].filter(Boolean));
    const problem = applicationRoleProblem(member, role, { adminRole, adminRoles, isTrusted: canSetAdminRole(member) })
      ?? (protectedAdminRoles.has(role.id) || isDangerousRole(role) ? 'Kies een rol zonder beheer- of moderatierechten: iedereen kan hem met de knop pakken.' : null)
      ?? (me.permissions.has(PermissionFlagsBits.ManageRoles) ? null : 'Ik heb **Rollen beheren** nodig.');
    if (problem) return respond(problem);

    for (const target of [channel, log].filter(Boolean)) {
      if (!target.permissionsFor(me)?.has(NEEDED)) {
        return respond(`Ik heb **Kanaal bekijken**, **Berichten sturen** en **Links insluiten** nodig in ${target}.`);
      }
    }

    const data = await updateIngame(client, guild.id, (current) => {
      current.roleId = role.id;
      current.logChannelId = log?.id ?? null;
      return current;
    });
    await channel.send(buildIngamePanel(data));
    return respond(`Paneel geplaatst.${log ? ` Start en stop komen in ${log}.` : ''}`);
  },
};
