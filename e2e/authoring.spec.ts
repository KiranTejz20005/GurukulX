import { expect, test } from '@playwright/test';
import { API, bearer, injectSession, signupTenant, uid } from './helpers';

test.describe('course authoring (instructor UI)', () => {
  test('9-12. create course, add module, add lesson, publish', async ({ page, request }) => {
    const admin = await signupTenant(request, 'author');
    await injectSession(page.context(), admin);
    const title = `UI Course ${uid()}`;

    // 9. course
    await page.goto('/courses');
    await page.getByRole('button', { name: 'New course' }).first().click();
    await page.getByLabel('Title').fill(title);
    await page.getByRole('button', { name: 'Create course' }).click();
    await expect(page).toHaveURL(/\/courses\/[^/]+\/builder/);
    const courseId = page.url().match(/\/courses\/([^/]+)\//)![1];

    // 10. module
    await page.getByLabel('New module title').fill('Module One');
    await page.getByRole('button', { name: 'Add module' }).click();
    await expect(page.getByText('Module One').first()).toBeVisible();

    // 11. lesson
    await page.getByRole('button', { name: /Add lesson/ }).first().click();
    await page.getByLabel('Lesson title').fill('Lesson One');
    await page.getByLabel('Lesson content').fill('Hello learners');
    await page.getByRole('button', { name: 'Save lesson' }).click();
    await expect(page.getByText(/saved/i).first()).toBeVisible();

    // 12. publish (right panel is shown on wide viewports)
    await page.setViewportSize({ width: 1600, height: 900 });
    await page.getByRole('button', { name: 'Publish course' }).click();
    await expect(page.getByText('Course published')).toBeVisible();

    // persisted server-side
    const res = await request.get(`${API}/courses/${courseId}`, { headers: bearer(admin) });
    const course = await res.json();
    expect(course.title).toBe(title);
    expect(course.published).toBe(true);
    expect(course.modules[0].title).toBe('Module One');
    expect(course.modules[0].lessons[0].title).toBe('Lesson One');
    expect(course.modules[0].lessons[0].content).toBe('Hello learners');

    // survives a reload
    await page.reload();
    await expect(page.getByText('Lesson One').first()).toBeVisible();
    await expect(page.getByText('Course published')).toBeVisible();
  });
});
