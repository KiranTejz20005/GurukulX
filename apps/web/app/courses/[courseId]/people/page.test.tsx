import { describe, it, expect, vi, beforeEach } from "vitest"
import { screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { fakeApi, makeAuth, renderPage, type Router } from "@/test/pages"
import CoursePeoplePage from "./page"

const auth = makeAuth("INSTRUCTOR")
vi.mock("@/providers/AuthProvider", () => ({ useAuth: () => auth }))
vi.mock("next/navigation", () => ({ useParams: () => ({ courseId: "c1" }) }))

const person = (n: number) => ({ id: `e${n}`, userId: `u${n}`, progress: 20, enrolledAt: "2026-01-01", completedAt: null, user: { id: `u${n}`, name: `Person ${n}`, email: `p${n}@x.co` } })
let people = [person(1), person(2)]
let published = true

function serve(extra: Router = () => undefined) {
  return fakeApi((m, u, c) => {
    const own = extra(m, u, c)
    if (own) return own
    if (m === "get" && u === "/courses/c1") return { data: { id: "c1", title: "Go", published } }
    if (m === "get" && u === "/courses") return { data: [{ id: "c1", title: "Go", published }] }
    if (m === "get" && u.startsWith("/enrollments/courses/c1/roster")) {
      const page = Number(new URLSearchParams(u.split("?")[1]).get("page"))
      return { data: { items: people.slice((page - 1) * 100, page * 100), total: people.length, page, pageSize: 100 } }
    }
    if (m === "get" && u.startsWith("/audience/members")) {
      const q = new URLSearchParams(u.split("?")[1]).get("search") ?? ""
      const all = [{ id: "m8", role: "STUDENT", user: { id: "u8", name: "Zed", email: "zed@x.co" } }, { id: "m9", role: "STUDENT", user: { id: "u9", name: "Amy", email: "amy@x.co" } }]
      const items = all.filter((x) => x.user.email.includes(q))
      return { data: { items, total: items.length, page: 1, pageSize: 100 } }
    }
    return undefined
  })
}
const openEnroll = async () => { await waitFor(() => expect(screen.getByRole("button", { name: "Enroll members" })).toBeEnabled()); await userEvent.click(screen.getByRole("button", { name: "Enroll members" })) }

describe("course people", () => {
  beforeEach(() => { people = [person(1), person(2)]; published = true })

  it("pages through a long roster and searches all of it", async () => {
    people = Array.from({ length: 150 }, (_, i) => person(i + 1))
    const calls = serve()
    renderPage(<CoursePeoplePage />)
    expect(await screen.findByText("p1@x.co")).toBeInTheDocument()
    expect(screen.queryByText("p150@x.co")).not.toBeInTheDocument()
    expect(screen.getByText("150 learners enrolled in this course.")).toBeInTheDocument()
    await userEvent.type(screen.getByLabelText("Search learners"), "p150@")
    expect(await screen.findByText("p150@x.co")).toBeInTheDocument()
    expect(screen.queryByText("p1@x.co")).not.toBeInTheDocument()
    await userEvent.clear(screen.getByLabelText("Search learners"))
    await userEvent.click(screen.getByRole("button", { name: "Next" }))
    expect(await screen.findByText("p101@x.co")).toBeInTheDocument()
    expect(calls.some((c) => c.url.includes("roster?page=2&pageSize=100"))).toBe(true)
  })

  it("exports every learner, with formulas in names disarmed", async () => {
    people = Array.from({ length: 101 }, (_, i) => person(i + 1))
    people[100] = { ...person(101), user: { id: "u101", name: '=HYPERLINK("http://evil")', email: "p101@x.co" } }
    serve()
    let blob: Blob | undefined
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: (b: Blob) => { blob = b; return "blob:x" }, revokeObjectURL: () => undefined }))
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined)
    renderPage(<CoursePeoplePage />)
    await screen.findByText("p1@x.co")
    await userEvent.click(screen.getByRole("button", { name: "Export CSV" }))
    await waitFor(() => expect(click).toHaveBeenCalledTimes(1))
    const lines = (await blob!.text()).split("\n")
    expect(lines).toHaveLength(102)
    expect(lines[101]).toContain(`"'=HYPERLINK(""http://evil"")"`)
    click.mockRestore()
  })

  it("enrolls picked members and keeps the selection while searching", async () => {
    const calls = serve((m, u) => (m === "post" && u === "/enrollments/courses/c1/bulk" ? { data: { enrolled: 1, alreadyEnrolled: 1, notMembers: [] } } : undefined))
    renderPage(<CoursePeoplePage />)
    await openEnroll()
    const dialog = screen.getByRole("dialog")
    await userEvent.click(await within(dialog).findByRole("checkbox", { name: /Zed/ }))
    await userEvent.type(within(dialog).getByLabelText("Search members"), "amy")
    await waitFor(() => expect(within(dialog).queryByRole("checkbox", { name: /Zed/ })).not.toBeInTheDocument())
    await userEvent.click(await within(dialog).findByRole("checkbox", { name: /Amy/ }))
    await userEvent.click(within(dialog).getByRole("button", { name: "Enroll 2 people" }))
    expect(await screen.findByText("1 person enrolled. 1 person was already enrolled.")).toBeInTheDocument()
    expect(calls.find((c) => c.method === "post")?.body).toEqual({ userIds: ["u8", "u9"] })
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
  })

  it("reaches members beyond the first page and keeps the selection while paging", async () => {
    const all = Array.from({ length: 150 }, (_, i) => ({ id: `m${i + 1}`, role: "STUDENT", user: { id: `x${i + 1}`, name: `Member ${i + 1}`, email: `m${i + 1}@x.co` } }))
    const calls = serve((m, u) => {
      if (m === "post" && u === "/enrollments/courses/c1/bulk") return { data: { enrolled: 51, alreadyEnrolled: 0, notMembers: [] } }
      if (m !== "get" || !u.startsWith("/audience/members")) return undefined
      const page = Number(new URLSearchParams(u.split("?")[1]).get("page") ?? 1)
      return { data: { items: all.slice((page - 1) * 100, page * 100), total: all.length, page, pageSize: 100 } }
    })
    renderPage(<CoursePeoplePage />)
    await openEnroll()
    const dialog = within(screen.getByRole("dialog"))
    await userEvent.click(await dialog.findByRole("checkbox", { name: /m1@x\.co/ }))
    expect(dialog.getByRole("navigation", { name: "Pagination" })).toHaveTextContent("Page 1 of 2 (150 members)")
    await userEvent.click(dialog.getByRole("button", { name: "Next" }))
    await dialog.findByText("m150@x.co")
    await userEvent.click(dialog.getByRole("button", { name: "Select all shown" }))
    expect(dialog.getByText("51 selected")).toBeInTheDocument()
    await userEvent.click(dialog.getByRole("button", { name: "Previous" }))
    expect(await dialog.findByRole("checkbox", { name: /m1@x\.co/ })).toBeChecked()
    await userEvent.click(dialog.getByRole("button", { name: "Enroll 51 people" }))
    expect(await screen.findByText("51 people enrolled.")).toBeInTheDocument()
    expect(calls.filter((c) => c.method === "post").map((c) => c.body)).toEqual([{ userIds: ["x1", ...all.slice(100).map((x) => x.user.id)] }])
  })

  it("offers to invite addresses that are not members, with this course chosen", async () => {
    const calls = serve((m, u) => {
      if (m === "post" && u === "/enrollments/courses/c1/bulk") return { data: { enrolled: 1, alreadyEnrolled: 0, notMembers: ["new@x.co"] } }
      if (m === "post" && u === "/audience/invite/bulk") return { status: 202, data: { queued: 1, alreadyMembers: [] } }
      return undefined
    })
    renderPage(<CoursePeoplePage />)
    await openEnroll()
    await userEvent.click(screen.getByRole("button", { name: "Paste emails" }))
    await userEvent.type(screen.getByLabelText("Email addresses"), "zed@x.co, NEW@x.co")
    await userEvent.click(screen.getByRole("button", { name: "Enroll 2 people" }))
    await userEvent.click(await screen.findByRole("button", { name: "Invite this person" }))
    expect(screen.getByLabelText("Email addresses")).toHaveValue("new@x.co")
    expect(await screen.findByRole("checkbox", { name: "Go" })).toBeChecked()
    await userEvent.click(screen.getByRole("button", { name: "Invite 1 person" }))
    expect(await screen.findByText(/1 invitation queued/)).toBeInTheDocument()
    expect(calls.filter((c) => c.method === "post").map((c) => c.body)).toEqual([{ emails: ["zed@x.co", "new@x.co"] }, { emails: ["new@x.co"], role: "STUDENT", courseIds: ["c1"] }])
  })

  it("sends at most 200 people per request and keeps the unsent ones after a failure", async () => {
    let n = 0
    const calls = serve((m, u) => {
      if (m !== "post" || u !== "/enrollments/courses/c1/bulk") return undefined
      n++
      return n === 2 ? { status: 503, data: { message: "Try later" } } : { data: { enrolled: n === 1 ? 200 : 50, alreadyEnrolled: 0, notMembers: [] } }
    })
    renderPage(<CoursePeoplePage />)
    await openEnroll()
    await userEvent.click(screen.getByRole("button", { name: "Paste emails" }))
    await userEvent.click(screen.getByLabelText("Email addresses"))
    await userEvent.paste(Array.from({ length: 250 }, (_, i) => `a${i}@x.co`).join("\n"))
    await userEvent.click(screen.getByRole("button", { name: "Enroll 250 people" }))
    expect(await screen.findByRole("alert")).toHaveTextContent("Try later")
    expect(screen.getByText(/200 people enrolled before the error/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole("button", { name: "Enroll 50 people" }))
    expect(await screen.findByText("250 people enrolled.")).toBeInTheDocument()
    expect(calls.filter((c) => c.method === "post").map((c) => (c.body as { emails: string[] }).emails.length)).toEqual([200, 50, 50])
  })

  it("removes a learner after saying what is kept", async () => {
    const calls = serve((m, u) => { if (m === "delete" && u === "/enrollments/courses/c1/roster/u1") { people = [person(2)]; return { data: { success: true } } } return undefined })
    renderPage(<CoursePeoplePage />)
    await userEvent.click(await screen.findByRole("button", { name: "Remove Person 1 from this course" }))
    const dialog = screen.getByRole("dialog")
    expect(dialog).toHaveTextContent(/Completed lessons and certificates are kept/)
    expect(calls.some((c) => c.method === "delete")).toBe(false)
    await userEvent.click(within(dialog).getByRole("button", { name: "Remove from course" }))
    expect(await screen.findByText("Person 1 was removed from this course.")).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByText("p1@x.co")).not.toBeInTheDocument())
  })

  it("still resets progress", async () => {
    const calls = serve((m, u) => (m === "post" && u === "/audience/reset-progress" ? { data: {} } : undefined))
    renderPage(<CoursePeoplePage />)
    await userEvent.click(await screen.findByRole("button", { name: "Reset progress of Person 2" }))
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Reset progress" }))
    expect(await screen.findByText("Progress of Person 2 was reset.")).toBeInTheDocument()
    expect(calls.find((c) => c.method === "post")?.body).toEqual({ courseId: "c1", userId: "u2" })
  })

  it("explains that a draft course cannot take people", async () => {
    published = false
    serve()
    renderPage(<CoursePeoplePage />)
    expect(await screen.findByText(/This course is a draft/)).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Enroll members" })).toBeDisabled()
  })
})
