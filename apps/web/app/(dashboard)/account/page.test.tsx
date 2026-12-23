import { describe, it, expect, vi, beforeEach } from "vitest"
import { screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { fakeApi, makeAuth, renderPage, type Reply } from "@/test/pages"
import AccountPage from "./page"
import { describeDevice } from "./device"

const updateSession = vi.fn()
const auth = makeAuth("STUDENT", { updateSession })
vi.mock("@/providers/AuthProvider", () => ({ useAuth: () => auth }))

const CHROME = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36"
const SAFARI = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1"
const base = { id: "u1", email: "me@x.co", name: "Me", image: null, emailVerified: false, emailNotifications: true, createdAt: "2026-01-01T00:00:00Z" }

/** `over` answers first; everything else behaves like the API. */
function server(over: Record<string, Reply> = {}) {
  let account = { ...base }
  let sessions = [
    { id: "s2", userAgent: SAFARI, signedInAt: "2026-02-01T00:00:00Z", lastActiveAt: "2026-02-03T00:00:00Z", current: false },
    { id: "s1", userAgent: CHROME, signedInAt: "2026-02-01T00:00:00Z", lastActiveAt: "2026-02-02T00:00:00Z", current: true },
    { id: "s3", userAgent: null, signedInAt: "2026-02-01T00:00:00Z", lastActiveAt: "2026-02-01T00:00:00Z", current: false },
  ]
  return fakeApi((method, url, config) => {
    const key = `${method} ${url}`
    if (over[key]) return over[key]
    if (key === "get /account") return { data: account }
    if (key === "patch /account") return { data: (account = { ...account, ...JSON.parse(config.data as string) }) }
    if (key === "get /account/sessions") return { data: sessions }
    if (key === "post /account/password") return { data: { success: true } }
    if (key === "post /account/sessions/revoke-others") {
      const revoked = sessions.filter((s) => !s.current).length
      sessions = sessions.filter((s) => s.current)
      return { data: { revoked } }
    }
    if (method === "delete") { sessions = sessions.filter((s) => url !== `/account/sessions/${s.id}`); return { data: { success: true } } }
    return undefined
  })
}

describe("account page", () => {
  beforeEach(() => updateSession.mockClear())

  it("saves the trimmed name and updates the shell", async () => {
    const calls = server()
    renderPage(<AccountPage />)
    const name = await screen.findByLabelText("Full name")
    expect(screen.getByRole("button", { name: "Save name" })).toBeDisabled()
    await userEvent.clear(name)
    expect(screen.getByRole("button", { name: "Save name" })).toBeDisabled()
    await userEvent.type(name, "  Ada Lovelace ")
    await userEvent.click(screen.getByRole("button", { name: "Save name" }))
    expect(await screen.findByText("Name saved.")).toBeInTheDocument()
    expect(calls.find((c) => c.method === "patch")?.body).toEqual({ name: "Ada Lovelace" })
    expect(updateSession).toHaveBeenCalledWith({ user: { name: "Ada Lovelace" } })
  })

  it("shows why a confirmation email was not sent again", async () => {
    server({ "post /account/verify-email/resend": { status: 429, data: { message: "A confirmation email was just sent." } } })
    renderPage(<AccountPage />)
    expect(await screen.findByText("Not confirmed yet")).toBeInTheDocument()
    await userEvent.click(screen.getByRole("button", { name: "Resend confirmation" }))
    expect(await screen.findByRole("alert")).toHaveTextContent("A confirmation email was just sent.")
  })

  it("turns course emails off, and back to the saved state when that fails", async () => {
    const calls = server()
    const view = renderPage(<AccountPage />)
    const control = await screen.findByRole("switch", { name: "Email me about my courses" })
    expect(control).toBeChecked()
    await userEvent.click(control)
    await waitFor(() => expect(screen.getByText("Course emails are off.")).toBeInTheDocument())
    expect(control).not.toBeChecked()
    expect(calls.find((c) => c.method === "patch")?.body).toEqual({ emailNotifications: false })
    view.unmount()

    server({ "patch /account": { status: 500, data: { message: "Internal server error" } } })
    renderPage(<AccountPage />)
    await userEvent.click(await screen.findByRole("switch"))
    expect(await screen.findByRole("alert")).toHaveTextContent("Internal server error")
    expect(screen.getByRole("switch")).toBeChecked()
  })

  async function fillPassword(current: string, next: string, confirm = next) {
    await screen.findByLabelText("Full name")
    await userEvent.type(screen.getByLabelText("Current password"), current)
    await userEvent.type(screen.getByLabelText("New password"), next)
    await userEvent.type(screen.getByLabelText("Confirm new password"), confirm)
    await userEvent.click(screen.getByRole("button", { name: "Change password" }))
  }

  it("checks the new password before sending it", async () => {
    const calls = server()
    renderPage(<AccountPage />)
    await fillPassword("Old12345", "weak", "other")
    expect(screen.getByText("The new password does not meet the requirements.")).toBeInTheDocument()
    expect(screen.getByText("Passwords do not match.")).toBeInTheDocument()
    expect(calls.some((c) => c.method === "post")).toBe(false)
  })

  it("changes the password and clears the fields", async () => {
    const calls = server()
    renderPage(<AccountPage />)
    await fillPassword("Old12345", "NewPass123")
    expect(await screen.findByText(/Your other sessions were signed out/)).toBeInTheDocument()
    expect(calls.find((c) => c.method === "post")?.body).toEqual({ currentPassword: "Old12345", newPassword: "NewPass123" })
    expect(screen.getByLabelText("Current password")).toHaveValue("")
    expect(screen.getByLabelText("New password")).toHaveValue("")
  })

  it("keeps the fields when the current password is wrong", async () => {
    server({ "post /account/password": { status: 400, data: { message: "Your current password is incorrect" } } })
    renderPage(<AccountPage />)
    await fillPassword("Wrong123", "NewPass123")
    expect(await screen.findByRole("alert")).toHaveTextContent("Your current password is incorrect")
    expect(screen.getByLabelText("New password")).toHaveValue("NewPass123")
  })

  it("lists sessions with this device first and signs one out after confirming", async () => {
    const calls = server()
    renderPage(<AccountPage />)
    const list = await screen.findByRole("list", { name: "Sessions" })
    const rows = within(list).getAllByRole("listitem")
    expect(rows.map((r) => r.textContent)).toEqual([
      expect.stringMatching(/^Chrome on WindowsThis device/),
      expect.stringMatching(/^Safari on iPhone/),
      expect.stringMatching(/^Unknown device/),
    ])
    expect(within(rows[0]!).queryByRole("button")).not.toBeInTheDocument()
    await userEvent.click(within(rows[1]!).getByRole("button", { name: /^Sign out Safari on iPhone/ }))
    const dialog = await screen.findByRole("dialog", { name: "Sign out Safari on iPhone?" })
    expect(calls.some((c) => c.method === "delete")).toBe(false)
    await userEvent.click(within(dialog).getByRole("button", { name: "Sign out" }))
    await waitFor(() => expect(within(screen.getByRole("list", { name: "Sessions" })).getAllByRole("listitem")).toHaveLength(2))
    expect(calls.find((c) => c.method === "delete")?.url).toBe("/account/sessions/s2")
  })

  it("signs out all other sessions", async () => {
    server()
    renderPage(<AccountPage />)
    await userEvent.click(await screen.findByRole("button", { name: "Sign out all other sessions" }))
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Sign out" }))
    expect(await screen.findByText("2 sessions were signed out.")).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByRole("button", { name: "Sign out all other sessions" })).not.toBeInTheDocument())
  })
})

describe("describeDevice", () => {
  it.each([
    ["Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15", "Safari on macOS"],
    [`${CHROME} Edg/130.0.0.0`, "Edge on Windows"],
    ["Mozilla/5.0 (Linux; Android 14; SM-S911B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/25.0 Chrome/121.0.0.0 Mobile Safari/537.36", "Samsung Internet on Android"],
    ["Mozilla/5.0 (X11; Linux x86_64; rv:130.0) Gecko/20100101 Firefox/130.0", "Firefox on Linux"],
    ["Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/130.0 Mobile/15E148 Safari/604.1", "Chrome on iPhone"],
    ["curl/8.0", "Unknown device"],
  ])("%s", (ua, name) => expect(describeDevice(ua)).toBe(name))
})
