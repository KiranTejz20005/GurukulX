import { describe, it, expect, vi } from "vitest"
import { screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { fakeApi, makeAuth, renderPage } from "@/test/pages"
import DashboardHome from "./page"

const push = vi.fn()
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace: vi.fn() }) }))
vi.mock("@/providers/AuthProvider", () => ({ useAuth: () => makeAuth("INSTRUCTOR") }))

describe("create a course from an outline", () => {
  it("continues with the same course when adding a module failed", async () => {
    let failOnce = true
    const calls = fakeApi((m, u, c) => {
      if (m === "post" && u === "/courses") return { data: { id: "c1" } }
      if (m === "patch" && u === "/courses/c1") return { data: { id: "c1" } }
      if (m === "post" && u === "/courses/c1/modules") {
        if (String(c.data).includes("Core features") && failOnce) {
          failOnce = false
          return { status: 500, data: { message: "Temporarily unavailable" } }
        }
        return { data: { id: "m" } }
      }
    })
    renderPage(<DashboardHome />)
    await userEvent.click(screen.getByRole("radio", { name: /Product 101/ }))
    await userEvent.type(screen.getByLabelText("Course title"), "Intro")
    await userEvent.click(screen.getByRole("button", { name: "Create and open builder" }))
    expect(await screen.findByText("Temporarily unavailable")).toBeInTheDocument()
    await userEvent.click(screen.getByRole("button", { name: "Create and open builder" }))
    await waitFor(() => expect(push).toHaveBeenCalledWith("/courses/c1/builder"))
    expect(calls.filter((c) => c.method === "post" && c.url === "/courses")).toHaveLength(1)
    expect(calls.filter((c) => c.url === "/courses/c1/modules").map((c) => (c.body as { title: string }).title)).toEqual([
      "Getting started", "Core features", "Core features", "Next steps",
    ])
  })
})
