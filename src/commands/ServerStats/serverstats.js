import { getColor } from '../../config/bot.js';
import { SlashCommandBuilder, PermissionFlagsBits, MessageFlags, ChannelType } from 'discord.js';
import { createEmbed, successEmbed } from '../../utils/embeds.js';
import { logger } from '../../utils/logger.js';

import { handleCreate } from './modules/serverstats_create.js';
import { handleList } from './modules/serverstats_list.js';
import { handleUpdate } from './modules/serverstats_update.js';
import { handleDelete } from './modules/serverstats_delete.js';

import { InteractionHelper } from '../../utils/interactionHelper.js';
import { replyUserError, ErrorTypes } from '../../utils/errorHandler.js';
export default {
    data: new SlashCommandBuilder()
        .setName("serverstats")
        .setDescription("Beheer serverstatistieken voor leden en kanalen")
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)
        .addSubcommand(subcommand =>
            subcommand
                .setName("create")
                .setDescription("Maak een nieuw statistiekkanaal in een categorie")
                .addStringOption(option =>
                    option
                        .setName("type")
                        .setDescription("Welke statistiek je wilt bijhouden")
                        .setRequired(true)
                        .addChoices(
                            { name: "members + bots", value: "members" },
                            { name: "alleen leden", value: "members_only" },
                            { name: "alleen bots", value: "bots" }
                        )
                )
                .addStringOption(option =>
                    option
                        .setName("channel_type")
                        .setDescription("Het soort kanaal voor deze teller")
                        .setRequired(true)
                        .addChoices(
                            { name: "spraakkanaal (aanbevolen)", value: "voice" },
                            { name: "tekstkanaal", value: "text" }
                        )
                )
                .addChannelOption(option =>
                    option
                        .setName("category")
                        .setDescription("De categorie waarin het statistiekkanaal komt")
                        .setRequired(true)
                        .addChannelTypes(ChannelType.GuildCategory)
                )
        )
        .addSubcommand(subcommand =>
            subcommand
                .setName("list")
                .setDescription("Toon alle statistiektellers van deze server")
        )
        .addSubcommand(subcommand =>
            subcommand
                .setName("update")
                .setDescription("Werk een bestaande teller bij")
                .addStringOption(option =>
                    option
                        .setName("counter-id")
                        .setDescription("Het ID van de teller")
                        .setRequired(true)
                )
                .addStringOption(option =>
                    option
                        .setName("type")
                        .setDescription("Het nieuwe soort teller")
                        .setRequired(false)
                        .addChoices(
                            { name: "members + bots", value: "members" },
                            { name: "alleen leden", value: "members_only" },
                            { name: "alleen bots", value: "bots" }
                        )
                )
        )
        .addSubcommand(subcommand =>
            subcommand
                .setName("delete")
                .setDescription("Verwijder een bestaande teller")
                .addStringOption(option =>
                    option
                        .setName("counter-id")
                        .setDescription("Het ID van de teller om te verwijderen")
                        .setRequired(true)
                )
        ),

    async execute(interaction, guildConfig, client) {
        const subcommand = interaction.options.getSubcommand();

        switch (subcommand) {
            case "create":
                await handleCreate(interaction, client);
                break;
            case "list":
                await handleList(interaction, client);
                break;
            case "update":
                await handleUpdate(interaction, client);
                break;
            case "delete":
                await handleDelete(interaction, client);
                break;
            default:
                await replyUserError(interaction, { type: ErrorTypes.VALIDATION, message: 'Onbekend subcommando.' });
        }
    }
};