"use client"

import * as React from "react"

export interface DayValue { date: string; value: number }

const W = 600
const H = 140

/** Days are UTC calendar days in the API, so they are formatted as UTC to avoid shifting by one. */
export const formatDay = (date: string) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString(undefined, { day: "numeric", month: "short", timeZone: "UTC" })

/**
 * One measure per chart: views and enrollments differ by orders of magnitude and would hide each other on
 * a shared scale. The same numbers are available as a table on the page.
 */
export function DailyChart({ title, unit, days }: { title: string; unit: string; days: DayValue[] }) {
  const [hover, setHover] = React.useState<number | null>(null)
  const first = days[0]
  const last = days[days.length - 1]
  if (!first || !last) return null
  const total = days.reduce((sum, d) => sum + d.value, 0)
  const peak = days.reduce((a, b) => (b.value > a.value ? b : a), first)
  const max = Math.max(peak.value, 1)
  const x = (i: number) => (days.length === 1 ? W / 2 : (i / (days.length - 1)) * W)
  const y = (v: number) => H - (v / max) * H
  const line = days.map((d, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(d.value).toFixed(1)}`).join(" ")
  const active = hover === null ? undefined : days[hover]
  const range = `${formatDay(first.date)} to ${formatDay(last.date)}`
  const summary = total === 0
    ? `${title}, ${range}: none.`
    : `${title}, ${range}: ${total.toLocaleString()} in total, highest ${peak.value.toLocaleString()} on ${formatDay(peak.date)}.`

  return (
    <figure className="min-w-0">
      <figcaption className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
        <span className="font-medium">{title}</span>
        <span className="text-xs text-muted-foreground" aria-hidden>
          {active ? `${formatDay(active.date)}: ${active.value.toLocaleString()} ${unit}` : `${total.toLocaleString()} in total`}
        </span>
      </figcaption>
      <div className="flex gap-2">
        <div aria-hidden className="flex w-10 shrink-0 flex-col justify-between text-right text-xs tabular-nums text-muted-foreground"><span>{max.toLocaleString()}</span><span>0</span></div>
        <div
          role="img"
          aria-label={summary}
          className="relative h-36 min-w-0 flex-1 touch-pan-y border-b border-l border-border"
          onPointerMove={(e) => {
            const box = e.currentTarget.getBoundingClientRect()
            if (box.width === 0) return
            const ratio = Math.min(1, Math.max(0, (e.clientX - box.left) / box.width))
            setHover(Math.round(ratio * (days.length - 1)))
          }}
          onPointerLeave={() => setHover(null)}
        >
          <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible" aria-hidden>
            <line x1={0} x2={W} y1={H / 2} y2={H / 2} className="stroke-border" strokeWidth={1} vectorEffect="non-scaling-stroke" />
            <path d={`${line} L${x(days.length - 1)},${H} L${x(0)},${H} Z`} className="fill-primary/10" />
            <path d={line} fill="none" className="stroke-primary" strokeWidth={2} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
            {hover !== null ? <line x1={x(hover)} x2={x(hover)} y1={0} y2={H} className="stroke-foreground" strokeWidth={1} vectorEffect="non-scaling-stroke" /> : null}
          </svg>
          {active && hover !== null ? (
            <span className="pointer-events-none absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-card bg-primary" style={{ left: `${(x(hover) / W) * 100}%`, top: `${(y(active.value) / H) * 100}%` }} aria-hidden />
          ) : null}
        </div>
      </div>
      <div aria-hidden className="ml-12 mt-1 flex justify-between text-xs text-muted-foreground"><span>{formatDay(first.date)}</span><span>{formatDay(last.date)}</span></div>
    </figure>
  )
}
