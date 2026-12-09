import { CreateBucketCommand, HeadBucketCommand, S3Client } from '@aws-sdk/client-s3';
import { E2E } from '../playwright.config';

/** Verifies the external services the suite depends on and prepares the MinIO bucket. */
export default async function globalSetup() {
  const mp = await fetch(`${E2E.mailpitUrl}/api/v1/info`).catch(() => null);
  if (!mp?.ok) {
    throw new Error(
      `Mailpit is not reachable at ${E2E.mailpitUrl}. Start it: docker run -d --name gurukulx-mailpit-e2e -p 1027:1025 -p 8027:8025 axllent/mailpit (then E2E_SMTP_PORT=1027 E2E_MAILPIT_URL=http://localhost:8027) or docker compose -f docker-compose.dev.yml up -d mailpit.`,
    );
  }
  const s3 = new S3Client({
    endpoint: E2E.s3Endpoint,
    region: 'us-east-1',
    forcePathStyle: true,
    credentials: { accessKeyId: E2E.s3Key, secretAccessKey: E2E.s3Secret },
  });
  try {
    await s3.send(new HeadBucketCommand({ Bucket: E2E.s3Bucket }));
  } catch {
    await s3.send(new CreateBucketCommand({ Bucket: E2E.s3Bucket }));
  }
}
