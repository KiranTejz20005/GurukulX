import { describe, it, expect, vi, beforeEach } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { clearSession, getAccessToken } from '@/lib/session'
import { fakeHttp, renderWithProviders, tokenResponse } from '@/test/helpers'

const replace = vi.fn()
let search = ''
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace, push: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(search),
}))

import { LoginForm } from './LoginForm'

beforeEach(() => {
  clearSession()
  localStorage.clear()
  replace.mockClear()
  search = ''
})

describe('LoginForm', () => {
  it('validates fields without calling the API', async () => {
    const calls = fakeHttp(() => ({ status: 200, data: tokenResponse() }))
    renderWithProviders(<LoginForm />)
    await userEvent.type(screen.getByLabelText('Email'), 'not-an-email')
    await userEvent.click(screen.getByRole('button', { name: /sign in/i }))
    expect(await screen.findByText('Enter a valid email address.')).toBeInTheDocument()
    expect(calls.filter((c) => c.url === '/auth/login')).toHaveLength(0)
  })

  it('signs in and redirects to the safe next path', async () => {
    search = 'next=/courses'
    const calls = fakeHttp((c) =>
      c.url === '/auth/login' ? { status: 200, data: tokenResponse() } : { status: 401 },
    )
    renderWithProviders(<LoginForm />)
    await userEvent.type(screen.getByLabelText('Email'), 'a@b.co')
    await userEvent.type(screen.getByLabelText('Password'), 'Secret123')
    await userEvent.click(screen.getByRole('button', { name: /sign in/i }))
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/courses'))
    expect(JSON.parse(calls.find((c) => c.url === '/auth/login')!.data)).toMatchObject({ email: 'a@b.co', password: 'Secret123' })
    expect(getAccessToken()).toBe('access-1')
  })

  it.each(['//evil.com', 'https://evil.com', '/%09/evil.com', '/%5Cevil.com'])('ignores an unsafe next param %s', async (target) => {
    search = `next=${target}`
    fakeHttp(() => ({ status: 200, data: tokenResponse() }))
    renderWithProviders(<LoginForm />)
    await userEvent.type(screen.getByLabelText('Email'), 'a@b.co')
    await userEvent.type(screen.getByLabelText('Password'), 'Secret123')
    await userEvent.click(screen.getByRole('button', { name: /sign in/i }))
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/dashboard'))
  })

  it('shows the API error in an alert on failure', async () => {
    fakeHttp(() => ({ status: 401, data: { message: 'Invalid credentials' } }))
    renderWithProviders(<LoginForm />)
    await userEvent.type(screen.getByLabelText('Email'), 'a@b.co')
    await userEvent.type(screen.getByLabelText('Password'), 'wrong')
    await userEvent.click(screen.getByRole('button', { name: /sign in/i }))
    expect(await screen.findByText('Invalid credentials')).toBeInTheDocument()
    expect(replace).not.toHaveBeenCalled()
    expect(getAccessToken()).toBeNull()
  })

  it('lets a multi-workspace user choose a workspace', async () => {
    const two = tokenResponse({
      workspaces: [
        { workspaceId: 'w1', name: 'Acme', slug: 'acme', role: 'ADMIN' },
        { workspaceId: 'w2', name: 'Beta', slug: 'beta', role: 'STUDENT' },
      ],
    })
    const calls = fakeHttp(() => ({ status: 200, data: two }))
    renderWithProviders(<LoginForm />)
    await userEvent.type(screen.getByLabelText('Email'), 'a@b.co')
    await userEvent.type(screen.getByLabelText('Password'), 'Secret123')
    await userEvent.click(screen.getByRole('button', { name: /sign in/i }))
    await userEvent.click(await screen.findByRole('button', { name: /beta/i }))
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/dashboard'))
    // moves the session instead of leaving a second one behind
    expect(calls.map((c) => c.url)).toEqual(['/auth/login', '/auth/switch-workspace'])
    expect(JSON.parse(calls[1]!.data)).toEqual({ workspaceId: 'w2' })
  })
})
