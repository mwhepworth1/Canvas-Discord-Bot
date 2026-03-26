import type { Interaction } from 'discord.js';
import { commands } from '../client.js';
import { handleAutocomplete } from '../autocomplete.js';
import { createChildLogger } from '../../utils/logger.js';

const logger = createChildLogger('discord:interaction');

export default {
  name: 'interactionCreate',
  once: false,
  async execute(interaction: Interaction) {
    // Handle autocomplete
    if (interaction.isAutocomplete()) {
      try {
        await handleAutocomplete(interaction);
      } catch (error) {
        logger.error({ error, command: interaction.commandName }, 'Autocomplete failed');
      }
      return;
    }

    if (!interaction.isChatInputCommand()) return;

    const command = commands.get(interaction.commandName);
    if (!command) {
      logger.warn({ command: interaction.commandName }, 'Unknown command');
      return;
    }

    try {
      await command.execute(interaction);
    } catch (error) {
      logger.error({ error, command: interaction.commandName }, 'Command execution failed');

      const content = 'Something went wrong executing that command. Please try again.';
      if (interaction.replied || interaction.deferred) {
        await interaction.followUp({ content, ephemeral: true });
      } else {
        await interaction.reply({ content, ephemeral: true });
      }
    }
  },
};
