import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { academyMetadata, courseMetadata } from "./public-metadata"

const org = { name: "Acme", slug: "acme", courseCount: 1, branding: { displayName: "Acme Academy", tagline: "Learn it", faviconUrl: "https://a.test/i.png", logoUrl: "https://a.test/l.png" } }
const course = { title: "Safety", description: `Line one\n\n${"word ".repeat(60)}`, thumbnail: null, modules: [{ lessons: [{ id: "l1", title: "Free", isPreview: true }, { id: "l2", title: "Paid", isPreview: false }] }] }

let routes: Record<string, unknown>
const fetchMock = vi.fn((url: string) => {
  const path = url.replace("http://api.test:1/public/workspaces/", "")
  return path in routes ? Promise.resolve(Response.json(routes[path])) : Promise.resolve(new Response("{}", { status: 404 }))
})

beforeEach(() => {
  routes = { acme: org, "acme/courses/safety": course }
  fetchMock.mockClear()
  vi.stubGlobal("fetch", fetchMock)
  vi.stubEnv("API_INTERNAL_URL", "http://api.test:1/")
})
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })

describe("public page metadata", () => {
  it("names the academy and uses its tagline, icon and logo", async () => {
    expect(await academyMetadata("acme")).toMatchObject({ title: "Acme Academy", description: "Learn it", icons: { icon: "https://a.test/i.png" }, openGraph: { images: ["https://a.test/l.png"] } })
    expect((await academyMetadata("acme", "About")).title).toBe("About | Acme Academy")
  })
  it("shortens a course description to one line", async () => {
    const m = await courseMetadata("acme", "safety")
    expect(m.title).toBe("Safety | Acme Academy")
    expect(m.description).toMatch(/^Line one word .*\.\.\.$/)
    expect(m.description!.length).toBeLessThanOrEqual(160)
    expect(m.robots).toBeUndefined()
  })
  it("lets search engines find free previews but not locked lessons", async () => {
    expect(await courseMetadata("acme", "safety", "l1")).toMatchObject({ title: "Free | Safety" })
    expect((await courseMetadata("acme", "safety", "l1")).robots).toBeUndefined()
    expect(await courseMetadata("acme", "safety", "l2")).toMatchObject({ title: "Paid | Safety", robots: { index: false } })
  })
  it("hides pages that do not exist, but not pages it could not look up", async () => {
    expect(await academyMetadata("nobody")).toEqual({ title: "Academy not found", robots: { index: false } })
    expect(await courseMetadata("acme", "nothing")).toEqual({ title: "Course not found", robots: { index: false } })
    fetchMock.mockRejectedValue(new Error("down"))
    expect(await academyMetadata("acme2")).toEqual({})
    fetchMock.mockReset()
  })
  it("keeps an address inside its path segment", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(new Response("{}", { status: 404 })))
    await academyMetadata("..%2F..%2Fadmin")
    await academyMetadata("%")
    expect(fetchMock.mock.calls.map((c) => c[0])).toEqual(["http://api.test:1/public/workspaces/..%2F..%2Fadmin", "http://api.test:1/public/workspaces/%25"])
  })
})
