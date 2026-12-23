import { describe, it, expect, vi } from "vitest"
import { screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { fakeApi, makeAuth, renderPage } from "@/test/pages"
import CoursesPage from "./page"

let auth = makeAuth("INSTRUCTOR")
vi.mock("@/providers/AuthProvider", () => ({ useAuth: () => auth }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock("next/link", () => ({ default: ({ href, children, ...p }: { href: string; children: React.ReactNode }) => <a href={href} {...p}>{children}</a> }))

const courses = [{ id: "c1", title: "Intro to Go", description: "d", published: true, modules: [] }]

describe("courses page role-based rendering", () => {
  it("shows authoring controls to instructors", async () => {
    auth = makeAuth("INSTRUCTOR")
    fakeApi((m, u) => (m === "get" && u === "/courses" ? { data: courses } : undefined))
    renderPage(<CoursesPage />)
    expect(await screen.findByText("Intro to Go")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "New course" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Delete course Intro to Go" })).toBeInTheDocument()
  })

  it("shows a read-only catalog to students", async () => {
    auth = makeAuth("STUDENT")
    fakeApi((m, u) => (m === "get" && u === "/courses" ? { data: courses } : undefined))
    renderPage(<CoursesPage />)
    expect(await screen.findByText("Intro to Go")).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "New course" })).not.toBeInTheDocument()
    expect(screen.queryByRole("button", { name: /delete course/i })).not.toBeInTheDocument()
    expect(screen.queryByText("Open builder")).not.toBeInTheDocument()
  })

  it("shows an error state with retry when loading fails", async () => {
    auth = makeAuth("INSTRUCTOR")
    fakeApi(() => ({ status: 500, data: { message: "boom" } }))
    renderPage(<CoursesPage />)
    expect(await screen.findByRole("alert")).toHaveTextContent("boom")
    expect(screen.getByRole("button", { name: /try again/i })).toBeInTheDocument()
  })
})

describe("courses page", () => {
  it("sends learners to the course itself", async () => {
    auth = makeAuth("STUDENT")
    fakeApi(() => ({ data: [{ ...courses[0], slug: "intro-to-go" }] }))
    renderPage(<CoursesPage />)
    expect(await screen.findByRole("link", { name: "Intro to Go" })).toHaveAttribute("href", "/acme/course/intro-to-go")
  })

  it("lists every course of a workspace with more than one page of them", async () => {
    auth = makeAuth("INSTRUCTOR")
    const all = Array.from({ length: 101 }, (_, i) => ({ ...courses[0], id: `c${i + 1}`, title: `Course ${i + 1}` }))
    fakeApi((_, u) => ({ data: { items: u.includes("page=2") ? all.slice(100) : all.slice(0, 100), total: 101 } }))
    renderPage(<CoursesPage />)
    expect(await screen.findByText("Course 101")).toBeInTheDocument()
    expect(screen.getByText("Course 1")).toBeInTheDocument()
  })

  it("puts tags on a course and takes them off", async () => {
    auth = makeAuth("INSTRUCTOR")
    let tags: Array<{ tag: { id: string; name: string } }> = []
    const calls = fakeApi((m, u) => {
      if (m === "get" && u === "/courses") return { data: [{ ...courses[0], tags }] }
      if (m === "get" && u === "/tags/groups") return { data: [{ id: "g1", name: "Level", selectionMode: "SINGLE", tags: [{ id: "t1", name: "Beginner", groupId: "g1" }] }] }
      if (m === "get" && u === "/tags") return { data: [{ id: "t1", name: "Beginner", groupId: "g1" }, { id: "t2", name: "Backend", groupId: null }] }
      if (u === "/tags/courses/c1/tags/t1") { tags = m === "post" ? [{ tag: { id: "t1", name: "Beginner" } }] : []; return { data: {} } }
      return undefined
    })
    renderPage(<CoursesPage />)
    await userEvent.click(await screen.findByRole("button", { name: "Edit tags of Intro to Go" }))
    await userEvent.click(await screen.findByRole("checkbox", { name: "Beginner" }))
    await waitFor(() => expect(screen.getByRole("checkbox", { name: "Beginner" })).toBeChecked())
    expect(screen.getByRole("checkbox", { name: "Backend" })).not.toBeChecked()
    await waitFor(() => expect(screen.getByRole("checkbox", { name: "Beginner" })).toBeEnabled())
    await userEvent.click(screen.getByRole("checkbox", { name: "Beginner" }))
    await waitFor(() => expect(screen.getByRole("checkbox", { name: "Beginner" })).not.toBeChecked())
    expect(calls.filter((c) => c.url.includes("/tags/courses/")).map((c) => c.method)).toEqual(["post", "delete"])
  })
})
