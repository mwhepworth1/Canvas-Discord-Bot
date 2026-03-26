import {
  ActionRowBuilder,
  ChatInputCommandInteraction,
  ComponentType,
  EmbedBuilder,
  SlashCommandBuilder,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
} from 'discord.js';
import { prisma } from '../../database/client.js';
import { getGradeTrends, renderSparkline } from '../../services/grade-analysis.js';
import type { Command } from '../types.js';

const command: Command = {
  data: new SlashCommandBuilder()
    .setName('trends')
    .setDescription('View grade trends over time')
    .setDMPermission(true)
    .addStringOption((opt) =>
      opt
        .setName('course')
        .setDescription('Filter by course code')
        .setRequired(false)
        .setAutocomplete(true),
    ),

  async execute(interaction: ChatInputCommandInteraction) {
    await interaction.deferReply({ ephemeral: true });

    const courseFilter = interaction.options.getString('course');

    const user = await prisma.user.findUnique({
      where: { discordId: interaction.user.id },
      include: { courses: true },
    });

    if (!user?.canvasApiKey) {
      await interaction.editReply({
        content: 'You haven\'t set up Canvas yet. Use `/setup` to get started.',
      });
      return;
    }

    // Resolve course ID if filtered
    let courseId: string | undefined;
    if (courseFilter) {
      const course = user.courses.find(
        (c) => c.courseCode.toLowerCase().includes(courseFilter.toLowerCase()),
      );
      courseId = course?.id;
    }

    const trends = await getGradeTrends(user.id, courseId);

    if (trends.length === 0) {
      await interaction.editReply({
        content: 'No grade trend data yet. Trends are recorded each time your grades sync — check back after a few sync cycles.',
      });
      return;
    }

    const embed = new EmbedBuilder()
      .setTitle('Grade Trends')
      .setColor(user.embedColor)
      .setDescription('Grade changes over time. More data points = more accurate trends.')
      .setTimestamp();

    for (const trend of trends) {
      const sparkline = renderSparkline(trend.points);
      const current = trend.currentScore !== null ? `${trend.currentScore.toFixed(1)}%` : 'N/A';
      const changeText = trend.change !== null
        ? ` (${trend.change >= 0 ? '+' : ''}${trend.change.toFixed(1)}%)`
        : '';
      const dataPoints = `${trend.points.length} snapshots`;

      embed.addFields({
        name: trend.courseCode,
        value: `\`${sparkline}\`\nCurrent: **${current}**${changeText}\n${dataPoints}`,
      });
    }

    // Course detail selector
    const components: ActionRowBuilder<StringSelectMenuBuilder>[] = [];
    if (trends.length > 1) {
      const select = new StringSelectMenuBuilder()
        .setCustomId('trend_detail')
        .setPlaceholder('View detailed trend for a course...')
        .addOptions(
          trends.slice(0, 25).map((t) =>
            new StringSelectMenuOptionBuilder()
              .setLabel(t.courseCode.substring(0, 100))
              .setDescription(t.courseName.substring(0, 100))
              .setValue(t.courseCode),
          ),
        );

      components.push(
        new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(select),
      );
    }

    const reply = await interaction.editReply({
      embeds: [embed],
      components,
    });

    if (components.length === 0) return;

    const collector = reply.createMessageComponentCollector({
      componentType: ComponentType.StringSelect,
      time: 300_000,
    });

    collector.on('collect', async (selectInteraction) => {
      const code = selectInteraction.values[0];
      const trend = trends.find((t) => t.courseCode === code);
      if (!trend) return;

      const detailEmbed = new EmbedBuilder()
        .setTitle(`Trend: ${trend.courseCode} — ${trend.courseName}`)
        .setColor(user.embedColor)
        .setTimestamp();

      // Show individual data points (last 15)
      const recentPoints = trend.points.slice(-15);
      const lines = recentPoints.map((p) => {
        const date = `<t:${Math.floor(p.date.getTime() / 1000)}:d>`;
        return `${date} — **${p.score.toFixed(1)}%** ${p.grade ?? ''}`;
      });

      detailEmbed.setDescription(lines.join('\n'));

      if (trend.change !== null) {
        const direction = trend.change >= 0 ? 'Up' : 'Down';
        detailEmbed.addFields({
          name: 'Overall Change',
          value: `${direction} **${Math.abs(trend.change).toFixed(1)}%** since first recorded`,
        });
      }

      await selectInteraction.update({
        embeds: [embed, detailEmbed],
      });
    });
  },
};

export default command;
