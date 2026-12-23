"use client"

import * as React from "react"
import Link from "next/link"
import { RefreshCw } from "lucide-react"
import { useIsFetching, useQuery, useQueryClient } from "@tanstack/react-query"
import { api, type Course } from "@/lib/api"
import { Button } from "@/components/ui/button"
import { PageHeader, RoleGate } from "@/components/page/kit"
import { Bar, Loaded, Panel, StatTile, TableScroll, expectArray } from "../shared"
import { DailyChart, formatDay } from "./DailyChart"

const RANGES = [7, 30, 90] as const
type Range = (typeof RANGES)[number]

interface Day { date: string; views: number; enrollments: number; uniqueVisitors: number; completions: number }
interface FunnelStep { name: string; count: number; conversionFromPrev: number | null }
interface Country { country: string; views: number; sharePercentage: number }
interface TopCourse { id: string; title: string; type: NonNullable<Course["type"]>; published: boolean; views: number; enrollments: number; completions: number; completionRate: number }

/** The API uses internal event names. */
const STEP_LABELS: Record<string, string> = {
  "Landing View": "Academy home page views",
  "Course Detail View": "Course page views",
  "Enrollment Completed": "Enrollments",
  "Course Completed": "Course completions",
}
const TYPE_LABELS: Record<TopCourse["type"], string> = { SELF_PACED: "Self-paced", LIVE_CLASS: "Live class", COMPLIANCE: "Compliance" }
const TOTAL_KEYS = ["landingViews", "coursePageViews", "uniqueVisitors", "enrollments", "completions", "conversionRate"] as const
type Totals = Record<(typeof TOTAL_KEYS)[number], number>
const isTotals = (t: Record<string, number> | undefined): t is Totals => !!t && TOTAL_KEYS.every((k) => typeof t[k] === "number")

export default function AnalyticsPage() {
  return (
    <RoleGate roles={["ADMIN", "INSTRUCTOR"]} fallback="notice">
      <Analytics />
    </RoleGate>
  )
}

function Analytics() {
  const [range, setRange] = React.useState<Range>(30)
  const qc = useQueryClient()
  const fetching = useIsFetching({ queryKey: ["analytics"] }) > 0

  // Separate requests: when one fails, the others still show.
  const traffic = useQuery({
    queryKey: ["analytics", "traffic", range],
    queryFn: async () => {
      const res = await api.analytics.getLandingStats(range)
      if (!isTotals(res.totals)) throw new Error("Unexpected response for traffic")
      return { totals: res.totals, days: expectArray<Day>(res.sparkline, "traffic") }
    },
  })
  const funnel = useQuery({ queryKey: ["analytics", "funnel", range], queryFn: async () => expectArray<FunnelStep>((await api.analytics.getCourseFunnel(range)).steps, "funnel") })
  const countries = useQuery({ queryKey: ["analytics", "countries", range], queryFn: async () => expectArray<Country>(await api.analytics.getCountryBreakdown(range), "countries") })
  const top = useQuery({ queryKey: ["analytics", "top-courses", range], queryFn: async () => expectArray<TopCourse>(await api.analytics.getTopCourses(range), "courses") })

  return (
    <div className="space-y-6">
      <PageHeader
        title="Analytics Dashboard"
        description="Visits to your public academy pages, enrollments and completions. Days are counted in UTC."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <div role="group" aria-label="Period" className="flex rounded-lg border border-border p-1">
              {RANGES.map((r) => (
                <button key={r} type="button" aria-pressed={range === r} onClick={() => setRange(r)} className={`min-h-9 rounded-md px-3 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${range === r ? "bg-primary text-primary-foreground" : "hover:bg-accent"}`}>{r} days</button>
              ))}
            </div>
            <Button variant="outline" disabled={fetching} aria-busy={fetching} onClick={() => void qc.invalidateQueries({ queryKey: ["analytics"] })}><RefreshCw aria-hidden /> Refresh</Button>
          </div>
        }
      />

      <Loaded query={traffic} label="Loading totals">
        {({ totals: t, days }) => (
          <>
            <dl className="grid grid-cols-1 gap-4 min-[420px]:grid-cols-2 lg:grid-cols-3">
              <StatTile label="Home page views" value={t.landingViews.toLocaleString()} hint="Views of your academy home page" />
              <StatTile label="Course page views" value={t.coursePageViews.toLocaleString()} hint="Views of public course pages" />
              <StatTile label="Daily visitors" value={t.uniqueVisitors.toLocaleString()} hint="Each visitor counts once per day; days are added up" />
              <StatTile label="Enrollments" value={t.enrollments.toLocaleString()} hint="New enrollments in this period" />
              <StatTile label="Completions" value={t.completions.toLocaleString()} hint="Courses completed in this period" />
              <StatTile label="Enrollment rate" value={t.coursePageViews > 0 ? `${t.conversionRate}%` : "-"} hint="Enrollments divided by course page views" />
            </dl>
            <Panel title="Day by day" description={`The last ${range} days.`}>
              <div className="grid gap-6 lg:grid-cols-2">
                <DailyChart title="Page views" unit="views" days={days.map((d) => ({ date: d.date, value: d.views }))} />
                <DailyChart title="Enrollments" unit="enrollments" days={days.map((d) => ({ date: d.date, value: d.enrollments }))} />
              </div>
              <DailyTable days={days} />
            </Panel>
          </>
        )}
      </Loaded>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="From visit to completion" description="Each row counts what happened in this period. They are not the same people followed step by step, so a later row can be higher than an earlier one.">
          <Loaded query={funnel} label="Loading funnel">{(steps) => <Funnel steps={steps} />}</Loaded>
        </Panel>
        <Panel title="Countries" description="Page views by country. Countries are only recorded when the API runs behind Cloudflare and is set up to trust it; otherwise they are unknown.">
          <Loaded query={countries} label="Loading countries">{(rows) => <Countries rows={rows.filter((c) => c.views > 0)} />}</Loaded>
        </Panel>
      </div>

      <Panel title="Top courses" description="Up to 20 courses, most viewed first.">
        <Loaded query={top} label="Loading courses">{(rows) => <TopCourses rows={rows} />}</Loaded>
      </Panel>
    </div>
  )
}

const th = "px-3 py-2 font-medium"
const td = "px-3 py-2"
const num = "px-3 py-2 text-right tabular-nums"
const none = "text-sm text-muted-foreground"

function DailyTable({ days }: { days: Day[] }) {
  const [open, setOpen] = React.useState(false)
  const id = React.useId()
  return (
    <div className="mt-4">
      <Button type="button" size="sm" variant="outline" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>{open ? "Hide daily numbers" : "Show daily numbers"}</Button>
      <div id={id} className="mt-3">
        {open ? (
          <TableScroll label="Daily numbers">
            <table className="w-full text-sm">
              <caption className="sr-only">Daily numbers, newest first</caption>
              <thead className="border-b border-border bg-muted/50"><tr><th scope="col" className={`${th} text-left`}>Day</th>{["Views", "Visitors", "Enrollments", "Completions"].map((h) => <th key={h} scope="col" className={`${th} text-right`}>{h}</th>)}</tr></thead>
              <tbody className="divide-y divide-border">
                {[...days].reverse().map((d) => (
                  <tr key={d.date}><th scope="row" className="whitespace-nowrap px-3 py-2 text-left font-normal">{formatDay(d.date)}</th><td className={num}>{d.views.toLocaleString()}</td><td className={num}>{d.uniqueVisitors.toLocaleString()}</td><td className={num}>{d.enrollments.toLocaleString()}</td><td className={num}>{d.completions.toLocaleString()}</td></tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
        ) : null}
      </div>
    </div>
  )
}

function Funnel({ steps }: { steps: FunnelStep[] }) {
  // Enrollments made by staff have no page view before them, so the first row is not always the largest.
  const max = Math.max(0, ...steps.map((s) => s.count))
  if (max === 0) return <p className={none}>Nothing recorded in this period.</p>
  return (
    <ol className="space-y-4">
      {steps.map((s) => (
        <li key={s.name} className="space-y-1.5 text-sm">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3">
            <span>{STEP_LABELS[s.name] ?? s.name}</span>
            <span><strong className="tabular-nums">{s.count.toLocaleString()}</strong>{s.conversionFromPrev !== null ? <span className="ml-2 text-xs text-muted-foreground">{s.conversionFromPrev}% of the row above</span> : null}</span>
          </div>
          <Bar percent={(s.count / max) * 100} />
        </li>
      ))}
    </ol>
  )
}

function Countries({ rows }: { rows: Country[] }) {
  if (rows.length === 0) return <p className={none}>No page views in this period.</p>
  return (
    <TableScroll label="Page views by country">
      <table className="w-full text-sm">
        <caption className="sr-only">Page views by country</caption>
        <thead className="border-b border-border bg-muted/50"><tr><th scope="col" className={`${th} text-left`}>Country</th><th scope="col" className={`${th} text-right`}>Views</th><th scope="col" className={`${th} text-right`}>Share</th></tr></thead>
        <tbody className="divide-y divide-border">
          {rows.map((c) => (
            <tr key={c.country}><th scope="row" className="px-3 py-2 text-left font-normal">{c.country === "unknown" ? "Unknown" : c.country}</th><td className={num}>{c.views.toLocaleString()}</td><td className={num}>{c.sharePercentage}%</td></tr>
          ))}
        </tbody>
      </table>
    </TableScroll>
  )
}

function TopCourses({ rows }: { rows: TopCourse[] }) {
  if (rows.length === 0) return <p className={none}>There are no courses yet. <Link href="/courses" className="font-medium text-foreground underline underline-offset-4">Go to courses</Link></p>
  return (
    <TableScroll label="Top courses">
      <table className="w-full min-w-[44rem] text-sm">
        <caption className="sr-only">Top courses</caption>
        <thead className="border-b border-border bg-muted/50"><tr><th scope="col" className={`${th} text-left`}>Course</th><th scope="col" className={`${th} text-left`}>Type</th>{["Views", "Enrollments", "Completions", "Completions per enrollment"].map((h) => <th key={h} scope="col" className={`${th} text-right`}>{h}</th>)}</tr></thead>
        <tbody className="divide-y divide-border">
          {rows.map((c) => (
            <tr key={c.id}>
              <th scope="row" className="max-w-72 break-words px-3 py-2 text-left font-medium"><Link href={`/courses/${c.id}/builder`} className="underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{c.title}</Link>{c.published ? null : <span className="ml-2 text-xs font-normal text-muted-foreground">Not published</span>}</th>
              <td className={td}>{TYPE_LABELS[c.type] ?? c.type}</td>
              <td className={num}>{c.views.toLocaleString()}</td><td className={num}>{c.enrollments.toLocaleString()}</td><td className={num}>{c.completions.toLocaleString()}</td>
              <td className={num}>{c.enrollments > 0 ? `${c.completionRate}%` : "-"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableScroll>
  )
}
