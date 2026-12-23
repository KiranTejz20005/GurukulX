import { checkEnv } from './env';

const ok = {
  JWT_SECRET: 'x'.repeat(32),
  DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
  WEB_URL: 'https://app.example.com',
  CORS_ORIGINS: 'https://app.example.com, https://admin.example.com',
  SMTP_HOST: 'smtp.example.com',
  S3_BUCKET: 'b',
  S3_ACCESS_KEY_ID: 'k',
};

describe('checkEnv', () => {
  it('accepts a complete configuration', () => {
    expect(checkEnv({ ...ok, NODE_ENV: 'production' })).toEqual({
      errors: [],
      warnings: [],
    });
  });

  it('reports every problem at once', () => {
    const { errors } = checkEnv({
      JWT_SECRET: 'short',
      DATABASE_URL: 'mysql://x',
      PORT: 'abc',
      WEB_URL: 'app.example.com',
      CORS_ORIGINS: 'https://app.example.com/',
    });
    expect(errors).toHaveLength(5);
  });

  it('never prints a secret value', () => {
    const r = checkEnv({ ...ok, JWT_SECRET: 'hunter2', DATABASE_URL: 'pw' });
    expect(JSON.stringify(r)).not.toMatch(/hunter2|"pw"/);
  });

  it('warns, but still boots, without mail or storage', () => {
    const r = checkEnv({
      JWT_SECRET: ok.JWT_SECRET,
      DATABASE_URL: ok.DATABASE_URL,
    });
    expect(r.errors).toEqual([]);
    expect(r.warnings).toHaveLength(2);
  });
});
