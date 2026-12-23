import { describe, expect, it, vi } from "vitest"
import { fireEvent, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { fakeApi, makeAuth, renderPage } from "@/test/pages"
import BrandingEditorPage from "./page"

vi.mock("@/providers/AuthProvider", () => ({ useAuth: () => makeAuth("ADMIN") }))

function brandingApi(branding: object | null) {
  let ws = { id: "w1", name: "Acme", slug: "acme", branding }
  return fakeApi((m, u, c) => {
    if (u !== "/workspaces/current") return undefined
    if (m === "patch") ws = { ...ws, ...(JSON.parse(c.data as string) as { branding: object }) }
    return { data: ws }
  })
}
const sent = (calls: ReturnType<typeof fakeApi>) => calls.filter((c) => c.method === "patch").map((c) => c.body)

describe("branding editor", () => {
  it("sends only known fields with a value and does not invent colors", async () => {
    const calls = brandingApi({ tagline: "Old", fontFamily: "Lora", legacyField: "x" })
    renderPage(<BrandingEditorPage />)
    const tagline = await screen.findByLabelText("Tagline")
    expect(screen.getByLabelText("Font")).toHaveValue("Lora")
    expect(screen.getByRole("button", { name: "Save branding" })).toBeDisabled()
    await userEvent.clear(tagline)
    await userEvent.type(screen.getByLabelText("Display name"), "Acme Academy")
    await userEvent.click(screen.getByRole("button", { name: "Save branding" }))
    expect(await screen.findByText("Branding saved.")).toBeInTheDocument()
    expect(sent(calls)).toEqual([{ branding: { displayName: "Acme Academy", fontFamily: "Lora" } }])
  })

  it("shows short hex colors correctly and lets a color be cleared", async () => {
    const calls = brandingApi({ primaryColor: "#0af" })
    renderPage(<BrandingEditorPage />)
    const color = await screen.findByLabelText("Primary color")
    expect(color).toHaveValue("#00aaff")
    fireEvent.change(color, { target: { value: "#112233" } })
    await userEvent.click(screen.getByRole("button", { name: "Clear primary color" }))
    await userEvent.click(screen.getByRole("button", { name: "Save branding" }))
    await screen.findByText("Branding saved.")
    expect(sent(calls)).toEqual([{ branding: {} }])
  })
})
