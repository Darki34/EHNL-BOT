import { MessageFlags } from 'discord.js';
import { createEmbed } from '../../../utils/embeds.js';
import { logger } from '../../../utils/logger.js';
import { buildIngamePanel, endSession, formatDuration, getIngame, isDangerousRole, updateIngame } from '../../../services/ingameService.js';

async function toggle(interaction, data) {
  const { guild, user } = interaction;
  const member = await guild.members.fetch(user.id);
  const session = data.sessions[user.id];

  if (session) {
    // The role goes first: when that fails the timer keeps running and the member can retry.
    if (guild.roles.cache.has(session.roleId)) await member.roles.remove(session.roleId, 'Uit de game');
    const duration = endSession(data, user.id);
    return {
      reply: `🔴 Je bent uit de game. Deze keer: **${formatDuration(duration)}**, totaal: **${formatDuration(data.totals[user.id])}**.`,
      log: `🔴 ${user} is uit de game na **${formatDuration(duration)}** (totaal ${formatDuration(data.totals[user.id])}).`,
    };
  }

  const role = guild.roles.cache.get(data.roleId);
  if (!role || isDangerousRole(role)) return { reply: 'De ingame-rol klopt niet meer. Vraag een beheerder om `/ingame panel` opnieuw te gebruiken.' };
  await member.roles.add(role, 'Ingame');
  data.sessions[user.id] = { since: Date.now(), roleId: role.id };
  return { reply: `🟢 Je timer loopt en je hebt ${role}. Druk nog een keer als je uit de game gaat.`, log: `🟢 ${user} is ingame.` };
}

export default {
  name: 'ingame_btn',
  async execute(interaction, client) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    let result;
    try {
      result = await updateIngame(client, interaction.guildId, (data) => toggle(interaction, data));
    } catch (error) {
      logger.warn(`Ingame button failed in guild ${interaction.guildId}: ${error.message}`);
      return interaction.editReply('Dat is niet gelukt. Geef mij **Rollen beheren** en zet mijn rol boven de ingame-rol.');
    }
    await interaction.editReply({ content: result.reply, allowedMentions: { parse: [] } });

    const data = await getIngame(client, interaction.guildId);
    await interaction.message.edit(buildIngamePanel(data)).catch((error) => logger.warn(`Ingame panel update failed: ${error.message}`));
    if (result.log && data.logChannelId) {
      const channel = await interaction.guild.channels.fetch(data.logChannelId).catch(() => null);
      await channel?.send({ embeds: [createEmbed({ description: result.log })], allowedMentions: { parse: [] } }).catch(() => {});
    }
  },
};
