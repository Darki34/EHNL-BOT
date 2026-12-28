import { SlashCommandBuilder } from 'discord.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import {
    skipTrack,
    stopPlayback,
    pausePlayback,
    resumePlayback,
    shuffleQueue,
    setLoopMode,
    setVolume,
    seekTrack,
    removeFromQueue,
    moveInQueue,
    clearQueue,
    setTwentyFourSeven,
    leaveVoiceChannel,
    replyMusicSuccess,
} from '../../services/music/musicActions.js';
import { deferMusicCommand } from '../../services/music/prefixSupport.js';

export default {
    category: 'Music',
    data: new SlashCommandBuilder()
        .setName('music')
        .setDescription('Beheer afspelen, wachtrij en spraaksessie')
        .addSubcommand((sub) =>
            sub.setName('pause').setDescription('Pauzeer de muziek'),
        )
        .addSubcommand((sub) =>
            sub.setName('resume').setDescription('Hervat de muziek'),
        )
        .addSubcommand((sub) =>
            sub.setName('skip').setDescription('Sla dit nummer over'),
        )
        .addSubcommand((sub) =>
            sub.setName('stop').setDescription('Stop de muziek en leeg de wachtrij'),
        )
        .addSubcommand((sub) =>
            sub.setName('shuffle').setDescription('Schud de wachtrij'),
        )
        .addSubcommand((sub) =>
            sub
                .setName('loop')
                .setDescription('Stel de herhaalmodus in')
                .addStringOption((opt) =>
                    opt
                        .setName('mode')
                        .setDescription('Herhaalmodus')
                        .setRequired(true)
                        .addChoices(
                            { name: 'Uit', value: 'none' },
                            { name: 'Nummer', value: 'track' },
                            { name: 'Wachtrij', value: 'queue' },
                        ),
                ),
        )
        .addSubcommand((sub) =>
            sub
                .setName('volume')
                .setDescription('Stel het volume in')
                .addIntegerOption((opt) =>
                    opt.setName('level').setDescription('Volume (0-100)').setRequired(true).setMinValue(0).setMaxValue(100),
                ),
        )
        .addSubcommand((sub) =>
            sub
                .setName('seek')
                .setDescription('Spring naar een positie in het nummer')
                .addIntegerOption((opt) =>
                    opt.setName('seconds').setDescription('Positie in seconden').setRequired(true).setMinValue(0),
                ),
        )
        .addSubcommand((sub) =>
            sub
                .setName('remove')
                .setDescription('Verwijder een nummer uit de wachtrij')
                .addIntegerOption((opt) =>
                    opt.setName('position').setDescription('Positie in de wachtrij').setRequired(true).setMinValue(1),
                ),
        )
        .addSubcommand((sub) =>
            sub
                .setName('move')
                .setDescription('Verplaats een nummer in de wachtrij')
                .addIntegerOption((opt) =>
                    opt.setName('from').setDescription('Huidige positie').setRequired(true).setMinValue(1),
                )
                .addIntegerOption((opt) =>
                    opt.setName('to').setDescription('Nieuwe positie').setRequired(true).setMinValue(1),
                ),
        )
        .addSubcommand((sub) =>
            sub.setName('clear').setDescription('Leeg de wachtrij'),
        )
        .addSubcommand((sub) =>
            sub.setName('leave').setDescription('Haal de bot uit het spraakkanaal'),
        )
        .addSubcommand((sub) =>
            sub
                .setName('247')
                .setDescription('Zet 24/7-modus aan of uit (blijft in het kanaal)')
                .addBooleanOption((opt) =>
                    opt.setName('enabled').setDescription('Zet 24/7-modus aan of uit').setRequired(true),
                ),
        ),

    async execute(interaction, config, client) {
        await deferMusicCommand(interaction);
        const subcommand = interaction.options.getSubcommand();

        switch (subcommand) {
            case 'pause': {
                const embed = await pausePlayback(client, interaction);
                await replyMusicSuccess(interaction, embed);
                break;
            }
            case 'resume': {
                const embed = await resumePlayback(client, interaction);
                await replyMusicSuccess(interaction, embed);
                break;
            }
            case 'skip': {
                const embed = await skipTrack(client, interaction);
                await replyMusicSuccess(interaction, embed);
                break;
            }
            case 'stop': {
                const embed = await stopPlayback(client, interaction);
                await replyMusicSuccess(interaction, embed);
                break;
            }
            case 'shuffle': {
                const embed = await shuffleQueue(client, interaction);
                await replyMusicSuccess(interaction, embed);
                break;
            }
            case 'loop': {
                const embed = await setLoopMode(client, interaction, interaction.options.getString('mode'));
                await replyMusicSuccess(interaction, embed);
                break;
            }
            case 'volume': {
                const embed = await setVolume(client, interaction, interaction.options.getInteger('level'));
                await replyMusicSuccess(interaction, embed);
                break;
            }
            case 'seek': {
                const embed = await seekTrack(client, interaction, interaction.options.getInteger('seconds'));
                await replyMusicSuccess(interaction, embed);
                break;
            }
            case 'remove': {
                const embed = await removeFromQueue(client, interaction, interaction.options.getInteger('position'));
                await replyMusicSuccess(interaction, embed);
                break;
            }
            case 'move': {
                const embed = await moveInQueue(
                    client,
                    interaction,
                    interaction.options.getInteger('from'),
                    interaction.options.getInteger('to'),
                );
                await replyMusicSuccess(interaction, embed);
                break;
            }
            case 'clear': {
                const embed = await clearQueue(client, interaction);
                await replyMusicSuccess(interaction, embed);
                break;
            }
            case 'leave': {
                const embed = await leaveVoiceChannel(client, interaction);
                await replyMusicSuccess(interaction, embed);
                break;
            }
            case '247': {
                const embed = await setTwentyFourSeven(client, interaction, interaction.options.getBoolean('enabled'));
                await replyMusicSuccess(interaction, embed);
                break;
            }
            default:
                await InteractionHelper.safeEditReply(interaction, {
                    content: 'Onbekend muziekcommando.',
                });
        }
    },
};
