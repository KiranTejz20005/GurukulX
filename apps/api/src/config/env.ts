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
