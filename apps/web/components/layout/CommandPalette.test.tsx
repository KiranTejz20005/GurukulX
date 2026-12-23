import * as React from "react"
import { existsSync } from "node:fs"
import path from "node:path"
import { describe, it, expect, vi, beforeEach } from "vitest"
import { render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { makeAuth } from "@/test/pages"
import type { Role } from "@/lib/auth-types"
import { CommandPalette } from "./CommandPalette"

let auth = makeAuth("ADMIN")
const push = vi.fn()
vi.mock("@/providers/AuthProvider", () => ({ useAuth: () => auth }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace: vi.fn(), refresh: vi.fn() }), usePathname: () => "/" }))

const onOpenChange = vi.fn()
function open(role: Role) {
  auth = makeAuth(role)
  render(<CommandPalette isOpen onOpenChange={onOpenChange} />)
  return screen.getByRole("combobox", { name: "Search pages and actions" })
}
const has = (name: RegExp) => screen.queryByRole("option", { name }) !== null

describe("command palette", () => {
  beforeEach(() => { localStorage.clear(); push.mockClear(); onOpenChange.mockClear() })

  it("lists only what each role can open", () => {
    open("STUDENT")
    for (const n of [/^My learning/, /^Certificates/, /^Programs/, /^Your account/, /^Community/]) expect(has(n)).toBe(true)
    for (const n of [/^Grading/, /^Webhooks/, /^Media/, /^Settings/, /^Create a course/, /^Dashboard/]) expect(has(n)).toBe(false)
  })

  it("adds staff and admin pages by role", () => {
    open("INSTRUCTOR")
    expect(has(/^Grading/)).toBe(true)
    expect(has(/^Create a course/)).toBe(true)
    expect(has(/^Webhooks/)).toBe(false)
  })

  it("promises no AI features", () => {
    open("ADMIN")
    expect(has(/^Webhooks/)).toBe(true)
    expect(document.body.textContent).not.toMatch(/AI[- ]?(powered|assist|course)/i)
  })

  it("works with the keyboard and remembers recent entries", async () => {
    const input = open("ADMIN")
    expect(input).toHaveFocus()
    await userEvent.type(input, "gradi")
    expect(screen.getAllByRole("option")).toHaveLength(1)
    await userEvent.keyboard("{Enter}")
    expect(push).toHaveBeenCalledWith("/grading")
    expect(onOpenChange).toHaveBeenCalledWith(false)
    expect(JSON.parse(localStorage.getItem("gurukulx_recent_commands")!)).toEqual(["/grading"])
  })

  it("wraps around with the arrow keys and tells assistive technology which option is active", async () => {
    const input = open("STUDENT")
    const options = screen.getAllByRole("option")
    expect(input).toHaveAttribute("aria-activedescendant", options[0]!.id)
    await userEvent.keyboard("{ArrowUp}")
    expect(input).toHaveAttribute("aria-activedescendant", options.at(-1)!.id)
    await userEvent.keyboard("{ArrowDown}{ArrowDown}")
    expect(options[1]).toHaveAttribute("aria-selected", "true")
  })

  it("Enter on a button next to the field does not run the selected entry", async () => {
    localStorage.setItem("gurukulx_recent_commands", JSON.stringify(["/learn"]))
    open("ADMIN")
    expect(within(screen.getByRole("group", { name: "Recent" })).getAllByRole("option")).toHaveLength(1)
    screen.getByRole("button", { name: "Clear recent" }).focus()
    await userEvent.keyboard("{Enter}")
    expect(push).not.toHaveBeenCalled()
    expect(screen.queryByRole("group", { name: "Recent" })).not.toBeInTheDocument()
  })

  it.each(["{broken", '"text"', '["Courses Library", 3]', '["/webhooks"]'])("ignores unusable or forbidden saved entries: %s", (saved) => {
    localStorage.setItem("gurukulx_recent_commands", saved)
    open("STUDENT")
    expect(screen.queryByRole("group", { name: "Recent" })).not.toBeInTheDocument()
    expect(has(/^My learning/)).toBe(true)
  })

  it("says when nothing matches", async () => {
    await userEvent.type(open("ADMIN"), "zzzz")
    expect(screen.getByRole("status")).toHaveTextContent('No page or action matches "zzzz".')
  })

  it("action targets exist as pages", async () => {
    open("ADMIN")
    for (const name of [/^Create a course/, /^Create a program/, /^Upload media/, /^Invite people/, /^Create a forum/, /^Your account/]) {
      await userEvent.click(screen.getByRole("option", { name }))
    }
    for (const [url] of push.mock.calls as [string][]) {
      expect(existsSync(path.join(process.cwd(), "app/(dashboard)", url, "page.tsx")), url).toBe(true)
    }
    expect(push).toHaveBeenCalledTimes(6)
  })
})
