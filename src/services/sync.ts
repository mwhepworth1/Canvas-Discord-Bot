import { prisma } from '../database/client.js';
import { CanvasClient } from '../canvas/client.js';
import { decryptApiKey } from './encryption.js';
import { createChildLogger } from '../utils/logger.js';
import type { AssignmentStatus } from '@prisma/client';

const logger = createChildLogger('sync');

/**
 * Sync all Canvas data for a single user.
 * Called by the scheduler for each active user.
 */
export async function syncUser(userId: string): Promise<void> {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user || !user.canvasUrl || !user.canvasApiKey) return;

  const apiKey = decryptApiKey({
    canvasApiKey: user.canvasApiKey,
    canvasApiKeyIv: user.canvasApiKeyIv,
    canvasApiKeyTag: user.canvasApiKeyTag,
  });

  if (!apiKey) {
    logger.warn({ userId }, 'Could not decrypt API key, skipping sync');
    return;
  }

  const client = new CanvasClient({ baseUrl: user.canvasUrl, accessToken: apiKey });

  try {
    const courses = await client.getCourses();

    for (const canvasCourse of courses) {
      // Find student enrollment for grades
      const enrollment = canvasCourse.enrollments?.find(
        (e) => e.type === 'student' || e.role === 'StudentEnrollment',
      );

      // Upsert the course
      const course = await prisma.course.upsert({
        where: {
          canvasCourseId_userId: {
            canvasCourseId: canvasCourse.id,
            userId: user.id,
          },
        },
        update: {
          name: canvasCourse.name,
          courseCode: canvasCourse.course_code,
          currentScore: enrollment?.computed_current_score ?? null,
          currentGrade: enrollment?.computed_current_grade ?? null,
          lastSyncedAt: new Date(),
        },
        create: {
          canvasCourseId: canvasCourse.id,
          userId: user.id,
          name: canvasCourse.name,
          courseCode: canvasCourse.course_code,
          currentScore: enrollment?.computed_current_score ?? null,
          currentGrade: enrollment?.computed_current_grade ?? null,
          lastSyncedAt: new Date(),
        },
      });

      // Capture grade snapshot if score changed
      if (enrollment?.computed_current_score !== null && enrollment?.computed_current_score !== undefined) {
        const lastSnapshot = await prisma.gradeSnapshot.findFirst({
          where: { userId: user.id, courseId: course.id },
          orderBy: { capturedAt: 'desc' },
        });

        if (!lastSnapshot || lastSnapshot.score !== enrollment.computed_current_score) {
          await prisma.gradeSnapshot.create({
            data: {
              userId: user.id,
              courseId: course.id,
              score: enrollment.computed_current_score,
              grade: enrollment.computed_current_grade,
            },
          });
        }
      }

      // Fetch and sync assignments
      try {
        const assignments = await client.getAssignments(canvasCourse.id);
        const now = new Date();

        for (const a of assignments) {
          const submission = a.submission;
          let status: AssignmentStatus = 'UPCOMING';

          if (submission?.workflow_state === 'graded' && submission.score !== null) {
            status = 'GRADED';
          } else if (submission?.submitted_at) {
            status = 'SUBMITTED';
          } else if (submission?.missing) {
            status = 'MISSING';
          } else if (a.due_at && new Date(a.due_at) < now && !submission?.submitted_at) {
            status = 'MISSING';
          } else if (a.due_at && new Date(a.due_at) >= now) {
            status = 'UPCOMING';
          }

          await prisma.assignment.upsert({
            where: {
              canvasAssignmentId_courseId: {
                canvasAssignmentId: a.id,
                courseId: course.id,
              },
            },
            update: {
              name: a.name,
              htmlUrl: a.html_url,
              dueAt: a.due_at ? new Date(a.due_at) : null,
              submittedAt: submission?.submitted_at
                ? new Date(submission.submitted_at)
                : null,
              score: submission?.score ?? null,
              pointsPossible: a.points_possible,
              status,
            },
            create: {
              canvasAssignmentId: a.id,
              courseId: course.id,
              name: a.name,
              htmlUrl: a.html_url,
              dueAt: a.due_at ? new Date(a.due_at) : null,
              submittedAt: submission?.submitted_at
                ? new Date(submission.submitted_at)
                : null,
              score: submission?.score ?? null,
              pointsPossible: a.points_possible,
              status,
            },
          });
        }
      } catch (err) {
        logger.error(
          { error: err, courseId: canvasCourse.id },
          'Failed to sync assignments for course',
        );
        // Continue with other courses
      }
    }

    await prisma.user.update({
      where: { id: userId },
      data: { lastSyncedAt: new Date() },
    });

    logger.info({ userId }, 'Sync completed');
  } catch (error) {
    logger.error({ error, userId }, 'Sync failed for user');
  }
}

/**
 * Sync all active users (not DND, has API key).
 */
export async function syncAllUsers(): Promise<void> {
  const users = await prisma.user.findMany({
    where: {
      canvasApiKey: { not: null },
      canvasUrl: { not: null },
      dnd: false,
    },
    select: { id: true },
  });

  logger.info({ userCount: users.length }, 'Starting sync for all active users');

  // Run syncs concurrently with a concurrency limit
  const CONCURRENCY = 5;
  for (let i = 0; i < users.length; i += CONCURRENCY) {
    const batch = users.slice(i, i + CONCURRENCY);
    await Promise.allSettled(batch.map((u) => syncUser(u.id)));
  }

  logger.info('All user syncs completed');
}
