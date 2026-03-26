import { Client, Collection, GatewayIntentBits } from 'discord.js';
import { readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createChildLogger } from '../utils/logger.js';
import type { Command } from './types.js';

const logger = createChildLogger('discord');

const __dirname = dirname(fileURLToPath(import.meta.url));

export const commands = new Collection<string, Command>();

/**
 * Dynamically load all command files from the commands/ directory.
 */
async function loadCommands(): Promise<void> {
  const commandsDir = join(__dirname, 'commands');
  const files = readdirSync(commandsDir).filter(
    (f) => f.endsWith('.js') || f.endsWith('.ts'),
  );

  for (const file of files) {
    const mod = await import(join(commandsDir, file));
    const command: Command = mod.default ?? mod;

    if ('data' in command && 'execute' in command) {
      commands.set(command.data.name, command);
      logger.debug({ command: command.data.name }, 'Loaded command');
    } else {
      logger.warn({ file }, 'Command file missing data or execute export');
    }
  }

  logger.info({ count: commands.size }, 'Commands loaded');
}

/**
 * Create and configure the Discord client.
 */
export async function createDiscordClient(token: string): Promise<Client> {
  const client = new Client({
    intents: [GatewayIntentBits.Guilds, GatewayIntentBits.DirectMessages],
  });

  await loadCommands();

  // Load event handlers
  const eventsDir = join(__dirname, 'events');
  const eventFiles = readdirSync(eventsDir).filter(
    (f) => f.endsWith('.js') || f.endsWith('.ts'),
  );

  for (const file of eventFiles) {
    const event = await import(join(eventsDir, file));
    const handler = event.default ?? event;

    if (handler.once) {
      client.once(handler.name, (...args: unknown[]) => handler.execute(...args));
    } else {
      client.on(handler.name, (...args: unknown[]) => handler.execute(...args));
    }

    logger.debug({ event: handler.name }, 'Loaded event handler');
  }

  await client.login(token);
  return client;
}
