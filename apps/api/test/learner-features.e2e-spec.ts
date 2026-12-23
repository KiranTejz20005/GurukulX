import './media-env';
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
import { addMember, CapturingMail, drain } from './helpers';
import { MailService } from '../src/mail/mail.service';
import { describeIf, ensureBucket, MINIO, portOpen } from './integration-env';

type Who = { accessToken: string };

describe('grading, certificates, programs, bulk actions', () => {
  let c: Ctx;
  let mail: CapturingMail;
  beforeAll(async () => {
    c = await setupCtx();
    mail = c.app.get<CapturingMail>(MailService);
  });
  afterAll(() => c.app.close());

  const http = () => api(c.app);
  const enroll = (id: string, who: Who) =>
    http().post(`/courses/${id}/enroll`).set(auth(who)).expect(200);
  const complete = (id: string, who: Who) =>
    http()
      .post(`/enrollments/lessons/${id}/complete`)
      .set(auth(who))
      .send({})
      .expect(200);
  const inbox = async (who: Who) =>
    (await http().get('/notifications').set(auth(who)).expect(200)).body
      .items as {
      type: string;
      link: string;
      message: string;
    }[];
  const courseWith = async (
    lesson: Record<string, unknown> = {},
    course: Record<string, unknown> = {},
  ) => {
    const co = await mkCourse(c.app, c.instructor, {
      published: true,
      ...course,
    });
    const mod = await mkModule(c.app, c.instructor, co.id);
    const l = await mkLesson(c.app, c.instructor, mod.id, {
      isPublished: true,
      ...lesson,
    });
    return { course: co, mod, lesson: l };
  };

  it('grading: queue, feedback, learner notification and email, late flag', async () => {
    const { course, lesson } = await courseWith({
      type: 'ASSIGNMENT',
      assignment: { prompt: 'Essay', dueDate: '2020-01-01T00:00:00.000Z' },
    });
    await enroll(course.id, c.student);
    const submit = (content: string) =>
      http()
        .post(`/enrollments/lessons/${lesson.id}/assignment/submit`)
        .set(auth(c.student))
        .send({ content });
    await submit('draft').expect(201);
    await submit('final').expect(201);
    await submit('   ').expect(400);
    const queue = async (status: string) =>
      (
        await http()
          .get(
            `/enrollments/submissions?status=${status}&courseId=${course.id}`,
          )
          .set(auth(c.instructor))
          .expect(200)
      ).body;
    const open = await queue('ungraded');
    expect(open.total).toBe(1); // the ungraded draft was replaced
    expect(open.items[0]).toMatchObject({
      content: 'final',
      late: true,
      course: { id: course.id },
      user: { id: c.student.userId },
    });
    await http()
      .get('/enrollments/submissions')
      .set(auth(c.student))
      .expect(403);
    expect(
      (await http().get('/enrollments/submissions').set(auth(c.other))).body
        .total,
    ).toBe(0);
    const grade = (body: object, who: Who = c.instructor) =>
      http()
        .patch(`/enrollments/submissions/${open.items[0].id}/grade`)
        .set(auth(who))
        .send(body);
    await grade({ grade: 101 }).expect(400);
    await grade({ grade: 90 }, c.other).expect(404);
    await grade({ grade: 90, feedback: 'Well <b>argued</b>' }).expect(200);
    expect((await queue('ungraded')).total).toBe(0);
    expect((await queue('graded')).items[0].gradedBy.id).toBe(
      c.instructor.userId,
    );
    const mine = await http()
      .get(`/enrollments/lessons/${lesson.id}`)
      .set(auth(c.student))
      .expect(200);
    expect(mine.body.assignment.mySubmission).toMatchObject({
      grade: 90,
      feedback: 'Well <b>argued</b>',
    });
    await drain(c.app);
    const note = (await inbox(c.student)).find((n) => n.type === 'GRADE')!;
    expect(note.message).toContain('90/100');
    expect(note.link).toMatch(
      new RegExp(`^/[^/]+/course/${course.slug}/lesson/${lesson.id}$`),
    );
    expect((await inbox(c.instructor)).some((n) => n.type === 'GRADE')).toBe(
      false,
    );
    // Jobs run side by side, so the "Course completed" email may be sent after this one.
    expect(
      mail.sent.filter(
        (m) => m.to === c.student.email && m.subject.includes('graded'),
      ),
    ).toHaveLength(1);
    // a graded submission is kept: resubmitting creates a new one to grade
    await submit('second try').expect(201);
    expect((await queue('all')).total).toBe(2);
  });

  it('no email after opting out, but the in-app notification still arrives', async () => {
    const s = await addMember(
      c.app,
      c.prisma,
      c.admin.workspaceId,
      'STUDENT',
      'opt',
    );
    await http()
      .patch('/account')
      .set(auth(s))
      .send({ emailNotifications: false })
      .expect(200);
    await drain(c.app);
    const before = mail.sent.filter((m) => m.to === s.email).length;
    const { course, lesson } = await courseWith();
    await enroll(course.id, s);
    await complete(lesson.id, s);
    await drain(c.app);
    expect((await inbox(s)).map((n) => n.type)).toEqual(['CERTIFICATE']);
    expect(mail.sent.filter((m) => m.to === s.email)).toHaveLength(before);
  });

  it('completion is counted in analytics exactly once', async () => {
    const { course, lesson } = await courseWith();
    await enroll(course.id, c.student);
    await complete(lesson.id, c.student);
    await complete(lesson.id, c.student);
    await drain(c.app);
    const f = await http()
      .get(`/analytics/course-funnel?days=7&courseId=${course.id}`)
      .set(auth(c.instructor))
      .expect(200);
    const counts = Object.fromEntries(
      f.body.steps.map((s: any) => [s.name, s.count]),
    );
    expect(counts).toMatchObject({
      'Enrollment Completed': 1,
      'Course Completed': 1,
    });
  });

  it('when the last open lesson is removed the learner finishes the course explicitly', async () => {
    const { course, mod, lesson } = await courseWith();
    const extra = await mkLesson(c.app, c.instructor, mod.id, {
      isPublished: true,
    });
    await enroll(course.id, c.student);
    const claim = () =>
      http()
        .post(`/enrollments/courses/${course.id}/certificate`)
        .set(auth(c.student));
    await complete(lesson.id, c.student);
    await claim().expect(400);
    await http()
      .patch(`/modules/${mod.id}/lessons/${extra.id}`)
      .set(auth(c.instructor))
      .send({ isPublished: false })
      .expect(200);
    const where = { courseId: course.id, userId: c.student.userId };
    // hiding a lesson alone must not hand out certificates
    expect(await c.prisma.certificate.count({ where })).toBe(0);
    const cert = await claim().expect(200);
    expect((await claim().expect(200)).body.id).toBe(cert.body.id);
    const e = await c.prisma.enrollment.findFirstOrThrow({ where });
    expect(e).toMatchObject({ progress: 100 });
    expect(e.completedAt).not.toBeNull();
  });

  it('a certificate can be verified publicly without exposing the email', async () => {
    const { course, lesson } = await courseWith();
    await enroll(course.id, c.student);
    const r = await complete(lesson.id, c.student);
    const number = r.body.certificate.certificateNumber as string;
    const v = await http()
      .get(`/public/certificates/${number.toLowerCase()}`)
      .expect(200);
    expect(v.body).toMatchObject({ valid: true, courseTitle: course.title });
    expect(JSON.stringify(v.body)).not.toContain('@');
    await http().get('/public/certificates/GX-2026-000000000000').expect(404);
  });

  it('resetting progress of a finished compliance course records the next completion', async () => {
    const { course, lesson } = await courseWith({}, { type: 'COMPLIANCE' });
    await enroll(course.id, c.student);
    await complete(lesson.id, c.student);
    await http()
      .post('/audience/reset-progress')
      .set(auth(c.instructor))
      .send({ courseId: course.id, userId: c.student.userId })
      .expect(200);
    await complete(lesson.id, c.student);
    const records = await c.prisma.courseCompletionRecord.findMany({
      where: { courseId: course.id },
      orderBy: { cycleNumber: 'asc' },
    });
    expect(records.map((x) => [x.cycleNumber, x.status])).toEqual([
      [1, 'compliant'],
      [2, 'compliant'],
    ]);
  });

  it('assignment due dates survive edits that do not mention them', async () => {
    const dueDate = '2030-05-01T12:00:00.000Z';
    const { mod, lesson } = await courseWith({
      type: 'ASSIGNMENT',
      assignment: { prompt: 'A', dueDate },
    });
    const put = async (body: object) =>
      (
        await http()
          .put(`/modules/${mod.id}/lessons/${lesson.id}/assignment`)
          .set(auth(c.instructor))
          .send(body)
          .expect(200)
      ).body.assignment.dueDate;
    expect(await put({ prompt: 'B' })).toBe(dueDate);
    expect(await put({ prompt: 'B', dueDate: null })).toBeNull();
  });

  it('programs: joining enrolls in every published course and tracks progress', async () => {
    const one = await courseWith();
    const two = await courseWith();
    const draft = await mkCourse(c.app, c.instructor);
    const p = (
      await http()
        .post('/programs')
        .set(auth(c.instructor))
        .send({
          title: 'Track',
          courseIds: [one.course.id, two.course.id, draft.id],
        })
        .expect(201)
    ).body;
    const join = (who: Who) =>
      http().post(`/programs/${p.id}/enroll`).set(auth(who));
    await join(c.student).expect(404); // not published
    await http()
      .patch(`/programs/${p.id}`)
      .set(auth(c.instructor))
      .send({ published: true })
      .expect(200);
    await join(c.other).expect(404);
    const joined = (await join(c.student).expect(200)).body;
    expect(joined).toMatchObject({
      enrolled: true,
      progress: 0,
      completed: false,
    });
    expect(joined.courses).toHaveLength(2);
    await complete(one.lesson.id, c.student);
    expect((await join(c.student).expect(200)).body.progress).toBe(50);
    await complete(two.lesson.id, c.student);
    const done = (
      await http().get(`/programs/${p.id}`).set(auth(c.student)).expect(200)
    ).body;
    expect(done).toMatchObject({
      progress: 100,
      completed: true,
      learnerCount: 1,
    });
    // another learner sees only their own progress
    const other = await addMember(
      c.app,
      c.prisma,
      c.admin.workspaceId,
      'STUDENT',
      'pg',
    );
    expect(
      (await http().get(`/programs/${p.id}`).set(auth(other))).body,
    ).toMatchObject({ enrolled: false, progress: 0 });
    await http()
      .delete(`/programs/${p.id}/enroll`)
      .set(auth(c.student))
      .expect(200);
    await http()
      .delete(`/programs/${p.id}/enroll`)
      .set(auth(c.student))
      .expect(404);
    expect(
      await c.prisma.enrollment.count({
        where: { userId: c.student.userId, courseId: one.course.id },
      }),
    ).toBe(1);
  });

  it('staff enroll members in bulk by id or email; strangers are reported', async () => {
    const { course } = await courseWith();
    const s = await addMember(
      c.app,
      c.prisma,
      c.admin.workspaceId,
      'STUDENT',
      'bulk',
    );
    const bulk = (body: object, who: Who = c.instructor) =>
      http()
        .post(`/enrollments/courses/${course.id}/bulk`)
        .set(auth(who))
        .send(body);
    await bulk({ userIds: [s.userId] }, c.student).expect(403);
    await bulk({ userIds: [s.userId] }, c.other).expect(404);
    await bulk({}).expect(400);
    const r = await bulk({
      userIds: [s.userId, c.other.userId],
      emails: [c.student.email.toUpperCase(), 'ghost@example.com'],
    }).expect(200);
    expect(r.body).toEqual({
      enrolled: 2,
      alreadyEnrolled: 0,
      notMembers: [c.other.userId, 'ghost@example.com'],
    });
    expect(
      (await bulk({ userIds: [s.userId] }).expect(200)).body,
    ).toMatchObject({
      enrolled: 0,
      alreadyEnrolled: 1,
    });
    await drain(c.app);
    expect(
      (await inbox(s)).filter((n) => n.type === 'ENROLLMENT'),
    ).toHaveLength(1);
    const remove = (who: Who) =>
      http()
        .delete(`/enrollments/courses/${course.id}/roster/${s.userId}`)
        .set(auth(who));
    await remove(c.other).expect(404);
    await remove(c.instructor).expect(200);
    await remove(c.instructor).expect(404);
  });

  it('bulk invitations are queued; accepting joins and enrolls in the chosen courses', async () => {
    const { course } = await courseWith();
    const email = `inv-${randomBytes(4).toString('hex')}@example.com`;
    const invite = (body: object, who: Who = c.instructor) =>
      http().post('/audience/invite/bulk').set(auth(who)).send(body);
    await invite({ emails: ['nope'] }).expect(400);
    await invite({ emails: [email], role: 'ADMIN' }).expect(403);
    await invite({ emails: [email], courseIds: ['missing'] }).expect(404);
    const r = await invite({
      emails: [email, email.toUpperCase(), c.student.email],
      courseIds: [course.id],
    }).expect(202);
    expect(r.body).toEqual({ queued: 1, alreadyMembers: [c.student.email] });
    await drain(c.app);
    const token = /accept-invite\?token=([\w-]+)/.exec(
      mail.last(email)!.text,
    )![1];
    const accept = () =>
      http()
        .post('/auth/accept-invite')
        .send({ token, name: 'New', password: 'Passw0rdTest' });
    const both = await Promise.all([accept(), accept()]);
    expect(both.map((x) => x.status).sort()).toEqual([200, 400]); // single use, even in parallel
    const ok = both.find((x) => x.status === 200)!;
    expect(ok.body.user.emailVerified).toBe(true);
    const mine = await http()
      .get('/enrollments/me')
      .set(auth(ok.body))
      .expect(200);
    expect(mine.body.items.map((e: any) => e.course.id)).toEqual([course.id]);
  });

  it('answering a post notifies its author only', async () => {
    const forum = (
      await http()
        .post('/forums')
        .set(auth(c.instructor))
        .send({ title: 'Help' })
        .expect(201)
    ).body;
    const post = async (who: Who, body: object) =>
      (
        await http()
          .post(`/forums/${forum.id}/posts`)
          .set(auth(who))
          .send(body)
          .expect(201)
      ).body;
    const q = await post(c.student, { content: 'Question?' });
    await post(c.student, { content: 'bump', parentId: q.id });
    await post(c.instructor, { content: 'Answer', parentId: q.id });
    await drain(c.app);
    const mine = (await inbox(c.student)).filter(
      (n) => n.type === 'FORUM_POST',
    );
    expect(mine).toHaveLength(1);
    expect(mine[0].link).toBe(`/community/${forum.id}`);
  });
});

describeIf(
  portOpen(MINIO.host, MINIO.port),
  'lesson media e2e',
  'Run `npm run infra:up`.',
)('lesson media (real MinIO)', () => {
  let c: Ctx;
  beforeAll(async () => {
    await ensureBucket();
    c = await setupCtx();
  });
  afterAll(() => c.app.close());

  it('enrolled learners stream the file through a temporary link; others cannot', async () => {
    const upload = async (who: Who, name: string, type: string) =>
      (
        await api(c.app)
          .post('/media/upload')
          .set(auth(who))
          .attach('file', Buffer.from('fake-video'), {
            filename: name,
            contentType: type,
          })
          .expect(201)
      ).body.id as string;
    const video = await upload(c.instructor, 'v.mp4', 'video/mp4');
    const doc = await upload(c.instructor, 'd.pdf', 'application/pdf');
    const foreign = await upload(c.other, 'f.mp4', 'video/mp4');
    const course = await mkCourse(c.app, c.instructor, { published: true });
    const mod = await mkModule(c.app, c.instructor, course.id);
    const make = (body: object) =>
      api(c.app)
        .post(`/modules/${mod.id}/lessons`)
        .set(auth(c.instructor))
        .send({ title: 'V', type: 'VIDEO', isPublished: true, ...body });
    await make({ mediaId: foreign }).expect(404);
    await make({ mediaId: doc }).expect(400);
    const lesson = (await make({ mediaId: video }).expect(201)).body;
    expect(lesson.media).toEqual({
      id: video,
      filename: 'v.mp4',
      mimeType: 'video/mp4',
    });
    const open = (who: Who) =>
      api(c.app).get(`/enrollments/lessons/${lesson.id}`).set(auth(who));
    await open(c.student).expect(403);
    await api(c.app)
      .post(`/courses/${course.id}/enroll`)
      .set(auth(c.student))
      .expect(200);
    const seen = (await open(c.student).expect(200)).body.media;
    expect(JSON.stringify(seen)).not.toContain('storageKey');
    const file = await fetch(seen.url, { headers: { Range: 'bytes=0-3' } });
    expect(file.status).toBe(206);
    expect(await file.text()).toBe('fake');
    // a file in use cannot be deleted from under the lesson
    const del = () =>
      api(c.app).delete(`/media/${video}`).set(auth(c.instructor));
    await del().expect(409);
    await api(c.app)
      .patch(`/modules/${mod.id}/lessons/${lesson.id}`)
      .set(auth(c.instructor))
      .send({ mediaId: null })
      .expect(200);
    await del().expect(200);
  });

  it('deleting a workspace also deletes its files', async () => {
    const { StorageService } = jest.requireActual<
      typeof import('../src/storage/storage.service')
    >('../src/storage/storage.service');
    const up = await api(c.app)
      .post('/media/upload')
      .set(auth(c.other))
      .attach('file', Buffer.from('x'), {
        filename: 'x.txt',
        contentType: 'text/plain',
      })
      .expect(201);
    const { storageKey } = await c.prisma.media.findUniqueOrThrow({
      where: { id: up.body.id },
    });
    const ws = await c.prisma.workspace.findUniqueOrThrow({
      where: { id: c.other.workspaceId },
    });
    await api(c.app)
      .delete('/workspaces/current')
      .set(auth(c.other))
      .send({ confirmSlug: ws.slug })
      .expect(200);
    await drain(c.app);
    expect(await c.app.get(StorageService).head(storageKey!)).toBeNull();
  });
});
