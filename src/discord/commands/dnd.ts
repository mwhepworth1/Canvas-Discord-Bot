import {
  ChatInputCommandInteraction,
  SlashCommandBuilder,
} from 'discord.js';
import { prisma } from '../../database/client.js';
import type { Command } from '../types.js';

const command: Command = {
  data: new SlashCommandBuilder()
    .setName('dnd')
    .setDescription('Toggle Do Not Disturb mode (suppresses all notifications)')
    .setDMPermission(true)
    .addStringOption((opt) =>
      opt
        .setName('mode')
        .setDescription('Set DND on or off')
        .setRequired(false)
        .addChoices(
          { name: 'On', value: 'on' },
          { name: 'Off', value: 'off' },
        ),
    ),

  async execute(interaction: ChatInputCommandInteraction) {
    const mode = interaction.options.getString('mode');

    const user = await prisma.user.findUnique({
      where: { discordId: interaction.user.id },
    });

    if (!user) {
      await interaction.reply({
        content: 'You haven\'t set up Canvas yet. Use `/setup` to get started.',
        ephemeral: true,
      });
      return;
    }

    const newDnd = mode === 'on' ? true : mode === 'off' ? false : !user.dnd;

    await prisma.user.update({
      where: { discordId: interaction.user.id },
      data: { dnd: newDnd },
    });

    await interaction.reply({
      content: newDnd
        ? 'Do Not Disturb is now **on**. You won\'t receive any notifications.'
        : 'Do Not Disturb is now **off**. Notifications are enabled.',
      ephemeral: true,
    });
  },
};

export default command;
