import { describe, it, expect, vi, beforeEach } from "vitest"
import { screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { fakeApi, makeAuth, renderPage } from "@/test/pages"
import LearnPage from "./page"

const push = vi.fn()
vi.mock("@/providers/AuthProvider", () => ({ useAuth: () => makeAuth("STUDENT") }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }))

const enrollment = (id: string, title: string, progress: number, completedAt: string | null) => ({ id, courseId: `co-${id}`, progress, completedAt, enrolledAt: "2026-01-01T00:00:00Z", course: { id: `co-${id}`, slug: id, title, published: true } })
const items = [enrollment("a", "Stuck course", 100, null), enrollment("b", "Done course", 100, "2026-01-05T00:00:00Z"), enrollment("c", "Open course", 40, null)]

function routes(claim: { status?: number; data?: unknown }) {
  return fakeApi((m, u) => {
    if (u.startsWith("/enrollments/me?")) return { data: { items, total: 3 } }
    if (u.startsWith("/enrollments/certificates/me")) return { data: { items: [], total: 0 } }
    if (m === "post" && u === "/enrollments/courses/co-a/certificate") return claim
    return undefined
  })
}

describe("My learning", () => {
  beforeEach(() => push.mockClear())

  it("offers to finish only a course that is done but not completed, and opens its certificate", async () => {
    const calls = routes({ data: { id: "x", certificateNumber: "GX-2026-NEW" } })
    renderPage(<LearnPage />)
    const buttons = await screen.findAllByRole("button", { name: /finish course/i })
    expect(buttons.map((b) => b.textContent)).toEqual(["Finish course: Stuck course"])
    await userEvent.dblClick(buttons[0]!)
    await waitFor(() => expect(push).toHaveBeenCalledWith("/certificates/GX-2026-NEW"))
    expect(calls.filter((c) => c.method === "post")).toHaveLength(1)
  })

  it("shows why finishing failed", async () => {
    routes({ status: 400, data: { message: "Complete the course first" } })
    renderPage(<LearnPage />)
    await userEvent.click(await screen.findByRole("button", { name: /finish course/i }))
    expect(await screen.findByRole("alert")).toHaveTextContent("Complete the course first")
    expect(push).not.toHaveBeenCalled()
  })
})
