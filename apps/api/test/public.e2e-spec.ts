import { INestApplication } from '@nestjs/common';
import {
  api,
  auth,
  Ctx,
  mkCourse,
  mkLesson,
  mkModule,
  setupCtx,
} from './lms-helpers';

describe('Public org pages (e2e)', () => {
  let c: Ctx;
  let app: INestApplication;
  let slugA: string;
  let slugB: string;
  let pub: any;
  let draft: any;
  let lessons: any[];
  beforeAll(async () => {
    c = await setupCtx();
    app = c.app;
    slugA = (
      await c.prisma.workspace.findUniqueOrThrow({
        where: { id: c.admin.workspaceId },
      })
    ).slug;
    slugB = (
      await c.prisma.workspace.findUniqueOrThrow({
        where: { id: c.other.workspaceId },
      })
    ).slug;
    await c.prisma.workspace.update({
      where: { id: c.admin.workspaceId },
      data: { branding: JSON.stringify({ primaryColor: '#ff0000' }) },
    });
    pub = await mkCourse(app, c.instructor, {
      title: 'Public Course',
      description: 'desc',
      published: true,
    });
    draft = await mkCourse(app, c.instructor, { title: 'Secret Draft' });
    const m = await mkModule(app, c.instructor, pub.id, 'Mod 1');
    lessons = [
      await mkLesson(app, c.instructor, m.id, {
        title: 'Free',
        type: 'TEXT',
        content: 'FREE-BODY',
        isPublished: true,
        isPreview: true,
      }),
      await mkLesson(app, c.instructor, m.id, {
        title: 'Paid',
        type: 'VIDEO',
        content: 'PAID-BODY',
        videoUrl: 'https://v/paid',
        isPublished: true,
      }),
      await mkLesson(app, c.instructor, m.id, {
        title: 'Draft lesson',
        content: 'DRAFT-BODY',
      }),
    ];
    await mkLesson(
      app,
      c.instructor,
      (await mkModule(app, c.instructor, draft.id)).id,
      { title: 'x', isPublished: true },
    );
  });
  afterAll(() => app.close());

  it('workspace by slug: name+branding only, no members/emails; unknown slug 404', async () => {
    const r = (await api(app).get(`/public/workspaces/${slugA}`).expect(200))
      .body;
    expect(r).toEqual({
      name: expect.any(String),
      slug: slugA,
      branding: { primaryColor: '#ff0000' },
      courseCount: 1,
    });
    expect(JSON.stringify(r)).not.toContain('@example.com');
    await api(app).get('/public/workspaces/does-not-exist').expect(404);
  });

  it('lists only published courses of that workspace', async () => {
    const r = (
      await api(app).get(`/public/workspaces/${slugA}/courses`).expect(200)
    ).body;
    expect(r.total).toBe(1);
    expect(r.items[0]).toMatchObject({
      id: pub.id,
      slug: 'public-course',
      moduleCount: 1,
      lessonCount: 2,
    });
    expect(JSON.stringify(r)).not.toContain('Secret Draft');
    expect(
      (
        await api(app)
          .get(`/public/workspaces/${slugA}/courses?q=zzz`)
          .expect(200)
      ).body.total,
    ).toBe(0);
    await api(app)
      .get(`/public/workspaces/${slugA}/courses?page=0`)
      .expect(400);
  });

  it('course by id or slug: outline of published lessons, body only for the preview lesson', async () => {
    for (const key of [pub.id, 'public-course']) {
      const r = (
        await api(app)
          .get(`/public/workspaces/${slugA}/courses/${key}`)
          .expect(200)
      ).body;
      expect(r.modules[0].lessons.map((l: any) => l.title)).toEqual([
        'Free',
        'Paid',
      ]);
      expect(r.modules[0].lessons[0]).toMatchObject({
        isPreview: true,
        content: 'FREE-BODY',
      });
      expect(r.modules[0].lessons[1].isPreview).toBe(false);
      const s = JSON.stringify(r);
      expect(s).not.toContain('PAID-BODY');
      expect(s).not.toContain('https://v/paid');
      expect(s).not.toContain('DRAFT-BODY');
      expect(s).not.toContain('@example.com');
      expect(s).not.toContain(c.admin.workspaceId);
    }
    await api(app)
      .get(`/public/workspaces/${slugA}/courses/${draft.id}`)
      .expect(404);
    await api(app)
      .get(`/public/workspaces/${slugA}/courses/secret-draft`)
      .expect(404);
  });

  it('only lessons flagged isPreview expose their body; instructors can toggle it', async () => {
    const paid = lessons[1];
    await api(app)
      .patch(`/modules/${paid.moduleId}/lessons/${paid.id}`)
      .set(auth(c.instructor))
      .send({ isPreview: true })
      .expect(200);
    let r = (
      await api(app)
        .get(`/public/workspaces/${slugA}/courses/${pub.id}`)
        .expect(200)
    ).body;
    expect(r.modules[0].lessons[1]).toMatchObject({
      isPreview: true,
      content: 'PAID-BODY',
    });
    await api(app)
      .patch(`/modules/${paid.moduleId}/lessons/${paid.id}`)
      .set(auth(c.instructor))
      .send({ isPreview: false })
      .expect(200);
    await api(app)
      .patch(`/modules/${paid.moduleId}/lessons/${paid.id}`)
      .set(auth(c.student))
      .send({ isPreview: true })
      .expect(403);
    r = (
      await api(app)
        .get(`/public/workspaces/${slugA}/courses/${pub.id}`)
        .expect(200)
    ).body;
    expect(JSON.stringify(r)).not.toContain('PAID-BODY');
  });

  it('CROSS-TENANT: a course is not reachable through another tenant slug; public routes ignore bad tokens', async () => {
    await api(app)
      .get(`/public/workspaces/${slugB}/courses/${pub.id}`)
      .expect(404);
    await api(app)
      .get(`/public/workspaces/${slugB}/courses/public-course`)
      .expect(404);
    expect(
      (await api(app).get(`/public/workspaces/${slugB}/courses`).expect(200))
        .body.total,
    ).toBe(0);
    await api(app)
      .get(`/public/workspaces/${slugA}`)
      .set('Authorization', 'Bearer garbage')
      .expect(200);
  });

  it('certificate verification is public and reveals only name/course/org', async () => {
    const e = await c.prisma.enrollment.create({
      data: { userId: c.student.userId, courseId: pub.id },
    });
    expect(e.id).toBeTruthy();
    const cert = await c.prisma.certificate.create({
      data: {
        workspaceId: c.admin.workspaceId,
        userId: c.student.userId,
        courseId: pub.id,
        certificateNumber: `GX-TEST-${Date.now()}`,
      },
    });
    const r = (
      await api(app)
        .get(`/public/certificates/${cert.certificateNumber}`)
        .expect(200)
    ).body;
    expect(r).toMatchObject({ valid: true, courseTitle: 'Public Course' });
    expect(JSON.stringify(r)).not.toContain('@example.com');
    await api(app).get('/public/certificates/GX-NOPE').expect(404);
    void auth;
  });
});
