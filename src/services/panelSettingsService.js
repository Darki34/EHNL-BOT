// The ticket and application screens inside /admin.
import {
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    ChannelSelectMenuBuilder,
    ChannelType,
    RoleSelectMenuBuilder,
    StringSelectMenuBuilder,
} from 'discord.js';
import { createEmbed } from '../utils/embeds.js';
import { getApplications, getApplicationRoles, getApplicationSettings } from '../utils/database.js';
import { getGuildTickets } from '../utils/database/tickets.js';
import { getGuildConfig } from './config/guildConfig.js';
import { resolveApplicationLogChannel } from './loggingService.js';
import { getTicketTypes } from './ticketPanelService.js';

const TEXT_CHANNELS = [ChannelType.GuildText, ChannelType.GuildAnnouncement];
const row = (...components) => new ActionRowBuilder().addComponents(...components);
const button = (id, label, style = ButtonStyle.Secondary) =>
    new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style);
const back = () => button('admin_btn:home', 'Terug');

function channelSelect(id, placeholder, { types = TEXT_CHANNELS, current, optional = false, guild } = {}) {
    const menu = new ChannelSelectMenuBuilder().setCustomId(id).setPlaceholder(placeholder).setChannelTypes(types);
    if (optional) menu.setMinValues(0);
    if (current && guild.channels.cache.has(current)) menu.setDefaultChannels(current);
    return menu;
}

const mention = (id, prefix = '#') => (id ? `<${prefix}${id}>` : 'niet ingesteld');

export async function buildTicketSettings(client, guild, notice) {
    const config = await getGuildConfig(client, guild.id);
    const open = (await getGuildTickets(guild.id)).filter((ticket) => ticket.status === 'open').length;
    const staff = new RoleSelectMenuBuilder().setCustomId('panel_sel:tickets:staff').setPlaceholder('Teamrol die tickets ziet...').setMinValues(0);
    if (config.ticketStaffRoleId && guild.roles.cache.has(config.ticketStaffRoleId)) staff.setDefaultRoles(config.ticketStaffRoleId);
    const dm = config.dmOnClose !== false;

    const embed = createEmbed({
        title: '🎫 Tickets instellen',
        description: notice || (config.ticketPanelChannelId
            ? 'Wijzigingen staan meteen op het paneel.'
            : '**Begin hier:** kies de teamrol en zet daarna het paneel in een kanaal.'),
        fields: [
            { name: 'Paneel', value: config.ticketPanelChannelId ? `in <#${config.ticketPanelChannelId}>` : 'nog niet geplaatst', inline: true },
            { name: 'Teamrol', value: mention(config.ticketStaffRoleId, '@&'), inline: true },
            { name: 'Open tickets', value: `${open}`, inline: true },
            { name: 'Categorie', value: mention(config.ticketCategoryId), inline: true },
            { name: 'Transcripten', value: mention(config.ticketTranscriptChannelId), inline: true },
            { name: 'Max. open per lid', value: `${config.maxTicketsPerUser || 3}`, inline: true },
            { name: 'Soorten', value: getTicketTypes(config).map((type) => `${type.emoji} ${type.name}`).join('\\n') },
        ],
    });

    return {
        embeds: [embed],
        components: [
            row(channelSelect('panel_sel:tickets:publish', 'Paneel plaatsen of verversen in...', { guild })),
            row(staff),
            row(channelSelect('panel_sel:tickets:category', 'Categorie voor nieuwe tickets...', { guild, types: [ChannelType.GuildCategory], current: config.ticketCategoryId, optional: true })),
            row(channelSelect('panel_sel:tickets:transcripts', 'Kanaal voor transcripten...', { guild, current: config.ticketTranscriptChannelId, optional: true })),
            row(
                button('panel_btn:tickets:texts', 'Tekst en limiet', ButtonStyle.Primary),
                button('panel_btn:tickets:types', 'Soorten tickets', ButtonStyle.Primary),
                button('panel_btn:tickets:dm', `DM bij sluiten: ${dm ? 'aan' : 'uit'}`, dm ? ButtonStyle.Success : ButtonStyle.Secondary),
                back(),
            ),
        ],
    };
}

export async function buildApplicationSettings(client, guild, notice) {
    const settings = await getApplicationSettings(client, guild.id);
    const config = await getGuildConfig(client, guild.id);
    const applications = (await getApplicationRoles(client, guild.id)).slice(0, 25);
    const pending = (await getApplications(client, guild.id, { status: 'pending' })).length;
    const review = resolveApplicationLogChannel(config, {}, settings);
    const role = new RoleSelectMenuBuilder().setCustomId('panel_sel:apps:role').setPlaceholder('Sollicitatie toevoegen of bewerken: kies de rol...');

    const embed = createEmbed({
        title: '📋 Sollicitaties instellen',
        description: notice || (applications.length
            ? 'Wijzigingen staan meteen op het paneel.'
            : '**Begin hier:** kies een beoordeelkanaal, voeg een sollicitatie toe en zet het paneel neer.'),
        fields: [
            { name: 'Status', value: settings.enabled ? '🟢 Open' : '🔴 Gesloten', inline: true },
            { name: 'Paneel', value: settings.panelChannelId ? `in <#${settings.panelChannelId}>` : 'nog niet geplaatst', inline: true },
            { name: 'Wacht op beoordeling', value: `${pending}`, inline: true },
            { name: 'Beoordeelkanaal', value: mention(review), inline: true },
            { name: 'Sollicitaties', value: applications.map((app) => `**${app.name}** — <@&${app.roleId}>`).join('\\n').slice(0, 1024) || 'nog geen' },
        ],
    });

    const components = [
        row(channelSelect('panel_sel:apps:review', 'Staffkanaal waar sollicitaties binnenkomen...', { guild, current: review })),
        row(channelSelect('panel_sel:apps:publish', 'Paneel plaatsen of verversen in...', { guild })),
        row(role),
    ];
    if (applications.length) {
        components.push(row(new StringSelectMenuBuilder()
            .setCustomId('panel_sel:apps:remove')
            .setPlaceholder('Sollicitatie verwijderen...')
            .addOptions(applications.map((app) => ({ label: app.name.slice(0, 100), value: app.roleId })))));
    }
    components.push(row(
        button('panel_btn:apps:toggle', settings.enabled ? 'Sluiten' : 'Openen', settings.enabled ? ButtonStyle.Danger : ButtonStyle.Success),
        button('panel_btn:apps:texts', 'Tekst', ButtonStyle.Primary),
        button('admin_btn:applications', 'Openstaand'),
        back(),
    ));

    return { embeds: [embed], components };
}
