import { SlashCommandBuilder, MessageFlags } from 'discord.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { buildQueueReply } from '../../services/music/musicActions.js';

export default {
    slashOnly: true,
    category: 'Music',
    data: new SlashCommandBuilder()
        .setName('queue')
        .setDescription('Toon de muziekwachtrij')
        .addIntegerOption((opt) =>
            opt.setName('page').setDescription('Paginanummer').setMinValue(1)
                .setNameLocalizations({ nl: 'pagina' })
                .setDescriptionLocalizations({ nl: 'Paginanummer.' }),
        ),

    async execute(interaction, config, client) {
        await InteractionHelper.safeDefer(interaction, { flags: MessageFlags.Ephemeral });
        const option = interaction.options.get('page') ?? interaction.options.get('pagina');
        const pageValue = option && typeof option === 'object' && 'value' in option ? option.value : option;
        const page = (Number(pageValue) || 1) - 1;
        const payload = buildQueueReply(client, interaction.guild.id, page);
        await InteractionHelper.safeEditReply(interaction, {
            embeds: payload.embeds,
            components: payload.components,
        });
    },
};
