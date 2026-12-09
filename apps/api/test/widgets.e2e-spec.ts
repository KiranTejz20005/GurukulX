import { INestApplication } from '@nestjs/common';
import { api, auth, Ctx, mkCourse, setupCtx } from './lms-helpers';

describe('Widgets (e2e)', () => {
  let c: Ctx;
  let app: INestApplication;
  beforeAll(async () => {
    c = await setupCtx();
    app = c.app;
  });
  afterAll(() => app.close());

  it('401 / 403 / 400', async () => {
    await api(app).get('/widgets').expect(401);
    await api(app).get('/widgets').set(auth(c.student)).expect(403);
    await api(app)
      .post('/widgets')
      .set(auth(c.student))
      .send({ name: 'x' })
      .expect(403);
    await api(app).post('/widgets').set(auth(c.admin)).send({}).expect(400);
    await api(app)
      .post('/widgets')
      .set(auth(c.admin))
      .send({ name: 'x', theme: 'neon' })
      .expect(400);
    await api(app)
      .post('/widgets')
      .set(auth(c.admin))
      .send({ name: 'x', primaryColor: 'blue' })
      .expect(400);
  });

  it('create/update/versions/delete and public embed shows only published courses', async () => {
    const pub = await mkCourse(app, c.admin, { published: true, title: 'Pub' });
    const draft = await mkCourse(app, c.admin, { title: 'Draft' });
    const w = (
      await api(app)
        .post('/widgets')
        .set(auth(c.instructor))
        .send({ name: 'Embed', courseIds: [pub.id, draft.id], layout: 'list' })
        .expect(201)
    ).body;
    expect(w.courses.map((x: any) => x.courseId)).toEqual([pub.id, draft.id]);
    expect(w.versions).toHaveLength(1);
    const u = (
      await api(app)
        .put(`/widgets/${w.id}`)
        .set(auth(c.instructor))
        .send({ theme: 'light', courseIds: [draft.id, pub.id] })
        .expect(200)
    ).body;
    expect(u.theme).toBe('light');
    expect(u.courses.map((x: any) => x.courseId)).toEqual([draft.id, pub.id]);
    const versions = (
      await api(app)
        .get(`/widgets/${w.id}/versions`)
        .set(auth(c.admin))
        .expect(200)
    ).body;
    expect(versions.map((v: any) => v.version)).toEqual([2, 1]);
    expect(versions[0].config.theme).toBe('light');
    expect(versions[0].config.courses).toEqual([draft.id, pub.id]);

    // public embed: no auth, only published courses, no workspace id
    const embed = (await api(app).get(`/widgets/embed/${w.id}`).expect(200))
      .body;
    expect(embed.courses.map((x: any) => x.id)).toEqual([pub.id]);
    expect(JSON.stringify(embed)).not.toContain(c.admin.workspaceId);
    await api(app).get('/widgets/embed/nope').expect(404);

    const list = (await api(app).get('/widgets').set(auth(c.admin)).expect(200))
      .body;
    expect(list.some((x: any) => x.id === w.id)).toBe(true);
    await api(app).delete(`/widgets/${w.id}`).set(auth(c.admin)).expect(200);
    await api(app).get(`/widgets/${w.id}`).set(auth(c.admin)).expect(404);
  });

  it('CROSS-TENANT: B cannot read/modify A widgets nor add A courses to B widgets', async () => {
    const aCourse = await mkCourse(app, c.admin, { published: true });
    const w = (
      await api(app)
        .post('/widgets')
        .set(auth(c.admin))
        .send({ name: 'A widget', courseIds: [aCourse.id] })
        .expect(201)
    ).body;
    const B = c.other;
    await api(app).get(`/widgets/${w.id}`).set(auth(B)).expect(404);
    await api(app).get(`/widgets/${w.id}/versions`).set(auth(B)).expect(404);
    await api(app)
      .put(`/widgets/${w.id}`)
      .set(auth(B))
      .send({ name: 'hacked' })
      .expect(404);
    await api(app).delete(`/widgets/${w.id}`).set(auth(B)).expect(404);
    await api(app)
      .post('/widgets')
      .set(auth(B))
      .send({ name: 'steal', courseIds: [aCourse.id] })
      .expect(404);
    const bw = (
      await api(app)
        .post('/widgets')
        .set(auth(B))
        .send({ name: 'B widget' })
        .expect(201)
    ).body;
    await api(app)
      .put(`/widgets/${bw.id}`)
      .set(auth(B))
      .send({ courseIds: [aCourse.id] })
      .expect(404);
    expect(
      await c.prisma.widgetCourse.count({ where: { widgetId: bw.id } }),
    ).toBe(0);
    expect(
      await c.prisma.widget.count({
        where: { workspaceId: B.workspaceId, name: 'steal' },
      }),
    ).toBe(0);
    expect(
      (await c.prisma.widget.findUnique({ where: { id: w.id } }))?.name,
    ).toBe('A widget');
    expect(
      (await api(app).get('/widgets').set(auth(B)).expect(200)).body.map(
        (x: any) => x.id,
      ),
    ).toEqual([bw.id]);
  });
});
