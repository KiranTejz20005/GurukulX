import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class DashService {
  constructor(private prisma: PrismaService) {}

  async getStats(workspaceId: string) {
    const [certificates, courses, students, enrollments, top] =
      await Promise.all([
        this.prisma.certificate.count({ where: { workspaceId } }),
        this.prisma.course.count({ where: { workspaceId } }),
        this.prisma.workspaceMember.count({
          where: { workspaceId, role: 'STUDENT' },
        }),
        this.prisma.enrollment.count({ where: { course: { workspaceId } } }),
        this.prisma.course.findMany({
          where: { workspaceId },
          orderBy: [{ enrollments: { _count: 'desc' } }, { createdAt: 'desc' }],
          take: 5,
          select: {
            id: true,
            title: true,
            thumbnail: true,
            _count: { select: { enrollments: true } },
          },
        }),
      ]);
    return {
      certificatesIssued: certificates,
      numberOfCourses: courses,
      totalStudents: students,
      totalEnrollments: enrollments,
      topCourses: top.map((c) => ({
        id: c.id,
        title: c.title,
        enrollments: c._count.enrollments,
        thumbnail: c.thumbnail,
      })),
    };
  }

  async getRecentCertifications(workspaceId: string) {
    const certs = await this.prisma.certificate.findMany({
      where: { workspaceId },
      include: {
        user: { select: { id: true, name: true, email: true } },
        course: { select: { id: true, title: true } },
      },
      orderBy: { issuedAt: 'desc' },
      take: 10,
    });
    return certs.map((c) => ({
      id: c.id,
      certificateNumber: c.certificateNumber,
      issuedAt: c.issuedAt,
      user: c.user,
      course: c.course,
    }));
  }

  /** Public-page tracking events in the last 90 days, bucketed by UTC day of week (aggregated in SQL). */
  async getLoginActivity(workspaceId: string) {
    const rows = await this.prisma.$queryRaw<
      { dow: number; n: number }[]
    >(Prisma.sql`
      SELECT EXTRACT(DOW FROM "createdAt")::int AS dow, count(*)::int AS n
      FROM "AnalyticsPageEvent"
      WHERE "workspaceId" = ${workspaceId} AND "createdAt" >= (now() at time zone 'utc') - interval '90 days'
      GROUP BY 1`);
    const counts = [0, 0, 0, 0, 0, 0, 0];
    for (const r of rows) counts[r.dow] = r.n;
    const max = Math.max(...counts, 1);
    return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((day, i) => ({
      day,
      count: counts[i],
      percentage: Math.round((counts[i] / max) * 100),
    }));
  }
}
