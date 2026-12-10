import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createTestApp, signupTenant } from './helpers';

const ORIGIN = 'http://localhost:3000';
const PASSWORD = 'Password123!';

const cookieOf = (res: request.Response): string => {
  const set = res.headers['set-cookie'] as unknown as string[] | undefined;
  return set?.find((c) => c.startsWith('gx_rt=')) ?? '';
};
const pair = (cookie: string) => cookie.split(';')[0];

describe('refresh token cookie for browser clients', () => {
  let app: INestApplication;
  const srv = () => app.getHttpServer();

  beforeAll(async () => {
    ({ app } = await createTestApp());
  });
  afterAll(async () => {
    await app.close();
  });

  const browserSignup = () =>
    request(srv())
      .post('/auth/signup')
      .set('Origin', ORIGIN)
      .send({
        email: `cookie-${Date.now()}-${Math.random().toString(36).slice(2)}@example.com`,
        name: 'Cookie User',
        password: PASSWORD,
      })
      .expect(201);

  it('a browser gets an httpOnly cookie and no token in the body', async () => {
    const res = await browserSignup();
    expect(res.body.accessToken).toBeTruthy();
    expect(res.body.refreshToken).toBeUndefined();
    expect(cookieOf(res)).toMatch(/HttpOnly/i);
    expect(cookieOf(res)).toMatch(/SameSite=Lax/i);
  });

  it('refresh rotates the cookie and never returns the token in the body', async () => {
    const first = await browserSignup();
    const res = await request(srv())
      .post('/auth/refresh')
      .set('Origin', ORIGIN)
      .set('Cookie', pair(cookieOf(first)))
      .send({})
      .expect(200);
    expect(res.body.refreshToken).toBeUndefined();
    expect(pair(cookieOf(res))).not.toBe(pair(cookieOf(first)));
  });

  it('cookie refresh is refused without an allowed origin', async () => {
    const first = await browserSignup();
    const cookie = pair(cookieOf(first));
    await request(srv())
      .post('/auth/refresh')
      .set('Cookie', cookie)
      .send({})
      .expect(403);
    await request(srv())
      .post('/auth/refresh')
      .set('Origin', 'https://evil.example')
      .set('Cookie', cookie)
      .send({})
      .expect(403);
  });

  it('logout revokes the cookie session and clears the cookie', async () => {
    const first = await browserSignup();
    const cookie = pair(cookieOf(first));
    const out = await request(srv())
      .post('/auth/logout')
      .set('Origin', ORIGIN)
      .set('Cookie', cookie)
      .send({})
      .expect(200);
    expect(pair(cookieOf(out))).toBe('gx_rt=');
    await request(srv())
      .post('/auth/refresh')
      .set('Origin', ORIGIN)
      .set('Cookie', cookie)
      .send({})
      .expect(401);
  });

  it('refresh with neither cookie nor body token is 401', async () => {
    await request(srv())
      .post('/auth/refresh')
      .set('Origin', ORIGIN)
      .send({})
      .expect(401);
  });

  it('non-browser clients still receive the token in the body', async () => {
    const t = await signupTenant(app, 'api');
    expect(t.refreshToken).toBeTruthy();
  });
});
