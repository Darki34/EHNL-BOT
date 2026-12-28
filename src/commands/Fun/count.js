import { SlashCommandBuilder, PermissionFlagsBits, ChannelType, MessageFlags } from 'discord.js';
import { createEmbed, successEmbed, infoEmbed } from '../../utils/embeds.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import {
  getCountingGameConfig,
  activateCountingGame,
  disableCountingGame,
  resetCountingGame,
  buildCountingLeaderboard,
  getCountingSystemChoices,
  getCountingSystemLabel,
  getExpectedCountValue,
} from '../../services/countingGameService.js';
import { logger } from '../../utils/logger.js';

import { replyUserError, ErrorTypes } from '../../utils/errorHandler.js';
export default {
  data: new SlashCommandBuilder()
    .setName('count')
    .setDescription('Beheer het telspel van de server')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setDMPermission(false)
    .addSubcommand((subcommand) =>
      subcommand
        .setName('setup')
        .setDescription('Start een telspel in een tekstkanaal')
        .addChannelOption((option) =>
          option
            .setName('channel')
            .setDescription('Het kanaal waar geteld wordt')
            .setRequired(true)
            .addChannelTypes(ChannelType.GuildText),
        )
        .addStringOption((option) =>
          option
            .setName('system')
            .setDescription('Het telsysteem')
            .setRequired(true)
            .addChoices(...getCountingSystemChoices()),
        ),
    )
    .addSubcommand((subcommand) =>
      subcommand.setName('disable').setDescription('Zet het telspel uit voor deze server'),
    )
    .addSubcommand((subcommand) =>
      subcommand.setName('status').setDescription('Bekijk de status van het telspel'),
    )
    .addSubcommand((subcommand) =>
      subcommand
        .setName('reset')
        .setDescription('Zet de huidige telreeks terug')
        .addIntegerOption((option) =>
          option
            .setName('start')
            .setDescription('Het getal waarmee na het resetten wordt begonnen')
            .setMinValue(1),
        ),
    )
    .addSubcommand((subcommand) =>
      subcommand.setName('leaderboard').setDescription('Toon de ranglijst van het telspel'),
    ),
  category: 'Fun',

  async execute(interaction) {
    try {
      const deferSuccess = await InteractionHelper.safeDefer(interaction, { flags: MessageFlags.Ephemeral });
      if (!deferSuccess) {
        logger.warn('Count command defer failed', { userId: interaction.user.id, guildId: interaction.guildId });
        return;
      }

      if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
        return await replyUserError(interaction, { type: ErrorTypes.PERMISSION, message: 'Je hebt **Server beheren** nodig om dit commando te gebruiken.' });
      }

      const guildId = interaction.guildId;
      const subcommand = interaction.options.getSubcommand();
      const config = await getCountingGameConfig(interaction.client, guildId);

      if (subcommand === 'setup') {
        const channel = interaction.options.getChannel('channel');
        const system = interaction.options.getString('system');
        if (!channel || channel.type !== ChannelType.GuildText) {
          return await replyUserError(interaction, { type: ErrorTypes.VALIDATION, message: 'Kies een tekstkanaal voor het telspel.' });
        }

        if (config.enabled && config.channelId && config.channelId !== channel.id) {
          return await replyUserError(interaction, { type: ErrorTypes.UNKNOWN, message: `Deze server heeft al een telkanaal: <#${config.channelId}>. Zet eerst dat telspel uit, of gebruik dat kanaal.` });
        }

        await activateCountingGame(interaction.client, guildId, channel.id, system);
        return await InteractionHelper.safeEditReply(interaction, {
          embeds: [
            successEmbed(
              'Telspel ingeschakeld',
              `Het telspel is actief in ${channel} met het systeem **${getCountingSystemLabel(system)}**. Tel vanaf **1** omhoog; niemand mag twee keer achter elkaar.`,
            ),
          ],
        });
      }

      if (subcommand === 'disable') {
        if (!config.enabled) {
          return await InteractionHelper.safeEditReply(interaction, {
            embeds: [infoEmbed('Telspel uitgeschakeld', 'Het telspel staat al uit in deze server.')],
          });
        }

        await disableCountingGame(interaction.client, guildId);
        return await InteractionHelper.safeEditReply(interaction, {
          embeds: [successEmbed('Telspel uitgeschakeld', 'Het telspel is uitgezet.')],
        });
      }

      if (subcommand === 'status') {
        const fields = [
          { name: 'Aan', value: config.enabled ? 'Ja' : 'Nee', inline: true },
          { name: 'Kanaal', value: config.channelId ? `<#${config.channelId}>` : 'Niet ingesteld', inline: true },
          { name: 'Systeem', value: getCountingSystemLabel(config.system), inline: true },
          { name: 'Volgende getal', value: getExpectedCountValue(config), inline: true },
          { name: 'Huidige reeks', value: `${config.currentStreak}`, inline: true },
          { name: 'Beste reeks', value: `${config.bestStreak || 0}`, inline: true },
          { name: 'Laatste teller', value: config.lastUserId ? `<@${config.lastUserId}>` : 'Geen', inline: true },
        ];

        return await InteractionHelper.safeEditReply(interaction, {
          embeds: [
            createEmbed({
              title: 'Status van het telspel',
              description: 'Overzicht van het ingestelde telspel.',
              fields,
              color: 'primary',
            }),
          ],
        });
      }

      if (subcommand === 'reset') {
        if (!config.enabled) {
          return await replyUserError(interaction, { type: ErrorTypes.UNKNOWN, message: 'Zet het telspel eerst aan met `/count setup`.' });
        }

        const startNumber = interaction.options.getInteger('start') || 1;
        await resetCountingGame(interaction.client, guildId, startNumber);

        return await InteractionHelper.safeEditReply(interaction, {
          embeds: [
            successEmbed(
              'Telspel teruggezet',
              `De telreeks is teruggezet. Begin weer bij **${startNumber}** in <#${config.channelId}>.`,
            ),
          ],
        });
      }

      if (subcommand === 'leaderboard') {
        const leaderboard = buildCountingLeaderboard(config, interaction.guild);

        return await InteractionHelper.safeEditReply(interaction, {
          embeds: [
            createEmbed({
              title: 'Ranglijst van het telspel',
              description: leaderboard.length > 0 ? leaderboard.join('\n') : 'Er is nog niet geteld.',
              color: 'primary',
            }),
          ],
        });
      }

      return await replyUserError(interaction, { type: ErrorTypes.VALIDATION, message: 'Kies een geldige actie voor het telspel.' });
    } catch (error) {
      logger.error('Count command error:', error);
      return await replyUserError(interaction, { type: ErrorTypes.UNKNOWN, message: 'Er ging iets mis bij het beheren van het telspel.' });
    }
  },
};
