import { SlashCommandBuilder, MessageFlags } from 'discord.js';

const BOT_OWNER_IDS = new Set([
  '1459478449638084729',
  '1563489965503938654',
]);

export default {
  data: new SlashCommandBuilder()
    .setName('botprofile')
    .setDescription("Change the bot's profile picture.")
    .addAttachmentOption(option =>
      option
        .setName('image')
        .setDescription('Upload the new bot profile picture.')
        .setRequired(true),
    ),
  category: 'Core',

  async execute(interaction, _config, client) {
    if (!BOT_OWNER_IDS.has(interaction.user.id)) {
      return interaction.reply({
        content: 'Only the bot owner can change the bot profile picture.',
        flags: MessageFlags.Ephemeral,
      });
    }

    const attachment = interaction.options.getAttachment('image', true);
    if (!attachment.contentType?.startsWith('image/')) {
      return interaction.reply({
        content: 'Please upload a valid image file.',
        flags: MessageFlags.Ephemeral,
      });
    }

    if (attachment.size > 8 * 1024 * 1024) {
      return interaction.reply({
        content: 'The image must be 8 MB or smaller.',
        flags: MessageFlags.Ephemeral,
      });
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    try {
      const response = await fetch(attachment.url);
      if (!response.ok) throw new Error('Could not download the uploaded image.');

      const image = Buffer.from(await response.arrayBuffer());
      await client.user.setAvatar(image);

      return interaction.editReply('The bot profile picture has been updated successfully.');
    } catch (error) {
      return interaction.editReply(
        `Could not update the bot profile picture: ${error.message || 'Unknown error.'}`,
      );
    }
  },
};
