"use client"

import * as React from "react"
import { THEME_KEY } from "@/components/layout/theme-script"

export type Theme = "light" | "dark" | "system"

const listeners = new Set<() => void>()
/** Used when the browser blocks localStorage: the choice then lasts until the page is reloaded. */
let unsaved: Theme | null = null

function readTheme(): Theme {
  if (unsaved) return unsaved
  try {
    const saved = localStorage.getItem(THEME_KEY)
    if (saved === "light" || saved === "system") return saved
  } catch {
    /* storage unavailable */
  }
  return "dark"
}

function applyTheme(t: Theme) {
  const dark = t === "system" ? window.matchMedia("(prefers-color-scheme: dark)").matches : t === "dark"
  document.documentElement.classList.toggle("dark", dark)
}

function subscribe(onChange: () => void) {
  listeners.add(onChange)
  window.addEventListener("storage", onChange)
  return () => {
    listeners.delete(onChange)
    window.removeEventListener("storage", onChange)
  }
}

function setTheme(next: Theme) {
  try {
    localStorage.setItem(THEME_KEY, next)
    unsaved = null
  } catch {
    unsaved = next
  }
  applyTheme(next)
  listeners.forEach((l) => l())
}

/** The first paint and later changes of the device setting are handled by THEME_SCRIPT in app/layout.tsx. */
export function useTheme() {
  const theme = React.useSyncExternalStore<Theme>(subscribe, readTheme, () => "dark")
  return { theme, setTheme }
}
