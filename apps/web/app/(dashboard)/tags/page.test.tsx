import { describe, it, expect, vi, beforeEach } from "vitest"
import { screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { fakeApi, makeAuth, renderPage } from "@/test/pages"
import TagsPage from "./page"

let auth = makeAuth("INSTRUCTOR")
vi.mock("@/providers/AuthProvider", () => ({ useAuth: () => auth }))

const group = { id: "g1", name: "Level", description: "How hard", selectionMode: "SINGLE", tags: [{ id: "t1", name: "Old", groupId: "g1" }] }
const serve = () => fakeApi((m, u) => {
  if (m === "get" && u === "/tags/groups") return { data: [group] }
  if (m === "get" && u === "/tags") return { data: [{ id: "t2", name: "Loose", groupId: null }, { id: "t1", name: "Old", color: "#112233", groupId: "g1" }] }
  if (m === "put" && u === "/tags/groups/g1") return { data: group }
  if (m === "put" && u === "/tags/t1") return { data: {} }
  return undefined
})

describe("tags page", () => {
  beforeEach(() => { auth = makeAuth("INSTRUCTOR") })

  it("shows tags under their group and the others as ungrouped", async () => {
    serve()
    renderPage(<TagsPage />)
    expect(within(await screen.findByRole("region", { name: "Level" })).getByText("Old")).toBeInTheDocument()
    expect(within(screen.getByRole("region", { name: "Ungrouped" })).getByText("Loose")).toBeInTheDocument()
  })

  it("can take a tag out of its group", async () => {
    const calls = serve()
    renderPage(<TagsPage />)
    await userEvent.click(await screen.findByRole("button", { name: "Edit tag Old" }))
    await userEvent.selectOptions(screen.getByLabelText("Group"), "No group")
    await userEvent.click(screen.getByRole("button", { name: "Save tag" }))
    await waitFor(() => expect(calls.find((c) => c.method === "put")?.body).toEqual({ name: "Old", color: "#112233", groupId: null }))
  })

  it("can remove the description of a group", async () => {
    const calls = serve()
    renderPage(<TagsPage />)
    await userEvent.click(await screen.findByRole("button", { name: "Edit group Level" }))
    await userEvent.clear(screen.getByLabelText("Description"))
    await userEvent.click(screen.getByRole("button", { name: "Save group" }))
    await waitFor(() => expect(calls.find((c) => c.method === "put")?.body).toEqual({ name: "Level", description: "", selectionMode: "SINGLE" }))
    expect(await screen.findByText("Saved.")).toBeInTheDocument()
  })

  it("is read only for learners", async () => {
    auth = makeAuth("STUDENT")
    serve()
    renderPage(<TagsPage />)
    await screen.findByText("Old")
    expect(screen.queryByRole("button")).not.toBeInTheDocument()
    expect(screen.queryByText(/assign tags/i)).not.toBeInTheDocument()
  })
})
