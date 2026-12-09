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
import { addMember } from './helpers';

describe('Enrollments / learner experience (e2e)', () => {
  let c: Ctx;
  let app: INestApplication;
  let course: any;
  let text1: any;
  let quizL: any;
  let asgL: any;
  let draftL: any;
  beforeAll(async () => {
    c = await setupCtx();
    app = c.app;
    course = await mkCourse(app, c.instructor, { title: 'Learner Course' });
    const m = await mkModule(app, c.instructor, course.id);
    text1 = await mkLesson(app, c.instructor, m.id, {
      title: 'Intro',
      content: 'BODY-1',
      isPublished: true,
    });
    quizL = await mkLesson(app, c.instructor, m.id, {
      title: 'Quiz',
      type: 'QUIZ',
      isPublished: true,
      quiz: {
        passingScore: 50,
        questions: [
          {
            id: 'q1',
            text: '2+2?',
            options: ['3', '4'],
            correctAnswer: '4',
            points: 10,
          },
          {
            id: 'q2',
            text: 'Pick primes',
            options: ['2', '3', '4'],
            correctAnswer: ['2', '3'],
            points: 10,
          },
        ],
      },
    });
    asgL = await mkLesson(app, c.instructor, m.id, {
      title: 'Essay',
      type: 'ASSIGNMENT',
      isPublished: true,
      assignment: { prompt: 'Write it' },
    });
    draftL = await mkLesson(app, c.instructor, m.id, {
      title: 'Draft',
      content: 'DRAFT-BODY',
    });
  });
  afterAll(() => app.close());

  it('401 unauthenticated', async () => {
    await api(app).get('/enrollments/me').expect(401);
    await api(app).post(`/courses/${course.id}/enroll`).expect(401);
  });

  it('students cannot enroll in or read unpublished courses', async () => {
    await api(app)
      .post(`/courses/${course.id}/enroll`)
      .set(auth(c.student))
      .expect(404);
    await api(app)
      .get(`/enrollments/lessons/${text1.id}`)
      .set(auth(c.student))
      .expect(404);
    expect(
      (
        await api(app)
          .get('/enrollments/catalog')
          .set(auth(c.student))
          .expect(200)
      ).body.items.find((x: any) => x.id === course.id),
    ).toBeUndefined();
    await api(app)
      .post(`/courses/${course.id}/publish`)
      .set(auth(c.instructor))
      .expect(200);
  });

  it('lesson access requires enrollment; drafts are never visible to students', async () => {
    await api(app)
      .get(`/enrollments/lessons/${text1.id}`)
      .set(auth(c.student))
      .expect(403);
    await api(app)
      .post(`/enrollments/lessons/${text1.id}/complete`)
      .set(auth(c.student))
      .send({})
      .expect(403);
    const cat = (
      await api(app)
        .get('/enrollments/catalog?q=learner')
        .set(auth(c.student))
        .expect(200)
    ).body;
    expect(cat.items[0]).toMatchObject({
      id: course.id,
      enrolled: false,
      progress: 0,
    });

    const e1 = (
      await api(app)
        .post(`/courses/${course.id}/enroll`)
        .set(auth(c.student))
        .expect(200)
    ).body;
    expect(e1.created).toBe(true);
    expect(e1.userId).toBe(c.student.userId);
    const e2 = (
      await api(app)
        .post(`/courses/${course.id}/enroll`)
        .set(auth(c.student))
        .expect(200)
    ).body;
    expect(e2.created).toBe(false);
    expect(e2.id).toBe(e1.id);
    expect(
      await c.prisma.enrollment.count({
        where: { courseId: course.id, userId: c.student.userId },
      }),
    ).toBe(1);

    const l = (
      await api(app)
        .get(`/enrollments/lessons/${text1.id}`)
        .set(auth(c.student))
        .expect(200)
    ).body;
    expect(l.content).toBe('BODY-1');
    await api(app)
      .get(`/enrollments/lessons/${draftL.id}`)
      .set(auth(c.student))
      .expect(404);
    const mine = (
      await api(app).get('/enrollments/me').set(auth(c.student)).expect(200)
    ).body;
    expect(mine.total).toBe(1);
    expect(mine.items[0].course.id).toBe(course.id);
  });

  it('quiz is hidden from students, graded server-side, persisted; failing does not complete', async () => {
    const view = (
      await api(app)
        .get(`/enrollments/lessons/${quizL.id}`)
        .set(auth(c.student))
        .expect(200)
    ).body;
    expect(JSON.stringify(view)).not.toContain('correctAnswer');
    expect(view.quiz.questions).toHaveLength(2);
    expect(view.quiz.questions[1].multiple).toBe(true);
    // staff do see answers
    const staffView = (
      await api(app)
        .get(`/enrollments/lessons/${quizL.id}`)
        .set(auth(c.instructor))
        .expect(200)
    ).body;
    expect(staffView.quiz.questions[0].correctAnswer).toBe('4');

    // userId in body is rejected (identity only from token)
    await api(app)
      .post(`/enrollments/lessons/${quizL.id}/quiz/submit`)
      .set(auth(c.student))
      .send({ userId: 'x', answers: {} })
      .expect(400);
    await api(app)
      .post(`/enrollments/lessons/${quizL.id}/quiz/submit`)
      .set(auth(c.student))
      .send({})
      .expect(400);

    const fail = (
      await api(app)
        .post(`/enrollments/lessons/${quizL.id}/quiz/submit`)
        .set(auth(c.student))
        .send({ answers: { q1: '3', q2: ['2'] } })
        .expect(200)
    ).body;
    expect(fail).toMatchObject({
      passed: false,
      percentage: 0,
      score: 0,
      totalPoints: 20,
      lessonCompleted: false,
    });
    expect(JSON.stringify(fail)).not.toContain('correctAnswer');
    await api(app)
      .post(`/enrollments/lessons/${quizL.id}/complete`)
      .set(auth(c.student))
      .send({})
      .expect(400); // must pass first

    const pass = (
      await api(app)
        .post(`/enrollments/lessons/${quizL.id}/quiz/submit`)
        .set(auth(c.student))
        .send({ answers: { q1: ' 4 ', q2: ['3', '2'] } })
        .expect(200)
    ).body;
    expect(pass).toMatchObject({
      passed: true,
      percentage: 100,
      lessonCompleted: true,
    });
    const attempts = await c.prisma.quizAttempt.findMany({
      where: { userId: c.student.userId, quizId: quizL.quiz.id },
    });
    expect(attempts).toHaveLength(2);
    expect(attempts.map((a) => a.passed).sort()).toEqual([false, true]);
    expect(pass.progress).toBe(33); // 1 of 3 published lessons
  });

  it('completion drives progress %, resume, completedAt and certificate issuance (once)', async () => {
    let resume = (
      await api(app)
        .get(`/enrollments/courses/${course.id}/resume`)
        .set(auth(c.student))
        .expect(200)
    ).body;
    expect(resume.nextLesson.id).toBe(text1.id);
    expect(resume.lastCompletedLesson.id).toBe(quizL.id);

    const done = (
      await api(app)
        .post(`/enrollments/lessons/${text1.id}/complete`)
        .set(auth(c.student))
        .send({})
        .expect(200)
    ).body;
    expect(done.progress).toBe(67);
    expect(done.courseCompleted).toBe(false);
    resume = (
      await api(app)
        .get(`/enrollments/courses/${course.id}/resume`)
        .set(auth(c.student))
        .expect(200)
    ).body;
    expect(resume.nextLesson.id).toBe(asgL.id);

    await api(app)
      .post(`/enrollments/lessons/${asgL.id}/complete`)
      .set(auth(c.student))
      .send({})
      .expect(400); // needs submission
    await api(app)
      .post(`/enrollments/lessons/${asgL.id}/assignment/submit`)
      .set(auth(c.student))
      .send({})
      .expect(400);
    const sub = (
      await api(app)
        .post(`/enrollments/lessons/${asgL.id}/assignment/submit`)
        .set(auth(c.student))
        .send({ content: 'My essay' })
        .expect(201)
    ).body;
    expect(sub.submission.userId).toBe(c.student.userId);
    expect(sub.progress).toBe(100);
    expect(sub.courseCompleted).toBe(true);
    expect(sub.certificate.certificateNumber).toMatch(
      /^GX-\d{4}-[0-9A-F]{12}$/,
    );

    const enr = await c.prisma.enrollment.findFirst({
      where: { userId: c.student.userId, courseId: course.id },
    });
    expect(enr?.progress).toBe(100);
    expect(enr?.completedAt).not.toBeNull();
    expect(
      await c.prisma.progress.count({
        where: { userId: c.student.userId, completed: true },
      }),
    ).toBe(3);

    // re-completing does not duplicate the certificate
    await api(app)
      .post(`/enrollments/lessons/${text1.id}/complete`)
      .set(auth(c.student))
      .send({})
      .expect(200);
    await api(app)
      .post(`/enrollments/courses/${course.id}/certificate`)
      .set(auth(c.student))
      .expect(200);
    expect(
      await c.prisma.certificate.count({
        where: { userId: c.student.userId, courseId: course.id },
      }),
    ).toBe(1);

    const certs = (
      await api(app)
        .get('/enrollments/certificates/me')
        .set(auth(c.student))
        .expect(200)
    ).body;
    expect(certs.total).toBe(1);
    expect(certs.items[0].workspaceId).toBe(c.admin.workspaceId);
    const one = (
      await api(app)
        .get(`/enrollments/certificates/${certs.items[0].certificateNumber}`)
        .set(auth(c.student))
        .expect(200)
    ).body;
    expect(one.course.title).toBe('Learner Course');

    const detail = (
      await api(app)
        .get(`/enrollments/me/${course.id}`)
        .set(auth(c.student))
        .expect(200)
    ).body;
    expect(detail.modules[0].lessons.every((l: any) => l.completed)).toBe(true);
    expect(detail.resume).toBeNull();
  });

  it('instructor grades; students cannot; certificates are private to their owner', async () => {
    const list = (
      await api(app)
        .get(`/enrollments/assignments/${asgL.assignment.id}/submissions`)
        .set(auth(c.instructor))
        .expect(200)
    ).body;
    expect(list.total).toBe(1);
    const sid = list.items[0].id;
    await api(app)
      .get(`/enrollments/assignments/${asgL.assignment.id}/submissions`)
      .set(auth(c.student))
      .expect(403);
    await api(app)
      .patch(`/enrollments/submissions/${sid}/grade`)
      .set(auth(c.student))
      .send({ grade: 100 })
      .expect(403);
    await api(app)
      .patch(`/enrollments/submissions/${sid}/grade`)
      .set(auth(c.instructor))
      .send({ grade: 101 })
      .expect(400);
    const g = (
      await api(app)
        .patch(`/enrollments/submissions/${sid}/grade`)
        .set(auth(c.instructor))
        .send({ grade: 88 })
        .expect(200)
    ).body;
    expect(g.grade).toBe(88);

    const num = (
      await c.prisma.certificate.findFirstOrThrow({
        where: { userId: c.student.userId },
      })
    ).certificateNumber;
    const peer = await addMember(
      app,
      c.prisma,
      c.admin.workspaceId,
      'STUDENT',
      'peer',
    );
    await api(app)
      .get(`/enrollments/certificates/${num}`)
      .set(auth(peer))
      .expect(404);
    await api(app)
      .get(`/enrollments/certificates/${num}`)
      .set(auth(c.instructor))
      .expect(200); // staff may
    const roster = (
      await api(app)
        .get(`/enrollments/courses/${course.id}/roster`)
        .set(auth(c.instructor))
        .expect(200)
    ).body;
    expect(roster.total).toBe(1);
    await api(app)
      .get(`/enrollments/courses/${course.id}/roster`)
      .set(auth(c.student))
      .expect(403);
  });

  it('unpublishing hides the course from learners again', async () => {
    await api(app)
      .post(`/courses/${course.id}/unpublish`)
      .set(auth(c.instructor))
      .expect(200);
    await api(app)
      .get(`/enrollments/lessons/${text1.id}`)
      .set(auth(c.student))
      .expect(404);
    await api(app)
      .post(`/courses/${course.id}/publish`)
      .set(auth(c.instructor))
      .expect(200);
  });

  it('CROSS-TENANT: B (even enrolled in its own course) cannot reach A lessons, enroll in A courses, grade A submissions or read A certificates', async () => {
    const B = c.other;
    await api(app)
      .post(`/courses/${course.id}/enroll`)
      .set(auth(B))
      .expect(404);
    await api(app)
      .get(`/enrollments/lessons/${text1.id}`)
      .set(auth(B))
      .expect(404); // admin of B: staff but other tenant
    await api(app)
      .post(`/enrollments/lessons/${text1.id}/complete`)
      .set(auth(B))
      .send({})
      .expect(404);
    await api(app)
      .post(`/enrollments/lessons/${quizL.id}/quiz/submit`)
      .set(auth(B))
      .send({ answers: {} })
      .expect(404);
    await api(app)
      .get(`/enrollments/courses/${course.id}/resume`)
      .set(auth(B))
      .expect(404);
    await api(app)
      .get(`/enrollments/courses/${course.id}/roster`)
      .set(auth(B))
      .expect(404);
    const sid = (
      await c.prisma.submission.findFirstOrThrow({
        where: { userId: c.student.userId },
      })
    ).id;
    await api(app)
      .patch(`/enrollments/submissions/${sid}/grade`)
      .set(auth(B))
      .send({ grade: 1 })
      .expect(404);
    await api(app)
      .get(`/enrollments/assignments/${asgL.assignment.id}/submissions`)
      .set(auth(B))
      .expect(404);
    const num = (
      await c.prisma.certificate.findFirstOrThrow({
        where: { userId: c.student.userId },
      })
    ).certificateNumber;
    await api(app)
      .get(`/enrollments/certificates/${num}`)
      .set(auth(B))
      .expect(404);
    expect(
      (await c.prisma.submission.findUnique({ where: { id: sid } }))?.grade,
    ).toBe(88);
    expect(
      (await api(app).get('/enrollments/catalog').set(auth(B)).expect(200)).body
        .items,
    ).toHaveLength(0);
    expect(
      (await api(app).get('/enrollments/me').set(auth(B)).expect(200)).body
        .total,
    ).toBe(0);
  });
});
