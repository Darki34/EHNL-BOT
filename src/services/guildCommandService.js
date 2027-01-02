import { logger } from '../utils/logger.js';
import { localizeCommandData } from '../config/commands/dutchLocalizations.js';

/**
 * Discord allows 100 global commands and this bot uses all of them.
 * Commands marked `guildScoped` are registered per server instead.
 */
export async function registerGuildCommands(client, guild) {
  const commands = [...new Set(client.commands.values())]
    .filter((command) => command.guildScoped)
    .map((command) => localizeCommandData(command.data.toJSON()));

  try {
    await guild.commands.set(commands);
  } catch (error) {
    logger.error(`Failed to register guild commands in ${guild.id}:`, error);
  }
}
