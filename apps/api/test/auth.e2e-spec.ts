import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createTestApp, signupTenant, auth, CapturingMail } from './helpers';
import { PrismaService } from '../src/prisma/prisma.service';

describe('Auth (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let mail: CapturingMail;
  beforeAll(async () => ({ app, prisma, mail } = await createTestApp()));
  afterAll(() => app.close());
  const http = () => request(app.getHttpServer());

  it('rejects unauthenticated access to protected routes', async () => {
    await http().get('/courses').expect(401);
    await http().get('/auth/me').expect(401);
  });

  it('ignores spoofed identity headers', async () => {
    await http()
      .get('/courses')
      .set('x-workspace-id', 'x')
      .set('x-user-id', 'y')
      .set('x-user-role', 'ADMIN')
      .expect(401);
  });

  it('signup stores a hashed password, normalizes email, and rejects duplicates / weak passwords', async () => {
    const t = await signupTenant(app, 'auth');
    const u = await prisma.user.findUnique({ where: { id: t.userId } });
    expect(u?.passwordHash).toMatch(/^\$2[aby]\$/);
    await http()
      .post('/auth/signup')
      .send({
        email: t.email.toUpperCase(),
        name: 'x',
        password: 'Passw0rdTest',
      })
      .expect(409);
    await http()
      .post('/auth/signup')
      .send({ email: 'weak@example.com', name: 'x', password: 'weak' })
      .expect(400);
    await http()
      .post('/auth/signup')
      .send({
        email: 'weak@example.com',
        name: 'x',
        password: 'Passw0rdTest',
        role: 'ADMIN',
      })
      .expect(400);
  });

  it('login verifies the password', async () => {
    const t = await signupTenant(app, 'login');
    await http()
      .post('/auth/login')
      .send({ email: t.email, password: 'WrongPass1' })
      .expect(401);
    await http()
      .post('/auth/login')
      .send({ email: 'nobody@example.com', password: 'Passw0rdTest' })
      .expect(401);
    const ok = await http()
      .post('/auth/login')
      .send({ email: t.email.toUpperCase(), password: t.password })
      .expect(200);
    expect(ok.body.accessToken).toBeTruthy();
    const me = await http().get('/auth/me').set(auth(ok.body)).expect(200);
    expect(me.body.user.id).toBe(t.userId);
    expect(me.body.role).toBe('ADMIN');
  });

  it('rejects forged / tampered tokens', async () => {
    const t = await signupTenant(app, 'forge');
    await http()
      .get('/auth/me')
      .set('Authorization', `Bearer ${t.accessToken}x`)
      .expect(401);
    await http()
      .get('/auth/me')
      .set('Authorization', 'Bearer mock-jwt-token-abc')
      .expect(401);
  });

  it('refresh rotates tokens and detects reuse', async () => {
    const t = await signupTenant(app, 'refresh');
    const r1 = await http()
      .post('/auth/refresh')
      .send({ refreshToken: t.refreshToken })
      .expect(200);
    expect(r1.body.refreshToken).not.toBe(t.refreshToken);
    await http()
      .post('/auth/refresh')
      .send({ refreshToken: t.refreshToken })
      .expect(401); // reuse
    await http()
      .post('/auth/refresh')
      .send({ refreshToken: r1.body.refreshToken })
      .expect(401); // family revoked
  });

  it('logout revokes the refresh token', async () => {
    const t = await signupTenant(app, 'logout');
    await http()
      .post('/auth/logout')
      .send({ refreshToken: t.refreshToken })
      .expect(200);
    await http()
      .post('/auth/refresh')
      .send({ refreshToken: t.refreshToken })
      .expect(401);
  });

  it('password reset: never leaks the token, emails it, single use, invalidates sessions', async () => {
    const t = await signupTenant(app, 'reset');
    const res = await http()
      .post('/auth/forgot-password')
      .send({ email: t.email })
      .expect(200);
    expect(JSON.stringify(res.body)).not.toMatch(/token/i);
    const unknown = await http()
      .post('/auth/forgot-password')
      .send({ email: 'ghost@example.com' })
      .expect(200);
    expect(unknown.body).toEqual(res.body);
    const token = /token=([\w-]+)/.exec(mail.last(t.email)!.text)![1];
    await http()
      .post('/auth/reset-password')
      .send({ token, newPassword: 'weak' })
      .expect(400);
    await http()
      .post('/auth/reset-password')
      .send({ token, newPassword: 'NewPassw0rd1' })
      .expect(200);
    await http()
      .post('/auth/reset-password')
      .send({ token, newPassword: 'NewPassw0rd2' })
      .expect(400);
    await http()
      .post('/auth/login')
      .send({ email: t.email, password: t.password })
      .expect(401);
    await http()
      .post('/auth/login')
      .send({ email: t.email, password: 'NewPassw0rd1' })
      .expect(200);
    await http()
      .post('/auth/refresh')
      .send({ refreshToken: t.refreshToken })
      .expect(401);
  });

  it('token for a workspace is rejected once membership is removed', async () => {
    const t = await signupTenant(app, 'revoked');
    await prisma.workspaceMember.deleteMany({ where: { userId: t.userId } });
    await http().get('/auth/me').set(auth(t)).expect(401);
  });
});
