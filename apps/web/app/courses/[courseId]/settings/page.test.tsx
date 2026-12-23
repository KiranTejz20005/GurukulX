import { describe, it, expect, vi, beforeEach } from "vitest"
import { screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import Link from "next/link"
import { fakeApi, makeAuth, renderPage } from "@/test/pages"
import type { Course } from "@/lib/api"
import CourseSettingsPage from "./page"

const push = vi.fn()
const router = { push }
vi.mock("next/navigation", () => ({ useParams: () => ({ courseId: "c1" }), useRouter: () => router }))
vi.mock("next/link", () => ({ default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a> }))
vi.mock("@/providers/AuthProvider", () => ({ useAuth: () => makeAuth("ADMIN") }))

let course: Course
function setup() {
  const calls = fakeApi((method, url, config) => {
    if (url === "/courses/c1" && method === "get") return { data: { ...course } }
    if (url === "/courses/c1" && method === "patch") return { data: Object.assign(course, JSON.parse(config.data as string)) }
    if (url === "/courses/c1/publish" && method === "post") { course.published = true; return { data: course } }
    if (url === "/courses/c1" && method === "delete") return { status: 500, data: { message: "Cannot delete now" } }
    return undefined
  })
  renderPage(<><CourseSettingsPage /><Link href="/elsewhere">Elsewhere</Link></>)
  return calls
}

beforeEach(() => {
  push.mockClear()
  course = { id: "c1", title: "Course", description: "About", type: "SELF_PACED", published: false, modules: [{ id: "m1", courseId: "c1", title: "M", order: 0, lessons: [{ id: "l1", moduleId: "m1", title: "L", type: "TEXT", order: 0, isPublished: false }] }] }
})

describe("course settings", () => {
  it("saves only what changed and reports it", async () => {
    const calls = setup()
    const title = await screen.findByLabelText("Course title")
    expect(screen.getByRole("button", { name: "Save changes" })).toBeDisabled()
    await userEvent.type(title, " 2")
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }))
    await waitFor(() => expect(calls.find((c) => c.method === "patch")?.body).toEqual({ title: "Course 2" }))
    expect(await screen.findByText("Saved")).toBeInTheDocument()
  })

  it("keeps unsaved text when the course is published, and asks before leaving", async () => {
    setup()
    await userEvent.type(await screen.findByLabelText("Description"), " it")
    await userEvent.click(screen.getByRole("button", { name: "Publish" }))
    expect(await screen.findByText(/visible to learners/)).toBeInTheDocument()
    expect(screen.getByLabelText("Description")).toHaveValue("About it")
    await userEvent.click(screen.getByRole("link", { name: "Elsewhere" }))
    expect(push).not.toHaveBeenCalled()
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Discard changes" }))
    expect(push).toHaveBeenCalledWith("/elsewhere")
  })

  it("asks before deleting and shows a failure", async () => {
    const calls = setup()
    await userEvent.click(await screen.findByRole("button", { name: "Delete course" }))
    expect(calls.some((c) => c.method === "delete")).toBe(false)
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Delete course" }))
    expect(await screen.findByRole("alert")).toHaveTextContent("Cannot delete now")
    expect(push).not.toHaveBeenCalled()
  })
})
