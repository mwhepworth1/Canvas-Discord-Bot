import {
  ChatInputCommandInteraction,
  EmbedBuilder,
  SlashCommandBuilder,
} from 'discord.js';
import type { Command } from '../types.js';

const command: Command = {
  data: new SlashCommandBuilder()
    .setName('help')
    .setDescription('Show available commands and how to get started')
    .setDMPermission(true),

  async execute(interaction: ChatInputCommandInteraction) {
    const embed = new EmbedBuilder()
      .setTitle('Canvas Bot — Help')
      .setColor(0x2b7de9)
      .setDescription(
        'A Discord bot that connects to any Canvas LMS instance to show your grades, assignments, and more — all privately via DMs.',
      )
      .addFields(
        {
          name: 'Getting Started',
          value: [
            '1. Use `/setup` to set your Canvas URL and API key',
            '2. Your API key is encrypted and never shown in chat',
            '3. Data syncs automatically every few minutes',
          ].join('\n'),
        },
        {
          name: 'Commands',
          value: [
            '`/setup` — Configure Canvas URL and API key',
            '`/grades` — View current course grades',
            '`/upcoming` — See upcoming assignments',
            '`/recent` — Recently graded assignments',
            '`/missing` — Unsubmitted/missing assignments',
            '`/gpa` — GPA calculator with what-if simulation',
            '`/trends` — Grade trends over time with sparklines',
            '`/calendar` — Weekly/monthly assignment calendar',
            '`/settings` — Manage your preferences',
            '`/dnd` — Toggle Do Not Disturb mode',
            '`/help` — This help message',
          ].join('\n'),
        },
        {
          name: 'Privacy',
          value:
            'All commands respond ephemerally (only you can see them). Your API key is stored encrypted with AES-256-GCM. You can delete your data at any time via `/settings`.',
        },
      )
      .setTimestamp();

    await interaction.reply({ embeds: [embed], ephemeral: true });
  },
};

export default command;
