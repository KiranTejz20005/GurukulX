import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'
import { guardRedirect } from '@/lib/route-guard'
import { AUTH_COOKIE } from '@/lib/session'

/**
 * SSR route protection. The cookie is only a presence marker (see lib/session.ts);
 * the API remains the authority and rejects invalid/expired JWTs with 401.
 */
export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl
  const hasSession = request.cookies.get(AUTH_COOKIE)?.value === '1'
  const target = guardRedirect(pathname, search, hasSession)
  if (target) return NextResponse.redirect(new URL(target, request.url))
  return NextResponse.next()
}

export const config = {
  // Skip Next internals, static files and anything with a file extension.
  matcher: ['/((?!_next/|api/|.*\\..*).*)'],
}
