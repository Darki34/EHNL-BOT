import { SlashCommandBuilder, MessageFlags } from 'discord.js';

const BOT_OWNER_IDS = new Set([
  '1459478449638084729',
  '1563489965503938654',
]);

export default {
  data: new SlashCommandBuilder()
    .setName('botprofile')
    .setDescription("Change the bot's server-specific profile.")
    .addAttachmentOption(option =>
      option
        .setName('image')
        .setDescription('Upload a new profile picture for this server.')
        .setRequired(false),
    )
    .addStringOption(option =>
      option
        .setName('name')
        .setDescription('Set the bot nickname for this server.')
        .setRequired(false)
        .setMaxLength(32),
    ),
  category: 'Core',

  async execute(interaction) {
    if (!interaction.inGuild() || !interaction.guild) {
      return interaction.reply({
        content: 'This command can only be used inside a server.',
        flags: MessageFlags.Ephemeral,
      });
    }

    if (!BOT_OWNER_IDS.has(interaction.user.id)) {
      return interaction.reply({
        content: 'Only the bot owner can change the bot profile.',
        flags: MessageFlags.Ephemeral,
      });
    }

    const attachment = interaction.options.getAttachment('image');
    const nickname = interaction.options.getString('name');

    if (!attachment && nickname === null) {
      return interaction.reply({
        content: 'Please provide an image, a name, or both.',
        flags: MessageFlags.Ephemeral,
      });
    }

    if (attachment && !attachment.contentType?.startsWith('image/')) {
      return interaction.reply({
        content: 'Please upload a valid image file.',
        flags: MessageFlags.Ephemeral,
      });
    }

    if (attachment && attachment.size > 8 * 1024 * 1024) {
      return interaction.reply({
        content: 'The image must be 8 MB or smaller.',
        flags: MessageFlags.Ephemeral,
      });
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    try {
      const changes = [];

      if (attachment) {
        const response = await fetch(attachment.url);
        if (!response.ok) throw new Error('Could not download the uploaded image.');

        const image = Buffer.from(await response.arrayBuffer());
        await interaction.guild.members.editMe({ avatar: image });
        changes.push('server profile picture');
      }

      if (nickname !== null) {
        await interaction.guild.members.editMe({ nick: nickname });
        changes.push('server nickname');
      }

      return interaction.editReply(
        `Updated the ${changes.join(' and ')} for this server only.`,
      );
    } catch (error) {
      return interaction.editReply(
        `Could not update the server profile: ${error.message || 'Unknown error.'}`,
      );
    }
  },
};
