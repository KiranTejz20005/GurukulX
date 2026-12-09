import { expect, test } from '@playwright/test';
import { API, bearer, createCourse, createLesson, createModule, injectSession, publishCourse, signupTenant, uid } from './helpers';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==', 'base64');

test.describe('analytics, media, api keys', () => {
  test('17. analytics page shows tracked data', async ({ page, request }) => {
    const admin = await signupTenant(request, 'analytics');
    const course = await createCourse(request, admin, `Analytics course ${uid()}`);
    await publishCourse(request, admin, course.id);
    const slug = (await (await request.get(`${API}/workspaces/current`, { headers: bearer(admin) })).json()).slug;

    const events = Array.from({ length: 7 }, () => ({ eventType: 'landing_view' })).concat([{ eventType: 'course_page_view', courseId: course.id } as never]);
    const tr = await request.post(`${API}/analytics/track`, { data: { workspaceSlug: slug, events } });
    expect(tr.status(), await tr.text()).toBeLessThan(300);

    const stats = await (await request.get(`${API}/analytics/landing-stats?days=30`, { headers: bearer(admin) })).json();
    expect(JSON.stringify(stats)).toContain('7');

    await injectSession(page.context(), admin);
    await page.goto('/stats/analytics');
    await expect(page.getByRole('heading', { name: 'Analytics Dashboard' })).toBeVisible();
    await expect(page.getByText('7', { exact: true }).first()).toBeVisible();
  });

  test('18. media upload through the UI is stored in S3 and can be retrieved', async ({ page, request }) => {
    const admin = await signupTenant(request, 'media');
    await injectSession(page.context(), admin);
    await page.goto('/media');
    const filename = `pixel-${uid()}.png`;
    await page.locator('#media-file').setInputFiles({ name: filename, mimeType: 'image/png', buffer: PNG });
    await expect(page.getByText('Uploaded').first()).toBeVisible();
    await expect(page.getByLabel(`Preview ${filename}`)).toBeVisible();

    // retrieval: signed URL returns the same bytes
    const list = await (await request.get(`${API}/media`, { headers: bearer(admin) })).json();
    const item = list.items.find((m: { filename: string }) => m.filename === filename);
    expect(item.status).toBe('READY');
    const bytes = await request.get(item.downloadUrl);
    expect(bytes.status()).toBe(200);
    expect(Buffer.compare(await bytes.body(), PNG)).toBe(0);

    // reload: still listed
    await page.reload();
    await expect(page.getByLabel(`Preview ${filename}`)).toBeVisible();
  });

  test('19. API key: create in the UI, use with x-api-key, revoked key is rejected', async ({ page, request }) => {
    const admin = await signupTenant(request, 'keys');
    await createCourse(request, admin, `Key course ${uid()}`);
    await injectSession(page.context(), admin);
    await page.goto('/api-settings');
    await page.getByRole('button', { name: /create key/i }).first().click();
    await page.getByLabel('Name').fill('e2e key');
    await page.getByRole('button', { name: 'Create key' }).click();
    const key = await page.getByLabel('New API key').inputValue();
    expect(key).toMatch(/^gk_live_/);
    await page.getByRole('button', { name: 'I have copied it' }).click();

    const ok = await request.get(`${API}/courses`, { headers: { 'x-api-key': key } });
    expect(ok.status()).toBe(200);
    expect((await ok.json()).length).toBeGreaterThan(0);
    // a key cannot administer keys
    expect((await request.get(`${API}/api-keys`, { headers: { 'x-api-key': key } })).status()).toBe(403);

    await page.getByRole('button', { name: 'Revoke key e2e key' }).click();
    await page.getByRole('button', { name: /revoke/i }).last().click();
    await expect.poll(async () => (await request.get(`${API}/courses`, { headers: { 'x-api-key': key } })).status()).toBe(401);
  });
});
