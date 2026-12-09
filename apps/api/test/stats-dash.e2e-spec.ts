import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createTestApp, signupTenant, addMember, auth } from './helpers';
import { PrismaService } from '../src/prisma/prisma.service';

describe('Stats & dash (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  beforeAll(async () => ({ app, prisma } = await createTestApp()));
  afterAll(() => app.close());
  const http = () => request(app.getHttpServer());

  async function seed(label: string) {
    const admin = await signupTenant(app, label);
    const course = await prisma.course.create({
      data: {
        workspaceId: admin.workspaceId,
        instructorId: admin.userId,
        title: `Course ${label}`,
        published: true,
      },
    });
    const mod = await prisma.module.create({
      data: { courseId: course.id, title: 'M', order: 1 },
    });
    const l1 = await prisma.lesson.create({
      data: { moduleId: mod.id, title: 'L1', type: 'TEXT', order: 1 },
    });
    const l2 = await prisma.lesson.create({
      data: { moduleId: mod.id, title: 'L2', type: 'QUIZ', order: 2 },
    });
    const quiz = await prisma.quiz.create({
      data: { lessonId: l2.id, questions: '[]' },
    });
    const s1 = await addMember(app, prisma, admin.workspaceId, 'STUDENT', 'st');
    const s2 = await addMember(app, prisma, admin.workspaceId, 'STUDENT', 'st');
    for (const s of [s1, s2])
      await prisma.enrollment.create({
        data: { courseId: course.id, userId: s.userId },
      });
    await prisma.progress.create({
      data: {
        userId: s1.userId,
        lessonId: l1.id,
        completed: true,
        completedAt: new Date(),
      },
    });
    await prisma.progress.create({
      data: {
        userId: s1.userId,
        lessonId: l2.id,
        completed: true,
        completedAt: new Date(),
      },
    });
    await prisma.progress.create({
      data: {
        userId: s2.userId,
        lessonId: l1.id,
        completed: true,
        completedAt: new Date(),
      },
    });
    await prisma.quizAttempt.create({
      data: { userId: s1.userId, quizId: quiz.id, score: 90, passed: true },
    });
    await prisma.quizAttempt.create({
      data: { userId: s2.userId, quizId: quiz.id, score: 50, passed: false },
    });
    await prisma.certificate.create({
      data: {
        workspaceId: admin.workspaceId,
        userId: s1.userId,
        courseId: course.id,
        certificateNumber: `CERT-${label}-${Date.now()}`,
      },
    });
    await prisma.analyticsPageEvent.create({
      data: {
        workspaceId: admin.workspaceId,
        eventType: 'landing_view',
        country: 'unknown',
      },
    });
    return { admin, course, s1, s2 };
  }

  it('401 and role gates', async () => {
    const { admin } = await seed('sdgate');
    const stud = await addMember(app, prisma, admin.workspaceId, 'STUDENT');
    const instr = await addMember(app, prisma, admin.workspaceId, 'INSTRUCTOR');
    for (const p of [
      '/stats/analytics',
      '/stats/compliance',
      '/dash/stats',
      '/dash/recent-certifications',
      '/dash/login-activity',
    ]) {
      await http().get(p).expect(401);
      await http().get(p).query({ workspaceId: admin.workspaceId }).expect(401);
      await http().get(p).set(auth(stud)).expect(403);
      await http().get(p).set(auth(instr)).expect(200);
    }
  });

  it('stats/analytics reports real, workspace-scoped numbers', async () => {
    const a = await seed('sda');
    const b = await seed('sdb');
    const res = await http()
      .get('/stats/analytics')
      .set(auth(a.admin))
      .expect(200);
    expect(res.body.summary).toMatchObject({
      totalCourses: 1,
      publishedCourses: 1,
      totalLearners: 2,
      totalEnrollments: 2,
      totalLessons: 2,
      totalCompletedLessons: 3,
      averageQuizScore: 70,
      quizPassRate: 50,
      totalSubmissions: 0,
      activeLearnersLast7Days: 2,
    });
    const c = res.body.coursesBreakdown;
    expect(c).toHaveLength(1);
    expect(c[0]).toMatchObject({
      id: a.course.id,
      enrollmentsCount: 2,
      lessonsCount: 2,
      completedLearnersCount: 1,
      inProgressLearnersCount: 1,
      completionRate: 75,
      averageQuizScore: 70,
    });
    expect(res.body.summary.overallCompletionRate).toBe(75);
    expect(res.body.activityTimeline).toHaveLength(7);
    const today = res.body.activityTimeline[6];
    expect(today).toMatchObject({
      enrollments: 2,
      completions: 3,
      quizAttempts: 2,
    });
    expect(res.body.recentActivity.length).toBe(4);
    expect(JSON.stringify(res.body)).not.toContain(b.course.id);
    expect(JSON.stringify(res.body)).not.toContain(b.s1.email);
  });

  it('stats/analytics on an empty workspace has no fabricated defaults', async () => {
    const e = await signupTenant(app, 'sdempty');
    const res = await http().get('/stats/analytics').set(auth(e)).expect(200);
    expect(res.body.summary).toMatchObject({
      totalCourses: 0,
      totalLearners: 0,
      totalEnrollments: 0,
      overallCompletionRate: 0,
      averageQuizScore: 0,
      quizPassRate: 0,
      activeLearnersLast7Days: 0,
    });
    expect(
      res.body.activityTimeline.every(
        (d: any) =>
          d.enrollments === 0 && d.completions === 0 && d.quizAttempts === 0,
      ),
    ).toBe(true);
    expect(res.body.recentActivity).toEqual([]);
    const comp = await http().get('/stats/compliance').set(auth(e)).expect(200);
    expect(comp.body.summary).toMatchObject({
      totalLearnersTracked: 0,
      compliant: 0,
      overallComplianceRate: 0,
    });
  });

  it('stats/compliance follows the compliance rules and scope', async () => {
    const a = await seed('sdc');
    const b = await seed('sdc2');
    const comp = await prisma.course.create({
      data: {
        workspaceId: a.admin.workspaceId,
        instructorId: a.admin.userId,
        title: 'Comp',
        type: 'COMPLIANCE',
        validityMonths: 12,
        gracePeriodDays: 14,
      },
    });
    const m = await prisma.module.create({
      data: { courseId: comp.id, title: 'M', order: 1 },
    });
    const l = await prisma.lesson.create({
      data: { moduleId: m.id, title: 'L', type: 'TEXT', order: 1 },
    });
    await prisma.enrollment.create({
      data: {
        courseId: comp.id,
        userId: a.s1.userId,
        progress: 100,
        completedAt: new Date(Date.now() - 30 * 86400000),
      },
    });
    await prisma.enrollment.create({
      data: { courseId: comp.id, userId: a.s2.userId },
    });
    await prisma.progress.create({
      data: {
        userId: a.s1.userId,
        lessonId: l.id,
        completed: true,
        completedAt: new Date(),
      },
    });
    const res = await http()
      .get('/stats/compliance')
      .set(auth(a.admin))
      .expect(200);
    expect(res.body.summary).toMatchObject({
      compliant: 1,
      notStarted: 1,
      totalLearnersTracked: 2,
      overallComplianceRate: 50,
    });
    expect(res.body.courses).toHaveLength(1);
    const l1 = res.body.learners.find((x: any) => x.userId === a.s1.userId);
    expect(l1).toMatchObject({
      status: 'COMPLIANT',
      progressPercentage: 100,
      completedLessons: 1,
      totalLessons: 1,
    });
    expect(JSON.stringify(res.body)).not.toContain(b.s1.email);
  });

  it('dash endpoints are scoped and ignore ?workspaceId / headers', async () => {
    const a = await seed('dsa');
    const b = await seed('dsb');
    const stats = await http()
      .get(`/dash/stats?workspaceId=${b.admin.workspaceId}`)
      .set(auth(a.admin))
      .set('x-workspace-id', b.admin.workspaceId)
      .expect(200);
    expect(stats.body).toMatchObject({
      certificatesIssued: 1,
      numberOfCourses: 1,
      totalStudents: 2,
      totalEnrollments: 2,
    });
    expect(stats.body.topCourses).toEqual([
      expect.objectContaining({ id: a.course.id, enrollments: 2 }),
    ]);
    const certs = await http()
      .get('/dash/recent-certifications')
      .set(auth(a.admin))
      .expect(200);
    expect(certs.body).toHaveLength(1);
    expect(certs.body[0].course.id).toBe(a.course.id);
    const act = await http()
      .get('/dash/login-activity')
      .set(auth(a.admin))
      .expect(200);
    expect(act.body).toHaveLength(7);
    expect(act.body.reduce((s: number, d: any) => s + d.count, 0)).toBe(1);
    expect(Math.max(...act.body.map((d: any) => d.percentage))).toBe(100);
  });
});
