import {
  ChatInputCommandInteraction,
  EmbedBuilder,
  SlashCommandBuilder,
} from 'discord.js';
import { prisma } from '../../database/client.js';
import type { Command } from '../types.js';

const command: Command = {
  data: new SlashCommandBuilder()
    .setName('missing')
    .setDescription('View missing and unsubmitted assignments')
    .setDMPermission(true),

  async execute(interaction: ChatInputCommandInteraction) {
    await interaction.deferReply({ ephemeral: true });

    const user = await prisma.user.findUnique({
      where: { discordId: interaction.user.id },
    });

    if (!user?.canvasApiKey) {
      await interaction.editReply({
        content: 'You haven\'t set up Canvas yet. Use `/setup` to get started.',
      });
      return;
    }

    const assignments = await prisma.assignment.findMany({
      where: {
        course: { userId: user.id },
        status: 'MISSING',
      },
      include: { course: true },
      orderBy: { dueAt: 'asc' },
    });

    if (assignments.length === 0) {
      await interaction.editReply({
        content: 'No missing assignments. You\'re all caught up!',
      });
      return;
    }

    const embed = new EmbedBuilder()
      .setTitle('Missing Assignments')
      .setColor(0xff0000)
      .setDescription(`You have **${assignments.length}** missing assignment${assignments.length === 1 ? '' : 's'}.`)
      .setTimestamp();

    // Group by course
    const byCourse = new Map<string, typeof assignments>();
    for (const a of assignments) {
      const key = a.course.courseCode;
      if (!byCourse.has(key)) byCourse.set(key, []);
      byCourse.get(key)!.push(a);
    }

    for (const [courseCode, courseAssignments] of byCourse) {
      const lines = courseAssignments.map((a) => {
        const due = a.dueAt
          ? `due <t:${Math.floor(a.dueAt.getTime() / 1000)}:R>`
          : 'no due date';
        const link = user.showLinks && a.htmlUrl ? ` — [Link](${a.htmlUrl})` : '';
        const pts = a.pointsPossible !== null ? ` (${a.pointsPossible} pts)` : '';
        return `• ${a.name}${pts} — ${due}${link}`;
      });

      embed.addFields({
        name: courseCode,
        value: lines.join('\n').substring(0, 1024),
      });
    }

    await interaction.editReply({ embeds: [embed] });
  },
};

export default command;
