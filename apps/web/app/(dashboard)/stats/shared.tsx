"use client"

import * as React from "react"
import { ErrorState, ListSkeleton } from "@/components/page/kit"

/** Fails loudly instead of showing an empty page when the API answers with another shape. */
export function expectArray<T>(value: unknown, what: string): T[] {
  if (!Array.isArray(value)) throw new Error(`Unexpected response for ${what}`)
  return value as T[]
}

export function Panel({ title, description, children }: { title: string; description?: React.ReactNode; children: React.ReactNode }) {
  const id = React.useId()
  return (
    <section aria-labelledby={id} className="min-w-0 rounded-xl border border-border bg-card p-4 sm:p-6">
      <h2 id={id} className="text-base font-semibold">{title}</h2>
      {description ? <p className="mt-1 text-sm text-muted-foreground">{description}</p> : null}
      <div className="mt-4">{children}</div>
    </section>
  )
}

/** Numbers are only rendered once loaded, so a failed request never looks like a zero. */
export function Loaded<T>({ query, label, children }: { query: { data: T | undefined; isError: boolean; error: unknown; refetch: () => unknown }; label: string; children: (data: T) => React.ReactNode }) {
  const error = query.isError ? <ErrorState error={query.error} onRetry={() => void query.refetch()} /> : null
  // After a failed refresh the earlier numbers stay, together with the error.
  if (query.data !== undefined) return <div className="space-y-6">{error}{children(query.data)}</div>
  if (error) return error
  return <ListSkeleton rows={2} label={label} />
}

export function StatTile({ label, value, hint, icon }: { label: string; value: string; hint?: string; icon?: React.ReactNode }) {
  return (
    <div className="min-w-0 rounded-xl border border-border bg-card p-4">
      <dt className="flex items-center gap-2 text-sm text-muted-foreground">{icon}{label}</dt>
      <dd className="mt-1 text-2xl font-bold">{value}</dd>
      {hint ? <dd className="mt-1 text-xs text-muted-foreground">{hint}</dd> : null}
    </div>
  )
}

/** Wide tables scroll inside their own focusable container, never the page. */
export function TableScroll({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div role="region" aria-label={label} tabIndex={0} className="overflow-x-auto rounded-lg border border-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
      {children}
    </div>
  )
}

/** Percentages are printed next to the bar, so the bar itself is decoration for screen readers. */
export function Bar({ percent, className = "" }: { percent: number; className?: string }) {
  return (
    <span aria-hidden className={`block h-2 overflow-hidden rounded-full bg-muted ${className}`}>
      <span className="block h-full rounded-full bg-primary" style={{ width: `${Math.min(100, Math.max(0, percent))}%` }} />
    </span>
  )
}
