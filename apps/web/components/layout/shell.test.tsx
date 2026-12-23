import { describe, it, expect, vi, beforeEach } from "vitest"
import { fireEvent, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { fakeApi, makeAuth, renderPage } from "@/test/pages"
import { SidebarProvider } from "@/components/ui/sidebar"
import { Topbar } from "./Topbar"
import { WhatsNewDialog } from "./WhatsNewDialog"
import { FeedbackDialog } from "./FeedbackDialog"

let auth = makeAuth("STUDENT")
vi.mock("@/providers/AuthProvider", () => ({ useAuth: () => auth }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }), usePathname: () => "/learn" }))

beforeEach(() => {
  window.matchMedia = ((media: string) => ({ media, matches: false, addEventListener: () => undefined, removeEventListener: () => undefined })) as unknown as typeof window.matchMedia
})

describe("top bar", () => {
  function show(role: "STUDENT" | "ADMIN") {
    auth = makeAuth(role)
    const calls = fakeApi((_m, url) => (url.startsWith("/notifications") ? { data: { items: [], total: 0, unreadCount: 2 } } : { data: { percentage: 40 } }))
    renderPage(<SidebarProvider><input aria-label="Field" /><Topbar /></SidebarProvider>)
    return calls
  }

  it("gives learners the bell, search and academy link but asks for no staff data", async () => {
    const calls = show("STUDENT")
    expect(await screen.findByRole("button", { name: "Notifications, 2 unread" })).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Open academy in a new tab" })).toHaveAttribute("href", "/acme")
    expect(calls.some((c) => c.url.includes("setup-progress"))).toBe(false)
  })

  it('opens search with "/" except while typing', async () => {
    show("ADMIN")
    const field = screen.getByLabelText("Field")
    await userEvent.type(field, "a/b")
    expect(field).toHaveValue("a/b")
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    fireEvent.keyDown(document.body, { key: "/" })
    expect(await screen.findByRole("dialog", { name: "Search pages and actions" })).toBeInTheDocument()
  })
})

describe("what's new", () => {
  it("links only to pages the role can open", () => {
    auth = makeAuth("STUDENT")
    render(<WhatsNewDialog open onOpenChange={() => undefined} />)
    expect(screen.getAllByRole("link").map((l) => l.getAttribute("href"))).toEqual(["/account", "/certificates"])
  })
})

describe("feedback", () => {
  it("does not claim that anything was sent", async () => {
    render(<FeedbackDialog open onOpenChange={() => undefined} />)
    expect(screen.getByRole("button", { name: "Open email app" })).toBeDisabled()
    await userEvent.type(screen.getByLabelText("Your feedback"), "Hello")
    await userEvent.click(screen.getByRole("button", { name: "Open email app" }))
    expect(screen.getByRole("status")).toHaveTextContent("If your email app did not open")
    expect(document.body.textContent).not.toMatch(/thank you/i)
  })
})
