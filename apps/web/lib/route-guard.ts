/**
 * Pure route classification used by proxy.ts (and unit-tested without Next).
 * Protected = dashboard + course builder routes. Everything else (public academy
 * pages /[orgSlug]/..., auth pages, /about) stays open.
 */
export const PROTECTED_PREFIXES = [
  '/dashboard',
  '/learn',
  '/courses',
  '/setup',
  '/programs',
  '/media',
  '/tags',
  '/widgets',
  '/community',
  '/audience',
  '/mcp',
  '/api-settings',
  '/zapier',
  '/settings',
  '/stats',
  '/onboarding',
  '/account',
  '/grading',
  '/webhooks',
  '/certificates',
] as const

export const AUTH_PAGES = ['/login', '/signup', '/forgot-password', '/reset-password', '/accept-invite', '/verify-email'] as const

export function isProtectedPath(pathname: string): boolean {
  if (pathname === '/') return true // dashboard home lives at "/"
  return PROTECTED_PREFIXES.some((p) => pathname === p || pathname.startsWith(p + '/'))
}

/** Only allow same-origin relative paths as redirect targets (no open redirects). */
export function safeNext(next: string | null | undefined, fallback = '/dashboard'): string {
  if (!next) return fallback
  if (!next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\')) return fallback
  // Browsers drop tabs and newlines from addresses, which would turn "/<tab>/evil.example" into another site.
  if ([...next].some((c) => c < ' ' || c === '\\')) return fallback
  if (/^\/(login|signup)(\/|\?|$)/.test(next)) return fallback
  return next
}

/** Returns a redirect target (path+query) or null when the request may proceed. */
export function guardRedirect(pathname: string, search: string, hasSession: boolean): string | null {
  if (!hasSession && isProtectedPath(pathname)) {
    const next = pathname + search
    return `/login?next=${encodeURIComponent(next)}`
  }
  return null
}
