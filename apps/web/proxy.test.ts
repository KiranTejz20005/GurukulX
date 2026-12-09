import { describe, it, expect } from 'vitest'
import { NextRequest } from 'next/server'
import { proxy } from './proxy'

const req = (path: string, cookie?: string) =>
  new NextRequest(`http://localhost:3000${path}`, cookie ? { headers: { cookie } } : undefined)

describe('proxy', () => {
  it('redirects protected routes without a session cookie', () => {
    const res = proxy(req('/courses/1/builder?x=1'))
    expect(res.status).toBe(307)
    expect(res.headers.get('location')).toBe(
      'http://localhost:3000/login?next=' + encodeURIComponent('/courses/1/builder?x=1'),
    )
  })
  it('allows protected routes with the cookie', () => {
    const res = proxy(req('/dashboard', 'gx_auth=1'))
    expect(res.headers.get('location')).toBeNull()
  })
  it('keeps public routes open', () => {
    for (const p of ['/login', '/signup', '/about', '/acme', '/acme/course/x']) {
      expect(proxy(req(p)).headers.get('location')).toBeNull()
    }
  })
})
