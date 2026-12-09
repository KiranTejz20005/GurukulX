import { INestApplication } from '@nestjs/common';
import { api, auth, Ctx, mkCourse, setupCtx } from './lms-helpers';

describe('Courses (e2e)', () => {
  let c: Ctx;
  let app: INestApplication;
  beforeAll(async () => {
    c = await setupCtx();
    app = c.app;
  });
  afterAll(() => app.close());

  it('401 without a token, and spoofed headers do not help', async () => {
    await api(app).get('/courses').expect(401);
    await api(app)
      .post('/courses')
      .set('x-workspace-id', c.admin.workspaceId)
      .set('x-user-id', c.admin.userId)
      .send({ title: 'x' })
      .expect(401);
  });

  it('instructor creates a course owned by the token user, unpublished by default', async () => {
    const course = await mkCourse(app, c.instructor, {
      title: 'Intro to Rust',
      description: 'd',
    });
    expect(course.workspaceId).toBe(c.admin.workspaceId);
    expect(course.instructorId).toBe(c.instructor.userId);
    expect(course.published).toBe(false);
    expect(course.slug).toBe('intro-to-rust');
  });

  it('validates input (400) incl. unknown fields and bad enums', async () => {
    await api(app).post('/courses').set(auth(c.admin)).send({}).expect(400);
    await api(app)
      .post('/courses')
      .set(auth(c.admin))
      .send({ title: 'x', type: 'NOPE' })
      .expect(400);
    await api(app)
      .post('/courses')
      .set(auth(c.admin))
      .send({ title: 'x', workspaceId: c.other.workspaceId })
      .expect(400);
    await api(app).get('/courses?page=0').set(auth(c.admin)).expect(400);
    await api(app).get('/courses?pageSize=1000').set(auth(c.admin)).expect(400);
  });

  it('STUDENT cannot create/update/delete/publish (403)', async () => {
    const course = await mkCourse(app, c.admin);
    await api(app)
      .post('/courses')
      .set(auth(c.student))
      .send({ title: 'nope' })
      .expect(403);
    await api(app)
      .patch(`/courses/${course.id}`)
      .set(auth(c.student))
      .send({ title: 'nope' })
      .expect(403);
    await api(app)
      .post(`/courses/${course.id}/publish`)
      .set(auth(c.student))
      .expect(403);
    await api(app)
      .delete(`/courses/${course.id}`)
      .set(auth(c.student))
      .expect(403);
  });

  it('students never see unpublished courses or lesson bodies; publish/unpublish toggles visibility', async () => {
    const course = await mkCourse(app, c.instructor, {
      title: 'Hidden Course',
    });
    const m = (
      await api(app)
        .post(`/courses/${course.id}/modules`)
        .set(auth(c.instructor))
        .send({ title: 'M' })
        .expect(201)
    ).body;
    await api(app)
      .post(`/modules/${m.id}/lessons`)
      .set(auth(c.instructor))
      .send({ title: 'L1', content: 'SECRET BODY', isPublished: true })
      .expect(201);
    await api(app)
      .post(`/modules/${m.id}/lessons`)
      .set(auth(c.instructor))
      .send({ title: 'Draft L', content: 'x' })
      .expect(201);

    await api(app)
      .get(`/courses/${course.id}`)
      .set(auth(c.student))
      .expect(404);
    await api(app)
      .get('/courses/hidden-course')
      .set(auth(c.student))
      .expect(404);
    const list = (
      await api(app).get('/courses').set(auth(c.student)).expect(200)
    ).body;
    expect(list.find((x: any) => x.id === course.id)).toBeUndefined();

    await api(app)
      .post(`/courses/${course.id}/publish`)
      .set(auth(c.instructor))
      .expect(200);
    const seen = (
      await api(app)
        .get(`/courses/${course.id}`)
        .set(auth(c.student))
        .expect(200)
    ).body;
    expect(seen.published).toBe(true);
    expect(seen.modules[0].lessons).toHaveLength(1); // draft lesson hidden
    expect(JSON.stringify(seen)).not.toContain('SECRET BODY');
    // slug lookup works too
    await api(app)
      .get('/courses/hidden-course')
      .set(auth(c.student))
      .expect(200);

    const staffView = (
      await api(app)
        .get(`/courses/${course.id}`)
        .set(auth(c.instructor))
        .expect(200)
    ).body;
    expect(staffView.modules[0].lessons).toHaveLength(2);
    expect(JSON.stringify(staffView)).toContain('SECRET BODY');

    await api(app)
      .post(`/courses/${course.id}/unpublish`)
      .set(auth(c.instructor))
      .expect(200);
    await api(app)
      .get(`/courses/${course.id}`)
      .set(auth(c.student))
      .expect(404);
  });

  it('lists with filters, header total and pagination', async () => {
    await mkCourse(app, c.admin, { title: 'ZZ-filter-one', published: true });
    await mkCourse(app, c.admin, { title: 'ZZ-filter-two' });
    const r = await api(app)
      .get('/courses?q=zz-filter&pageSize=1')
      .set(auth(c.admin))
      .expect(200);
    expect(r.body).toHaveLength(1);
    expect(r.headers['x-total-count']).toBe('2');
    const pub = await api(app)
      .get('/courses?q=zz-filter&published=true')
      .set(auth(c.admin))
      .expect(200);
    expect(pub.body).toHaveLength(1);
    const asStudent = await api(app)
      .get('/courses?q=zz-filter')
      .set(auth(c.student))
      .expect(200);
    expect(asStudent.body).toHaveLength(1); // students only get published
  });

  it('update and delete work', async () => {
    const course = await mkCourse(app, c.admin);
    const up = await api(app)
      .patch(`/courses/${course.id}`)
      .set(auth(c.instructor))
      .send({ title: 'Renamed', type: 'COMPLIANCE' })
      .expect(200);
    expect(up.body.title).toBe('Renamed');
    expect(up.body.type).toBe('COMPLIANCE');
    await api(app)
      .delete(`/courses/${course.id}`)
      .set(auth(c.instructor))
      .expect(200);
    await api(app)
      .get(`/courses/${course.id}`)
      .set(auth(c.instructor))
      .expect(404);
  });

  it('CROSS-TENANT: tenant B cannot read, update, publish or delete tenant A courses', async () => {
    const course = await mkCourse(app, c.admin, {
      title: 'A private',
      published: true,
    });
    await api(app).get(`/courses/${course.id}`).set(auth(c.other)).expect(404);
    await api(app)
      .patch(`/courses/${course.id}`)
      .set(auth(c.other))
      .send({ title: 'hacked' })
      .expect(404);
    await api(app)
      .post(`/courses/${course.id}/unpublish`)
      .set(auth(c.other))
      .expect(404);
    await api(app)
      .delete(`/courses/${course.id}`)
      .set(auth(c.other))
      .expect(404);
    const listB = (
      await api(app).get('/courses').set(auth(c.other)).expect(200)
    ).body;
    expect(listB.find((x: any) => x.id === course.id)).toBeUndefined();
    const row = await c.prisma.course.findUnique({ where: { id: course.id } });
    expect(row?.title).toBe('A private');
    expect(row?.published).toBe(true);
  });
});
