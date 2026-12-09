import {
  api,
  auth,
  Ctx,
  mkCourse,
  mkLesson,
  mkModule,
  setupCtx,
} from './lms-helpers';

describe('Course completion feeds compliance (e2e)', () => {
  let c: Ctx;
  beforeAll(async () => {
    c = await setupCtx();
  });
  afterAll(() => c.app.close());

  it('completing a COMPLIANCE course creates a compliant record with validUntil; other types create none', async () => {
    const comp = await mkCourse(c.app, c.instructor, {
      title: 'Safety',
      type: 'COMPLIANCE',
      validityMonths: 12,
    });
    const plain = await mkCourse(c.app, c.instructor, { title: 'Plain' });
    for (const course of [comp, plain]) {
      const m = await mkModule(c.app, c.instructor, course.id);
      const l = await mkLesson(c.app, c.instructor, m.id, {
        title: 'L1',
        content: 'x',
        isPublished: true,
      });
      await api(c.app)
        .post(`/courses/${course.id}/publish`)
        .set(auth(c.instructor))
        .expect(200);
      await api(c.app)
        .post(`/courses/${course.id}/enroll`)
        .set(auth(c.student))
        .expect(200);
      await api(c.app)
        .post(`/enrollments/lessons/${l.id}/complete`)
        .set(auth(c.student))
        .send({})
        .expect(200);
    }
    const rec = await c.prisma.courseCompletionRecord.findMany({
      where: { userId: c.student.userId },
    });
    expect(rec).toHaveLength(1);
    expect(rec[0]).toMatchObject({ courseId: comp.id, status: 'compliant' });
    expect(rec[0].validUntil!.getTime()).toBeGreaterThan(
      Date.now() + 360 * 864e5,
    );
  });
});
