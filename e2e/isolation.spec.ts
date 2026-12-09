import { expect, test } from '@playwright/test';
import { API, bearer, createCourse, createLesson, createModule, injectSession, signupTenant, uid } from './helpers';

test.describe('tenant isolation', () => {
  test('20. user B cannot read or modify user A resources (API and UI)', async ({ page, request }) => {
    const a = await signupTenant(request, 'tenantA');
    const b = await signupTenant(request, 'tenantB');
    const title = `A-private-${uid()}`;
    const course = await createCourse(request, a, title);
    const mod = await createModule(request, a, course.id);
    const lesson = await createLesson(request, a, mod.id, { title: 'A lesson', type: 'TEXT', content: 'a-only', isPublished: true });

    // API: 404 (not 403) so existence does not leak; B's data untouched
    for (const [method, url] of [
      ['get', `/courses/${course.id}`],
      ['get', `/courses/${course.id}/modules`],
      ['get', `/modules/${mod.id}/lessons/${lesson.id}`],
      ['get', `/enrollments/lessons/${lesson.id}`],
    ] as const) {
      const r = await request[method](`${API}${url}`, { headers: bearer(b) });
      expect(r.status(), url).toBe(404);
    }
    const patch = await request.patch(`${API}/courses/${course.id}`, { headers: bearer(b), data: { title: 'hijacked' } });
    expect(patch.status()).toBe(404);
    const del = await request.delete(`${API}/courses/${course.id}`, { headers: bearer(b) });
    expect(del.status()).toBe(404);
    const list = await (await request.get(`${API}/courses`, { headers: bearer(b) })).json();
    expect(JSON.stringify(list)).not.toContain(title);
    const still = await (await request.get(`${API}/courses/${course.id}`, { headers: bearer(a) })).json();
    expect(still.title).toBe(title);

    // forged tenant headers are ignored
    const forged = await request.get(`${API}/courses/${course.id}`, { headers: { ...bearer(b), 'x-workspace-id': a.workspaceId, 'x-user-id': a.userId } });
    expect(forged.status()).toBe(404);

    // UI: B opening A's builder URL never shows A's data
    await injectSession(page.context(), b);
    await page.goto(`/courses/${course.id}/builder`);
    await page.waitForLoadState('networkidle');
    await expect(page.getByText(title)).toHaveCount(0);
    await expect(page.getByText('A lesson')).toHaveCount(0);
  });
});
