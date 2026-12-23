import { INestApplication } from '@nestjs/common';
import {
  addMember,
  auth,
  CapturingMail,
  createTestApp,
  drain,
  signupTenant,
} from './helpers';
import { api } from './lms-helpers';
import { PrismaService } from '../src/prisma/prisma.service';

const UA = { 'User-Agent': 'Mozilla/5.0 (Phone)' };

describe('account, sessions and email verification', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let mail: CapturingMail;
  beforeAll(async () => {
    ({ app, prisma, mail } = await createTestApp());
  });
  afterAll(() => app.close());

  const login = async (t: { email: string; password: string }) =>
    (
      await api(app)
        .post('/auth/login')
        .set(UA)
        .send({ email: t.email, password: t.password })
        .expect(200)
    ).body as { accessToken: string; refreshToken: string };
  const refresh = (refreshToken: string) =>
    api(app).post('/auth/refresh').send({ refreshToken });

  it('reads and updates the profile; rejects blank names, null and unknown fields', async () => {
    const t = await signupTenant(app, 'acc');
    const p = await api(app).get('/account').set(auth(t)).expect(200);
    expect(p.body).toMatchObject({
      email: t.email,
      emailVerified: false,
      emailNotifications: true,
    });
    expect(JSON.stringify(p.body)).not.toMatch(/passwordHash/);
    const u = await api(app)
      .patch('/account')
      .set(auth(t))
      .send({ name: '  New Name ', emailNotifications: false })
      .expect(200);
    expect(u.body).toMatchObject({
      name: 'New Name',
      emailNotifications: false,
    });
    for (const bad of [
      { name: '  ' },
      { name: null },
      { emailNotifications: null },
      { email: 'x@example.com' },
    ])
      await api(app).patch('/account').set(auth(t)).send(bad).expect(400);
    await api(app).get('/account').expect(401);
  });

  it('changing the password needs the current one and ends other sessions only', async () => {
    const t = await signupTenant(app, 'pw');
    const phone = await login(t);
    const change = (currentPassword: string, newPassword: string) =>
      api(app)
        .post('/account/password')
        .set(auth(t))
        .send({ currentPassword, newPassword });
    await change('WrongPass1', 'NewPassw0rd1').expect(400);
    await change(t.password, 'weak').expect(400);
    await change(t.password, t.password).expect(400);
    await change(t.password, 'NewPassw0rd1').expect(200);
    await refresh(phone.refreshToken).expect(401);
    await refresh(t.refreshToken).expect(200);
    await api(app)
      .post('/auth/login')
      .send({ email: t.email, password: t.password })
      .expect(401);
  });

  it('lists sessions, marks the current one and signs out another device', async () => {
    const t = await signupTenant(app, 'ses');
    const phone = await login(t);
    const rotated = (await refresh(phone.refreshToken).expect(200)).body;
    const list = (await api(app).get('/account/sessions').set(auth(t))).body;
    expect(list).toHaveLength(2); // rotation does not create a second entry
    expect(list.filter((s: any) => s.current)).toHaveLength(1);
    const other = list.find((s: any) => !s.current);
    const stranger = await signupTenant(app, 'ses2');
    await api(app)
      .delete(`/account/sessions/${other.id}`)
      .set(auth(stranger))
      .expect(404);
    await api(app)
      .delete(`/account/sessions/${other.id}`)
      .set(auth(t))
      .expect(200);
    await refresh(rotated.refreshToken).expect(401);
    await refresh(t.refreshToken).expect(200);
    await login(t);
    await login(t);
    const r = await api(app)
      .post('/account/sessions/revoke-others')
      .set(auth(t))
      .expect(200);
    expect(r.body).toEqual({ revoked: 2 });
  });

  it('switching workspace continues the session instead of leaving a second one behind', async () => {
    const admin = await signupTenant(app, 'swa');
    const m = await addMember(app, prisma, admin.workspaceId, 'STUDENT', 'swm');
    const list = (await api(app).get('/account/sessions').set(auth(m))).body;
    expect(list).toHaveLength(1);
    expect(list[0].current).toBe(true);
  });

  it('an ended session cannot be revived by switching workspace', async () => {
    const t = await signupTenant(app, 'dead');
    await api(app)
      .post('/auth/logout')
      .send({ refreshToken: t.refreshToken })
      .expect(200);
    await api(app)
      .post('/auth/switch-workspace')
      .set(auth(t))
      .send({ workspaceId: t.workspaceId })
      .expect(401);
  });

  it('verifies the address through the emailed link, idempotently', async () => {
    const t = await signupTenant(app, 'ver');
    await drain(app);
    const token = /verify-email\?token=([\w-]+)/.exec(
      mail.last(t.email)!.text,
    )![1];
    await api(app)
      .post('/auth/verify-email')
      .send({ token: 'not-a-real-token' })
      .expect(400);
    await api(app)
      .post('/account/verify-email/resend')
      .set(auth(t))
      .expect(429); // one was just sent
    await api(app).post('/auth/verify-email').send({ token }).expect(200);
    await api(app).post('/auth/verify-email').send({ token }).expect(200);
    const me = await api(app).get('/auth/me').set(auth(t)).expect(200);
    expect(me.body.user.emailVerified).toBe(true);
    const again = await api(app)
      .post('/account/verify-email/resend')
      .set(auth(t))
      .expect(200);
    expect(again.body).toEqual({ alreadyVerified: true, queued: false });
  });

  it('an expired link is refused, and a link is void once the address changed', async () => {
    const t = await signupTenant(app, 'exp');
    await drain(app);
    const token = /verify-email\?token=([\w-]+)/.exec(
      mail.last(t.email)!.text,
    )![1];
    await prisma.user.update({
      where: { id: t.userId },
      data: { email: `new-${t.email}` },
    });
    await api(app).post('/auth/verify-email').send({ token }).expect(400);
    await prisma.user.update({
      where: { id: t.userId },
      data: { email: t.email },
    });
    await prisma.emailVerificationToken.updateMany({
      where: { userId: t.userId },
      data: { expiresAt: new Date(0) },
    });
    await api(app).post('/auth/verify-email').send({ token }).expect(400);
  });

  it('REQUIRE_EMAIL_VERIFICATION blocks invitations until the address is confirmed', async () => {
    const t = await signupTenant(app, 'pol');
    const invite = () =>
      api(app)
        .post('/audience/invite')
        .set(auth(t))
        .send({ email: `p-${t.email}` });
    process.env.REQUIRE_EMAIL_VERIFICATION = 'true';
    try {
      await invite().expect(403);
      await prisma.user.update({
        where: { id: t.userId },
        data: { emailVerifiedAt: new Date() },
      });
      await invite().expect(201);
    } finally {
      delete process.env.REQUIRE_EMAIL_VERIFICATION;
    }
  });

  it('API keys never reach account, webhook or key management routes', async () => {
    const t = await signupTenant(app, 'key');
    const { key } = (
      await api(app)
        .post('/api-keys')
        .set(auth(t))
        .send({ name: 'k' })
        .expect(201)
    ).body;
    for (const path of [
      '/account',
      '/account/sessions',
      '/webhooks',
      '/api-keys',
    ])
      await api(app).get(path).set('x-api-key', key).expect(403);
    await api(app)
      .post('/api-keys')
      .set(auth(t))
      .send({ name: 'k', scopes: ['everything'] })
      .expect(400);
  });
});

describe('platform behaviour', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  beforeAll(async () => {
    ({ app, prisma } = await createTestApp());
  });
  afterAll(() => app.close());

  it('health: ready reports 503 while the database is unreachable, live stays up', async () => {
    await api(app).get('/health').expect(200);
    await api(app).get('/health/ready').expect(200);
    const spy = jest
      .spyOn(prisma, '$queryRaw')
      .mockRejectedValue(new Error('down'));
    try {
      await api(app).get('/health').expect(503);
      await api(app).get('/health/live').expect(200);
    } finally {
      spy.mockRestore();
    }
  });

  it('a database outage is a 500, not "invalid credentials"', async () => {
    const t = await signupTenant(app, 'out');
    const spy = jest
      .spyOn(prisma.workspaceMember, 'findUnique')
      .mockRejectedValue(new Error('down'));
    try {
      await api(app).get('/courses').set(auth(t)).expect(500);
    } finally {
      spy.mockRestore();
    }
  });

  it('every response carries a request id, and errors repeat it', async () => {
    const r = await api(app)
      .get('/courses')
      .set('x-request-id', 'client-id-123')
      .expect(401);
    expect(r.headers['x-request-id']).toBe('client-id-123');
    expect(r.body.requestId).toBe('client-id-123');
    const own = await api(app)
      .get('/courses')
      .set('x-request-id', 'bad id\t!')
      .expect(401);
    expect(own.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('malformed and oversized bodies are client errors', async () => {
    const send = (body: string) =>
      api(app)
        .post('/auth/login')
        .set('Content-Type', 'application/json')
        .send(body);
    await send('{"email":').expect(400);
    await send(JSON.stringify({ email: 'x'.repeat(3_000_000) })).expect(413);
  });

  it('a lesson can hold the documented 200,000 characters', async () => {
    const t = await signupTenant(app, 'big');
    const course = (
      await api(app).post('/courses').set(auth(t)).send({ title: 'Big' })
    ).body;
    const mod = (
      await api(app)
        .post(`/courses/${course.id}/modules`)
        .set(auth(t))
        .send({ title: 'M' })
    ).body;
    const add = (n: number) =>
      api(app)
        .post(`/modules/${mod.id}/lessons`)
        .set(auth(t))
        .send({ title: 'L', content: 'x'.repeat(n) });
    await add(200_000).expect(201);
    await add(200_001).expect(400);
  });

  it('a workspace cannot take a slug the app itself uses', async () => {
    const t = await signupTenant(app, 'slug');
    await api(app)
      .post('/workspaces')
      .set(auth(t))
      .send({ name: 'Courses', slug: 'courses' })
      .expect(400);
    const auto = await api(app)
      .post('/workspaces')
      .set(auth(t))
      .send({ name: 'Courses' })
      .expect(201);
    expect(auto.body.slug).toMatch(/^courses-[0-9a-f]+$/);
  });
});
