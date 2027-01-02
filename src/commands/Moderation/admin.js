import { MessageFlags, PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { buildHome, hasAdminRole } from '../../services/adminPanelService.js';

export default {
  guildScoped: true,
  slashOnly: true,
  data: new SlashCommandBuilder()
    .setName('admin')
    .setDescription('Open het adminpaneel')
    .setDMPermission(false),

  async execute(interaction, config, client) {
    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild) && !(await hasAdminRole(client, interaction.member))) {
      return InteractionHelper.safeReply(interaction, { content: 'You need **Manage Server** permission or the admin role to use this command.', flags: MessageFlags.Ephemeral });
    }
    await InteractionHelper.safeDefer(interaction, { flags: MessageFlags.Ephemeral });
    return InteractionHelper.safeEditReply(interaction, await buildHome(client, interaction.guild, interaction.channel, interaction.member));
  },
};
