import { describe, it, expect, vi, beforeEach } from "vitest"
import { fireEvent, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { fakeApi, makeAuth, renderPage, type Reply } from "@/test/pages"
import type { Course, Lesson } from "@/lib/api"
import CourseBuilderPage from "./page"

const push = vi.fn()
const router = { push }
let search = ""
vi.mock("next/navigation", () => ({ useParams: () => ({ courseId: "c1" }), useSearchParams: () => new URLSearchParams(search), useRouter: () => router }))
vi.mock("next/link", () => ({ default: ({ href, children, ...p }: { href: string; children: React.ReactNode }) => <a href={href} {...p}>{children}</a> }))
vi.mock("@/providers/AuthProvider", () => ({ useAuth: () => makeAuth("INSTRUCTOR") }))

const lesson = (id: string, title: string, over: Partial<Lesson> = {}): Lesson => ({ id, moduleId: "m1", title, type: "TEXT", order: Number(id.slice(1)), content: `${title} text`, isPublished: false, ...over })

let course: Course
let reply: (method: string, url: string, body: unknown) => Reply | undefined

/** A small stand-in for the API: PATCH changes the stored lesson, as the real one does. */
function setup() {
  const calls = fakeApi((method, url, config) => {
    const body: unknown = typeof config.data === "string" ? JSON.parse(config.data) : config.data
    const own = reply(method, url, body)
    if (own) return own
    if (method === "get" && url === "/courses/c1") return { data: structuredClone(course) }
    const id = /^\/modules\/m1\/lessons\/(\w+)$/.exec(url)?.[1]
    const mod = course.modules![0]!
    const found = mod.lessons!.find((l) => l.id === id)
    if (found && method === "patch") return { data: structuredClone(Object.assign(found, body)) }
    if (found && method === "delete") { mod.lessons = mod.lessons!.filter((l) => l.id !== id); return { data: { deleted: true } } }
    return undefined
  })
  renderPage(<CourseBuilderPage />)
  return calls
}

const patches = (calls: ReturnType<typeof fakeApi>) => calls.filter((c) => c.method === "patch").map((c) => c.body)
const content = () => screen.findByLabelText<HTMLTextAreaElement>("Lesson content")
const save = () => userEvent.click(screen.getByRole("button", { name: "Save lesson" }))

beforeEach(() => {
  push.mockClear()
  search = "module=m1&lesson=l1"
  reply = () => undefined
  course = { id: "c1", title: "Course", published: false, modules: [{ id: "m1", courseId: "c1", title: "Intro", order: 0, lessons: [lesson("l1", "Welcome"), lesson("l2", "Basics")] }] }
})

describe("unsaved changes in the builder", () => {
  it("asks before another lesson is opened, and keeps or discards the edits", async () => {
    setup()
    await userEvent.type(await content(), "!")
    expect(screen.getByText("Unsaved changes")).toBeInTheDocument()
    await userEvent.click(screen.getByRole("button", { name: /^Basics/ }))
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Cancel" }))
    expect(await content()).toHaveValue("Welcome text!")

    await userEvent.click(screen.getByRole("button", { name: /^Basics/ }))
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Discard changes" }))
    expect(await content()).toHaveValue("Basics text")
    expect(screen.queryByText("Unsaved changes")).not.toBeInTheDocument()
  })

  it("asks before an in-app link is followed", async () => {
    setup()
    await userEvent.type(await content(), "!")
    await userEvent.click(screen.getByRole("link", { name: "Course settings" }))
    expect(push).not.toHaveBeenCalled()
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Discard changes" }))
    expect(push).toHaveBeenCalledWith("/courses/c1/settings")
  })

  it("asks before going back in the history", async () => {
    const nav = Object.assign(new EventTarget(), { traverseTo: vi.fn() })
    vi.stubGlobal("navigation", nav)
    try {
      setup()
      await userEvent.type(await content(), "!")
      const back = () => Object.assign(new Event("navigate", { cancelable: true }), { navigationType: "traverse", destination: { key: "k1", sameDocument: true } })
      const e = back()
      nav.dispatchEvent(e)
      expect(e.defaultPrevented).toBe(true)
      await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Discard changes" }))
      expect(nav.traverseTo).toHaveBeenCalledWith("k1")
      const second = back()
      nav.dispatchEvent(second)
      expect(second.defaultPrevented).toBe(false)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it("warns on closing the tab only while something is unsaved", async () => {
    setup()
    const area = await content()
    const close = () => { const e = new Event("beforeunload", { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented }
    expect(close()).toBe(false)
    await userEvent.type(area, "!")
    expect(close()).toBe(true)
    await save()
    await screen.findByText("Saved")
    expect(close()).toBe(false)
  })

  it("keeps the text when saving fails", async () => {
    reply = (m) => (m === "patch" ? { status: 500, data: { message: "Try later" } } : undefined)
    setup()
    await userEvent.type(await content(), "!")
    await save()
    expect(await screen.findByRole("alert")).toHaveTextContent("Try later")
    expect(await content()).toHaveValue("Welcome text!")
    expect(screen.getByText("Unsaved changes")).toBeInTheDocument()
  })

  it("does not overwrite typing with refetched data, and shows new data once nothing is unsaved", async () => {
    const calls = setup()
    const reads = () => calls.filter((c) => c.method === "get").length
    await userEvent.type(await content(), "!")
    course.modules![0]!.lessons![0]!.content = "changed elsewhere"
    await userEvent.click(screen.getByRole("button", { name: "Publish lesson" }))
    await waitFor(() => expect(reads()).toBe(2))
    expect(await screen.findByRole("button", { name: "Unpublish lesson" })).toBeInTheDocument()
    expect(await content()).toHaveValue("Welcome text!")

    await userEvent.type(await content(), "{Backspace}")
    await waitFor(async () => expect(await content()).toHaveValue("changed elsewhere"))
  })

  it("keeps the editor open when a background refetch fails", async () => {
    let reads = 0
    reply = (m, u) => (m === "get" && u === "/courses/c1" && ++reads > 1 ? { status: 500, data: { message: "Down" } } : undefined)
    setup()
    await userEvent.type(await content(), "!")
    await userEvent.click(screen.getByRole("button", { name: "Publish lesson" }))
    expect(await screen.findByText("Down")).toBeInTheDocument()
    expect(await content()).toHaveValue("Welcome text!")
  })

  it("deletes the open lesson without asking about its unsaved text", async () => {
    setup()
    await userEvent.type(await content(), "!")
    await userEvent.click(screen.getByRole("button", { name: "Delete lesson Welcome" }))
    await userEvent.click(screen.getByRole("button", { name: "Delete" }))
    expect(await screen.findByLabelText("Module title")).toBeInTheDocument()
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
  })
})

describe("two people editing one lesson", () => {
  /** Like the API: a save based on an older revision is refused, and every accepted one raises the revision. */
  const guarded = () => {
    const l = course.modules![0]!.lessons![0]!
    l.revision = 1
    reply = (m, u, body) => {
      if (m !== "patch" || !u.endsWith("/l1")) return undefined
      const { revision, ...fields } = body as Partial<Lesson>
      if (revision !== undefined && revision !== l.revision) return { status: 409, data: { message: "Changed" } }
      Object.assign(l, fields, { revision: l.revision! + 1 })
      return { data: structuredClone(l) }
    }
    return { l, theirs: (fields: Partial<Lesson>) => Object.assign(l, fields, { revision: l.revision! + 1 }) }
  }

  it("saves twice in a row without a false alarm", async () => {
    const { l } = guarded()
    const calls = setup()
    await userEvent.type(await content(), "1")
    await save()
    await screen.findByText("Saved")
    await userEvent.type(await content(), "2")
    await save()
    await waitFor(() => expect(l.content).toBe("Welcome text12"))
    expect(patches(calls)).toEqual([{ content: "Welcome text1", revision: 1 }, { content: "Welcome text12", revision: 2 }])
    expect(screen.queryByRole("alert")).not.toBeInTheDocument()
  })

  it("stops, keeps the text, and can save only the own changes on top of theirs", async () => {
    const { l, theirs } = guarded()
    setup()
    await userEvent.type(await content(), " mine")
    theirs({ title: "Their title", content: "their text" })
    await save()
    expect(await screen.findByRole("alert")).toHaveTextContent(/someone else changed this lesson/i)
    expect(await content()).toHaveValue("Welcome text mine")
    expect(l.content).toBe("their text")

    await save() // pressing the normal button again must not slip through
    expect(l.content).toBe("their text")
    await userEvent.click(await screen.findByRole("button", { name: "Save my changes anyway" }))
    await waitFor(() => expect(l).toMatchObject({ title: "Their title", content: "Welcome text mine" }))
    await waitFor(() => expect(screen.getByLabelText("Lesson title")).toHaveValue("Their title"))
    expect(screen.queryByRole("alert")).not.toBeInTheDocument()
  })

  it("can load the other version instead and go on from there", async () => {
    const { l, theirs } = guarded()
    setup()
    await userEvent.type(await content(), " mine")
    theirs({ content: "their text" })
    await save()
    await userEvent.click(await screen.findByRole("button", { name: "Discard mine and load theirs" }))
    await waitFor(async () => expect(await content()).toHaveValue("their text"))
    await userEvent.type(await content(), "!")
    await save()
    await waitFor(() => expect(l.content).toBe("their text!"))
    expect(screen.queryByRole("alert")).not.toBeInTheDocument()
  })
})

describe("lesson files", () => {
  const files = { items: [{ id: "f1", filename: "intro.mp4", mimeType: "video/mp4", size: 5, createdAt: "2026-01-01T00:00:00.000Z" }], total: 11, page: 1, pageSize: 10 }

  it("offers only videos to a video lesson, attaches one and removes it again", async () => {
    course.modules![0]!.lessons![0]!.type = "VIDEO"
    reply = (m, u, body) => {
      if (m === "get" && u.startsWith("/media?")) return { data: files }
      const b = body as { mediaId?: string | null } | undefined
      if (m === "patch" && b && "mediaId" in b) {
        const l = Object.assign(course.modules![0]!.lessons![0]!, { mediaId: b.mediaId, media: b.mediaId ? { id: "f1", filename: "intro.mp4", mimeType: "video/mp4" } : null })
        return { data: structuredClone(l) }
      }
      return undefined
    }
    const calls = setup()
    await userEvent.click(await screen.findByRole("button", { name: "Choose file" }))
    await userEvent.click(await screen.findByRole("button", { name: "Next" }))
    await waitFor(() => expect(calls.some((c) => c.url === "/media?type=video&page=2&pageSize=10")).toBe(true))
    await userEvent.click(await screen.findByRole("button", { name: "Attach intro.mp4" }))
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    await save()
    await waitFor(() => expect(patches(calls)).toEqual([{ mediaId: "f1" }]))
    await screen.findByText("Saved")

    await userEvent.click(screen.getByRole("button", { name: "Remove file" }))
    await save()
    await waitFor(() => expect(patches(calls)[1]).toEqual({ mediaId: null }))
    expect(screen.getByText("No file attached.")).toBeInTheDocument()
  })

  it("uploads a file and attaches it, after checking it in the browser", async () => {
    reply = (m, u) => {
      if (m === "get" && u.startsWith("/media?")) return { data: { items: [], total: 0, page: 1, pageSize: 10 } }
      if (m === "post" && u === "/media/upload") return { status: 201, data: { id: "f9", filename: "notes.pdf", mimeType: "application/pdf", size: 3 } }
      return undefined
    }
    const calls = setup()
    await userEvent.click(await screen.findByRole("button", { name: "Choose file" }))
    expect(await screen.findByText("No files yet")).toBeInTheDocument()
    const input = screen.getByLabelText("File to upload")
    await userEvent.upload(input, new File(["x"], "a.exe", { type: "application/x-msdownload" }), { applyAccept: false })
    expect(await screen.findByRole("alert")).toHaveTextContent(/not allowed/)
    expect(calls.some((c) => c.method === "post")).toBe(false)
    await userEvent.upload(input, new File(["abc"], "notes.pdf", { type: "application/pdf" }))
    expect(await screen.findByText("notes.pdf")).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument())
  })

  it("offers a retry when the library cannot be loaded", async () => {
    reply = (m, u) => (m === "get" && u.startsWith("/media?") ? { status: 503, data: { message: "Object storage is not configured" } } : undefined)
    setup()
    await userEvent.click(await screen.findByRole("button", { name: "Choose file" }))
    expect(await screen.findByRole("alert")).toHaveTextContent("Object storage is not configured")
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument()
  })
})

describe("lesson fields", () => {
  it("clears a due date with null", async () => {
    Object.assign(course.modules![0]!.lessons![0]!, { type: "ASSIGNMENT", assignment: { id: "a1", prompt: "Essay", dueDate: "2030-05-01T12:00:00.000Z" } })
    reply = (m) => (m === "patch" ? { data: { ...course.modules![0]!.lessons![0]!, assignment: { id: "a1", prompt: "Essay", dueDate: null } } } : undefined)
    const calls = setup()
    expect((await screen.findByLabelText<HTMLInputElement>("Due date (optional)")).value).not.toBe("")
    await userEvent.click(screen.getByRole("button", { name: "Clear due date" }))
    await save()
    await waitFor(() => expect(patches(calls)).toEqual([{ assignment: { prompt: "Essay", dueDate: null } }]))
  })

  it("explains what will happen with a video address", async () => {
    course.modules![0]!.lessons![0]!.type = "VIDEO"
    const calls = setup()
    const url = await screen.findByLabelText("Video URL")
    fireEvent.change(url, { target: { value: "https://youtu.be/dQw4w9WgXcQ" } })
    expect(url).toHaveAccessibleDescription(/will be embedded/)
    fireEvent.change(url, { target: { value: "https://a.co/v.mp4" } })
    expect(url).toHaveAccessibleDescription(/will be played/)
    fireEvent.change(url, { target: { value: "https://a.co/page" } })
    expect(url).toHaveAccessibleDescription(/get a link/)
    fireEvent.change(url, { target: { value: "a.co/page" } })
    expect(url).toHaveAccessibleDescription(/not a valid web address/)
    await save()
    expect(await screen.findByRole("alert")).toHaveTextContent(/not a valid web address/)
    expect(patches(calls)).toEqual([])
  })

  it("formats the selection and previews the result", async () => {
    setup()
    const area = await content()
    area.setSelectionRange(0, 7)
    await userEvent.click(screen.getByRole("button", { name: "Bold" }))
    expect(area).toHaveValue("**Welcome** text")
    expect(area.value.slice(area.selectionStart, area.selectionEnd)).toBe("Welcome")
    await userEvent.click(screen.getByRole("button", { name: "Preview" }))
    expect(within(screen.getByRole("region", { name: "Preview" })).getByText("Welcome").tagName).toBe("STRONG")
  })
})

describe("publishing", () => {
  it("asks before a course without lessons is published", async () => {
    course.modules = []
    reply = (m, u) => { if (m !== "post" || u !== "/courses/c1/publish") return undefined; course.published = true; return { data: course } }
    const calls = setup()
    await userEvent.click(await screen.findByRole("button", { name: "Publish course" }))
    expect(calls.some((c) => c.method === "post")).toBe(false)
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Publish anyway" }))
    expect(await screen.findByText("Course published")).toBeInTheDocument()
  })
})
