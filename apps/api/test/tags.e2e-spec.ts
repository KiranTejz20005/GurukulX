import { INestApplication } from '@nestjs/common';
import { api, auth, Ctx, mkCourse, setupCtx } from './lms-helpers';

describe('Tags (e2e)', () => {
  let c: Ctx;
  let app: INestApplication;
  beforeAll(async () => {
    c = await setupCtx();
    app = c.app;
  });
  afterAll(() => app.close());

  it('401 / 403 / 400', async () => {
    await api(app).get('/tags').expect(401);
    await api(app)
      .post('/tags')
      .set(auth(c.student))
      .send({ name: 'x' })
      .expect(403);
    await api(app)
      .post('/tags/groups')
      .set(auth(c.student))
      .send({ name: 'x' })
      .expect(403);
    await api(app).post('/tags').set(auth(c.admin)).send({}).expect(400);
    await api(app)
      .post('/tags')
      .set(auth(c.admin))
      .send({ name: 'x', color: 'red' })
      .expect(400);
    await api(app)
      .post('/tags/groups')
      .set(auth(c.admin))
      .send({ name: 'g', selectionMode: 'MANY' })
      .expect(400);
  });

  it('groups and tags CRUD; students can read', async () => {
    const g = (
      await api(app)
        .post('/tags/groups')
        .set(auth(c.instructor))
        .send({ name: 'Level', selectionMode: 'SINGLE' })
        .expect(201)
    ).body;
    const t = (
      await api(app)
        .post('/tags')
        .set(auth(c.instructor))
        .send({ name: 'Beginner', groupId: g.id, color: '#112233' })
        .expect(201)
    ).body;
    expect(t.group.id).toBe(g.id);
    await api(app)
      .post('/tags')
      .set(auth(c.instructor))
      .send({ name: 'beginner' })
      .expect(409); // duplicate name
    const upd = (
      await api(app)
        .put(`/tags/${t.id}`)
        .set(auth(c.instructor))
        .send({ name: 'Newbie' })
        .expect(200)
    ).body;
    expect(upd.name).toBe('Newbie');
    const groups = (
      await api(app).get('/tags/groups').set(auth(c.student)).expect(200)
    ).body;
    expect(groups.find((x: any) => x.id === g.id).tags).toHaveLength(1);
    const detached = (
      await api(app)
        .put(`/tags/${t.id}`)
        .set(auth(c.instructor))
        .send({ groupId: null })
        .expect(200)
    ).body;
    expect(detached.groupId).toBeNull();
    await api(app).delete(`/tags/${t.id}`).set(auth(c.instructor)).expect(200);
    await api(app)
      .delete(`/tags/groups/${g.id}`)
      .set(auth(c.instructor))
      .expect(200);
    await api(app)
      .delete(`/tags/groups/${g.id}`)
      .set(auth(c.instructor))
      .expect(404);
  });

  it('assign/remove tags on courses; SINGLE group keeps one tag per course', async () => {
    const course = await mkCourse(app, c.admin);
    const g = (
      await api(app)
        .post('/tags/groups')
        .set(auth(c.admin))
        .send({ name: 'Single', selectionMode: 'SINGLE' })
        .expect(201)
    ).body;
    const t1 = (
      await api(app)
        .post('/tags')
        .set(auth(c.admin))
        .send({ name: 'T-one', groupId: g.id })
        .expect(201)
    ).body;
    const t2 = (
      await api(app)
        .post('/tags')
        .set(auth(c.admin))
        .send({ name: 'T-two', groupId: g.id })
        .expect(201)
    ).body;
    const free = (
      await api(app)
        .post('/tags')
        .set(auth(c.admin))
        .send({ name: 'T-free' })
        .expect(201)
    ).body;
    await api(app)
      .post(`/tags/courses/${course.id}/tags/${t1.id}`)
      .set(auth(c.admin))
      .expect(200);
    await api(app)
      .post(`/tags/courses/${course.id}/tags/${t1.id}`)
      .set(auth(c.admin))
      .expect(200); // idempotent
    await api(app)
      .post(`/tags/courses/${course.id}/tags/${free.id}`)
      .set(auth(c.admin))
      .expect(200);
    await api(app)
      .post(`/tags/courses/${course.id}/tags/${t2.id}`)
      .set(auth(c.admin))
      .expect(200);
    let rows = await c.prisma.courseTag.findMany({
      where: { courseId: course.id },
    });
    expect(rows.map((r) => r.tagId).sort()).toEqual([free.id, t2.id].sort());
    const full = (
      await api(app).get(`/courses/${course.id}`).set(auth(c.admin)).expect(200)
    ).body;
    expect(full.tags).toHaveLength(2);
    await api(app)
      .post(`/tags/courses/${course.id}/tags/${t2.id}`)
      .set(auth(c.student))
      .expect(403);
    await api(app)
      .delete(`/tags/courses/${course.id}/tags/${free.id}`)
      .set(auth(c.admin))
      .expect(200);
    rows = await c.prisma.courseTag.findMany({
      where: { courseId: course.id },
    });
    expect(rows).toHaveLength(1);
  });

  it('CROSS-TENANT: no reads/writes across tenants and no cross-attachment on either side', async () => {
    const aCourse = await mkCourse(app, c.admin);
    const aTag = (
      await api(app)
        .post('/tags')
        .set(auth(c.admin))
        .send({ name: 'A-tag' })
        .expect(201)
    ).body;
    const aGroup = (
      await api(app)
        .post('/tags/groups')
        .set(auth(c.admin))
        .send({ name: 'A-group' })
        .expect(201)
    ).body;
    const B = c.other;
    const bCourse = await mkCourse(app, B);
    const bTag = (
      await api(app)
        .post('/tags')
        .set(auth(B))
        .send({ name: 'B-tag' })
        .expect(201)
    ).body;

    // B's tag onto A's course (course side) and A's tag onto B's course (tag side) -> 404
    await api(app)
      .post(`/tags/courses/${aCourse.id}/tags/${bTag.id}`)
      .set(auth(c.admin))
      .expect(404);
    await api(app)
      .post(`/tags/courses/${bCourse.id}/tags/${aTag.id}`)
      .set(auth(c.admin))
      .expect(404);
    await api(app)
      .post(`/tags/courses/${aCourse.id}/tags/${aTag.id}`)
      .set(auth(B))
      .expect(404);
    await api(app)
      .post(`/tags/courses/${bCourse.id}/tags/${aTag.id}`)
      .set(auth(B))
      .expect(404);
    await api(app)
      .delete(`/tags/courses/${aCourse.id}/tags/${aTag.id}`)
      .set(auth(B))
      .expect(404);
    expect(
      await c.prisma.courseTag.count({
        where: { OR: [{ courseId: aCourse.id }, { courseId: bCourse.id }] },
      }),
    ).toBe(0);

    // tag in A's group created by B / moved into foreign group
    await api(app)
      .post('/tags')
      .set(auth(B))
      .send({ name: 'sneaky', groupId: aGroup.id })
      .expect(404);
    await api(app)
      .put(`/tags/${bTag.id}`)
      .set(auth(B))
      .send({ groupId: aGroup.id })
      .expect(404);
    await api(app)
      .put(`/tags/${aTag.id}`)
      .set(auth(B))
      .send({ name: 'hacked' })
      .expect(404);
    await api(app).delete(`/tags/${aTag.id}`).set(auth(B)).expect(404);
    await api(app)
      .put(`/tags/groups/${aGroup.id}`)
      .set(auth(B))
      .send({ name: 'hacked' })
      .expect(404);
    await api(app).delete(`/tags/groups/${aGroup.id}`).set(auth(B)).expect(404);

    const listB = (await api(app).get('/tags').set(auth(B)).expect(200)).body;
    expect(listB.map((t: any) => t.id)).toEqual([bTag.id]);
    expect(
      (await c.prisma.tag.findUnique({ where: { id: aTag.id } }))?.name,
    ).toBe('A-tag');
    expect(
      (await c.prisma.tagGroup.findUnique({ where: { id: aGroup.id } }))?.name,
    ).toBe('A-group');
  });
});
