import { INestApplication } from '@nestjs/common';
import { api, auth, Ctx, mkCourse, setupCtx } from './lms-helpers';

describe('Programs (e2e)', () => {
  let c: Ctx;
  let app: INestApplication;
  beforeAll(async () => {
    c = await setupCtx();
    app = c.app;
  });
  afterAll(() => app.close());

  it('401 / 403 / 400', async () => {
    await api(app).get('/programs').expect(401);
    await api(app)
      .post('/programs')
      .set(auth(c.student))
      .send({ title: 'x' })
      .expect(403);
    await api(app).post('/programs').set(auth(c.admin)).send({}).expect(400);
    await api(app)
      .post('/programs')
      .set(auth(c.admin))
      .send({ title: 'x', courseIds: 'nope' })
      .expect(400);
  });

  it('creates with ordered courses, reorders, adds/removes with contiguous order', async () => {
    const c1 = await mkCourse(app, c.admin, { published: true });
    const c2 = await mkCourse(app, c.admin, { published: true });
    const c3 = await mkCourse(app, c.admin);
    const p = (
      await api(app)
        .post('/programs')
        .set(auth(c.instructor))
        .send({ title: 'Path', courseIds: [c2.id, c1.id] })
        .expect(201)
    ).body;
    expect(p.published).toBe(false);
    expect(p.courses.map((x: any) => [x.courseId, x.order])).toEqual([
      [c2.id, 0],
      [c1.id, 1],
    ]);
    await api(app)
      .post('/programs')
      .set(auth(c.admin))
      .send({ title: 'dup', courseIds: [c1.id, c1.id] })
      .expect(400);

    let r = (
      await api(app)
        .post(`/programs/${p.id}/courses`)
        .set(auth(c.instructor))
        .send({ courseId: c3.id })
        .expect(201)
    ).body;
    expect(r.courses.map((x: any) => x.courseId)).toEqual([
      c2.id,
      c1.id,
      c3.id,
    ]);
    await api(app)
      .post(`/programs/${p.id}/courses`)
      .set(auth(c.instructor))
      .send({ courseId: c3.id })
      .expect(201); // idempotent
    r = (
      await api(app)
        .put(`/programs/${p.id}/courses`)
        .set(auth(c.instructor))
        .send({ courseIds: [c3.id, c1.id, c2.id] })
        .expect(200)
    ).body;
    expect(r.courses.map((x: any) => x.courseId)).toEqual([
      c3.id,
      c1.id,
      c2.id,
    ]);
    r = (
      await api(app)
        .delete(`/programs/${p.id}/courses/${c1.id}`)
        .set(auth(c.instructor))
        .expect(200)
    ).body;
    expect(r.courses.map((x: any) => [x.courseId, x.order])).toEqual([
      [c3.id, 0],
      [c2.id, 1],
    ]);
    await api(app)
      .delete(`/programs/${p.id}/courses/${c1.id}`)
      .set(auth(c.instructor))
      .expect(404);
    r = (
      await api(app)
        .patch(`/programs/${p.id}`)
        .set(auth(c.instructor))
        .send({ title: 'Path 2', published: true })
        .expect(200)
    ).body;
    expect(r.title).toBe('Path 2');
  });

  it('students only see published programs and published courses inside', async () => {
    const pub = await mkCourse(app, c.admin, { published: true });
    const draft = await mkCourse(app, c.admin);
    const p = (
      await api(app)
        .post('/programs')
        .set(auth(c.admin))
        .send({ title: 'Vis', courseIds: [pub.id, draft.id], published: false })
        .expect(201)
    ).body;
    await api(app).get(`/programs/${p.id}`).set(auth(c.student)).expect(404);
    expect(
      (
        await api(app).get('/programs').set(auth(c.student)).expect(200)
      ).body.find((x: any) => x.id === p.id),
    ).toBeUndefined();
    await api(app)
      .patch(`/programs/${p.id}`)
      .set(auth(c.admin))
      .send({ published: true })
      .expect(200);
    const seen = (
      await api(app).get(`/programs/${p.id}`).set(auth(c.student)).expect(200)
    ).body;
    expect(seen.courses.map((x: any) => x.courseId)).toEqual([pub.id]);
  });

  it('CROSS-TENANT: B cannot read/modify A programs, and cannot attach A courses to B programs', async () => {
    const aCourse = await mkCourse(app, c.admin, { published: true });
    const p = (
      await api(app)
        .post('/programs')
        .set(auth(c.admin))
        .send({ title: 'A prog', courseIds: [aCourse.id], published: true })
        .expect(201)
    ).body;
    const B = c.other;
    await api(app).get(`/programs/${p.id}`).set(auth(B)).expect(404);
    await api(app)
      .patch(`/programs/${p.id}`)
      .set(auth(B))
      .send({ title: 'evil' })
      .expect(404);
    await api(app)
      .put(`/programs/${p.id}/courses`)
      .set(auth(B))
      .send({ courseIds: [] })
      .expect(404);
    await api(app)
      .delete(`/programs/${p.id}/courses/${aCourse.id}`)
      .set(auth(B))
      .expect(404);
    await api(app).delete(`/programs/${p.id}`).set(auth(B)).expect(404);
    // B program referencing A course => 404, nothing created link
    const bp = (
      await api(app)
        .post('/programs')
        .set(auth(B))
        .send({ title: 'B prog' })
        .expect(201)
    ).body;
    await api(app)
      .post('/programs')
      .set(auth(B))
      .send({ title: 'B2', courseIds: [aCourse.id] })
      .expect(404);
    await api(app)
      .post(`/programs/${bp.id}/courses`)
      .set(auth(B))
      .send({ courseId: aCourse.id })
      .expect(404);
    await api(app)
      .patch(`/programs/${bp.id}`)
      .set(auth(B))
      .send({ courseIds: [aCourse.id] })
      .expect(404);
    expect(
      await c.prisma.programCourse.count({ where: { programId: bp.id } }),
    ).toBe(0);
    expect(
      await c.prisma.program.count({
        where: { workspaceId: B.workspaceId, title: 'B2' },
      }),
    ).toBe(0);
    const still = await c.prisma.program.findUnique({
      where: { id: p.id },
      include: { courses: true },
    });
    expect(still?.title).toBe('A prog');
    expect(still?.courses).toHaveLength(1);
    // delete works for owner
    await api(app).delete(`/programs/${p.id}`).set(auth(c.admin)).expect(200);
  });
});
