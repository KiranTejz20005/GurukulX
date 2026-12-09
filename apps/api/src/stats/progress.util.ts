import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

/** Published/unpublished lesson totals per course in one workspace (single grouped query). */
export async function lessonTotalsByCourse(
  prisma: PrismaService,
  workspaceId: string,
  courseIds?: string[],
): Promise<Map<string, number>> {
  const rows = await prisma.$queryRaw<
    { courseId: string; n: number }[]
  >(Prisma.sql`
    SELECT m."courseId" AS "courseId", count(l.id)::int AS n
    FROM "Lesson" l JOIN "Module" m ON m.id = l."moduleId" JOIN "Course" c ON c.id = m."courseId"
    WHERE c."workspaceId" = ${workspaceId}
    ${courseIds ? Prisma.sql`AND c.id IN (${Prisma.join(courseIds.length ? courseIds : [''])})` : Prisma.empty}
    GROUP BY m."courseId"`);
  return new Map(rows.map((r) => [r.courseId, r.n]));
}

/** Completed lessons per (course,user) for users enrolled in the course. Key: `${courseId}:${userId}`. */
export async function completedLessonsByEnrollment(
  prisma: PrismaService,
  workspaceId: string,
  courseIds?: string[],
): Promise<Map<string, number>> {
  const rows = await prisma.$queryRaw<
    { courseId: string; userId: string; n: number }[]
  >(Prisma.sql`
    SELECT m."courseId" AS "courseId", p."userId" AS "userId", count(*)::int AS n
    FROM "Progress" p
    JOIN "Lesson" l ON l.id = p."lessonId"
    JOIN "Module" m ON m.id = l."moduleId"
    JOIN "Course" c ON c.id = m."courseId"
    JOIN "Enrollment" e ON e."courseId" = c.id AND e."userId" = p."userId"
    WHERE p.completed = true AND c."workspaceId" = ${workspaceId}
    ${courseIds ? Prisma.sql`AND c.id IN (${Prisma.join(courseIds.length ? courseIds : [''])})` : Prisma.empty}
    GROUP BY m."courseId", p."userId"`);
  return new Map(rows.map((r) => [`${r.courseId}:${r.userId}`, r.n]));
}
