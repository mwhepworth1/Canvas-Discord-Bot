import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChatInputCommandInteraction,
  ComponentType,
  EmbedBuilder,
  SlashCommandBuilder,
} from 'discord.js';
import { prisma } from '../../database/client.js';
import type { Command } from '../types.js';

const ITEMS_PER_PAGE = 10;

const command: Command = {
  data: new SlashCommandBuilder()
    .setName('upcoming')
    .setDescription('View upcoming assignments')
    .setDMPermission(true)
    .addIntegerOption((opt) =>
      opt
        .setName('days')
        .setDescription('Number of days to look ahead (default: 14)')
        .setMinValue(1)
        .setMaxValue(60)
        .setRequired(false),
    )
    .addStringOption((opt) =>
      opt
        .setName('course')
        .setDescription('Filter by course code')
        .setRequired(false)
        .setAutocomplete(true),
    ),

  async execute(interaction: ChatInputCommandInteraction) {
    await interaction.deferReply({ ephemeral: true });

    const days = interaction.options.getInteger('days') ?? 14;
    const courseFilter = interaction.options.getString('course');

    const user = await prisma.user.findUnique({
      where: { discordId: interaction.user.id },
    });

    if (!user?.canvasApiKey) {
      await interaction.editReply({
        content: 'You haven\'t set up Canvas yet. Use `/setup` to get started.',
      });
      return;
    }

    const now = new Date();
    const cutoff = new Date(now.getTime() + days * 24 * 60 * 60 * 1000);

    const assignments = await prisma.assignment.findMany({
      where: {
        course: {
          userId: user.id,
          ...(courseFilter ? { courseCode: { contains: courseFilter, mode: 'insensitive' as const } } : {}),
        },
        status: 'UPCOMING',
        dueAt: { gte: now, lte: cutoff },
      },
      include: { course: true },
      orderBy: { dueAt: 'asc' },
    });

    if (assignments.length === 0) {
      await interaction.editReply({
        content: `No upcoming assignments in the next ${days} days.`,
      });
      return;
    }

    // Paginate
    const pages = Math.ceil(assignments.length / ITEMS_PER_PAGE);
    let currentPage = 0;

    function buildEmbed(page: number): EmbedBuilder {
      const start = page * ITEMS_PER_PAGE;
      const pageItems = assignments.slice(start, start + ITEMS_PER_PAGE);

      const embed = new EmbedBuilder()
        .setTitle(`Upcoming Assignments (Next ${days} Days)`)
        .setColor(user!.embedColor)
        .setFooter({ text: `Page ${page + 1} of ${pages} • ${assignments.length} total` })
        .setTimestamp();

      for (const a of pageItems) {
        const due = a.dueAt
          ? `<t:${Math.floor(a.dueAt.getTime() / 1000)}:R>`
          : 'No due date';
        const link = user!.showLinks && a.htmlUrl ? ` [Link](${a.htmlUrl})` : '';
        embed.addFields({
          name: `${a.course.courseCode}`,
          value: `${a.name} — ${due}${link}`,
        });
      }

      return embed;
    }

    function buildButtons(page: number): ActionRowBuilder<ButtonBuilder> {
      return new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
          .setCustomId('upcoming_prev')
          .setLabel('Previous')
          .setStyle(ButtonStyle.Secondary)
          .setDisabled(page === 0),
        new ButtonBuilder()
          .setCustomId('upcoming_next')
          .setLabel('Next')
          .setStyle(ButtonStyle.Secondary)
          .setDisabled(page >= pages - 1),
      );
    }

    const reply = await interaction.editReply({
      embeds: [buildEmbed(0)],
      components: pages > 1 ? [buildButtons(0)] : [],
    });

    if (pages <= 1) return;

    const collector = reply.createMessageComponentCollector({
      componentType: ComponentType.Button,
      time: 300_000,
    });

    collector.on('collect', async (btnInteraction) => {
      if (btnInteraction.customId === 'upcoming_prev') currentPage--;
      if (btnInteraction.customId === 'upcoming_next') currentPage++;
      currentPage = Math.max(0, Math.min(pages - 1, currentPage));

      await btnInteraction.update({
        embeds: [buildEmbed(currentPage)],
        components: [buildButtons(currentPage)],
      });
    });
  },
};

export default command;
