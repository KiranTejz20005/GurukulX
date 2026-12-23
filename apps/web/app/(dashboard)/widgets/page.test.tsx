import { beforeEach, describe, expect, it, vi } from "vitest"
import { screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { embedSnippet } from "@/components/page/embed"
import { fakeApi, makeAuth, renderPage } from "@/test/pages"
import WidgetsPage from "./page"

let auth = makeAuth("INSTRUCTOR")
vi.mock("@/providers/AuthProvider", () => ({ useAuth: () => auth }))

const courses = [
  { id: "c1", title: "Algebra", published: true },
  { id: "c2", title: "Biology", published: true },
  { id: "c3", title: "Draft course", published: false },
  { id: "c4", title: "Unrelated draft", published: false },
]
const widget = {
  id: "w1", name: 'Best "deals" <b>', theme: "system", layout: "list", primaryColor: "#0af",
  courses: [{ courseId: "c1", course: courses[0] }, { courseId: "c3", course: courses[2] }],
}
const setup = () => fakeApi((m, u) => {
  if (m === "get" && u === "/widgets") return { data: [widget] }
  if (m === "get" && u === "/courses") return { data: courses }
  if (u.startsWith("/widgets")) return { data: widget }
  return undefined
})

describe("embed snippet", () => {
  it("cannot be broken out of by a widget name", () => {
    const html = embedSnippet("w1", 'x" onload="alert(1)"><script>', "https://app.example.com")
    const frame = new DOMParser().parseFromString(html, "text/html").body.firstElementChild!
    expect(frame.tagName).toBe("IFRAME")
    expect(frame.getAttribute("title")).toBe('x" onload="alert(1)"><script>')
    expect(frame.hasAttribute("onload")).toBe(false)
    expect(frame.getAttribute("src")).toBe("https://app.example.com/embed/w1")
  })
})

describe("widgets page", () => {
  beforeEach(() => { auth = makeAuth("INSTRUCTOR") })

  it("says which courses are hidden and lets an unpublished one be removed", async () => {
    const calls = setup()
    renderPage(<WidgetsPage />)
    expect(await screen.findByText(/2 courses \(1 not published, so not shown\)/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole("button", { name: /^Edit widget/ }))
    const dialog = within(screen.getByRole("dialog"))
    const draft = await dialog.findByLabelText(/Draft course \(not published/)
    expect(draft).toBeChecked()
    expect(dialog.queryByText(/Unrelated draft/)).not.toBeInTheDocument()
    expect(dialog.getByLabelText("Theme")).toHaveValue("system")
    expect(dialog.getByLabelText("Button color")).toHaveValue("#00aaff")
    await userEvent.click(draft)
    await userEvent.click(dialog.getByLabelText("Biology"))
    await userEvent.click(dialog.getByRole("button", { name: "Save widget" }))
    expect(await screen.findByText("Widget saved.")).toBeInTheDocument()
    expect(calls.find((c) => c.method === "put")?.body).toEqual({ name: widget.name, theme: "system", layout: "list", primaryColor: "#00aaff", courseIds: ["c1", "c2"] })
  })

  it("shows the embed code next to a preview of the real embed page", async () => {
    setup()
    renderPage(<WidgetsPage />)
    await userEvent.click(await screen.findByRole("button", { name: /^Embed code/ }))
    expect(screen.getByLabelText("Embed code")).toHaveValue(embedSnippet("w1", widget.name))
    expect(screen.getByTitle(/^Preview of/)).toHaveAttribute("src", `${window.location.origin}/embed/w1`)
  })

  it("deletes after confirmation and reports it", async () => {
    const calls = setup()
    renderPage(<WidgetsPage />)
    await userEvent.click(await screen.findByRole("button", { name: /^Delete widget/ }))
    expect(calls.some((c) => c.method === "delete")).toBe(false)
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Delete widget" }))
    await waitFor(() => expect(calls.some((c) => c.method === "delete" && c.url === "/widgets/w1")).toBe(true))
    expect(await screen.findByText("Widget deleted.")).toBeInTheDocument()
  })

  it("is not available to students", async () => {
    auth = makeAuth("STUDENT")
    setup()
    renderPage(<WidgetsPage />)
    expect(await screen.findByText(/do not have access/i)).toBeInTheDocument()
  })
})
