import { MessageFlags, PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { buildHome, hasAdminRole, isBotOwner } from '../../services/adminPanelService.js';

export default {
  guildScoped: true,
  slashOnly: true,
  data: new SlashCommandBuilder()
    .setName('admin')
    .setDescription('Open the administration tools.')
    .setDMPermission(false)
    .addSubcommand(sub =>
      sub.setName('panel')
        .setDescription('Open the interactive admin panel.')) ,

  async execute(interaction, config, client) {
    if (!isBotOwner(interaction.user.id) && interaction.guild?.ownerId !== interaction.user.id && !interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild) && !(await hasAdminRole(client, interaction.member))) {
      return InteractionHelper.safeReply(interaction, { content: 'You need **Manage Server** permission, the admin role, or bot owner access to use this command.', flags: MessageFlags.Ephemeral });
    }
    await InteractionHelper.safeDefer(interaction, { flags: MessageFlags.Ephemeral });
    return InteractionHelper.safeEditReply(interaction, await buildHome(client, interaction.guild, interaction.channel, interaction.member));
  },
};
