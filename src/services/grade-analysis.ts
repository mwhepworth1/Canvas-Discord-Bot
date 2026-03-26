import { prisma } from '../database/client.js';

/** Standard 4.0 GPA scale mapping. */
const GRADE_POINTS: Record<string, number> = {
  'A+': 4.0, 'A': 4.0, 'A-': 3.7,
  'B+': 3.3, 'B': 3.0, 'B-': 2.7,
  'C+': 2.3, 'C': 2.0, 'C-': 1.7,
  'D+': 1.3, 'D': 1.0, 'D-': 0.7,
  'F': 0.0, 'E': 0.0,
};

export interface CourseGpa {
  courseCode: string;
  courseName: string;
  letterGrade: string | null;
  gradePoints: number | null;
  score: number | null;
}

export interface GpaSummary {
  courses: CourseGpa[];
  gpa: number | null;
  coursesWithGrades: number;
  totalCourses: number;
}

/** Calculate current GPA from a user's courses. */
export async function calculateGpa(userId: string): Promise<GpaSummary> {
  const courses = await prisma.course.findMany({
    where: { userId },
    orderBy: { name: 'asc' },
  });

  const courseGpas: CourseGpa[] = courses.map((c) => ({
    courseCode: c.courseCode,
    courseName: c.name,
    letterGrade: c.currentGrade,
    gradePoints: c.currentGrade ? (GRADE_POINTS[c.currentGrade.toUpperCase()] ?? null) : null,
    score: c.currentScore,
  }));

  const withGrades = courseGpas.filter((c) => c.gradePoints !== null);
  const gpa =
    withGrades.length > 0
      ? withGrades.reduce((sum, c) => sum + c.gradePoints!, 0) / withGrades.length
      : null;

  return {
    courses: courseGpas,
    gpa,
    coursesWithGrades: withGrades.length,
    totalCourses: courses.length,
  };
}

/** Simulate GPA if a specific course had a different grade. */
export function simulateGpa(
  current: GpaSummary,
  courseCode: string,
  hypotheticalGrade: string,
): number | null {
  const hypoPoints = GRADE_POINTS[hypotheticalGrade.toUpperCase()];
  if (hypoPoints === undefined) return null;

  const adjusted = current.courses.map((c) => {
    if (c.courseCode === courseCode) {
      return { ...c, gradePoints: hypoPoints };
    }
    return c;
  });

  const withGrades = adjusted.filter((c) => c.gradePoints !== null);
  if (withGrades.length === 0) return null;

  return withGrades.reduce((sum, c) => sum + c.gradePoints!, 0) / withGrades.length;
}

/** Letter grade options for what-if select menus. */
export const GRADE_OPTIONS = Object.keys(GRADE_POINTS);

export interface TrendPoint {
  date: Date;
  score: number;
  grade: string | null;
}

export interface CourseTrend {
  courseCode: string;
  courseName: string;
  points: TrendPoint[];
  currentScore: number | null;
  change: number | null; // Difference from first to last snapshot
}

/** Get grade trend data for a user's courses. */
export async function getGradeTrends(
  userId: string,
  courseId?: string,
): Promise<CourseTrend[]> {
  const where = courseId
    ? { userId, courseId }
    : { userId };

  const snapshots = await prisma.gradeSnapshot.findMany({
    where,
    include: { course: true },
    orderBy: { capturedAt: 'asc' },
  });

  // Group by course
  const byCourse = new Map<string, { course: typeof snapshots[0]['course']; points: TrendPoint[] }>();
  for (const s of snapshots) {
    if (!byCourse.has(s.courseId)) {
      byCourse.set(s.courseId, { course: s.course, points: [] });
    }
    byCourse.get(s.courseId)!.points.push({
      date: s.capturedAt,
      score: s.score,
      grade: s.grade,
    });
  }

  const trends: CourseTrend[] = [];
  for (const [, { course, points }] of byCourse) {
    const change =
      points.length >= 2
        ? points[points.length - 1].score - points[0].score
        : null;

    trends.push({
      courseCode: course.courseCode,
      courseName: course.name,
      points,
      currentScore: course.currentScore,
      change,
    });
  }

  return trends;
}

/** Render a sparkline-style ASCII chart for a trend. Max width 20 chars. */
export function renderSparkline(points: TrendPoint[], width = 20): string {
  if (points.length === 0) return 'No data';
  if (points.length === 1) return `${points[0].score.toFixed(1)}%`;

  const scores = points.map((p) => p.score);
  const min = Math.min(...scores);
  const max = Math.max(...scores);
  const range = max - min || 1;

  const blocks = ['▁', '▂', '▃', '▄', '▅', '▆', '▇', '█'];

  // Sample points to fit width
  const step = Math.max(1, Math.floor(points.length / width));
  const sampled = points.filter((_, i) => i % step === 0);

  return sampled
    .map((p) => {
      const normalized = (p.score - min) / range;
      const idx = Math.min(Math.floor(normalized * (blocks.length - 1)), blocks.length - 1);
      return blocks[idx];
    })
    .join('');
}
