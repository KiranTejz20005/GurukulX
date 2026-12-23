"use client"

import * as React from "react"
import { keepPreviousData, useQuery } from "@tanstack/react-query"
import type { Page } from "@/lib/api"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

/** Text links. Plain foreground text with an underline is readable in both themes. */
export const linkClass = "rounded-sm font-medium text-foreground underline underline-offset-4 hover:no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"

export function Badge({ tone = "neutral", children }: { tone?: "neutral" | "success" | "warning"; children: React.ReactNode }) {
  const tones = { neutral: "border-border bg-muted", success: "border-success/40 bg-success/15", warning: "border-warning/50 bg-warning/15" }
  return <span className={cn("shrink-0 whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-semibold text-foreground", tones[tone])}>{children}</span>
}

/** Success message, announced to screen readers. */
export function Notice({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div role="status" className={cn("break-words rounded-lg border border-success/40 bg-success/10 px-3 py-2 text-sm text-foreground", className)}>{children}</div>
}

export function ProgressBar({ value, label, className }: { value: number; label: string; className?: string }) {
  const v = Math.max(0, Math.min(100, Math.round(value)))
  return (
    <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={v} className={cn("h-2 overflow-hidden rounded-full bg-muted", className)}>
      <div className="h-full bg-primary" style={{ width: `${v}%` }} />
    </div>
  )
}

export const pageCount = (total: number, pageSize: number) => Math.max(1, Math.ceil(total / pageSize))

export function Pagination({ page, pages, total, onPage }: { page: number; pages: number; total?: string; onPage: (page: number) => void }) {
  if (pages <= 1) return null
  return (
    <nav aria-label="Pagination" className="mt-6 flex flex-wrap items-center justify-center gap-3 text-sm">
      <Button type="button" variant="outline" disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</Button>
      <span aria-live="polite"><span aria-current="page">Page {page} of {pages}</span>{total ? <span className="text-muted-foreground"> ({total})</span> : null}</span>
      <Button type="button" variant="outline" disabled={page >= pages} onClick={() => onPage(page + 1)}>Next</Button>
    </nav>
  )
}

const PAGE_SIZE = 100

/**
 * One page at a time of a list the server filters. `key` names the list and its filters: when it changes,
 * paging starts over. The rows on screen stay until the next ones arrive (`busy`).
 */
export function usePagedList<T>(key: readonly string[], load: (page: number, pageSize: number) => Promise<Page<T>>, enabled = true) {
  const id = JSON.stringify(key)
  const [at, setAt] = React.useState({ id, page: 1 })
  if (at.id !== id) setAt({ id, page: 1 })
  const page = at.id === id ? at.page : 1
  const query = useQuery({ queryKey: [...key, page], queryFn: () => load(page, PAGE_SIZE), enabled, placeholderData: keepPreviousData })
  const items = query.data?.items ?? []
  const total = query.data?.total ?? items.length
  const pages = pageCount(total, PAGE_SIZE)
  const busy = query.isPlaceholderData
  // Removing the last row of the last page leaves that page empty.
  if (query.data && !busy && page > pages) setAt({ id, page: pages })
  return {
    items, total, page, pages, busy,
    loaded: query.data !== undefined,
    setPage: (next: number) => setAt({ id, page: next }),
    // With no rows to keep on screen, a new page loads like a first one.
    state: { isLoading: query.isLoading || (busy && items.length === 0), isError: query.isError, error: query.error, refetch: query.refetch },
  }
}

export function useDebounced<T>(value: T, delay = 250): T {
  const [debounced, setDebounced] = React.useState(value)
  React.useEffect(() => {
    const id = window.setTimeout(() => setDebounced(value), delay)
    return () => window.clearTimeout(id)
  }, [value, delay])
  return debounced
}
