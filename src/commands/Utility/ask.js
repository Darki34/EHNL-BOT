import { SlashCommandBuilder } from 'discord.js';
import { askAI } from '../../services/aiService.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';

export default {
  data: new SlashCommandBuilder()
    .setName('ask')
    .setDescription('Talk with the AI')
    .addStringOption((option) =>
      option
        .setName('message')
        .setDescription('What do you want to say?')
        .setRequired(true)
        .setMaxLength(2000),
    ),

  async execute(interaction) {
    if (!(await InteractionHelper.safeDefer(interaction))) return;

    const content = await askAI({
      guildId: interaction.guildId,
      channelId: interaction.channelId ?? interaction.channel?.id,
      userId: interaction.user.id,
      prompt: interaction.options.getString('message'),
    });

    await InteractionHelper.safeEditReply(interaction, { content, allowedMentions: { parse: [] } });
  },
};
