import request from 'supertest';
import { randomBytes } from 'crypto';
import {
  api,
  auth,
  Ctx,
  mkCourse,
  mkLesson,
  mkModule,
  setupCtx,
} from './lms-helpers';
import { addMember, signupTenant } from './helpers';
import { sha256 } from '../src/auth/jwt-auth.guard';

/** Each test reproduces a defect found in the production-readiness audit. */
describe('audit regressions', () => {
  let c: Ctx;
  beforeAll(async () => {
    c = await setupCtx();
  });
  afterAll(async () => {
    await c.app.close();
  });

  const http = () => api(c.app);
  const published = async (type = 'SELF_PACED', lessons = 1) => {
    const course = await mkCourse(c.app, c.instructor, {
      published: true,
      type,
    });
    const mod = await mkModule(c.app, c.instructor, course.id);
    const ls: { id: string }[] = [];
    for (let i = 0; i < lessons; i++)
      ls.push(
        await mkLesson(c.app, c.instructor, mod.id, {
          title: `L${i}`,
          isPublished: true,
        }),
      );
    return { course, mod, lessons: ls };
  };
  const enroll = (courseId: string, who: { accessToken: string }) =>
    http().post(`/courses/${courseId}/enroll`).set(auth(who)).expect(200);
  const complete = (lessonId: string, who: { accessToken: string }) =>
    http()
      .post(`/enrollments/lessons/${lessonId}/complete`)
      .set(auth(who))
      .send({ completed: true });
  const apiKey = async (body: Record<string, unknown> = {}) =>
    (
      await http()
        .post('/api-keys')
        .set(auth(c.admin))
        .send({ name: 'k', ...body })
        .expect(201)
    ).body.key as string;

  describe('authentication', () => {
    it('an API key cannot be exchanged for a full user session', async () => {
      const key = await apiKey();
      const r = await http()
        .post('/auth/switch-workspace')
        .set('x-api-key', key)
        .send({ workspaceId: c.admin.workspaceId });
      expect(r.status).toBe(403);
      expect(r.body.accessToken).toBeUndefined();
    });

    it('API key scopes are enforced', async () => {
      const key = await apiKey({ scopes: ['courses:read'] });
      await http().get('/courses').set('x-api-key', key).expect(200);
      await http()
        .post('/courses')
        .set('x-api-key', key)
        .send({ title: 'nope' })
        .expect(403);
      await http().get('/audience/members').set('x-api-key', key).expect(403);
    });

    it('refresh keeps the workspace the session was switched to', async () => {
      const u = await addMember(
        c.app,
        c.prisma,
        c.admin.workspaceId,
        'STUDENT',
        'multi',
      );
      const sw = await http()
        .post('/auth/switch-workspace')
        .set(auth(u))
        .send({ workspaceId: c.admin.workspaceId })
        .expect(200);
      const r = await http()
        .post('/auth/refresh')
        .send({ refreshToken: sw.body.refreshToken })
        .expect(200);
      expect(r.body.workspaceId).toBe(c.admin.workspaceId);
    });

    it('two tabs refreshing with the same token both stay signed in', async () => {
      const u = await signupTenant(c.app, 'tabs');
      const go = () =>
        http().post('/auth/refresh').send({ refreshToken: u.refreshToken });
      const [a, b] = await Promise.all([go(), go()]);
      expect([a.status, b.status]).toEqual([200, 200]);
      const late = await go(); // a slow third tab, moments later
      expect(late.status).toBe(200);
      const next = await http()
        .post('/auth/refresh')
        .send({ refreshToken: a.body.refreshToken });
      expect(next.status).toBe(200);
    });

    it('a password reset invalidates every other outstanding reset link', async () => {
      const u = await signupTenant(c.app, 'reset');
      const [t1, t2] = [1, 2].map(() => randomBytes(16).toString('hex'));
      for (const t of [t1, t2])
        await c.prisma.passwordResetToken.create({
          data: {
            userId: u.userId,
            tokenHash: sha256(t),
            expiresAt: new Date(Date.now() + 60_000),
          },
        });
      const reset = (token: string) =>
        http()
          .post('/auth/reset-password')
          .send({ token, newPassword: 'NewPassw0rd' });
      await reset(t1).expect(200);
      await reset(t2).expect(400);
    });
  });

  describe('learning data integrity', () => {
    it('finishing the last two lessons at the same moment reaches 100% with one certificate', async () => {
      for (let round = 0; round < 6; round++) {
        const { course, lessons } = await published('SELF_PACED', 4);
        await enroll(course.id, c.student);
        const rs = await Promise.all(
          lessons.map((l) => complete(l.id, c.student)),
        );
        expect(rs.map((r) => r.status)).toEqual([200, 200, 200, 200]);
        const e = await c.prisma.enrollment.findFirstOrThrow({
          where: { courseId: course.id, userId: c.student.userId },
        });
        expect(e.progress).toBe(100);
        expect(e.completedAt).not.toBeNull();
        expect(
          await c.prisma.certificate.count({
            where: { courseId: course.id, userId: c.student.userId },
          }),
        ).toBe(1);
      }
    });

    it('removing the only unfinished lesson completes the learner', async () => {
      const { course, mod, lessons } = await published('SELF_PACED', 2);
      await enroll(course.id, c.student);
      await complete(lessons[0].id, c.student).expect(200);
      await http()
        .delete(`/modules/${mod.id}/lessons/${lessons[1].id}`)
        .set(auth(c.instructor))
        .expect(200);
      const e = await c.prisma.enrollment.findFirstOrThrow({
        where: { courseId: course.id, userId: c.student.userId },
      });
      expect(e.progress).toBe(100);
    });

    it('a course with assignment submissions can be deleted', async () => {
      const course = await mkCourse(c.app, c.instructor, { published: true });
      const mod = await mkModule(c.app, c.instructor, course.id);
      const l = await mkLesson(c.app, c.instructor, mod.id, {
        type: 'ASSIGNMENT',
        isPublished: true,
        assignment: { prompt: 'Write' },
      });
      await enroll(course.id, c.student);
      await http()
        .post(`/enrollments/lessons/${l.id}/assignment/submit`)
        .set(auth(c.student))
        .send({ content: 'mine' })
        .expect(201);
      await http()
        .delete(`/courses/${course.id}`)
        .set(auth(c.instructor))
        .expect(200);
    });

    it('recertifying a compliance course issues a new certificate', async () => {
      const { course, lessons } = await published('COMPLIANCE', 1);
      await enroll(course.id, c.student);
      const first = await complete(lessons[0].id, c.student).expect(200);
      await http()
        .post('/compliance/reset')
        .set(auth(c.admin))
        .send({ courseId: course.id, userId: c.student.userId })
        .expect((r) => expect(r.status).toBeLessThan(300));
      const second = await complete(lessons[0].id, c.student).expect(200);
      expect(second.body.certificate.certificateNumber).not.toBe(
        first.body.certificate.certificateNumber,
      );
      expect(
        await c.prisma.certificate.count({
          where: {
            courseId: course.id,
            userId: c.student.userId,
            status: 'ACTIVE',
          },
        }),
      ).toBe(1);
    });

    it('a shared course link survives renaming the course', async () => {
      const course = await mkCourse(c.app, c.instructor, {
        title: `Stable ${randomBytes(3).toString('hex')}`,
        published: true,
      });
      await http()
        .patch(`/courses/${course.id}`)
        .set(auth(c.instructor))
        .send({ title: 'Completely different' })
        .expect(200);
      const r = await http()
        .get(`/courses/${course.slug}`)
        .set(auth(c.instructor));
      expect(r.status).toBe(200);
      expect(r.body.id).toBe(course.id);
    });
  });

  describe('authorization', () => {
    it('students cannot browse the workspace media library', async () => {
      await http().get('/media').set(auth(c.student)).expect(403);
    });

    it('marking a notification read only affects the reader', async () => {
      await mkCourse(c.app, c.instructor);
      const list = async (who: { accessToken: string }) =>
        (await http().get('/notifications').set(auth(who)).expect(200)).body;
      const before = await list(c.instructor);
      expect(before.unreadCount).toBeGreaterThan(0);
      await http()
        .patch('/notifications/mark-all-read')
        .set(auth(c.admin))
        .expect(200);
      expect((await list(c.admin)).unreadCount).toBe(0);
      expect((await list(c.instructor)).unreadCount).toBe(before.unreadCount);
    });
  });

  describe('input handling', () => {
    const cases: [string, unknown][] = [
      ['null title', { title: null }],
      ['NUL byte', { title: 'a\u0000b' }],
      ['whitespace-only title', { title: '    ' }],
    ];
    it.each(cases)('%s is a 400, not a server error', async (_n, body) => {
      const course = await mkCourse(c.app, c.instructor);
      const r = await request(c.app.getHttpServer())
        .patch(`/courses/${course.id}`)
        .set(auth(c.instructor))
        .send(body as object);
      expect(r.status).toBe(400);
    });
  });
});
