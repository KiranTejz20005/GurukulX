import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import {
  addMember,
  auth,
  createTestApp,
  signupTenant,
  TestTenant,
} from './helpers';
import { PrismaService } from '../src/prisma/prisma.service';
import { sha256 } from '../src/auth/jwt-auth.guard';

describe('api-keys (real Postgres)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let A: TestTenant;
  let B: TestTenant;
  let instructor: any;
  const srv = () => app.getHttpServer();
  let key: string;
  let keyId: string;

  beforeAll(async () => {
    ({ app, prisma } = await createTestApp());
    A = await signupTenant(app, 'kA');
    B = await signupTenant(app, 'kB');
    instructor = await addMember(
      app,
      prisma,
      A.workspaceId,
      'INSTRUCTOR',
      'ki',
    );
  });
  afterAll(async () => {
    await app.close();
  });

  it('only ADMIN can create/list/revoke', async () => {
    await request(srv())
      .post('/api-keys')
      .set(auth(instructor))
      .send({ name: 'x' })
      .expect(403);
    await request(srv()).get('/api-keys').set(auth(instructor)).expect(403);
    await request(srv())
      .delete('/api-keys/abc')
      .set(auth(instructor))
      .expect(403);
    await request(srv()).post('/api-keys').send({ name: 'x' }).expect(401);
  });

  it('create returns the key once; stores only prefix + hash; createdById set', async () => {
    const res = await request(srv())
      .post('/api-keys')
      .set(auth(A))
      .send({ name: 'CI', scopes: ['media:read'], expiresInDays: 30 })
      .expect(201);
    key = res.body.key;
    keyId = res.body.id;
    expect(key).toMatch(/^gk_live_[A-Za-z0-9_-]{43}$/);
    expect(res.body.keyPrefix).toBe(key.slice(0, 16));
    expect(res.body.keyHash).toBeUndefined();
    const row = await prisma.apiKey.findUnique({ where: { id: keyId } });
    expect(row!.keyHash).toBe(sha256(key));
    expect(row!.createdById).toBe(A.userId);
    expect(row!.expiresAt!.getTime()).toBeGreaterThan(
      Date.now() + 29 * 86400_000,
    );
    expect(JSON.stringify(row)).not.toContain(key);
    const n = await prisma.notification.findFirst({
      where: { workspaceId: A.workspaceId, type: 'API_KEY' },
    });
    expect(n).not.toBeNull();
  });

  it('validates input', async () => {
    await request(srv()).post('/api-keys').set(auth(A)).send({}).expect(400);
    await request(srv())
      .post('/api-keys')
      .set(auth(A))
      .send({ name: 'x', extra: 1 })
      .expect(400);
    await request(srv())
      .post('/api-keys')
      .set(auth(A))
      .send({ name: 'x', expiresInDays: 0 })
      .expect(400);
  });

  it('list never exposes key or hash', async () => {
    const res = await request(srv()).get('/api-keys').set(auth(A)).expect(200);
    const item = res.body.find((k: any) => k.id === keyId);
    expect(item).toBeDefined();
    expect(Object.keys(item).sort()).toEqual([
      'createdAt',
      'createdById',
      'expiresAt',
      'id',
      'keyPrefix',
      'lastUsedAt',
      'name',
      'revokedAt',
      'scopes',
    ]);
    expect(JSON.stringify(res.body)).not.toContain(key);
    const listB = await request(srv())
      .get('/api-keys')
      .set(auth(B))
      .expect(200);
    expect(listB.body.find((k: any) => k.id === keyId)).toBeUndefined();
  });

  it('key authenticates a real endpoint and updates lastUsedAt; cannot cross tenants', async () => {
    const before = await prisma.apiKey.findUnique({ where: { id: keyId } });
    expect(before!.lastUsedAt).toBeNull();
    const ok = await request(srv())
      .get('/media/storage')
      .set('x-api-key', key)
      .expect(200);
    expect(ok.body.count).toBe(0);
    expect(
      (await prisma.apiKey.findUnique({ where: { id: keyId } }))!.lastUsedAt,
    ).not.toBeNull();
    // x-api-key for A reading B's data: workspace is bound to the key, B's media invisible
    const mediaB = await prisma.media.create({
      data: {
        workspaceId: B.workspaceId,
        filename: 'b.png',
        mimeType: 'image/png',
        size: 5,
        status: 'READY',
      },
    });
    await request(srv())
      .get(`/media/${mediaB.id}`)
      .set('x-api-key', key)
      .expect(404);
    await request(srv())
      .get(`/media/${mediaB.id}`)
      .set('Authorization', `Bearer ${key}`)
      .expect(404);
  });

  it('a key cannot manage API keys', async () => {
    await request(srv())
      .post('/api-keys')
      .set('x-api-key', key)
      .send({ name: 'escalate' })
      .expect(403);
    await request(srv()).get('/api-keys').set('x-api-key', key).expect(403);
    await request(srv())
      .delete(`/api-keys/${keyId}`)
      .set('x-api-key', key)
      .expect(403);
  });

  it('forged and malformed keys are 401', async () => {
    await request(srv())
      .get('/media/storage')
      .set('x-api-key', 'gk_live_' + 'A'.repeat(43))
      .expect(401);
    await request(srv())
      .get('/media/storage')
      .set('x-api-key', 'garbage')
      .expect(401);
    await request(srv())
      .get('/media/storage')
      .set('x-api-key', key.slice(0, -1) + (key.endsWith('A') ? 'B' : 'A'))
      .expect(401);
  });

  it('expired key is 401', async () => {
    const res = await request(srv())
      .post('/api-keys')
      .set(auth(A))
      .send({ name: 'short', expiresInDays: 1 })
      .expect(201);
    await request(srv())
      .get('/media/storage')
      .set('x-api-key', res.body.key)
      .expect(200);
    await prisma.apiKey.update({
      where: { id: res.body.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    await request(srv())
      .get('/media/storage')
      .set('x-api-key', res.body.key)
      .expect(401);
  });

  it('revoke: cross-tenant 404, then revoked key is 401 and listed with revokedAt', async () => {
    await request(srv()).delete(`/api-keys/${keyId}`).set(auth(B)).expect(404);
    expect(
      (await prisma.apiKey.findUnique({ where: { id: keyId } }))!.revokedAt,
    ).toBeNull();
    const res = await request(srv())
      .delete(`/api-keys/${keyId}`)
      .set(auth(A))
      .expect(200);
    expect(res.body.revokedAt).toBeTruthy();
    expect(res.body.keyHash).toBeUndefined();
    await request(srv())
      .get('/media/storage')
      .set('x-api-key', key)
      .expect(401);
    const list = await request(srv()).get('/api-keys').set(auth(A)).expect(200);
    expect(list.body.find((k: any) => k.id === keyId).revokedAt).toBeTruthy();
    await request(srv())
      .delete('/api-keys/does-not-exist')
      .set(auth(A))
      .expect(404);
  });

  it('key stops working when its creator loses membership', async () => {
    const res = await request(srv())
      .post('/api-keys')
      .set(auth(A))
      .send({ name: 'tmp' })
      .expect(201);
    await prisma.workspaceMember.delete({
      where: {
        userId_workspaceId: { userId: A.userId, workspaceId: A.workspaceId },
      },
    });
    await request(srv())
      .get('/media/storage')
      .set('x-api-key', res.body.key)
      .expect(401);
    await prisma.workspaceMember.create({
      data: { userId: A.userId, workspaceId: A.workspaceId, role: 'ADMIN' },
    });
  });
});
