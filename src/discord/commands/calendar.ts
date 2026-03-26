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

type ViewMode = 'week' | 'month';

function getWeekBounds(offset: number): { start: Date; end: Date; label: string } {
  const now = new Date();
  const dayOfWeek = now.getDay(); // 0 = Sunday
  const start = new Date(now);
  start.setDate(now.getDate() - dayOfWeek + offset * 7);
  start.setHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setDate(start.getDate() + 7);

  const label = offset === 0
    ? 'This Week'
    : offset === 1
      ? 'Next Week'
      : offset === -1
        ? 'Last Week'
        : `Week of ${start.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`;

  return { start, end, label };
}

function getMonthBounds(offset: number): { start: Date; end: Date; label: string } {
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth() + offset, 1);
  const end = new Date(now.getFullYear(), now.getMonth() + offset + 1, 0, 23, 59, 59);

  const label = start.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  return { start, end, label };
}

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const command: Command = {
  data: new SlashCommandBuilder()
    .setName('calendar')
    .setDescription('View assignments in a calendar layout')
    .setDMPermission(true)
    .addStringOption((opt) =>
      opt
        .setName('view')
        .setDescription('Calendar view mode')
        .setRequired(false)
        .addChoices(
          { name: 'Week', value: 'week' },
          { name: 'Month', value: 'month' },
        ),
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

    const viewMode: ViewMode = (interaction.options.getString('view') as ViewMode) ?? 'week';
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

    let offset = 0;

    async function buildCalendarEmbed(currentOffset: number): Promise<EmbedBuilder> {
      const bounds = viewMode === 'week'
        ? getWeekBounds(currentOffset)
        : getMonthBounds(currentOffset);

      const assignments = await prisma.assignment.findMany({
        where: {
          course: {
            userId: user!.id,
            ...(courseFilter ? { courseCode: { contains: courseFilter, mode: 'insensitive' as const } } : {}),
          },
          dueAt: { gte: bounds.start, lte: bounds.end },
        },
        include: { course: true },
        orderBy: { dueAt: 'asc' },
      });

      const embed = new EmbedBuilder()
        .setTitle(`Assignment Calendar — ${bounds.label}`)
        .setColor(user!.embedColor)
        .setTimestamp();

      if (assignments.length === 0) {
        embed.setDescription('No assignments due in this period.');
        return embed;
      }

      if (viewMode === 'week') {
        // Group by day of week
        const byDay = new Map<number, typeof assignments>();
        for (const a of assignments) {
          if (!a.dueAt) continue;
          const day = a.dueAt.getDay();
          if (!byDay.has(day)) byDay.set(day, []);
          byDay.get(day)!.push(a);
        }

        for (let d = 0; d < 7; d++) {
          const dayAssignments = byDay.get(d);
          if (!dayAssignments || dayAssignments.length === 0) continue;

          const dayDate = new Date(bounds.start);
          dayDate.setDate(bounds.start.getDate() + d);

          const lines = dayAssignments.map((a) => {
            const time = a.dueAt
              ? a.dueAt.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
              : '';
            const status = a.status === 'SUBMITTED' ? ' ✓' : a.status === 'MISSING' ? ' ✗' : '';
            return `• **${a.course.courseCode}** ${a.name} ${time}${status}`;
          });

          embed.addFields({
            name: `${DAY_NAMES[d]} ${dayDate.getMonth() + 1}/${dayDate.getDate()}`,
            value: lines.join('\n').substring(0, 1024),
          });
        }
      } else {
        // Month: group by week
        const byWeek = new Map<number, typeof assignments>();
        for (const a of assignments) {
          if (!a.dueAt) continue;
          const weekOfMonth = Math.floor((a.dueAt.getDate() - 1) / 7);
          if (!byWeek.has(weekOfMonth)) byWeek.set(weekOfMonth, []);
          byWeek.get(weekOfMonth)!.push(a);
        }

        for (const [weekNum, weekAssignments] of [...byWeek.entries()].sort((a, b) => a[0] - b[0])) {
          const weekStart = weekNum * 7 + 1;
          const weekEnd = Math.min(weekStart + 6, bounds.end.getDate());

          const lines = weekAssignments.map((a) => {
            const date = a.dueAt ? `${a.dueAt.getMonth() + 1}/${a.dueAt.getDate()}` : '';
            const status = a.status === 'SUBMITTED' ? ' ✓' : a.status === 'MISSING' ? ' ✗' : '';
            return `• ${date} **${a.course.courseCode}** ${a.name}${status}`;
          });

          embed.addFields({
            name: `Week ${weekNum + 1} (${weekStart}–${weekEnd})`,
            value: lines.join('\n').substring(0, 1024),
          });
        }
      }

      embed.setFooter({
        text: `${assignments.length} assignment${assignments.length === 1 ? '' : 's'} • ${viewMode === 'week' ? 'Weekly' : 'Monthly'} view`,
      });

      return embed;
    }

    function buildNavButtons(currentOffset: number): ActionRowBuilder<ButtonBuilder> {
      const bounds = viewMode === 'week'
        ? getWeekBounds(currentOffset)
        : getMonthBounds(currentOffset);

      return new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
          .setCustomId('cal_prev')
          .setLabel(`← Previous ${viewMode === 'week' ? 'Week' : 'Month'}`)
          .setStyle(ButtonStyle.Secondary),
        new ButtonBuilder()
          .setCustomId('cal_today')
          .setLabel('Today')
          .setStyle(ButtonStyle.Primary)
          .setDisabled(currentOffset === 0),
        new ButtonBuilder()
          .setCustomId('cal_next')
          .setLabel(`Next ${viewMode === 'week' ? 'Week' : 'Month'} →`)
          .setStyle(ButtonStyle.Secondary),
      );
    }

    const reply = await interaction.editReply({
      embeds: [await buildCalendarEmbed(0)],
      components: [buildNavButtons(0)],
    });

    const collector = reply.createMessageComponentCollector({
      componentType: ComponentType.Button,
      time: 300_000,
    });

    collector.on('collect', async (btn) => {
      if (btn.customId === 'cal_prev') offset--;
      if (btn.customId === 'cal_next') offset++;
      if (btn.customId === 'cal_today') offset = 0;

      await btn.update({
        embeds: [await buildCalendarEmbed(offset)],
        components: [buildNavButtons(offset)],
      });
    });
  },
};

export default command;
