import * as React from "react"
import { describe, it, expect, vi, beforeEach } from "vitest"
import { screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { fakeApi, makeAuth, renderPage, type Reply } from "@/test/pages"
import { VerifyEmail } from "./VerifyEmail"

let auth = makeAuth(null)
let search = ""
const updateSession = vi.fn()
vi.mock("@/providers/AuthProvider", () => ({ useAuth: () => auth }))
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(search) }))

const signedIn = (emailVerified?: boolean) =>
  makeAuth("STUDENT", { updateSession, user: { id: "u1", email: "me@x.co", name: "Me", emailVerified } })
const signedOut = () => makeAuth(null, { user: null, updateSession })
const TOKEN = "a-long-enough-token"
const verifyWith = (reply: () => Reply, more: Record<string, Reply> = {}) =>
  fakeApi((m, u) => (u === "/auth/verify-email" ? reply() : more[`${m} ${u}`]))
const show = () => renderPage(<React.StrictMode><VerifyEmail /></React.StrictMode>)

describe("verify email", () => {
  beforeEach(() => { auth = signedOut(); search = `token=${TOKEN}`; updateSession.mockClear() })

  it("sends the token exactly once in strict mode and offers sign in when signed out", async () => {
    const calls = verifyWith(() => ({ data: { verified: true } }))
    show()
    expect(screen.getByRole("heading", { name: "Confirming your email" })).toBeInTheDocument()
    expect(await screen.findByRole("heading", { name: "Email confirmed" })).toBeInTheDocument()
    expect(calls.map((c) => [c.method, c.url, c.body])).toEqual([["post", "/auth/verify-email", { token: TOKEN }]])
    expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/login")
  })

  it.each([true, false])("when signed in, takes the state of this account from the API (%s)", async (emailVerified) => {
    auth = signedIn(false)
    verifyWith(() => ({ data: { verified: true } }), { "get /account": { data: { id: "u1", emailVerified } } })
    show()
    await waitFor(() => expect(updateSession).toHaveBeenCalledWith({ user: { emailVerified } }))
    expect(screen.getByRole("link", { name: "Continue" })).toHaveAttribute("href", "/dashboard")
  })

  it("an expired link sends signed-out people to sign in", async () => {
    verifyWith(() => ({ status: 400, data: { message: "Verification link is invalid or has expired" } }))
    show()
    expect(await screen.findByRole("heading", { name: "This link does not work" })).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/login?next=/account")
  })

  it("a missing token calls nothing", async () => {
    search = ""
    const calls = verifyWith(() => ({ data: {} }))
    show()
    expect(await screen.findByRole("heading", { name: "This link does not work" })).toBeInTheDocument()
    expect(calls).toHaveLength(0)
  })

  it("an expired link lets signed-in people ask for a new one and shows a 429", async () => {
    auth = signedIn(false)
    let resend: Reply = { status: 429, data: { message: "Please wait a minute" } }
    fakeApi((_m, u) => (u === "/auth/verify-email" ? { status: 400, data: {} } : resend))
    show()
    await userEvent.click(await screen.findByRole("button", { name: "Send a new link" }))
    expect(await screen.findByText("Please wait a minute")).toBeInTheDocument()
    resend = { data: { alreadyVerified: false, queued: true } }
    await userEvent.click(screen.getByRole("button", { name: "Send a new link" }))
    expect(await screen.findByText(/A new confirmation email to/)).toBeInTheDocument()
  })

  it("a dead link does not worry someone who is already confirmed", async () => {
    auth = signedIn(true)
    verifyWith(() => ({ status: 400, data: {} }))
    show()
    expect(await screen.findByText(/already confirmed/)).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Send a new link" })).not.toBeInTheDocument()
  })

  it("does not call a link invalid when the server fails, and can try again", async () => {
    let up = false
    verifyWith(() => (up ? { data: { verified: true } } : { status: 500, data: { message: "Internal server error" } }))
    show()
    expect(await screen.findByRole("heading", { name: "We could not check this link" })).toBeInTheDocument()
    up = true
    await userEvent.click(screen.getByRole("button", { name: "Try again" }))
    expect(await screen.findByRole("heading", { name: "Email confirmed" })).toBeInTheDocument()
  })
})
