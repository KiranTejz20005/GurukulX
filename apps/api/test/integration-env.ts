import { spawnSync } from 'child_process';
import {
  CreateBucketCommand,
  HeadBucketCommand,
  S3Client,
} from '@aws-sdk/client-s3';

/** Synchronous TCP reachability probe so describe() can be chosen at load time. */
export function portOpen(host: string, port: number): boolean {
  const r = spawnSync(process.execPath, [
    '-e',
    `const s=require('net').connect(${port},'${host}');s.on('connect',()=>{s.end();process.exit(0)});s.on('error',()=>process.exit(1));setTimeout(()=>process.exit(1),1500)`,
  ]);
  return r.status === 0;
}

export const MINIO = { host: 'localhost', port: 9100 };
export const MAILPIT_SMTP = { host: 'localhost', port: 1026 };
export const MAILPIT_API = 'http://localhost:8026/api/v1';

export function describeIf(up: boolean, what: string, hint: string) {
  if (!up) console.warn(`\n*** SKIPPING ${what}: not reachable. ${hint}\n`);
  return up ? describe : describe.skip;
}

export function useMinioEnv(bucket = 'gurukulx-test') {
  Object.assign(process.env, {
    S3_ENDPOINT: `http://${MINIO.host}:${MINIO.port}`,
    S3_REGION: 'us-east-1',
    S3_BUCKET: bucket,
    S3_ACCESS_KEY_ID: 'minio',
    S3_SECRET_ACCESS_KEY: 'minio12345',
    S3_FORCE_PATH_STYLE: 'true',
  });
}

export async function ensureBucket(bucket = 'gurukulx-test') {
  const s3 = new S3Client({
    region: 'us-east-1',
    endpoint: `http://${MINIO.host}:${MINIO.port}`,
    forcePathStyle: true,
    credentials: { accessKeyId: 'minio', secretAccessKey: 'minio12345' },
  });
  try {
    await s3.send(new HeadBucketCommand({ Bucket: bucket }));
  } catch {
    await s3.send(new CreateBucketCommand({ Bucket: bucket }));
  }
}
