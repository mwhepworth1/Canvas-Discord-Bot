import { Client } from 'discord.js';
import { prisma } from '../database/client.js';
import { createChildLogger } from '../utils/logger.js';

const logger = createChildLogger('notifications');

/**
 * Generate reminder records for upcoming assignments based on user preferences.
 * Called after each sync cycle.
 */
export async function generateReminders(): Promise<void> {
  const users = await prisma.user.findMany({
    where: {
      remindersEnabled: true,
      dnd: false,
      canvasApiKey: { not: null },
    },
    select: { id: true, reminderOffsets: true },
  });

  for (const user of users) {
    const upcomingAssignments = await prisma.assignment.findMany({
      where: {
        course: { userId: user.id },
        status: 'UPCOMING',
        dueAt: { not: null },
      },
      include: { course: true },
    });

    for (const assignment of upcomingAssignments) {
      if (!assignment.dueAt) continue;

      for (const offsetMinutes of user.reminderOffsets) {
        const remindAt = new Date(
          assignment.dueAt.getTime() - offsetMinutes * 60 * 1000,
        );

        // Don't create reminders in the past
        if (remindAt <= new Date()) continue;

        // Check if this reminder already exists
        const existing = await prisma.reminder.findFirst({
          where: {
            userId: user.id,
            assignmentName: assignment.name,
            courseCode: assignment.course.courseCode,
            remindAt,
          },
        });

        if (!existing) {
          await prisma.reminder.create({
            data: {
              userId: user.id,
              assignmentName: assignment.name,
              courseCode: assignment.course.courseCode,
              dueAt: assignment.dueAt,
              remindAt,
            },
          });
        }
      }
    }
  }

  logger.debug('Reminder generation complete');
}

/**
 * Send due reminders via Discord DM.
 * Should be called every minute by the cron scheduler.
 */
export async function sendDueReminders(discordClient: Client): Promise<void> {
  const now = new Date();

  const dueReminders = await prisma.reminder.findMany({
    where: {
      sent: false,
      remindAt: { lte: now },
    },
    include: {
      user: { select: { discordId: true, embedColor: true, dnd: true } },
    },
  });

  for (const reminder of dueReminders) {
    // Skip if user enabled DND after reminder was created
    if (reminder.user.dnd) {
      await prisma.reminder.update({
        where: { id: reminder.id },
        data: { sent: true },
      });
      continue;
    }

    try {
      const discordUser = await discordClient.users.fetch(reminder.user.discordId);
      const timeUntilDue = reminder.dueAt.getTime() - now.getTime();
      const hoursLeft = Math.round(timeUntilDue / (60 * 60 * 1000));
      const timeText =
        hoursLeft >= 1
          ? `${hoursLeft} hour${hoursLeft === 1 ? '' : 's'}`
          : `${Math.round(timeUntilDue / (60 * 1000))} minutes`;

      await discordUser.send({
        embeds: [
          {
            title: 'Assignment Reminder',
            description: `**${reminder.assignmentName}** in ${reminder.courseCode} is due in ~${timeText}.`,
            color: reminder.user.embedColor,
            timestamp: reminder.dueAt.toISOString(),
            footer: { text: 'Due at' },
          },
        ],
      });

      await prisma.reminder.update({
        where: { id: reminder.id },
        data: { sent: true },
      });

      logger.debug(
        { userId: reminder.userId, assignment: reminder.assignmentName },
        'Reminder sent',
      );
    } catch (error) {
      logger.warn(
        { error, userId: reminder.userId },
        'Failed to send reminder DM (user may have DMs disabled)',
      );

      // Mark as sent to avoid retrying endlessly
      await prisma.reminder.update({
        where: { id: reminder.id },
        data: { sent: true },
      });
    }
  }
}

/**
 * Detect newly graded assignments and notify users.
 * Called after sync completes.
 */
export async function notifyGradeChanges(discordClient: Client): Promise<void> {
  // Find assignments that were graded in the last sync cycle (recently updated, status GRADED)
  const recentlyGraded = await prisma.assignment.findMany({
    where: {
      status: 'GRADED',
      updatedAt: { gte: new Date(Date.now() - 10 * 60 * 1000) }, // last 10 min
    },
    include: {
      course: {
        include: {
          user: {
            select: {
              discordId: true,
              embedColor: true,
              dnd: true,
              showGrades: true,
            },
          },
        },
      },
    },
  });

  for (const assignment of recentlyGraded) {
    const user = assignment.course.user;
    if (user.dnd || !user.showGrades) continue;

    try {
      const discordUser = await discordClient.users.fetch(user.discordId);

      const scoreText =
        assignment.score !== null && assignment.pointsPossible !== null
          ? `**${assignment.score}/${assignment.pointsPossible}** (${((assignment.score / assignment.pointsPossible) * 100).toFixed(1)}%)`
          : 'Score available';

      await discordUser.send({
        embeds: [
          {
            title: 'Grade Posted',
            description: `**${assignment.name}** in ${assignment.course.courseCode} has been graded.\n\n${scoreText}`,
            color: user.embedColor,
            timestamp: new Date().toISOString(),
            url: assignment.htmlUrl ?? undefined,
          },
        ],
      });
    } catch (error) {
      logger.debug(
        { error, discordId: user.discordId },
        'Could not send grade notification',
      );
    }
  }
}
