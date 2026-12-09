import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { ComplianceService } from '../compliance/compliance.service';
import { complianceRate } from '../compliance/compliance.logic';
import {
  completedLessonsByEnrollment,
  lessonTotalsByCourse,
} from './progress.util';

type DayCount = { d: string; n: number };
const dayKey = (d: Date) => d.toISOString().slice(0, 10);

@Injectable()
export class StatsService {
  constructor(
    private prisma: PrismaService,
    private compliance: ComplianceService,
  ) {}

  /** Daily counts for the last `days` UTC days (inclusive of today); aggregated in the database. */
  private async dailyCounts(
    table: 'Enrollment' | 'Progress' | 'QuizAttempt',
    workspaceId: string,
    days: number,
  ): Promise<Map<string, number>> {
    const since = Prisma.sql`(now() at time zone 'utc')::date - ${days - 1}::int`;
    let rows: DayCount[];
    if (table === 'Enrollment') {
      rows = await this.prisma.$queryRaw<DayCount[]>(Prisma.sql`
        SELECT to_char(e."enrolledAt", 'YYYY-MM-DD') AS d, count(*)::int AS n
        FROM "Enrollment" e JOIN "Course" c ON c.id = e."courseId"
        WHERE c."workspaceId" = ${workspaceId} AND e."enrolledAt" >= ${since} GROUP BY 1`);
    } else if (table === 'Progress') {
      rows = await this.prisma.$queryRaw<DayCount[]>(Prisma.sql`
        SELECT to_char(p."completedAt", 'YYYY-MM-DD') AS d, count(*)::int AS n
        FROM "Progress" p JOIN "Lesson" l ON l.id = p."lessonId" JOIN "Module" m ON m.id = l."moduleId" JOIN "Course" c ON c.id = m."courseId"
        WHERE c."workspaceId" = ${workspaceId} AND p.completed = true AND p."completedAt" >= ${since} GROUP BY 1`);
    } else {
      rows = await this.prisma.$queryRaw<DayCount[]>(Prisma.sql`
        SELECT to_char(a."createdAt", 'YYYY-MM-DD') AS d, count(*)::int AS n
        FROM "QuizAttempt" a JOIN "Quiz" q ON q.id = a."quizId" JOIN "Lesson" l ON l.id = q."lessonId" JOIN "Module" m ON m.id = l."moduleId" JOIN "Course" c ON c.id = m."courseId"
        WHERE c."workspaceId" = ${workspaceId} AND a."createdAt" >= ${since} GROUP BY 1`);
    }
    return new Map(rows.map((r) => [r.d, r.n]));
  }

  async getAnalytics(workspaceId: string) {
    const lessonScope = { module: { course: { workspaceId } } };
    const quizScope = { quiz: { lesson: lessonScope } };
    const weekAgo = new Date(Date.now() - 7 * 86_400_000);

    const [
      courses,
      publishedCourses,
      students,
      totalEnrollments,
      totalLessons,
      totalCompletedLessons,
      quizAgg,
      passedQuizzes,
      totalSubmissions,
      activeProgress,
      activeQuiz,
      activeEnroll,
      lessonTotals,
      completedByEnr,
      enrollmentPairs,
      enrollTl,
      completeTl,
      quizTl,
      recentEnrollments,
      recentQuiz,
      recentSubs,
    ] = await Promise.all([
      this.prisma.course.findMany({
        where: { workspaceId },
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          title: true,
          description: true,
          published: true,
          createdAt: true,
          instructor: { select: { name: true, email: true } },
          _count: { select: { modules: true, enrollments: true } },
        },
      }),
      this.prisma.course.count({ where: { workspaceId, published: true } }),
      this.prisma.workspaceMember.count({
        where: { workspaceId, role: 'STUDENT' },
      }),
      this.prisma.enrollment.count({ where: { course: { workspaceId } } }),
      this.prisma.lesson.count({ where: lessonScope }),
      this.prisma.progress.count({
        where: { completed: true, lesson: lessonScope },
      }),
      this.prisma.quizAttempt.aggregate({
        where: quizScope,
        _avg: { score: true },
        _count: { _all: true },
      }),
      this.prisma.quizAttempt.count({ where: { ...quizScope, passed: true } }),
      this.prisma.submission.count({
        where: { assignment: { lesson: lessonScope } },
      }),
      this.prisma.progress.findMany({
        where: { completedAt: { gte: weekAgo }, lesson: lessonScope },
        distinct: ['userId'],
        select: { userId: true },
      }),
      this.prisma.quizAttempt.findMany({
        where: { createdAt: { gte: weekAgo }, ...quizScope },
        distinct: ['userId'],
        select: { userId: true },
      }),
      this.prisma.enrollment.findMany({
        where: { enrolledAt: { gte: weekAgo }, course: { workspaceId } },
        distinct: ['userId'],
        select: { userId: true },
      }),
      lessonTotalsByCourse(this.prisma, workspaceId),
      completedLessonsByEnrollment(this.prisma, workspaceId),
      this.prisma.enrollment.findMany({
        where: { course: { workspaceId } },
        select: { courseId: true, userId: true },
      }),
      this.dailyCounts('Enrollment', workspaceId, 7),
      this.dailyCounts('Progress', workspaceId, 7),
      this.dailyCounts('QuizAttempt', workspaceId, 7),
      this.prisma.enrollment.findMany({
        where: { course: { workspaceId } },
        orderBy: { enrolledAt: 'desc' },
        take: 5,
        select: {
          id: true,
          enrolledAt: true,
          user: { select: { name: true, email: true } },
          course: { select: { title: true } },
        },
      }),
      this.prisma.quizAttempt.findMany({
        where: quizScope,
        orderBy: { createdAt: 'desc' },
        take: 5,
        select: {
          id: true,
          score: true,
          passed: true,
          createdAt: true,
          user: { select: { name: true, email: true } },
          quiz: {
            select: {
              lesson: {
                select: {
                  module: { select: { course: { select: { title: true } } } },
                },
              },
            },
          },
        },
      }),
      this.prisma.submission.findMany({
        where: { assignment: { lesson: lessonScope } },
        orderBy: { submittedAt: 'desc' },
        take: 5,
        select: {
          id: true,
          submittedAt: true,
          user: { select: { name: true, email: true } },
          assignment: {
            select: {
              lesson: {
                select: {
                  module: { select: { course: { select: { title: true } } } },
                },
              },
            },
          },
        },
      }),
    ]);

    // Per-course: average of each enrolled learner's completed-lesson percentage.
    const perCourse = new Map<
      string,
      { full: number; partial: number; sum: number }
    >();
    for (const e of enrollmentPairs) {
      const total = lessonTotals.get(e.courseId) ?? 0;
      const acc = perCourse.get(e.courseId) ?? { full: 0, partial: 0, sum: 0 };
      if (total > 0) {
        const done = Math.min(
          completedByEnr.get(`${e.courseId}:${e.userId}`) ?? 0,
          total,
        );
        const pct = Math.round((done / total) * 100);
        acc.sum += pct;
        if (pct === 100) acc.full++;
        else if (pct > 0) acc.partial++;
      }
      perCourse.set(e.courseId, acc);
    }
    const courseQuiz = await this.prisma.$queryRaw<
      { courseId: string; avg: number }[]
    >(Prisma.sql`
      SELECT m."courseId" AS "courseId", avg(a.score)::float AS avg
      FROM "QuizAttempt" a JOIN "Quiz" q ON q.id = a."quizId" JOIN "Lesson" l ON l.id = q."lessonId" JOIN "Module" m ON m.id = l."moduleId" JOIN "Course" c ON c.id = m."courseId"
      WHERE c."workspaceId" = ${workspaceId} GROUP BY m."courseId"`);
    const quizByCourse = new Map(
      courseQuiz.map((r) => [r.courseId, Math.round(r.avg)]),
    );

    const coursesBreakdown = courses.map((c) => {
      const acc = perCourse.get(c.id) ?? { full: 0, partial: 0, sum: 0 };
      const enrolled = c._count.enrollments;
      return {
        id: c.id,
        title: c.title,
        description: c.description,
        published: c.published,
        instructorName: c.instructor?.name ?? null,
        instructorEmail: c.instructor?.email ?? null,
        enrollmentsCount: enrolled,
        modulesCount: c._count.modules,
        lessonsCount: lessonTotals.get(c.id) ?? 0,
        completedLearnersCount: acc.full,
        inProgressLearnersCount: acc.partial,
        completionRate: enrolled > 0 ? Math.round(acc.sum / enrolled) : 0,
        averageQuizScore: quizByCourse.get(c.id) ?? 0,
        createdAt: c.createdAt,
      };
    });
    const enrolledCourses = coursesBreakdown.filter(
      (c) => c.enrollmentsCount > 0,
    );
    const overallCompletionRate =
      enrolledCourses.length > 0
        ? Math.round(
            enrolledCourses.reduce((a, c) => a + c.completionRate, 0) /
              enrolledCourses.length,
          )
        : 0;

    const activityTimeline: Array<{
      date: string;
      dateKey: string;
      enrollments: number;
      completions: number;
      quizAttempts: number;
    }> = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date();
      d.setUTCDate(d.getUTCDate() - i);
      const key = dayKey(d);
      activityTimeline.push({
        date: d.toLocaleDateString('en-US', {
          weekday: 'short',
          month: 'numeric',
          day: 'numeric',
          timeZone: 'UTC',
        }),
        dateKey: key,
        enrollments: enrollTl.get(key) ?? 0,
        completions: completeTl.get(key) ?? 0,
        quizAttempts: quizTl.get(key) ?? 0,
      });
    }

    const label = (u: { name: string | null; email: string }) =>
      u.name || u.email;
    const recentActivity = [
      ...recentEnrollments.map((e) => ({
        id: `enroll-${e.id}`,
        type: 'ENROLLMENT',
        user: label(e.user),
        email: e.user.email,
        courseTitle: e.course.title,
        timestamp: e.enrolledAt,
        details: 'Enrolled in course',
      })),
      ...recentQuiz.map((q) => ({
        id: `quiz-${q.id}`,
        type: 'QUIZ_ATTEMPT',
        user: label(q.user),
        email: q.user.email,
        courseTitle: q.quiz.lesson.module.course.title,
        timestamp: q.createdAt,
        details: `Scored ${q.score}% (${q.passed ? 'Passed' : 'Failed'})`,
      })),
      ...recentSubs.map((s) => ({
        id: `sub-${s.id}`,
        type: 'SUBMISSION',
        user: label(s.user),
        email: s.user.email,
        courseTitle: s.assignment.lesson.module.course.title,
        timestamp: s.submittedAt,
        details: 'Submitted assignment',
      })),
    ].sort((a, b) => b.timestamp.getTime() - a.timestamp.getTime());

    const attempts = quizAgg._count._all;
    return {
      summary: {
        totalCourses: courses.length,
        publishedCourses,
        totalLearners: students,
        totalEnrollments,
        totalLessons,
        totalCompletedLessons,
        overallCompletionRate,
        averageQuizScore:
          attempts > 0 ? Math.round(quizAgg._avg.score ?? 0) : 0,
        quizPassRate:
          attempts > 0 ? Math.round((passedQuizzes / attempts) * 100) : 0,
        totalSubmissions,
        activeLearnersLast7Days: new Set(
          [...activeProgress, ...activeQuiz, ...activeEnroll].map(
            (r) => r.userId,
          ),
        ).size,
      },
      coursesBreakdown,
      activityTimeline,
      recentActivity,
    };
  }

  /** Compliance dashboard in the legacy shape; statuses come from the compliance rules (uppercase here). */
  async getCompliance(workspaceId: string) {
    const { courses, rows } = await this.compliance.loadRows(workspaceId);
    const ids = courses.map((c) => c.id);
    const [lessonTotals, completed, users] = await Promise.all([
      lessonTotalsByCourse(this.prisma, workspaceId, ids),
      completedLessonsByEnrollment(this.prisma, workspaceId, ids),
      this.prisma.user.findMany({
        where: { id: { in: [...new Set(rows.map((r) => r.userId))] } },
        select: { id: true, name: true, email: true },
      }),
    ]);
    const uMap = new Map(users.map((u) => [u.id, u]));
    const learners = rows.map((r) => {
      const total = lessonTotals.get(r.courseId) ?? 0;
      const done = Math.min(
        completed.get(`${r.courseId}:${r.userId}`) ?? 0,
        total,
      );
      const u = uMap.get(r.userId);
      return {
        id: `${r.courseId}-${r.userId}`,
        userId: r.userId,
        name: u?.name || u?.email.split('@')[0] || 'Unknown',
        email: u?.email ?? '',
        courseId: r.courseId,
        courseTitle: r.courseTitle,
        progressPercentage: total > 0 ? Math.round((done / total) * 100) : 0,
        status: r.status.toUpperCase(),
        enrolledAt: r.enrolledAt,
        completedLessons: done,
        totalLessons: total,
        certifiedAt: r.completedAt,
        validUntil: r.validUntil,
      };
    });
    const tally = (list: typeof rows) => {
      const k: Record<string, number> = {};
      for (const r of list) k[r.status] = (k[r.status] ?? 0) + 1;
      return k;
    };
    const total = tally(rows);
    const courseList = courses.map((c) => {
      const k = tally(rows.filter((r) => r.courseId === c.id));
      const n = Object.values(k).reduce((a, b) => a + b, 0);
      return {
        id: c.id,
        title: c.title,
        description: c.description,
        totalEnrolled: n,
        compliantCount: k.compliant ?? 0,
        inProgressCount: k.in_progress ?? 0,
        notStartedCount: k.not_started ?? 0,
        nonCompliantCount: k.non_compliant ?? 0,
        expiringSoonCount: k.expiring_soon ?? 0,
        inGracePeriodCount: k.in_grace_period ?? 0,
        waivedCount: k.waived ?? 0,
        complianceRate: Math.round(complianceRate(k, n)),
      };
    });
    const tracked = rows.length;
    const overview = await this.compliance.getOverview(workspaceId);
    return {
      summary: {
        compliant: total.compliant ?? 0,
        nonCompliant: total.non_compliant ?? 0,
        expiringSoon: total.expiring_soon ?? 0,
        inGracePeriod: total.in_grace_period ?? 0,
        inProgress: total.in_progress ?? 0,
        notStarted: total.not_started ?? 0,
        waived: total.waived ?? 0,
        noRecord: overview.no_record,
        overallComplianceRate: Math.round(complianceRate(total, tracked)),
        totalLearnersTracked: tracked,
      },
      courses: courseList,
      learners,
    };
  }
}
