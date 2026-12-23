import { describe, it, expect, beforeEach, vi } from 'vitest'
import { apiClient, setSessionEndHandler } from './http'
import { applyTokenResponse, clearSession, getAccessToken, hasSessionMarker } from './session'
import { fakeHttp, tokenResponse } from '@/test/helpers'

beforeEach(() => {
  clearSession()
  setSessionEndHandler(null)
  localStorage.clear()
})

describe('http interceptors', () => {
  it('attaches bearer token and no legacy identity headers', async () => {
    applyTokenResponse(tokenResponse())
    const calls = fakeHttp(() => ({ status: 200, data: [] }))
    await apiClient.get('/courses')
    expect(calls[0]!.headers.get('Authorization')).toBe('Bearer access-1')
    expect(calls[0]!.headers.get('x-workspace-id')).toBeFalsy()
    expect(calls[0]!.headers.get('x-user-id')).toBeFalsy()
  })

  it('shares ONE refresh across concurrent 401s, then retries each request', async () => {
    applyTokenResponse(tokenResponse())
    let refreshes = 0
    const calls = fakeHttp((c) => {
      if (c.url === '/auth/refresh') {
        refreshes++
        return { status: 200, data: tokenResponse({ accessToken: 'access-2' }) }
      }
      return c.headers.get('Authorization') === 'Bearer access-2'
        ? { status: 200, data: { ok: true } }
        : { status: 401, data: {} }
    })
    const results = await Promise.all([apiClient.get('/a'), apiClient.get('/b'), apiClient.get('/c')])
    expect(results.map((r) => r.data)).toEqual([{ ok: true }, { ok: true }, { ok: true }])
    expect(refreshes).toBe(1)
    expect(calls.filter((c) => c.url !== '/auth/refresh')).toHaveLength(6)
    expect(getAccessToken()).toBe('access-2')
    expect(calls.find((c) => c.url === '/auth/refresh')!.withCredentials).toBe(true)
    expect(localStorage.length).toBe(0)
  })

  it('clears the session and signals expiry when refresh fails', async () => {
    applyTokenResponse(tokenResponse())
    const onEnd = vi.fn()
    setSessionEndHandler(onEnd)
    fakeHttp(() => ({ status: 401, data: {} }))
    await expect(apiClient.get('/courses')).rejects.toBeTruthy()
    expect(onEnd).toHaveBeenCalledWith('expired')
    expect(getAccessToken()).toBeNull()
    expect(hasSessionMarker()).toBe(false)
  })

  it.each([503, 429])('keeps the session when the refresh fails with %i', async (status) => {
    applyTokenResponse(tokenResponse())
    const onEnd = vi.fn()
    setSessionEndHandler(onEnd)
    fakeHttp((c) => (c.url === '/auth/refresh' ? { status, data: {} } : { status: 401, data: {} }))
    await expect(apiClient.get('/courses')).rejects.toMatchObject({ response: { status } })
    expect(onEnd).not.toHaveBeenCalled()
    expect(hasSessionMarker()).toBe(true)
  })

  describe('right after a page load, with a session cookie but no token in memory', () => {
    beforeEach(() => {
      document.cookie = 'gx_auth=1; Path=/'
    })

    it('waits for one shared refresh and never sends a request without a token', async () => {
      const calls = fakeHttp((c) =>
        c.url === '/auth/refresh' ? { status: 200, data: tokenResponse({ accessToken: 'restored' }) } : { status: 200, data: {} },
      )
      await Promise.all([apiClient.get('/a'), apiClient.get('/b')])
      expect(calls.map((c) => c.url).sort()).toEqual(['/a', '/auth/refresh', '/b'])
      for (const c of calls.filter((x) => x.url !== '/auth/refresh')) expect(c.headers.get('Authorization')).toBe('Bearer restored')
    })

    it('still loads public data when the session has ended', async () => {
      const onEnd = vi.fn()
      setSessionEndHandler(onEnd)
      const calls = fakeHttp((c) => (c.url === '/auth/refresh' ? { status: 401, data: {} } : { status: 200, data: { ok: true } }))
      await expect(apiClient.get('/public')).resolves.toMatchObject({ data: { ok: true } })
      expect(calls.at(-1)!.headers.get('Authorization')).toBeFalsy()
      expect(hasSessionMarker()).toBe(false)
      expect(onEnd).not.toHaveBeenCalled()
    })

    it('reports the outage and keeps the session when the API is down', async () => {
      const calls = fakeHttp(() => ({ status: 503, data: {} }))
      await expect(apiClient.get('/courses')).rejects.toMatchObject({ response: { status: 503 } })
      expect(calls.map((c) => c.url)).toEqual(['/auth/refresh'])
      expect(hasSessionMarker()).toBe(true)
    })
  })

  it('does not retry a request more than once', async () => {
    applyTokenResponse(tokenResponse())
    const calls = fakeHttp((c) =>
      c.url === '/auth/refresh' ? { status: 200, data: tokenResponse({ accessToken: 'x' }) } : { status: 401, data: {} },
    )
    await expect(apiClient.get('/loop')).rejects.toBeTruthy()
    expect(calls.filter((c) => c.url === '/loop')).toHaveLength(2)
  })
})
