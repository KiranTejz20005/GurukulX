import { describe, it, expect, vi, beforeEach } from "vitest"
import { screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { fakeApi, makeAuth, renderPage } from "@/test/pages"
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
