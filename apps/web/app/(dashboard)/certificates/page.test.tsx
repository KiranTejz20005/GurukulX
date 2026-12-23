import { describe, it, expect, vi, beforeEach } from "vitest"
import { screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { fakeApi, makeAuth, renderPage } from "@/test/pages"
import CertificatesPage from "./page"
import CertificatePage from "./[number]/page"

let auth = makeAuth("STUDENT")
vi.mock("@/providers/AuthProvider", () => ({ useAuth: () => auth }))
vi.mock("next/navigation", () => ({ useParams: () => ({ number: "GX-2026-AAA" }) }))

const cert = { id: "c1", certificateNumber: "GX-2026-AAA", issuedAt: "2026-01-02T12:00:00Z", expiresAt: null, status: "ACTIVE", course: { id: "co1", title: "Fire safety" } }
const detail = { ...cert, user: { id: "u1", name: "Asha Rao" }, organization: { name: "Acme", branding: { logoUrl: "https://cdn.test/logo.png" } } }

describe("certificates list", () => {
  beforeEach(() => { auth = makeAuth("STUDENT") })

  it("shows the state of each certificate, also when only the date has passed", async () => {
    fakeApi((m, u) => (u.startsWith("/enrollments/certificates/me") ? { data: { items: [cert, { ...cert, id: "c2", certificateNumber: "GX-2020-BBB", expiresAt: "2021-01-01T00:00:00Z", course: { id: "co2", title: "First aid" } }], total: 2 } } : undefined))
    renderPage(<CertificatesPage />)
    const [first, second] = await screen.findAllByRole("listitem")
    expect(within(first!).getByText("Valid")).toBeInTheDocument()
    expect(within(second!).getByText("Expired")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "View certificate for Fire safety" })).toHaveAttribute("href", "/certificates/GX-2026-AAA")
  })

  it("has an empty state, and an error state with retry", async () => {
    let ok = false
    fakeApi(() => (ok ? { data: { items: [], total: 0 } } : { status: 500, data: { message: "Down" } }))
    renderPage(<CertificatesPage />)
    expect(await screen.findByRole("alert")).toHaveTextContent("Down")
    ok = true
    await userEvent.click(screen.getByRole("button", { name: "Try again" }))
    expect(await screen.findByText("No certificates yet")).toBeInTheDocument()
  })
})

describe("certificate page", () => {
  it("shows the certificate with its public address and prints it", async () => {
    const print = vi.spyOn(window, "print").mockImplementation(() => undefined)
    fakeApi((m, u) => (u === "/enrollments/certificates/GX-2026-AAA" ? { data: detail } : undefined))
    renderPage(<CertificatePage />)
    const sheet = await screen.findByRole("article", { name: "Certificate" })
    expect(sheet).toHaveTextContent(/Acme.*Asha Rao.*Fire safety/)
    expect(sheet).toHaveTextContent(`${window.location.origin}/verify/GX-2026-AAA`)
    expect(sheet).not.toHaveTextContent(/expired|revoked/i)
    expect(document.title).toBe("Certificate GX-2026-AAA")
    await userEvent.click(screen.getByRole("button", { name: /print or save as pdf/i }))
    expect(print).toHaveBeenCalledTimes(1)
    print.mockRestore()
  })

  it("copies the verification link", async () => {
    const user = userEvent.setup()
    fakeApi(() => ({ data: detail }))
    renderPage(<CertificatePage />)
    await user.click(await screen.findByRole("button", { name: "Copy link" }))
    expect(await screen.findByRole("button", { name: "Copied" })).toBeInTheDocument()
    expect(await navigator.clipboard.readText()).toBe(`${window.location.origin}/verify/GX-2026-AAA`)
  })

  it.each([
    [{ status: "REVOKED" }, /was revoked/i],
    [{ expiresAt: "2021-01-01T00:00:00Z" }, /expired on/i],
    [{ status: "EXPIRED", expiresAt: "2999-01-01T00:00:00Z" }, /replaced by a newer one/i],
  ])("prints the reason on a certificate that no longer counts: %o", async (over, text) => {
    fakeApi(() => ({ data: { ...detail, ...over } }))
    renderPage(<CertificatePage />)
    expect(await screen.findByRole("article", { name: "Certificate" })).toHaveTextContent(text)
  })

  it("explains a missing certificate and offers nothing to print", async () => {
    fakeApi(() => ({ status: 404, data: { message: "Certificate not found" } }))
    renderPage(<CertificatePage />)
    expect(await screen.findByRole("heading", { name: "Certificate not found" })).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: /print/i })).not.toBeInTheDocument()
  })
})
