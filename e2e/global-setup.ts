import { CreateBucketCommand, HeadBucketCommand, S3Client } from '@aws-sdk/client-s3';
import { E2E } from '../playwright.config';

/** Verifies the external services the suite depends on and prepares the MinIO bucket. */
export default async function globalSetup() {
  const mp = await fetch(`${E2E.mailpitUrl}/api/v1/info`).catch(() => null);
  if (!mp?.ok) {
    throw new Error(
      `Mailpit is not reachable at ${E2E.mailpitUrl}. Start the services with "npm run infra:up", or set E2E_SMTP_PORT and E2E_MAILPIT_URL.`,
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
