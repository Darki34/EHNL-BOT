import { ModalBuilder, TextInputBuilder, TextInputStyle, ActionRowBuilder, AttachmentBuilder, MessageFlags } from 'discord.js';
import { createEmbed, successEmbed } from '../utils/embeds.js';
import { createTicket, closeTicket, claimTicket, updateTicketPriority } from '../services/ticket.js';
import { getGuildConfig } from '../services/config/guildConfig.js';
import { logTicketEvent } from '../utils/ticket/ticketLogging.js';
import { logger } from '../utils/logger.js';
import { InteractionHelper } from '../utils/interactionHelper.js';
import { checkRateLimit } from '../utils/rateLimiter.js';
import { replyUserError, ErrorTypes, handleInteractionError, createError } from '../utils/errorHandler.js';
import { getTicketPermissionContext } from '../utils/ticket/ticketPermissions.js';
import { getTicketTypes } from '../services/ticketPanelService.js';
import { getGuildTickets } from '../utils/database/tickets.js';

function escapeHtml(text) {
  if (!text) return '';
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

async function ensureGuildContext(interaction) {
  if (interaction.inGuild()) {
    return true;
  }

  if (!interaction.replied && !interaction.deferred) {
    await replyUserError(interaction, { type: ErrorTypes.UNKNOWN, message: 'Deze actie werkt alleen in een server.' });
  }

  return false;
}

async function assertTicketPermission(interaction, client, actionLabel, options = {}, timeoutMs = 2500) {
  const { allowTicketCreator = false } = options;

  let context;
  try {
    const contextPromise = getTicketPermissionContext({ client, interaction });
    const timeoutPromise = new Promise((_, reject) =>
      setTimeout(() => reject(new Error('Timeout')), timeoutMs)
    );
    context = await Promise.race([contextPromise, timeoutPromise]);
  } catch (error) {
    if (error.message === 'Timeout') {
      throw createError(
        'Time-out bij ticketrechten',
        ErrorTypes.RATE_LIMIT,
        'De rechtencontrole duurde te lang. Probeer het opnieuw.'
      );
    }
    throw createError(
      'Controle van ticketrechten mislukt',
      ErrorTypes.UNKNOWN,
      `Rechten controleren mislukt: ${error.message}`
    );
  }

  if (!context.ticketData) {
    throw createError(
      'Geen ticketkanaal',
      ErrorTypes.VALIDATION,
      'Deze actie werkt alleen in een geldig ticketkanaal.'
    );
  }

  const allowed = allowTicketCreator ? context.canCloseTicket : context.canManageTicket;
  if (!allowed) {
    const permissionMessage = allowTicketCreator
      ? 'Alleen de **eigenaar van de server** of de **maker van het ticket** mag dit.'
      : 'Alleen de **eigenaar van de server** mag dit.';
    throw createError(
      'Geen toegang tot ticket',
      ErrorTypes.PERMISSION,
      `${permissionMessage}\n\nJe mag dit niet: ${actionLabel}.`
    );
  }

  return context;
}

async function ensureTicketPermission(interaction, client, actionLabel, options = {}) {
  const { allowTicketCreator = false } = options;

  const context = await getTicketPermissionContext({ client, interaction });

  if (!context.ticketData) {
    await replyUserError(interaction, { type: ErrorTypes.UNKNOWN, message: 'Deze actie werkt alleen in een geldig ticketkanaal.' });
    return null;
  }

  const allowed = allowTicketCreator ? context.canCloseTicket : context.canManageTicket;
  if (!allowed) {
    const permissionMessage = allowTicketCreator
      ? 'Alleen de **eigenaar van de server** of de **maker van het ticket** mag dit.'
      : 'Alleen de **eigenaar van de server** mag dit.';

    await replyUserError(interaction, { type: ErrorTypes.PERMISSION, message: `${permissionMessage}\n\nJe mag dit niet: ${actionLabel}.` });
    return null;
  }

  return context;
}

const createTicketHandler = {
  name: 'create_ticket',
  async execute(interaction, client, args) {
    try {
      if (!(await ensureGuildContext(interaction))) return;

      const rateLimitKey = `${interaction.user.id}:create_ticket`;
      const allowed = await checkRateLimit(rateLimitKey, 3, 60000);
      if (!allowed) {
        await replyUserError(interaction, { type: ErrorTypes.RATE_LIMIT, message: 'Je maakt te snel tickets. Wacht een minuut en probeer het opnieuw.' });
        return;
      }

      const config = await getGuildConfig(client, interaction.guildId);
      const maxTicketsPerUser = config.maxTicketsPerUser || 3;
      
      const { getUserTicketCount } = await import('../services/ticket.js');
      const currentTicketCount = await getUserTicketCount(interaction.guildId, interaction.user.id);
      
      if (currentTicketCount >= maxTicketsPerUser) {
        return await replyUserError(interaction, { type: ErrorTypes.UNKNOWN, message: `Je hebt het maximale aantal open tickets bereikt (${maxTicketsPerUser}).\n\nSluit eerst je bestaande tickets voor je een nieuw maakt.` });
      }
      
      // Older panels and /support have one button without a category.
      const index = args?.[0];
      const type = index === undefined ? null : getTicketTypes(config)[Number(index)];
      if (index !== undefined && !type) {
        return await replyUserError(interaction, { type: ErrorTypes.UNKNOWN, message: 'Deze soort ticket bestaat niet meer.' });
      }

      const modal = new ModalBuilder()
        .setCustomId(type ? `create_ticket_modal:${index}` : 'create_ticket_modal')
        .setTitle(type ? `Ticket: ${type.name}`.slice(0, 45) : 'Ticket maken');

      modal.addComponents(
        new ActionRowBuilder().addComponents(new TextInputBuilder()
          .setCustomId('subject')
          .setLabel('Onderwerp')
          .setStyle(TextInputStyle.Short)
          .setPlaceholder('In een paar woorden')
          .setRequired(true)
          .setMaxLength(100)),
        new ActionRowBuilder().addComponents(new TextInputBuilder()
          .setCustomId('reason')
          .setLabel('Vertel wat er aan de hand is')
          .setStyle(TextInputStyle.Paragraph)
          .setPlaceholder('Hoe meer details, hoe sneller we kunnen helpen')
          .setRequired(true)
          .setMaxLength(1000)),
      );

      await interaction.showModal(modal);
    } catch (error) {
      logger.error('Error creating ticket modal:', error);
      if (!interaction.replied && !interaction.deferred) {
        await replyUserError(interaction, { type: ErrorTypes.UNKNOWN, message: 'Kon het ticketformulier niet openen.' });
      }
    }
  }
};

const createTicketModalHandler = {
  name: 'create_ticket_modal',
  async execute(interaction, client, args) {
    try {
      if (!(await ensureGuildContext(interaction))) return;

      const deferSuccess = await InteractionHelper.safeDefer(interaction, { flags: MessageFlags.Ephemeral });
      if (!deferSuccess) return;
      
      const reason = interaction.fields.getTextInputValue('reason');
      const subject = interaction.fields.getTextInputValue('subject');
      const config = await getGuildConfig(client, interaction.guildId);
      const categoryId = config.ticketCategoryId || null;
      const type = args?.[0] === undefined ? null : getTicketTypes(config)[Number(args[0])] ?? null;
      
      const { channel } = await createTicket(
        interaction.guild,
        interaction.member,
        categoryId,
        reason,
        'none',
        { type, subject }
      );
      await interaction.editReply({
        embeds: [successEmbed(
          'Ticket gemaakt',
          `Je ticket staat klaar in ${channel}.`
        )]
      });
    } catch (error) {
      await handleInteractionError(interaction, error, { type: 'button', handler: 'ticket', customId: interaction.customId });
    }
  }
};

const myTicketsHandler = {
  name: 'ticket_mine',
  async execute(interaction) {
    if (!(await ensureGuildContext(interaction))) return;
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const own = (await getGuildTickets(interaction.guildId))
      .filter((ticket) => ticket.userId === interaction.user.id && ticket.status !== 'deleted' && interaction.guild.channels.cache.has(ticket.id))
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
      .slice(0, 10);
    const lines = own.map((ticket) => {
      const open = ticket.status === 'open';
      // A closed ticket channel is hidden from its creator, so no link there.
      const name = open ? `<#${ticket.id}>` : `Ticket${ticket.number ? ` #${ticket.number}` : ''}`;
      return `${open ? '🟢' : '🔴'} ${name}${ticket.subject ? ` — ${ticket.subject}` : ''} · <t:${Math.floor(new Date(ticket.createdAt) / 1000)}:R>`;
    });
    await interaction.editReply({ embeds: [createEmbed({ title: '📂 Mijn tickets', description: lines.join('\n') || 'Je hebt nog geen tickets.' })] });
  }
};

const setPriorityHandler = {
  name: 'ticket_setpriority',
  async execute(interaction, client) {
    return priorityTicketHandler.execute(interaction, client, interaction.values);
  }
};

const closeTicketHandler = {
  name: 'ticket_close',
  async execute(interaction, client) {
    try {
      if (!(await ensureGuildContext(interaction))) return;

      await assertTicketPermission(interaction, client, 'dit ticket sluiten', { allowTicketCreator: true }, 2000);

      const modal = new ModalBuilder()
        .setCustomId('ticket_close_modal')
        .setTitle('Ticket sluiten');

      const reasonInput = new TextInputBuilder()
        .setCustomId('reason')
        .setLabel('Reden voor sluiten (optioneel)')
        .setStyle(TextInputStyle.Paragraph)
        .setPlaceholder('Voeg eventueel een reden toe voor het sluiten...')
        .setRequired(false)
        .setMaxLength(1000);

      const actionRow = new ActionRowBuilder().addComponents(reasonInput);
      modal.addComponents(actionRow);

      await interaction.showModal(modal);
    } catch (error) {
      logger.error('Error closing ticket:', error);

      if (!interaction.replied && !interaction.deferred) {
        await replyUserError(interaction, { type: ErrorTypes.UNKNOWN, message: error.userMessage || 'Kon het sluitformulier niet openen.' });
      }
    }
  }
};

const closeTicketModalHandler = {
  name: 'ticket_close_modal',
  async execute(interaction, client) {
    try {
      if (!(await ensureGuildContext(interaction))) return;

      await assertTicketPermission(interaction, client, 'dit ticket sluiten', { allowTicketCreator: true }, 2000);

      const deferSuccess = await InteractionHelper.safeDefer(interaction, { flags: MessageFlags.Ephemeral });
      if (!deferSuccess) return;

      const providedReason = interaction.fields.getTextInputValue('reason')?.trim();
      const reason = providedReason || 'Gesloten via de ticketknop zonder reden.';

      await closeTicket(interaction.channel, interaction.user, reason);
      await interaction.editReply({ embeds: [successEmbed('Ticket gesloten', 'Dit ticket is gesloten.')] });
    } catch (error) {
      logger.error('Error submitting close ticket modal:', error);
      if (!interaction.replied && !interaction.deferred) {
        await replyUserError(interaction, { type: ErrorTypes.UNKNOWN, message: error.userMessage || 'Er ging iets mis bij het sluiten van het ticket.' });
      } else if (interaction.deferred) {
        await replyUserError(interaction, { type: ErrorTypes.UNKNOWN, message: error.userMessage || 'Er ging iets mis bij het sluiten van het ticket.' });
      }
    }
  }
};

const claimTicketHandler = {
  name: 'ticket_claim',
  async execute(interaction, client) {
    try {
      if (!(await ensureGuildContext(interaction))) return;

      await assertTicketPermission(interaction, client, 'tickets claimen', {}, 2000);

      const deferSuccess = await InteractionHelper.safeDefer(interaction, { flags: MessageFlags.Ephemeral });
      if (!deferSuccess) return;
      
      await claimTicket(interaction.channel, interaction.user);
      await interaction.editReply({ embeds: [successEmbed('Ticket geclaimd', 'Je hebt dit ticket geclaimd.')] });
    } catch (error) {
      logger.error('Error claiming ticket:', error);
      if (!interaction.replied && !interaction.deferred) {
        await replyUserError(interaction, { type: ErrorTypes.UNKNOWN, message: error.userMessage || 'Er ging iets mis bij het claimen van het ticket.' });
      } else if (interaction.deferred) {
        await replyUserError(interaction, { type: ErrorTypes.UNKNOWN, message: error.userMessage || 'Er ging iets mis bij het claimen van het ticket.' });
      }
    }
  }
};

const priorityTicketHandler = {
  name: 'ticket_priority',
  async execute(interaction, client, args) {
    try {
      if (!(await ensureGuildContext(interaction))) return;

      await assertTicketPermission(interaction, client, 'de prioriteit van tickets wijzigen', {}, 2000);

      const deferSuccess = await InteractionHelper.safeDefer(interaction, { flags: MessageFlags.Ephemeral });
      if (!deferSuccess) return;
      
      const priority = args?.[0];
      if (!priority) {
        await replyUserError(interaction, { type: ErrorTypes.VALIDATION, message: 'Een prioriteit is verplicht.' });
        return;
      }

      await updateTicketPriority(interaction.channel, priority, interaction.user);
      await interaction.editReply({ embeds: [successEmbed('Prioriteit bijgewerkt', `Prioriteit van het ticket ingesteld op **${priority.toUpperCase()}**.`)] });
    } catch (error) {
      logger.error('Error updating ticket priority:', error);
      if (!interaction.replied && !interaction.deferred) {
        await replyUserError(interaction, { type: ErrorTypes.UNKNOWN, message: error.userMessage || 'Er ging iets mis bij het wijzigen van de prioriteit.' });
      } else if (interaction.deferred) {
        await replyUserError(interaction, { type: ErrorTypes.UNKNOWN, message: error.userMessage || 'Er ging iets mis bij het wijzigen van de prioriteit.' });
      }
    }
  }
};

const pinTicketHandler = {
  name: 'ticket_pin',
  async execute(interaction, client) {
    try {
      if (!(await ensureGuildContext(interaction))) return;

      await assertTicketPermission(interaction, client, 'tickets vastpinnen', {}, 2000);

      const deferSuccess = await InteractionHelper.safeDefer(interaction, { flags: MessageFlags.Ephemeral });
      if (!deferSuccess) return;

      const channel = interaction.channel;
      const category = channel.parent;

      if (!category) {
        await replyUserError(interaction, { type: ErrorTypes.UNKNOWN, message: 'Dit ticket staat niet in een categorie.' });
        return;
      }

      const hasPingEmoji = channel.name.startsWith('📌');
      
      if (hasPingEmoji) {
        
        const newName = channel.name.replace(/^📌\s*/, '');
        await channel.edit({
          name: newName,
          position: 999 
        });

        await interaction.editReply({
          embeds: [createEmbed({
            title: '📌 Ticket losgemaakt',
            description: 'Dit ticket is losgemaakt en staat weer op de normale plek.',
            color: 0x95A5A6
          })],
          flags: MessageFlags.Ephemeral
        });

        logger.info('Ticket unpinned', {
          guildId: interaction.guildId,
          channelId: channel.id,
          channelName: newName,
          userId: interaction.user.id
        });
      } else {
        
        const pinnedName = `📌 ${channel.name}`;
        await channel.edit({
          name: pinnedName,
          position: 0 
        });

        await interaction.editReply({
          embeds: [createEmbed({
            title: '📌 Ticket vastgepind',
            description: 'Dit ticket is bovenaan de categorie vastgepind.',
            color: 0x3498db
          })],
          flags: MessageFlags.Ephemeral
        });

        logger.info('Ticket pinned', {
          guildId: interaction.guildId,
          channelId: channel.id,
          channelName: pinnedName,
          userId: interaction.user.id
        });
      }

      await logTicketEvent({
        client: interaction.client,
        guildId: interaction.guildId,
        event: {
          type: hasPingEmoji ? 'unpin' : 'pin',
          ticketId: channel.id,
          ticketNumber: channel.name.replace(/[^0-9]/g, ''),
          userId: interaction.user.id,
          executorId: interaction.user.id,
          metadata: {
            isPinned: !hasPingEmoji,
            newChannelName: hasPingEmoji ? channel.name.replace(/^📌\s*/, '') : `📌 ${channel.name}`
          }
        }
      });

    } catch (error) {
      logger.error('Error pinning/unpinning ticket:', error);
      if (!interaction.replied && !interaction.deferred) {
        await replyUserError(interaction, { type: ErrorTypes.UNKNOWN, message: 'Vastpinnen of losmaken van het ticket mislukt.' });
      } else if (interaction.deferred) {
        await replyUserError(interaction, { type: ErrorTypes.UNKNOWN, message: 'Vastpinnen of losmaken van het ticket mislukt.' });
      }
    }
  }
};

const unclaimTicketHandler = {
  name: 'ticket_unclaim',
  async execute(interaction, client) {
    try {
      if (!(await ensureGuildContext(interaction))) return;

      await assertTicketPermission(interaction, client, 'tickets vrijgeven', {}, 2000);

      const deferSuccess = await InteractionHelper.safeDefer(interaction, { flags: MessageFlags.Ephemeral });
      if (!deferSuccess) return;
      
      const { unclaimTicket } = await import('../services/ticket.js');
      await unclaimTicket(interaction.channel, interaction.member);
      await interaction.editReply({ embeds: [successEmbed('Ticket vrijgegeven', 'Dit ticket is vrijgegeven.')] });
    } catch (error) {
      logger.error('Error unclaiming ticket:', error);
      if (!interaction.replied && !interaction.deferred) {
        await replyUserError(interaction, { type: ErrorTypes.UNKNOWN, message: error.userMessage || 'Er ging iets mis bij het vrijgeven van het ticket.' });
      } else if (interaction.deferred) {
        await replyUserError(interaction, { type: ErrorTypes.UNKNOWN, message: error.userMessage || 'Er ging iets mis bij het vrijgeven van het ticket.' });
      }
    }
  }
};

const reopenTicketHandler = {
  name: 'ticket_reopen',
  async execute(interaction, client) {
    try {
      if (!(await ensureGuildContext(interaction))) return;

      await assertTicketPermission(interaction, client, 'tickets heropenen', {}, 2000);

      const deferSuccess = await InteractionHelper.safeDefer(interaction, { flags: MessageFlags.Ephemeral });
      if (!deferSuccess) return;
      
      const { reopenTicket } = await import('../services/ticket.js');
      const { movedToOpenCategory, openCategoryMoveFailed } = await reopenTicket(interaction.channel, interaction.member);
      let reopenMessage = 'Dit ticket is heropend.';
      if (openCategoryMoveFailed) {
        reopenMessage += ' Let op: het kanaal kon niet terug naar de categorie met open tickets.';
      }
      await interaction.editReply({ embeds: [successEmbed('Ticket heropend', reopenMessage)] });
    } catch (error) {
      logger.error('Error reopening ticket:', error);
      if (!interaction.replied && !interaction.deferred) {
        await replyUserError(interaction, { type: ErrorTypes.UNKNOWN, message: error.userMessage || 'Er ging iets mis bij het heropenen van het ticket.' });
      } else if (interaction.deferred) {
        await replyUserError(interaction, { type: ErrorTypes.UNKNOWN, message: error.userMessage || 'Er ging iets mis bij het heropenen van het ticket.' });
      }
    }
  }
};

const deleteTicketHandler = {
  name: 'ticket_delete',
  async execute(interaction, client) {
    try {
      if (!(await ensureGuildContext(interaction))) return;

      await assertTicketPermission(interaction, client, 'tickets verwijderen', {}, 2000);

      const deferSuccess = await InteractionHelper.safeDefer(interaction, { flags: MessageFlags.Ephemeral });
      if (!deferSuccess) return;
      
      const { deleteTicket } = await import('../services/ticket.js');
      await deleteTicket(interaction.channel, interaction.member);
      await interaction.editReply({ embeds: [successEmbed('Ticket verwijderd', 'Dit ticket wordt zo verwijderd.')] });
    } catch (error) {
      logger.error('Error deleting ticket:', error);
      if (!interaction.replied && !interaction.deferred) {
        await replyUserError(interaction, { type: ErrorTypes.UNKNOWN, message: error.userMessage || 'Er ging iets mis bij het verwijderen van het ticket.' });
      } else if (interaction.deferred) {
        await replyUserError(interaction, { type: ErrorTypes.UNKNOWN, message: error.userMessage || 'Er ging iets mis bij het verwijderen van het ticket.' });
      }
    }
  }
};

export default createTicketHandler;
export { 
  createTicketModalHandler, 
  myTicketsHandler,
  setPriorityHandler,
  closeTicketModalHandler,
  closeTicketHandler, 
  claimTicketHandler, 
  priorityTicketHandler,
  pinTicketHandler,
  unclaimTicketHandler,
  reopenTicketHandler,
  deleteTicketHandler 
};