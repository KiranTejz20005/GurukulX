import axios, { AxiosError, type InternalAxiosRequestConfig } from 'axios'
import { API_URL } from './config'
import type { TokenResponse } from './auth-types'
import { applyTokenResponse, clearSession, getAccessToken, hasSessionMarker } from './session'

/** Shared axios instance for the whole app. Identity is the Bearer token only. */
export const apiClient = axios.create({
  baseURL: API_URL,
  headers: { 'Content-Type': 'application/json' },
  withCredentials: true,
})

/** Bare client without interceptors for auth endpoints (avoids refresh loops). */
export const authHttp = axios.create({
  baseURL: API_URL,
  headers: { 'Content-Type': 'application/json' },
  withCredentials: true,
})

type SessionEndHandler = (reason: 'expired') => void
let sessionEndHandler: SessionEndHandler | null = null

/** AuthProvider registers how to navigate when the session can no longer be refreshed. */
export function setSessionEndHandler(h: SessionEndHandler | null) {
  sessionEndHandler = h
}

let refreshPromise: Promise<string> | null = null

/** The API is down or busy: says nothing about whether the session is still valid. */
export function isOutage(err: unknown): boolean {
  if (!axios.isAxiosError(err)) return false
  return !err.response || err.response.status >= 500 || err.response.status === 429
}

/** One shared in-flight refresh; every concurrent 401 awaits the same promise. */
export function refreshAccessToken(): Promise<string> {
  if (!refreshPromise) {
    if (!hasSessionMarker()) {
      return Promise.reject(new Error('No session'))
    }
    refreshPromise = authHttp
      .post<TokenResponse>('/auth/refresh', {})
      .then((res) => {
        applyTokenResponse(res.data)
        return res.data.accessToken
      })
      .finally(() => {
        refreshPromise = null
      })
  }
  return refreshPromise
}

function endSession() {
  clearSession()
  if (sessionEndHandler) {
    sessionEndHandler('expired')
  } else if (typeof window !== 'undefined') {
    const { pathname, search } = window.location
    if (!/^\/(login|signup|forgot-password|reset-password|accept-invite|verify-email|verify)(\/|$)/.test(pathname)) {
      window.location.assign(
        `/login?reason=expired&next=${encodeURIComponent(pathname + search)}`,
      )
    }
  }
}

/**
 * After a full page load the token is not in memory yet. A request made then waits for the session to be restored;
 * sent without a token it would be refused, or answered as if the visitor were signed out.
 */
async function restoredToken(): Promise<string | null> {
  if (!hasSessionMarker()) return null
  try {
    return await refreshAccessToken()
  } catch (err) {
    if (isOutage(err)) throw err
    clearSession() // the session has ended; a public page still works without it
    return null
  }
}

apiClient.interceptors.request.use(async (config: InternalAxiosRequestConfig) => {
  const token = getAccessToken() ?? (await restoredToken())
  if (token) config.headers.set('Authorization', `Bearer ${token}`)
  return config
})

type Retriable = InternalAxiosRequestConfig & { _retried?: boolean }

apiClient.interceptors.response.use(
  (r) => r,
  async (error: AxiosError) => {
    const original = error.config as Retriable | undefined
    if (error.response?.status !== 401 || !original || original._retried) {
      return Promise.reject(error)
    }
    original._retried = true
    try {
      const token = await refreshAccessToken()
      original.headers.set('Authorization', `Bearer ${token}`)
      return apiClient(original)
    } catch (refreshError) {
      // A server that is down or busy says nothing about the session, so keep it and report that instead.
      if (isOutage(refreshError)) return Promise.reject(refreshError)
      endSession()
      return Promise.reject(error)
    }
  },
)

/** Extract a human-readable message from an API error (NestJS shape). */
export function errorMessage(err: unknown, fallback = 'Something went wrong. Please try again.'): string {
  if (axios.isAxiosError(err)) {
    const data = err.response?.data as { message?: string | string[] } | undefined
    if (Array.isArray(data?.message)) return data.message.join('. ')
    if (typeof data?.message === 'string') return data.message
    if (!err.response) return 'Cannot reach the server. Check your connection.'
  }
  return fallback
}
