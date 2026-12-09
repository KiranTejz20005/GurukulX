/**
 * Single source of truth for runtime configuration on the web client.
 * Never hardcode API/web origins elsewhere; import from here.
 */
const stripTrailingSlash = (v: string) => v.replace(/\/+$/, '')

/** Base URL of the NestJS API (no trailing slash). */
export const API_URL: string = stripTrailingSlash(
  process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3005',
)

/** Public origin of this web app, used for share links when not in a browser. */
export const WEB_URL: string = stripTrailingSlash(
  process.env.NEXT_PUBLIC_WEB_URL || 'http://localhost:3000',
)

/** Web origin: prefers the live browser origin, falls back to WEB_URL (SSR). */
export function getWebOrigin(): string {
  return typeof window !== 'undefined' ? window.location.origin : WEB_URL
}
