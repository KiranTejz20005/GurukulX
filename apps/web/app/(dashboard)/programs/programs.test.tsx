import { describe, it, expect, vi, beforeEach } from "vitest"
import { screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { fakeApi, makeAuth, renderPage } from "@/test/pages"
import type { Program } from "@/lib/api"
import ProgramsPage from "./page"
import ProgramPage from "./[id]/page"
import NewProgramPage from "./new/page"

let auth = makeAuth("STUDENT")
let search = ""
const replace = vi.fn()
vi.mock("@/providers/AuthProvider", () => ({ useAuth: () => auth }))
vi.mock("next/navigation", () => ({
  useParams: () => ({ id: "p1" }), usePathname: () => "/programs/p1", useRouter: () => ({ replace, push: vi.fn() }), useSearchParams: () => new URLSearchParams(search),
}))
vi.mock("next/link", () => ({ default: ({ href, children, ...p }: { href: string; children: React.ReactNode }) => <a href={href} {...p}>{children}</a> }))

const course = (n: number, over: Record<string, unknown> = {}) => ({ courseId: `c${n}`, order: n, course: { id: `c${n}`, slug: `course-${n}`, title: `Course ${n}`, published: true }, enrolled: false, progress: 0, completed: false, ...over })
const program = (over: Partial<Program> = {}): Program => ({ id: "p1", title: "Backend path", description: "Learn it", published: true, courses: [course(1), course(2)], enrolled: false, progress: 0, completed: false, learnerCount: 3, ...over })

function serve(initial: Program, joined?: Program) {
  let p = initial
  return fakeApi((m, u) => {
    if (m === "get" && u === "/programs") return { data: [p, program({ id: "p2", title: "Hidden draft", published: false })] }
    if (m === "get" && u === "/programs/p1") return { data: p }
    if (m === "get" && u === "/courses") return { data: [] }
    if (m === "post" && u === "/programs/p1/enroll" && joined) { p = joined; return { data: p } }
    if (m === "delete" && u === "/programs/p1/enroll") { p = { ...p, enrolled: false }; return { data: { success: true } } }
    if (m === "patch" && u === "/programs/p1") return { data: p }
    return undefined
  })
}

describe("programs for learners", () => {
  beforeEach(() => { auth = makeAuth("STUDENT"); search = ""; replace.mockClear() })

  it("lists programs with progress and no management controls", async () => {
    serve(program({ enrolled: true, courses: [course(1, { enrolled: true, progress: 100, completed: true }), course(2, { enrolled: true, progress: 51 })] }))
    renderPage(<ProgramsPage />)
    expect(await screen.findByRole("link", { name: "Backend path" })).toHaveAttribute("href", "/programs/p1")
    expect(screen.getByRole("progressbar", { name: "Progress in Backend path" })).toHaveAttribute("aria-valuenow", "75")
    expect(screen.queryByText("Hidden draft")).not.toBeInTheDocument()
    expect(screen.queryByRole("button")).not.toBeInTheDocument()
    expect(screen.queryByRole("link", { name: /new program/i })).not.toBeInTheDocument()
  })

  it("joins a program and links to its courses", async () => {
    const enrolled = [course(1, { enrolled: true }), course(2, { enrolled: true })]
    const calls = serve(program(), program({ enrolled: true, courses: enrolled }))
    renderPage(<ProgramPage />)
    expect(await screen.findByRole("link", { name: "Course 1" })).toHaveAttribute("href", "/acme/course/course-1")
    expect(screen.getAllByText("Not enrolled")).toHaveLength(2)
    await userEvent.click(screen.getByRole("button", { name: "Join program" }))
    expect(await screen.findByText(/You joined this program/)).toBeInTheDocument()
    expect(screen.getAllByText("Not started")).toHaveLength(2)
    expect(screen.queryByRole("button", { name: "Join program" })).not.toBeInTheDocument()
    expect(calls.filter((c) => c.method === "post")).toHaveLength(1)
  })

  it("offers courses added later to someone who already joined", async () => {
    const first = course(1, { enrolled: true, progress: 40 })
    serve(program({ enrolled: true, courses: [first, course(2)] }), program({ enrolled: true, courses: [first, course(2, { enrolled: true })] }))
    renderPage(<ProgramPage />)
    expect(await screen.findByText("You are not enrolled in 1 course of this program yet.")).toBeInTheDocument()
    expect(screen.getByText("In progress")).toBeInTheDocument()
    await userEvent.click(screen.getByRole("button", { name: "Enroll in the missing course" }))
    expect(await screen.findByText(/now enrolled in every course/)).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: /missing/ })).not.toBeInTheDocument()
  })

  it("leaves only after a confirmation that says the courses stay", async () => {
    const calls = serve(program({ enrolled: true, courses: [course(1, { enrolled: true })] }))
    renderPage(<ProgramPage />)
    await userEvent.click(await screen.findByRole("button", { name: "Leave program" }))
    const dialog = screen.getByRole("dialog")
    expect(dialog).toHaveTextContent(/stay enrolled in its courses/)
    expect(calls.some((c) => c.method === "delete")).toBe(false)
    await userEvent.click(within(dialog).getByRole("button", { name: "Leave program" }))
    expect(await screen.findByText(/You left this program/)).toBeInTheDocument()
    expect(await screen.findByRole("button", { name: "Join program" })).toBeInTheDocument()
  })

  it("shows why joining failed", async () => {
    fakeApi((m) => (m === "get" ? { data: program() } : { status: 404, data: { message: "Program not found" } }))
    renderPage(<ProgramPage />)
    await userEvent.click(await screen.findByRole("button", { name: "Join program" }))
    expect(await screen.findByRole("alert")).toHaveTextContent("Program not found")
    expect(screen.getByRole("button", { name: "Join program" })).toBeEnabled()
  })

  it("has nothing to join without courses, and no way to create programs", async () => {
    serve(program({ courses: [] }))
    const { unmount } = renderPage(<ProgramPage />)
    expect(await screen.findByText("No courses yet")).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Join program" })).not.toBeInTheDocument()
    unmount()
    renderPage(<NewProgramPage />)
    expect(screen.getByText(/do not have access/i)).toBeInTheDocument()
  })
})

describe("programs for staff", () => {
  beforeEach(() => { auth = makeAuth("INSTRUCTOR"); search = ""; replace.mockClear() })

  it("shows drafts, the learner count and management controls", async () => {
    const calls = serve(program())
    renderPage(<ProgramsPage />)
    expect(await screen.findByText("Hidden draft")).toBeInTheDocument()
    expect(screen.getAllByText("2 courses, 3 learners")).toHaveLength(2)
    await userEvent.click(screen.getByRole("button", { name: "Unpublish Backend path" }))
    expect(await screen.findByText(/no longer visible to learners/)).toBeInTheDocument()
    expect(calls.find((c) => c.method === "patch")?.body).toEqual({ published: false })
    await userEvent.click(screen.getByRole("button", { name: "Learner view" }))
    expect(replace).toHaveBeenCalledWith("/programs/p1?view=learner")
  })

  it("edits a program, naming its courses even when the course list does not have them", async () => {
    const calls = serve(program())
    renderPage(<ProgramPage />)
    expect(await screen.findByRole("heading", { name: "Edit program" })).toBeInTheDocument()
    expect(await screen.findByText("Course 2")).toBeInTheDocument()
    await userEvent.click(screen.getByRole("button", { name: "Move Course 2 up" }))
    await userEvent.click(screen.getByRole("button", { name: "Save program" }))
    expect(await screen.findByText("Saved.")).toBeInTheDocument()
    expect(calls.find((c) => c.method === "patch")?.body).toEqual({ title: "Backend path", description: "Learn it", published: true, courseIds: ["c2", "c1"] })
  })

  it("leaves draft courses out of the learner view and its progress", async () => {
    search = "view=learner"
    const draft = course(2, { course: { id: "c2", title: "Secret course", published: false } })
    serve(program({ enrolled: true, progress: 50, courses: [course(1, { enrolled: true, progress: 100, completed: true }), draft] }))
    renderPage(<ProgramPage />)
    expect(await screen.findByText("100% complete")).toBeInTheDocument()
    expect(screen.queryByText("Secret course")).not.toBeInTheDocument()
    expect(screen.queryByRole("button", { name: /missing/ })).not.toBeInTheDocument()
  })

  it("explains that a draft program cannot be joined", async () => {
    search = "view=learner"
    serve(program({ published: false }))
    renderPage(<ProgramPage />)
    expect(await screen.findByText(/This program is a draft/)).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByRole("button", { name: "Join program" })).not.toBeInTheDocument())
  })
})
