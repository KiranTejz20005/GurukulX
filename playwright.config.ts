import { defineConfig, devices } from '@playwright/test';

/**
 * End-to-end tests: real browser + real API + real PostgreSQL + real SMTP (Mailpit) + real S3 (MinIO).
 *
 * Environment (all optional, defaults suit a local machine that ran `docker compose -f docker-compose.dev.yml up -d`
 * or the CI service containers):
 *   E2E_DATABASE_URL  postgres URL of a DISPOSABLE database (default postgresql://gurukulx:gurukulx@127.0.0.1:5434/gurukulx_e2e)
 *   E2E_API_PORT      default 3105     E2E_WEB_PORT  default 3100
 *   E2E_SMTP_PORT     default 1025     E2E_MAILPIT_URL default http://localhost:8025 (Mailpit HTTP API)
 *   E2E_S3_ENDPOINT   default http://localhost:9000   E2E_S3_KEY / E2E_S3_SECRET  default minioadmin / minioadmin
 *   E2E_S3_BUCKET     default gurukulx-e2e
 *   E2E_SKIP_BUILD=1  reuse existing apps/api/dist and apps/web/.next builds
 *   E2E_REUSE_SERVER=1 reuse servers already listening on the ports
 * The tests create uniquely named users/workspaces, so they never need a clean database.
 */
const env = (k: string, d: string) => process.env[k] ?? d;

export const E2E = {
  databaseUrl: env('E2E_DATABASE_URL', 'postgresql://gurukulx:gurukulx@127.0.0.1:5434/gurukulx_e2e'),
  apiPort: env('E2E_API_PORT', '3105'),
  webPort: env('E2E_WEB_PORT', '3100'),
  smtpPort: env('E2E_SMTP_PORT', '1025'),
  mailpitUrl: env('E2E_MAILPIT_URL', 'http://localhost:8025'),
  s3Endpoint: env('E2E_S3_ENDPOINT', 'http://localhost:9000'),
  s3Key: env('E2E_S3_KEY', 'minioadmin'),
  s3Secret: env('E2E_S3_SECRET', 'minioadmin'),
  s3Bucket: env('E2E_S3_BUCKET', 'gurukulx-e2e'),
};

const apiUrl = `http://localhost:${E2E.apiPort}`;
const webUrl = `http://localhost:${E2E.webPort}`;
const reuse = process.env.E2E_REUSE_SERVER === '1';
const skipBuild = process.env.E2E_SKIP_BUILD === '1' ? '1' : '';

export default defineConfig({
  testDir: './e2e',
  testMatch: /.*\.spec\.ts/,
  globalSetup: './e2e/global-setup.ts',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  forbidOnly: !!process.env.CI,
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }]],
  outputDir: 'test-results',
  use: {
    baseURL: webUrl,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'off',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    {
      command: 'node scripts/e2e-serve.mjs api',
      url: `${apiUrl}/health`,
      reuseExistingServer: reuse,
      timeout: 240_000,
      env: {
        E2E_SKIP_BUILD: skipBuild,
        NODE_ENV: 'test', // relaxes the auth throttler only; everything else behaves as in production
        PORT: E2E.apiPort,
        DATABASE_URL: E2E.databaseUrl,
        JWT_SECRET: 'e2e-secret-e2e-secret-e2e-secret-e2e-secret',
        WEB_URL: webUrl,
        CORS_ORIGINS: webUrl,
        WEBHOOK_ALLOW_PRIVATE: 'true', // the webhook receiver of the tests listens on localhost
        SMTP_HOST: 'localhost',
        SMTP_PORT: E2E.smtpPort,
        SMTP_FROM_EMAIL: 'no-reply@e2e.gurukulx.test',
        S3_ENDPOINT: E2E.s3Endpoint,
        S3_REGION: 'us-east-1',
        S3_BUCKET: E2E.s3Bucket,
        S3_ACCESS_KEY_ID: E2E.s3Key,
        S3_SECRET_ACCESS_KEY: E2E.s3Secret,
        S3_FORCE_PATH_STYLE: 'true',
      },
    },
    {
      command: 'node scripts/e2e-serve.mjs web',
      url: `${webUrl}/login`,
      reuseExistingServer: reuse,
      timeout: 360_000,
      env: {
        E2E_SKIP_BUILD: skipBuild,
        PORT: E2E.webPort,
        NEXT_DIST_DIR: '.next-e2e',
        NEXT_PUBLIC_API_URL: apiUrl,
      },
    },
  ],
});
