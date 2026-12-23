import { describe, it, expect, vi, beforeEach } from "vitest"
import { screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { fakeApi, makeAuth, renderPage } from "@/test/pages"
import VerifyLookupPage from "./page"
import VerifyCertificatePage from "./[number]/page"

const push = vi.fn()
vi.mock("@/providers/AuthProvider", () => ({ useAuth: () => makeAuth(null) }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }), useParams: () => ({ number: "GX-2026-AAA" }) }))

const check = { valid: true, certificateNumber: "GX-2026-AAA", status: "ACTIVE", recipientName: "Asha Rao", courseTitle: "Fire safety", organization: "Acme", issuedAt: "2026-01-02T12:00:00Z", expiresAt: null }

describe("certificate verification", () => {
  beforeEach(() => push.mockClear())

  it("opens the result for a typed number", async () => {
    renderPage(<VerifyLookupPage />)
    expect(screen.getByRole("button", { name: "Verify" })).toBeDisabled()
    await userEvent.type(screen.getByLabelText("Certificate number"), " gx-2026-aaa {Enter}")
    expect(push).toHaveBeenCalledWith("/verify/GX-2026-AAA")
  })

  it("shows who earned a valid certificate", async () => {
    const calls = fakeApi(() => ({ data: check }))
    renderPage(<VerifyCertificatePage />)
    expect(await screen.findByRole("heading", { name: "This certificate is valid" })).toBeInTheDocument()
    expect(screen.getByRole("status")).toHaveTextContent(/Asha Rao.*Fire safety.*Acme/)
    expect(calls[0]?.url).toBe("/public/certificates/GX-2026-AAA")
  })

  it.each([
    [{ status: "EXPIRED", expiresAt: "2021-01-01T00:00:00Z" }, "This certificate has expired"],
    [{ status: "REVOKED" }, "This certificate was revoked"],
    // the server says no although this computer would not know why
    [{ status: "ACTIVE", expiresAt: "2999-01-01T00:00:00Z" }, "This certificate is not valid"],
  ])("never calls an invalid certificate valid: %o", async (over, heading) => {
    fakeApi(() => ({ data: { ...check, valid: false, ...over } }))
    renderPage(<VerifyCertificatePage />)
    expect(await screen.findByRole("heading", { name: heading })).toBeInTheDocument()
    expect(screen.queryByRole("heading", { name: "This certificate is valid" })).not.toBeInTheDocument()
  })

  it("tells an unknown number apart from a failed check", async () => {
    let status = 503
    fakeApi(() => ({ status, data: { message: status === 404 ? "Certificate not found" : "Unavailable" } }))
    renderPage(<VerifyCertificatePage />)
    expect(await screen.findByRole("alert")).toHaveTextContent("Unavailable")
    expect(screen.queryByText("Certificate not found")).not.toBeInTheDocument()
    status = 404
    await userEvent.click(screen.getByRole("button", { name: "Try again" }))
    expect(await screen.findByRole("heading", { name: "Certificate not found" })).toBeInTheDocument()
  })
})
