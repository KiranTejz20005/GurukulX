import { describe, it, expect, vi, beforeEach } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import type { AxiosAdapter, InternalAxiosRequestConfig } from 'axios'
import userEvent from '@testing-library/user-event'
import { clearSession, applyTokenResponse } from '@/lib/session'
import { UserNavPopover } from './UserNavPopover'
import { fakeHttp, renderWithProviders, tokenResponse } from '@/test/helpers'

const push = vi.fn()
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), push, refresh: vi.fn() }),
}))

beforeEach(() => {
  clearSession()
  localStorage.clear()
  push.mockClear()
  applyTokenResponse(tokenResponse())
})

async function openDialog() {
  const user = userEvent.setup()
  renderWithProviders(<UserNavPopover />)
  await user.click(screen.getByRole('button', { name: 'User profile menu' }))
  await user.click(screen.getByRole('button', { name: 'Create workspace' }))
  const dialog = await screen.findByRole('dialog', { name: 'Create workspace' })
  return { user, dialog }
}

describe('Create workspace dialog', () => {
  it('creates, switches to the new workspace and goes to /setup', async () => {
    const calls = fakeHttp((c) => {
      if (c.url === '/workspaces') return { status: 201, data: { id: 'w2', name: 'Beta', slug: 'beta', role: 'ADMIN' } }
      if (c.url === '/auth/switch-workspace') return { status: 200, data: tokenResponse({ workspaceId: 'w2' }) }
      return { status: 500 }
    })
    const { user, dialog } = await openDialog()
    await user.type(within(dialog).getByLabelText('Workspace name'), 'Beta Academy')
    expect(within(dialog).getByText(/Address: beta-academy/)).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Create workspace' }))

    await waitFor(() => expect(push).toHaveBeenCalledWith('/setup'))
    expect(JSON.parse(calls[0]!.data)).toEqual({ name: 'Beta Academy' })
    expect(calls[1]!.url).toBe('/auth/switch-workspace')
    expect(JSON.parse(calls[1]!.data)).toEqual({ workspaceId: 'w2' })
  })

  it('shows the backend error on a slug conflict and stays open', async () => {
    fakeHttp((c) =>
      c.url === '/workspaces'
        ? { status: 409, data: { statusCode: 409, message: 'Slug already taken' } }
        : { status: 500 },
    )
    const { user, dialog } = await openDialog()
    await user.type(within(dialog).getByLabelText('Workspace name'), 'Beta')
    await user.type(within(dialog).getByLabelText('Slug (optional)'), 'taken-slug')
    await user.click(within(dialog).getByRole('button', { name: 'Create workspace' }))

    expect(await within(dialog).findByText('Slug already taken')).toBeInTheDocument()
    expect(push).not.toHaveBeenCalled()
    expect(within(dialog).getByRole('button', { name: 'Create workspace' })).toBeEnabled()
  })

  it('validates name and slug without calling the API', async () => {
    const calls = fakeHttp(() => ({ status: 500 }))
    const { user, dialog } = await openDialog()
    await user.type(within(dialog).getByLabelText('Workspace name'), 'a')
    await user.click(within(dialog).getByRole('button', { name: 'Create workspace' }))
    expect(within(dialog).getByRole('alert')).toHaveTextContent(/2-100 characters/)

    await user.type(within(dialog).getByLabelText('Workspace name'), 'b')
    await user.type(within(dialog).getByLabelText('Slug (optional)'), 'Bad Slug')
    await user.click(within(dialog).getByRole('button', { name: 'Create workspace' }))
    expect(within(dialog).getByRole('alert')).toHaveTextContent(/lowercase letters/)
    expect(calls).toHaveLength(0)
  })

  it('disables the form while the request is pending', async () => {
    let release: () => void = () => {}
    const gate = new Promise<void>((r) => (release = r))
    fakeHttp(() => ({ status: 500 }))
    const { apiClient } = await import('@/lib/http')
    const base = apiClient.defaults.adapter as AxiosAdapter
    apiClient.defaults.adapter = (async (c: InternalAxiosRequestConfig) => {
      await gate
      return base(c)
    }) as AxiosAdapter
    const { user, dialog } = await openDialog()
    await user.type(within(dialog).getByLabelText('Workspace name'), 'Beta')
    await user.click(within(dialog).getByRole('button', { name: 'Create workspace' }))

    const busy = await within(dialog).findByRole('button', { name: 'Creating...' })
    expect(busy).toBeDisabled()
    expect(within(dialog).getByLabelText('Workspace name')).toBeDisabled()
    release()
    await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Create workspace' })).toBeEnabled())
  })
})
