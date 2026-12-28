import { ActionRowBuilder, MessageFlags, ModalBuilder, TextInputBuilder, TextInputStyle } from 'discord.js';
import { createEmbed } from '../utils/embeds.js';
import { ABSENCE_TYPES, clearAbsence, setAbsence } from '../services/absenceService.js';

const reply = (interaction, content) => interaction.reply({ content, flags: MessageFlags.Ephemeral });

async function postToLog(interaction, channelId, embed) {
  const channel = await interaction.guild.channels.fetch(channelId).catch(() => null);
  if (!channel?.isTextBased()) return false;
  return channel.send({ embeds: [embed], allowedMentions: { parse: [] } }).then(() => true, () => false);
}

const LOG_FAILED = 'Ik kon het niet in het meldkanaal plaatsen. Vraag een beheerder om het paneel opnieuw in te stellen.';

function textInput(id, label, style, required, maxLength, placeholder) {
  return new ActionRowBuilder().addComponents(
    new TextInputBuilder()
      .setCustomId(id)
      .setLabel(label)
      .setStyle(style)
      .setRequired(required)
      .setMaxLength(maxLength)
      .setPlaceholder(placeholder),
  );
}

export const absenceButton = {
  name: 'absence_btn',
  async execute(interaction, client, [type, channelId]) {
    if (type === 'back') {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const removed = await clearAbsence(client, interaction.guildId, interaction.user.id);
      if (!removed) return interaction.editReply('Je stond niet als ziek of afwezig gemeld.');
      const posted = await postToLog(interaction, channelId, createEmbed({
        title: '✅ Weer beschikbaar',
        description: `${interaction.user} is weer beschikbaar.`,
        color: 'success',
      }));
      return interaction.editReply(posted ? 'Je staat weer als beschikbaar.' : LOG_FAILED);
    }

    if (!ABSENCE_TYPES[type]) return reply(interaction, 'Deze knop is niet beschikbaar.');

    const modal = new ModalBuilder()
      .setCustomId(`absence_modal:${type}:${channelId}`)
      .setTitle(`${ABSENCE_TYPES[type].label} melden`)
      .addComponents(
        textInput('reason', 'Waarom?', TextInputStyle.Paragraph, true, 500, 'Bijv. griep, vakantie, school'),
        textInput('until', 'Tot wanneer? (optioneel)', TextInputStyle.Short, false, 100, 'Bijv. vrijdag of 12-01'),
      );
    return interaction.showModal(modal);
  },
};

export const absenceModal = {
  name: 'absence_modal',
  async execute(interaction, client, [type, channelId]) {
    const info = ABSENCE_TYPES[type];
    if (!info) return reply(interaction, 'Dit formulier is niet beschikbaar.');

    const reason = interaction.fields.getTextInputValue('reason').trim();
    const until = interaction.fields.getTextInputValue('until').trim();
    if (!reason) return reply(interaction, 'Vul een reden in.');

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    await setAbsence(client, interaction.guildId, interaction.user.id, { type, reason, until, since: Date.now() });

    const posted = await postToLog(interaction, channelId, createEmbed({
      title: `${info.emoji} ${info.label} gemeld`,
      description: `**Wie:** ${interaction.user}\n**Reden:** ${reason}\n**Tot:** ${until || 'onbekend'}`,
      color: info.color,
    }));
    return interaction.editReply(posted ? `Je staat als **${info.label.toLowerCase()}** gemeld.` : LOG_FAILED);
  },
};
