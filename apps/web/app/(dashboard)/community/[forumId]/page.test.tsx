import { describe, it, expect, vi, beforeEach } from "vitest"
import { screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { fakeApi, makeAuth, renderPage } from "@/test/pages"
import type { ForumPost } from "@/lib/api"
import ForumPage from "./page"

let auth = makeAuth("STUDENT")
vi.mock("@/providers/AuthProvider", () => ({ useAuth: () => auth }))
vi.mock("next/navigation", () => ({ useParams: () => ({ forumId: "f1" }), useRouter: () => ({ push: vi.fn() }) }))

const post = (n: number, over: Partial<ForumPost> = {}): ForumPost => ({ id: `p${n}`, content: `Post number ${n}`, createdAt: "2026-01-01T10:00:00Z", userId: `u${n}`, parentId: null, replies: [], user: { id: `u${n}`, name: `User ${n}` }, ...over })
let posts: ForumPost[] = []

function serve() {
  return fakeApi((m, u) => {
    if (m === "get" && u.startsWith("/forums/f1")) {
      const q = new URLSearchParams(u.split("?")[1])
      const page = Number(q.get("page")), size = Number(q.get("pageSize"))
      return { data: { id: "f1", title: "General", description: null, posts: posts.slice((page - 1) * size, page * size), postsTotal: posts.length, page, pageSize: size } }
    }
    if (m === "post" && u === "/forums/f1/posts") return { status: 201, data: {} }
    if (m === "delete" && u.startsWith("/forums/posts/")) { posts = posts.filter((p) => !u.endsWith(`/${p.id}`)); return { data: { deleted: true } } }
    return undefined
  })
}

describe("forum page", () => {
  beforeEach(() => { auth = makeAuth("STUDENT"); posts = [] })

  it("reaches posts beyond the first page and steps back when the last page is emptied", async () => {
    auth = makeAuth("INSTRUCTOR")
    posts = Array.from({ length: 21 }, (_, i) => post(i + 10))
    serve()
    renderPage(<ForumPage />)
    await screen.findByText("Post number 10")
    expect(screen.queryByText("Post number 30")).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole("button", { name: "Next" }))
    expect(await screen.findByText("Post number 30")).toBeInTheDocument()
    await userEvent.click(screen.getByRole("button", { name: "Delete post by User 30" }))
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Delete" }))
    expect(await screen.findByText("Post number 10")).toBeInTheDocument()
  })

  it("lets members delete only what they wrote", async () => {
    posts = [post(2, { replies: [post(1, { id: "r1", parentId: "p2", content: "My reply" })] })]
    serve()
    renderPage(<ForumPage />)
    await screen.findByText("My reply")
    expect(screen.queryByRole("button", { name: "Delete post by User 2" })).not.toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Delete forum" })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole("button", { name: "Delete reply by User 1" }))
    expect(screen.getByRole("dialog")).toHaveTextContent("Delete this reply?")
  })

  it("replies to the right post", async () => {
    posts = [post(2), post(3)]
    const calls = serve()
    renderPage(<ForumPage />)
    await userEvent.click(await screen.findByRole("button", { name: "Reply to User 3" }))
    await userEvent.type(screen.getByLabelText("Your reply"), " Thanks ")
    await userEvent.click(screen.getByRole("button", { name: "Reply" }))
    expect(await screen.findByText("Your reply was added.")).toBeInTheDocument()
    await waitFor(() => expect(calls.find((c) => c.method === "post")?.body).toEqual({ content: "Thanks", parentId: "p3" }))
  })
})
