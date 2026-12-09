import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { createHash, createHmac } from 'crypto';
import { Prisma } from '@prisma/client';
import { jwtSecret } from '../config/env';
import { PrismaService } from '../prisma/prisma.service';
import type { AuthUser } from '../auth/auth.types';
import { EventType, IngestEventBatchDto } from './dto/ingest-event.dto';

const toDateString = (d: Date) => d.toISOString().slice(0, 10);

export function computeRange(
  days: number,
  today = new Date(),
): { fromDate: string; toDate: string; dates: string[] } {
  const dates: string[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(today);
    d.setUTCDate(d.getUTCDate() - i);
    dates.push(toDateString(d));
  }
  return { fromDate: dates[0], toDate: dates[dates.length - 1], dates };
}

/** Only Cloudflare's header is trusted, and only when explicitly configured. Anything else is 'unknown'. */
export function trustedCountry(
  header: string | undefined,
  env = process.env,
): string {
  if (
    env.TRUSTED_PROXY === 'cloudflare' &&
    header &&
    /^[A-Za-z]{2}$/.test(header.trim())
  )
    return header.trim().toUpperCase();
  return 'unknown';
}

export function countryName(code: string): string {
  if (code === 'unknown') return 'unknown';
  try {
    return new Intl.DisplayNames(['en'], { type: 'region' }).of(code) ?? code;
  } catch {
    return code;
  }
}

/**
 * Privacy-preserving visitor id: sha256(dailySalt + ip + userAgent), dailySalt = HMAC(JWT_SECRET, UTC date).
 * The salt rotates daily so hashes cannot be linked across days, and the secret makes them irreversible.
 */
export function visitorHash(
  ip: string | undefined,
  userAgent: string | undefined,
  date: string,
  secret = jwtSecret(),
): string {
  const salt = createHmac('sha256', secret).update(date).digest('hex');
  return createHash('sha256')
    .update(`${salt}${ip ?? ''}${userAgent ?? ''}`)
    .digest('hex');
}

const VIEW_TYPES = ['landing_view', 'course_page_view'];

const AUTH_ONLY: EventType[] = ['enrollment_completed', 'course_completed'];
const NEEDS_COURSE: EventType[] = [
  'course_page_view',
  'enrollment_completed',
  'course_completed',
];

@Injectable()
export class AnalyticsService {
  constructor(private prisma: PrismaService) {}

  // ---------------------------------------------------------------- ingestion (public)

  /**
   * Public ingestion. The workspace is derived from `workspaceSlug` and/or the events' course ids
   * (every course must belong to that workspace); there is NO fallback to a default workspace.
   * Client-supplied country/userAgent are ignored. `enrollment_completed` / `course_completed` are server-side
   * facts: they are only recorded when the caller is authenticated as a member of the resolved workspace.
   */
  async trackEvents(
    dto: IngestEventBatchDto,
    ctx: {
      country: string;
      userAgent?: string;
      ip?: string;
      user?: AuthUser;
    },
  ) {
    const courseIds = [
      ...new Set(
        dto.events.map((e) => e.courseId).filter((c): c is string => !!c),
      ),
    ];
    for (const e of dto.events) {
      if (NEEDS_COURSE.includes(e.eventType) && !e.courseId)
        throw new BadRequestException(`${e.eventType} requires courseId`);
    }

    let workspaceId: string | undefined;
    if (dto.workspaceSlug) {
      const ws = await this.prisma.workspace.findUnique({
        where: { slug: dto.workspaceSlug },
        select: { id: true },
      });
      if (!ws) throw new BadRequestException('Unknown workspace');
      workspaceId = ws.id;
    }
    if (courseIds.length) {
      const courses = await this.prisma.course.findMany({
        where: {
          id: { in: courseIds },
          ...(workspaceId ? { workspaceId } : {}),
        },
        select: { id: true, workspaceId: true },
      });
      if (courses.length !== courseIds.length)
        throw new BadRequestException('Unknown course');
      const owners = new Set(courses.map((c) => c.workspaceId));
      if (owners.size !== 1)
        throw new BadRequestException(
          'Events must belong to a single workspace',
        );
      workspaceId = courses[0].workspaceId;
    }
    if (!workspaceId)
      throw new BadRequestException('workspaceSlug or a courseId is required');
    const wsId = workspaceId;

    const trusted =
      ctx.user && ctx.user.workspaceId === wsId ? ctx.user : undefined;
    const accepted = dto.events.filter(
      (e) => !AUTH_ONLY.includes(e.eventType) || trusted,
    );
    const ignored = dto.events.length - accepted.length;
    if (accepted.length === 0) return { success: true, processed: 0, ignored };

    const today = toDateString(new Date());
    const org = { landing: 0, page: 0, enroll: 0, done: 0 };
    const perCourse = new Map<
      string,
      { views: number; enrollments: number; completions: number }
    >();
    const country = { views: 0, enrollments: 0 };
    for (const e of accepted) {
      if (e.eventType === 'landing_view') {
        org.landing++;
        country.views++;
      }
      if (e.eventType === 'course_page_view') {
        org.page++;
        country.views++;
      }
      if (e.eventType === 'enrollment_completed') {
        org.enroll++;
        country.enrollments++;
      }
      if (e.eventType === 'course_completed') org.done++;
      if (e.courseId) {
        const c = perCourse.get(e.courseId) ?? {
          views: 0,
          enrollments: 0,
          completions: 0,
        };
        if (e.eventType === 'course_page_view') c.views++;
        if (e.eventType === 'enrollment_completed') c.enrollments++;
        if (e.eventType === 'course_completed') c.completions++;
        perCourse.set(e.courseId, c);
      }
    }
    const ua = ctx.userAgent?.slice(0, 300);
    const hash = visitorHash(ctx.ip, ctx.userAgent, today);
    // Only the hash is stored (never the raw IP). Count a visitor once per day+workspace.
    let newVisitor = 0;
    if (org.landing + org.page > 0) {
      const dayStart = new Date(`${today}T00:00:00.000Z`);
      const seen = await this.prisma.analyticsPageEvent.count({
        where: {
          workspaceId: wsId,
          visitorHash: hash,
          eventType: { in: VIEW_TYPES },
          createdAt: { gte: dayStart },
        },
      });
      newVisitor = seen === 0 ? 1 : 0;
    }

    await this.prisma.$transaction([
      this.prisma.analyticsPageEvent.createMany({
        data: accepted.map((e) => ({
          workspaceId: wsId,
          courseId: e.courseId,
          userId: trusted?.id,
          eventType: e.eventType,
          country: ctx.country,
          userAgent: ua,
          visitorHash: hash,
        })),
      }),
      this.prisma.analyticsOrgDaily.upsert({
        where: { workspaceId_date: { workspaceId: wsId, date: today } },
        create: {
          workspaceId: wsId,
          date: today,
          landingViews: org.landing,
          coursePageViews: org.page,
          enrollments: org.enroll,
          completions: org.done,
          uniqueVisitors: newVisitor,
        },
        update: {
          landingViews: { increment: org.landing },
          coursePageViews: { increment: org.page },
          enrollments: { increment: org.enroll },
          completions: { increment: org.done },
          uniqueVisitors: { increment: newVisitor },
        },
      }),
      this.prisma.analyticsCountryDaily.upsert({
        where: {
          workspaceId_date_country: {
            workspaceId: wsId,
            date: today,
            country: countryName(ctx.country),
          },
        },
        create: {
          workspaceId: wsId,
          date: today,
          country: countryName(ctx.country),
          views: country.views,
          enrollments: country.enrollments,
        },
        update: {
          views: { increment: country.views },
          enrollments: { increment: country.enrollments },
        },
      }),
      ...[...perCourse].map(([courseId, c]) =>
        this.prisma.analyticsCourseDaily.upsert({
          where: { courseId_date: { courseId, date: today } },
          create: { workspaceId: wsId, courseId, date: today, ...c },
          update: {
            views: { increment: c.views },
            enrollments: { increment: c.enrollments },
            completions: { increment: c.completions },
          },
        }),
      ),
    ]);
    return { success: true, processed: accepted.length, ignored };
  }

  // ---------------------------------------------------------------- reads (authenticated, workspace-scoped)

  /** COUNT(DISTINCT visitorHash) per UTC day over landing/course view events. */
  private async uniqueVisitorsByDay(
    workspaceId: string,
    fromDate: string,
    toDate: string,
  ): Promise<Map<string, number>> {
    const from = new Date(`${fromDate}T00:00:00.000Z`);
    const to = new Date(`${toDate}T00:00:00.000Z`);
    to.setUTCDate(to.getUTCDate() + 1);
    const rows = await this.prisma.$queryRaw<
      { day: string; visitors: bigint }[]
    >(Prisma.sql`
      SELECT to_char("createdAt" AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day,
             COUNT(DISTINCT "visitorHash") AS visitors
      FROM "AnalyticsPageEvent"
      WHERE "workspaceId" = ${workspaceId}
        AND "eventType" IN ('landing_view', 'course_page_view')
        AND "visitorHash" IS NOT NULL
        AND "createdAt" >= ${from} AND "createdAt" < ${to}
      GROUP BY 1`);
    return new Map(rows.map((r) => [r.day, Number(r.visitors)]));
  }

  async getLandingStats(workspaceId: string, days: number) {
    const { fromDate, toDate, dates } = computeRange(days);
    const rows = await this.prisma.analyticsOrgDaily.findMany({
      where: { workspaceId, date: { gte: fromDate, lte: toDate } },
    });
    const byDate = new Map(rows.map((r) => [r.date, r]));
    const uv = await this.uniqueVisitorsByDay(workspaceId, fromDate, toDate);
    const totals = {
      landingViews: 0,
      coursePageViews: 0,
      uniqueVisitors: 0,
      enrollments: 0,
      completions: 0,
    };
    const sparkline = dates.map((date) => {
      const r = byDate.get(date);
      totals.landingViews += r?.landingViews ?? 0;
      totals.coursePageViews += r?.coursePageViews ?? 0;
      totals.uniqueVisitors += uv.get(date) ?? 0;
      totals.enrollments += r?.enrollments ?? 0;
      totals.completions += r?.completions ?? 0;
      return {
        date,
        views: (r?.landingViews ?? 0) + (r?.coursePageViews ?? 0),
        enrollments: r?.enrollments ?? 0,
        uniqueVisitors: uv.get(date) ?? 0,
        completions: r?.completions ?? 0,
      };
    });
    const conversionRate =
      totals.coursePageViews > 0
        ? Number(
            ((totals.enrollments / totals.coursePageViews) * 100).toFixed(1),
          )
        : 0;
    return { totals: { ...totals, conversionRate }, sparkline };
  }

  async getCourseFunnel(workspaceId: string, days: number, courseId?: string) {
    const { fromDate, toDate } = computeRange(days);
    const date = { gte: fromDate, lte: toDate };
    let landingViews = 0,
      courseViews = 0,
      enrollments = 0,
      completions = 0;
    if (courseId) {
      const course = await this.prisma.course.findFirst({
        where: { id: courseId, workspaceId },
        select: { id: true },
      });
      if (!course) throw new NotFoundException('Course not found');
      const s = await this.prisma.analyticsCourseDaily.aggregate({
        where: { workspaceId, courseId, date },
        _sum: { views: true, enrollments: true, completions: true },
      });
      courseViews = s._sum.views ?? 0;
      enrollments = s._sum.enrollments ?? 0;
      completions = s._sum.completions ?? 0;
    } else {
      const s = await this.prisma.analyticsOrgDaily.aggregate({
        where: { workspaceId, date },
        _sum: {
          landingViews: true,
          coursePageViews: true,
          enrollments: true,
          completions: true,
        },
      });
      landingViews = s._sum.landingViews ?? 0;
      courseViews = s._sum.coursePageViews ?? 0;
      enrollments = s._sum.enrollments ?? 0;
      completions = s._sum.completions ?? 0;
    }
    const raw = [
      { name: 'Landing View', count: landingViews },
      { name: 'Course Detail View', count: courseViews },
      { name: 'Enrollment Completed', count: enrollments },
      { name: 'Course Completed', count: completions },
    ];
    const list = courseId ? raw.slice(1) : raw;
    return {
      steps: list.map((step, i, arr) => {
        const prev = i > 0 ? arr[i - 1].count : null;
        return {
          ...step,
          conversionFromPrev:
            prev && prev > 0
              ? Number(((step.count / prev) * 100).toFixed(1))
              : null,
        };
      }),
    };
  }

  async getCountryBreakdown(workspaceId: string, days: number, limit: number) {
    const { fromDate, toDate } = computeRange(days);
    const where = { workspaceId, date: { gte: fromDate, lte: toDate } };
    const [groups, total] = await Promise.all([
      this.prisma.analyticsCountryDaily.groupBy({
        by: ['country'],
        where,
        _sum: { views: true, enrollments: true },
        orderBy: { _sum: { views: 'desc' } },
        take: limit,
      }),
      this.prisma.analyticsCountryDaily.aggregate({
        where,
        _sum: { views: true },
      }),
    ]);
    const totalViews = total._sum.views ?? 0;
    return groups.map((g) => {
      const views = g._sum.views ?? 0;
      return {
        country: g.country,
        views,
        enrollments: g._sum.enrollments ?? 0,
        sharePercentage:
          totalViews > 0 ? Number(((views / totalViews) * 100).toFixed(1)) : 0,
      };
    });
  }

  async getTopCourses(workspaceId: string, days: number, limit: number) {
    const { fromDate, toDate } = computeRange(days);
    const [courses, sums] = await Promise.all([
      this.prisma.course.findMany({
        where: { workspaceId },
        select: { id: true, title: true, type: true, published: true },
      }),
      this.prisma.analyticsCourseDaily.groupBy({
        by: ['courseId'],
        where: { workspaceId, date: { gte: fromDate, lte: toDate } },
        _sum: { views: true, enrollments: true, completions: true },
      }),
    ]);
    const m = new Map(sums.map((s) => [s.courseId, s._sum]));
    return courses
      .map((c) => {
        const s = m.get(c.id);
        const views = s?.views ?? 0,
          enrollments = s?.enrollments ?? 0,
          completions = s?.completions ?? 0;
        return {
          ...c,
          views,
          enrollments,
          completions,
          completionRate:
            enrollments > 0
              ? Number(((completions / enrollments) * 100).toFixed(1))
              : 0,
        };
      })
      .sort((a, b) => b.views - a.views || a.title.localeCompare(b.title))
      .slice(0, limit);
  }

  async getPopularTypes(workspaceId: string) {
    const groups = await this.prisma.course.groupBy({
      by: ['type'],
      where: { workspaceId },
      _count: { _all: true },
    });
    const m = new Map(groups.map((g) => [g.type, g._count._all]));
    return (['SELF_PACED', 'COMPLIANCE', 'LIVE_CLASS'] as const).map(
      (type) => ({ type, count: m.get(type) ?? 0 }),
    );
  }
}
