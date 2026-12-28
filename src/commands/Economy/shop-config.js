import { SlashCommandBuilder } from 'discord.js';
import shopConfigSetrole from './modules/shop_config_setrole.js';

export default {
    slashOnly: true,
    data: new SlashCommandBuilder()
        .setName('shop-config')
        .setDescription('Stel de winkel in. (Server beheren vereist)')
        .addSubcommand(subcommand =>
            subcommand
                .setName('setrole')
                .setDescription('Stel de rol in die bij aankoop van de Premium-rol wordt gegeven.')
                .addRoleOption(option =>
                    option
                        .setName('role')
                        .setDescription('De rol voor wie de Premium-rol koopt.')
                        .setRequired(true),
                ),
        ),

    async execute(interaction, config, client) {
        const subcommand = interaction.options.getSubcommand();

        if (subcommand === 'setrole') {
            return shopConfigSetrole.execute(interaction, config, client);
        }
    },
};
