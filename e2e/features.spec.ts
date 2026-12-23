import { createHmac } from 'node:crypto';
import { createServer, type IncomingHttpHeaders } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test, type APIRequestContext } from '@playwright/test';
import { API, apiLogin, bearer, createCourse, createLesson, createModule, extractLink, injectSession, inviteAndAccept, publishCourse, signupTenant, uid, waitForMail, type Tenant } from './helpers';

/** A published course with the given lessons, and the slugs its learner pages use. */
async function courseWith(request: APIRequestContext, admin: Tenant, lessons: Record<string, unknown>[]) {
  const course = await createCourse(request, admin, `Feature course ${uid()}`);
  const mod = await createModule(request, admin, course.id);
  for (const l of lessons) await createLesson(request, admin, mod.id, { isPublished: true, ...l });
  await publishCourse(request, admin, course.id);
  const org = (await (await request.get(`${API}/workspaces/current`, { headers: bearer(admin) })).json()).slug as string;
  const slug = (await (await request.get(`${API}/courses/${course.id}`, { headers: bearer(admin) })).json()).slug as string;
  return { ...course, url: `/${org}/course/${slug}` };
}
const newStudent = (request: APIRequestContext, admin: Tenant) => inviteAndAccept(request, admin, `feat-${uid()}@e2e.test`, 'STUDENT', 'Feature Student');

test('rich lesson, multi-select and text answers, certificate and public verification', async ({ page, request, browser }) => {
  const admin = await signupTenant(request, 'cert');
  const course = await courseWith(request, admin, [
    { title: 'Reading', type: 'TEXT', content: '# Safe heading\n\n**bold** <script>window.hacked = 1</script>\n\n- point' },
    { title: 'Watching', type: 'VIDEO', videoUrl: 'https://youtu.be/dQw4w9WgXcQ' },
    {
      title: 'Checking', type: 'QUIZ',
      quiz: { passingScore: 100, questions: [
        { id: 'a', text: 'Which are fruit?', options: ['Apple', 'Brick', 'Pear'], correctAnswer: ['Apple', 'Pear'] },
        { id: 'b', text: 'Capital of Italy?', correctAnswer: 'Rome' },
      ] },
    },
  ]);
  const student = await newStudent(request, admin);
  await injectSession(page.context(), student);

  await page.goto(course.url);
  await page.getByRole('button', { name: 'Enroll in this course' }).click();
  await expect(page.getByRole('heading', { name: 'Safe heading' })).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { hacked?: number }).hacked)).toBeUndefined();
  await page.getByRole('button', { name: 'Mark as complete' }).click();
  await expect(page.getByRole('button', { name: /Completed/ })).toBeVisible();

  await page.getByRole('link', { name: /Next lesson/ }).click();
  await expect(page.locator('iframe[src^="https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ"]')).toBeVisible();
  await page.getByRole('button', { name: 'Mark as complete' }).click();
  await expect(page.getByRole('button', { name: /Completed/ })).toBeVisible();

  await page.getByRole('link', { name: /Next lesson/ }).click();
  await page.getByRole('checkbox', { name: 'Apple' }).check();
  await page.getByLabel(/Your answer/).fill('rome');
  await page.getByRole('button', { name: 'Submit answers' }).click();
  await expect(page.getByRole('status').filter({ hasText: /scored/ })).toContainText('50%');
  await page.getByRole('checkbox', { name: 'Pear' }).check();
  await page.getByRole('button', { name: 'Submit answers' }).click();
  await expect(page.getByRole('status').filter({ hasText: /scored/ })).toContainText('100%');

  await page.getByRole('link', { name: 'View certificate' }).click();
  await expect(page).toHaveURL(/\/certificates\/GX-/);
  const sheet = page.getByRole('article', { name: 'Certificate' });
  await expect(sheet).toContainText('Feature Student');
  await expect(sheet).toContainText(course.title);
  const number = decodeURIComponent(page.url().split('/').pop()!);

  // printing leaves only the certificate, on a single page
  await page.emulateMedia({ media: 'print' });
  await expect(sheet).toBeVisible();
  await expect(page.getByRole('button', { name: 'Print or save as PDF' })).toBeHidden();
  const pdf = (await page.pdf({ preferCSSPageSize: true })).toString('latin1');
  expect(pdf.match(/\/Type\s*\/Page\b(?!s)/g)).toHaveLength(1);

  // anyone can verify it without an account
  const anon = await browser.newContext();
  const pub = await anon.newPage();
  await pub.goto('/verify');
  await pub.getByLabel('Certificate number').fill(number);
  await pub.getByRole('button', { name: 'Verify' }).click();
  await expect(pub.getByRole('heading', { name: 'This certificate is valid' })).toBeVisible();
  await expect(pub.getByText(student.email)).toHaveCount(0);
  await pub.goto('/verify/GX-2020-000000000000');
  await expect(pub.getByRole('heading', { name: 'Certificate not found' })).toBeVisible();
  await anon.close();
});

test('webhooks: create in the UI, receive a signed event, see the delivery', async ({ page, request }) => {
  const received: { headers: IncomingHttpHeaders; body: string }[] = [];
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', (d) => (body += d));
    req.on('end', () => { received.push({ headers: req.headers, body }); res.end('ok'); });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/hook`;
  try {
    const admin = await signupTenant(request, 'hook');
    await injectSession(page.context(), admin);
    await page.goto('/webhooks');
    await page.getByRole('button', { name: 'New webhook' }).first().click();
    await page.getByLabel('URL').fill(url);
    await page.getByLabel('A course is published').check();
    await page.getByRole('button', { name: 'Create webhook' }).click();
    const secret = await page.getByRole('textbox', { name: 'Signing secret' }).inputValue();
    expect(secret).toMatch(/^whsec_/);
    await page.getByRole('button', { name: 'I have saved it' }).click();

    const course = await createCourse(request, admin);
    await publishCourse(request, admin, course.id);
    await expect.poll(() => received.length, { timeout: 20_000 }).toBe(1);
    const { headers, body } = received[0]!;
    expect(JSON.parse(body)).toMatchObject({ type: 'course.published', data: { course: { id: course.id } } });
    const [, t, v1] = /^t=(\d+),v1=(\w+)$/.exec(String(headers['x-gurukulx-signature']))!;
    expect(v1).toBe(createHmac('sha256', secret).update(`${t}.${body}`).digest('hex'));

    await page.getByRole('button', { name: /Show deliveries/ }).click();
    await expect(page.getByRole('region', { name: 'Delivery history' })).toContainText('Delivered');
  } finally {
    server.close();
  }
});

test('assignment: submit, grade with feedback, learner is told in the app and by email', async ({ page, request, browser }) => {
  const admin = await signupTenant(request, 'grade');
  const course = await courseWith(request, admin, [{ title: 'Essay', type: 'ASSIGNMENT', assignment: { prompt: 'Write **one** paragraph.' } }]);
  const student = await newStudent(request, admin);
  await injectSession(page.context(), student);
  await page.goto(course.url);
  await page.getByRole('button', { name: 'Enroll in this course' }).click();
  await page.getByLabel('Your submission').fill('My essay text');
  await page.getByRole('button', { name: 'Submit assignment' }).click();
  await expect(page.getByText('Your assignment was submitted.')).toBeVisible();

  const staff = await browser.newContext();
  await injectSession(staff, admin);
  const spage = await staff.newPage();
  await spage.goto(`/grading?courseId=${course.id}`);
  await expect(spage.getByText('My essay text')).toBeVisible();
  await spage.getByLabel('Grade (0 to 100)').fill('85');
  await spage.getByLabel('Feedback (optional)').fill('Clear and well argued.');
  await spage.getByRole('button', { name: 'Save grade' }).click();
  await expect(spage.getByRole('status').filter({ hasText: /Grade of 85 saved/ })).toBeVisible();
  await staff.close();

  const mail = await waitForMail(student.email, /graded/i);
  expect(mail.text).toContain('85');
  await page.goto('/learn');
  await page.getByRole('button', { name: /^Notifications, [1-9]/ }).click();
  await page.getByRole('dialog', { name: 'Notifications' }).getByRole('link', { name: /graded/i }).first().click();
  await expect(page).toHaveURL(new RegExp(`${course.url}/lesson/`));
  await expect(page.getByText('Grade: 85/100')).toBeVisible();
  await expect(page.getByText('Clear and well argued.')).toBeVisible();
});

test('account: confirm the email address, edit the profile, sign out another device', async ({ page, request }) => {
  const t = await signupTenant(request, 'acct');
  await injectSession(page.context(), t);
  await page.goto('/dashboard');
  const banner = page.getByRole('region', { name: 'Email confirmation' });
  await expect(banner).toBeVisible();
  const mail = await waitForMail(t.email, /confirm/i);
  await page.goto(extractLink(mail.text, '/verify-email'));
  await expect(page.getByRole('heading', { name: 'Email confirmed' })).toBeVisible();
  await page.goto('/dashboard');
  await expect(page.getByRole('heading').first()).toBeVisible();
  await expect(banner).toHaveCount(0);

  await apiLogin(request, t.email); // a second device
  await page.goto('/account');
  await page.getByLabel('Full name').fill('Renamed Person');
  await page.getByRole('button', { name: 'Save name' }).click();
  await expect.poll(async () => (await (await request.get(`${API}/account`, { headers: bearer(t) })).json()).name).toBe('Renamed Person');
  await expect(page.getByRole('list', { name: 'Sessions' }).getByRole('listitem')).toHaveCount(2);
  await page.getByRole('button', { name: 'Sign out all other sessions' }).click();
  await page.getByRole('dialog').getByRole('button', { name: /^Sign out/ }).click();
  await expect(page.getByRole('list', { name: 'Sessions' }).getByRole('listitem')).toHaveCount(1);
});

test('programs: a learner joins a program and is enrolled in its courses', async ({ page, request }) => {
  const admin = await signupTenant(request, 'prog');
  const course = await courseWith(request, admin, [{ title: 'Only lesson', type: 'TEXT', content: 'x' }]);
  const res = await request.post(`${API}/programs`, { headers: bearer(admin), data: { title: `Track ${uid()}`, published: true, courseIds: [course.id] } });
  expect(res.status(), await res.text()).toBe(201);
  const program = await res.json();
  const student = await newStudent(request, admin);
  await injectSession(page.context(), student);
  await page.goto('/programs');
  await page.getByRole('link', { name: new RegExp(program.title) }).first().click();
  await page.getByRole('button', { name: 'Join program' }).click();
  await expect(page.getByRole('button', { name: 'Leave program' })).toBeVisible();
  await page.goto('/learn');
  await expect(page.getByText(course.title).first()).toBeVisible();
});

test('bulk invitations from pasted emails and a CSV file; bulk enrollment', async ({ page, request }) => {
  const admin = await signupTenant(request, 'bulk');
  const course = await courseWith(request, admin, [{ title: 'L', type: 'TEXT', content: 'x' }]);
  await injectSession(page.context(), admin);
  const [a, b] = [`bulk-a-${uid()}@e2e.test`, `bulk-b-${uid()}@e2e.test`];
  await page.goto('/audience');
  await page.getByRole('button', { name: 'Invite many' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('CSV file').setInputFiles({ name: 'people.csv', mimeType: 'text/csv', buffer: Buffer.from(`\uFEFFName;Email\r\n"Doe; Ann";${a}\r\nBob;${b.toUpperCase()}\r\n`) });
  await dialog.getByRole('button', { name: 'Invite 2 people' }).click();
  await expect(page.getByRole('status').filter({ hasText: /2 invitations queued/ })).toBeVisible();
  await waitForMail(a, /invit/i);
  await waitForMail(b, /invit/i);

  const member = await newStudent(request, admin);
  await page.goto(`/courses/${course.id}/people`);
  await page.getByRole('button', { name: 'Enroll members' }).first().click();
  await page.getByRole('dialog').getByRole('checkbox', { name: new RegExp(member.email) }).check();
  await page.getByRole('dialog').getByRole('button', { name: 'Enroll 1 person' }).click();
  await expect.poll(async () => (await (await request.get(`${API}/enrollments/courses/${course.id}/roster`, { headers: bearer(admin) })).json()).total).toBe(1);
});

test('scoped API key: can read courses, cannot write or reach other areas', async ({ page, request }) => {
  const admin = await signupTenant(request, 'scope');
  await injectSession(page.context(), admin);
  await page.goto('/api-settings');
  await page.getByRole('button', { name: /create|new/i }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel(/name/i).first().fill('Read only');
  await dialog.getByRole('radio', { name: 'Only the areas I choose' }).check();
  await dialog.getByLabel('Courses, programs and tags').selectOption('read');
  await dialog.getByRole('button', { name: /create/i }).click();
  const key = await page.getByLabel('New API key').inputValue();
  expect(key).toMatch(/^gk_live_/);
  const as = { 'x-api-key': key };
  expect((await request.get(`${API}/courses`, { headers: as })).status()).toBe(200);
  expect((await request.post(`${API}/courses`, { headers: as, data: { title: 'x' } })).status()).toBe(403);
  expect((await request.get(`${API}/audience/members`, { headers: as })).status()).toBe(403);
});

test('builder: upload a file for a lesson, author a multi-select quiz, publish on a laptop screen', async ({ page, request, browser }) => {
  const admin = await signupTenant(request, 'build');
  const course = await createCourse(request, admin, `Builder ${uid()}`);
  const mod = await createModule(request, admin, course.id);
  const reading = await createLesson(request, admin, mod.id, { title: 'Reading', type: 'TEXT', content: 'Hello' });
  const quiz = await createLesson(request, admin, mod.id, { title: 'Quiz', type: 'QUIZ' });
  const read = async (id: string) => (await request.get(`${API}/modules/${mod.id}/lessons/${id}`, { headers: bearer(admin) })).json();
  await injectSession(page.context(), admin);
  await page.setViewportSize({ width: 1180, height: 800 });
  const builder = `/courses/${course.id}/builder`;

  await page.goto(`${builder}?module=${mod.id}&lesson=${reading.id}`);
  await page.getByRole('button', { name: 'Choose file' }).click();
  await page.getByLabel('File to upload').setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('notes for learners') });
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByLabel('Lesson content').fill('Edited **text**');
  await page.getByRole('button', { name: 'Save lesson' }).click();
  await expect.poll(async () => (await read(reading.id)).media?.filename).toBe('notes.txt');
  expect((await read(reading.id)).content).toBe('Edited **text**');

  // leaving with unsaved text asks first
  await page.getByLabel('Lesson content').fill('Unsaved');
  await page.getByRole('link', { name: 'People' }).click();
  await expect(page.getByRole('dialog', { name: 'Discard unsaved changes?' })).toBeVisible();
  await page.getByRole('button', { name: 'Discard changes' }).click();
  await expect(page).toHaveURL(/\/people/);

  await page.goto(`${builder}?module=${mod.id}&lesson=${quiz.id}`);
  await page.getByRole('button', { name: 'Add question' }).first().click();
  await page.getByLabel('Question 1 text').fill('Pick two');
  await page.getByLabel('Answer type of question 1').selectOption('multiple');
  await page.getByLabel('Question 1 option 1').fill('One');
  await page.getByLabel('Question 1 option 2').fill('Two');
  await page.getByLabel('Mark option 1 of question 1 as correct').check();
  await page.getByLabel('Mark option 2 of question 1 as correct').check();
  await page.getByRole('button', { name: 'Save lesson' }).click();
  await expect.poll(async () => JSON.stringify((await read(quiz.id)).quiz ?? null)).toContain('Two');

  await page.getByRole('group', { name: 'Builder view' }).getByRole('button', { name: 'Publish' }).click();
  await page.getByRole('button', { name: 'Publish lesson' }).click();
  await expect.poll(async () => (await read(quiz.id)).isPublished).toBe(true);
  await page.getByRole('button', { name: 'Publish course' }).click();
  await expect.poll(async () => (await (await request.get(`${API}/courses/${course.id}`, { headers: bearer(admin) })).json()).published).toBe(true);
  await request.patch(`${API}/modules/${mod.id}/lessons/${reading.id}`, { headers: bearer(admin), data: { isPublished: true } });

  // the learner can really download the file
  const student = await newStudent(request, admin);
  const ctx = await browser.newContext();
  await injectSession(ctx, student);
  const learner = await ctx.newPage();
  const org = (await (await request.get(`${API}/workspaces/current`, { headers: bearer(admin) })).json()).slug;
  await learner.goto(`/${org}/course/${(await (await request.get(`${API}/courses/${course.id}`, { headers: bearer(admin) })).json()).slug}`);
  await learner.getByRole('button', { name: 'Enroll in this course' }).click();
  const href = await learner.getByRole('link', { name: /notes\.txt/ }).getAttribute('href');
  expect(await (await fetch(href!)).text()).toBe('notes for learners');
  await ctx.close();
});

test('builder: a save over a colleague\'s change stops, and either version can be kept', async ({ page, request }) => {
  const admin = await signupTenant(request, 'clash');
  const course = await createCourse(request, admin, `Clash ${uid()}`);
  const mod = await createModule(request, admin, course.id);
  const lesson = await createLesson(request, admin, mod.id, { title: 'Shared', type: 'TEXT', content: 'original' });
  const url = `${API}/modules/${mod.id}/lessons/${lesson.id}`;
  const read = async () => (await request.get(url, { headers: bearer(admin) })).json();
  const colleague = (data: object) => request.patch(url, { headers: bearer(admin), data });
  await injectSession(page.context(), admin);
  await page.goto(`/courses/${course.id}/builder?module=${mod.id}&lesson=${lesson.id}`);
  const content = page.getByLabel('Lesson content');
  const save = page.getByRole('button', { name: 'Save lesson' });
  const warning = page.getByText('Someone else changed this lesson while you were editing.');
  await expect(content).toHaveValue('original');

  await content.fill('mine');
  await colleague({ title: 'Renamed by a colleague', content: 'theirs' });
  await save.click();
  await expect(warning).toBeVisible();
  expect((await read()).content).toBe('theirs');
  await page.getByRole('button', { name: 'Save my changes anyway' }).click();
  await expect(warning).toHaveCount(0);
  await expect(page.getByLabel('Lesson title')).toHaveValue('Renamed by a colleague');
  expect(await read()).toMatchObject({ title: 'Renamed by a colleague', content: 'mine' });

  await content.fill('mine again');
  await colleague({ content: 'theirs again' });
  await save.click();
  await page.getByRole('button', { name: 'Discard mine and load theirs' }).click();
  await expect(content).toHaveValue('theirs again');
  await content.fill('agreed');
  await save.click();
  await expect.poll(async () => (await read()).content).toBe('agreed');
  await expect(warning).toHaveCount(0);
});

test('academy pages: titles and previews come from the server, brand colors and icon are used', async ({ page, request }) => {
  const admin = await signupTenant(request, 'brand');
  const icon = 'https://brand.test/icon.png';
  const branding = { displayName: 'Bright Academy', tagline: 'Learn in the open', primaryColor: '#ffcc00', secondaryColor: '#00aaff', faviconUrl: icon };
  expect((await request.patch(`${API}/workspaces/current`, { headers: bearer(admin), data: { branding } })).status()).toBe(200);
  const course = await courseWith(request, admin, [
    { title: 'Open lesson', type: 'TEXT', content: 'x', isPreview: true },
    { title: 'Locked lesson', type: 'TEXT', content: 'x' },
  ]);
  await request.patch(`${API}/courses/${course.id}`, { headers: bearer(admin), data: { description: 'Two lessons & <b>nothing</b> else' } });
  const org = `/${course.url.split('/')[1]}`;
  const outline = await (await request.get(`${API}/public/workspaces${org}/courses/${course.id}`)).json();
  const [open, locked] = outline.modules[0].lessons as Array<{ id: string }>;

  // what a search engine or a link preview gets: the HTML alone, no scripts
  const html = async (path: string) => (await request.get(path, { headers: { 'User-Agent': 'Twitterbot/1.0' } })).text();
  const home = await html(org);
  expect(home).toContain('<title>Bright Academy</title>');
  expect(home).toContain('<meta name="description" content="Learn in the open"/>');
  const page1 = await html(course.url);
  expect(page1).toContain(`<title>${course.title} | Bright Academy</title>`);
  expect(page1).toContain('<meta property="og:description" content="Two lessons &amp; &lt;b&gt;nothing&lt;/b&gt; else"/>');
  expect(page1).not.toContain('noindex');
  expect(await html(`${course.url}/lesson/${open!.id}`)).not.toContain('noindex');
  expect(await html(`${course.url}/lesson/${locked!.id}`)).toContain('<meta name="robots" content="noindex"/>');
  expect(await html(`/nobody-${uid()}`)).toContain('<title>Academy not found</title>');

  await page.route(icon, (r) => r.fulfill({ contentType: 'image/png', body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64') }));
  await page.goto(org);
  const button = page.getByRole('link', { name: 'View course' });
  await expect(button).toHaveCSS('background-color', 'rgb(255, 204, 0)');
  await expect(button).toHaveCSS('color', 'rgb(0, 0, 0)');
  expect(await page.locator('section').first().evaluate((e) => getComputedStyle(e).backgroundImage)).toContain('rgba(0, 170, 255, 0.15)');
  expect(await page.locator('link[rel~="icon"]').evaluateAll((l) => l.map((e) => (e as HTMLLinkElement).href))).toEqual([icon]);

  // moving between pages without a reload keeps the title right
  await button.click();
  await expect(page).toHaveTitle(`${course.title} | Bright Academy`);
  await page.getByRole('link', { name: 'About' }).first().click();
  await expect(page).toHaveTitle('About | Bright Academy');
});

test('every page fits a phone, renders without errors and has a heading', async ({ page, request }) => {
  test.setTimeout(240_000);
  const admin = await signupTenant(request, 'mobile');
  const course = await courseWith(request, admin, [
    { title: 'A lesson with quite a long title that has to wrap somewhere', type: 'TEXT', content: 'x' },
    { title: 'Quiz', type: 'QUIZ', quiz: { passingScore: 50, questions: [{ id: 'q', text: 'Q?', options: ['a', 'b'], correctAnswer: 'a' }] } },
  ]);
  await request.post(`${API}/courses/${course.id}/enroll`, { headers: bearer(admin) });
  const forum = await (await request.post(`${API}/forums`, { headers: bearer(admin), data: { title: 'Forum' } })).json();
  const program = await (await request.post(`${API}/programs`, { headers: bearer(admin), data: { title: 'Program', published: true, courseIds: [course.id] } })).json();
  await injectSession(page.context(), admin);
  await page.setViewportSize({ width: 360, height: 740 });
  const problems: string[] = [];
  let at = '';
  page.on('pageerror', (e) => problems.push(`${at}: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') problems.push(`${at}: console: ${m.text().slice(0, 200)}`); });
  page.on('response', (r) => { if (r.status() >= 400 && r.url().startsWith(API)) problems.push(`${at}: ${r.status()} ${r.url().slice(API.length)}`); });
  const org = course.url.split('/')[1];
  for (at of [
    '/', '/dashboard', '/setup', '/learn', '/courses', '/programs', '/programs/new', `/programs/${program.id}`, '/certificates', '/grading', '/media', '/tags', '/tags/new',
    '/widgets', '/community', '/community/new', `/community/${forum.id}`, '/audience', '/mcp', '/api-settings', '/webhooks', '/zapier', '/settings', '/settings/landingpage/edit',
    '/stats/analytics', '/stats/compliance', '/account', `/courses/${course.id}/builder`, `/courses/${course.id}/people`, `/courses/${course.id}/exercises`, `/courses/${course.id}/settings`,
    `/${org}`, `/${org}/about`, course.url, '/verify',
  ]) {
    await page.goto(at);
    await page.waitForLoadState('networkidle');
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    if (wide > 0) problems.push(`${at}: ${wide}px wider than the screen`);
    if (at !== '/' && /Next Generation/.test(await page.title())) problems.push(`${at}: has no title of its own`);
    if ((await page.getByRole('heading').count()) === 0) problems.push(`${at}: no heading`);
  }
  expect(problems).toEqual([]);
});
