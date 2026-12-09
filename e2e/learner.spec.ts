import { expect, test } from '@playwright/test';
import { API, bearer, createCourse, createLesson, createModule, inviteAndAccept, publishCourse, signupTenant, uid } from './helpers';

/** Builds a published course with a text lesson and a quiz lesson, plus a student member. */
async function setup(request: import('@playwright/test').APIRequestContext) {
  const admin = await signupTenant(request, 'teach');
  const course = await createCourse(request, admin, `Learner course ${uid()}`);
  const mod = await createModule(request, admin, course.id);
  const text = await createLesson(request, admin, mod.id, { title: 'Reading', type: 'TEXT', content: 'secret-body-text', isPublished: true });
  const quiz = await createLesson(request, admin, mod.id, {
    title: 'Check',
    type: 'QUIZ',
    isPublished: true,
    quiz: { passingScore: 60, questions: [{ id: 'q1', text: 'Capital of France?', options: ['Paris', 'Rome'], correctAnswer: 'Paris', points: 10 }] },
  });
  const student = await inviteAndAccept(request, admin, `learner-${uid()}@e2e.test`, 'STUDENT', 'Lena Learner');
  return { admin, course, text, quiz, student };
}

test.describe('learner journey (API contract against real DB)', () => {
  test('13+14. enrollment requires a published course; lesson body is gated by enrollment', async ({ request }) => {
    const { admin, course, text, student } = await setup(request);

    // draft course: not in catalog, cannot enroll (404)
    const draft = await request.post(`${API}/courses/${course.id}/enroll`, { headers: bearer(student) });
    expect(draft.status()).toBe(404);

    await publishCourse(request, admin, course.id);
    const catalog = await (await request.get(`${API}/enrollments/catalog`, { headers: bearer(student) })).json();
    expect(catalog.items.map((c: { id: string }) => c.id)).toContain(course.id);

    // not enrolled yet: lesson body is refused
    const before = await request.get(`${API}/enrollments/lessons/${text.id}`, { headers: bearer(student) });
    expect([403, 404]).toContain(before.status());

    const enroll = await request.post(`${API}/courses/${course.id}/enroll`, { headers: bearer(student) });
    expect(enroll.status()).toBe(200);
    expect((await enroll.json()).created).toBe(true);
    expect((await (await request.post(`${API}/courses/${course.id}/enroll`, { headers: bearer(student) })).json()).created).toBe(false); // idempotent

    const after = await request.get(`${API}/enrollments/lessons/${text.id}`, { headers: bearer(student) });
    expect(after.status()).toBe(200);
    expect((await after.json()).content).toContain('secret-body-text');

    // students never see the course outline's lesson bodies through the generic course endpoint
    const outline = await (await request.get(`${API}/courses/${course.id}`, { headers: bearer(student) })).json();
    expect(JSON.stringify(outline)).not.toContain('secret-body-text');
  });

  test('15+16. quiz is graded server-side and progress persists across sessions', async ({ request }) => {
    const { admin, course, text, quiz, student } = await setup(request);
    await publishCourse(request, admin, course.id);
    await request.post(`${API}/courses/${course.id}/enroll`, { headers: bearer(student) });

    // no answers leak to students
    const body = await (await request.get(`${API}/enrollments/lessons/${quiz.id}`, { headers: bearer(student) })).json();
    expect(JSON.stringify(body.quiz)).not.toContain('correctAnswer');

    const wrong = await (await request.post(`${API}/enrollments/lessons/${quiz.id}/quiz/submit`, { headers: bearer(student), data: { answers: { q1: 'Rome' } } })).json();
    expect(wrong.passed).toBe(false);
    const right = await (await request.post(`${API}/enrollments/lessons/${quiz.id}/quiz/submit`, { headers: bearer(student), data: { answers: { q1: 'Paris' } } })).json();
    expect(right.passed).toBe(true);
    expect(right.percentage).toBe(100);

    const done = await request.post(`${API}/enrollments/lessons/${text.id}/complete`, { headers: bearer(student), data: {} });
    expect(done.status()).toBe(200);
    expect((await done.json()).courseCompleted).toBe(true);

    // a fresh login (new session) still sees the progress
    const login = await (await request.post(`${API}/auth/login`, { data: { email: student.email, password: student.password } })).json();
    const mine = await (await request.get(`${API}/enrollments/me`, { headers: bearer(login) })).json();
    const e = mine.items.find((x: { courseId: string }) => x.courseId === course.id);
    expect(e.progress).toBe(100);
    expect(e.completedAt).toBeTruthy();
    const certs = await (await request.get(`${API}/enrollments/certificates/me`, { headers: bearer(login) })).json();
    expect(certs.items.length).toBe(1);
  });
});
