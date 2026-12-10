export const ALLOWED_MIME_TYPES = new Set<string>([
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
  'image/avif',
  'image/svg+xml',
  'video/mp4',
  'video/webm',
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'text/plain',
  'text/csv',
  'text/markdown',
]);

export const DEFAULT_MAX_BYTES = 100 * 1024 * 1024;
export const DEFAULT_WORKSPACE_LIMIT_BYTES = 5 * 1024 * 1024 * 1024;
/** Largest object S3 accepts in a single (presigned) PUT. */
export const HARD_MAX_OBJECT_BYTES = 5 * 1024 * 1024 * 1024;
export const PENDING_TTL_MS = 60 * 60 * 1000;

const num = (v: string | undefined, d: number) =>
  v && Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : d;
export const maxUploadBytes = () =>
  num(process.env.MEDIA_MAX_BYTES, DEFAULT_MAX_BYTES);
export const maxPresignedBytes = () =>
  Math.min(
    num(process.env.MEDIA_MAX_PRESIGNED_BYTES, HARD_MAX_OBJECT_BYTES),
    HARD_MAX_OBJECT_BYTES,
  );
export const workspaceLimitBytes = () =>
  num(process.env.MEDIA_WORKSPACE_LIMIT_BYTES, DEFAULT_WORKSPACE_LIMIT_BYTES);
