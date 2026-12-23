import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { newCourseSlug } from '../common/lms/slug';
import { envelope, pageArgs } from '../common/lms/page';
import {
  ComplianceCount,
  ComplianceStatus,
  DEFAULT_GRACE_DAYS,
  DEFAULT_VALIDITY_MONTHS,
  complianceRate,
  computeComplianceStatus,
  computeValidUntil,
} from './compliance.logic';
import {
  CreateComplianceCourseDto,
  LearnersQueryDto,
} from './dto/compliance.dto';

export type { ComplianceStatus } from './compliance.logic';

export interface ComplianceRow {
  recordId: string | null;
  userId: string;
  courseId: string;
  courseTitle: string;
  status: ComplianceStatus;
  completedAt: Date | null;
  validUntil: Date | null;
  cycleNumber: number;
  enrolledAt: Date | null;
  updatedAt: Date | null;
}

export interface ComplianceCourseRef {
  id: string;
  title: string;
  description: string | null;
  type: string;
  validityMonths: number | null;
  gracePeriodDays: number | null;
  published: boolean;
  thumbnail: string | null;
}

const emptyCounts = (): Record<ComplianceStatus, number> => ({
  compliant: 0,
  expiring_soon: 0,
  in_grace_period: 0,
  non_compliant: 0,
  in_progress: 0,
  not_started: 0,
  waived: 0,
});

@Injectable()
export class ComplianceService {
  constructor(private prisma: PrismaService) {}

  /**
   * One row per (compliance course, learner). Statuses are COMPUTED from facts + the current time
   * (see compliance.logic.ts); the stored record status is only authoritative for `waived`.
   * Only current members of the workspace are included.
   */
  async loadRows(
    workspaceId: string,
    courseId?: string,
    now = new Date(),
  ): Promise<{ courses: ComplianceCourseRef[]; rows: ComplianceRow[] }> {
    const courses = await this.prisma.course.findMany({
      where: {
        workspaceId,
        type: 'COMPLIANCE',
        ...(courseId ? { id: courseId } : {}),
      },
      select: {
        id: true,
        title: true,
        description: true,
        type: true,
        validityMonths: true,
        gracePeriodDays: true,
        published: true,
        thumbnail: true,
      },
      orderBy: { createdAt: 'desc' },
    });
    if (courses.length === 0) return { courses, rows: [] };
    const ids = courses.map((c) => c.id);
    const [enrollments, records] = await Promise.all([
      this.prisma.enrollment.findMany({
        where: { courseId: { in: ids } },
        select: {
          courseId: true,
          userId: true,
          progress: true,
          completedAt: true,
          enrolledAt: true,
        },
      }),
      this.prisma.courseCompletionRecord.findMany({
        where: { courseId: { in: ids } },
        orderBy: { cycleNumber: 'desc' },
        distinct: ['courseId', 'userId'],
        select: {
          id: true,
          courseId: true,
          userId: true,
          status: true,
          completedAt: true,
          validUntil: true,
          cycleNumber: true,
          updatedAt: true,
        },
      }),
    ]);
    const userIds = [
      ...new Set([
        ...enrollments.map((e) => e.userId),
        ...records.map((r) => r.userId),
      ]),
    ];
    const members = await this.prisma.workspaceMember.findMany({
      where: { workspaceId, userId: { in: userIds } },
      select: { userId: true },
    });
    const memberSet = new Set(members.map((m) => m.userId));

    const byKey = new Map<
      string,
      { enr?: (typeof enrollments)[number]; rec?: (typeof records)[number] }
    >();
    for (const e of enrollments)
      byKey.set(`${e.courseId}:${e.userId}`, { enr: e });
    for (const r of records) {
      const k = `${r.courseId}:${r.userId}`;
      byKey.set(k, { ...(byKey.get(k) ?? {}), rec: r });
    }
    const courseMap = new Map(courses.map((c) => [c.id, c]));
    const rows: ComplianceRow[] = [];
    for (const [key, { enr, rec }] of byKey) {
      const [cid, uid] = key.split(':');
      if (!memberSet.has(uid)) continue;
      const course = courseMap.get(cid)!;
      const completedAt = rec?.completedAt ?? enr?.completedAt ?? null;
      const validUntil = completedAt
        ? (rec?.validUntil ??
          computeValidUntil(completedAt, course.validityMonths))
        : null;
      const status = computeComplianceStatus({
        waived: rec?.status === 'waived',
        completedAt,
        validUntil,
        gracePeriodDays: course.gracePeriodDays,
        started: (enr?.progress ?? 0) > 0 || rec?.status === 'in_progress',
        now,
      });
      rows.push({
        recordId: rec?.id ?? null,
        userId: uid,
        courseId: cid,
        courseTitle: course.title,
        status,
        completedAt,
        validUntil,
        cycleNumber: rec?.cycleNumber ?? 1,
        enrolledAt: enr?.enrolledAt ?? null,
        updatedAt: rec?.updatedAt ?? enr?.enrolledAt ?? null,
      });
    }
    return { courses, rows };
  }

  async getOverview(workspaceId: string) {
    const { rows } = await this.loadRows(workspaceId);
    const counts: Record<ComplianceCount, number> = {
      ...emptyCounts(),
      no_record: 0,
    };
    for (const r of rows) counts[r.status]++;
    const tracked = [...new Set(rows.map((r) => r.userId))];
    const [students, trackedStudents] = await Promise.all([
      this.prisma.workspaceMember.count({
        where: { workspaceId, role: 'STUDENT' },
      }),
      tracked.length
        ? this.prisma.workspaceMember.count({
            where: { workspaceId, role: 'STUDENT', userId: { in: tracked } },
          })
        : Promise.resolve(0),
    ]);
    counts.no_record = Math.max(0, students - trackedStudents);
    return counts;
  }

  async getCourses(workspaceId: string) {
    const { courses, rows } = await this.loadRows(workspaceId);
    return courses.map((c) => {
      const mine = rows.filter((r) => r.courseId === c.id);
      const k = emptyCounts();
      for (const r of mine) k[r.status]++;
      return {
        id: c.id,
        title: c.title,
        description: c.description,
        type: c.type,
        validityMonths: c.validityMonths ?? DEFAULT_VALIDITY_MONTHS,
        gracePeriodDays: c.gracePeriodDays ?? DEFAULT_GRACE_DAYS,
        published: c.published,
        thumbnail: c.thumbnail,
        totalLearners: mine.length,
        compliantCount: k.compliant,
        expiringSoonCount: k.expiring_soon,
        gracePeriodCount: k.in_grace_period,
        nonCompliantCount: k.non_compliant,
        inProgressCount: k.in_progress,
        notStartedCount: k.not_started,
        waivedCount: k.waived,
        complianceRate: complianceRate(k, mine.length),
      };
    });
  }

  async getLearners(workspaceId: string, q: LearnersQueryDto) {
    const { page, pageSize, skip, take } = pageArgs(q);
    const { rows } = await this.loadRows(workspaceId, q.courseId);
    const filtered = (
      q.status ? rows.filter((r) => r.status === q.status) : rows
    ).sort(
      (a, b) =>
        (b.updatedAt?.getTime() ?? 0) - (a.updatedAt?.getTime() ?? 0) ||
        a.userId.localeCompare(b.userId) ||
        a.courseId.localeCompare(b.courseId),
    );
    const slice = filtered.slice(skip, skip + take);
    const users = await this.prisma.user.findMany({
      where: { id: { in: [...new Set(slice.map((r) => r.userId))] } },
      select: { id: true, name: true, email: true, image: true },
    });
    const uMap = new Map(users.map((u) => [u.id, u]));
    const items = slice.map((r) => {
      const u = uMap.get(r.userId);
      return {
        recordId: r.recordId,
        userId: r.userId,
        learnerName: u?.name || 'Unnamed Learner',
        learnerEmail: u?.email ?? '',
        learnerAvatar: u?.image ?? null,
        courseId: r.courseId,
        courseTitle: r.courseTitle,
        status: r.status,
        completedAt: r.completedAt?.toISOString() ?? null,
        validUntil: r.validUntil?.toISOString() ?? null,
        cycleNumber: r.cycleNumber,
      };
    });
    return envelope(items, filtered.length, page, pageSize);
  }

  private async assertTarget(
    workspaceId: string,
    courseId: string,
    userId: string,
  ) {
    const [course, member] = await Promise.all([
      this.prisma.course.findFirst({
        where: { id: courseId, workspaceId },
        select: { id: true, validityMonths: true },
      }),
      this.prisma.workspaceMember.findUnique({
        where: { userId_workspaceId: { userId, workspaceId } },
        select: { id: true },
      }),
    ]);
    if (!course || !member)
      throw new NotFoundException('Course or learner not found');
    return course;
  }

  async waiveCompliance(workspaceId: string, courseId: string, userId: string) {
    await this.assertTarget(workspaceId, courseId, userId);
    const latest = await this.prisma.courseCompletionRecord.findFirst({
      where: { courseId, userId },
      orderBy: { cycleNumber: 'desc' },
    });
    const record = latest
      ? await this.prisma.courseCompletionRecord.update({
          where: { id: latest.id },
          data: { status: 'waived' },
        })
      : await this.prisma.courseCompletionRecord.create({
          data: { courseId, userId, status: 'waived', cycleNumber: 1 },
        });
    return { success: true, record };
  }

  /** Starts a new compliance cycle: clears lesson progress, resets the enrollment, creates a `not_started` record. */
  async resetCompliance(workspaceId: string, courseId: string, userId: string) {
    await this.assertTarget(workspaceId, courseId, userId);
    const latest = await this.prisma.courseCompletionRecord.findFirst({
      where: { courseId, userId },
      orderBy: { cycleNumber: 'desc' },
    });
    const [, , record] = await this.prisma.$transaction([
      this.prisma.progress.deleteMany({
        where: { userId, lesson: { module: { courseId } } },
      }),
      this.prisma.enrollment.updateMany({
        where: { courseId, userId },
        data: { progress: 0, completedAt: null },
      }),
      this.prisma.courseCompletionRecord.create({
        data: {
          courseId,
          userId,
          status: 'not_started',
          cycleNumber: (latest?.cycleNumber ?? 0) + 1,
        },
      }),
    ]);
    return { success: true, record };
  }

  async createComplianceCourse(
    workspaceId: string,
    instructorId: string,
    data: CreateComplianceCourseDto,
  ) {
    return this.prisma.course.create({
      data: {
        workspaceId,
        instructorId,
        title: data.title,
        slug: await newCourseSlug(this.prisma, workspaceId, data.title),
        description: data.description,
        type: 'COMPLIANCE',
        validityMonths: data.validityMonths ?? DEFAULT_VALIDITY_MONTHS,
        gracePeriodDays: data.gracePeriodDays ?? DEFAULT_GRACE_DAYS,
        published: true,
      },
    });
  }

  /**
   * For other modules (enrollments/lessons): call when a learner finishes a COMPLIANCE course.
   * Stamps completedAt and validUntil (= completedAt + course validityMonths) on the learner's current cycle.
   * No-op for non-compliance courses or when the current cycle is already completed.
   */
  async recordCompletion(
    courseId: string,
    userId: string,
    completedAt = new Date(),
    db: Prisma.TransactionClient | PrismaService = this.prisma,
  ) {
    const course = await db.course.findUnique({
      where: { id: courseId },
      select: { type: true, validityMonths: true },
    });
    if (!course || course.type !== 'COMPLIANCE') return null;
    const latest = await db.courseCompletionRecord.findFirst({
      where: { courseId, userId },
      orderBy: { cycleNumber: 'desc' },
    });
    if (latest?.completedAt) return latest;
    const data = {
      completedAt,
      validUntil: computeValidUntil(completedAt, course.validityMonths),
      status: 'compliant',
    };
    if (latest) {
      if (latest.status === 'waived') return latest;
      return db.courseCompletionRecord.update({
        where: { id: latest.id },
        data,
      });
    }
    return db.courseCompletionRecord.create({
      data: { courseId, userId, cycleNumber: 1, ...data },
    });
  }
}
