import {
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    MessageFlags,
    ModalBuilder,
    PermissionFlagsBits,
    TextInputBuilder,
    TextInputStyle,
} from 'discord.js';
import { logger } from '../utils/logger.js';
import {
    deleteApplicationRoleSettings,
    getApplicationRoles,
    getApplicationRoleSettings,
    getApplicationSettings,
    saveApplicationRoles,
    saveApplicationRoleSettings,
} from '../utils/database.js';
import ApplicationService from '../services/applicationService.js';
import { resolveApplicationLogChannel } from '../services/loggingService.js';
import { getGuildConfig, updateGuildConfig } from '../services/config/guildConfig.js';
import { canSetAdminRole, hasAdminRole } from '../services/adminPanelService.js';
import {
    MAX_PANEL_APPLICATIONS,
    applicationRoleProblem,
    getQuestions,
    publishApplicationPanel,
    refreshApplicationPanel,
} from '../services/applicationPanelService.js';
import {
    formatTicketTypes,
    getTicketTypes,
    parseTicketTypes,
    publishTicketPanel,
    refreshTicketPanel,
} from '../services/ticketPanelService.js';
import { buildApplicationSettings, buildTicketSettings } from '../services/panelSettingsService.js';

const tell = (interaction, content, extra = {}) => {
    const payload = { content, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] }, ...extra };
    return interaction.deferred || interaction.replied ? interaction.followUp(payload) : interaction.reply(payload);
};

// Checked on every click: the screen stays usable after someone loses their role.
async function guarded(interaction, client, run) {
    try {
        if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild) && !(await hasAdminRole(client, interaction.member))) {
            return await tell(interaction, 'Je hebt **Server beheren** of de adminrol nodig voor deze actie.');
        }
        return await run();
    } catch (error) {
        logger.warn(`Panel settings ${interaction.customId} failed: ${error.message}`);
        return tell(interaction, error.userMessage || 'Dat is niet gelukt. Controleer mijn rechten.');
    }
}

const builders = { tickets: buildTicketSettings, apps: buildApplicationSettings };

async function show(interaction, client, area, notice) {
    if (!interaction.deferred) await interaction.deferUpdate();
    return interaction.editReply(await builders[area](client, interaction.guild, notice));
}

/** Saves stand even when the public panel cannot be updated; say so instead of failing. */
async function refresh(interaction, client, area) {
    try {
        await (area === 'tickets' ? refreshTicketPanel : refreshApplicationPanel)(client, interaction.guild);
    } catch (error) {
        logger.warn(`Could not refresh ${area} panel: ${error.message}`);
        return `Opgeslagen, maar het paneel kon niet worden bijgewerkt. ${error.userMessage || ''}`;
    }
    return 'Opgeslagen.';
}

function input(id, label, { value, max, paragraph = false, required = true, placeholder } = {}) {
    const field = new TextInputBuilder()
        .setCustomId(id)
        .setLabel(label)
        .setStyle(paragraph ? TextInputStyle.Paragraph : TextInputStyle.Short)
        .setRequired(required)
        .setMaxLength(max);
    if (value) field.setValue(String(value).slice(0, max));
    if (placeholder) field.setPlaceholder(placeholder);
    return new ActionRowBuilder().addComponents(field);
}

const modal = (id, title, ...rows) => new ModalBuilder().setCustomId(id).setTitle(title).addComponents(...rows);

async function applicationModal(client, interaction, role) {
    const existing = (await getApplicationRoles(client, interaction.guildId)).find((app) => app.roleId === role.id);
    const questions = existing
        ? await getQuestions(client, interaction.guildId, role.id)
        : ['Hoe oud ben je?', 'Waarom wil je deze rol?', 'Welke ervaring heb je?', 'Hoeveel tijd heb je per week?'];
    return modal(`panel_modal:apps:save:${role.id}`, existing ? 'Sollicitatie bewerken' : 'Nieuwe sollicitatie',
        input('name', 'Naam', { value: existing?.name || role.name, max: 50 }),
        input('description', 'Korte omschrijving op het paneel', { value: existing?.description, max: 100, required: false }),
        input('questions', 'Vragen: één per regel, maximaal 5', { value: questions.join('\\n'), max: 505, paragraph: true }),
    );
}

export const panelButton = {
    name: 'panel_btn',
    async execute(interaction, client, [area, action, target]) {
        return guarded(interaction, client, async () => {
            const { guild, guildId } = interaction;
            if (action === 'open') return show(interaction, client, area);

            if (area === 'tickets') {
                const config = await getGuildConfig(client, guildId);
                if (action === 'texts') {
                    return interaction.showModal(modal('panel_modal:tickets:texts', 'Ticketpaneel',
                        input('title', 'Titel', { value: config.ticketPanelTitle || '🎫 Hulp nodig?', max: 100 }),
                        input('text', 'Tekst', { value: config.ticketPanelMessage || 'Ons team staat voor je klaar. Kies hieronder waar het over gaat.', max: 1500, paragraph: true }),
                        input('max', 'Max. open tickets per lid (1-10)', { value: config.maxTicketsPerUser || 3, max: 2 }),
                    ));
                }
                if (action === 'types') {
                    return interaction.showModal(modal('panel_modal:tickets:types', 'Soorten tickets',
                        input('types', 'Per regel: emoji | naam | uitleg (max. 8)', { value: formatTicketTypes(getTicketTypes(config)), max: 1500, paragraph: true }),
                    ));
                }
                if (action === 'dm') {
                    await interaction.deferUpdate();
                    await updateGuildConfig(client, guildId, { dmOnClose: config.dmOnClose === false });
                    return show(interaction, client, area);
                }
            }

            if (area === 'apps') {
                const settings = await getApplicationSettings(client, guildId);
                if (action === 'texts') {
                    return interaction.showModal(modal('panel_modal:apps:texts', 'Sollicitatiepaneel',
                        input('title', 'Titel', { value: settings.panelTitle || '📋 Solliciteren', max: 100 }),
                        input('text', 'Tekst', { value: settings.panelText || 'Wil je het team versterken? Kies hieronder waarvoor je wilt solliciteren.', max: 800, paragraph: true }),
                    ));
                }
                if (action === 'toggle') {
                    await interaction.deferUpdate();
                    await ApplicationService.updateSettings(client, guildId, { enabled: !settings.enabled });
                    return show(interaction, client, area, await refresh(interaction, client, area));
                }
                if (action === 'delete') {
                    await interaction.deferUpdate();
                    const roles = await getApplicationRoles(client, guildId);
                    await saveApplicationRoles(client, guildId, roles.filter((app) => app.roleId !== target));
                    await deleteApplicationRoleSettings(client, guildId, target);
                    await refresh(interaction, client, area);
                    return interaction.editReply({ content: `Verwijderd uit ${guild.name}.`, components: [] });
                }
            }
            return tell(interaction, 'Deze knop bestaat niet meer.');
        });
    },
};

export const panelSelect = {
    name: 'panel_sel',
    async execute(interaction, client, [area, action]) {
        return guarded(interaction, client, async () => {
            const { guild, guildId, member } = interaction;
            const value = interaction.values[0] ?? null;

            if (action === 'publish') {
                await interaction.deferUpdate();
                const channel = await guild.channels.fetch(value);
                if (area === 'tickets') {
                    await publishTicketPanel(client, guild, channel);
                    return show(interaction, client, area, `Het ticketpaneel staat in <#${channel.id}>.`);
                }
                const config = await getGuildConfig(client, guildId);
                const settings = await getApplicationSettings(client, guildId);
                const applications = await getApplicationRoles(client, guildId);
                if (!applications.length) return tell(interaction, 'Voeg eerst een sollicitatie toe.');
                if (!resolveReview(config, settings)) return tell(interaction, 'Kies eerst een beoordeelkanaal, anders komen sollicitaties nergens aan.');
                await ApplicationService.updateSettings(client, guildId, { enabled: true });
                await publishApplicationPanel(client, guild, channel);
                return show(interaction, client, area, `Het sollicitatiepaneel staat in <#${channel.id}>.`);
            }

            if (area === 'tickets') {
                if (action === 'staff' && value && (value === guildId || interaction.roles.get(value)?.managed)) {
                    return tell(interaction, '@everyone en botrollen kunnen niet de teamrol zijn.');
                }
                const key = { staff: 'ticketStaffRoleId', category: 'ticketCategoryId', transcripts: 'ticketTranscriptChannelId' }[action];
                if (!key) return tell(interaction, 'Dit menu bestaat niet meer.');
                await interaction.deferUpdate();
                await updateGuildConfig(client, guildId, { [key]: value });
                return show(interaction, client, area, 'Opgeslagen.');
            }

            if (action === 'review') {
                await interaction.deferUpdate();
                const channel = await guild.channels.fetch(value);
                if (!channel.permissionsFor(guild.members.me)?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks])) {
                    return tell(interaction, `Ik kan niet in <#${channel.id}> schrijven.`);
                }
                await ApplicationService.updateSettings(client, guildId, { logChannelId: channel.id });
                // A logging channel for applications wins over this setting, so move that one too.
                const { logging } = await getGuildConfig(client, guildId);
                if (logging?.channels?.applications) {
                    await updateGuildConfig(client, guildId, { logging: { ...logging, channels: { ...logging.channels, applications: channel.id } } });
                }
                return show(interaction, client, area, 'Opgeslagen.');
            }

            if (action === 'role') {
                const role = interaction.roles.get(value);
                const { adminRole } = await getGuildConfig(client, guildId);
                const problem = applicationRoleProblem(member, guild.roles.cache.get(role.id), { adminRole, isTrusted: canSetAdminRole(member) });
                if (problem) return tell(interaction, problem);
                const roles = await getApplicationRoles(client, guildId);
                if (roles.length >= MAX_PANEL_APPLICATIONS && !roles.some((app) => app.roleId === role.id)) {
                    return tell(interaction, `Maximaal ${MAX_PANEL_APPLICATIONS} sollicitaties.`);
                }
                return interaction.showModal(await applicationModal(client, interaction, role));
            }

            if (action === 'remove') {
                const app = (await getApplicationRoles(client, guildId)).find((entry) => entry.roleId === value);
                if (!app) return show(interaction, client, area);
                return tell(interaction, `**${app.name}** en de vragen verwijderen?`, {
                    components: [new ActionRowBuilder().addComponents(new ButtonBuilder()
                        .setCustomId(`panel_btn:apps:delete:${app.roleId}`)
                        .setLabel('Ja, verwijderen')
                        .setStyle(ButtonStyle.Danger))],
                });
            }
            return tell(interaction, 'Dit menu bestaat niet meer.');
        });
    },
};

const resolveReview = (config, settings) => resolveApplicationLogChannel(config, {}, settings);

export const panelModal = {
    name: 'panel_modal',
    async execute(interaction, client, [area, action, target]) {
        return guarded(interaction, client, async () => {
            const { guild, guildId, member } = interaction;
            const field = (id) => interaction.fields.getTextInputValue(id).trim();

            if (area === 'tickets' && action === 'texts') {
                const max = Number(field('max'));
                if (!Number.isInteger(max) || max < 1 || max > 10) return tell(interaction, 'Het maximum is een getal van 1 tot 10.');
                await interaction.deferUpdate();
                await updateGuildConfig(client, guildId, { ticketPanelTitle: field('title'), ticketPanelMessage: field('text'), maxTicketsPerUser: max });
                return show(interaction, client, area, await refresh(interaction, client, area));
            }
            if (area === 'tickets' && action === 'types') {
                const { types, error } = parseTicketTypes(field('types'));
                if (error) return tell(interaction, error);
                await interaction.deferUpdate();
                await updateGuildConfig(client, guildId, { ticketTypes: types });
                return show(interaction, client, area, await refresh(interaction, client, area));
            }
            if (area === 'apps' && action === 'texts') {
                await interaction.deferUpdate();
                await ApplicationService.updateSettings(client, guildId, { panelTitle: field('title'), panelText: field('text') });
                return show(interaction, client, area, await refresh(interaction, client, area));
            }
            if (area === 'apps' && action === 'save') {
                const role = guild.roles.cache.get(target);
                if (!role) return tell(interaction, 'Die rol bestaat niet meer.');
                const { adminRole } = await getGuildConfig(client, guildId);
                const problem = applicationRoleProblem(member, role, { adminRole, isTrusted: canSetAdminRole(member) });
                if (problem) return tell(interaction, problem);

                const questions = field('questions').split('\\n').map((line) => line.trim()).filter(Boolean);
                if (!questions.length || questions.length > 5 || questions.some((question) => question.length > 100)) {
                    return tell(interaction, 'Geef 1 tot 5 vragen, elk maximaal 100 tekens. Een Discord-formulier heeft niet meer plaats.');
                }
                await interaction.deferUpdate();
                const roles = await getApplicationRoles(client, guildId);
                const index = roles.findIndex((app) => app.roleId === target);
                const entry = { enabled: true, ...roles[index], roleId: target, name: field('name'), description: field('description') };
                if (index >= 0) roles[index] = entry;
                else roles.push(entry);
                await saveApplicationRoles(client, guildId, roles);
                await saveApplicationRoleSettings(client, guildId, target, { ...(await getApplicationRoleSettings(client, guildId, target)), questions });
                return show(interaction, client, area, await refresh(interaction, client, area));
            }
            return tell(interaction, 'Dit formulier bestaat niet meer.');
        });
    },
};
