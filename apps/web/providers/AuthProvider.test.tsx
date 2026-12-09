import { describe, it, expect, vi, beforeEach } from 'vitest'
import { screen, waitFor, act } from '@testing-library/react'
import { clearSession, getRefreshToken } from '@/lib/session'
import { REFRESH_KEY } from '@/lib/session'
import { useAuth } from './AuthProvider'
import { fakeHttp, renderWithProviders, tokenResponse } from '@/test/helpers'

const replace = vi.fn()
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace, push: vi.fn(), refresh: vi.fn() }),
}))

function Probe() {
  const { status, role, logout } = useAuth()
  return (
    <div>
      <span data-testid="s">{status}:{role ?? '-'}</span>
      <button onClick={() => void logout()}>out</button>
    </div>
  )
}

beforeEach(() => {
  clearSession()
  localStorage.clear()
  replace.mockClear()
})

describe('AuthProvider', () => {
  it('is unauthenticated without a refresh token', async () => {
    fakeHttp(() => ({ status: 500 }))
    renderWithProviders(<Probe />)
    await waitFor(() => expect(screen.getByTestId('s')).toHaveTextContent('unauthenticated:-'))
  })

  it('restores the session from a stored refresh token', async () => {
    localStorage.setItem(REFRESH_KEY, 'stored')
    const calls = fakeHttp(() => ({ status: 200, data: tokenResponse({ role: 'INSTRUCTOR' }) }))
    renderWithProviders(<Probe />)
    await waitFor(() => expect(screen.getByTestId('s')).toHaveTextContent('authenticated:INSTRUCTOR'))
    expect(JSON.parse(calls[0]!.data)).toEqual({ refreshToken: 'stored' })
  })

  it('drops an invalid stored refresh token', async () => {
    localStorage.setItem(REFRESH_KEY, 'bad')
    fakeHttp(() => ({ status: 401, data: {} }))
    renderWithProviders(<Probe />)
    await waitFor(() => expect(screen.getByTestId('s')).toHaveTextContent('unauthenticated'))
    expect(getRefreshToken()).toBeNull()
  })

  it('logout revokes server-side, clears state and goes to /login', async () => {
    localStorage.setItem(REFRESH_KEY, 'stored')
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
