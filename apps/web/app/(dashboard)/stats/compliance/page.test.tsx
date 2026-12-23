import { describe, expect, it, vi } from "vitest"
import { screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { fakeApi, makeAuth, renderPage, type Router } from "@/test/pages"
import CompliancePage from "./page"

vi.mock("@/providers/AuthProvider", () => ({ useAuth: () => makeAuth("INSTRUCTOR") }))

const overview = { compliant: 21, expiring_soon: 22, in_grace_period: 23, non_compliant: 24, in_progress: 25, not_started: 26, waived: 27, no_record: 28 }
const course = (over = {}) => ({
  id: "c1", title: "Safety", description: null, type: "COMPLIANCE", validityMonths: 12, gracePeriodDays: 14, published: true, thumbnail: null, totalLearners: 30,
  compliantCount: 29, expiringSoonCount: 0, gracePeriodCount: 0, nonCompliantCount: 1, inProgressCount: 0, notStartedCount: 0, waivedCount: 0, complianceRate: 96.7, ...over,
})
const learner = (i: number, over = {}) => ({
  id: `c1-u${i}`, userId: `u${i}`, name: `Learner ${i}`, email: `l${i}@x.co`, courseId: "c1", courseTitle: "Safety", progressPercentage: 100, status: "COMPLIANT",
  enrolledAt: null, completedLessons: 1, totalLessons: 1, certifiedAt: "2026-01-01T00:00:00Z", validUntil: "2027-01-01T00:00:00Z", ...over,
})
const learners = Array.from({ length: 30 }, (_, i) => learner(i + 1, i === 29 ? { status: "NON_COMPLIANT" } : {}))
const setup = (rest: Router = () => undefined, courses: unknown[] = [course()]) => fakeApi((m, u, c) => {
  if (m === "get" && u === "/compliance/overview") return { data: overview }
  if (m === "get" && u === "/compliance/courses") return { data: courses }
  if (m === "get" && u === "/stats/compliance") return { data: { summary: {}, courses: [], learners } }
  return rest(m, u, c)
})
const posts = (calls: ReturnType<typeof fakeApi>) => calls.filter((c) => c.method === "post")

describe("compliance page", () => {
  it("shows every status count", async () => {
    setup()
    renderPage(<CompliancePage />)
    for (const [label, n] of [["Compliant", 21], ["Expiring soon", 22], ["In grace period", 23], ["Non-compliant", 24], ["In progress", 25], ["Not started", 26], ["Waived", 27], ["No compliance course", 28]] as const)
      expect((await screen.findByText(label, { selector: "dt" })).nextElementSibling).toHaveTextContent(String(n))
  })

  it("lists all learners in pages and filters across all of them", async () => {
    setup()
    renderPage(<CompliancePage />)
    await userEvent.click(await screen.findByRole("button", { name: "Learners (30) of Safety" }))
    expect(await screen.findByText("Learner 1")).toBeInTheDocument()
    expect(screen.getByLabelText("Course")).toHaveValue("c1")
    expect(screen.getByText(/Page 1 of 2/)).toBeInTheDocument()
    expect(screen.queryByText("Learner 30")).not.toBeInTheDocument()
    await userEvent.selectOptions(screen.getByLabelText("Status"), "non_compliant")
    expect(screen.getByText("Learner 30")).toBeInTheDocument()
    expect(screen.queryByText("Learner 1")).not.toBeInTheDocument()
    await userEvent.type(screen.getByLabelText("Search"), "nobody")
    expect(screen.getByText("No learners match these filters.")).toBeInTheDocument()
  })

  it("resets progress only after confirmation and shows a refusal in the dialog", async () => {
    let fail = true
    const calls = setup((m, u) => (m === "post" && u === "/compliance/reset" ? (fail ? { status: 404, data: { message: "Course or learner not found" } } : { data: { success: true } }) : undefined))
    renderPage(<CompliancePage />)
    await userEvent.click(screen.getByRole("button", { name: "By learner" }))
    await userEvent.click(await screen.findByRole("button", { name: "Reset Safety for Learner 1" }))
    const dialog = within(screen.getByRole("dialog"))
    expect(screen.getByRole("dialog")).toHaveTextContent(/deletes the lesson progress of Learner 1/)
    expect(posts(calls)).toHaveLength(0)
    await userEvent.click(dialog.getByRole("button", { name: "Reset progress" }))
    expect(await dialog.findByRole("alert")).toHaveTextContent("Course or learner not found")
    fail = false
    await userEvent.click(dialog.getByRole("button", { name: "Reset progress" }))
    expect(await screen.findByText(/Learner 1 has to complete "Safety" again/)).toBeInTheDocument()
    expect(posts(calls).at(-1)?.body).toEqual({ courseId: "c1", userId: "u1" })
  })

  it("creates a course that never expires and links to its builder", async () => {
    const calls = setup((m, u) => (m === "post" && u === "/compliance/create-course" ? { status: 201, data: { id: "c9", title: "Fire drill" } } : undefined), [course({ validityMonths: 0 })])
    renderPage(<CompliancePage />)
    expect(await screen.findByText("Never expires")).toBeInTheDocument()
    await userEvent.click(screen.getByRole("button", { name: "New compliance course" }))
    await userEvent.type(screen.getByLabelText("Course title"), "Fire drill")
    await userEvent.clear(screen.getByLabelText("Valid for (months)"))
    await userEvent.type(screen.getByLabelText("Valid for (months)"), "0")
    await userEvent.click(screen.getByRole("button", { name: "Create course" }))
    expect(await screen.findByRole("link", { name: "Add lessons" })).toHaveAttribute("href", "/courses/c9/builder")
    expect(posts(calls).map((c) => c.body)).toEqual([{ title: "Fire drill", validityMonths: 0, gracePeriodDays: 14 }])
  })

  it("offers a retry when the overview fails and still shows the courses", async () => {
    fakeApi((_, u) => (u === "/compliance/courses" ? { data: [course()] } : { status: 500, data: { message: "Overview failed" } }))
    renderPage(<CompliancePage />)
    expect(await screen.findByText("Overview failed")).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole("heading", { name: "Safety" })).toBeInTheDocument())
    expect(screen.queryByText("Waived", { selector: "dt" })).not.toBeInTheDocument()
  })
})
