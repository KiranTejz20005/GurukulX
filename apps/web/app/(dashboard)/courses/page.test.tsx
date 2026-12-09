import { describe, it, expect, vi } from "vitest"
import { screen } from "@testing-library/react"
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
