import { randomUUID } from 'crypto';
import { StorageService } from '../src/storage/storage.service';
import {
  describeIf,
  ensureBucket,
  MINIO,
  portOpen,
  useMinioEnv,
} from './integration-env';

const up = portOpen(MINIO.host, MINIO.port);
const d = describeIf(
  up,
  'MinIO storage tests',
  'Run `npm run infra:up`, or set TEST_S3_ENDPOINT / TEST_S3_KEY / TEST_S3_SECRET.',
);

d('StorageService against real MinIO', () => {
  const storage = new StorageService();
  beforeAll(async () => {
    useMinioEnv();
    await ensureBucket();
  });

  it('put / head / signed download / delete roundtrip', async () => {
    const key = `tests/${randomUUID()}.txt`;
    await storage.put(key, Buffer.from('hello world'), 'text/plain');
    expect(await storage.head(key)).toMatchObject({ size: 11 });
    const url = await storage.getSignedDownloadUrl(key, 60);
    const res = await fetch(url);
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('hello world');
    await storage.delete(key);
    expect(await storage.head(key)).toBeNull();
    expect((await fetch(url)).status).toBe(404);
  });

  it('presigned upload url accepts PUT', async () => {
    const key = `tests/${randomUUID()}.bin`;
    const url = await storage.getSignedUploadUrl(key, 'text/plain', 60);
    const put = await fetch(url, {
      method: 'PUT',
      headers: { 'Content-Type': 'text/plain' },
      body: 'abc',
    });
    expect(put.status).toBe(200);
    expect((await storage.head(key))?.size).toBe(3);
    await storage.delete(key);
  });

  it('rejects when unconfigured', async () => {
    const saved = { ...process.env };
    for (const k of ['S3_BUCKET', 'R2_BUCKET_NAME']) delete process.env[k];
    await expect(storage.put('x', 'y')).rejects.toThrow(/not configured/);
    process.env = saved;
  });
});
