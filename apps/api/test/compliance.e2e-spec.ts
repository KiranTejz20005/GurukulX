import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createTestApp, signupTenant, addMember, auth } from './helpers';
import { PrismaService } from '../src/prisma/prisma.service';
import {
  addMonthsUtc,
  complianceRate,
  computeComplianceStatus,
  computeValidUntil,
  EXPIRING_SOON_DAYS,
} from '../src/compliance/compliance.logic';

const DAY = 86_400_000;
const NOW = new Date('2026-06-15T12:00:00Z');
const d = (days: number) => new Date(NOW.getTime() + days * DAY);

describe('compliance rules (pure)', () => {
  it('addMonthsUtc / computeValidUntil clamp to month end and honor validityMonths', () => {
    expect(
      addMonthsUtc(new Date('2026-01-31T00:00:00Z'), 1).toISOString(),
    ).toBe('2026-02-28T00:00:00.000Z');
    expect(
      addMonthsUtc(new Date('2024-01-31T00:00:00Z'), 1).toISOString(),
    ).toBe('2024-02-29T00:00:00.000Z');
    expect(
      addMonthsUtc(new Date('2026-03-15T10:00:00Z'), 12).toISOString(),
    ).toBe('2027-03-15T10:00:00.000Z');
    expect(
      addMonthsUtc(new Date('2026-11-30T00:00:00Z'), 3).toISOString(),
    ).toBe('2027-02-28T00:00:00.000Z');
    expect(
      computeValidUntil(new Date('2026-06-15T00:00:00Z'), 6)!.toISOString(),
    ).toBe('2026-12-15T00:00:00.000Z');
    expect(computeValidUntil(new Date(), 0)).toBeNull();
    expect(computeValidUntil(new Date(), null)).toBeNull();
  });

  it('classifies statuses around every boundary', () => {
    const base = { gracePeriodDays: 14, now: NOW, completedAt: d(-300) };
    const st = (validUntil: Date | null, extra = {}) =>
      computeComplianceStatus({ ...base, validUntil, ...extra });
    expect(st(d(EXPIRING_SOON_DAYS + 1))).toBe('compliant');
    expect(st(d(EXPIRING_SOON_DAYS))).toBe('compliant'); // exactly at the threshold is still compliant
    expect(st(new Date(d(EXPIRING_SOON_DAYS).getTime() - 1))).toBe(
      'expiring_soon',
    );
    expect(st(d(10))).toBe('expiring_soon');
    expect(st(d(0))).toBe('expiring_soon'); // valid until now: still valid
    expect(st(new Date(NOW.getTime() - 1))).toBe('in_grace_period');
    expect(st(d(-14))).toBe('in_grace_period'); // last grace instant
    expect(st(new Date(d(-14).getTime() - 1))).toBe('non_compliant');
    expect(st(d(-400))).toBe('non_compliant');
    expect(st(null)).toBe('compliant'); // never expires
  });

  it('uses the course gracePeriodDays (0 = no grace) and default when unset', () => {
    const args = { completedAt: d(-400), validUntil: d(-1), now: NOW };
    expect(computeComplianceStatus({ ...args, gracePeriodDays: 0 })).toBe(
      'non_compliant',
    );
    expect(computeComplianceStatus({ ...args, gracePeriodDays: 30 })).toBe(
      'in_grace_period',
    );
    expect(computeComplianceStatus({ ...args, gracePeriodDays: null })).toBe(
      'in_grace_period',
    ); // default 14
  });

  it('in_progress / not_started / waived', () => {
    expect(computeComplianceStatus({ now: NOW })).toBe('not_started');
    expect(computeComplianceStatus({ now: NOW, started: true })).toBe(
      'in_progress',
    );
    expect(computeComplianceStatus({ now: NOW, waived: true })).toBe('waived');
    expect(
      computeComplianceStatus({
        now: NOW,
        waived: true,
        completedAt: d(-900),
        validUntil: d(-800),
      }),
    ).toBe('waived');
    expect(
      computeComplianceStatus({
        now: NOW,
        started: true,
        completedAt: d(-1),
        validUntil: computeValidUntil(d(-1), 12),
      }),
    ).toBe('compliant');
  });

  it('complianceRate counts compliant + waived over total', () => {
    expect(complianceRate({ compliant: 1, waived: 1 }, 4)).toBe(50);
    expect(complianceRate({ compliant: 1 }, 3)).toBe(33.3);
    expect(complianceRate({}, 0)).toBe(0);
  });
});

describe('Compliance (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  beforeAll(async () => ({ app, prisma } = await createTestApp()));
  afterAll(() => app.close());
  const http = () => request(app.getHttpServer());
  const now = () => new Date();
  const ago = (days: number) => new Date(Date.now() + days * DAY);

  async function seed() {
    const admin = await signupTenant(app, 'comp');
    const course = await prisma.course.create({
      data: {
        workspaceId: admin.workspaceId,
        instructorId: admin.userId,
        title: 'Security 101',
        type: 'COMPLIANCE',
        validityMonths: 12,
        gracePeriodDays: 14,
        published: true,
      },
    });
    const mod = await prisma.module.create({
      data: { courseId: course.id, title: 'M', order: 1 },
    });
    const lessons = [
      await prisma.lesson.create({
        data: { moduleId: mod.id, title: 'L1', type: 'TEXT', order: 1 },
      }),
      await prisma.lesson.create({
        data: { moduleId: mod.id, title: 'L2', type: 'TEXT', order: 2 },
      }),
    ];
    const learners: Record<string, Awaited<ReturnType<typeof addMember>>> = {};
    for (const k of [
      'compliant',
      'expiring_soon',
      'in_grace_period',
      'non_compliant',
      'in_progress',
      'not_started',
      'waived',
      'derived',
    ]) {
      learners[k] = await addMember(
        app,
        prisma,
        admin.workspaceId,
        'STUDENT',
        k.slice(0, 6),
      );
      await prisma.enrollment.create({
        data: { courseId: course.id, userId: learners[k].userId },
      });
    }
    const rec = (k: string, data: object) =>
      prisma.courseCompletionRecord.create({
        data: {
          courseId: course.id,
          userId: learners[k].userId,
          cycleNumber: 1,
          status: 'stale',
          ...data,
        },
      });
    await rec('compliant', { completedAt: ago(-60), validUntil: ago(300) });
    await rec('expiring_soon', {
      completedAt: ago(-350),
      validUntil: ago(12),
      status: 'compliant',
    }); // stored status is stale on purpose
    await rec('in_grace_period', {
      completedAt: ago(-370),
      validUntil: ago(-5),
    });
    await rec('non_compliant', {
      completedAt: ago(-410),
      validUntil: ago(-45),
      status: 'compliant',
    });
    await rec('waived', { status: 'waived' });
    await prisma.enrollment.updateMany({
      where: { courseId: course.id, userId: learners.in_progress.userId },
      data: { progress: 40 },
    });
    // no record at all, but the enrollment says it was completed 400 days ago -> validUntil derived from validityMonths -> in grace/non_compliant
    await prisma.enrollment.updateMany({
      where: { courseId: course.id, userId: learners.derived.userId },
      data: { progress: 100, completedAt: ago(-370) },
    });
    return { admin, course, mod, lessons, learners };
  }

  it('401 / 403 gates', async () => {
    const { admin } = await seed();
    const stud = await addMember(app, prisma, admin.workspaceId, 'STUDENT');
    for (const p of [
      '/compliance/overview',
      '/compliance/courses',
      '/compliance/learners',
    ]) {
      await http().get(p).expect(401);
      await http().get(p).set(auth(stud)).expect(403);
    }
    await http()
      .post('/compliance/create-course')
      .set(auth(stud))
      .send({ title: 'x' })
      .expect(403);
    await http()
      .post('/compliance/waive')
      .set(auth(stud))
      .send({ courseId: 'a', userId: 'b' })
      .expect(403);
  });

  it('computes every status from facts and time, not from the stored status', async () => {
    const { admin, learners } = await seed();
    const res = await http()
      .get('/compliance/learners?pageSize=100')
      .set(auth(admin))
      .expect(200);
    expect(res.body.total).toBe(8);
    const status = Object.fromEntries(
      res.body.items.map((i: any) => [i.userId, i.status]),
    );
    expect(status[learners.compliant.userId]).toBe('compliant');
    expect(status[learners.expiring_soon.userId]).toBe('expiring_soon');
    expect(status[learners.in_grace_period.userId]).toBe('in_grace_period');
    expect(status[learners.non_compliant.userId]).toBe('non_compliant');
    expect(status[learners.in_progress.userId]).toBe('in_progress');
    expect(status[learners.not_started.userId]).toBe('not_started');
    expect(status[learners.waived.userId]).toBe('waived');
    expect(status[learners.derived.userId]).toBe('in_grace_period'); // 370d ago + 12 months = ~-5d, grace 14
    const derived = res.body.items.find(
      (i: any) => i.userId === learners.derived.userId,
    );
    expect(new Date(derived.validUntil).getTime()).toBeGreaterThan(
      Date.now() - 20 * DAY,
    );
  });

  it('overview, courses summary and learners filter/pagination agree', async () => {
    const { admin, course } = await seed();
    await addMember(app, prisma, admin.workspaceId, 'STUDENT', 'norec');
    const ov = (
      await http().get('/compliance/overview').set(auth(admin)).expect(200)
    ).body;
    expect(ov).toEqual({
      compliant: 1,
      expiring_soon: 1,
      in_grace_period: 2,
      non_compliant: 1,
      in_progress: 1,
      not_started: 1,
      waived: 1,
      no_record: 1,
    });
    const courses = (
      await http().get('/compliance/courses').set(auth(admin)).expect(200)
    ).body;
    expect(courses).toHaveLength(1);
    expect(courses[0]).toMatchObject({
      id: course.id,
      totalLearners: 8,
      compliantCount: 1,
      expiringSoonCount: 1,
      gracePeriodCount: 2,
      nonCompliantCount: 1,
      inProgressCount: 1,
      notStartedCount: 1,
      waivedCount: 1,
      complianceRate: 25,
    });
    const grace = await http()
      .get('/compliance/learners?status=in_grace_period')
      .set(auth(admin))
      .expect(200);
    expect(grace.body.total).toBe(2);
    const p1 = await http()
      .get('/compliance/learners?pageSize=3&page=3')
      .set(auth(admin))
      .expect(200);
    expect(p1.body.items).toHaveLength(2);
    await http()
      .get('/compliance/learners?status=bogus')
      .set(auth(admin))
      .expect(400);
    await http()
      .get(`/compliance/learners?courseId=${course.id}`)
      .set(auth(admin))
      .expect(200);
  });

  it('create-course validates input and records caller as instructor', async () => {
    const a = await signupTenant(app, 'compcreate');
    await http()
      .post('/compliance/create-course')
      .set(auth(a))
      .send({})
      .expect(400);
    await http()
      .post('/compliance/create-course')
      .set(auth(a))
      .send({ title: 'T', validityMonths: -1 })
      .expect(400);
    await http()
      .post('/compliance/create-course')
      .set(auth(a))
      .send({ title: 'T', workspaceId: 'x' })
      .expect(400);
    const ok = await http()
      .post('/compliance/create-course')
      .set(auth(a))
      .send({ title: 'Annual', validityMonths: 6, gracePeriodDays: 0 })
      .expect(201);
    expect(ok.body).toMatchObject({
      workspaceId: a.workspaceId,
      instructorId: a.userId,
      type: 'COMPLIANCE',
      validityMonths: 6,
      gracePeriodDays: 0,
    });
    expect(
      (await http().get('/compliance/courses').set(auth(a)).expect(200)).body[0]
        .gracePeriodDays,
    ).toBe(0); // explicit 0 means no grace
  });

  it('reset starts a new cycle, clears progress and enrollment; waive marks the learner waived', async () => {
    const { admin, course, lessons, learners } = await seed();
    const u = learners.compliant.userId;
    await prisma.progress.create({
      data: {
        userId: u,
        lessonId: lessons[0].id,
        completed: true,
        completedAt: now(),
      },
    });
    await prisma.enrollment.updateMany({
      where: { courseId: course.id, userId: u },
      data: { progress: 50, completedAt: now() },
    });
    const r = await http()
      .post('/compliance/reset')
      .set(auth(admin))
      .send({ courseId: course.id, userId: u })
      .expect(200);
    expect(r.body.record).toMatchObject({
      cycleNumber: 2,
      status: 'not_started',
    });
    expect(
      await prisma.progress.count({
        where: { userId: u, lessonId: lessons[0].id },
      }),
    ).toBe(0);
    expect(
      await prisma.enrollment.findFirstOrThrow({
        where: { courseId: course.id, userId: u },
      }),
    ).toMatchObject({ progress: 0, completedAt: null });
    const after = (
      await http()
        .get(`/compliance/learners?courseId=${course.id}&pageSize=100`)
        .set(auth(admin))
        .expect(200)
    ).body.items.find((i: any) => i.userId === u);
    expect(after).toMatchObject({ status: 'not_started', cycleNumber: 2 });
    await http()
      .post('/compliance/waive')
      .set(auth(admin))
      .send({ courseId: course.id, userId: u })
      .expect(200);
    const waived = (
      await http()
        .get(`/compliance/learners?courseId=${course.id}&pageSize=100`)
        .set(auth(admin))
        .expect(200)
    ).body.items.find((i: any) => i.userId === u);
    expect(waived.status).toBe('waived');
    expect(
      await prisma.courseCompletionRecord.count({
        where: { courseId: course.id, userId: u },
      }),
    ).toBe(2);
  });

  it('cross-tenant: waive/reset/learners never touch another workspace', async () => {
    const mine = await seed();
    const other = await seed();
    const foreignUser = other.learners.compliant.userId;
    const body = (courseId: string, userId: string) => ({ courseId, userId });
    await http()
      .post('/compliance/waive')
      .set(auth(mine.admin))
      .send(body(other.course.id, foreignUser))
      .expect(404);
    await http()
      .post('/compliance/reset')
      .set(auth(mine.admin))
      .send(body(other.course.id, foreignUser))
      .expect(404);
    await http()
      .post('/compliance/waive')
      .set(auth(mine.admin))
      .send(body(mine.course.id, foreignUser))
      .expect(404); // right course, foreign user
    await http()
      .post('/compliance/reset')
      .set(auth(mine.admin))
      .send(body(mine.course.id, foreignUser))
      .expect(404);
    expect(
      await prisma.courseCompletionRecord.findFirstOrThrow({
        where: { courseId: other.course.id, userId: foreignUser },
      }),
    ).toMatchObject({ cycleNumber: 1, status: 'stale' });
    expect(
      await prisma.courseCompletionRecord.count({
        where: { userId: foreignUser, courseId: mine.course.id },
      }),
    ).toBe(0);
    const l = await http()
      .get(`/compliance/learners?courseId=${other.course.id}`)
      .set(auth(mine.admin))
      .expect(200);
    expect(l.body.total).toBe(0);
    const ov = (
      await http().get('/compliance/overview').set(auth(mine.admin)).expect(200)
    ).body;
    expect(Object.values(ov).reduce((a: number, b: any) => a + b, 0)).toBe(8);
  });

  it('removed members drop out of compliance reports', async () => {
    const { admin, learners, course } = await seed();
    await prisma.workspaceMember.deleteMany({
      where: {
        workspaceId: admin.workspaceId,
        userId: learners.compliant.userId,
      },
    });
    const l = await http()
      .get(`/compliance/learners?courseId=${course.id}&pageSize=100`)
      .set(auth(admin))
      .expect(200);
    expect(l.body.total).toBe(7);
  });
});
