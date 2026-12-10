/**
 * Client-side session store.
 *
 * The short-lived access token (15m) lives only in memory. The refresh token is an httpOnly cookie
 * set by the API, so page scripts cannot read it; this requires the web app and API to be on the
 * same site. A non-secret presence cookie (`gx_auth=1`) tells `proxy.ts` and the boot code that a
 * session may exist. It grants nothing: the API verifies every request.
 */
import type { Session, TokenResponse } from './auth-types'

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

export function hasSessionMarker(): boolean {
  if (typeof document === 'undefined') return false
  return document.cookie.split('; ').includes(`${AUTH_COOKIE}=1`)
}

/** Removes the refresh token that earlier versions kept in localStorage. */
function dropLegacyToken() {
  try {
    window.localStorage.removeItem('gx_refresh_token')
  } catch {
    /* storage unavailable */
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
    dropLegacyToken()
    setMarkerCookie(true)
  }
  notify()
  return session
}

export function clearSession(): void {
  accessToken = null
  session = null
  if (hasWindow()) {
    dropLegacyToken()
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
