"use client"

import * as React from "react"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { api, WEBHOOK_EVENTS, type WebhookRecord } from "@/lib/api"
import { Button } from "@/components/ui/button"
import { FormError } from "@/components/page/kit"
import { DeliveryHistory, StatusLabel } from "./DeliveryHistory"
import { formatDateTime } from "./format"

const eventLabel = (id: string) => WEBHOOK_EVENTS.find((e) => e.id === id)?.label ?? id

export function WebhookCard({ webhook: w, onEdit, onRotate, onDelete }: { webhook: WebhookRecord; onEdit: () => void; onRotate: () => void; onDelete: () => void }) {
  const qc = useQueryClient()
  const [open, setOpen] = React.useState(false)
  const historyId = React.useId()
  const refresh = () => void qc.invalidateQueries({ queryKey: ["webhooks"] })

  const toggle = useMutation({
    mutationFn: (active: boolean) => api.webhooks.update(w.id, { active }),
    onSuccess: (updated) => {
      qc.setQueryData<WebhookRecord[]>(["webhooks"], (list) => list?.map((x) => (x.id === w.id ? { ...x, ...updated } : x)))
      refresh()
    },
  })
  const test = useMutation({
    mutationFn: () => api.webhooks.sendTest(w.id),
    onSuccess: () => { setOpen(true); refresh() },
    // A 409 means somebody else turned it off: show the current state.
    onError: refresh,
  })

  return (
    <li className="rounded-xl border border-border bg-card p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="break-all font-mono text-sm font-semibold">{w.url}</h2>
          {w.description ? <p className="mt-1 break-words text-sm text-muted-foreground">{w.description}</p> : null}
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={w.active}
          aria-label={`Send events to ${w.url}`}
          disabled={toggle.isPending}
          onClick={() => toggle.mutate(!w.active)}
          className="flex h-10 shrink-0 items-center gap-2 rounded-md px-1 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
        >
          <span aria-hidden>{w.active ? "On" : "Off"}</span>
          <span aria-hidden className={`flex h-6 w-11 items-center rounded-full border p-0.5 ${w.active ? "justify-end border-primary bg-primary" : "justify-start border-muted-foreground bg-muted"}`}>
            <span className={`h-4 w-4 rounded-full ${w.active ? "bg-primary-foreground" : "bg-muted-foreground"}`} />
          </span>
        </button>
      </div>

      <ul aria-label="Events" className="mt-3 flex flex-wrap gap-2">
        {w.events.map((e) => <li key={e} title={e} className="rounded-md border border-border px-2 py-1 text-xs">{eventLabel(e)}</li>)}
      </ul>

      <p className="mt-3 flex flex-wrap items-center gap-x-2 text-sm">
        <span className="text-muted-foreground">Last delivery:</span>
        {w.lastDelivery ? <><StatusLabel status={w.lastDelivery.status} /><span className="text-xs text-muted-foreground">{formatDateTime(w.lastDelivery.createdAt)}</span></> : <span>none yet</span>}
      </p>
      {!w.active ? <p className="mt-1 text-sm text-muted-foreground">Off: new events are not sent. Turn it on to send a test or resend a delivery.</p> : null}

      <div className="mt-4 flex flex-wrap gap-2">
        <Button type="button" size="sm" variant="outline" disabled={!w.active || test.isPending} aria-busy={test.isPending} onClick={() => test.mutate()}>{test.isPending ? "Sending..." : "Send test event"}</Button>
        <Button type="button" size="sm" variant="outline" aria-expanded={open} aria-controls={historyId} onClick={() => setOpen(!open)}>{open ? "Hide deliveries" : "Show deliveries"}</Button>
        <Button type="button" size="sm" variant="outline" aria-label={`Edit webhook ${w.url}`} onClick={onEdit}>Edit</Button>
        <Button type="button" size="sm" variant="outline" aria-label={`Rotate secret of ${w.url}`} onClick={onRotate}>Rotate secret</Button>
        <Button type="button" size="sm" variant="outline" aria-label={`Delete webhook ${w.url}`} onClick={onDelete}>Delete</Button>
      </div>
      <div className="mt-3 space-y-2 empty:hidden">
        <FormError error={toggle.error ?? test.error} />
        {test.isSuccess ? <p role="status" className="text-sm">Test event queued. Its result appears under Deliveries.</p> : null}
      </div>
      <div id={historyId}>{open ? <DeliveryHistory webhookId={w.id} active={w.active} /> : null}</div>
    </li>
  )
}
