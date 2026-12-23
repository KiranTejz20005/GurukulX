import { describe, it, expect, vi, afterEach } from "vitest"
import { act, screen } from "@testing-library/react"
import { fakeApi, renderPage } from "@/test/pages"
import WidgetEmbedPage from "./page"

vi.mock("next/navigation", () => ({ useParams: () => ({ id: "w1" }) }))

let listeners: Array<() => void> = []
function visitorPrefersDark(matches: boolean) {
  const mq = { matches, addEventListener: (_: string, l: () => void) => { listeners.push(l) }, removeEventListener: () => undefined }
  vi.stubGlobal("matchMedia", () => mq)
  return (next: boolean) => { mq.matches = next; act(() => listeners.forEach((l) => l())) }
}

const show = async (theme: string) => {
  fakeApi(() => ({ data: { organization: "Acme", organizationSlug: "acme", theme, layout: "grid", primaryColor: "#123456", courses: [] } }))
  const { container } = renderPage(<WidgetEmbedPage />)
  await screen.findByRole("heading", { name: "Acme" })
  return container.firstElementChild!
}

describe("embedded widget theme", () => {
  afterEach(() => { listeners = []; vi.unstubAllGlobals() })

  it("follows the visitor for the system theme, also when it changes", async () => {
    const change = visitorPrefersDark(false)
    const root = await show("system")
    expect(root).toHaveClass("bg-white")
    change(true)
    expect(root).toHaveClass("bg-zinc-950")
  })

  it("keeps a fixed theme whatever the visitor prefers", async () => {
    visitorPrefersDark(false)
    expect(await show("dark")).toHaveClass("bg-zinc-950")
  })
})
