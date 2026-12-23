import { beforeEach, describe, expect, it, vi } from "vitest"
import { screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { fakeApi, makeAuth, renderPage, type Reply } from "@/test/pages"
import AnalyticsPage from "./page"

let auth = makeAuth("INSTRUCTOR")
vi.mock("@/providers/AuthProvider", () => ({ useAuth: () => auth }))

const landing = {
  totals: { landingViews: 7, coursePageViews: 4, uniqueVisitors: 3, enrollments: 5, completions: 1, conversionRate: 125 },
  sparkline: [
    { date: "2026-03-01", views: 2, enrollments: 5, uniqueVisitors: 1, completions: 0 },
    { date: "2026-03-02", views: 9, enrollments: 0, uniqueVisitors: 2, completions: 1 },
  ],
}
const funnel = { steps: [
  { name: "Landing View", count: 0, conversionFromPrev: null },
  { name: "Course Detail View", count: 4, conversionFromPrev: null },
  { name: "Enrollment Completed", count: 8, conversionFromPrev: 200 },
] }
const top = [
  { id: "c1", title: "Algebra", type: "SELF_PACED", published: true, views: 4, enrollments: 5, completions: 1, completionRate: 20 },
  { id: "c2", title: "Quiet", type: "LIVE_CLASS", published: false, views: 0, enrollments: 0, completions: 0, completionRate: 0 },
]
const replies = (over: Record<string, Reply> = {}) => fakeApi((_, url) => {
  const name = url.split("?")[0]!.replace("/analytics/", "")
  return { "landing-stats": { data: landing }, "course-funnel": { data: funnel }, "country-breakdown": { data: [{ country: "unknown", views: 11, enrollments: 0, sharePercentage: 100 }] }, "top-courses": { data: top }, ...over }[name]
})
const tile = (label: string) => screen.getAllByText(label).find((e) => e.tagName === "DT")!.nextElementSibling

describe("analytics page", () => {
  beforeEach(() => { auth = makeAuth("INSTRUCTOR") })

  it("shows the numbers of the API and describes both charts in words", async () => {
    replies()
    renderPage(<AnalyticsPage />)
    expect(await screen.findByText("Home page views")).toBeInTheDocument()
    expect(tile("Home page views")).toHaveTextContent(/^7$/)
    expect(tile("Enrollments")).toHaveTextContent(/^5$/)
    expect(tile("Enrollment rate")).toHaveTextContent(/^125%$/)
    expect(screen.getByRole("img", { name: /^Page views, .*11 in total, highest 9 on/ })).toBeInTheDocument()
    expect(screen.getByRole("img", { name: /^Enrollments, .*5 in total, highest 5 on/ })).toBeInTheDocument()
    expect(await screen.findByText("Unknown")).toBeInTheDocument()
  })

  it("draws funnel bars to scale: nothing for zero and never wider than the track", async () => {
    replies()
    renderPage(<AnalyticsPage />)
    const width = async (label: string) => (await screen.findByText(label, { selector: "li span" })).closest("li")!.querySelector<HTMLElement>("[style]")!.style.width
    expect(await width("Academy home page views")).toBe("0%")
    expect(await width("Course page views")).toBe("50%")
    expect(await width("Enrollments")).toBe("100%")
  })

  it("does not claim a completion rate without enrollments", async () => {
    replies()
    renderPage(<AnalyticsPage />)
    const row = (await screen.findByRole("link", { name: "Quiet" })).closest("tr")!
    expect(row).toHaveTextContent("Not published")
    expect(within(row).getAllByRole("cell").at(-1)).toHaveTextContent(/^-$/)
  })

  it("shows an error instead of zeros for the failed part only", async () => {
    replies({ "landing-stats": { status: 500, data: { message: "Traffic is unavailable" } } })
    renderPage(<AnalyticsPage />)
    expect(await screen.findByRole("alert")).toHaveTextContent("Traffic is unavailable")
    expect(screen.queryByText("Home page views")).not.toBeInTheDocument()
    expect(await screen.findByRole("link", { name: "Algebra" })).toBeInTheDocument()
  })

  it("reports an unexpected answer instead of an empty table", async () => {
    replies({ "top-courses": { data: { items: top } } })
    renderPage(<AnalyticsPage />)
    expect(await screen.findByRole("alert")).toBeInTheDocument()
  })

  it("requests the chosen period and offers the daily numbers as a table", async () => {
    const calls = replies()
    renderPage(<AnalyticsPage />)
    await userEvent.click(screen.getByRole("button", { name: "7 days" }))
    expect(calls.filter((c) => c.url.endsWith("days=7"))).toHaveLength(4)
    await userEvent.click(await screen.findByRole("button", { name: "Show daily numbers" }))
    expect(within(screen.getByRole("table", { name: /Daily numbers/ })).getAllByRole("row")).toHaveLength(3)
  })

  it("is not available to students", async () => {
    auth = makeAuth("STUDENT")
    const calls = replies()
    renderPage(<AnalyticsPage />)
    expect(await screen.findByText(/do not have access/i)).toBeInTheDocument()
    expect(calls).toHaveLength(0)
  })
})
