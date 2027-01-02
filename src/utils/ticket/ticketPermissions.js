// ticketPermissions.js

import { getGuildConfig } from '../../services/config/guildConfig.js';
import { getTicketData } from '../database.js';

export async function getTicketPermissionContext({ client, interaction }) {
  const guildId = interaction.guildId;
  const channelId = interaction.channelId;

  const [config, ticketData] = await Promise.all([
    getGuildConfig(client, guildId),
    getTicketData(guildId, channelId)
  ]);

  // Only the server owner handles tickets; whoever opened one may still close it.
  const isOwner = interaction.guild.ownerId === interaction.user.id;
  const member = interaction.member?.roles?.cache
    ? interaction.member
    : await interaction.guild.members.fetch(interaction.user.id).catch(() => null);
  const supportRoleId = config.ticketSupportRoleId;
  const isSupportTeam = Boolean(supportRoleId && member?.roles?.cache?.has(supportRoleId));
  const isTicketCreator = Boolean(
    ticketData?.userId && String(ticketData.userId) === String(interaction.user.id),
  );

  return {
    config,
    ticketData,
    isTicketCreator,
    canManageTicket: isOwner || isSupportTeam,
    canCloseTicket: isOwner || isSupportTeam || isTicketCreator,
    isSupportTeam,
  };
}