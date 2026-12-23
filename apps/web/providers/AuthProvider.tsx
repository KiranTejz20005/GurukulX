'use client'

import * as React from 'react'
import { useRouter } from 'next/navigation'
import { useQueryClient } from '@tanstack/react-query'
import type { Role, Session, TokenResponse } from '@/lib/auth-types'
import { STAFF_ROLES } from '@/lib/auth-types'
import {
  applyTokenResponse,
  clearSession,
  getAccessToken,
  hasSessionMarker,
  getSession,
  subscribeSession,
} from '@/lib/session'
import { apiClient, authHttp, isOutage, refreshAccessToken, setSessionEndHandler } from '@/lib/http'
import { isProtectedPath } from '@/lib/route-guard'

export type AuthStatus = 'loading' | 'authenticated' | 'unauthenticated'

export interface SignupInput {
  email: string
  name: string
  password: string
  workspaceName?: string
}

export interface SessionPatch {
  user?: Partial<Session['user']>
  /** applies to the current workspace */
  workspace?: { name?: string; slug?: string }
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
  /** Shows a change that the API has already saved (name, verified email, workspace name) without a reload. */
  updateSession: (patch: SessionPatch) => void
}

function loginUrl(reason: 'expired' | 'offline'): string {
  const { pathname, search } = window.location
  return `/login?reason=${reason}&next=${encodeURIComponent(pathname + search)}`
}

const AuthContext = React.createContext<AuthContextValue | null>(null)

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter()
  const queryClient = useQueryClient()
  const session = React.useSyncExternalStore(subscribeSession, getSession, () => null)
  const [booted, setBooted] = React.useState(false)

  // Restore the session from the refresh cookie on first load.
  React.useEffect(() => {
    let cancelled = false
    if (getSession()) {
      setBooted(true)
      return
    }
    if (!hasSessionMarker()) {
      clearSession() // also drops a stale presence cookie
      setBooted(true)
      return
    }
    refreshAccessToken()
      .catch((err: unknown) => {
        if (cancelled) return
        const outage = isOutage(err)
        if (!outage) clearSession()
        // Without this a signed-out visitor would be left on an empty dashboard.
        if (isProtectedPath(window.location.pathname)) router.replace(loginUrl(outage ? 'offline' : 'expired'))
      })
      .finally(() => {
        if (!cancelled) setBooted(true)
      })
    return () => {
      cancelled = true
    }
    // Runs once per page load; the router is stable.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // When the HTTP layer gives up on refreshing, drop caches and send the user to /login.
  React.useEffect(() => {
    setSessionEndHandler(() => {
      queryClient.clear()
      if (isProtectedPath(window.location.pathname)) router.replace(loginUrl('expired'))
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
  const updateSession = React.useCallback((patch: SessionPatch) => {
    const s = getSession()
    const token = getAccessToken()
    if (!s || !token) return
    applyTokenResponse({
      accessToken: token,
      expiresIn: 0,
      ...s,
      user: { ...s.user, ...patch.user },
      workspaces: patch.workspace
        ? s.workspaces.map((w) => (w.workspaceId === s.workspaceId ? { ...w, ...patch.workspace } : w))
        : s.workspaces,
    })
  }, [])
  const logout = React.useCallback(async () => {
    try {
      if (hasSessionMarker()) await authHttp.post('/auth/logout', {})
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
      updateSession,
    }),
    [status, session, login, signup, acceptInvite, logout, switchWorkspace, updateSession],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthContextValue {
  const ctx = React.useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>')
  return ctx
}
