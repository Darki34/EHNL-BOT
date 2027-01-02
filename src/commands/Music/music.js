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
    playQuery,
    playPreviousTrack,
    setAutoplay,
    buildQueueReply,
    buildNowPlayingReply,
    joinVoiceChannel,
    replyMusicSuccess,
} from '../../services/music/musicActions.js';
import { deferMusicCommand } from '../../services/music/prefixSupport.js';

const nl = (builder, name, description) =>
    builder
        .setNameLocalizations({ nl: name })
        .setDescriptionLocalizations({ nl: description });

const MUSIC_SUBCOMMAND_ALIASES = {
    afspelen: 'play',
    wachtrij: 'queue',
    nuafspelend: 'nowplaying',
    verbinden: 'join',
    pauzeren: 'pause',
    hervatten: 'resume',
    overslaan: 'skip',
    vorige: 'previous',
    stoppen: 'stop',
    schudden: 'shuffle',
    herhalen: 'loop',
    spoelen: 'seek',
    verwijderen: 'remove',
    verplaatsen: 'move',
    wissen: 'clear',
    verlaten: 'leave',
    automatisch: 'autoplay',
};

function musicOption(interaction, name, localizedName) {
    const option = interaction.options.get(name) ?? interaction.options.get(localizedName);
    return option && typeof option === 'object' && 'value' in option ? option.value : option;
}

const musicBooleanOption = (interaction, name, localizedName) => {
    const value = musicOption(interaction, name, localizedName);
    return typeof value === 'boolean' ? value : value === 'true';
};

export default {
    category: 'Music',
    data: new SlashCommandBuilder()
        .setName('music')
        .setDescription('Play music and manage playback, queue, and voice settings')
        .setDescriptionLocalizations({ nl: 'Speel muziek af en beheer de speler en wachtrij.' })
        .addSubcommand((sub) =>
            nl(
                sub.setName('play').setDescription('Play a track or playlist'),
                'afspelen',
                'Speel een nummer of afspeellijst af.',
            ).addStringOption((opt) =>
                opt.setName('query').setDescription('A song name or URL').setRequired(true)
                    .setNameLocalizations({ nl: 'zoekopdracht' })
                    .setDescriptionLocalizations({ nl: 'Een nummernaam of URL.' }),
            ),
        )
        .addSubcommand((sub) =>
            nl(
                sub.setName('queue').setDescription('Show the music queue'),
                'wachtrij',
                'Bekijk de wachtrij en bedien de muziek.',
            ).addIntegerOption((opt) =>
                opt.setName('page').setDescription('Queue page').setMinValue(1)
                    .setNameLocalizations({ nl: 'pagina' })
                    .setDescriptionLocalizations({ nl: 'Paginanummer.' }),
            ),
        )
        .addSubcommand((sub) =>
            nl(
                sub.setName('nowplaying').setDescription('Show the current track'),
                'nuafspelend',
                'Bekijk het huidige nummer en de voortgang.',
            ),
        )
        .addSubcommand((sub) =>
            nl(
                sub.setName('join').setDescription('Join your voice channel'),
                'verbinden',
                'Verbind met jouw spraakkanaal.',
            ),
        )
        .addSubcommand((sub) =>
            nl(sub.setName('pause').setDescription('Pause playback'), 'pauzeren', 'Pauzeer de muziek.'),
        )
        .addSubcommand((sub) =>
            nl(sub.setName('resume').setDescription('Resume playback'), 'hervatten', 'Hervat de muziek.'),
        )
        .addSubcommand((sub) =>
            nl(sub.setName('skip').setDescription('Skip the current track'), 'overslaan', 'Sla het huidige nummer over.'),
        )
        .addSubcommand((sub) =>
            nl(sub.setName('previous').setDescription('Replay the previous track'), 'vorige', 'Speel het vorige nummer opnieuw af.'),
        )
        .addSubcommand((sub) =>
            nl(sub.setName('stop').setDescription('Stop playback and clear the queue'), 'stoppen', 'Stop de muziek en leeg de wachtrij.'),
        )
        .addSubcommand((sub) =>
            nl(sub.setName('shuffle').setDescription('Shuffle the queue'), 'schudden', 'Schud de wachtrij.'),
        )
        .addSubcommand((sub) =>
            nl(sub
                .setName('loop')
                .setDescription('Set the repeat mode')
                .addStringOption((opt) =>
                    opt
                        .setName('mode')
                        .setDescription('Repeat mode')
                        .setNameLocalizations({ nl: 'modus' })
                        .setDescriptionLocalizations({ nl: 'Herhaalmodus.' })
                        .setRequired(true)
                        .addChoices(
                            { name: 'Uit', value: 'none' },
                            { name: 'Nummer', value: 'track' },
                            { name: 'Wachtrij', value: 'queue' },
                        ),
                ), 'herhalen', 'Stel herhalen in voor een nummer of de wachtrij.'),
        )
        .addSubcommand((sub) =>
            nl(sub
                .setName('volume')
                .setDescription('Set the volume')
                .addIntegerOption((opt) =>
                    opt.setName('level').setDescription('Volume (0-100)')
                        .setNameLocalizations({ nl: 'niveau' })
                        .setDescriptionLocalizations({ nl: 'Volume van 0 tot 100.' })
                        .setRequired(true).setMinValue(0).setMaxValue(100),
                ), 'volume', 'Stel het volume in van 0 tot 100.'),
        )
        .addSubcommand((sub) =>
            nl(sub
                .setName('seek')
                .setDescription('Seek to a position in the track')
                .addIntegerOption((opt) =>
                    opt.setName('seconds').setDescription('Position in seconds')
                        .setNameLocalizations({ nl: 'seconden' })
                        .setDescriptionLocalizations({ nl: 'Positie in seconden.' })
                        .setRequired(true).setMinValue(0),
                ), 'spoelen', 'Spoel naar een positie in het nummer.'),
        )
        .addSubcommand((sub) =>
            nl(sub
                .setName('remove')
                .setDescription('Remove a track from the queue')
                .addIntegerOption((opt) =>
                    opt.setName('position').setDescription('Position in the queue')
                        .setNameLocalizations({ nl: 'positie' })
                        .setDescriptionLocalizations({ nl: 'Positie in de wachtrij.' })
                        .setRequired(true).setMinValue(1),
                ), 'verwijderen', 'Verwijder een nummer uit de wachtrij.'),
        )
        .addSubcommand((sub) =>
            nl(sub
                .setName('move')
                .setDescription('Move a track in the queue')
                .addIntegerOption((opt) =>
                    opt.setName('from').setDescription('Current position')
                        .setNameLocalizations({ nl: 'van' })
                        .setDescriptionLocalizations({ nl: 'Huidige positie.' })
                        .setRequired(true).setMinValue(1),
                )
                .addIntegerOption((opt) =>
                    opt.setName('to').setDescription('New position')
                        .setNameLocalizations({ nl: 'naar' })
                        .setDescriptionLocalizations({ nl: 'Nieuwe positie.' })
                        .setRequired(true).setMinValue(1),
                ), 'verplaatsen', 'Verplaats een nummer in de wachtrij.'),
        )
        .addSubcommand((sub) =>
            nl(sub.setName('clear').setDescription('Clear the queue'), 'wissen', 'Leeg de wachtrij.'),
        )
        .addSubcommand((sub) =>
            nl(sub.setName('leave').setDescription('Leave the voice channel'), 'verlaten', 'Haal de bot uit het spraakkanaal.'),
        )
        .addSubcommand((sub) =>
            nl(
                sub.setName('autoplay').setDescription('Toggle automatic track suggestions'),
                'automatisch',
                'Speel automatisch vergelijkbare muziek af als de wachtrij leeg is.',
            ).addBooleanOption((opt) =>
                opt.setName('enabled').setDescription('Enable or disable autoplay').setRequired(true)
                    .setNameLocalizations({ nl: 'aan' })
                    .setDescriptionLocalizations({ nl: 'Automatisch afspelen aan- of uitzetten.' }),
            ),
        )
        .addSubcommand((sub) =>
            nl(sub
                .setName('247')
                .setDescription('Keep the bot in voice when the queue is empty')
                .addBooleanOption((opt) =>
                    opt.setName('enabled').setDescription('Enable or disable 24/7 mode').setRequired(true)
                        .setNameLocalizations({ nl: 'aan' })
                        .setDescriptionLocalizations({ nl: '24/7-modus aan- of uitzetten.' }),
                ), '247', 'Laat de bot in het kanaal blijven als de wachtrij leeg is.'),
        ),

    async execute(interaction, config, client) {
        if (!await deferMusicCommand(interaction)) {
            return;
        }
        const rawSubcommand = interaction.options.getSubcommand();
        const subcommand = MUSIC_SUBCOMMAND_ALIASES[rawSubcommand] || rawSubcommand;

        switch (subcommand) {
            case 'play': {
                const result = await playQuery(client, interaction, musicOption(interaction, 'query', 'zoekopdracht'));
                await replyMusicSuccess(interaction, result.embed);
                break;
            }
            case 'queue': {
                const page = Math.max(0, (musicOption(interaction, 'page', 'pagina') || 1) - 1);
                await InteractionHelper.safeEditReply(interaction, buildQueueReply(client, interaction.guild.id, page));
                break;
            }
            case 'nowplaying':
                await InteractionHelper.safeEditReply(interaction, buildNowPlayingReply(client, interaction.guild.id));
                break;
            case 'join': {
                const embed = await joinVoiceChannel(client, interaction);
                await replyMusicSuccess(interaction, embed);
                break;
            }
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
            case 'previous': {
                const embed = await playPreviousTrack(client, interaction);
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
                const embed = await setLoopMode(client, interaction, musicOption(interaction, 'mode', 'modus'));
                await replyMusicSuccess(interaction, embed);
                break;
            }
            case 'volume': {
                const embed = await setVolume(client, interaction, musicOption(interaction, 'level', 'niveau'));
                await replyMusicSuccess(interaction, embed);
                break;
            }
            case 'seek': {
                const embed = await seekTrack(client, interaction, musicOption(interaction, 'seconds', 'seconden'));
                await replyMusicSuccess(interaction, embed);
                break;
            }
            case 'remove': {
                const embed = await removeFromQueue(client, interaction, musicOption(interaction, 'position', 'positie'));
                await replyMusicSuccess(interaction, embed);
                break;
            }
            case 'move': {
                const embed = await moveInQueue(
                    client,
                    interaction,
                    musicOption(interaction, 'from', 'van'),
                    musicOption(interaction, 'to', 'naar'),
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
            case 'autoplay': {
                const embed = await setAutoplay(client, interaction, musicBooleanOption(interaction, 'enabled', 'aan'));
                await replyMusicSuccess(interaction, embed);
                break;
            }
            case '247': {
                const embed = await setTwentyFourSeven(client, interaction, musicBooleanOption(interaction, 'enabled', 'aan'));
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
