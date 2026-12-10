import { Injectable } from '@nestjs/common';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

export interface StorageConfig {
  endpoint?: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  forcePathStyle: boolean;
}

/** Resolve S3-compatible config from env (S3_* with R2_* backwards-compat aliases). Returns null when unconfigured. */
export function resolveStorageConfig(
  env: NodeJS.ProcessEnv = process.env,
): StorageConfig | null {
  const bucket = env.S3_BUCKET || env.R2_BUCKET_NAME;
  const accessKeyId = env.S3_ACCESS_KEY_ID || env.R2_ACCESS_KEY_ID;
  const secretAccessKey = env.S3_SECRET_ACCESS_KEY || env.R2_SECRET_ACCESS_KEY;
  const endpoint =
    env.S3_ENDPOINT ||
    (env.R2_ACCOUNT_ID
      ? `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`
      : undefined);
  const placeholder = (v?: string) => !v || v.startsWith('your_');
  if (
    placeholder(bucket) ||
    placeholder(accessKeyId) ||
    placeholder(secretAccessKey)
  )
    return null;
  return {
    endpoint,
    region: env.S3_REGION || 'auto',
    bucket: bucket!,
    accessKeyId: accessKeyId!,
    secretAccessKey: secretAccessKey!,
    forcePathStyle: (env.S3_FORCE_PATH_STYLE ?? '').toLowerCase() === 'true',
  };
}

export class StorageNotConfiguredError extends Error {
  constructor() {
    super(
      'Object storage is not configured: set S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY (and S3_ENDPOINT)',
    );
  }
}

@Injectable()
export class StorageService {
  private client?: S3Client;
  private clientKey = '';

  isConfigured(): boolean {
    return !!resolveStorageConfig();
  }

  private ctx(): { s3: S3Client; bucket: string } {
    const cfg = resolveStorageConfig();
    if (!cfg) throw new StorageNotConfiguredError();
    const key = JSON.stringify(cfg);
    if (!this.client || key !== this.clientKey) {
      this.client = new S3Client({
        region: cfg.region,
        endpoint: cfg.endpoint,
        forcePathStyle: cfg.forcePathStyle,
        credentials: {
          accessKeyId: cfg.accessKeyId,
          secretAccessKey: cfg.secretAccessKey,
        },
        requestChecksumCalculation: 'WHEN_REQUIRED',
        responseChecksumValidation: 'WHEN_REQUIRED',
      });
      this.clientKey = key;
    }
    return { s3: this.client, bucket: cfg.bucket };
  }

  async put(
    key: string,
    body: Buffer | Uint8Array | string,
    contentType?: string,
  ): Promise<void> {
    const { s3, bucket } = this.ctx();
    await s3.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        Body: body,
        ContentType: contentType,
      }),
    );
  }

  async delete(key: string): Promise<void> {
    const { s3, bucket } = this.ctx();
    await s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
  }

  /** Returns object metadata, or null when the object does not exist. */
  async head(
    key: string,
  ): Promise<{ size: number; contentType?: string } | null> {
    const { s3, bucket } = this.ctx();
    try {
      const r = await s3.send(
        new HeadObjectCommand({ Bucket: bucket, Key: key }),
      );
      return { size: Number(r.ContentLength ?? 0), contentType: r.ContentType };
    } catch (e: unknown) {
      const err = e as {
        name?: string;
        $metadata?: { httpStatusCode?: number };
      };
      if (err?.name === 'NotFound' || err?.$metadata?.httpStatusCode === 404)
        return null;
      throw e;
    }
  }

  async getSignedDownloadUrl(
    key: string,
    ttlSeconds = 300,
    filename?: string,
  ): Promise<string> {
    const { s3, bucket } = this.ctx();
    const disposition = filename
      ? `inline; filename="${filename.replace(/[^\w.\- ]/g, '_')}"`
      : undefined;
    return getSignedUrl(
      s3,
      new GetObjectCommand({
        Bucket: bucket,
        Key: key,
        ResponseContentDisposition: disposition,
      }),
      {
        expiresIn: ttlSeconds,
      },
    );
  }

  async getSignedUploadUrl(
    key: string,
    contentType: string,
    ttlSeconds = 900,
  ): Promise<string> {
    const { s3, bucket } = this.ctx();
    return getSignedUrl(
      s3,
      new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        ContentType: contentType,
      }),
      {
        expiresIn: ttlSeconds,
        signableHeaders: new Set(['content-type']),
      },
    );
  }
}
