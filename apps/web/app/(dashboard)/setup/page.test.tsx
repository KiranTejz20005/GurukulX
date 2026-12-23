import { describe, it, expect, vi } from "vitest"
import { screen } from "@testing-library/react"
import { fakeApi, makeAuth, renderPage } from "@/test/pages"
import SetupPage from "./page"

let auth = makeAuth("ADMIN")
vi.mock("@/providers/AuthProvider", () => ({ useAuth: () => auth }))
const progress = { steps: [{ id: "profile", completed: true }, { id: "org", completed: false }], completedCount: 1, totalCount: 2, percentage: 50 }

describe("setup", () => {
  it.each([["ADMIN", true], ["INSTRUCTOR", false]] as const)("%s can open the branding step: %s", async (role, allowed) => {
    auth = makeAuth(role)
    fakeApi(() => ({ data: progress }))
    renderPage(<SetupPage />)
    // every role may change their own name, unlike the workspace settings
    expect(await screen.findByRole("link", { name: /Add your name/ })).toHaveAttribute("href", "/account")
    expect(screen.queryByRole("link", { name: /Brand your organization/ }) !== null).toBe(allowed)
    expect(screen.queryByText(/Only an admin can do this/) === null).toBe(allowed)
  })
})
