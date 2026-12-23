import { describe, it, expect, vi, beforeEach } from "vitest"
import { screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { fakeApi, makeAuth, renderPage } from "@/test/pages"
import { VerifyEmailBanner } from "./VerifyEmailBanner"

const updateSession = vi.fn()
let auth = makeAuth("STUDENT")
vi.mock("@/providers/AuthProvider", () => ({ useAuth: () => auth }))
const as = (emailVerified?: boolean) =>
  makeAuth("STUDENT", { updateSession, user: { id: "u1", email: "me@x.co", name: "Me", emailVerified } })
const banner = () => screen.queryByRole("region", { name: "Email confirmation" })

describe("email reminder", () => {
  beforeEach(() => { sessionStorage.clear(); updateSession.mockClear(); auth = as(false) })

  it.each([undefined, true])("shows nothing when emailVerified is %s", (v) => {
    auth = as(v)
    const calls = fakeApi(() => undefined)
    renderPage(<VerifyEmailBanner />)
    expect(banner()).not.toBeInTheDocument()
    expect(calls).toHaveLength(0)
  })

  it("resends, and stays dismissed", async () => {
    const calls = fakeApi((m) => (m === "get" ? { data: { id: "u1", emailVerified: false } } : { data: { alreadyVerified: false, queued: true } }))
    const view = renderPage(<VerifyEmailBanner />)
    await userEvent.click(screen.getByRole("button", { name: "Send the email again" }))
    expect(await screen.findByRole("status")).toHaveTextContent("on its way")
    expect(calls.filter((c) => c.method === "post").map((c) => c.url)).toEqual(["/account/verify-email/resend"])
    await userEvent.click(screen.getByRole("button", { name: "Dismiss email reminder" }))
    expect(banner()).not.toBeInTheDocument()
    view.unmount()
    renderPage(<VerifyEmailBanner />)
    expect(banner()).not.toBeInTheDocument()
  })

  it("goes away when the address was confirmed in another tab", async () => {
    fakeApi(() => ({ data: { id: "u1", emailVerified: true } }))
    renderPage(<VerifyEmailBanner />)
    await waitFor(() => expect(updateSession).toHaveBeenCalledWith({ user: { emailVerified: true } }))
    expect(banner()).not.toBeInTheDocument()
  })
})
