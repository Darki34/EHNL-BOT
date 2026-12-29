import { SlashCommandBuilder, PermissionFlagsBits, PermissionsBitField, ChannelType, ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, ModalBuilder, TextInputBuilder, TextInputStyle, ComponentType, LabelBuilder, RoleSelectMenuBuilder } from 'discord.js';
import { createEmbed, successEmbed } from '../../utils/embeds.js';
import { getColor, getApplicationStatusColor } from '../../config/bot.js';
import { logger } from '../../utils/logger.js';
import { withErrorHandling, createError, ErrorTypes, replyUserError } from '../../utils/errorHandler.js';
import ApplicationService from '../../services/applicationService.js';
import { 
    getApplicationSettings, 
    saveApplicationSettings, 
    getApplication, 
    getApplications, 
    updateApplication,
    getApplicationRoles,
    saveApplicationRoles,
    getApplicationRoleSettings,
    saveApplicationRoleSettings,
    deleteApplication
} from '../../utils/database.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import appDashboard from './modules/app_dashboard.js';
import { MAX_PANEL_APPLICATIONS, getOpenApplications, publishApplicationPanel } from '../../services/applicationPanelService.js';
import { getGuildConfig } from '../../services/config/guildConfig.js';
import { resolveApplicationLogChannel } from '../../services/loggingService.js';

function getApplicationStatusPresentation(statusValue) {
    const normalized = typeof statusValue === 'string' ? statusValue.trim().toLowerCase() : 'unknown';
    const statusLabel =
        normalized === 'pending' ? 'Bezig' :
        normalized === 'approved' ? 'Aangenomen' :
        normalized === 'denied' ? 'Afgewezen' :
        'Onbekend';
    const statusEmoji =
        normalized === 'pending' ? '🟡' :
        normalized === 'approved' ? '🟢' :
        normalized === 'denied' ? '🔴' :
        '⚪';

    return { normalized, statusLabel, statusEmoji };
}

export default {
    data: new SlashCommandBuilder()
    .setName("app-admin")
    .setDescription("Beheer sollicitaties voor staff")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand((subcommand) =>
        subcommand
            .setName("setup")
            .setDescription("Stel een nieuwe sollicitatie in")
    )
    .addSubcommand((subcommand) =>
        subcommand
            .setName("panel")
            .setDescription("Zet een sollicitatiepaneel neer met knoppen")
            .addChannelOption((option) =>
                option
                    .setName("beoordeelkanaal")
                    .setDescription("Staffkanaal waar sollicitaties binnenkomen")
                    .addChannelTypes(ChannelType.GuildText),
            )
            .addStringOption((option) =>
                option.setName("titel").setDescription("Eigen titel voor het paneel").setMaxLength(200),
            )
            .addStringOption((option) =>
                option.setName("tekst").setDescription("Eigen introductietekst").setMaxLength(1500),
            ),
    )
    .addSubcommand((subcommand) =>
        subcommand
            .setName("review")
            .setDescription("Keur een sollicitatie goed of wijs hem af")
            .addStringOption((option) =>
                option
                    .setName("id")
                    .setDescription("Het ID van de sollicitatie")
                    .setRequired(true),
            ),
    )
    .addSubcommand((subcommand) =>
        subcommand
            .setName("list")
            .setDescription("Toon alle sollicitaties")
            .addStringOption((option) =>
                option
                    .setName("status")
                    .setDescription("Filter op status")
                    .addChoices(
                        { name: "In afwachting", value: "pending" },
                        { name: "Goedgekeurd", value: "approved" },
                        { name: "Afgewezen", value: "denied" },
                    ),
            )
            .addStringOption((option) =>
                option.setName("role").setDescription("Filter op rol-ID"),
            )
            .addUserOption((option) =>
                option.setName("user").setDescription("Filter op gebruiker"),
            )
            .addNumberOption((option) =>
                option
                    .setName("limit")
                    .setDescription(
                        "Maximaal aantal sollicitaties om te tonen (standaard: 10)",
                    )
                    .setMinValue(1)
                    .setMaxValue(25),
            ),
    )
    .addSubcommand((subcommand) =>
        subcommand
            .setName("dashboard")
            .setDescription("Open het dashboard voor sollicitaties")
            .addStringOption((option) =>
                option
                    .setName("application")
                    .setDescription("Kies een sollicitatie om in te stellen")
                    .setRequired(false)
                    .setAutocomplete(true),
            ),
    ),

    category: "Community",

    execute: withErrorHandling(async (interaction) => {
        if (!interaction.inGuild()) {
            return await replyUserError(interaction, { type: ErrorTypes.UNKNOWN, message: 'Dit commando kan alleen in een server worden gebruikt.' });
        }

        const { options, guild, member } = interaction;
        const subcommand = options.getSubcommand();

        if (subcommand !== 'dashboard' && subcommand !== 'setup') {
            await InteractionHelper.safeDefer(interaction, { flags: ['Ephemeral'] });
        }

        logger.info(`App-admin command executed: ${subcommand}`, {
            userId: interaction.user.id,
            guildId: guild.id,
            subcommand
        });

        await ApplicationService.checkManagerPermission(interaction.client, guild.id, member);

        if (subcommand === "setup") {
            await handleSetup(interaction);
        } else if (subcommand === "panel") {
            await handlePanel(interaction);
        } else if (subcommand === "review") {
            await handleReview(interaction);
        } else if (subcommand === "list") {
            await handleList(interaction);
        } else if (subcommand === "dashboard") {
            const selectedAppName = interaction.options.getString("application");
            await appDashboard.execute(interaction, null, interaction.client, selectedAppName);
        }
    }, { type: 'command', commandName: 'app-admin' })
};

async function handleSetup(interaction) {
    
    if (interaction.deferred || interaction.replied) {
        return await replyUserError(interaction, { type: ErrorTypes.UNKNOWN, message: 'Deze actie is al verwerkt. Probeer het commando opnieuw.' });
    }

    const modal = new ModalBuilder()
        .setCustomId('app_setup_modal')
        .setTitle('Nieuwe sollicitatie instellen');

    const roleSelect = new RoleSelectMenuBuilder()
        .setCustomId('role_id')
        .setPlaceholder('Kies de rol waarvoor gebruikers solliciteren')
        .setRequired(true);

    const roleLabel = new LabelBuilder()
        .setLabel('Sollicitatierol')
        .setDescription('De rol waarvoor gebruikers solliciteren')
        .setRoleSelectMenuComponent(roleSelect);

    const appNameInput = new TextInputBuilder()
        .setCustomId('app_name')
        .setStyle(TextInputStyle.Short)
        .setPlaceholder('bijv. Moderator, Helper, Developer')
        .setMaxLength(50)
        .setMinLength(1)
        .setRequired(true);

    const appNameLabel = new LabelBuilder()
        .setLabel('Naam van de sollicitatie')
        .setTextInputComponent(appNameInput);

    const q1Input = new TextInputBuilder()
        .setCustomId('app_question_1')
        .setStyle(TextInputStyle.Short)
        .setPlaceholder('Waarom wil je deze rol?')
        .setMaxLength(100)
        .setMinLength(1)
        .setRequired(true);

    const q1Label = new LabelBuilder()
        .setLabel('Vraag 1 (verplicht)')
        .setTextInputComponent(q1Input);

    const q2Input = new TextInputBuilder()
        .setCustomId('app_question_2')
        .setStyle(TextInputStyle.Short)
        .setPlaceholder('Welke ervaring heb je?')
        .setMaxLength(100)
        .setRequired(false);

    const q2Label = new LabelBuilder()
        .setLabel('Vraag 2 (optioneel)')
        .setTextInputComponent(q2Input);

    const q3Input = new TextInputBuilder()
        .setCustomId('app_question_3')
        .setStyle(TextInputStyle.Short)
        .setMaxLength(100)
        .setRequired(false);

    const q3Label = new LabelBuilder()
        .setLabel('Vraag 3 (optioneel)')
        .setTextInputComponent(q3Input);

    modal.addLabelComponents(roleLabel, appNameLabel, q1Label, q2Label, q3Label);

    await interaction.showModal(modal);

    const submitted = await interaction.awaitModalSubmit({
        time: 15 * 60 * 1000, 
        filter: (i) =>
            i.customId === 'app_setup_modal' &&
            i.user.id === interaction.user.id,
    }).catch(() => null);

    if (!submitted) {
        logger.info('App setup modal dismissed or timed out', { guildId: interaction.guild.id, userId: interaction.user.id });
        return;
    }

    const appName = submitted.fields.getTextInputValue('app_name').trim();
    const selectedRoles = submitted.fields.getSelectedRoles('role_id');
    const roleId = selectedRoles.first()?.id;

    if (!roleId) {
        await replyUserError(submitted, { type: ErrorTypes.USER_INPUT, message: 'Je moet een rol kiezen voor de sollicitatie.' });
        return;
    }

    const questions = [
        submitted.fields.getTextInputValue('app_question_1').trim(),
        submitted.fields.getTextInputValue('app_question_2').trim(),
        submitted.fields.getTextInputValue('app_question_3').trim(),
    ].filter(q => q.length > 0);

    const role = await interaction.guild.roles.fetch(roleId).catch(() => null);
    if (!role) {
        await replyUserError(submitted, { type: ErrorTypes.VALIDATION, message: 'De gekozen rol is niet gevonden.' });
        return;
    }

    const existingRoles = await getApplicationRoles(interaction.client, interaction.guild.id);
    if (existingRoles.some(r => r.roleId === roleId)) {
        await replyUserError(submitted, { type: ErrorTypes.CONFIGURATION, message: `De rol ${role} is al ingesteld als sollicitatie.` });
        return;
    }

    existingRoles.push({
        roleId: roleId,
        name: appName,
        enabled: true,  
    });

    await saveApplicationRoles(interaction.client, interaction.guild.id, existingRoles);

    const settings = await getApplicationSettings(interaction.client, interaction.guild.id);
    if (!settings.enabled) {
        await ApplicationService.updateSettings(interaction.client, interaction.guild.id, { enabled: true });
    }

    await saveApplicationRoleSettings(interaction.client, interaction.guild.id, roleId, { questions });

    await submitted.reply({
        embeds: [successEmbed(
            '✅ Sollicitatie gemaakt',
            `De sollicitatie **${appName}** is gemaakt voor ${role}.\n\nJe kunt het logkanaal, de beheerrollen, vragen en bewaartermijn aanpassen in het dashboard.`,
        )],
        flags: ['Ephemeral'],
    });

    setTimeout(() => {
        appDashboard.execute(submitted, null, interaction.client, appName);
    }, 500);
}

async function handlePanel(interaction) {
    const fail = (message) => replyUserError(interaction, { type: ErrorTypes.CONFIGURATION, message });
    if (interaction._isPrefixCommand) return await fail('Gebruik `/app-admin panel`.');

    const { client, guild, channel, options } = interaction;
    const applications = await getOpenApplications(client, guild);
    if (!applications.length) return await fail('Er zijn nog geen open sollicitaties. Maak er eerst een met `/app-admin setup`.');
    if (applications.length > MAX_PANEL_APPLICATIONS) {
        return await fail(`Een paneel heeft plaats voor ${MAX_PANEL_APPLICATIONS} sollicitaties. Zet er een paar uit in het dashboard.`);
    }

    const settings = await getApplicationSettings(client, guild.id);
    const chosen = options.getChannel('beoordeelkanaal');
    const guildConfig = await getGuildConfig(client, guild.id);
    const reviewId = chosen?.id ?? resolveApplicationLogChannel(guildConfig, {}, settings);
    const review = reviewId ? await guild.channels.fetch(reviewId).catch(() => null) : null;
    if (!review) return await fail('Kies een `beoordeelkanaal` waar de sollicitaties binnenkomen.');

    const needed = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks];
    for (const target of [channel, review]) {
        if (!target.permissionsFor(guild.members.me)?.has(needed)) {
            return await fail(`Ik heb **Kanaal bekijken**, **Berichten sturen** en **Links insluiten** nodig in ${target}.`);
        }
    }

    await ApplicationService.updateSettings(client, guild.id, {
        enabled: true,
        ...(chosen ? { logChannelId: chosen.id } : {}),
    });
    const title = options.getString('titel');
    const text = options.getString('tekst');
    await ApplicationService.updateSettings(client, guild.id, {
        ...(title ? { panelTitle: title } : {}),
        ...(text ? { panelText: text.slice(0, 800) } : {}),
    });
    await publishApplicationPanel(client, guild, channel);

    const tooHigh = applications.filter((app) => guild.roles.cache.get(app.roleId).position >= guild.members.me.roles.highest.position);
    await InteractionHelper.safeEditReply(interaction, {
        embeds: [successEmbed('Paneel geplaatst', [
            `Sollicitaties komen binnen in ${review}.`,
            ...(chosen && resolveApplicationLogChannel(guildConfig, {}, { logChannelId: chosen.id }) !== chosen.id
                ? [`Let op: het logkanaal voor sollicitaties (<#${guildConfig.logging.channels.applications}>) gaat voor.`] : []),
            ...(tooHigh.length ? [`Let op: deze rollen staan boven de mijne, ik kan ze niet geven: ${tooHigh.map((app) => app.name).join(', ')}.`] : []),
        ].join('\n'))],
    });
}

async function handleReview(interaction) {
    const appId = interaction.options.getString("id");

    const application = await getApplication(
        interaction.client,
        interaction.guild.id,
        appId,
    );
    if (!application) {
        return await replyUserError(interaction, { type: ErrorTypes.USER_INPUT, message: 'Sollicitatie niet gevonden.' });
    }

    if (application.status !== "pending") {
        return await replyUserError(interaction, { type: ErrorTypes.UNKNOWN, message: 'Deze sollicitatie is al verwerkt.' });
    }

    const appEmbed = createEmbed({
        title: `Sollicitatie beoordelen`,
        description: `**Gebruiker:** <@${application.userId}>\n**Sollicitatie:** ${application.roleName}\n**Sollicitatie-ID:** \`${appId}\``,
        color: 'info',
    });

    if (application.answers && application.answers.length > 0) {
        application.answers.forEach((item, index) => {
            appEmbed.addFields({
                name: `Q${index + 1}: ${item.question}`,
                value: item.answer || '*Geen antwoord gegeven*',
                inline: false
            });
        });
    }

    const buttonRow = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId(`app_review_approve_${appId}`)
            .setLabel('Goedkeuren')
            .setStyle(ButtonStyle.Success),
        new ButtonBuilder()
            .setCustomId(`app_review_deny_${appId}`)
            .setLabel('Afwijzen')
            .setStyle(ButtonStyle.Danger),
    );

    await InteractionHelper.safeEditReply(interaction, {
        embeds: [appEmbed],
        components: [buttonRow],
        flags: ["Ephemeral"],
    });

    const collector = interaction.channel.createMessageComponentCollector({
        componentType: ComponentType.Button,
        filter: i =>
            i.user.id === interaction.user.id &&
            (i.customId.startsWith(`app_review_approve_${appId}`) ||
             i.customId.startsWith(`app_review_deny_${appId}`)),
        time: 300_000, 
        max: 1,
    });

    collector.on('collect', async buttonInteraction => {
        const isApprove = buttonInteraction.customId.includes('approve');

        const reasonModal = new ModalBuilder()
            .setCustomId(`app_review_reason_${appId}_${isApprove ? 'approve' : 'deny'}`)
            .setTitle(`${isApprove ? 'Aannemen' : 'Afwijzen'}: toelichting`);

        reasonModal.addComponents(
            new ActionRowBuilder().addComponents(
                new TextInputBuilder()
                    .setCustomId('review_reason')
                    .setLabel('Reden (optioneel)')
                    .setStyle(TextInputStyle.Paragraph)
                    .setPlaceholder('Geef een reden voor deze beslissing...')
                    .setMaxLength(500)
                    .setRequired(false),
            ),
        );

        await buttonInteraction.showModal(reasonModal);

        try {
            const reasonSubmit = await buttonInteraction.awaitModalSubmit({
                time: 5 * 60 * 1000, 
                filter: i =>
                    i.customId === `app_review_reason_${appId}_${isApprove ? 'approve' : 'deny'}` &&
                    i.user.id === buttonInteraction.user.id,
            }).catch(() => null);

            if (!reasonSubmit) return;

            const reason = reasonSubmit.fields.getTextInputValue('review_reason').trim() || "Geen reden opgegeven.";
            const action = isApprove ? 'approve' : 'deny';
            const status = isApprove ? 'approved' : 'denied';

            const updatedApplication = await ApplicationService.reviewApplication(
                reasonSubmit.client,
                interaction.guild.id,
                appId,
                {
                    action,
                    reason,
                    reviewerId: reasonSubmit.user.id
                }
            );

            try {
                const user = await reasonSubmit.client.users.fetch(application.userId);
                const statusColor = getApplicationStatusColor(status);
                const reviewStatus = getApplicationStatusPresentation(status);
                const dmEmbed = createEmbed({
                    title: `${reviewStatus.statusEmoji} Sollicitatie: ${reviewStatus.statusLabel}`,
                    description: `Je sollicitatie voor **${application.roleName}** is **${reviewStatus.statusLabel.toLowerCase()}**\n` +
                        `**Toelichting:** ${reason}\n\n` +
                        `Gebruik \`/apply status id:${appId}\` voor details.`
                }).setColor(statusColor);

                await user.send({ embeds: [dmEmbed] });
            } catch (error) {
                logger.warn('Failed to send DM to user for application review', {
                    error: error.message,
                    userId: application.userId,
                    applicationId: appId
                });
            }

            if (application.logMessageId && application.logChannelId) {
                try {
                    const statusColor = getApplicationStatusColor(status);
                    const logChannel = interaction.guild.channels.cache.get(
                        application.logChannelId,
                    );
                    if (logChannel) {
                        const logMessage = await logChannel.messages.fetch(
                            application.logMessageId,
                        );
                        if (logMessage) {
                            const embed = logMessage.embeds[0];
                            if (embed) {
                                const reviewStatus = getApplicationStatusPresentation(status);
                                const newEmbed = EmbedBuilder.from(embed)
                                    .setColor(statusColor)
                                    .spliceFields(0, 1, {
                                        name: "Status",
                                        value: `${reviewStatus.statusEmoji} ${reviewStatus.statusLabel}`,
                                    });

                                await logMessage.edit({
                                    embeds: [newEmbed],
                                    components: [],
                                });
                            }
                        }
                    }
                } catch (error) {
                    logger.warn('Failed to update log message for application', {
                        error: error.message,
                        applicationId: appId,
                        logMessageId: application.logMessageId
                    });
                }
            }

            if (isApprove) {
                try {
                    const member = await interaction.guild.members.fetch(
                        application.userId,
                    );
                    await member.roles.add(application.roleId);
                } catch (error) {
                    logger.error('Failed to assign role to approved applicant', {
                        error: error.message,
                        userId: application.userId,
                        roleId: application.roleId,
                        applicationId: appId
                    });
                }
            }

            await reasonSubmit.reply({
                embeds: [
                    successEmbed(
                        'Sollicitatie beoordeeld',
                        `De sollicitatie is **${getApplicationStatusPresentation(status).statusLabel.toLowerCase()}**.`,
                    ),
                ],
                flags: ["Ephemeral"],
            });

        } catch (error) {
            logger.error('Error reviewing application:', error);
            await replyUserError(buttonInteraction, { type: ErrorTypes.UNKNOWN, message: 'Er ging iets mis bij het beoordelen van de sollicitatie.' });
        }
    });

    collector.on('end', async (collected, reason) => {
        if (reason === 'time') {
            const timeoutEmbed = createEmbed({
                title: 'Tijd voor beoordelen verlopen',
                description: 'De beoordelingsknoppen zijn verlopen.',
                color: 'warning',
            });

            await InteractionHelper.safeEditReply(interaction, {
                embeds: [timeoutEmbed],
                components: [],
            }).catch(() => {});
        }
    });
}

async function handleList(interaction) {
    const status = interaction.options.getString("status");
    const user = interaction.options.getUser("user");
    const limit = interaction.options.getNumber("limit") || 10;

    const filters = {};
    
    if (status) {
        filters.status = status;
    } else {
        filters.status = 'pending';
    }

    let applications = await getApplications(
        interaction.client,
        interaction.guild.id,
        filters,
    );

    if (!user) {
        applications = await Promise.all(
            applications.map(async (app) => {
                try {
                    await interaction.guild.members.fetch(app.userId);
                    return app; 
                } catch {
                    
                    await deleteApplication(interaction.client, interaction.guild.id, app.id, app.userId);
                    return null; 
                }
            })
        ).then(results => results.filter(Boolean)); 
    }

    if (user) {
        applications = applications.filter((app) => app.userId === user.id);
    }

    if (applications.length === 0) {
        const applicationRoles = await getApplicationRoles(interaction.client, interaction.guild.id);
        
        if (applicationRoles.length > 0) {
            const embed = createEmbed({ 
                title: "Geen sollicitaties gevonden", 
                description: "Geen ingediende sollicitaties gevonden die hieraan voldoen.\n\nDeze sollicitatierollen zijn wel ingesteld:" 
            });

            applicationRoles.forEach((appRole, index) => {
                const role = interaction.guild.roles.cache.get(appRole.roleId);
                embed.addFields({
                    name: `${index + 1}. ${appRole.name}`,
                    value: `**Rol:** ${role ?`<@&${appRole.roleId}>`: 'Rol niet gevonden'}\n**Open voor sollicitaties:** Ja`,
                    inline: false
                });
            });

            embed.setFooter({
                text: "Gebruikers kunnen solliciteren met /apply submit of de rollen bekijken met /apply list"
            });

            return InteractionHelper.safeEditReply(interaction, { embeds: [embed], flags: ["Ephemeral"] });
        } else {
            return await replyUserError(interaction, {
                type: ErrorTypes.CONFIGURATION,
                message: 'Geen sollicitaties gevonden en geen sollicitatierollen ingesteld.\n' +
                    'Gebruik eerst `/app-admin roles add` om sollicitatierollen in te stellen.'
            });
        }
    }

    applications = applications
        .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
        .slice(0, limit);

    const embed = createEmbed({ title: "Ingediende sollicitaties", description: `${applications.length} sollicitaties getoond.`, });

    applications.forEach((app) => {
        const statusView = getApplicationStatusPresentation(app?.status);
        const roleName = app?.roleName || 'Onbekende rol';
        const username = app?.username || 'Onbekende gebruiker';
        const createdAt = app?.createdAt ? new Date(app.createdAt) : null;
        const createdAtDisplay = createdAt && !Number.isNaN(createdAt.getTime())
            ? createdAt.toLocaleString()
            : 'Onbekende datum';

        embed.addFields({
            name: `${statusView.statusEmoji} ${roleName} - ${username}`,
            value:
                `**ID:** \`${app.id}\`\n` +
                `**Status:** ${statusView.statusEmoji} ${statusView.statusLabel}\n` +
                `**Datum:** ${createdAtDisplay}`,
            inline: true,
        });
    });

    await InteractionHelper.safeEditReply(interaction, {
        embeds: [embed],
        flags: ["Ephemeral"],
    });
}

