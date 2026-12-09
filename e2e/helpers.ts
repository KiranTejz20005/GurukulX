import { randomBytes } from 'node:crypto';
import { expect, type APIRequestContext, type BrowserContext, type Page } from '@playwright/test';
import { E2E } from '../playwright.config';

export const API = `http://localhost:${E2E.apiPort}`;
export const WEB = `http://localhost:${E2E.webPort}`;
export const PASSWORD = 'E2ePassw0rd!';

export const uid = () => randomBytes(4).toString('hex');

export interface Tenant {
  email: string;
  name: string;
  password: string;
  workspaceName: string;
  workspaceId: string;
  accessToken: string;
  refreshToken: string;
  userId: string;
}

export const bearer = (t: { accessToken: string }) => ({ Authorization: `Bearer ${t.accessToken}` });

/** Creates a brand new user + workspace through the real API (user is ADMIN of the new workspace). */
export async function signupTenant(request: APIRequestContext, label = 'user'): Promise<Tenant> {
  const id = uid();
  const email = `${label}-${id}@e2e.test`;
  const name = `${label} ${id}`;
  const workspaceName = `Workspace ${id}`;
  const res = await request.post(`${API}/auth/signup`, { data: { email, name, password: PASSWORD, workspaceName } });
  expect(res.status(), await res.text()).toBe(201);
  const body = await res.json();
  return { email, name, password: PASSWORD, workspaceName, workspaceId: body.workspaceId, accessToken: body.accessToken, refreshToken: body.refreshToken, userId: body.user.id };
}

export async function apiLogin(request: APIRequestContext, email: string, password = PASSWORD, workspaceId?: string) {
  const res = await request.post(`${API}/auth/login`, { data: { email, password, ...(workspaceId ? { workspaceId } : {}) } });
  expect(res.status(), await res.text()).toBe(200);
  return res.json();
}

/** Signs in through the real login form. */
export async function uiLogin(page: Page, email: string, password = PASSWORD) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: /sign in/i }).click();
  await expect(page).toHaveURL(/\/(dashboard|onboarding|setup|courses|learn)/);
}

/** Puts an authenticated session into the browser (refresh token + presence cookie) without driving the form. */
export async function injectSession(context: BrowserContext, t: { refreshToken: string }) {
  await context.addCookies([{ name: 'gx_auth', value: '1', url: WEB }]);
  // Only seed once: refresh tokens rotate, so re-seeding the stale one on reload would trip reuse detection.
  await context.addInitScript((rt) => { if (!window.localStorage.getItem('gx_refresh_token') && !window.sessionStorage.getItem('gx_seeded')) { window.localStorage.setItem('gx_refresh_token', rt as string); window.sessionStorage.setItem('gx_seeded', '1'); } }, t.refreshToken);
}

// --- Mailpit -----------------------------------------------------------------------------------
interface MailSummary { ID: string; Subject: string; To: { Address: string }[] }

/** Polls Mailpit until a message for `to` (optionally matching subject) arrives; returns its text body. */
export async function waitForMail(to: string, subject?: RegExp, timeoutMs = 20_000): Promise<{ id: string; subject: string; text: string }> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const r = await fetch(`${E2E.mailpitUrl}/api/v1/search?query=${encodeURIComponent(`to:${to}`)}`);
    const list = (await r.json()) as { messages?: MailSummary[] };
    const hit = (list.messages ?? []).find((m) => !subject || subject.test(m.Subject));
    if (hit) {
      const full = (await (await fetch(`${E2E.mailpitUrl}/api/v1/message/${hit.ID}`)).json()) as { Text: string; Subject: string };
      return { id: hit.ID, subject: full.Subject, text: full.Text };
    }
    await new Promise((r2) => setTimeout(r2, 500));
  }
  throw new Error(`No mail for ${to} within ${timeoutMs}ms`);
}

export function extractLink(text: string, pathFragment: string): string {
  const m = text.match(new RegExp(`https?://[^\\s"<>]*${pathFragment}[^\\s"<>]*`));
  if (!m) throw new Error(`No link containing ${pathFragment} in mail:\n${text}`);
  return m[0];
}

// --- Content builders (API) -------------------------------------------------------------------
export async function createCourse(request: APIRequestContext, t: Tenant, title = `Course ${uid()}`, extra: Record<string, unknown> = {}) {
  const res = await request.post(`${API}/courses`, { headers: bearer(t), data: { title, description: 'E2E course', ...extra } });
  expect(res.status(), await res.text()).toBe(201);
  return res.json() as Promise<{ id: string; title: string; slug?: string }>;
}
export async function createModule(request: APIRequestContext, t: Tenant, courseId: string, title = 'Module 1') {
  const res = await request.post(`${API}/courses/${courseId}/modules`, { headers: bearer(t), data: { title } });
  expect(res.status(), await res.text()).toBe(201);
  return res.json() as Promise<{ id: string }>;
}
export async function createLesson(request: APIRequestContext, t: Tenant, moduleId: string, data: Record<string, unknown>) {
  const res = await request.post(`${API}/modules/${moduleId}/lessons`, { headers: bearer(t), data });
  expect(res.status(), await res.text()).toBe(201);
  return res.json() as Promise<{ id: string }>;
}
export async function publishCourse(request: APIRequestContext, t: Tenant, courseId: string) {
  const res = await request.post(`${API}/courses/${courseId}/publish`, { headers: bearer(t) });
  expect(res.status(), await res.text()).toBeLessThan(300);
}

/** Invites `email` as `role` via API, accepts through API, returns the new member's tenant-like session. */
export async function inviteAndAccept(request: APIRequestContext, admin: Tenant, email: string, role: 'STUDENT' | 'INSTRUCTOR' | 'ADMIN', name = 'Invited Person') {
  const inv = await request.post(`${API}/audience/invite`, { headers: bearer(admin), data: { email, role } });
  expect(inv.status(), await inv.text()).toBe(201);
  const mail = await waitForMail(email, /invit/i);
  const token = new URL(extractLink(mail.text, '/accept-invite')).searchParams.get('token')!;
  const acc = await request.post(`${API}/auth/accept-invite`, { data: { token, name, password: PASSWORD } });
  expect(acc.status(), await acc.text()).toBe(200);
  const body = await acc.json();
  return { email, name, password: PASSWORD, workspaceId: body.workspaceId, accessToken: body.accessToken as string, refreshToken: body.refreshToken as string, userId: body.user.id as string, workspaceName: admin.workspaceName } satisfies Tenant;
}
