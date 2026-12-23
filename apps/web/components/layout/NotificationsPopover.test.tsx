import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { focusManager } from "@tanstack/react-query"
import type { NotificationItem } from "@/lib/api"
import { fakeApi, makeAuth, renderPage, type Reply } from "@/test/pages"
import { NotificationsPopover } from "./NotificationsPopover"

let auth = makeAuth("STUDENT")
vi.mock("@/providers/AuthProvider", () => ({ useAuth: () => auth }))

const item = (id: string, over: Partial<NotificationItem> = {}): NotificationItem => ({
  id, workspaceId: "w1", userId: "u1", type: "GRADE", title: `Title ${id}`, message: `Message ${id}`,
  read: false, link: null, createdAt: new Date().toISOString(), ...over,
})

/** A small in-memory notifications API. `fail` makes every change answer 500. */
function server(rows: NotificationItem[], opts: { fail?: boolean } = {}) {
  let list = rows
  const calls = fakeApi((method, url): Reply | undefined => {
    if (method === "get" && url.startsWith("/notifications?")) {
      const q = new URLSearchParams(url.split("?")[1])
      const page = Number(q.get("page"))
      const size = Number(q.get("pageSize"))
      const shown = q.get("unread") ? list.filter((n) => !n.read) : list
      return { data: { items: shown.slice((page - 1) * size, page * size), total: shown.length, page, pageSize: size, unreadCount: list.filter((n) => !n.read).length } }
    }
    if (opts.fail) return { status: 500, data: { message: "Internal server error" } }
    const read = /^\/notifications\/(.+)\/read$/.exec(url)
    if (method === "patch" && read) list = list.map((n) => (n.id === read[1] ? { ...n, read: true } : n))
    else if (method === "patch" && url === "/notifications/mark-all-read") list = list.map((n) => ({ ...n, read: true }))
    else if (method === "delete" && url === "/notifications/clear-all") list = []
    else if (method === "delete") list = list.filter((n) => url !== `/notifications/${n.id}`)
    else return undefined
    return { data: { success: true } }
  })
  return calls
}
const gets = (calls: ReturnType<typeof fakeApi>) => calls.filter((c) => c.method === "get")

async function openPanel() {
  await userEvent.click(await screen.findByRole("button", { name: /^Notifications/ }))
  return screen.findByRole("dialog", { name: "Notifications" })
}

describe("notifications", () => {
  beforeEach(() => { auth = makeAuth("STUDENT") })
  afterEach(() => { vi.useRealTimers(); focusManager.setFocused(undefined) })

  it("shows learners their notifications and the server's unread count, not that of the first page", async () => {
    server(Array.from({ length: 45 }, (_, i) => item(`n${i}`)))
    renderPage(<NotificationsPopover />)
    expect(await screen.findByRole("button", { name: "Notifications, 45 unread" })).toBeInTheDocument()
    const panel = await openPanel()
    expect(within(panel).getAllByRole("listitem")).toHaveLength(20)
    await userEvent.click(within(panel).getByRole("button", { name: "Show more" }))
    await waitFor(() => expect(within(panel).getAllByRole("listitem")).toHaveLength(40))
    await userEvent.click(within(panel).getByRole("button", { name: "Show more" }))
    await waitFor(() => expect(within(panel).getAllByRole("listitem")).toHaveLength(45))
    expect(within(panel).queryByRole("button", { name: "Show more" })).not.toBeInTheDocument()
  })

  it("asks for nothing while signed out", async () => {
    auth = makeAuth(null)
    const calls = server([item("a")])
    renderPage(<NotificationsPopover />)
    await act(async () => { await Promise.resolve() })
    expect(calls).toHaveLength(0)
  })

  it("marks an item read when its link is followed and never leaves the site", async () => {
    const calls = server([
      item("ok", { link: "/community/f1" }),
      item("course", { type: "COURSE_CREATED", link: "/courses/c1" }),
      item("evil", { link: "https://evil.example/x" }),
      item("tab", { link: "/\t/evil.example" }),
      item("odd", { type: "SOMETHING_NEW" }),
    ])
    renderPage(<NotificationsPopover />)
    const panel = await openPanel()
    const links = await within(panel).findAllByRole("link")
    expect(links.map((l) => l.getAttribute("href"))).toEqual(["/community/f1", "/courses/c1/builder"])
    expect(within(panel).getByText("Title odd")).toBeInTheDocument()

    fireEvent.click(links[0]!)
    await waitFor(() => expect(calls.some((c) => c.method === "patch" && c.url === "/notifications/ok/read")).toBe(true))
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    expect(await screen.findByRole("button", { name: "Notifications, 4 unread" })).toBeInTheDocument()
  })

  it("restores the list and says so when a change fails", async () => {
    server([item("a"), item("b", { read: true })], { fail: true })
    renderPage(<NotificationsPopover />)
    const panel = await openPanel()
    await userEvent.click(await within(panel).findByRole("button", { name: "Mark as read: Title a" }))
    expect(await within(panel).findByRole("alert")).toHaveTextContent("Internal server error")
    expect(within(panel).getByRole("button", { name: "Mark as read: Title a" })).toBeInTheDocument()
    await userEvent.click(within(panel).getByRole("button", { name: "Delete: Title b" }))
    await waitFor(() => expect(within(panel).getByText("Title b")).toBeInTheDocument())
    expect(screen.getByRole("button", { name: "Notifications, 1 unread" })).toBeInTheDocument()
  })

  it("offers no way to mark an item unread, and filters unread items", async () => {
    server([item("a"), item("b", { read: true })])
    renderPage(<NotificationsPopover />)
    const panel = await openPanel()
    await within(panel).findByText("Title b")
    expect(within(panel).queryByRole("button", { name: /mark as unread/i })).not.toBeInTheDocument()
    await userEvent.click(within(panel).getByRole("button", { name: "Unread (1)" }))
    await waitFor(() => expect(within(panel).queryByText("Title b")).not.toBeInTheDocument())
    await userEvent.click(within(panel).getByRole("button", { name: "Mark all read" }))
    expect(await within(panel).findByText("No unread notifications")).toBeInTheDocument()
  })

  it("deletes a personal item at once but asks before removing a shared one for all staff", async () => {
    auth = makeAuth("INSTRUCTOR")
    const calls = server([item("mine"), item("shared", { userId: null })])
    renderPage(<NotificationsPopover />)
    const panel = await openPanel()
    await userEvent.click(await within(panel).findByRole("button", { name: "Delete: Title mine" }))
    await waitFor(() => expect(calls.some((c) => c.method === "delete" && c.url === "/notifications/mine")).toBe(true))

    await userEvent.click(within(panel).getByRole("button", { name: "Delete: Title shared" }))
    const confirm = await screen.findByRole("dialog", { name: "Delete this notification for all staff?" })
    expect(calls.some((c) => c.url === "/notifications/shared")).toBe(false)
    await userEvent.click(within(confirm).getByRole("button", { name: "Delete for all staff" }))
    await waitFor(() => expect(calls.some((c) => c.method === "delete" && c.url === "/notifications/shared")).toBe(true))
    expect(await screen.findByText("No notifications yet")).toBeInTheDocument()
  })

  it.each([["ADMIN", true], ["INSTRUCTOR", false], ["STUDENT", false]] as const)("clear all for %s: %s", async (role, allowed) => {
    auth = makeAuth(role)
    const calls = server([item("a")])
    renderPage(<NotificationsPopover />)
    const panel = await openPanel()
    await within(panel).findByText("Title a")
    const button = within(panel).queryByRole("button", { name: "Clear all" })
    expect(!!button).toBe(allowed)
    if (!button) return
    await userEvent.click(button)
    const confirm = await screen.findByRole("dialog", { name: "Clear all notifications?" })
    await userEvent.click(within(confirm).getByRole("button", { name: "Clear all" }))
    await waitFor(() => expect(calls.some((c) => c.method === "delete" && c.url === "/notifications/clear-all")).toBe(true))
  })

  it("shows an error with a retry when the first load fails", async () => {
    let up = false
    fakeApi(() => (up ? { data: { items: [item("a")], total: 1, unreadCount: 1 } } : { status: 500, data: { message: "Down" } }))
    renderPage(<NotificationsPopover />)
    const panel = await openPanel()
    expect(await within(panel).findByRole("alert")).toHaveTextContent("Down")
    up = true
    await userEvent.click(within(panel).getByRole("button", { name: "Try again" }))
    expect(await within(panel).findByText("Title a")).toBeInTheDocument()
  })

  it("closes with Escape and gives the focus back to the bell", async () => {
    server([])
    renderPage(<NotificationsPopover />)
    await openPanel()
    await userEvent.keyboard("{Escape}")
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Notifications" })).toHaveFocus()
  })

  it("polls every 15 s, pauses while the tab is hidden and refreshes on return", async () => {
    vi.useFakeTimers()
    const calls = server([item("a")])
    renderPage(<NotificationsPopover />)
    await act(() => vi.advanceTimersByTimeAsync(100))
    expect(gets(calls)).toHaveLength(1)
    await act(() => vi.advanceTimersByTimeAsync(15_000))
    expect(gets(calls)).toHaveLength(2)
    act(() => focusManager.setFocused(false))
    await act(() => vi.advanceTimersByTimeAsync(60_000))
    expect(gets(calls)).toHaveLength(2)
    await act(async () => { focusManager.setFocused(true); await vi.advanceTimersByTimeAsync(100) })
    expect(gets(calls)).toHaveLength(3)
  })
})
