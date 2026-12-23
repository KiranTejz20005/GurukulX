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

const env = (k: string, d: string) => process.env[k] || d;

// Defaults match docker-compose.dev.yml (`npm run infra:up`).
const s3 = new URL(env('TEST_S3_ENDPOINT', 'http://localhost:9000'));
const S3_KEY = env('TEST_S3_KEY', 'minioadmin');
const S3_SECRET = env('TEST_S3_SECRET', 'minioadmin');
export const MINIO = { host: s3.hostname, port: Number(s3.port || 80) };
export const MAILPIT_SMTP = {
  host: env('TEST_SMTP_HOST', 'localhost'),
  port: Number(env('TEST_SMTP_PORT', '1025')),
};
export const MAILPIT_API = `${env('TEST_MAILPIT_URL', 'http://localhost:8025')}/api/v1`;

/** Skips locally when a service is not running. With REQUIRE_INTEGRATION=1 (CI) that is a failure instead. */
export function describeIf(up: boolean, what: string, hint: string) {
  if (!up && process.env.REQUIRE_INTEGRATION === '1')
    throw new Error(`${what} is not reachable. ${hint}`);
  if (!up) console.warn(`\n*** SKIPPING ${what}: not reachable. ${hint}\n`);
  return up ? describe : describe.skip;
}

export function useMinioEnv(bucket = 'gurukulx-test') {
  Object.assign(process.env, {
    S3_ENDPOINT: s3.origin,
    S3_REGION: 'us-east-1',
    S3_BUCKET: bucket,
    S3_ACCESS_KEY_ID: S3_KEY,
    S3_SECRET_ACCESS_KEY: S3_SECRET,
    S3_FORCE_PATH_STYLE: 'true',
  });
}

export async function ensureBucket(bucket = 'gurukulx-test') {
  const client = new S3Client({
    region: 'us-east-1',
    endpoint: s3.origin,
    forcePathStyle: true,
    credentials: { accessKeyId: S3_KEY, secretAccessKey: S3_SECRET },
  });
  try {
    await client.send(new HeadBucketCommand({ Bucket: bucket }));
  } catch {
    await client.send(new CreateBucketCommand({ Bucket: bucket }));
  }
}
