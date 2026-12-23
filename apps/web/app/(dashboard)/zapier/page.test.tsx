import { describe, expect, it, vi } from "vitest"
import { render, screen } from "@testing-library/react"
import { makeAuth } from "@/test/pages"
import McpPage from "../mcp/page"
import ZapierPage from "./page"

vi.mock("@/providers/AuthProvider", () => ({ useAuth: () => makeAuth("ADMIN") }))

describe.each([
  ["Zapier", ZapierPage, /There is no GurukulX app in Zapier or Make/],
  ["MCP", McpPage, /has no Model Context Protocol \(MCP\) server/],
] as const)("%s page", (_, Page, status) => {
  it("says what does not exist and links to what does", () => {
    render(<Page />)
    expect(screen.getByText(status)).toBeInTheDocument()
    expect(screen.getByRole("link", { name: /webhooks/i })).toHaveAttribute("href", "/webhooks")
    expect(screen.getByRole("link", { name: "API keys" })).toHaveAttribute("href", "/api-settings")
  })
})
