'use client'

import * as React from 'react'
import { useRouter } from 'next/navigation'
import { useQueryClient } from '@tanstack/react-query'
import type { Role, Session, TokenResponse } from '@/lib/auth-types'
import { STAFF_ROLES } from '@/lib/auth-types'
import {
  applyTokenResponse,
  clearSession,
  getRefreshToken,
  getSession,
  subscribeSession,
} from '@/lib/session'
import { apiClient, authHttp, refreshAccessToken, setSessionEndHandler } from '@/lib/http'
import { isProtectedPath } from '@/lib/route-guard'

export type AuthStatus = 'loading' | 'authenticated' | 'unauthenticated'

export interface SignupInput {
  email: string
  name: string
  password: string
  workspaceName?: string
}

export interface AuthContextValue {
  status: AuthStatus
  session: Session | null
  user: Session['user'] | null
  role: Role | null
  workspaceId: string | null
  workspaces: Session['workspaces']
  isStaff: boolean
  login: (input: { email: string; password: string; workspaceId?: string }) => Promise<Session>
  signup: (input: SignupInput) => Promise<Session>
  acceptInvite: (input: { token: string; name?: string; password: string }) => Promise<Session>
  logout: () => Promise<void>
  switchWorkspace: (workspaceId: string) => Promise<Session>
}

const AuthContext = React.createContext<AuthContextValue | null>(null)

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter()
  const queryClient = useQueryClient()
  const session = React.useSyncExternalStore(subscribeSession, getSession, () => null)
  const [booted, setBooted] = React.useState(false)

  // Restore the session from the refresh token on first load.
  React.useEffect(() => {
    let cancelled = false
    if (getSession()) {
      setBooted(true)
      return
    }
    if (!getRefreshToken()) {
      clearSession() // also drops a stale presence cookie
      setBooted(true)
      return
    }
    refreshAccessToken()
      .catch(() => clearSession())
      .finally(() => {
        if (!cancelled) setBooted(true)
      })
    return () => {
      cancelled = true
    }
  }, [])

  // When the HTTP layer gives up on refreshing, drop caches and send the user to /login.
  React.useEffect(() => {
    setSessionEndHandler(() => {
      queryClient.clear()
      const { pathname, search } = window.location
      if (isProtectedPath(pathname)) {
        router.replace(`/login?reason=expired&next=${encodeURIComponent(pathname + search)}`)
      }
    })
    return () => setSessionEndHandler(null)
  }, [queryClient, router])

  const finish = React.useCallback(
    (data: TokenResponse) => {
      queryClient.clear()
      return applyTokenResponse(data)
    },
    [queryClient],
  )

  const login = React.useCallback<AuthContextValue['login']>(
    async (input) => finish((await authHttp.post<TokenResponse>('/auth/login', input)).data),
    [finish],
  )
  const signup = React.useCallback<AuthContextValue['signup']>(
    async (input) => finish((await authHttp.post<TokenResponse>('/auth/signup', input)).data),
    [finish],
  )
  const acceptInvite = React.useCallback<AuthContextValue['acceptInvite']>(
    async (input) => finish((await authHttp.post<TokenResponse>('/auth/accept-invite', input)).data),
    [finish],
  )
  const switchWorkspace = React.useCallback<AuthContextValue['switchWorkspace']>(
    async (workspaceId) => {
      const res = await apiClient.post<TokenResponse>('/auth/switch-workspace', { workspaceId })
      const next = finish(res.data)
      router.refresh()
      return next
    },
    [finish, router],
  )
  const logout = React.useCallback(async () => {
    const refreshToken = getRefreshToken()
    try {
      if (refreshToken) await authHttp.post('/auth/logout', { refreshToken })
    } catch {
      /* best effort: local session is cleared regardless */
    }
    clearSession()
    queryClient.clear()
    router.replace('/login')
  }, [queryClient, router])

  const status: AuthStatus = !booted ? 'loading' : session ? 'authenticated' : 'unauthenticated'

  const value = React.useMemo<AuthContextValue>(
    () => ({
      status,
      session,
      user: session?.user ?? null,
      role: session?.role ?? null,
      workspaceId: session?.workspaceId ?? null,
      workspaces: session?.workspaces ?? [],
      isStaff: !!session && STAFF_ROLES.includes(session.role),
      login,
      signup,
      acceptInvite,
      logout,
      switchWorkspace,
    }),
    [status, session, login, signup, acceptInvite, logout, switchWorkspace],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthContextValue {
  const ctx = React.useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>')
  return ctx
}
