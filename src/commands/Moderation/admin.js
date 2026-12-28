import { MessageFlags, PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { buildHome } from '../../services/adminPanelService.js';

export default {
  guildScoped: true,
  slashOnly: true,
  data: new SlashCommandBuilder()
    .setName('admin')
    .setDescription('Open het adminpaneel')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setDMPermission(false),

  async execute(interaction, config, client) {
    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
      return InteractionHelper.safeReply(interaction, { content: 'Je hebt **Server beheren** nodig voor dit commando.', flags: MessageFlags.Ephemeral });
    }
    await InteractionHelper.safeDefer(interaction, { flags: MessageFlags.Ephemeral });
    return InteractionHelper.safeEditReply(interaction, await buildHome(client, interaction.guild, interaction.channel));
  },
};
