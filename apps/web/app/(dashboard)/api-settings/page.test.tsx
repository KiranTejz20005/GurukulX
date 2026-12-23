import { describe, it, expect, vi, beforeEach } from "vitest"
import { screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { fakeApi, makeAuth, renderPage } from "@/test/pages"
import ApiSettingsPage from "./page"

let auth = makeAuth("ADMIN")
vi.mock("@/providers/AuthProvider", () => ({ useAuth: () => auth }))

const FULL_KEY = "gk_live_abcd1234_SECRETSECRETSECRET"
const existing = [{ id: "k1", name: "CI", keyPrefix: "gk_live_ab12cd34", createdAt: "2026-01-01T00:00:00Z", lastUsedAt: null, revokedAt: null }]

describe("API keys page", () => {
  beforeEach(() => { auth = makeAuth("ADMIN") })

  it("shows the full key exactly once and only the prefix afterwards", async () => {
    let list = existing.slice()
    const calls = fakeApi((method, url) => {
      if (method === "get" && url === "/api-keys") return { data: list }
      if (method === "post" && url === "/api-keys") {
        list = [{ id: "k2", name: "Deploy", keyPrefix: "gk_live_abcd1234", createdAt: "2026-02-01T00:00:00Z", lastUsedAt: null, revokedAt: null }, ...list]
        return { status: 201, data: { ...list[0], key: FULL_KEY } }
      }
      return undefined
    })
    renderPage(<ApiSettingsPage />)
    expect(await screen.findByText("CI")).toBeInTheDocument()
    expect(screen.queryByText(FULL_KEY)).not.toBeInTheDocument()

    await userEvent.click(screen.getAllByRole("button", { name: /create key/i })[0]!)
    await userEvent.type(await screen.findByLabelText("Name"), "Deploy")
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: /create key/i }))

    const reveal = await screen.findByLabelText("New API key")
    expect(reveal).toHaveValue(FULL_KEY)
    expect(screen.getByText(/only time the full key is shown/i)).toBeInTheDocument()
    expect(calls.filter((c) => c.method === "post")).toHaveLength(1)

    await userEvent.click(screen.getByRole("button", { name: /i have copied it/i }))
    await waitFor(() => expect(screen.queryByLabelText("New API key")).not.toBeInTheDocument())
    expect(document.body.textContent).not.toContain(FULL_KEY)
    expect(await screen.findByText("Deploy")).toBeInTheDocument()
    expect(screen.getByText(/gk_live_abcd1234/)).toBeInTheDocument()
  })

  it("surfaces backend validation errors and does not close the dialog", async () => {
    fakeApi((method, url) => {
      if (method === "get" && url === "/api-keys") return { data: [] }
      if (method === "post" && url === "/api-keys") return { status: 400, data: { message: ["name must be shorter than or equal to 100 characters"] } }
      return undefined
    })
    renderPage(<ApiSettingsPage />)
    await userEvent.click((await screen.findAllByRole("button", { name: /create key/i }))[0]!)
    await userEvent.type(await screen.findByLabelText("Name"), "x")
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: /create key/i }))
    expect(await screen.findByRole("alert")).toHaveTextContent(/shorter than or equal to 100/)
  })

  it("is not available to instructors", async () => {
    auth = makeAuth("INSTRUCTOR")
    fakeApi(() => undefined)
    renderPage(<ApiSettingsPage />)
    expect(await screen.findByText(/do not have access/i)).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: /create key/i })).not.toBeInTheDocument()
  })

  async function openForm() {
    renderPage(<ApiSettingsPage />)
    await userEvent.click((await screen.findAllByRole("button", { name: /create key/i }))[0]!)
    await userEvent.type(await screen.findByLabelText("Name"), "Reports")
    return within(screen.getByRole("dialog"))
  }
  const createRoute = (method: string) => (method === "get" ? { data: existing } : { status: 201, data: { ...existing[0], key: FULL_KEY } })

  it("sends one scope per chosen area", async () => {
    const calls = fakeApi(createRoute)
    const dialog = await openForm()
    await userEvent.click(dialog.getByLabelText("Only the areas I choose"))
    await userEvent.selectOptions(dialog.getByLabelText("Courses, programs and tags"), "read")
    await userEvent.selectOptions(dialog.getByLabelText("Members and invitations"), "write")
    await userEvent.click(dialog.getByRole("button", { name: "Create key" }))
    await screen.findByLabelText("New API key")
    expect(calls.find((c) => c.method === "post")?.body).toEqual({ name: "Reports", scopes: ["courses:read", "audience:write"] })
  })

  it("never turns an empty selection into a key with full access", async () => {
    const calls = fakeApi(createRoute)
    const dialog = await openForm()
    await userEvent.click(dialog.getByLabelText("Only the areas I choose"))
    await userEvent.click(dialog.getByRole("button", { name: "Create key" }))
    expect(dialog.getByRole("alert")).toHaveTextContent(/at least one area/)
    expect(calls.some((c) => c.method === "post")).toBe(false)
  })

  it("lists what each key may do, when it expires and whether it still works", async () => {
    fakeApi(() => ({ data: [
      { ...existing[0], id: "a", name: "Open", scopes: [] },
      { ...existing[0], id: "b", name: "Limited", scopes: ["media:write", "analytics:read"], expiresAt: "2020-01-01T00:00:00Z" },
    ] }))
    renderPage(<ApiSettingsPage />)
    const open = (await screen.findByText("Open")).closest("tr")!
    expect(open).toHaveTextContent("Full instructor access")
    expect(open).toHaveTextContent("Active")
    const limited = screen.getByText("Limited").closest("tr")!
    expect(limited).toHaveTextContent("Media library: read and write")
    expect(limited).toHaveTextContent("Analytics and compliance: read")
    expect(limited).toHaveTextContent("Expired")
  })

  it("shows an example with the header the API reads", async () => {
    fakeApi(() => ({ data: existing }))
    renderPage(<ApiSettingsPage />)
    expect(await screen.findByLabelText("Example request")).toHaveTextContent(/\/courses" -H "x-api-key: /)
  })
})
