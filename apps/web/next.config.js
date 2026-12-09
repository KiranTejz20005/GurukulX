import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

/** @type {import('next').NextConfig} */
const nextConfig = {
  // E2E builds use a separate directory so they never clobber a running `next dev`.
  ...(process.env.NEXT_DIST_DIR ? { distDir: process.env.NEXT_DIST_DIR } : {}),
  // Self-contained server bundle for the Docker image (apps/web/.next/standalone).
  output: 'standalone',
  // Trace files from the monorepo root so workspace packages (@repo/ui) are included.
  outputFileTracingRoot: path.join(here, '../..'),
  // Only widget embeds (/embed/*) may be framed by other sites; everything else cannot be framed.
  async headers() {
    return [
      {
        source: '/embed/:path*',
        headers: [{ key: 'Content-Security-Policy', value: 'frame-ancestors *' }],
      },
      {
        source: '/((?!embed(?:/|$)).*)',
        headers: [
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Content-Security-Policy', value: "frame-ancestors 'self'" },
        ],
      },
    ];
  },
};

// Reticle is a development-only verification layer; never load it for production builds.
let config = nextConfig;
if (process.env.NODE_ENV !== 'production') {
  const { withReticle } = await import('@reticlehq/next');
  config = withReticle(nextConfig);
}

export default config;
