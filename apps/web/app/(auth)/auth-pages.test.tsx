import { describe, it, expect, vi, beforeEach } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { applyTokenResponse, clearSession, getAccessToken, getSession } from '@/lib/session'
import { fakeHttp, renderWithProviders, tokenResponse } from '@/test/helpers'

const replace = vi.fn()
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace, push: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams('token=a-long-enough-token'),
}))

import { ResetPasswordForm } from './reset-password/ResetPasswordForm'
import OnboardingPage from './onboarding/page'

beforeEach(() => {
  clearSession()
  replace.mockClear()
})

describe('reset password', () => {
  async function submit() {
    await userEvent.type(screen.getByLabelText('New password'), 'NewPass123')
    await userEvent.type(screen.getByLabelText('Confirm password'), 'NewPass123')
    await userEvent.click(screen.getByRole('button', { name: 'Update password' }))
  }

  it('offers a new link when this one is refused', async () => {
    fakeHttp(() => ({ status: 400, data: { message: 'Reset link is invalid or has expired' } }))
    renderWithProviders(<ResetPasswordForm />)
    await submit()
    expect(await screen.findByText('Reset link is invalid or has expired')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Request a new link' })).toHaveAttribute('href', '/forgot-password')
  })

  it('drops the session of this browser, which the reset has ended', async () => {
    applyTokenResponse(tokenResponse())
    const calls = fakeHttp(() => ({ status: 200, data: { message: 'ok' } }))
    renderWithProviders(<ResetPasswordForm />)
    await submit()
    expect(await screen.findByText(/Password updated/)).toBeInTheDocument()
    expect(JSON.parse(calls[0]!.data)).toEqual({ token: 'a-long-enough-token', newPassword: 'NewPass123' })
    expect(getAccessToken()).toBeNull()
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/login'), { timeout: 3000 })
  })
})

describe('onboarding', () => {
  it('applies the address rule of the API and updates the shell after saving', async () => {
    applyTokenResponse(tokenResponse())
    const calls = fakeHttp(() => ({ status: 200, data: {} }))
    renderWithProviders(<OnboardingPage />)
    const address = await screen.findByLabelText('Academy address')
    await waitFor(() => expect(address).toHaveValue('acme'))
    await userEvent.clear(address)
    await userEvent.type(address, 'ab')
    await userEvent.click(screen.getByRole('button', { name: 'Finish setup' }))
    expect(screen.getByText(/3 to 40 lowercase letters/)).toBeInTheDocument()
    expect(calls).toHaveLength(0)
    await userEvent.type(address, 'c')
    await userEvent.click(screen.getByRole('button', { name: 'Finish setup' }))
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/dashboard'))
    expect(getSession()?.workspaces[0]).toMatchObject({ name: 'Acme', slug: 'abc' })
  })
})
