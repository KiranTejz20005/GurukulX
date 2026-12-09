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
