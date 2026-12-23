import * as React from "react"
import { describe, it, expect, vi, beforeEach } from "vitest"
import { act, fireEvent, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { fakeApi, makeAuth, renderPage, type Reply } from "@/test/pages"
import CourseDetailsPage from "./page"
import LessonPage from "./lesson/[lessonSlug]/page"

let auth = makeAuth("STUDENT")
vi.mock("@/providers/AuthProvider", () => ({ useAuth: () => auth }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }))

const lesson = (id: string, order: number, over = {}) => ({ id, title: `Lesson ${id}`, type: "TEXT", order, isPreview: false, ...over })
const course = { id: "co1", slug: "safety", title: "Safety", type: "SELF_PACED", modules: [{ id: "m1", title: "Basics", order: 0, lessons: [lesson("two", 1), lesson("one", 0, { isPreview: true, type: "VIDEO", media: { id: "f", filename: "a.mp4", mimeType: "video/mp4", url: "https://files.test/a?sig=1" } })] }] }
const enrolled = (progress: number, completedAt: string | null = null, done: string[] = ["one"]) => ({
  enrollment: { id: "e1", progress, completedAt },
  modules: [{ ...course.modules[0], lessons: course.modules[0]!.lessons.map((l) => ({ id: l.id, title: l.title, type: l.type, order: l.order, completed: done.includes(l.id) })) }],
  resume: { id: "two" },
})

function routes(mine: () => Reply, more: (m: string, u: string) => Reply | undefined = () => undefined) {
  return fakeApi((m, u) => {
    if (u === "/public/workspaces/acme/courses/safety") return { data: course }
    if (u === "/enrollments/me/co1") return mine()
    if (u === "/analytics/track") return { data: {} }
    return more(m, u)
  })
}
const notEnrolled = (): Reply => ({ status: 404, data: { message: "You are not enrolled in this course" } })

const open = async (ui: React.ReactElement) => { await act(async () => { renderPage(<React.Suspense>{ui}</React.Suspense>) }) }
const openCourse = () => open(<CourseDetailsPage params={Promise.resolve({ orgSlug: "acme", courseSlug: "safety" })} />)
const openLesson = (id: string) => open(<LessonPage params={Promise.resolve({ orgSlug: "acme", courseSlug: "safety", lessonSlug: id })} />)

describe("course page", () => {
  beforeEach(() => { auth = makeAuth("STUDENT") })

  it("continues at the first lesson that is not done", async () => {
    routes(() => ({ data: enrolled(50) }))
    await openCourse()
    expect(await screen.findByRole("link", { name: "Continue learning" })).toHaveAttribute("href", "/acme/course/safety/lesson/two")
    expect(screen.queryByRole("button", { name: /finish course/i })).not.toBeInTheDocument()
  })

  it("offers to finish at 100% until the course is completed", async () => {
    let completedAt: string | null = null
    routes(() => ({ data: enrolled(100, completedAt, ["one", "two"]) }), (m, u) => {
      if (m !== "post" || u !== "/enrollments/courses/co1/certificate") return undefined
      completedAt = "2026-01-01T00:00:00Z"
      return { data: { certificateNumber: "GX-1" } }
    })
    await openCourse()
    await userEvent.click(await screen.findByRole("button", { name: /finish course/i }))
    expect(await screen.findByRole("link", { name: "View your certificates" })).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: /finish course/i })).not.toBeInTheDocument()
  })

  it("offers enrollment to a member who is not enrolled, but not when that is unknown", async () => {
    let reply = { status: 500, data: { message: "Down" } } as Reply
    routes(() => reply)
    await openCourse()
    expect(await screen.findByRole("alert")).toHaveTextContent("Down")
    expect(screen.queryByRole("button", { name: /enroll/i })).not.toBeInTheDocument()
    reply = notEnrolled()
    await userEvent.click(screen.getByRole("button", { name: "Try again" }))
    expect(await screen.findByRole("button", { name: "Enroll in this course" })).toBeInTheDocument()
  })
})

describe("lesson page", () => {
  beforeEach(() => { auth = makeAuth("STUDENT") })

  it("keeps typed text when a refresh after submitting fails", async () => {
    let down = false
    const failed: Reply = { status: 500, data: { message: "Down" } }
    routes(() => (down ? failed : { data: enrolled(50) }), (m, u) => {
      if (m === "post") { down = true; return { data: { submission: { id: "s", content: "Draft", grade: null, submittedAt: "2026-01-01T00:00:00Z" } } } }
      if (u === "/enrollments/lessons/two") return down ? failed : { data: { id: "two", title: "Essay", type: "ASSIGNMENT", assignment: { id: "a", prompt: "Write", mySubmission: null } } }
      return undefined
    })
    await openLesson("two")
    await userEvent.type(await screen.findByLabelText("Your submission"), "Draft")
    await userEvent.click(screen.getByRole("button", { name: "Submit assignment" }))
    expect(await screen.findByText("Your assignment was submitted.")).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole("button", { name: "Submit again" })).toBeInTheDocument())
    expect(screen.getByLabelText("Your submission")).toHaveValue("Draft")
  })

  it("plays a free preview signed out and reloads its address after an error", async () => {
    auth = makeAuth(null, { workspaces: [], workspaceId: null })
    let sig = 1
    const calls = fakeApi((m, u) => (u === "/public/workspaces/acme/courses/safety" ? { data: JSON.parse(JSON.stringify(course).replace("sig=1", `sig=${sig++}`)) as unknown } : undefined))
    await openLesson("one")
    fireEvent.error(await screen.findByLabelText("Lesson one"))
    await userEvent.click(screen.getByRole("button", { name: "Try again" }))
    expect(await screen.findByLabelText("Lesson one")).toHaveAttribute("src", "https://files.test/a?sig=2")
    expect(calls).toHaveLength(2)
    expect(screen.getByRole("link", { name: "Log in to enroll" })).toBeInTheDocument()
  })

  it("has a collapsible outline that says where the learner is", async () => {
    routes(notEnrolled)
    await openLesson("two")
    const toggle = await screen.findByRole("button", { name: /course outline.*lesson 2 of 2/i })
    expect(toggle).toHaveAttribute("aria-expanded", "false")
    await userEvent.click(toggle)
    expect(toggle).toHaveAttribute("aria-expanded", "true")
    expect(screen.getByRole("link", { name: "Lesson two" })).toHaveAttribute("aria-current", "page")
    expect(screen.getByText("Enroll to view this lesson")).toBeInTheDocument()
  })
})
