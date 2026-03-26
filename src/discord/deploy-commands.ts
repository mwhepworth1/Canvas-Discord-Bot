import { REST, Routes } from 'discord.js';
import { readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import 'dotenv/config';

const __dirname = dirname(fileURLToPath(import.meta.url));

async function deployCommands() {
  const token = process.env.DISCORD_TOKEN;
  const clientId = process.env.DISCORD_CLIENT_ID;

  if (!token || !clientId) {
    console.error('DISCORD_TOKEN and DISCORD_CLIENT_ID are required');
    process.exit(1);
  }

  const commandsDir = join(__dirname, 'commands');
  const files = readdirSync(commandsDir).filter(
    (f) => f.endsWith('.js') || f.endsWith('.ts'),
  );

  const commands = [];
  for (const file of files) {
    const mod = await import(join(commandsDir, file));
    const command = mod.default ?? mod;
    if (command?.data?.toJSON) {
      commands.push(command.data.toJSON());
    }
  }

  const rest = new REST({ version: '10' }).setToken(token);

  console.log(`Deploying ${commands.length} commands...`);

  await rest.put(Routes.applicationCommands(clientId), { body: commands });

  console.log('Commands deployed globally.');
}

deployCommands().catch(console.error);
