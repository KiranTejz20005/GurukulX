import { describe, it, expect, beforeEach } from "vitest"
import { act, renderHook } from "@testing-library/react"
import { THEME_KEY, THEME_SCRIPT } from "@/components/layout/theme-script"
import { useTheme } from "./useTheme"

let systemDark = false
let onChange: Array<() => void> = []
const isDark = () => document.documentElement.classList.contains("dark")
const runScript = () => new Function(THEME_SCRIPT)()

beforeEach(() => {
  localStorage.clear()
  onChange = []
  systemDark = false
  document.documentElement.className = "dark"
  window.matchMedia = ((query: string) => ({
    media: query,
    get matches() { return systemDark },
    addEventListener: (_: string, l: () => void) => onChange.push(l),
    removeEventListener: () => undefined,
  })) as unknown as typeof window.matchMedia
})

describe("theme", () => {
  it.each([
    [null, false, true],
    ["dark", false, true],
    ["light", true, false],
    ["system", false, false],
    ["system", true, true],
    ["nonsense", false, true],
  ])("before the first paint: saved %s, device dark %s, page dark %s", (saved, device, dark) => {
    if (saved) localStorage.setItem(THEME_KEY, saved)
    systemDark = device
    runScript()
    expect(isDark()).toBe(dark)
  })

  it("system follows later device changes; a fixed choice does not", () => {
    localStorage.setItem(THEME_KEY, "system")
    runScript()
    systemDark = true
    onChange.forEach((l) => l())
    expect(isDark()).toBe(true)
    localStorage.setItem(THEME_KEY, "light")
    onChange.forEach((l) => l())
    expect(isDark()).toBe(false)
  })

  it("saves the choice and tells every component that shows it", () => {
    const a = renderHook(() => useTheme())
    const b = renderHook(() => useTheme())
    expect(a.result.current.theme).toBe("dark")
    act(() => a.result.current.setTheme("light"))
    expect(b.result.current.theme).toBe("light")
    expect(localStorage.getItem(THEME_KEY)).toBe("light")
    expect(isDark()).toBe(false)
  })
})
