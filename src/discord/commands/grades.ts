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
import type { Command } from '../types.js';

const command: Command = {
  data: new SlashCommandBuilder()
    .setName('grades')
    .setDescription('View your current course grades')
    .setDMPermission(true),

  async execute(interaction: ChatInputCommandInteraction) {
    await interaction.deferReply({ ephemeral: true });

    const user = await prisma.user.findUnique({
      where: { discordId: interaction.user.id },
      include: {
        courses: {
          orderBy: { name: 'asc' },
          include: {
            assignments: {
              where: { status: 'GRADED' },
              orderBy: { updatedAt: 'desc' },
              take: 5,
            },
          },
        },
      },
    });

    if (!user?.canvasApiKey) {
      await interaction.editReply({
        content: 'You haven\'t set up Canvas yet. Use `/setup` to get started.',
      });
      return;
    }

    if (user.courses.length === 0) {
      await interaction.editReply({
        content: 'No courses found. Your data may still be syncing — try again in a few minutes.',
      });
      return;
    }

    const embed = new EmbedBuilder()
      .setTitle('Your Grades')
      .setColor(user.embedColor)
      .setTimestamp();

    for (const course of user.courses) {
      const score = course.currentScore !== null
        ? `${course.currentScore.toFixed(1)}%`
        : 'N/A';
      const grade = course.currentGrade ?? '';
      const display = grade ? `${grade} (${score})` : score;
      embed.addFields({ name: course.courseCode, value: display, inline: true });
    }

    // Add course detail select menu if there are courses
    const components: ActionRowBuilder<StringSelectMenuBuilder>[] = [];
    if (user.courses.length > 0) {
      const select = new StringSelectMenuBuilder()
        .setCustomId('grade_course_detail')
        .setPlaceholder('Select a course for details...')
        .addOptions(
          user.courses.slice(0, 25).map((c) =>
            new StringSelectMenuOptionBuilder()
              .setLabel(c.courseCode.substring(0, 100))
              .setDescription(c.name.substring(0, 100))
              .setValue(c.id),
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
      const courseId = selectInteraction.values[0];
      const course = user.courses.find((c) => c.id === courseId);
      if (!course) return;

      const detailEmbed = new EmbedBuilder()
        .setTitle(`${course.courseCode} — ${course.name}`)
        .setColor(user.embedColor)
        .setTimestamp();

      const score = course.currentScore !== null
        ? `${course.currentScore.toFixed(1)}%`
        : 'N/A';
      detailEmbed.setDescription(
        `**Current Grade:** ${course.currentGrade ?? 'N/A'} (${score})`,
      );

      if (course.assignments.length > 0) {
        const assignmentLines = course.assignments.map((a) => {
          const aScore = a.score !== null && a.pointsPossible !== null
            ? `${a.score}/${a.pointsPossible}`
            : 'N/A';
          return `• **${a.name}** — ${aScore}`;
        });
        detailEmbed.addFields({
          name: 'Recent Graded Assignments',
          value: assignmentLines.join('\n').substring(0, 1024),
        });
      }

      await selectInteraction.update({ embeds: [embed, detailEmbed] });
    });
  },
};

export default command;
