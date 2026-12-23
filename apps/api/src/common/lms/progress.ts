import type { Tx } from '../../jobs/jobs.service';

/** Whole percent; 100 only when everything is done, so rounding can never complete a course early. */
export function percent(done: number, total: number): number {
  if (total <= 0) return 0;
  if (done >= total) return 100;
  return Math.min(99, Math.round((done / total) * 100));
}

/**
 * Takes the row lock that serialises everything affecting one learner's progress in one course. Call it first
 * in the transaction: two lessons finished at the same moment then see each other's result.
 */
export async function lockEnrollment(tx: Tx, userId: string, courseId: string) {
  await tx.$queryRaw`
    SELECT "id" FROM "Enrollment"
    WHERE "userId" = ${userId} AND "courseId" = ${courseId} FOR UPDATE`;
}

/**
 * Recomputes progress for everyone still working on a course after its published lessons changed. It never
 * completes a course: an editor hiding a lesson for a moment must not hand out certificates. A learner who
 * ends up at 100% finishes explicitly (see EnrollmentsService.claimCertificate).
 */
export async function syncCourseProgress(tx: Tx, courseId: string) {
  // Lock first, compute second: the second statement then sees completions that were in flight.
  await tx.$queryRaw`
    SELECT "id" FROM "Enrollment"
    WHERE "courseId" = ${courseId} AND "completedAt" IS NULL
    ORDER BY "id" FOR UPDATE`;
  await tx.$executeRaw`
    WITH lessons AS (
      SELECT l."id" FROM "Lesson" l
      JOIN "Module" m ON m."id" = l."moduleId"
      WHERE m."courseId" = ${courseId} AND l."isPublished"
    ), counted AS (
      SELECT e."id",
             (SELECT COUNT(*) FROM lessons) AS total,
             (SELECT COUNT(*) FROM "Progress" p
              WHERE p."userId" = e."userId" AND p."completed"
                AND p."lessonId" IN (SELECT "id" FROM lessons)) AS done
      FROM "Enrollment" e
      WHERE e."courseId" = ${courseId} AND e."completedAt" IS NULL
    )
    UPDATE "Enrollment" e
    SET "progress" = CASE
      WHEN c.total = 0 THEN 0
      WHEN c.done >= c.total THEN 100
      ELSE LEAST(99, ROUND(c.done * 100.0 / c.total))
    END
    FROM counted c
    WHERE c."id" = e."id"`;
}
