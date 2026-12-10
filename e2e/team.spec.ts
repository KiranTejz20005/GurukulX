import { expect, test } from '@playwright/test';
import { API, PASSWORD, bearer, extractLink, inviteAndAccept, injectSession, signupTenant, uid, uiLogin, waitForMail } from './helpers';

test.describe('workspace and team', () => {
  test('5. workspace creation: a second workspace can be created and switched to', async ({ page, request, context }) => {
    const t = await signupTenant(request, 'ws');
    const name = `Second ${uid()}`;
    // UI: create the workspace through the real dialog (switches to it and lands on /setup)
    await injectSession(context, t);
    await page.goto('/dashboard');
    await page.getByRole('button', { name: 'User profile menu' }).click();
    await page.getByRole('button', { name: 'Create workspace' }).click();
    const dialog = page.getByRole('dialog', { name: 'Create workspace' });
    await dialog.getByLabel('Workspace name').fill(name);
    await dialog.getByRole('button', { name: 'Create workspace' }).click();
    await expect(page).toHaveURL(/\/setup/);

    // the creator is ADMIN of the new workspace
    const list0 = await (await request.get(`${API}/workspaces`, { headers: bearer(t) })).json();
    const ws = list0.find((w: { name: string }) => w.name === name);
    expect(ws, 'new workspace is listed').toBeTruthy();
    expect(ws.role).toBe('ADMIN');

    const list = await (await request.get(`${API}/workspaces`, { headers: bearer(t) })).json();
    expect(list.map((w: { name: string }) => w.name)).toEqual(expect.arrayContaining([t.workspaceName, name]));

    // UI: a user with two workspaces gets to choose one at sign-in and sees the switcher afterwards
    // Clear storage before navigating: loading /login with a stored token starts a refresh that would write it back.
    await context.clearCookies();
    await page.evaluate(() => localStorage.clear());
    await page.goto('/login');
    await page.getByLabel('Email').fill(t.email);
    await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
    await page.getByRole('button', { name: /sign in/i }).click();
    await expect(page.getByRole('heading', { name: 'Choose a workspace' })).toBeVisible();
    await page.getByRole('button', { name: new RegExp(name) }).click();
    await expect(page).toHaveURL(/\/dashboard|\/onboarding|\/setup/);
  });

  test('6+7. invite a member by email (Mailpit) and accept the invitation in the browser', async ({ page, request }) => {
    const admin = await signupTenant(request, 'inviter');
    await injectSession(page.context(), admin);
    const inviteeEmail = `invitee-${uid()}@e2e.test`;

    await page.goto('/audience');
    await page.getByRole('button', { name: /invite/i }).first().click();
    await page.getByLabel('Email address').fill(inviteeEmail);
    await page.getByRole('dialog').getByLabel('Role').selectOption('STUDENT');
    await page.getByRole('button', { name: 'Send invitation' }).click();

    const mail = await waitForMail(inviteeEmail, /invit|join|workspace/i);
    expect(mail.text).toContain(admin.workspaceName);
    const link = extractLink(mail.text, '/accept-invite');

    // new browser context = the invitee, not signed in
    const invitee = await page.context().browser()!.newContext();
    const ipage = await invitee.newPage();
    await ipage.goto(link);
    await ipage.getByLabel('Full name').fill('Invited Student');
    await ipage.getByLabel('Password', { exact: true }).fill(PASSWORD);
    await ipage.getByRole('button', { name: 'Accept invitation' }).click();
    await expect(ipage).toHaveURL(/\/dashboard|\/courses|\/onboarding|\/learn/);
    await invitee.close();

    // the admin sees the new member
    await page.reload();
    await expect(page.getByText(inviteeEmail).first()).toBeVisible();
    // the link cannot be reused
    const reuse = await request.post(`${API}/auth/accept-invite`, { data: { token: new URL(link).searchParams.get('token'), name: 'x', password: PASSWORD } });
    expect(reuse.status()).toBeGreaterThanOrEqual(400);
  });

  test('8+22. role assignment and member removal from the audience page', async ({ page, request }) => {
    const admin = await signupTenant(request, 'roles');
    const student = await inviteAndAccept(request, admin, `member-${uid()}@e2e.test`, 'STUDENT');
    await injectSession(page.context(), admin);
    await page.goto('/audience');

    // change role STUDENT -> INSTRUCTOR through the UI
    await page.getByLabel(`Role of ${student.email}`).selectOption('INSTRUCTOR');
    await expect.poll(async () => {
      const r = await request.get(`${API}/audience/members?search=${encodeURIComponent(student.email)}`, { headers: bearer(admin) });
      return (await r.json()).items?.[0]?.role;
    }).toBe('INSTRUCTOR');
    // the new role is effective immediately for that user's existing token (role re-read from the DB on each request)
    const asInstructor = await request.post(`${API}/courses`, { headers: bearer(student), data: { title: `By instructor ${uid()}` } });
    expect(asInstructor.status()).toBe(201);

    // cannot demote the last admin
    const self = await request.patch(`${API}/audience/members/${admin.userId}/role`, { headers: bearer(admin), data: { role: 'STUDENT' } });
    expect(self.status()).toBe(409);

    // remove the member via UI
    await page.reload();
    await page.getByRole('button', { name: `Remove ${student.email}` }).click();
    await page.getByRole('button', { name: /remove|confirm|delete/i }).last().click();
    await expect(page.getByText(student.email)).toHaveCount(0);
    const after = await request.get(`${API}/courses`, { headers: bearer(student) });
    expect([401, 403]).toContain(after.status());
  });

  test('invitation by an instructor is limited to students; accepted invitee can log in with new credentials', async ({ page, request }) => {
    const admin = await signupTenant(request, 'perm');
    const instructor = await inviteAndAccept(request, admin, `ins-${uid()}@e2e.test`, 'INSTRUCTOR');
    const bad = await request.post(`${API}/audience/invite`, { headers: bearer(instructor), data: { email: `x-${uid()}@e2e.test`, role: 'ADMIN' } });
    expect(bad.status()).toBe(403);
    await uiLogin(page, instructor.email);
    await page.goto('/audience');
    await expect(page.getByRole('heading', { name: 'Audience' })).toBeVisible();
  });
});
