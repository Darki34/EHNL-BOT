import {
  SlashCommandBuilder,
  ChannelType,
  MessageFlags,
  EmbedBuilder,
} from 'discord.js';
import { getGuildConfig, setGuildConfig } from '../../services/config/guildConfig.js';
import { buildTicketPanel } from '../../services/ticketPanelService.js';

const BOT_OWNER_IDS = new Set(['1459478449638084729']);

function isManager(interaction) {
  return interaction.guild?.ownerId === interaction.user.id || BOT_OWNER_IDS.has(interaction.user.id);
}

export default {
  data: new SlashCommandBuilder()
    .setName('ticket')
    .setDescription('Set up and manage the ticket system.')
    .setDMPermission(false)
    .addSubcommand(sub =>
      sub.setName('setup')
        .setDescription('Create or update the ticket panel.')
        .addChannelOption(option =>
          option.setName('channel')
            .setDescription('Channel where the ticket panel will be posted.')
            .addChannelTypes(ChannelType.GuildText)
            .setRequired(true))
        .addChannelOption(option =>
          option.setName('category')
            .setDescription('Category where new tickets will be created.')
            .addChannelTypes(ChannelType.GuildCategory)
            .setRequired(false)))
    .addSubcommand(sub =>
      sub.setName('dashboard')
        .setDescription('View the ticket system settings.')),

  category: 'ticket',

  async execute(interaction, _config, client) {
    if (!interaction.inGuild()) {
      return interaction.reply({ content: 'This command can only be used in a server.', flags: MessageFlags.Ephemeral });
    }

    if (!isManager(interaction)) {
      return interaction.reply({ content: 'Only the server owner or bot owner can manage the ticket system.', flags: MessageFlags.Ephemeral });
    }

    const subcommand = interaction.options.getSubcommand();
    const config = await getGuildConfig(client, interaction.guildId) || {};

    if (subcommand === 'setup') {
      const channel = interaction.options.getChannel('channel', true);
      const category = interaction.options.getChannel('category');

      await interaction.deferReply({ flags: MessageFlags.Ephemeral });

      const updated = {
        ...config,
        ticketPanelChannelId: channel.id,
        ticketCategoryId: category?.id || null,
        maxTicketsPerUser: config.maxTicketsPerUser || 3,
        ticketPanelMessage: config.ticketPanelMessage || 'Choose a category below to open a private support ticket.',
      };

      const panel = await channel.send(buildTicketPanel(updated));
      updated.ticketPanelMessageId = panel.id;
      await setGuildConfig(client, interaction.guildId, updated);

      return interaction.editReply({
        embeds: [new EmbedBuilder()
          .setColor(0x2ecc71)
          .setTitle('Ticket system is ready')
          .setDescription('The ticket panel was posted in ' + channel.toString() + '.\nMembers can now select a button to open a private ticket.')
          .addFields(
            { name: 'Ticket category', value: category ? category.toString() : 'Created automatically by the ticket system', inline: true },
            { name: 'Maximum open tickets per member', value: String(updated.maxTicketsPerUser), inline: true },
          )
          .setTimestamp()],
      });
    }

    if (subcommand === 'dashboard') {
      const panelChannel = config.ticketPanelChannelId
        ? '<#' + config.ticketPanelChannelId + '>'
        : 'Not configured';
      const category = config.ticketCategoryId
        ? '<#' + config.ticketCategoryId + '>'
        : 'Automatic';

      return interaction.reply({
        flags: MessageFlags.Ephemeral,
        embeds: [new EmbedBuilder()
          .setColor(0x3498db)
          .setTitle('Ticket system dashboard')
          .setDescription('Current ticket system configuration.')
          .addFields(
            { name: 'Panel channel', value: panelChannel, inline: true },
            { name: 'Ticket category', value: category, inline: true },
            { name: 'Max. open tickets per member', value: String(config.maxTicketsPerUser || 3), inline: true },
          )
          .setFooter({ text: 'Use /ticket setup to post or replace the panel.' })
          .setTimestamp()],
      });
    }
  },
};
