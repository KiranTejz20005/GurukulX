import * as React from 'react'
import { render } from '@testing-library/react'
import { QueryProvider } from '@/providers/QueryProvider'
import { AuthProvider } from '@/providers/AuthProvider'
import { apiClient, authHttp } from '@/lib/http'
import type { InternalAxiosRequestConfig, AxiosResponse } from 'axios'
import type { TokenResponse } from '@/lib/auth-types'

export type Handler = (config: InternalAxiosRequestConfig) => { status: number; data?: unknown }

/** Fake axios adapter: the only mocked boundary is HTTP. Returns the recorded calls. */
export function fakeHttp(handler: Handler) {
  const calls: InternalAxiosRequestConfig[] = []
  const adapter = async (config: InternalAxiosRequestConfig): Promise<AxiosResponse> => {
    calls.push(config)
    const r = handler(config)
    const res = { data: r.data, status: r.status, statusText: String(r.status), headers: {}, config } as AxiosResponse
    if (r.status >= 200 && r.status < 300) return res
    const err = Object.assign(new Error(`Request failed ${r.status}`), {
      isAxiosError: true,
      config,
      response: res,
    })
    throw err
  }
  apiClient.defaults.adapter = adapter
  authHttp.defaults.adapter = adapter
  return calls
}

export function tokenResponse(over: Partial<TokenResponse> = {}): TokenResponse {
  return {
    accessToken: 'access-1',
    refreshToken: 'refresh-1',
    expiresIn: 900,
    user: { id: 'u1', email: 'a@b.co', name: 'Ada' },
    workspaceId: 'w1',
    role: 'ADMIN',
    workspaces: [{ workspaceId: 'w1', name: 'Acme', slug: 'acme', role: 'ADMIN' }],
    ...over,
  }
}

export function renderWithProviders(ui: React.ReactElement) {
  return render(
    <QueryProvider>
      <AuthProvider>{ui}</AuthProvider>
    </QueryProvider>,
  )
}
