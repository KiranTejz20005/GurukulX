import type { CSSProperties } from "react"
import type { Branding } from "./api-types"

const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i

/** "#rgb" or "#rrggbb" to "#rrggbb"; anything else is not a color this app stores. */
export function longHex(value: string | null | undefined): string | null {
  if (!value || !HEX.test(value)) return null
  return value.length === 4 ? `#${[...value.slice(1)].map((c) => c + c).join("")}` : value
}

const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number]

/** "H S% L%", the form of the theme tokens in globals.css. */
function hslToken(hex: string): string {
  const [r, g, b] = channels(hex)
  const max = Math.max(r, g, b)
  const d = max - Math.min(r, g, b)
  const l = max - d / 2
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1))
  const h = d === 0 ? 0 : max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  const n = (v: number) => Number(v.toFixed(1))
  return `${n(h * 60)} ${n(s * 100)}% ${n(l * 100)}%`
}

/** Black or white, whichever is easier to read on the color. The better one always has a contrast of at least 4.5:1. */
export function readableOn(hex: string): "#000000" | "#ffffff" {
  const [r, g, b] = channels(hex).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)) as [number, number, number]
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b
  return (luminance + 0.05) / 0.05 > 1.05 / (luminance + 0.05) ? "#000000" : "#ffffff"
}

/** Theme tokens that give buttons, progress bars and the logo letter of an academy its primary color. */
export function brandTokens(brand: Branding): CSSProperties {
  const primary = longHex(brand.primaryColor)
  if (!primary) return {}
  return { "--primary": hslToken(primary), "--primary-foreground": hslToken(readableOn(primary)) } as CSSProperties
}

/** The tint behind the welcome title. Weak enough for the page's own text colors to stay readable on any color. */
export function brandBanner(brand: Branding): CSSProperties | undefined {
  const color = longHex(brand.secondaryColor) ?? longHex(brand.primaryColor)
  return color ? { backgroundImage: `linear-gradient(to bottom, ${color}26, transparent)` } : undefined
}
