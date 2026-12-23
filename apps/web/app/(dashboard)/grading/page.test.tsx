import * as React from "react"
import { describe, it, expect, vi, beforeEach } from "vitest"
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { fakeApi, makeAuth, renderPage, type Reply } from "@/test/pages"
import type { SubmissionRow } from "@/lib/api"
import GradingPage from "./page"

let auth = makeAuth("INSTRUCTOR")
vi.mock("@/providers/AuthProvider", () => ({ useAuth: () => auth }))

// A small stand-in for the router: replace() updates the search params the page reads.
let search = ""
const listeners = new Set<() => void>()
const router = { replace: (url: string) => { search = url.split("?")[1] ?? ""; listeners.forEach((l) => l()) } }
vi.mock("next/navigation", () => ({
  useRouter: () => router,
  usePathname: () => "/grading",
  useSearchParams: () => {
    const value = React.useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l) }, () => search)
    return React.useMemo(() => new URLSearchParams(value), [value])
  },
}))

const row = (n: number, over: Partial<SubmissionRow> = {}): SubmissionRow => ({
  id: `s${n}`, content: `Answer ${n}`, grade: null, feedback: null, submittedAt: "2026-05-02T10:00:00Z", gradedAt: null, gradedBy: null,
  user: { id: `u${n}`, name: `Learner ${n}`, email: `l${n}@x.co` }, late: false,
  assignment: { id: "a1", prompt: "Write **an essay**", dueDate: null }, lesson: { id: "le1", title: "Essay" }, course: { id: "c1", title: "Writing" }, ...over,
})

function serve(rows: SubmissionRow[], onGrade?: () => Reply | undefined) {
  return fakeApi((m, u, config) => {
    if (m === "get" && u === "/courses") return { data: [{ id: "c1", title: "Writing", published: true }] }
    if (m === "get" && u.startsWith("/enrollments/submissions")) {
      const q = new URLSearchParams(u.split("?")[1])
      const list = rows.filter((r) => q.get("status") === "all" || (q.get("status") === "graded") === (r.grade !== null))
      const page = Number(q.get("page")), size = Number(q.get("pageSize"))
      return { data: { items: list.slice((page - 1) * size, page * size), total: list.length, page, pageSize: size } }
    }
    const id = /^\/enrollments\/submissions\/(.+)\/grade$/.exec(u)?.[1]
    if (m === "patch" && id) {
      const failure = onGrade?.()
      if (failure) return failure
      const body = JSON.parse(String(config.data)) as { grade: number; feedback?: string }
      const at = rows.findIndex((r) => r.id === id)
      rows[at] = { ...rows[at]!, grade: body.grade, feedback: body.feedback ?? rows[at]!.feedback }
      return { data: rows[at] }
    }
    return undefined
  })
}
const listUrls = (calls: ReturnType<typeof fakeApi>) => calls.filter((c) => c.url.startsWith("/enrollments/submissions?")).map((c) => c.url)
const heading = () => screen.getByRole("heading", { level: 2 })

describe("grading page", () => {
  beforeEach(() => { auth = makeAuth("INSTRUCTOR"); search = "" })

  it("is not available to learners and asks the API for nothing", async () => {
    auth = makeAuth("STUDENT")
    const calls = serve([row(1)])
    renderPage(<GradingPage />)
    expect(await screen.findByText(/do not have access/i)).toBeInTheDocument()
    expect(calls).toHaveLength(0)
  })

  it("opens the ungraded queue of the course in the link", async () => {
    search = "courseId=c1"
    const calls = serve([row(1)])
    renderPage(<GradingPage />)
    expect(await screen.findByRole("heading", { name: "Learner 1: Essay" })).toBeInTheDocument()
    expect(listUrls(calls)).toEqual(["/enrollments/submissions?status=ungraded&courseId=c1&page=1&pageSize=20"])
    await waitFor(() => expect(screen.getByLabelText("Course")).toHaveValue("c1"))
  })

  it("keeps filters in the URL and falls back to ungraded for unknown values", async () => {
    search = "status=nonsense&page=-3"
    const calls = serve([row(1), row(2, { grade: 70 })])
    renderPage(<GradingPage />)
    await screen.findByRole("heading", { name: "Learner 1: Essay" })
    expect(listUrls(calls)[0]).toContain("status=ungraded&page=1")
    await userEvent.click(screen.getByRole("button", { name: "Graded" }))
    expect(await screen.findByRole("heading", { name: "Learner 2: Essay" })).toBeInTheDocument()
    expect(search).toBe("status=graded")
    await userEvent.selectOptions(screen.getByLabelText("Course"), "c1")
    expect(search).toBe("courseId=c1&status=graded")
  })

  it("saves the grade, announces it and moves to the next ungraded submission", async () => {
    const calls = serve([row(1), row(2)])
    renderPage(<GradingPage />)
    await userEvent.type(await screen.findByLabelText("Grade (0 to 100)"), "85")
    await userEvent.type(screen.getByLabelText("Feedback (optional)"), " Good work ")
    await userEvent.click(screen.getByRole("button", { name: "Save grade" }))
    expect(await screen.findByRole("heading", { name: "Learner 2: Essay" })).toHaveFocus()
    expect(screen.getByRole("status")).toHaveTextContent("Grade of 85 saved for Learner 1. Next: Learner 2")
    expect(calls.filter((c) => c.method === "patch").map((c) => [c.url, c.body])).toEqual([["/enrollments/submissions/s1/grade", { grade: 85, feedback: "Good work" }]])
    expect(screen.getByLabelText("Grade (0 to 100)")).toHaveValue("")
    await waitFor(() => expect(screen.queryByText("Learner 1")).not.toBeInTheDocument())
    expect(heading()).toHaveTextContent("Learner 2: Essay")

    await userEvent.type(screen.getByLabelText("Grade (0 to 100)"), "0")
    await userEvent.click(screen.getByRole("button", { name: "Save grade" }))
    expect(await screen.findByText("Nothing to grade")).toBeInTheDocument()
    expect(calls.filter((c) => c.method === "patch")[1]?.body).toEqual({ grade: 0 })
  })

  it.each(["", "101", "8.5", "-1", "1e1", "abc"])("does not send the grade %j", async (value) => {
    const calls = serve([row(1)])
    renderPage(<GradingPage />)
    const input = await screen.findByLabelText("Grade (0 to 100)")
    if (value) await userEvent.type(input, value)
    await userEvent.click(screen.getByRole("button", { name: "Save grade" }))
    expect(screen.getByRole("alert")).toHaveTextContent("whole number from 0 to 100")
    expect(calls.some((c) => c.method === "patch")).toBe(false)
  })

  it("keeps the typed grade and feedback when saving fails or another submission is opened", async () => {
    let fail = true
    serve([row(1), row(2)], () => (fail ? { status: 500, data: { message: "Database is down" } } : undefined))
    renderPage(<GradingPage />)
    await userEvent.type(await screen.findByLabelText("Grade (0 to 100)"), "40")
    await userEvent.type(screen.getByLabelText("Feedback (optional)"), "See my notes")
    await userEvent.click(screen.getByRole("button", { name: "Save grade" }))
    expect(await screen.findByRole("alert")).toHaveTextContent("Database is down")
    expect(screen.getByLabelText("Feedback (optional)")).toHaveValue("See my notes")

    const list = screen.getByRole("region", { name: "Submissions" })
    await userEvent.click(within(list).getByRole("button", { name: /Learner 2/ }))
    expect(screen.queryByRole("alert")).not.toBeInTheDocument()
    expect(screen.getByLabelText("Feedback (optional)")).toHaveValue("")
    await userEvent.click(within(list).getByRole("button", { name: /Learner 1/ }))
    expect(screen.getByLabelText("Feedback (optional)")).toHaveValue("See my notes")

    fail = false
    await userEvent.click(screen.getByRole("button", { name: "Save grade" }))
    expect(await screen.findByRole("heading", { name: "Learner 2: Essay" })).toBeInTheDocument()
  })

  it("does not send a second request for a double submit", async () => {
    const calls = serve([row(1)])
    renderPage(<GradingPage />)
    await userEvent.type(await screen.findByLabelText("Grade (0 to 100)"), "50")
    const button = screen.getByRole("button", { name: "Save grade" })
    fireEvent.click(button)
    fireEvent.click(button)
    await screen.findByText("Nothing to grade")
    expect(calls.filter((c) => c.method === "patch")).toHaveLength(1)
  })

  it("changes an existing grade and removes feedback, staying on the submission", async () => {
    search = "status=graded"
    const calls = serve([row(1, { grade: 60, feedback: "Old note" }), row(2, { grade: 70 })])
    renderPage(<GradingPage />)
    const grade = await screen.findByLabelText("Grade (0 to 100)")
    expect(grade).toHaveValue("60")
    await userEvent.clear(grade)
    await userEvent.type(grade, "65")
    await userEvent.clear(screen.getByLabelText("Feedback (optional)"))
    await userEvent.click(screen.getByRole("button", { name: "Update grade" }))
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Grade of 65 saved for Learner 1."))
    expect(calls.find((c) => c.method === "patch")?.body).toEqual({ grade: 65, feedback: "" })
    expect(heading()).toHaveTextContent("Learner 1: Essay")
    expect(screen.getByLabelText("Grade (0 to 100)")).toHaveValue("65")
  })

  it("shows what a learner wrote as plain text", async () => {
    serve([row(1, { late: true, content: "line 1\nline 2 <img src=x onerror=alert(1)> [x](javascript:alert(1)) https://evil.example" })])
    renderPage(<GradingPage />)
    const answer = await screen.findByRole("region", { name: "Submitted text" })
    expect(answer.textContent).toContain("line 1\nline 2 <img src=x onerror=alert(1)>")
    expect(answer.querySelector("a, img")).toBeNull()
    expect(within(screen.getByRole("region", { name: "Assignment text" })).getByText("an essay").tagName).toBe("STRONG")
    expect(screen.getAllByText("Late").length).toBeGreaterThan(0)
  })

  it("pages through the queue and steps back when the last page is emptied", async () => {
    search = "page=2"
    serve(Array.from({ length: 21 }, (_, i) => row(i + 1)))
    renderPage(<GradingPage />)
    expect(await screen.findByRole("heading", { name: "Learner 21: Essay" })).toBeInTheDocument()
    expect(screen.getByText("Page 2 of 2")).toBeInTheDocument()
    await userEvent.type(screen.getByLabelText("Grade (0 to 100)"), "90")
    await userEvent.click(screen.getByRole("button", { name: "Save grade" }))
    expect(await screen.findByRole("heading", { name: "Learner 1: Essay" })).toBeInTheDocument()
    expect(search).toBe("")
  })

  it("follows a new link while the page is open", async () => {
    const calls = serve([row(1)])
    renderPage(<GradingPage />)
    await screen.findByRole("heading", { name: "Learner 1: Essay" })
    act(() => router.replace("/grading?courseId=other"))
    await waitFor(() => expect(listUrls(calls).at(-1)).toContain("courseId=other"))
    expect(screen.getByLabelText("Course")).toHaveValue("other")
  })

  it("offers a retry when the queue cannot be loaded", async () => {
    fakeApi(() => ({ status: 500, data: { message: "boom" } }))
    renderPage(<GradingPage />)
    expect(await screen.findByRole("button", { name: /try again/i })).toBeInTheDocument()
  })
})
