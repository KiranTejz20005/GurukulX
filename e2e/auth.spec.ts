import { expect, test } from '@playwright/test';
import { API, PASSWORD, extractLink, signupTenant, uid, uiLogin, waitForMail } from './helpers';

test.describe('authentication', () => {
  test('1. signup through the UI creates an account and lands in onboarding', async ({ page }) => {
    const id = uid();
    const email = `signup-${id}@e2e.test`;
    await page.goto('/signup');
    await page.getByLabel('Full name').fill(`Signup ${id}`);
    await page.getByLabel('Email').fill(email);
    await page.getByLabel(/Academy name/).fill(`Academy ${id}`);
    await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
    await page.getByRole('button', { name: 'Sign up' }).click();
    await expect(page).toHaveURL(/\/onboarding|\/dashboard|\/setup/);
  });

  test('2. login with valid credentials reaches the dashboard', async ({ page, request }) => {
    const t = await signupTenant(request, 'login');
    await uiLogin(page, t.email);
    await page.goto('/dashboard');
    await expect(page).toHaveURL(/\/dashboard/);
    await expect(page.getByRole('heading').first()).toBeVisible();
  });

  test('3. login with a wrong password shows an error and stays on /login', async ({ page, request }) => {
    const t = await signupTenant(request, 'badlogin');
    await page.goto('/login');
    await page.getByLabel('Email').fill(t.email);
    await page.getByLabel('Password', { exact: true }).fill('WrongPassw0rd!');
    await page.getByRole('button', { name: /sign in/i }).click();
    await expect(page.getByRole('alert').first()).toBeVisible();
    await expect(page).toHaveURL(/\/login/);
    // and the API agrees
    const res = await request.post(`${API}/auth/login`, { data: { email: t.email, password: 'WrongPassw0rd!' } });
    expect(res.status()).toBe(401);
  });

  test('4. password recovery: emailed link sets a new password and the new password works', async ({ page, request }) => {
    const t = await signupTenant(request, 'recover');
    await page.goto('/forgot-password');
    await page.getByLabel('Email').fill(t.email);
    await page.getByRole('button', { name: 'Send recovery link' }).click();

    const mail = await waitForMail(t.email, /reset|password/i);
    const link = extractLink(mail.text, '/reset-password');
    const newPassword = 'NewE2ePassw0rd!';
    await page.goto(link);
    await page.getByLabel('New password').fill(newPassword);
    await page.getByLabel('Confirm password').fill(newPassword);
    await page.getByRole('button', { name: 'Update password' }).click();
    await expect(page).toHaveURL(/\/login/);

    // old password rejected, new one accepted
    expect((await request.post(`${API}/auth/login`, { data: { email: t.email, password: t.password } })).status()).toBe(401);
    await uiLogin(page, t.email, newPassword);
  });

  test('21. unauthenticated visits to protected pages redirect to /login', async ({ page }) => {
    for (const path of ['/dashboard', '/courses', '/audience', '/media']) {
      await page.goto(path);
      await expect(page, path).toHaveURL(/\/login/);
    }
    // API too
    const res = await page.request.get(`${API}/courses`);
    expect(res.status()).toBe(401);
  });
});
