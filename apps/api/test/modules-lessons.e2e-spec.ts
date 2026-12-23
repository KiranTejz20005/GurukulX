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

describe('Modules & lessons (e2e)', () => {
  let c: Ctx;
  let app: INestApplication;
  beforeAll(async () => {
    c = await setupCtx();
    app = c.app;
  });
  afterAll(() => app.close());

  const orders = async (courseId: string) =>
    (
      await c.prisma.module.findMany({
        where: { courseId },
        orderBy: { order: 'asc' },
      })
    ).map((m) => [m.title, m.order]);

  it('requires auth and STAFF role for mutations', async () => {
    const course = await mkCourse(app, c.admin);
    await api(app)
      .post(`/courses/${course.id}/modules`)
      .send({ title: 'x' })
      .expect(401);
    await api(app)
      .post(`/courses/${course.id}/modules`)
      .set(auth(c.student))
      .send({ title: 'x' })
      .expect(403);
    const m = await mkModule(app, c.admin, course.id);
    await api(app)
      .post(`/modules/${m.id}/lessons`)
      .set(auth(c.student))
      .send({ title: 'x' })
      .expect(403);
    await api(app)
      .delete(`/courses/${course.id}/modules/${m.id}`)
      .set(auth(c.student))
      .expect(403);
  });

  it('modules: create/insert/reorder/bulk reorder/delete keep contiguous order', async () => {
    const course = await mkCourse(app, c.instructor);
    const a = await mkModule(app, c.instructor, course.id, 'A');
    const b = await mkModule(app, c.instructor, course.id, 'B');
    const d = await mkModule(app, c.instructor, course.id, 'D');
    expect(await orders(course.id)).toEqual([
      ['A', 0],
      ['B', 1],
      ['D', 2],
    ]);
    await api(app)
      .post(`/courses/${course.id}/modules`)
      .set(auth(c.instructor))
      .send({ title: 'C', order: 2 })
      .expect(201);
    expect(await orders(course.id)).toEqual([
      ['A', 0],
      ['B', 1],
      ['C', 2],
      ['D', 3],
    ]);
    await api(app)
      .patch(`/courses/${course.id}/modules/${d.id}/reorder`)
      .set(auth(c.instructor))
      .send({ order: 0 })
      .expect(200);
    expect(await orders(course.id)).toEqual([
      ['D', 0],
      ['A', 1],
      ['B', 2],
      ['C', 3],
    ]);
    await api(app)
      .patch(`/courses/${course.id}/modules/${a.id}/reorder`)
      .set(auth(c.instructor))
      .send({ order: 99 })
      .expect(200);
    expect(await orders(course.id)).toEqual([
      ['D', 0],
      ['B', 1],
      ['C', 2],
      ['A', 3],
    ]);
    // bulk reorder
    const all = await c.prisma.module.findMany({
      where: { courseId: course.id },
    });
    const byTitle = Object.fromEntries(all.map((m) => [m.title, m.id]));
    await api(app)
      .put(`/courses/${course.id}/modules/reorder`)
      .set(auth(c.instructor))
      .send({ moduleIds: [byTitle.A, byTitle.B] })
      .expect(400); // incomplete list
    await api(app)
      .put(`/courses/${course.id}/modules/reorder`)
      .set(auth(c.instructor))
      .send({ moduleIds: [byTitle.A, byTitle.B, byTitle.C, byTitle.D] })
      .expect(200);
    expect(await orders(course.id)).toEqual([
      ['A', 0],
      ['B', 1],
      ['C', 2],
      ['D', 3],
    ]);
    await api(app)
      .delete(`/courses/${course.id}/modules/${b.id}`)
      .set(auth(c.instructor))
      .expect(200);
    expect(await orders(course.id)).toEqual([
      ['A', 0],
      ['C', 1],
      ['D', 2],
    ]);
    await api(app)
      .patch(`/courses/${course.id}/modules/${a.id}`)
      .set(auth(c.instructor))
      .send({ title: 'A2' })
      .expect(200);
    await api(app)
      .patch(`/courses/${course.id}/modules/${a.id}/reorder`)
      .set(auth(c.instructor))
      .send({ order: -1 })
      .expect(400);
    await api(app)
      .post(`/courses/${course.id}/modules`)
      .set(auth(c.instructor))
      .send({})
      .expect(400);
  });

  it('lessons: CRUD, validation, reorder, compaction on delete', async () => {
    const course = await mkCourse(app, c.instructor);
    const m = await mkModule(app, c.instructor, course.id);
    await api(app)
      .post(`/modules/${m.id}/lessons`)
      .set(auth(c.instructor))
      .send({ title: 'x', type: 'BOGUS' })
      .expect(400);
    await api(app)
      .post(`/modules/${m.id}/lessons`)
      .set(auth(c.instructor))
      .send({ title: 'x', userId: 'u' })
      .expect(400);
    const l1 = await mkLesson(app, c.instructor, m.id, {
      title: 'L1',
      type: 'VIDEO',
      videoUrl: 'https://v/1',
    });
    const l2 = await mkLesson(app, c.instructor, m.id, { title: 'L2' });
    const l3 = await mkLesson(app, c.instructor, m.id, { title: 'L3' });
    expect([l1.order, l2.order, l3.order]).toEqual([0, 1, 2]);
    expect(l1.type).toBe('VIDEO');
    expect(l2.type).toBe('TEXT');
    expect(l2.isPublished).toBe(false);

    await api(app)
      .patch(`/modules/${m.id}/lessons/${l3.id}/reorder`)
      .set(auth(c.instructor))
      .send({ order: 0 })
      .expect(200);
    let titles = (
      await api(app)
        .get(`/modules/${m.id}/lessons`)
        .set(auth(c.instructor))
        .expect(200)
    ).body.map((l: any) => [l.title, l.order]);
    expect(titles).toEqual([
      ['L3', 0],
      ['L1', 1],
      ['L2', 2],
    ]);
    await api(app)
      .put(`/modules/${m.id}/lessons/reorder`)
      .set(auth(c.instructor))
      .send({ lessonIds: [l1.id, l2.id, l3.id] })
      .expect(200);
    await api(app)
      .put(`/modules/${m.id}/lessons/reorder`)
      .set(auth(c.instructor))
      .send({ lessonIds: [l1.id] })
      .expect(400);

    const up = await api(app)
      .patch(`/modules/${m.id}/lessons/${l2.id}`)
      .set(auth(c.instructor))
      .send({ title: 'L2b', isPublished: true, content: 'hello' })
      .expect(200);
    expect(up.body).toMatchObject({
      title: 'L2b',
      isPublished: true,
      content: 'hello',
    });
    await api(app)
      .delete(`/modules/${m.id}/lessons/${l1.id}`)
      .set(auth(c.instructor))
      .expect(200);
    titles = (
      await api(app)
        .get(`/modules/${m.id}/lessons`)
        .set(auth(c.instructor))
        .expect(200)
    ).body.map((l: any) => l.order);
    expect(titles).toEqual([0, 1]);
  });

  it('lessons: quiz and assignment authoring with validation; students never see answers or drafts', async () => {
    const course = await mkCourse(app, c.instructor, { published: true });
    const m = await mkModule(app, c.instructor, course.id);
    const bad = {
      title: 'Q',
      type: 'QUIZ',
      quiz: {
        questions: [{ text: 'q', options: ['a', 'b'], correctAnswer: 'zzz' }],
      },
    };
    await api(app)
      .post(`/modules/${m.id}/lessons`)
      .set(auth(c.instructor))
      .send(bad)
      .expect(400);
    await api(app)
      .post(`/modules/${m.id}/lessons`)
      .set(auth(c.instructor))
      .send({
        title: 'T',
        type: 'TEXT',
        quiz: { questions: [{ text: 'q', correctAnswer: 'a' }] },
      })
      .expect(400);
    const ok = await api(app)
      .post(`/modules/${m.id}/lessons`)
      .set(auth(c.instructor))
      .send({
        title: 'Quiz',
        type: 'QUIZ',
        isPublished: true,
        quiz: {
          passingScore: 50,
          questions: [
            { id: 'q1', text: '2+2', options: ['3', '4'], correctAnswer: '4' },
          ],
        },
      })
      .expect(201);
    expect(ok.body.quiz.questions[0].correctAnswer).toBe('4'); // staff see answers
    const draft = await mkLesson(app, c.instructor, m.id, {
      title: 'Draft',
      content: 'x',
    });

    const listS = (
      await api(app)
        .get(`/modules/${m.id}/lessons`)
        .set(auth(c.student))
        .expect(200)
    ).body;
    expect(listS).toHaveLength(1);
    expect(JSON.stringify(listS)).not.toContain('correctAnswer');
    await api(app)
      .get(`/modules/${m.id}/lessons/${draft.id}`)
      .set(auth(c.student))
      .expect(404);
    const oneS = (
      await api(app)
        .get(`/modules/${m.id}/lessons/${ok.body.id}`)
        .set(auth(c.student))
        .expect(200)
    ).body;
    expect(oneS.quiz).toBeUndefined();

    // PUT quiz only on QUIZ lessons
    await api(app)
      .put(`/modules/${m.id}/lessons/${draft.id}/quiz`)
      .set(auth(c.instructor))
      .send({ questions: [{ text: 'q', correctAnswer: 'a' }] })
      .expect(400);
    await api(app)
      .put(`/modules/${m.id}/lessons/${ok.body.id}/quiz`)
      .set(auth(c.instructor))
      .send({
        passingScore: 80,
        questions: [{ text: 'new', correctAnswer: ['x', 'y'] }],
      })
      .expect(200);
    const asg = await mkLesson(app, c.instructor, m.id, {
      title: 'A',
      type: 'ASSIGNMENT',
    });
    const putA = await api(app)
      .put(`/modules/${m.id}/lessons/${asg.id}/assignment`)
      .set(auth(c.instructor))
      .send({ prompt: 'Write', dueDate: '2030-01-01T00:00:00.000Z' })
      .expect(200);
    expect(putA.body.assignment.prompt).toBe('Write');
    await api(app)
      .put(`/modules/${m.id}/lessons/${asg.id}/assignment`)
      .set(auth(c.instructor))
      .send({ prompt: 'Write', dueDate: 'notadate' })
      .expect(400);
  });

  it('students cannot read modules of an unpublished course', async () => {
    const course = await mkCourse(app, c.instructor);
    const m = await mkModule(app, c.instructor, course.id);
    await api(app)
      .get(`/courses/${course.id}/modules`)
      .set(auth(c.student))
      .expect(404);
    await api(app)
      .get(`/courses/${course.id}/modules/${m.id}`)
      .set(auth(c.student))
      .expect(404);
    await api(app)
      .get(`/modules/${m.id}/lessons`)
      .set(auth(c.student))
      .expect(404);
    await api(app)
      .get(`/courses/${course.id}/modules`)
      .set(auth(c.instructor))
      .expect(200);
  });

  it('CROSS-TENANT: B cannot touch A modules/lessons (404) and A data is unchanged', async () => {
    const course = await mkCourse(app, c.admin, { published: true });
    const m = await mkModule(app, c.admin, course.id, 'Keep');
    const l = await mkLesson(app, c.admin, m.id, { title: 'Keep L' });
    const B = c.other;
    await api(app)
      .get(`/courses/${course.id}/modules`)
      .set(auth(B))
      .expect(404);
    await api(app)
      .post(`/courses/${course.id}/modules`)
      .set(auth(B))
      .send({ title: 'evil' })
      .expect(404);
    await api(app)
      .patch(`/courses/${course.id}/modules/${m.id}`)
      .set(auth(B))
      .send({ title: 'evil' })
      .expect(404);
    await api(app)
      .patch(`/courses/${course.id}/modules/${m.id}/reorder`)
      .set(auth(B))
      .send({ order: 0 })
      .expect(404);
    await api(app)
      .put(`/courses/${course.id}/modules/reorder`)
      .set(auth(B))
      .send({ moduleIds: [m.id] })
      .expect(404);
    await api(app)
      .delete(`/courses/${course.id}/modules/${m.id}`)
      .set(auth(B))
      .expect(404);
    await api(app).get(`/modules/${m.id}/lessons`).set(auth(B)).expect(404);
    await api(app)
      .post(`/modules/${m.id}/lessons`)
      .set(auth(B))
      .send({ title: 'evil' })
      .expect(404);
    await api(app)
      .patch(`/modules/${m.id}/lessons/${l.id}`)
      .set(auth(B))
      .send({ title: 'evil' })
      .expect(404);
    await api(app)
      .delete(`/modules/${m.id}/lessons/${l.id}`)
      .set(auth(B))
      .expect(404);
    // wrong parent chain inside the same tenant
    const other = await mkCourse(app, c.admin);
    await api(app)
      .get(`/courses/${other.id}/modules/${m.id}`)
      .set(auth(c.admin))
      .expect(404);
    expect(
      (await c.prisma.module.findUnique({ where: { id: m.id } }))?.title,
    ).toBe('Keep');
    expect(
      (await c.prisma.lesson.findUnique({ where: { id: l.id } }))?.title,
    ).toBe('Keep L');
    expect(
      await c.prisma.module.count({ where: { courseId: course.id } }),
    ).toBe(1);
  });

  describe('two people editing one lesson', () => {
    let url: string;
    const save = (who: { accessToken: string }, body: object) =>
      api(app).patch(url).set(auth(who)).send(body);
    const stored = async () =>
      (await api(app).get(url).set(auth(c.admin)).expect(200)).body as {
        title: string;
        content: string | null;
        revision: number;
      };
    beforeEach(async () => {
      const course = await mkCourse(app, c.instructor);
      const m = await mkModule(app, c.instructor, course.id);
      const l = await mkLesson(app, c.instructor, m.id, {
        title: 'L',
        type: 'QUIZ',
      });
      url = `/modules/${m.id}/lessons/${l.id}`;
    });
    const quiz = {
      questions: [{ text: 'Q', options: ['a', 'b'], correctAnswer: 'a' }],
    };

    it('refuses a save based on an older revision and changes nothing', async () => {
      expect((await stored()).revision).toBe(1);
      await save(c.admin, { content: 'first', revision: 1 }).expect(200);
      const res = await save(c.instructor, {
        title: 'late',
        quiz,
        revision: 1,
      }).expect(409);
      expect((res.body as { message: string }).message).toMatch(
        /someone else/i,
      );
      expect(await stored()).toMatchObject({
        title: 'L',
        content: 'first',
        revision: 2,
        quiz: null,
      });
      await save(c.instructor, { title: 'late', revision: 2 }).expect(200);
      expect(await stored()).toMatchObject({ title: 'late', content: 'first' });
    });

    it('lets exactly one of several simultaneous saves through', async () => {
      const codes = await Promise.all(
        [1, 2, 3, 4].map(
          async (n) =>
            (await save(c.admin, { content: `v${n}`, revision: 1 })).status,
        ),
      );
      expect(codes.sort()).toEqual([200, 409, 409, 409]);
      expect((await stored()).revision).toBe(2);
    });

    it('still accepts clients that send no revision', async () => {
      await save(c.admin, { content: 'x' }).expect(200);
      await save(c.instructor, { content: 'y' }).expect(200);
      expect(await stored()).toMatchObject({ content: 'y', revision: 3 });
    });

    it('counts quiz changes, but not publishing or a refused save', async () => {
      await save(c.admin, { isPublished: true }).expect(200);
      await save(c.admin, { type: 'VIDEO', quiz }).expect(400);
      expect((await stored()).revision).toBe(1);
      await api(app)
        .put(`${url}/quiz`)
        .set(auth(c.admin))
        .send(quiz)
        .expect(200);
      expect((await stored()).revision).toBe(2);
      await save(c.admin, { revision: 0 }).expect(400);
    });

    it('answers 404, not 409, for a lesson that is gone', async () => {
      await api(app).delete(url).set(auth(c.admin)).expect(200);
      await save(c.instructor, { content: 'x', revision: 1 }).expect(404);
    });
  });
});
