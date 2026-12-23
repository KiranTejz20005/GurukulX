import './media-env';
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
import { StorageService } from '../src/storage/storage.service';
import { describeIf, ensureBucket, MINIO, portOpen } from './integration-env';

const up = portOpen(MINIO.host, MINIO.port);
const d = describeIf(
  up,
  'media e2e',
  'Run `npm run infra:up`, or set TEST_S3_ENDPOINT / TEST_S3_KEY / TEST_S3_SECRET.',
);

d('media (real Postgres + real MinIO)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let storage: StorageService;
  let A: TestTenant;
  let B: TestTenant;
  let instructor: any;
  let student: any;
  const png = Buffer.from('89504e470d0a1a0a', 'hex');
  const srv = () => app.getHttpServer();

  beforeAll(async () => {
    await ensureBucket();
    ({ app, prisma } = await createTestApp());
    storage = app.get(StorageService);
    A = await signupTenant(app, 'mA');
    B = await signupTenant(app, 'mB');
    instructor = await addMember(
      app,
      prisma,
      A.workspaceId,
      'INSTRUCTOR',
      'mi',
    );
    student = await addMember(app, prisma, A.workspaceId, 'STUDENT', 'ms');
  });
  afterAll(async () => {
    await app.close();
  });

  let uploadedId: string;
  let uploadedKey: string;

  it('instructor uploads multipart; key is server-generated and file is downloadable via signed url', async () => {
    const res = await request(srv())
      .post('/media/upload')
      .set(auth(instructor))
      .attach('file', png, {
        filename: '../../evil name!.png',
        contentType: 'image/png',
      })
      .expect(201);
    uploadedId = res.body.id;
    expect(res.body.filename).toBe('evil-name.png');
    expect(res.body.url).toBeNull();
    expect(res.body.storageKey).toBeUndefined();
    const row = await prisma.media.findUnique({ where: { id: uploadedId } });
    uploadedKey = row!.storageKey!;
    expect(uploadedKey).toMatch(
      new RegExp(
        `^workspaces/${A.workspaceId}/\\d{4}/[0-9a-f-]{36}-evil-name\\.png$`,
      ),
    );
    expect(row!.uploadedById).toBe(instructor.userId);
    const one = await request(srv())
      .get(`/media/${uploadedId}`)
      .set(auth(instructor))
      .expect(200);
    const dl = await fetch(one.body.downloadUrl);
    expect(dl.status).toBe(200);
    expect(Buffer.from(await dl.arrayBuffer()).equals(png)).toBe(true);
  });

  it('the library is staff-only: students cannot browse, open, upload or delete', async () => {
    const list = await request(srv())
      .get('/media')
      .set(auth(instructor))
      .expect(200);
    expect(list.body.total).toBeGreaterThanOrEqual(1);
    expect(list.body.items[0].downloadUrl).toContain('X-Amz-Signature');
    for (const path of ['/media', '/media/storage', `/media/${uploadedId}`])
      await request(srv()).get(path).set(auth(student)).expect(403);
    await request(srv())
      .post('/media/upload')
      .set(auth(student))
      .attach('file', png, { filename: 'a.png', contentType: 'image/png' })
      .expect(403);
    await request(srv())
      .post('/media/upload-url')
      .set(auth(student))
      .send({ filename: 'a.png', mimeType: 'image/png', size: 5 })
      .expect(403);
    await request(srv())
      .delete(`/media/${uploadedId}`)
      .set(auth(student))
      .expect(403);
  });

  it('rejects disallowed mime, oversize, missing file, and legacy URL registration', async () => {
    await request(srv())
      .post('/media/upload')
      .set(auth(instructor))
      .attach('file', Buffer.from('MZ'), {
        filename: 'a.exe',
        contentType: 'application/x-msdownload',
      })
      .expect(415);
    await request(srv())
      .post('/media/upload')
      .set(auth(instructor))
      .attach('file', Buffer.alloc(2 * 1024 * 1024), {
        filename: 'big.png',
        contentType: 'image/png',
      })
      .expect(413);
    await request(srv())
      .post('/media/upload')
      .set(auth(instructor))
      .expect(400);
    await request(srv())
      .post('/media')
      .set(auth(instructor))
      .send({
        filename: 'x.png',
        url: 'http://evil',
        mimeType: 'image/png',
        size: 1,
      })
      .expect(404);
  });

  it('filters by type and paginates', async () => {
    const imgs = await request(srv())
      .get('/media?type=image&pageSize=1')
      .set(auth(instructor))
      .expect(200);
    expect(imgs.body.items.length).toBe(1);
    expect(imgs.body.pageSize).toBe(1);
    const vids = await request(srv())
      .get('/media?type=video')
      .set(auth(instructor))
      .expect(200);
    expect(vids.body.total).toBe(0);
    await request(srv())
      .get('/media?type=bogus')
      .set(auth(instructor))
      .expect(400);
  });

  it('presigned flow: upload-url -> PUT -> complete; size mismatch fails; incomplete rejected', async () => {
    const body = Buffer.from('hello presigned video');
    const r = await request(srv())
      .post('/media/upload-url')
      .set(auth(instructor))
      .send({ filename: 'clip.mp4', mimeType: 'video/mp4', size: body.length })
      .expect(201);
    const id = r.body.media.id;
    expect(r.body.media.status).toBe('PENDING');
    await request(srv())
      .post(`/media/${id}/complete`)
      .set(auth(instructor))
      .expect(400); // not uploaded yet
    const put = await fetch(r.body.uploadUrl, {
      method: 'PUT',
      headers: r.body.headers,
      body,
    });
    expect(put.status).toBe(200);
    const done = await request(srv())
      .post(`/media/${id}/complete`)
      .set(auth(instructor))
      .expect(200);
    expect(done.body.status).toBe('READY');
    // tenant B cannot complete/see it
    await request(srv()).post(`/media/${id}/complete`).set(auth(B)).expect(404);

    const r2 = await request(srv())
      .post('/media/upload-url')
      .set(auth(instructor))
      .send({ filename: 'c2.mp4', mimeType: 'video/mp4', size: 999 })
      .expect(201);
    await fetch(r2.body.uploadUrl, {
      method: 'PUT',
      headers: r2.body.headers,
      body,
    });
    await request(srv())
      .post(`/media/${r2.body.media.id}/complete`)
      .set(auth(instructor))
      .expect(400);
    expect(
      (await prisma.media.findUnique({ where: { id: r2.body.media.id } }))!
        .status,
    ).toBe('FAILED');
  });

  it('stale PENDING rows are cleaned lazily', async () => {
    const r = await request(srv())
      .post('/media/upload-url')
      .set(auth(instructor))
      .send({ filename: 'old.mp4', mimeType: 'video/mp4', size: 10 })
      .expect(201);
    await prisma.media.update({
      where: { id: r.body.media.id },
      data: { createdAt: new Date(Date.now() - 2 * 3600_000) },
    });
    await request(srv()).get('/media').set(auth(instructor)).expect(200);
    expect(
      await prisma.media.findUnique({ where: { id: r.body.media.id } }),
    ).toBeNull();
  });

  it('storage stats and quota enforcement', async () => {
    const s = await request(srv())
      .get('/media/storage')
      .set(auth(instructor))
      .expect(200);
    expect(s.body.totalBytes).toBeGreaterThan(0);
    expect(s.body.breakdown.image).toBe(png.length);
    expect(s.body.limitBytes).toBe(5 * 1024 ** 3);
    process.env.MEDIA_WORKSPACE_LIMIT_BYTES = String(s.body.totalBytes + 3);
    try {
      await request(srv())
        .post('/media/upload')
        .set(auth(instructor))
        .attach('file', Buffer.alloc(100), {
          filename: 'q.png',
          contentType: 'image/png',
        })
        .expect(413);
      await request(srv())
        .post('/media/upload-url')
        .set(auth(instructor))
        .send({ filename: 'q.mp4', mimeType: 'video/mp4', size: 100 })
        .expect(413);
    } finally {
      delete process.env.MEDIA_WORKSPACE_LIMIT_BYTES;
    }
  });

  it('cross-tenant isolation: 404 and data untouched', async () => {
    await request(srv()).get(`/media/${uploadedId}`).set(auth(B)).expect(404);
    await request(srv())
      .delete(`/media/${uploadedId}`)
      .set(auth(B))
      .expect(404);
    const listB = await request(srv()).get('/media').set(auth(B)).expect(200);
    expect(listB.body.total).toBe(0);
    expect(await storage.head(uploadedKey)).not.toBeNull();
  });

  it('delete removes object then row; storage failure keeps row', async () => {
    const del = jest
      .spyOn(storage, 'delete')
      .mockRejectedValueOnce(new Error('boom'));
    await request(srv())
      .delete(`/media/${uploadedId}`)
      .set(auth(instructor))
      .expect(502);
    del.mockRestore();
    expect(
      await prisma.media.findUnique({ where: { id: uploadedId } }),
    ).not.toBeNull();
    await request(srv())
      .delete(`/media/${uploadedId}`)
      .set(auth(instructor))
      .expect(200);
    expect(
      await prisma.media.findUnique({ where: { id: uploadedId } }),
    ).toBeNull();
    expect(await storage.head(uploadedKey)).toBeNull();
    await request(srv())
      .get(`/media/${uploadedId}`)
      .set(auth(instructor))
      .expect(404);
  });

  it('requires authentication', async () => {
    await request(srv()).get('/media').expect(401);
  });

  describe('quota and size limits', () => {
    const previous = process.env.MEDIA_WORKSPACE_LIMIT_BYTES;
    afterEach(() => {
      if (previous === undefined)
        delete process.env.MEDIA_WORKSPACE_LIMIT_BYTES;
      else process.env.MEDIA_WORKSPACE_LIMIT_BYTES = previous;
    });

    const reserve = (t: TestTenant, size: number) =>
      request(srv())
        .post('/media/upload-url')
        .set(auth(t))
        .send({ filename: 'clip.mp4', mimeType: 'video/mp4', size });

    it('concurrent reservations cannot exceed the workspace quota', async () => {
      const C = await signupTenant(app, 'mQ');
      process.env.MEDIA_WORKSPACE_LIMIT_BYTES = '1500';
      const results = await Promise.all(
        Array.from({ length: 8 }, () => reserve(C, 1000)),
      );
      expect(results.filter((r) => r.status === 201)).toHaveLength(1);
      expect(results.filter((r) => r.status === 413)).toHaveLength(7);
      expect(
        await prisma.media.count({ where: { workspaceId: C.workspaceId } }),
      ).toBe(1);
    });

    it('records objects larger than 2 GiB', async () => {
      const D = await signupTenant(app, 'mL');
      const size = 3 * 1024 ** 3;
      process.env.MEDIA_WORKSPACE_LIMIT_BYTES = String(10 * 1024 ** 3);
      const res = await reserve(D, size).expect(201);
      expect(res.body.media.size).toBe(size);
      const stats = await request(srv())
        .get('/media/storage')
        .set(auth(D))
        .expect(200);
      expect(stats.body.totalBytes).toBe(size);
    });
  });
});
