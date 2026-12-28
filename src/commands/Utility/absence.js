import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
} from 'discord.js';
import { createEmbed } from '../../utils/embeds.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { ABSENCE_TYPES, getAbsences } from '../../services/absenceService.js';

const NEEDED = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks];

export default {
  guildScoped: true,
  slashOnly: true,
  data: new SlashCommandBuilder()
    .setName('absence')
    .setDescription('Ziek- en afwezigheidsmeldingen')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setDMPermission(false)
    .addSubcommand((sub) => sub
      .setName('panel')
      .setDescription('Zet hier een paneel neer om je ziek of afwezig te melden')
      .addChannelOption((option) => option
        .setName('log')
        .setDescription('Kanaal waar de meldingen met reden terechtkomen')
        .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
        .setRequired(true)))
    .addSubcommand((sub) => sub.setName('list').setDescription('Bekijk wie nu ziek of afwezig is')),

  async execute(interaction, config, client) {
    const respond = (payload) => InteractionHelper.safeReply(interaction, { ...payload, flags: MessageFlags.Ephemeral });

    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
      return respond({ content: 'Je hebt **Server beheren** nodig voor dit commando.' });
    }

    if (interaction.options.getSubcommand() === 'list') {
      const entries = Object.entries(await getAbsences(client, interaction.guildId));
      const lines = entries.map(([userId, entry]) => {
        const info = ABSENCE_TYPES[entry.type];
        const reason = entry.reason.length > 150 ? `${entry.reason.slice(0, 147)}...` : entry.reason;
        return `${info.emoji} <@${userId}> — ${reason}${entry.until ? ` (tot ${entry.until})` : ''}`;
      });
      let description = '';
      for (const [index, line] of lines.entries()) {
        if (description.length + line.length > 3900) {
          description += `\n… en nog ${lines.length - index}`;
          break;
        }
        description += `${line}\n`;
      }
      return respond({ embeds: [createEmbed({ title: 'Ziek en afwezig', description: description || 'Iedereen is beschikbaar.' })] });
    }

    const log = interaction.options.getChannel('log');
    const me = interaction.guild.members.me;
    for (const channel of [interaction.channel, log]) {
      if (!channel.permissionsFor(me)?.has(NEEDED)) {
        return respond({ content: `Ik heb **Kanaal bekijken**, **Berichten sturen** en **Links insluiten** nodig in ${channel}.` });
      }
    }

    const button = (id, label, emoji, style) => new ButtonBuilder()
      .setCustomId(`absence_btn:${id}:${log.id}`)
      .setLabel(label)
      .setEmoji(emoji)
      .setStyle(style);

    await interaction.channel.send({
      embeds: [createEmbed({
        title: 'Ziek of afwezig?',
        description: 'Kies hieronder wat van toepassing is en vul in waarom. Ben je er weer, klik dan op **Weer beschikbaar**.',
      })],
      components: [new ActionRowBuilder().addComponents(
        button('sick', 'Ziek', '🤒', ButtonStyle.Danger),
        button('away', 'Afwezig', '🌴', ButtonStyle.Primary),
        button('back', 'Weer beschikbaar', '✅', ButtonStyle.Success),
      )],
    });
    return respond({ content: `Paneel geplaatst. Meldingen komen in ${log}.` });
  },
};
