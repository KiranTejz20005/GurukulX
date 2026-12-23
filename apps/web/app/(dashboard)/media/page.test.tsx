import { describe, it, expect, vi } from "vitest"
import { screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { fakeApi, makeAuth, renderPage } from "@/test/pages"
import MediaPage from "./page"

let auth = makeAuth("INSTRUCTOR")
vi.mock("@/providers/AuthProvider", () => ({ useAuth: () => auth }))

const storage = { totalBytes: 1024, count: 0, limitBytes: 1024 * 1024 }
const emptyList = { items: [], total: 0, page: 1, pageSize: 24 }

describe("media upload", () => {
  it("rejects disallowed files in the UI without calling the API", async () => {
    const calls = fakeApi((m, u) => (u === "/media/storage" ? { data: storage } : m === "get" && u.startsWith("/media?") ? { data: emptyList } : undefined))
    renderPage(<MediaPage />)
    await screen.findByText(/no media yet/i)
    const input = document.getElementById("media-file") as HTMLInputElement
    await userEvent.upload(input, new File(["x"], "virus.exe", { type: "application/x-msdownload" }), { applyAccept: false })
    expect(await screen.findByRole("alert")).toHaveTextContent(/virus\.exe: this file type is not allowed/)
    expect(calls.some((c) => c.method === "post")).toBe(false)
  })

  it("uploads a valid file as multipart and shows it finished", async () => {
    const calls = fakeApi((m, u) => {
      if (u === "/media/storage") return { data: storage }
      if (m === "get" && u.startsWith("/media?")) return { data: emptyList }
      if (m === "post" && u === "/media/upload") return { status: 201, data: { id: "m1", filename: "pic.png" } }
      return undefined
    })
    renderPage(<MediaPage />)
    await screen.findByText(/no media yet/i)
    await userEvent.upload(document.getElementById("media-file") as HTMLInputElement, new File(["abc"], "pic.png", { type: "image/png" }))
    await waitFor(() => expect(screen.getByText("Uploaded")).toBeInTheDocument())
    const post = calls.find((c) => c.method === "post" && c.url === "/media/upload")
    expect(post?.body).toBeInstanceOf(FormData)
    expect((post?.body as FormData).get("file")).toBeInstanceOf(File)
  })

  it("hides upload for students", async () => {
    auth = makeAuth("STUDENT")
    fakeApi((m, u) => (u === "/media/storage" ? { data: storage } : m === "get" && u.startsWith("/media?") ? { data: emptyList } : undefined))
    renderPage(<MediaPage />)
    await screen.findByText(/no media yet/i)
    expect(screen.queryByRole("button", { name: /upload files/i })).not.toBeInTheDocument()
  })
})

describe("media library", () => {
  const item = { id: "m1", filename: "intro.mp4", mimeType: "video/mp4", size: 10, createdAt: "2026-01-01T00:00:00.000Z" }

  it("shows why a file used by a lesson cannot be deleted, and forgets it for the next file", async () => {
    auth = makeAuth("INSTRUCTOR")
    const message = 'This file is used by "Welcome". Remove it from the lesson first.'
    fakeApi((m, u) => {
      if (u === "/media/storage") return { data: storage }
      if (m === "get" && u.startsWith("/media?")) return { data: { ...emptyList, items: [item, { ...item, id: "m2", filename: "other.mp4" }], total: 2 } }
      if (m === "delete" && u === "/media/m1") return { status: 409, data: { message } }
      return undefined
    })
    renderPage(<MediaPage />)
    await userEvent.click(await screen.findByRole("button", { name: "Delete intro.mp4" }))
    await userEvent.click(screen.getByRole("button", { name: "Delete" }))
    expect(await screen.findByRole("alert")).toHaveTextContent(message)
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }))
    await userEvent.click(screen.getByRole("button", { name: "Delete other.mp4" }))
    expect(screen.queryByRole("alert")).not.toBeInTheDocument()
  })

  it("goes back a page after the last file of the last page is deleted", async () => {
    auth = makeAuth("INSTRUCTOR")
    let total = 25
    fakeApi((m, u) => {
      if (u === "/media/storage") return { data: storage }
      if (m === "get" && u.startsWith("/media?")) {
        const second = u.includes("page=2")
        return { data: { items: second ? (total === 25 ? [item] : []) : [{ ...item, id: "m0", filename: "first.mp4" }], total, page: second ? 2 : 1, pageSize: 24 } }
      }
      if (m === "delete" && u === "/media/m1") { total = 24; return { data: { deleted: true } } }
      return undefined
    })
    renderPage(<MediaPage />)
    await userEvent.click(await screen.findByRole("button", { name: "Next" }))
    await userEvent.click(await screen.findByRole("button", { name: "Delete intro.mp4" }))
    await userEvent.click(screen.getByRole("button", { name: "Delete" }))
    expect(await screen.findByText("first.mp4")).toBeInTheDocument()
  })

  it("does not claim the library is empty when only the filter matches nothing", async () => {
    auth = makeAuth("INSTRUCTOR")
    fakeApi((m, u) => (u === "/media/storage" ? { data: storage } : m === "get" && u.startsWith("/media?") ? { data: u.includes("type=image") ? emptyList : { ...emptyList, items: [item], total: 1 } } : undefined))
    renderPage(<MediaPage />)
    await screen.findByText("intro.mp4")
    await userEvent.click(screen.getByRole("button", { name: "Images" }))
    expect(await screen.findByText("No files of this kind")).toBeInTheDocument()
    expect(screen.queryByText(/no media yet/i)).not.toBeInTheDocument()
  })
})
