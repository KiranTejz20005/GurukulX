import { describe, expect, it } from "vitest"
import { brandBanner, brandTokens, longHex, readableOn } from "./brand"

describe("brand colors", () => {
  it("turns hex colors into theme tokens", () => {
    expect(brandTokens({ primaryColor: "#4f46e5" })).toEqual({ "--primary": "243.4 75.4% 58.6%", "--primary-foreground": "0 0% 100%" })
    expect(brandTokens({ primaryColor: "#ff0" })).toEqual({ "--primary": "60 100% 50%", "--primary-foreground": "0 0% 0%" })
    expect(brandTokens({ primaryColor: "#808080" })).toMatchObject({ "--primary": "0 0% 50.2%" })
  })
  it("ignores anything that is not a color", () => {
    expect(longHex("url(x)")).toBeNull()
    expect(brandTokens({ primaryColor: "red;}" })).toEqual({})
    expect(brandBanner({})).toBeUndefined()
  })
  it("tints the banner with the secondary color, or the primary one without it", () => {
    expect(brandBanner({ primaryColor: "#111111", secondaryColor: "#0af" })?.backgroundImage).toContain("#00aaff26")
    expect(brandBanner({ primaryColor: "#111111" })?.backgroundImage).toContain("#11111126")
  })
  it("always picks a text color with a contrast of at least 4.5:1", () => {
    const lum = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((s, c, i) => s + c * [0.2126, 0.7152, 0.0722][i]!, 0)
    for (let n = 0; n < 4096; n++) {
      const hex = longHex(`#${n.toString(16).padStart(3, "0")}`)!
      const [hi, lo] = [lum(hex), lum(readableOn(hex))].sort((a, b) => b - a) as [number, number]
      expect((hi + 0.05) / (lo + 0.05), hex).toBeGreaterThanOrEqual(4.5)
    }
  })
})
