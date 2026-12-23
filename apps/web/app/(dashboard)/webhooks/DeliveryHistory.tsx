"use client"

import * as React from "react"
import { CheckCircle2, Clock, RefreshCw, XCircle } from "lucide-react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { api, type DeliveryStatus, type WebhookDelivery } from "@/lib/api"
import { Button } from "@/components/ui/button"
import { CopyButton, ErrorState, FormError, ListSkeleton } from "@/components/page/kit"
import { formatDateTime, prettyJson } from "./format"

export const PENDING_POLL_MS = 5000
const PAGE_SIZE = 10

const STATUS = {
  SUCCESS: { label: "Delivered", icon: CheckCircle2, color: "text-success" },
  PENDING: { label: "Pending", icon: Clock, color: "text-warning" },
  FAILED: { label: "Failed", icon: XCircle, color: "text-destructive" },
} as const

/** The words carry the meaning; the icon color is only a hint. */
export function StatusLabel({ status }: { status: DeliveryStatus }) {
  const s = STATUS[status]
  return (
    <span className="inline-flex items-center gap-1.5 font-medium">
      <s.icon className={`h-4 w-4 ${s.color}`} aria-hidden /> {s.label}
    </span>
  )
}

export function DeliveryHistory({ webhookId, active }: { webhookId: string; active: boolean }) {
  const qc = useQueryClient()
  const [page, setPage] = React.useState(1)
  const query = useQuery({
    queryKey: ["webhooks", webhookId, "deliveries", page],
    queryFn: () => api.webhooks.getDeliveries(webhookId, page, PAGE_SIZE),
    refetchInterval: (q) => (q.state.data?.items.some((d) => d.status === "PENDING") ? PENDING_POLL_MS : false),
  })
  const resend = useMutation({
    mutationFn: (d: WebhookDelivery) => api.webhooks.redeliver(webhookId, d.id),
    onSuccess: () => {
      setPage(1)
      void qc.invalidateQueries({ queryKey: ["webhooks"] })
    },
  })
  const items = query.data?.items ?? []
  const total = query.data?.total ?? 0
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE))

  // Old deliveries are cleaned up, so the page being viewed can stop existing.
  React.useEffect(() => {
    if (query.data && page > pages) setPage(pages)
  }, [query.data, page, pages])

  return (
    <section aria-label="Delivery history" className="mt-4 space-y-3 border-t border-border pt-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">Deliveries{query.data ? ` (${total})` : ""}</h3>
        <Button type="button" size="sm" variant="outline" disabled={query.isFetching} onClick={() => void query.refetch()}>
          <RefreshCw aria-hidden /> Refresh
        </Button>
      </div>
      <FormError error={resend.error} />
      {resend.isSuccess ? <p role="status" className="text-sm">Queued again as a new delivery.</p> : null}
      {query.isLoading ? (
        <ListSkeleton rows={2} label="Loading deliveries" />
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : items.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nothing has been sent yet. Deliveries appear here when a selected event happens or you send a test.</p>
      ) : (
        <ul className="divide-y divide-border rounded-lg border border-border">
          {items.map((d) => (
            <DeliveryRow key={d.id} delivery={d} canResend={active} resending={resend.isPending} onResend={() => resend.mutate(d)} />
          ))}
        </ul>
      )}
      {pages > 1 ? (
        <nav aria-label="Delivery pages" className="flex items-center justify-between gap-2 text-sm">
          <Button type="button" size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button>
          <span>Page {page} of {pages}</span>
          <Button type="button" size="sm" variant="outline" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</Button>
        </nav>
      ) : null}
    </section>
  )
}

function DeliveryRow({ delivery: d, canResend, resending, onResend }: { delivery: WebhookDelivery; canResend: boolean; resending: boolean; onResend: () => void }) {
  const [open, setOpen] = React.useState(false)
  const payloadId = React.useId()
  const payload = open ? prettyJson(d.payload) : ""
  const what = `${d.eventType}, ${formatDateTime(d.createdAt)}`
  return (
    <li className="space-y-2 p-3 text-sm">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <StatusLabel status={d.status} />
        <span className="font-mono text-xs">{d.eventType}</span>
        <span className="text-xs text-muted-foreground">{formatDateTime(d.createdAt)}</span>
      </div>
      <p className="text-xs text-muted-foreground">
        {d.attempts === 1 ? "1 attempt" : `${d.attempts} attempts`}
        {d.responseStatus !== null ? `, last response ${d.responseStatus}` : ""}
        {d.lastAttemptAt ? `, last tried ${formatDateTime(d.lastAttemptAt)}` : ""}
      </p>
      {d.error ? <p className="break-words text-xs"><span className="font-medium">Error:</span> {d.error}</p> : null}
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" variant="outline" aria-expanded={open} aria-controls={payloadId} aria-label={`${open ? "Hide" : "Show"} payload: ${what}`} onClick={() => setOpen(!open)}>
          {open ? "Hide payload" : "Show payload"}
        </Button>
        <Button type="button" size="sm" variant="outline" disabled={!canResend || resending} aria-label={`Resend: ${what}`} onClick={onResend}>Resend</Button>
      </div>
      <div id={payloadId} hidden={!open} className="space-y-2">
        <pre tabIndex={0} aria-label="Payload" className="max-h-80 overflow-auto rounded-lg border border-border bg-muted/40 p-3 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><code>{payload}</code></pre>
        <CopyButton text={payload} label="Copy payload" />
      </div>
    </li>
  )
}
