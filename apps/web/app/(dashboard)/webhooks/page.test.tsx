import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { WebhookDelivery, WebhookRecord } from "@/lib/api"
import { fakeApi, makeAuth, renderPage, type Router } from "@/test/pages"
import WebhooksPage from "./page"

let auth = makeAuth("ADMIN")
vi.mock("@/providers/AuthProvider", () => ({ useAuth: () => auth }))

const hook = (over: Partial<WebhookRecord> = {}): WebhookRecord => ({
  id: "w1", url: "https://example.com/hooks", description: null, events: ["course.completed"], active: true,
  createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z", lastDelivery: null, ...over,
})
const delivery = (over: Partial<WebhookDelivery> = {}): WebhookDelivery => ({
  id: "d1", eventId: "e1", eventType: "course.completed", payload: '{"id":"e1","data":{"n":1}}', status: "FAILED", attempts: 6,
  responseStatus: 500, error: "The receiver answered with status 500", createdAt: "2026-01-02T00:00:00Z", lastAttemptAt: "2026-01-02T03:00:00Z", deliveredAt: null, ...over,
})
const withHooks = (hooks: WebhookRecord[], rest: Router = () => undefined) =>
  fakeApi((m, u, c) => (m === "get" && u === "/webhooks" ? { data: hooks } : rest(m, u, c)))
const writes = (calls: ReturnType<typeof fakeApi>) => calls.filter((c) => c.method !== "get")

describe("webhooks page", () => {
  beforeEach(() => { auth = makeAuth("ADMIN") })
  afterEach(() => { vi.useRealTimers() })

  it("asks for nothing and shows a notice when the user is not an admin", async () => {
    auth = makeAuth("INSTRUCTOR")
    const calls = withHooks([])
    renderPage(<WebhooksPage />)
    expect(await screen.findByText(/do not have access/i)).toBeInTheDocument()
    expect(calls).toHaveLength(0)
  })

  it("creates a webhook with the chosen events and shows the secret once", async () => {
    const calls = withHooks([], (m, u) => (m === "post" && u === "/webhooks" ? { status: 201, data: { ...hook(), secret: "whsec_first" } } : undefined))
    renderPage(<WebhooksPage />)
    await screen.findByText("No webhooks yet")
    await userEvent.click(screen.getByRole("button", { name: "New webhook" }))
    await userEvent.type(screen.getByLabelText("URL"), "https://example.com/hooks")
    await userEvent.click(screen.getByRole("button", { name: "Create webhook" }))
    expect(screen.getByRole("alert")).toHaveTextContent("Select at least one event.")
    expect(writes(calls)).toHaveLength(0)

    await userEvent.click(screen.getByLabelText("A learner completes a course"))
    await userEvent.click(screen.getByRole("button", { name: "Create webhook" }))
    expect(await screen.findByLabelText("Signing secret")).toHaveValue("whsec_first")
    expect(writes(calls).map((c) => c.body)).toEqual([{ url: "https://example.com/hooks", description: "", events: ["course.completed"] }])
    await userEvent.click(screen.getByRole("button", { name: "I have saved it" }))
    await waitFor(() => expect(screen.queryByDisplayValue("whsec_first")).not.toBeInTheDocument())
  })

  it("shows why the API refuses an address and keeps the form open", async () => {
    withHooks([], (m) => (m === "post" ? { status: 400, data: { message: "The URL must point to a public internet address" } } : undefined))
    renderPage(<WebhooksPage />)
    await screen.findByText("No webhooks yet")
    await userEvent.click(screen.getByRole("button", { name: "New webhook" }))
    await userEvent.type(screen.getByLabelText("URL"), "https://10.0.0.1/x")
    await userEvent.click(screen.getByLabelText("A course is published"))
    await userEvent.click(screen.getByRole("button", { name: "Create webhook" }))
    expect(await screen.findByRole("alert")).toHaveTextContent("public internet address")
    expect(screen.getByLabelText("URL")).toHaveValue("https://10.0.0.1/x")
  })

  it("stops at ten webhooks", async () => {
    withHooks(Array.from({ length: 10 }, (_, i) => hook({ id: `w${i}`, url: `https://example.com/${i}` })))
    renderPage(<WebhooksPage />)
    expect(await screen.findByText(/at most 10 webhooks/)).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "New webhook" })).toBeDisabled()
  })

  it("turns a webhook off, after which it cannot be tested", async () => {
    let current = hook()
    const calls = fakeApi((m, u) => {
      if (m === "get" && u === "/webhooks") return { data: [current] }
      if (m === "patch" && u === "/webhooks/w1") { current = { ...current, active: false }; return { data: current } }
      return undefined
    })
    renderPage(<WebhooksPage />)
    const toggle = await screen.findByRole("switch", { name: /https:\/\/example.com\/hooks/ })
    expect(toggle).toBeChecked()
    await userEvent.click(toggle)
    await waitFor(() => expect(toggle).not.toBeChecked())
    expect(writes(calls)[0]?.body).toEqual({ active: false })
    expect(screen.getByRole("button", { name: "Send test event" })).toBeDisabled()
  })

  it("rotates the secret only after confirmation", async () => {
    const calls = withHooks([hook()], (m, u) => (m === "post" && u === "/webhooks/w1/rotate-secret" ? { data: { ...hook(), secret: "whsec_second" } } : undefined))
    renderPage(<WebhooksPage />)
    await userEvent.click(await screen.findByRole("button", { name: /^Rotate secret of/ }))
    const dialog = screen.getByRole("dialog")
    expect(dialog).toHaveTextContent(/stops working at once/)
    expect(writes(calls)).toHaveLength(0)
    await userEvent.click(within(dialog).getByRole("button", { name: "Rotate secret" }))
    expect(await screen.findByLabelText("Signing secret")).toHaveValue("whsec_second")
  })

  it("reports a refused test event", async () => {
    withHooks([hook()], (m) => (m === "post" ? { status: 409, data: { message: "Turn the webhook on before testing it" } } : undefined))
    renderPage(<WebhooksPage />)
    await userEvent.click(await screen.findByRole("button", { name: "Send test event" }))
    expect(await screen.findByRole("alert")).toHaveTextContent("Turn the webhook on before testing it")
  })

  it("opens the history after a test and refreshes it until the delivery is finished", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    let d = delivery({ status: "PENDING", attempts: 0, responseStatus: null, error: null, lastAttemptAt: null, eventType: "webhook.test" })
    const calls = withHooks([hook()], (m, u) => {
      if (m === "post" && u === "/webhooks/w1/test") return { status: 201, data: d }
      if (u.startsWith("/webhooks/w1/deliveries")) return { data: { items: [d], total: 1, page: 1, pageSize: 10 } }
      return undefined
    })
    const reads = () => calls.filter((c) => c.url.startsWith("/webhooks/w1/deliveries")).length
    renderPage(<WebhooksPage />)
    await user.click(await screen.findByRole("button", { name: "Send test event" }))
    const history = await screen.findByRole("region", { name: "Delivery history" })
    expect(await within(history).findByText("Pending")).toBeInTheDocument()

    d = { ...d, status: "SUCCESS", attempts: 1, responseStatus: 200 }
    await act(() => vi.advanceTimersByTimeAsync(5500))
    expect(await within(history).findByText("Delivered")).toBeInTheDocument()
    const settled = reads()
    await act(() => vi.advanceTimersByTimeAsync(20_000))
    expect(reads()).toBe(settled)
  })

  it("shows errors and formatted payloads, resends and pages through the history", async () => {
    const calls = withHooks([hook()], (m, u) => {
      if (m === "post" && u === "/webhooks/w1/deliveries/d1/redeliver") return { status: 201, data: delivery({ id: "d2", status: "PENDING" }) }
      if (u.startsWith("/webhooks/w1/deliveries?")) return { data: { items: [delivery()], total: 11, page: 1, pageSize: 10 } }
      return undefined
    })
    renderPage(<WebhooksPage />)
    await userEvent.click(await screen.findByRole("button", { name: "Show deliveries" }))
    expect(await screen.findByText("The receiver answered with status 500")).toBeInTheDocument()
    expect(screen.getByText(/6 attempts, last response 500/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole("button", { name: /^Show payload/ }))
    expect(screen.getByLabelText("Payload").textContent).toBe('{\n  "id": "e1",\n  "data": {\n    "n": 1\n  }\n}')

    await userEvent.click(screen.getByRole("button", { name: "Next" }))
    expect(await screen.findByText("Page 2 of 2")).toBeInTheDocument()
    expect(calls.at(-1)?.url).toBe("/webhooks/w1/deliveries?page=2&pageSize=10")
    await userEvent.click(await screen.findByRole("button", { name: /^Resend/ }))
    expect(await screen.findByText("Queued again as a new delivery.")).toBeInTheDocument()
    expect(writes(calls)).toHaveLength(1)
  })

  it("offers a retry when the list cannot be loaded", async () => {
    let ok = false
    fakeApi(() => (ok ? { data: [hook()] } : { status: 500, data: { message: "Database is down" } }))
    renderPage(<WebhooksPage />)
    expect(await screen.findByRole("alert")).toHaveTextContent("Database is down")
    ok = true
    await userEvent.click(screen.getByRole("button", { name: "Try again" }))
    expect(await screen.findByText("https://example.com/hooks")).toBeInTheDocument()
  })
})
