import { beforeEach, describe, expect, it, vi } from "vitest"
import { screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { fakeApi, makeAuth, renderPage } from "@/test/pages"
import SettingsPage from "./page"

let auth = makeAuth("ADMIN")
vi.mock("@/providers/AuthProvider", () => ({ useAuth: () => auth }))
const refresh = vi.hoisted(() => vi.fn<() => Promise<string>>())
vi.mock("@/lib/http", async (original) => ({ ...(await original<typeof import("@/lib/http")>()), refreshAccessToken: refresh }))

const stored = { id: "w1", name: "Acme", slug: "acme", customDomain: "learn.acme.com", branding: null }

/** Behaves like the API: a saved change is what the next read returns. */
function workspaceApi(patch?: { status: number; data: unknown }) {
  let ws: Record<string, unknown> = { ...stored }
  return fakeApi((m, u, c) => {
    if (u !== "/workspaces/current") return undefined
    if (m === "patch") {
      if (patch) return patch
      ws = { ...ws, ...(JSON.parse(c.data as string) as object) }
    }
    return { data: ws }
  })
}
const patches = (calls: ReturnType<typeof fakeApi>) => calls.filter((c) => c.method === "patch").map((c) => c.body)
const save = () => screen.getByRole("button", { name: "Save settings" })

describe("workspace settings", () => {
  beforeEach(() => { auth = makeAuth("ADMIN"); refresh.mockReset().mockResolvedValue("token") })

  it("sends only what changed and renews the session so menu links use the new address", async () => {
    const calls = workspaceApi()
    renderPage(<SettingsPage />)
    const slug = await screen.findByLabelText("Public address")
    expect(save()).toBeDisabled()
    await userEvent.clear(slug)
    await userEvent.type(slug, "Acme-Academy")
    expect(screen.getByText("You have unsaved changes.")).toBeInTheDocument()
    expect(screen.getByText(/Existing links to \/acme will stop working/)).toBeInTheDocument()
    await userEvent.click(save())
    expect(await screen.findByText("Settings saved.")).toBeInTheDocument()
    expect(patches(calls)).toEqual([{ slug: "acme-academy" }])
    expect(refresh).toHaveBeenCalledTimes(1)
    expect(slug).toHaveValue("acme-academy")
    expect(save()).toBeDisabled()
  })

  it("clears the custom domain with null and leaves the session alone", async () => {
    const calls = workspaceApi()
    renderPage(<SettingsPage />)
    await userEvent.clear(await screen.findByLabelText(/Custom domain/))
    await userEvent.click(save())
    await screen.findByText("Settings saved.")
    expect(patches(calls)).toEqual([{ customDomain: null }])
    expect(refresh).not.toHaveBeenCalled()
  })

  it.each(["ab", "-acme", "acme-", "my academy", "a".repeat(41)])("does not send the invalid address %s", async (value) => {
    const calls = workspaceApi()
    renderPage(<SettingsPage />)
    const slug = await screen.findByLabelText("Public address")
    slug.removeAttribute("maxlength")
    await userEvent.clear(slug)
    await userEvent.type(slug, `${value}{Enter}`)
    expect(screen.getByText(/Use 3 to 40 lowercase letters/)).toBeInTheDocument()
    expect(save()).toBeDisabled()
    expect(patches(calls)).toHaveLength(0)
  })

  it("shows a refusal from the API, such as a reserved address", async () => {
    workspaceApi({ status: 400, data: { message: ["That slug is reserved"] } })
    renderPage(<SettingsPage />)
    const slug = await screen.findByLabelText("Public address")
    await userEvent.clear(slug)
    await userEvent.type(slug, "admin")
    await userEvent.click(save())
    expect(await screen.findByRole("alert")).toHaveTextContent("That slug is reserved")
    expect(slug).toHaveValue("admin")
  })

  it("says so when the change is saved but the menu could not be updated", async () => {
    refresh.mockRejectedValue(new Error("offline"))
    workspaceApi()
    renderPage(<SettingsPage />)
    await userEvent.type(await screen.findByLabelText("Workspace name"), " Ltd")
    await userEvent.click(save())
    expect(await screen.findByText(/Settings saved. Reload the page/)).toBeInTheDocument()
  })

  it("deletes only after the address is typed, then signs out", async () => {
    const logout = vi.fn(async () => undefined)
    auth = makeAuth("ADMIN", { logout })
    const calls = workspaceApi()
    renderPage(<SettingsPage />)
    await userEvent.click(await screen.findByRole("button", { name: "Delete workspace" }))
    const dialog = within(screen.getByRole("dialog"))
    const button = dialog.getByRole("button", { name: "Delete permanently" })
    await userEvent.type(dialog.getByLabelText("Workspace address"), "acm")
    expect(button).toBeDisabled()
    await userEvent.type(dialog.getByLabelText("Workspace address"), "e")
    await userEvent.click(button)
    await waitFor(() => expect(logout).toHaveBeenCalledTimes(1))
    expect(calls.find((c) => c.method === "delete")?.body).toEqual({ confirmSlug: "acme" })
  })
})
