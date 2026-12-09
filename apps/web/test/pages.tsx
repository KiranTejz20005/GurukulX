import * as React from "react"
import { render } from "@testing-library/react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import type { AxiosResponse, InternalAxiosRequestConfig } from "axios"
import { apiClient } from "@/lib/http"
import type { Role } from "@/lib/auth-types"

export type Reply = { status?: number; data?: unknown }
export type Router = (method: string, url: string, config: InternalAxiosRequestConfig) => Reply | undefined

/** Fakes only the HTTP boundary. Unrouted requests answer 404 so missing wiring fails loudly. */
export function fakeApi(router: Router) {
  const calls: Array<{ method: string; url: string; body?: unknown; config: InternalAxiosRequestConfig }> = []
  apiClient.defaults.adapter = async (config: InternalAxiosRequestConfig): Promise<AxiosResponse> => {
    const method = (config.method ?? "get").toLowerCase()
    const url = (config.url ?? "").replace(/^https?:\/\/[^/]+/, "")
    let body: unknown = config.data
    if (typeof body === "string") { try { body = JSON.parse(body) } catch { /* keep raw */ } }
    calls.push({ method, url, body, config })
    const r = router(method, url, config) ?? { status: 404, data: { message: `No fake route for ${method.toUpperCase()} ${url}` } }
    const status = r.status ?? 200
    const res = { data: r.data, status, statusText: String(status), headers: {}, config } as AxiosResponse
    if (status >= 200 && status < 300) return res
    throw Object.assign(new Error(`Request failed ${status}`), { isAxiosError: true, config, response: res })
  }
  return calls
}

export function makeAuth(role: Role | null, over: Record<string, unknown> = {}) {
  return {
    status: role ? "authenticated" : "unauthenticated",
    role,
    isStaff: role === "ADMIN" || role === "INSTRUCTOR",
    user: { id: "u1", email: "me@x.co", name: "Me" },
    workspaceId: "w1",
    workspaces: [{ workspaceId: "w1", name: "Acme", slug: "acme", role: role ?? "STUDENT" }],
    switchWorkspace: async () => undefined,
    logout: async () => undefined,
    ...over,
  }
}

export function renderPage(ui: React.ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>)
}
