import { SlashCommandBuilder } from 'discord.js';
import createTicketHandler from '../../handlers/ticketButtons.js';

export default {
  // Een formulier kan alleen vanuit een slashcommando worden geopend.
  slashOnly: true,
  data: new SlashCommandBuilder()
    .setName("support")
    .setDescription("Maak een supportticket aan"),

  async execute(interaction, config, client) {
    await createTicketHandler.execute(interaction, client);
  },
};
