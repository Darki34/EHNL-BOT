import { ChannelType, MessageFlags, PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';
import { createEmbed } from '../../utils/embeds.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { PROTECTIONS, canDisableSecurity, getSecurityConfig, saveSecurityConfig } from '../../services/securityService.js';

export default {
  guildScoped: true,
  slashOnly: true,
  data: new SlashCommandBuilder()
    .setName('security')
    .setDescription('Beveiliging tegen spam, uitnodigingslinks en raids')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setDMPermission(false)
    .addSubcommand((sub) => sub.setName('status').setDescription('Bekijk wat er aan staat'))
    .addSubcommand((sub) => sub
      .setName('set')
      .setDescription('Zet onderdelen van de beveiliging aan of uit')
      .addBooleanOption((o) => o.setName('antispam').setDescription('Time-out bij 6 berichten binnen 5 seconden'))
      .addBooleanOption((o) => o.setName('antiinvite').setDescription('Uitnodigingslinks naar andere servers verwijderen'))
      .addBooleanOption((o) => o.setName('antiraid').setDescription('Time-out als er ineens veel leden binnenkomen'))
      .addChannelOption((o) => o
        .setName('log')
        .setDescription('Kanaal voor beveiligingsmeldingen')
        .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement))),

  async execute(interaction, config, client) {
    const respond = (payload) => InteractionHelper.safeReply(interaction, { ...payload, flags: MessageFlags.Ephemeral });

    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
      return respond({ content: 'Je hebt **Server beheren** nodig voor dit commando.' });
    }

    const changes = {};
    if (interaction.options.getSubcommand() === 'set') {
      for (const [option, field] of [['antispam', 'antiSpam'], ['antiinvite', 'antiInvite'], ['antiraid', 'antiRaid']]) {
        const value = interaction.options.getBoolean(option);
        if (value !== null) changes[field] = value;
      }
      const log = interaction.options.getChannel('log');
      if (log) changes.logChannelId = log.id;
    }

    if (PROTECTIONS.some((field) => changes[field] === false) && !canDisableSecurity(interaction.member)) {
      return respond({ content: 'Alleen de eigenaar van de server kan beveiliging uitzetten. Er is niets gewijzigd.' });
    }

    const security = Object.keys(changes).length
      ? await saveSecurityConfig(client, interaction.guildId, changes)
      : await getSecurityConfig(client, interaction.guildId);

    const onOff = (value) => (value ? '✅ Aan' : '❌ Uit');
    const me = interaction.guild.members.me;
    const missing = [
      [PermissionFlagsBits.ManageMessages, 'Berichten beheren'],
      [PermissionFlagsBits.ModerateMembers, 'Leden time-outen'],
    ].filter(([flag]) => !me.permissions.has(flag)).map(([, name]) => name);

    return respond({ embeds: [createEmbed({
      title: '🛡️ Beveiliging',
      description: [
        `**Anti-spam:** ${onOff(security.antiSpam)}`,
        `**Anti-uitnodigingen:** ${onOff(security.antiInvite)}`,
        `**Anti-raid:** ${onOff(security.antiRaid)}`,
        `**Meldkanaal:** ${security.logChannelId ? `<#${security.logChannelId}>` : 'niet ingesteld'}`,
        ...(missing.length ? [`\n⚠️ Ik mis het recht: ${missing.join(', ')}.`] : []),
      ].join('\n'),
    })] });
  },
};
