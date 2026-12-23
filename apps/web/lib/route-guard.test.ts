import { describe, it, expect } from 'vitest'
import { guardRedirect, isProtectedPath, safeNext } from './route-guard'

describe('route guard', () => {
  it.each(['/', '/dashboard', '/courses', '/courses/abc/builder', '/setup', '/settings/billing', '/stats/analytics', '/onboarding', '/account', '/grading', '/webhooks', '/certificates/GX-1'])(
    'protects %s',
    (p) => expect(isProtectedPath(p)).toBe(true),
  )
  it.each(['/login', '/signup', '/forgot-password', '/reset-password', '/accept-invite', '/verify-email', '/verify/GX-1', '/about', '/acme', '/acme/course/x', '/acme/about'])(
    'keeps %s public',
    (p) => expect(isProtectedPath(p)).toBe(false),
  )
  it('does not treat lookalike prefixes as protected', () => {
    expect(isProtectedPath('/coursesx')).toBe(false)
  })
  it('redirects unauthenticated visitors to login with next', () => {
    expect(guardRedirect('/courses/1/builder', '?tab=x', false)).toBe(
      '/login?next=' + encodeURIComponent('/courses/1/builder?tab=x'),
    )
  })
  it('lets authenticated and public requests through', () => {
    expect(guardRedirect('/dashboard', '', true)).toBeNull()
    expect(guardRedirect('/acme', '', false)).toBeNull()
  })
  it('safeNext blocks open redirects', () => {
    expect(safeNext('//evil.com')).toBe('/dashboard')
    expect(safeNext('https://evil.com')).toBe('/dashboard')
    expect(safeNext('/\\evil.com')).toBe('/dashboard')
    for (const c of ['\t', '\n', '\r', '\u0000']) expect(safeNext(`/${c}/evil.com`)).toBe('/dashboard')
    expect(safeNext('/login')).toBe('/dashboard')
    expect(safeNext('/courses?x=1')).toBe('/courses?x=1')
    expect(safeNext(null)).toBe('/dashboard')
  })
})
