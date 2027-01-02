import {
  SlashCommandBuilder,
  ChannelType,
  MessageFlags,
  EmbedBuilder,
} from 'discord.js';
import { getGuildConfig, setGuildConfig } from '../../services/config/guildConfig.js';
import { buildTicketPanel } from '../../services/ticketPanelService.js';
import ticketDashboard from './modules/ticket_dashboard.js';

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
            .setRequired(false))
        .addChannelOption(option =>
          option.setName('closed_category')
            .setDescription('Category where closed tickets will be moved.')
            .addChannelTypes(ChannelType.GuildCategory)
            .setRequired(false))
        .addRoleOption(option =>
          option.setName('support_role')
            .setDescription('Role allowed to view and manage support tickets.')
            .setRequired(false)))
    .addSubcommand(sub =>
      sub.setName('dashboard')
        .setDescription('Open the interactive ticket settings dashboard.')),

  category: 'ticket',

  async execute(interaction, _config, client) {
    if (!interaction.inGuild()) {
      return interaction.reply({ content: 'This command can only be used in a server.', flags: MessageFlags.Ephemeral });
    }

    if (!isManager(interaction)) {
      return interaction.reply({ content: 'Only the server owner or bot owner can manage the ticket system.', flags: MessageFlags.Ephemeral });
    }

    const subcommand = interaction.options.getSubcommand();

    if (subcommand === 'dashboard') {
      return ticketDashboard.execute(interaction, _config, client);
    }

    if (subcommand === 'setup') {
      const channel = interaction.options.getChannel('channel', true);
      const category = interaction.options.getChannel('category');
      const closedCategory = interaction.options.getChannel('closed_category');
      const supportRole = interaction.options.getRole('support_role');
      const config = await getGuildConfig(client, interaction.guildId) || {};

      await interaction.deferReply({ flags: MessageFlags.Ephemeral });

      const updated = {
        ...config,
        ticketPanelChannelId: channel.id,
        ticketCategoryId: category?.id || config.ticketCategoryId || null,
        ticketClosedCategoryId: closedCategory?.id || config.ticketClosedCategoryId || null,
        ticketSupportRoleId: supportRole?.id || config.ticketSupportRoleId || null,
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
            { name: 'Open ticket category', value: category ? category.toString() : (updated.ticketCategoryId ? '<#' + updated.ticketCategoryId + '>' : 'Automatic'), inline: true },
            { name: 'Closed ticket category', value: closedCategory ? closedCategory.toString() : (updated.ticketClosedCategoryId ? '<#' + updated.ticketClosedCategoryId + '>' : 'Not configured'), inline: true },
            { name: 'Support team', value: updated.ticketSupportRoleId ? '<@&' + updated.ticketSupportRoleId + '>' : 'Not configured', inline: true },
            { name: 'Maximum open tickets per member', value: String(updated.maxTicketsPerUser), inline: true },
          )
          .setTimestamp()],
      });
    }
  },
};
