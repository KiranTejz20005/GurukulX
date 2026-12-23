import { describe, it, expect, vi, beforeEach } from 'vitest'
import { screen, waitFor, act } from '@testing-library/react'
import { clearSession, getAccessToken, hasSessionMarker } from '@/lib/session'
import { useAuth } from './AuthProvider'
import { fakeHttp, renderWithProviders, tokenResponse } from '@/test/helpers'

const replace = vi.fn()
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace, push: vi.fn(), refresh: vi.fn() }),
}))

function Probe() {
  const { status, role, logout, user, workspaces, updateSession } = useAuth()
  return (
    <div>
      <span data-testid="s">{status}:{role ?? '-'}</span>
      <button onClick={() => void logout()}>out</button>
      <span data-testid="shown">{user?.name}|{String(user?.emailVerified)}|{workspaces.map((w) => `${w.name}@${w.slug}`).join(',')}</span>
      <button onClick={() => updateSession({ user: { name: 'New' }, workspace: { slug: 'new-slug' } })}>patch</button>
    </div>
  )
}

beforeEach(() => {
  clearSession()
  localStorage.clear()
  replace.mockClear()
})

describe('AuthProvider', () => {
  it('is unauthenticated without a session marker', async () => {
    fakeHttp(() => ({ status: 500 }))
    renderWithProviders(<Probe />)
    await waitFor(() => expect(screen.getByTestId('s')).toHaveTextContent('unauthenticated:-'))
  })

  it('restores the session from the refresh cookie', async () => {
    document.cookie = 'gx_auth=1; Path=/'
    const calls = fakeHttp(() => ({ status: 200, data: tokenResponse({ role: 'INSTRUCTOR' }) }))
    renderWithProviders(<Probe />)
    await waitFor(() => expect(screen.getByTestId('s')).toHaveTextContent('authenticated:INSTRUCTOR'))
    expect(JSON.parse(calls[0]!.data)).toEqual({})
    expect(calls[0]!.withCredentials).toBe(true)
  })

  it('drops a session whose refresh cookie is rejected', async () => {
    document.cookie = 'gx_auth=1; Path=/'
    fakeHttp(() => ({ status: 401, data: {} }))
    renderWithProviders(<Probe />)
    await waitFor(() => expect(screen.getByTestId('s')).toHaveTextContent('unauthenticated'))
    expect(hasSessionMarker()).toBe(false)
    // otherwise the visitor is left on an empty dashboard
    expect(replace).toHaveBeenCalledWith('/login?reason=expired&next=%2F')
  })

  it.each([500, 429])('keeps the session when the API is unavailable at start (%s)', async (status) => {
    document.cookie = 'gx_auth=1; Path=/'
    fakeHttp(() => ({ status, data: {} }))
    renderWithProviders(<Probe />)
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/login?reason=offline&next=%2F'))
    expect(hasSessionMarker()).toBe(true)
  })

  it('shows a saved change at once and leaves everything else alone', async () => {
    document.cookie = 'gx_auth=1; Path=/'
    fakeHttp(() => ({
      status: 200,
      data: tokenResponse({
        user: { id: 'u1', email: 'a@b.co', name: 'Ada', emailVerified: false },
        workspaces: [
          { workspaceId: 'w1', name: 'Acme', slug: 'acme', role: 'ADMIN' },
          { workspaceId: 'w2', name: 'Beta', slug: 'beta', role: 'STUDENT' },
        ],
      }),
    }))
    renderWithProviders(<Probe />)
    await waitFor(() => expect(screen.getByTestId('shown')).toHaveTextContent('Ada|false|Acme@acme,Beta@beta'))
    act(() => screen.getByText('patch').click())
    expect(screen.getByTestId('shown')).toHaveTextContent('New|false|Acme@new-slug,Beta@beta')
    expect(getAccessToken()).toBe('access-1')
  })

  it('logout revokes server-side, clears state and goes to /login', async () => {
    document.cookie = 'gx_auth=1; Path=/'
    const calls = fakeHttp(() => ({ status: 200, data: tokenResponse() }))
    renderWithProviders(<Probe />)
    await waitFor(() => expect(screen.getByTestId('s')).toHaveTextContent('authenticated'))
    await act(async () => {
      screen.getByText('out').click()
    })
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/login'))
    expect(calls.some((c) => c.url === '/auth/logout')).toBe(true)
    expect(screen.getByTestId('s')).toHaveTextContent('unauthenticated')
    expect(document.cookie).not.toContain('gx_auth=1')
  })
})
