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
    .setName('recent')
    .setDescription('View recently graded assignments')
    .setDMPermission(true)
    .addIntegerOption((opt) =>
      opt
        .setName('days')
        .setDescription('Number of days to look back (default: 14)')
        .setMinValue(1)
        .setMaxValue(60)
        .setRequired(false),
    ),

  async execute(interaction: ChatInputCommandInteraction) {
    await interaction.deferReply({ ephemeral: true });

    const days = interaction.options.getInteger('days') ?? 14;

    const user = await prisma.user.findUnique({
      where: { discordId: interaction.user.id },
    });

    if (!user?.canvasApiKey) {
      await interaction.editReply({
        content: 'You haven\'t set up Canvas yet. Use `/setup` to get started.',
      });
      return;
    }

    const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

    const assignments = await prisma.assignment.findMany({
      where: {
        course: { userId: user.id },
        status: 'GRADED',
        updatedAt: { gte: cutoff },
      },
      include: { course: true },
      orderBy: { updatedAt: 'desc' },
    });

    if (assignments.length === 0) {
      await interaction.editReply({
        content: `No graded assignments in the last ${days} days.`,
      });
      return;
    }

    const pages = Math.ceil(assignments.length / ITEMS_PER_PAGE);
    let currentPage = 0;

    function buildEmbed(page: number): EmbedBuilder {
      const start = page * ITEMS_PER_PAGE;
      const pageItems = assignments.slice(start, start + ITEMS_PER_PAGE);

      const embed = new EmbedBuilder()
        .setTitle(`Recently Graded (Last ${days} Days)`)
        .setColor(user!.embedColor)
        .setFooter({ text: `Page ${page + 1} of ${pages} • ${assignments.length} total` })
        .setTimestamp();

      for (const a of pageItems) {
        const scoreText =
          a.score !== null && a.pointsPossible !== null
            ? `${a.score}/${a.pointsPossible} (${((a.score / a.pointsPossible) * 100).toFixed(1)}%)`
            : 'N/A';
        const link = user!.showLinks && a.htmlUrl ? ` [Link](${a.htmlUrl})` : '';

        embed.addFields({
          name: a.course.courseCode,
          value: `${a.name} — ${scoreText}${link}`,
        });
      }

      return embed;
    }

    function buildButtons(page: number): ActionRowBuilder<ButtonBuilder> {
      return new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
          .setCustomId('recent_prev')
          .setLabel('Previous')
          .setStyle(ButtonStyle.Secondary)
          .setDisabled(page === 0),
        new ButtonBuilder()
          .setCustomId('recent_next')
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
      if (btnInteraction.customId === 'recent_prev') currentPage--;
      if (btnInteraction.customId === 'recent_next') currentPage++;
      currentPage = Math.max(0, Math.min(pages - 1, currentPage));

      await btnInteraction.update({
        embeds: [buildEmbed(currentPage)],
        components: [buildButtons(currentPage)],
      });
    });
  },
};

export default command;
