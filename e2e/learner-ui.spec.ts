import { expect, test } from '@playwright/test';
import { API, bearer, createCourse, createLesson, createModule, inviteAndAccept, injectSession, publishCourse, signupTenant, uid } from './helpers';

test.describe('learner journey (browser)', () => {
  test('13-16. enroll, open a lesson, complete it, pass the quiz, progress survives reload', async ({ page, request }) => {
    const admin = await signupTenant(request, 'uiteach');
    const course = await createCourse(request, admin, `UI learner course ${uid()}`);
    const mod = await createModule(request, admin, course.id);
    await createLesson(request, admin, mod.id, { title: 'Reading lesson', type: 'TEXT', content: 'Body for learners', isPublished: true });
    await createLesson(request, admin, mod.id, {
      title: 'Quiz lesson', type: 'QUIZ', isPublished: true,
      quiz: { passingScore: 60, questions: [{ id: 'q1', text: 'Capital of France?', options: ['Paris', 'Rome'], correctAnswer: 'Paris', points: 10 }] },
    });
    await publishCourse(request, admin, course.id);
    const orgSlug = (await (await request.get(`${API}/workspaces/current`, { headers: bearer(admin) })).json()).slug;
    const full = await (await request.get(`${API}/courses/${course.id}`, { headers: bearer(admin) })).json();
    const courseSlug = full.slug ?? course.id;
    const student = await inviteAndAccept(request, admin, `ui-learner-${uid()}@e2e.test`, 'STUDENT', 'Ui Learner');
    await injectSession(page.context(), student);

    // 13. enroll
    await page.goto(`/${orgSlug}/course/${courseSlug}`);
    await page.getByRole('button', { name: 'Enroll in this course' }).click();
    // 14. lesson access: body is visible after enrollment
    await expect(page.getByText('Body for learners')).toBeVisible();

    // complete the text lesson
    await page.getByRole('button', { name: 'Mark as complete' }).click();
    await expect(page.getByRole('button', { name: /Completed/ })).toBeVisible();

    // 15. quiz: wrong then right
    await page.goto(`/${orgSlug}/course/${courseSlug}`);
    await page.getByRole('link', { name: /Quiz lesson/ }).first().click();
    await page.getByLabel('Rome').check();
    await page.getByRole('button', { name: 'Submit answers' }).click();
    await expect(page.getByRole('status').filter({ hasText: /scored/ })).toContainText(/0%/);
    await page.getByLabel('Paris').check();
    await page.getByRole('button', { name: 'Submit answers' }).click();
    await expect(page.getByRole('status').filter({ hasText: /scored/ })).toContainText(/100%.*passed/i);

    // 16. persistence: reload keeps the completed state; /learn shows 100%
    await page.reload();
    await expect(page.getByText(/already passed/i)).toBeVisible();
    await page.goto('/learn');
    await expect(page.getByRole('progressbar', { name: new RegExp(`Progress in ${course.title}`) })).toHaveAttribute('aria-valuenow', '100');
  });
});
