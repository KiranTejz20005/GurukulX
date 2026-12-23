export function jwtSecret(): string {
  const s = process.env.JWT_SECRET;
  if (!s || s.length < 32 || s.startsWith('your_')) {
    throw new Error(
      'JWT_SECRET must be set to a random string of at least 32 characters',
    );
  }
  return s;
}
export const webUrl = () =>
  (process.env.WEB_URL ?? 'http://localhost:3000').replace(/\/$/, '');

export const corsOrigins = () =>
  (process.env.CORS_ORIGINS ?? 'http://localhost:3000')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

const flag = (name: string) =>
  (process.env[name] ?? '').trim().toLowerCase() === 'true';

/** When on, people must confirm their email address before they can send invitations. */
export const requireEmailVerification = () =>
  flag('REQUIRE_EMAIL_VERIFICATION');

/** Lets webhooks target private addresses and plain http. For local development and tests only. */
export const allowPrivateWebhooks = () =>
  flag('WEBHOOK_ALLOW_PRIVATE') && process.env.NODE_ENV !== 'production';

const isUrl = (v: string, protocols: string[]) => {
  try {
    return protocols.includes(new URL(v).protocol);
  } catch {
    return false;
  }
};

export interface EnvReport {
  errors: string[];
  warnings: string[];
}

/** Checks the whole configuration at once so a deployment fails at boot, not on a user's first request. */
export function checkEnv(env: NodeJS.ProcessEnv = process.env): EnvReport {
  const errors: string[] = [];
  const warnings: string[] = [];
  const production = env.NODE_ENV === 'production';

  const secret = env.JWT_SECRET;
  if (!secret || secret.length < 32 || secret.startsWith('your_'))
    errors.push('JWT_SECRET must be a random string of at least 32 characters');
  if (!env.DATABASE_URL || !/^postgres(ql)?:\/\//.test(env.DATABASE_URL))
    errors.push('DATABASE_URL must be a postgresql:// connection string');
  if (
    env.PORT &&
    !(Number.isInteger(+env.PORT) && +env.PORT > 0 && +env.PORT < 65536)
  )
    errors.push('PORT must be a number between 1 and 65535');
  if (env.WEB_URL && !isUrl(env.WEB_URL, ['http:', 'https:']))
    errors.push('WEB_URL must be an absolute http(s) URL');
  for (const o of (env.CORS_ORIGINS ?? '').split(',').map((v) => v.trim())) {
    if (!o) continue;
    if (!isUrl(o, ['http:', 'https:']) || new URL(o).origin !== o)
      errors.push(
        `CORS_ORIGINS contains "${o}", which is not a plain origin such as https://app.example.com`,
      );
  }

  if (production) {
    if (!env.WEB_URL)
      warnings.push(
        'WEB_URL is not set: links in emails will point to http://localhost:3000',
      );
    if (!env.CORS_ORIGINS)
      warnings.push(
        'CORS_ORIGINS is not set: only http://localhost:3000 can call this API from a browser',
      );
    if (env.WEBHOOK_ALLOW_PRIVATE)
      warnings.push('WEBHOOK_ALLOW_PRIVATE is ignored in production');
  }
  if (!env.SMTP_HOST?.trim())
    warnings.push(
      'SMTP_HOST is not set: invitations, password resets and other email cannot be delivered',
    );
  if (
    !(env.S3_BUCKET || env.R2_BUCKET_NAME) ||
    !(env.S3_ACCESS_KEY_ID || env.R2_ACCESS_KEY_ID)
  )
    warnings.push('Object storage is not configured: media uploads return 503');
  return { errors, warnings };
}
