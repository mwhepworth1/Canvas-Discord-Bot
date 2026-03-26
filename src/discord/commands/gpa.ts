import {
  ActionRowBuilder,
  ChatInputCommandInteraction,
  ComponentType,
  EmbedBuilder,
  ModalBuilder,
  SlashCommandBuilder,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
  TextInputBuilder,
  TextInputStyle,
  ButtonBuilder,
  ButtonStyle,
} from 'discord.js';
import { prisma } from '../../database/client.js';
import {
  calculateGpa,
  simulateGpa,
  GRADE_OPTIONS,
  type GpaSummary,
} from '../../services/grade-analysis.js';
import type { Command } from '../types.js';

function buildGpaEmbed(summary: GpaSummary, simulated?: { courseCode: string; grade: string; gpa: number }): EmbedBuilder {
  const embed = new EmbedBuilder()
    .setTitle('GPA Calculator')
    .setTimestamp();

  if (summary.gpa !== null) {
    embed.setDescription(`**Current GPA: ${summary.gpa.toFixed(2)}** (${summary.coursesWithGrades} of ${summary.totalCourses} courses)`);
    embed.setColor(summary.gpa >= 3.5 ? 0x00cc00 : summary.gpa >= 2.5 ? 0xffaa00 : 0xff0000);
  } else {
    embed.setDescription('No graded courses found yet.');
    embed.setColor(0x888888);
  }

  for (const course of summary.courses) {
    const grade = course.letterGrade ?? 'N/A';
    const pts = course.gradePoints !== null ? ` (${course.gradePoints.toFixed(1)})` : '';
    const score = course.score !== null ? ` — ${course.score.toFixed(1)}%` : '';
    embed.addFields({
      name: course.courseCode,
      value: `${grade}${pts}${score}`,
      inline: true,
    });
  }

  if (simulated) {
    embed.addFields({
      name: '\u200b',
      value: `**What-if:** If you get a **${simulated.grade}** in ${simulated.courseCode}, your GPA would be **${simulated.gpa.toFixed(2)}**`,
    });
  }

  return embed;
}

const command: Command = {
  data: new SlashCommandBuilder()
    .setName('gpa')
    .setDescription('Calculate your current GPA with what-if simulation')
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

    const summary = await calculateGpa(user.id);

    if (summary.totalCourses === 0) {
      await interaction.editReply({
        content: 'No courses found. Your data may still be syncing.',
      });
      return;
    }

    const components: ActionRowBuilder<StringSelectMenuBuilder | ButtonBuilder>[] = [];

    if (summary.courses.length > 0) {
      const courseSelect = new StringSelectMenuBuilder()
        .setCustomId('gpa_whatif_course')
        .setPlaceholder('What-if: Select a course...')
        .addOptions(
          summary.courses.slice(0, 25).map((c) =>
            new StringSelectMenuOptionBuilder()
              .setLabel(c.courseCode.substring(0, 100))
              .setDescription(`Currently: ${c.letterGrade ?? 'N/A'}`)
              .setValue(c.courseCode),
          ),
        );

      components.push(
        new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(courseSelect),
      );
    }

    const reply = await interaction.editReply({
      embeds: [buildGpaEmbed(summary)],
      components,
    });

    if (components.length === 0) return;

    let selectedCourse: string | null = null;

    const collector = reply.createMessageComponentCollector({
      time: 300_000,
    });

    collector.on('collect', async (i) => {
      if (i.isStringSelectMenu() && i.customId === 'gpa_whatif_course') {
        selectedCourse = i.values[0];

        // Show grade selection
        const gradeSelect = new StringSelectMenuBuilder()
          .setCustomId('gpa_whatif_grade')
          .setPlaceholder(`What grade for ${selectedCourse}?`)
          .addOptions(
            GRADE_OPTIONS.map((g) =>
              new StringSelectMenuOptionBuilder()
                .setLabel(g)
                .setValue(g),
            ),
          );

        await i.update({
          embeds: [buildGpaEmbed(summary)],
          components: [
            components[0],
            new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(gradeSelect),
          ],
        });
      }

      if (i.isStringSelectMenu() && i.customId === 'gpa_whatif_grade' && selectedCourse) {
        const grade = i.values[0];
        const simGpa = simulateGpa(summary, selectedCourse, grade);

        if (simGpa !== null) {
          await i.update({
            embeds: [buildGpaEmbed(summary, { courseCode: selectedCourse, grade, gpa: simGpa })],
            components: [components[0]],
          });
        } else {
          await i.update({
            embeds: [buildGpaEmbed(summary)],
            components: [components[0]],
          });
        }
      }
    });
  },
};

export default command;
