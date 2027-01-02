import { ChannelType, MessageFlags, PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';
import { createEmbed } from '../../utils/embeds.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { PROTECTIONS, canDisableSecurity, getSecurityConfig, saveSecurityConfig } from '../../services/securityService.js';

export default {
  guildScoped: true,
  slashOnly: true,
  data: new SlashCommandBuilder()
    .setName('security')
    .setDescription('Stel spam-, link-, account- en raidbescherming in')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setDMPermission(false)
    .addSubcommand((sub) => sub.setName('status').setDescription('Bekijk wat er aan staat'))
    .addSubcommand((sub) => sub
      .setName('set')
      .setDescription('Enable or disable security features')
      .addBooleanOption((o) => o.setName('antispam').setDescription('Timeout after 6 messages within 5 seconds'))
      .addBooleanOption((o) => o.setName('antiinvite').setDescription('Remove invite links to other servers'))
      .addBooleanOption((o) => o.setName('antilinks').setDescription('Remove website links'))
      .addBooleanOption((o) => o.setName('antimentionspam').setDescription('Remove messages with mass mentions'))
      .addBooleanOption((o) => o.setName('anticaps').setDescription('Remove messages containing excessive uppercase letters'))
      .addBooleanOption((o) => o.setName('antiduplicate').setDescription('Remove repeated messages and apply a timeout'))
      .addBooleanOption((o) => o.setName('antiraid').setDescription('Apply a timeout if many members join suddenly'))
      .addBooleanOption((o) => o.setName('antinewaccounts').setDescription('Timeout accounts younger than 24 hours'))
      .addBooleanOption((o) => o.setName('warnescalation').setDescription('Enable automatic timeout after reaching the warning threshold'))
      .addIntegerOption((o) => o.setName('warnthreshold').setDescription('Warnings required for automatic timeout').setMinValue(2).setMaxValue(10))
      .addIntegerOption((o) => o.setName('warntimeout').setDescription('Automatic timeout duration in minutes').addChoices(
        { name: '5 minutes', value: 5 }, { name: '10 minutes', value: 10 },
        { name: '30 minutes', value: 30 }, { name: '1 hour', value: 60 },
      ))
      .addChannelOption((o) => o
        .setName('log')
        .setDescription('Channel for security alerts')
        .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement))),

  async execute(interaction, config, client) {
    const respond = (payload) => InteractionHelper.safeReply(interaction, { ...payload, flags: MessageFlags.Ephemeral });

    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
      return respond({ content: 'You need **Manage Server** permission to use this command.' });
    }

    const changes = {};
    if (interaction.options.getSubcommand() === 'set') {
      for (const [option, field] of [
        ['antispam', 'antiSpam'],
        ['antiinvite', 'antiInvite'],
        ['antilinks', 'antiLinks'],
        ['antimentionspam', 'antiMentionSpam'],
        ['anticaps', 'antiCaps'],
        ['antiduplicate', 'antiDuplicate'],
        ['antiraid', 'antiRaid'],
        ['antinewaccounts', 'antiNewAccounts'],
        ['warnescalation', 'warningEscalation'],
      ]) {
        const value = interaction.options.getBoolean(option);
        if (value !== null) changes[field] = value;
      }
      const warningThreshold = interaction.options.getInteger('warnthreshold');
      if (warningThreshold !== null) changes.warningThreshold = warningThreshold;
      const warningTimeout = interaction.options.getInteger('warntimeout');
      if (warningTimeout !== null) changes.warningTimeoutMs = warningTimeout * 60_000;
      const log = interaction.options.getChannel('log');
      if (log) changes.logChannelId = log.id;
    }

    if (PROTECTIONS.some((field) => changes[field] === false) && !canDisableSecurity(interaction.member)) {
      return respond({ content: 'Only the server owner can disable security. No changes were made.' });
    }

    const security = Object.keys(changes).length
      ? await saveSecurityConfig(client, interaction.guildId, changes)
      : await getSecurityConfig(client, interaction.guildId);

    const onOff = (value) => (value ? '✅ Aan' : '❌ Uit');
    const me = interaction.guild.members.me;
    const needsMessageManagement = [
      security.antiSpam,
      security.antiInvite,
      security.antiLinks,
      security.antiMentionSpam,
      security.antiCaps,
      security.antiDuplicate,
    ].some(Boolean);
    const needsModeration = [
      security.antiSpam,
      security.antiDuplicate,
      security.antiRaid,
      security.antiNewAccounts,
    ].some(Boolean);
    const missing = [
      ...(needsMessageManagement && !me.permissions.has(PermissionFlagsBits.ManageMessages)
        ? ['Manage Messages']
        : []),
      ...(needsModeration && !me.permissions.has(PermissionFlagsBits.ModerateMembers)
        ? ['Moderate Members']
        : []),
    ];

    return respond({ embeds: [createEmbed({
      title: '🛡️ Security',
      description: [
        `**Anti-spam:** ${onOff(security.antiSpam)}`,
        `**Discord-uitnodigingen blokkeren:** ${onOff(security.antiInvite)}`,
        `**Websitelinks blokkeren:** ${onOff(security.antiLinks)}`,
        `**Mention-spam:** ${onOff(security.antiMentionSpam)}`,
        `**Hoofdletterspam:** ${onOff(security.antiCaps)}`,
        `**Herhaalspam:** ${onOff(security.antiDuplicate)}`,
        `**Anti-raid:** ${onOff(security.antiRaid)}`,
        `**New accounts (<24 hours):** ${onOff(security.antiNewAccounts)}`,
        `**Warning escalation:** ${onOff(security.warningEscalation)}`,
        `**Warning threshold:** ${security.warningThreshold} warnings`,
        `**Automatic timeout:** ${Math.round(security.warningTimeoutMs / 60_000)} minutes`,
        `**Meldkanaal:** ${security.logChannelId ? `<#${security.logChannelId}>` : 'not configured'}`,
        ...(missing.length ? [`\n⚠️ Ik mis het recht: ${missing.join(', ')}.`] : []),
      ].join('\n'),
    })] });
  },
};
