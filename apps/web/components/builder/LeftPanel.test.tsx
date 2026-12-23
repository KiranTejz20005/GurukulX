import { describe, it, expect, vi } from "vitest"
import { screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { fakeApi, renderPage } from "@/test/pages"
import { LeftPanel } from "./LeftPanel"
import type { Course } from "@/lib/api"

vi.mock("next/link", () => ({ default: ({ href, children, ...p }: { href: string; children: React.ReactNode }) => <a href={href} {...p}>{children}</a> }))

const course: Course = {
  id: "c1", title: "Course", published: false,
  modules: [
    { id: "m1", courseId: "c1", title: "Intro", order: 0, lessons: [{ id: "l1", moduleId: "m1", title: "Welcome", type: "TEXT", order: 0 }, { id: "l2", moduleId: "m1", title: "Basics", type: "TEXT", order: 1 }] },
    { id: "m2", courseId: "c1", title: "Advanced", order: 1, lessons: [] },
  ],
}

function setup(canEdit = true) {
  const calls = fakeApi((method, url) => {
    if (method === "post" && url === "/courses/c1/modules") return { status: 201, data: { id: "m3", title: "Wrap up" } }
    if (method === "post" && url === "/modules/m1/lessons") return { status: 201, data: { id: "l3", title: "Untitled lesson" } }
    if (method === "put" && url === "/courses/c1/modules/reorder") return { data: [] }
    if (method === "put" && url === "/modules/m1/lessons/reorder") return { data: [] }
    if (method === "get" && url === "/courses/c1") return { data: course }
    return undefined
  })
  const onSelect = vi.fn()
  renderPage(<LeftPanel course={course} activeModuleId="m1" activeLessonId={null} onSelect={onSelect} canEdit={canEdit} />)
  return { calls, onSelect }
}

describe("course builder curriculum", () => {
  it("adds a module and selects it", async () => {
    const { calls, onSelect } = setup()
    const input = screen.getByLabelText("New module title")
    const button = screen.getByRole("button", { name: /add module/i })
    expect(button).toBeDisabled()
    await userEvent.type(input, "Wrap up")
    await userEvent.click(button)
    await waitFor(() => expect(calls.find((c) => c.method === "post" && c.url === "/courses/c1/modules")?.body).toEqual({ title: "Wrap up" }))
    await waitFor(() => expect(onSelect).toHaveBeenCalledWith("m3", null))
  })

  it("adds a lesson to the module and selects it", async () => {
    const { calls, onSelect } = setup()
    await userEvent.click(screen.getByRole("button", { name: /add lesson/i }))
    await waitFor(() => expect(calls.some((c) => c.method === "post" && c.url === "/modules/m1/lessons")).toBe(true))
    await waitFor(() => expect(onSelect).toHaveBeenCalledWith("m1", "l3"))
  })

  it("persists keyboard reordering with the move buttons", async () => {
    const { calls } = setup()
    expect(screen.getByRole("button", { name: "Move module Intro up" })).toBeDisabled()
    await userEvent.click(screen.getByRole("button", { name: "Move module Intro down" }))
    await waitFor(() => expect(calls.find((c) => c.method === "put" && c.url === "/courses/c1/modules/reorder")?.body).toEqual({ moduleIds: ["m2", "m1"] }))
    await userEvent.click(screen.getByRole("button", { name: "Move lesson Welcome down" }))
    await waitFor(() => expect(calls.find((c) => c.url === "/modules/m1/lessons/reorder")?.body).toEqual({ lessonIds: ["l2", "l1"] }))
  })

  it("hides editing controls when the user cannot edit", () => {
    setup(false)
    expect(screen.queryByLabelText("New module title")).not.toBeInTheDocument()
    expect(screen.queryByRole("button", { name: /delete module/i })).not.toBeInTheDocument()
  })

  it("shows a failed delete in its dialog only", async () => {
    setup()
    await userEvent.click(screen.getByRole("button", { name: "Delete lesson Welcome" }))
    await userEvent.click(screen.getByRole("button", { name: "Delete" }))
    expect(await screen.findByRole("alert")).toHaveTextContent(/No fake route for DELETE/)
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }))
    await userEvent.click(screen.getByRole("button", { name: "Delete lesson Basics" }))
    expect(screen.queryByRole("alert")).not.toBeInTheDocument()
  })
})
