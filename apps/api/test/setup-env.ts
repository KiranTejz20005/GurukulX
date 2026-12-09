process.env.NODE_ENV = 'test';
process.env.JWT_SECRET =
  process.env.JWT_SECRET || 'test-secret-test-secret-test-secret-123456';
process.env.DATABASE_URL =
  process.env.TEST_DATABASE_URL ||
  process.env.DATABASE_URL ||
  'postgresql://gurukulx:gurukulx@localhost:5433/gurukulx';
process.env.CORS_ORIGINS = 'http://localhost:3000';
