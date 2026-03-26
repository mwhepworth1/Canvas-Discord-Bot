import type { Client } from 'discord.js';
import { createChildLogger } from '../../utils/logger.js';

const logger = createChildLogger('discord:ready');

export default {
  name: 'ready',
  once: true,
  execute(client: Client<true>) {
    logger.info(
      { user: client.user.tag, guilds: client.guilds.cache.size },
      'Bot is online',
    );
  },
};
