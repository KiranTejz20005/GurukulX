import { describe, it, expect, vi, beforeEach } from "vitest"
import { screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { AxiosResponse, InternalAxiosRequestConfig } from "axios"
import { apiClient } from "@/lib/http"
import { fakeApi, makeAuth, renderPage, type Reply } from "@/test/pages"
import AudiencePage from "./page"

let auth = makeAuth("ADMIN")
vi.mock("@/providers/AuthProvider", () => ({ useAuth: () => auth }))

const members = { items: [{ id: "wm1", role: "STUDENT", joinedAt: "2026-01-01", user: { id: "u2", name: "Stu", email: "stu@x.co" } }], total: 1, page: 1, pageSize: 100 }
const invite = { id: "i1", email: "new@x.co", role: "STUDENT", status: "PENDING", expiresAt: "2026-12-30" }

function routes(inviteReply: unknown) {
  return fakeApi((m, u) => {
    if (m === "get" && u.startsWith("/audience/members")) return { data: members }
    if (m === "get" && u.startsWith("/audience/invites")) return { data: { items: [invite], total: 1, page: 1, pageSize: 100 } }
    if (m === "post" && u === "/audience/invite") return { status: 201, data: inviteReply }
    if (m === "post" && u === "/audience/invites/i1/resend") return { data: { invite, emailSent: true } }
    return undefined
  })
}

describe("audience", () => {
  beforeEach(() => { auth = makeAuth("ADMIN") })

  it("invites someone and reports a failed email with a resend option", async () => {
    const calls = routes({ invite, emailSent: false, emailError: "SMTP not configured" })
    renderPage(<AudiencePage />)
    await screen.findByText("stu@x.co")
    await userEvent.click(screen.getByRole("button", { name: /invite people/i }))
    await userEvent.type(await screen.findByLabelText("Email address"), "new@x.co")
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: /send invitation/i }))
    await waitFor(() => expect(calls.find((c) => c.url === "/audience/invite")?.body).toEqual({ email: "new@x.co", role: "STUDENT" }))
    const banner = await screen.findByRole("status")
    expect(banner).toHaveTextContent(/email was not delivered: SMTP not configured/)
    await userEvent.click(within(banner).getByRole("button", { name: /resend email/i }))
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent(/emailed to new@x\.co/))
  })

  it("only lets admins change roles and remove members", async () => {
    routes(undefined)
    const { unmount } = renderPage(<AudiencePage />)
    expect(await screen.findByLabelText("Role of stu@x.co")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Remove stu@x.co" })).toBeInTheDocument()
    unmount()
    auth = makeAuth("INSTRUCTOR")
    renderPage(<AudiencePage />)
    await screen.findByText("stu@x.co")
    expect(screen.queryByLabelText("Role of stu@x.co")).not.toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Remove stu@x.co" })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole("button", { name: /invite people/i }))
    expect(within(screen.getByRole("dialog")).queryByRole("option", { name: "admin" })).not.toBeInTheDocument()
  })
})

describe("bulk invitations", () => {
  beforeEach(() => { auth = makeAuth("ADMIN") })
  const courses = [{ id: "c1", title: "Go", published: true }, { id: "c2", title: "Rust", published: false }]
  function serve(reply: (body: { emails: string[] }) => Reply, over: Record<string, Reply> = {}) {
    return fakeApi((m, u, c) => {
      const special = over[`${m} ${u}`]
      if (special) return special
      if (m === "get" && u.startsWith("/audience/members")) return { data: members }
      if (m === "get" && u.startsWith("/audience/invites")) return { data: { items: [invite], total: 1, page: 1, pageSize: 100 } }
      if (m === "get" && u === "/courses") return { data: courses }
      if (m === "post" && u === "/audience/invite/bulk") return reply(JSON.parse(String(c.data)) as { emails: string[] })
      return undefined
    })
  }
  const open = async () => { renderPage(<AudiencePage />); await userEvent.click(await screen.findByRole("button", { name: "Invite many" })) }
  const sent = (calls: ReturnType<typeof fakeApi>) => calls.filter((c) => c.url === "/audience/invite/bulk").map((c) => c.body)

  it("reads a CSV file, shows what is wrong before sending, and queues the rest", async () => {
    const calls = serve((b) => ({ status: 202, data: { queued: b.emails.length, alreadyMembers: [] } }))
    await open()
    const button = screen.getByRole("button", { name: "Invite people" })
    expect(button).toBeDisabled()
    await userEvent.upload(screen.getByLabelText("CSV file"), new File(['\uFEFFName;Email\r\n"Lovelace; Ada";ADA@x.co\r\nBob;bob@x\r\nAda;ada@x.co\r\nEve;\r\n'], "people.csv", { type: "text/csv" }))
    expect(await screen.findByText("Added 3 entries from people.csv. 1 row had no email address.")).toBeInTheDocument()
    expect(screen.getByText("1 valid address, 1 duplicate removed.")).toBeInTheDocument()
    expect(screen.getByText("bob@x")).toBeInTheDocument()
    expect(sent(calls)).toEqual([])
    await userEvent.selectOptions(screen.getByLabelText("Role"), "INSTRUCTOR")
    await userEvent.click(await screen.findByRole("checkbox", { name: "Go" }))
    await userEvent.click(screen.getByRole("button", { name: "Invite 1 person" }))
    expect(await screen.findByText(/1 invitation queued\. The emails are sent in the background\./)).toBeInTheDocument()
    expect(sent(calls)).toEqual([{ emails: ["ada@x.co"], role: "INSTRUCTOR", courseIds: ["c1"] }])
  })

  it("splits into requests of 200 and never repeats the ones that were queued", async () => {
    let n = 0
    const calls = serve((b) => (++n === 2 ? { status: 500, data: { message: "Queue is down" } } : { status: 202, data: { queued: b.emails.length, alreadyMembers: [] } }))
    await open()
    await userEvent.click(screen.getByLabelText("Email addresses"))
    await userEvent.paste(Array.from({ length: 201 }, (_, i) => `p${i}@x.co`).join(","))
    await userEvent.click(screen.getByRole("button", { name: "Invite 201 people" }))
    expect(await screen.findByRole("alert")).toHaveTextContent("Queue is down")
    expect(screen.getByLabelText("Email addresses")).toHaveValue("p200@x.co")
    await userEvent.click(screen.getByRole("button", { name: "Invite 1 person" }))
    expect(await screen.findByText(/201 invitations queued/)).toBeInTheDocument()
    expect(sent(calls).map((b) => (b as { emails: string[] }).emails.length)).toEqual([200, 1, 1])
    expect(sent(calls)[0]).toEqual({ emails: expect.any(Array), role: "STUDENT" })
  })

  it("blocks more addresses than fit in one go", async () => {
    serve(() => ({ data: {} }))
    await open()
    await userEvent.click(screen.getByLabelText("Email addresses"))
    await userEvent.paste(Array.from({ length: 2001 }, (_, i) => `p${i}@x.co`).join("\n"))
    expect(screen.getByText(/At most 2000 people can be added at once/)).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Invite 2001 people" })).toBeDisabled()
  })

  it("links to the account page when the inviter's own email is not confirmed", async () => {
    serve(() => ({ status: 403, data: { message: "Confirm your email address before inviting other people" } }))
    await open()
    await userEvent.type(screen.getByLabelText("Email addresses"), "a@x.co")
    await userEvent.click(screen.getByRole("button", { name: "Invite 1 person" }))
    expect(await screen.findByRole("alert")).toHaveTextContent("Confirm your email address")
    expect(screen.getByRole("link", { name: "Go to your account" })).toHaveAttribute("href", "/account")
    expect(screen.getByLabelText("Email addresses")).toHaveValue("a@x.co")
  })

  it("enrolls people who were members already in the chosen courses on request, skipping drafts", async () => {
    const calls = serve(() => ({ status: 202, data: { queued: 0, alreadyMembers: ["stu@x.co"] } }), { "post /enrollments/courses/c1/bulk": { data: { enrolled: 1, alreadyEnrolled: 0, notMembers: [] } } })
    await open()
    await userEvent.type(screen.getByLabelText("Email addresses"), "stu@x.co")
    await userEvent.click(await screen.findByRole("checkbox", { name: "Go" }))
    await userEvent.click(screen.getByRole("checkbox", { name: "Rust (draft)" }))
    await userEvent.click(screen.getByRole("button", { name: "Invite 1 person" }))
    await userEvent.click(await screen.findByRole("button", { name: "Enroll existing members in the chosen courses" }))
    expect(await screen.findByText("1 enrollment added for existing members. 1 draft course skipped.")).toBeInTheDocument()
    expect(calls.filter((c) => c.url.startsWith("/enrollments")).map((c) => [c.url, c.body])).toEqual([["/enrollments/courses/c1/bulk", { emails: ["stu@x.co"] }]])
  })

  it("lets instructors invite students only and manage student invitations only", async () => {
    auth = makeAuth("INSTRUCTOR")
    serve(() => ({ data: {} }), { "get /audience/invites?pageSize=100": { data: { items: [invite, { ...invite, id: "i2", email: "boss@x.co", role: "ADMIN" }], total: 2 } } })
    await open()
    expect(within(screen.getByLabelText("Role")).getAllByRole("option").map((o) => o.textContent)).toEqual(["student"])
    await userEvent.keyboard("{Escape}")
    await userEvent.click(screen.getByRole("tab", { name: /pending invitations/i }))
    expect(await screen.findByRole("button", { name: "Revoke invitation for new@x.co" })).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Revoke invitation for boss@x.co" })).not.toBeInTheDocument()
  })

})

describe("audience paging", () => {
  beforeEach(() => { auth = makeAuth("ADMIN") })
  const person = (n: number, role = "STUDENT") => ({ id: `wm${n}`, role, joinedAt: "2026-01-01", user: { id: `p${n}`, name: `Person ${n}`, email: `p${n}@x.co` } })

  /** Pages like the API: `search` and `role` filter, `page` and `pageSize` cut. */
  function servePages(memberCount: number, inviteCount = 0) {
    let people = Array.from({ length: memberCount }, (_, i) => person(i + 1, i < 150 ? "STUDENT" : "INSTRUCTOR"))
    let pending = Array.from({ length: inviteCount }, (_, i) => ({ ...invite, id: `i${i + 1}`, email: `new${i + 1}@x.co` }))
    const cut = <T,>(rows: T[], q: URLSearchParams) => {
      const page = Number(q.get("page") ?? 1), size = Number(q.get("pageSize"))
      return { data: { items: rows.slice((page - 1) * size, page * size), total: rows.length, page, pageSize: size } }
    }
    return fakeApi((m, u) => {
      const [path = "", query] = u.split("?")
      const q = new URLSearchParams(query)
      if (m === "get" && path === "/audience/members") return cut(people.filter((p) => p.user.email.includes(q.get("search") ?? "") && (!q.get("role") || p.role === q.get("role"))), q)
      if (m === "get" && path === "/audience/invites") return cut(pending, q)
      if (m === "delete" && path.startsWith("/audience/members/")) { people = people.filter((p) => !path.endsWith(`/${p.user.id}`)); return { data: {} } }
      if (m === "delete" && path.startsWith("/audience/invites/")) { pending = pending.filter((p) => !path.endsWith(`/${p.id}`)); return { data: {} } }
      if (m === "post" && path === "/audience/invite") { const made = { ...invite, id: "i0", email: "latest@x.co" }; pending = [made, ...pending]; return { status: 201, data: { invite: made, emailSent: true } } }
      return undefined
    })
  }
  const next = () => userEvent.click(screen.getByRole("button", { name: "Next" }))

  it("pages through the members and keeps the rows on screen while a page loads", async () => {
    servePages(250)
    const answer = apiClient.defaults.adapter as (c: InternalAxiosRequestConfig) => Promise<AxiosResponse>
    let release = () => {}
    const gate = new Promise<void>((resolve) => { release = resolve })
    apiClient.defaults.adapter = async (c: InternalAxiosRequestConfig) => { if (c.url?.includes("page=2")) await gate; return answer(c) }
    renderPage(<AudiencePage />)
    expect(await screen.findByText("p1@x.co")).toBeInTheDocument()
    expect(screen.getByRole("tab", { name: "Members (250)" })).toBeInTheDocument()
    expect(screen.getByRole("navigation", { name: "Pagination" })).toHaveTextContent("Page 1 of 3 (250 members)")
    expect(screen.getByRole("button", { name: "Previous" })).toBeDisabled()
    await next()
    expect(screen.getByText("Page 2 of 3")).toBeInTheDocument()
    expect(screen.getByText("p1@x.co")).toBeInTheDocument()
    release()
    expect(await screen.findByText("p101@x.co")).toBeInTheDocument()
    expect(screen.queryByText("p1@x.co")).not.toBeInTheDocument()
    await next()
    expect(await screen.findByText("p250@x.co")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Next" })).toBeDisabled()
    await userEvent.click(screen.getByRole("button", { name: "Previous" }))
    expect(await screen.findByText("p101@x.co")).toBeInTheDocument()
  })

  it("starts at page 1 again when the role or the search changes", async () => {
    const calls = servePages(250)
    renderPage(<AudiencePage />)
    await screen.findByText("p1@x.co")
    await next()
    await screen.findByText("p101@x.co")
    await userEvent.selectOptions(screen.getByLabelText("Filter by role"), "STUDENT")
    expect(await screen.findByText("Page 1 of 2")).toBeInTheDocument()
    expect(await screen.findByText("p1@x.co")).toBeInTheDocument()
    await next()
    await screen.findByText("p101@x.co")
    await userEvent.type(screen.getByLabelText("Search members"), "p7@")
    expect(await screen.findByText("p7@x.co")).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByText("p101@x.co")).not.toBeInTheDocument())
    expect(screen.queryByRole("navigation", { name: "Pagination" })).not.toBeInTheDocument()
    await userEvent.clear(screen.getByLabelText("Search members"))
    expect(await screen.findByText("Page 1 of 2")).toBeInTheDocument()
    expect(calls.filter((c) => /search=|role=/.test(c.url) && c.url.includes("page=2")).map((c) => c.url)).toEqual(["/audience/members?role=STUDENT&page=2&pageSize=100"])
  })

  it("steps back when the last member of the last page is removed", async () => {
    servePages(101)
    renderPage(<AudiencePage />)
    await screen.findByText("p1@x.co")
    await next()
    await userEvent.click(await screen.findByRole("button", { name: "Remove p101@x.co" }))
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Remove" }))
    expect(await screen.findByText("p1@x.co")).toBeInTheDocument()
    expect(await screen.findByRole("tab", { name: "Members (100)" })).toBeInTheDocument()
    expect(screen.queryByText("No members found")).not.toBeInTheDocument()
    expect(screen.queryByRole("navigation", { name: "Pagination" })).not.toBeInTheDocument()
  })

  it("pages through pending invitations, steps back after a revoke and shows a new one first", async () => {
    servePages(1, 201)
    renderPage(<AudiencePage />)
    await userEvent.click(await screen.findByRole("tab", { name: "Pending invitations (201)" }))
    expect(screen.getByRole("navigation", { name: "Pagination" })).toHaveTextContent("Page 1 of 3 (201 invitations)")
    await next()
    await screen.findByText("new101@x.co")
    await next()
    await userEvent.click(await screen.findByRole("button", { name: "Revoke invitation for new201@x.co" }))
    expect(await screen.findByText("Page 2 of 2")).toBeInTheDocument()
    expect(await screen.findByText("new101@x.co")).toBeInTheDocument()
    await userEvent.click(screen.getByRole("button", { name: "Invite people" }))
    await userEvent.type(await screen.findByLabelText("Email address"), "latest@x.co")
    await userEvent.click(screen.getByRole("button", { name: "Send invitation" }))
    expect(await screen.findByText("latest@x.co")).toBeInTheDocument()
    expect(screen.getByText("Page 1 of 3")).toBeInTheDocument()
  })
})
