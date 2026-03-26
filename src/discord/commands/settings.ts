import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChatInputCommandInteraction,
  ComponentType,
  EmbedBuilder,
  ModalBuilder,
  SlashCommandBuilder,
  TextInputBuilder,
  TextInputStyle,
} from 'discord.js';
import { prisma } from '../../database/client.js';
import type { Command } from '../types.js';

function buildSettingsEmbed(user: {
  canvasUrl: string | null;
  embedColor: number;
  showLinks: boolean;
  showGrades: boolean;
  gradeHistoryDays: number;
  dnd: boolean;
  remindersEnabled: boolean;
  reminderOffsets: number[];
  timezone: string;
}): EmbedBuilder {
  const reminderText = user.reminderOffsets
    .map((m) => (m >= 60 ? `${m / 60}h` : `${m}m`))
    .join(', ');

  return new EmbedBuilder()
    .setTitle('Your Settings')
    .setColor(user.embedColor)
    .addFields(
      { name: 'Canvas URL', value: user.canvasUrl ?? 'Not set', inline: true },
      { name: 'Embed Color', value: `#${user.embedColor.toString(16).padStart(6, '0')}`, inline: true },
      { name: 'Timezone', value: user.timezone, inline: true },
      { name: 'Show Links', value: user.showLinks ? 'Yes' : 'No', inline: true },
      { name: 'Show Grades', value: user.showGrades ? 'Yes' : 'No', inline: true },
      { name: 'Grade History', value: `${user.gradeHistoryDays} days`, inline: true },
      { name: 'Do Not Disturb', value: user.dnd ? 'On' : 'Off', inline: true },
      { name: 'Reminders', value: user.remindersEnabled ? reminderText : 'Disabled', inline: true },
    )
    .setTimestamp();
}

const command: Command = {
  data: new SlashCommandBuilder()
    .setName('settings')
    .setDescription('View and manage your bot settings')
    .setDMPermission(true),

  async execute(interaction: ChatInputCommandInteraction) {
    let user = await prisma.user.findUnique({
      where: { discordId: interaction.user.id },
    });

    if (!user) {
      await interaction.reply({
        content: 'You haven\'t set up Canvas yet. Use `/setup` to get started.',
        ephemeral: true,
      });
      return;
    }

    const row1 = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId('settings_toggle_links')
        .setLabel(`Links: ${user.showLinks ? 'On' : 'Off'}`)
        .setStyle(user.showLinks ? ButtonStyle.Success : ButtonStyle.Secondary),
      new ButtonBuilder()
        .setCustomId('settings_toggle_grades')
        .setLabel(`Grades: ${user.showGrades ? 'On' : 'Off'}`)
        .setStyle(user.showGrades ? ButtonStyle.Success : ButtonStyle.Secondary),
      new ButtonBuilder()
        .setCustomId('settings_toggle_dnd')
        .setLabel(`DND: ${user.dnd ? 'On' : 'Off'}`)
        .setStyle(user.dnd ? ButtonStyle.Danger : ButtonStyle.Secondary),
      new ButtonBuilder()
        .setCustomId('settings_toggle_reminders')
        .setLabel(`Reminders: ${user.remindersEnabled ? 'On' : 'Off'}`)
        .setStyle(user.remindersEnabled ? ButtonStyle.Success : ButtonStyle.Secondary),
    );

    const row2 = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId('settings_color')
        .setLabel('Change Color')
        .setStyle(ButtonStyle.Primary),
      new ButtonBuilder()
        .setCustomId('settings_history')
        .setLabel('Set History Days')
        .setStyle(ButtonStyle.Primary),
      new ButtonBuilder()
        .setCustomId('settings_timezone')
        .setLabel('Set Timezone')
        .setStyle(ButtonStyle.Primary),
    );

    const reply = await interaction.reply({
      embeds: [buildSettingsEmbed(user)],
      components: [row1, row2],
      ephemeral: true,
    });

    const collector = reply.createMessageComponentCollector({
      componentType: ComponentType.Button,
      time: 300_000,
    });

    collector.on('collect', async (btn) => {
      // Toggle buttons
      if (btn.customId === 'settings_toggle_links') {
        user = await prisma.user.update({
          where: { discordId: interaction.user.id },
          data: { showLinks: !user!.showLinks },
        });
      } else if (btn.customId === 'settings_toggle_grades') {
        user = await prisma.user.update({
          where: { discordId: interaction.user.id },
          data: { showGrades: !user!.showGrades },
        });
      } else if (btn.customId === 'settings_toggle_dnd') {
        user = await prisma.user.update({
          where: { discordId: interaction.user.id },
          data: { dnd: !user!.dnd },
        });
      } else if (btn.customId === 'settings_toggle_reminders') {
        user = await prisma.user.update({
          where: { discordId: interaction.user.id },
          data: { remindersEnabled: !user!.remindersEnabled },
        });
      }

      // Modal buttons
      if (btn.customId === 'settings_color') {
        const modal = new ModalBuilder()
          .setCustomId('modal_color')
          .setTitle('Set Embed Color')
          .addComponents(
            new ActionRowBuilder<TextInputBuilder>().addComponents(
              new TextInputBuilder()
                .setCustomId('color_input')
                .setLabel('Hex Color (e.g. #FF5733)')
                .setStyle(TextInputStyle.Short)
                .setRequired(true)
                .setMaxLength(7),
            ),
          );

        await btn.showModal(modal);
        try {
          const submit = await btn.awaitModalSubmit({ time: 60_000 });
          const hex = submit.fields.getTextInputValue('color_input').replace('#', '');
          const colorInt = parseInt(hex, 16);
          if (isNaN(colorInt) || colorInt > 0xffffff) {
            await submit.reply({ content: 'Invalid hex color.', ephemeral: true });
            return;
          }
          user = await prisma.user.update({
            where: { discordId: interaction.user.id },
            data: { embedColor: colorInt },
          });
          await submit.deferUpdate();
        } catch { return; }
      } else if (btn.customId === 'settings_history') {
        const modal = new ModalBuilder()
          .setCustomId('modal_history')
          .setTitle('Set Grade History Days')
          .addComponents(
            new ActionRowBuilder<TextInputBuilder>().addComponents(
              new TextInputBuilder()
                .setCustomId('history_input')
                .setLabel('Days (1-60)')
                .setStyle(TextInputStyle.Short)
                .setRequired(true)
                .setMaxLength(2),
            ),
          );

        await btn.showModal(modal);
        try {
          const submit = await btn.awaitModalSubmit({ time: 60_000 });
          const days = parseInt(submit.fields.getTextInputValue('history_input'), 10);
          if (isNaN(days) || days < 1 || days > 60) {
            await submit.reply({ content: 'Enter a number between 1 and 60.', ephemeral: true });
            return;
          }
          user = await prisma.user.update({
            where: { discordId: interaction.user.id },
            data: { gradeHistoryDays: days },
          });
          await submit.deferUpdate();
        } catch { return; }
      } else if (btn.customId === 'settings_timezone') {
        const modal = new ModalBuilder()
          .setCustomId('modal_timezone')
          .setTitle('Set Timezone')
          .addComponents(
            new ActionRowBuilder<TextInputBuilder>().addComponents(
              new TextInputBuilder()
                .setCustomId('timezone_input')
                .setLabel('IANA Timezone (e.g. America/New_York)')
                .setStyle(TextInputStyle.Short)
                .setRequired(true),
            ),
          );

        await btn.showModal(modal);
        try {
          const submit = await btn.awaitModalSubmit({ time: 60_000 });
          const tz = submit.fields.getTextInputValue('timezone_input').trim();
          // Validate timezone
          try {
            Intl.DateTimeFormat(undefined, { timeZone: tz });
          } catch {
            await submit.reply({ content: 'Invalid timezone. Use IANA format like `America/New_York`.', ephemeral: true });
            return;
          }
          user = await prisma.user.update({
            where: { discordId: interaction.user.id },
            data: { timezone: tz },
          });
          await submit.deferUpdate();
        } catch { return; }
      }

      // For toggle buttons, update the message in-place
      if (btn.customId.startsWith('settings_toggle_')) {
        // Rebuild buttons with updated state
        const newRow1 = new ActionRowBuilder<ButtonBuilder>().addComponents(
          new ButtonBuilder()
            .setCustomId('settings_toggle_links')
            .setLabel(`Links: ${user!.showLinks ? 'On' : 'Off'}`)
            .setStyle(user!.showLinks ? ButtonStyle.Success : ButtonStyle.Secondary),
          new ButtonBuilder()
            .setCustomId('settings_toggle_grades')
            .setLabel(`Grades: ${user!.showGrades ? 'On' : 'Off'}`)
            .setStyle(user!.showGrades ? ButtonStyle.Success : ButtonStyle.Secondary),
          new ButtonBuilder()
            .setCustomId('settings_toggle_dnd')
            .setLabel(`DND: ${user!.dnd ? 'On' : 'Off'}`)
            .setStyle(user!.dnd ? ButtonStyle.Danger : ButtonStyle.Secondary),
          new ButtonBuilder()
            .setCustomId('settings_toggle_reminders')
            .setLabel(`Reminders: ${user!.remindersEnabled ? 'On' : 'Off'}`)
            .setStyle(user!.remindersEnabled ? ButtonStyle.Success : ButtonStyle.Secondary),
        );

        await btn.update({
          embeds: [buildSettingsEmbed(user!)],
          components: [newRow1, row2],
        });
      }
    });
  },
};

export default command;
