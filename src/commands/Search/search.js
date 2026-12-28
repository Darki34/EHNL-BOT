import { SlashCommandBuilder } from 'discord.js';
import { replyUserError, ErrorTypes } from '../../utils/errorHandler.js';

import searchDefine from './modules/search_define.js';
import searchGoogle from './modules/search_google.js';
import searchUrban from './modules/search_urban.js';

export default {
    data: new SlashCommandBuilder()
        .setName('search')
        .setDescription('Zoek op het web en in woordenboeken')
        .addSubcommand(subcommand =>
            subcommand
                .setName('define')
                .setDescription('Zoek de betekenis van een woord op')
                .addStringOption(option =>
                    option.setName('word')
                        .setDescription('Het woord om op te zoeken')
                        .setRequired(true))
        )
        .addSubcommand(subcommand =>
            subcommand
                .setName('google')
                .setDescription('Zoek op Google')
                .addStringOption(option =>
                    option.setName('query')
                        .setDescription('Waar wil je naar zoeken?')
                        .setRequired(true))
        )
        .addSubcommand(subcommand =>
            subcommand
                .setName('urban')
                .setDescription('Zoek een betekenis op Urban Dictionary')
                .addStringOption(option =>
                    option.setName('term')
                        .setDescription('De term om op te zoeken')
                        .setRequired(true))
        ),

    async execute(interaction, config, client) {
        const subcommand = interaction.options.getSubcommand();

        switch (subcommand) {
            case 'define':
                return await searchDefine.execute(interaction, config, client);
            case 'google':
                return await searchGoogle.execute(interaction, config, client);
            case 'urban':
                return await searchUrban.execute(interaction, config, client);
            default:
                return await replyUserError(interaction, { type: ErrorTypes.UNKNOWN, message: 'Onbekend subcommando' });
        }
    }
};
