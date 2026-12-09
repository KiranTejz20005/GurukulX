/**
 * Client-side session store.
 *
 * Tradeoff (documented decision): the short-lived access token (15m) lives ONLY in
 * memory; the opaque rotating refresh token lives in localStorage so reloads keep the
 * user signed in. XSS could read the refresh token, but it is rotating with reuse
 * detection server-side, which bounds the damage; an httpOnly-cookie design would need
 * a Next BFF layer for every call. For SSR route protection we also set a non-secret
 * presence cookie (`gx_auth=1`, SameSite=Lax) which `proxy.ts` uses ONLY to decide
 * whether to redirect to /login. It grants nothing: the API verifies the JWT on every
 * request, so forging the cookie only shows an empty shell that then bounces on 401.
 */
import type { Session, TokenResponse } from './auth-types'

export const REFRESH_KEY = 'gx_refresh_token'
export const AUTH_COOKIE = 'gx_auth'

type Listener = () => void

let accessToken: string | null = null
let session: Session | null = null
const listeners = new Set<Listener>()

const hasWindow = () => typeof window !== 'undefined'

function notify() {
  listeners.forEach((l) => l())
}

function setMarkerCookie(on: boolean) {
  if (typeof document === 'undefined') return
  const secure = hasWindow() && window.location.protocol === 'https:' ? '; Secure' : ''
  document.cookie = on
    ? `${AUTH_COOKIE}=1; Path=/; Max-Age=${60 * 60 * 24 * 30}; SameSite=Lax${secure}`
    : `${AUTH_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax${secure}`
}

export function getAccessToken(): string | null {
  return accessToken
}

export function getSession(): Session | null {
  return session
}

export function getRefreshToken(): string | null {
  if (!hasWindow()) return null
  try {
    return window.localStorage.getItem(REFRESH_KEY)
  } catch {
    return null
  }
}

export function applyTokenResponse(res: TokenResponse): Session {
  accessToken = res.accessToken
  session = {
    user: res.user,
    workspaceId: res.workspaceId,
    role: res.role,
    workspaces: res.workspaces ?? [],
  }
  if (hasWindow()) {
    try {
      window.localStorage.setItem(REFRESH_KEY, res.refreshToken)
    } catch {
      /* storage unavailable: session lasts until reload */
    }
    setMarkerCookie(true)
  }
  notify()
  return session
}

export function clearSession(): void {
  accessToken = null
  session = null
  if (hasWindow()) {
    try {
      window.localStorage.removeItem(REFRESH_KEY)
    } catch {
      /* ignore */
    }
    setMarkerCookie(false)
  }
  notify()
}

export function subscribeSession(l: Listener): () => void {
  listeners.add(l)
  return () => {
    listeners.delete(l)
  }
}
