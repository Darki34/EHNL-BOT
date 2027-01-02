import { SlashCommandBuilder, MessageFlags } from 'discord.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { playQuery, replyMusicSuccess } from '../../services/music/musicActions.js';

export default {
    slashOnly: true,
    category: 'Music',
    data: new SlashCommandBuilder()
        .setName('play')
        .setDescription('Speel een nummer of zet het in de wachtrij')
        .addStringOption((opt) =>
            opt.setName('query').setDescription('Naam of URL van het nummer').setRequired(true)
                .setNameLocalizations({ nl: 'zoekopdracht' })
                .setDescriptionLocalizations({ nl: 'Een nummernaam of URL.' }),
        ),

    async execute(interaction, config, client) {
        const deferred = await InteractionHelper.safeDefer(interaction, { flags: MessageFlags.Ephemeral });
        if (!deferred) {
            return;
        }

        const option = interaction.options.get('query') ?? interaction.options.get('zoekopdracht');
        const query = option && typeof option === 'object' && 'value' in option ? option.value : option;
        const result = await playQuery(client, interaction, query);
        await replyMusicSuccess(interaction, result.embed);
    },
};
