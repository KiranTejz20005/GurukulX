"use client"

import * as React from "react"
import { Plus, Webhook } from "lucide-react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { api, WEBHOOK_EVENTS, type WebhookEventId, type WebhookRecord, type WebhookWithSecret } from "@/lib/api"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { ConfirmDialog, CopyButton, EmptyState, Field, FormError, PageHeader, QueryState, RoleGate, SubmitButton, inputClass } from "@/components/page/kit"
import { PENDING_POLL_MS } from "./DeliveryHistory"
import { WebhookCard } from "./WebhookCard"
import { WebhookDocs } from "./WebhookDocs"

const MAX_WEBHOOKS = 10

export default function WebhooksPage() {
  return (
    <RoleGate roles={["ADMIN"]} fallback="notice">
      <Webhooks />
    </RoleGate>
  )
}

function Webhooks() {
  const qc = useQueryClient()
  const [editing, setEditing] = React.useState<WebhookRecord | "new" | null>(null)
  const [secretOf, setSecretOf] = React.useState<WebhookWithSecret | null>(null)
  const [toRotate, setToRotate] = React.useState<WebhookRecord | null>(null)
  const [toDelete, setToDelete] = React.useState<WebhookRecord | null>(null)
  const [notice, setNotice] = React.useState("")
  const refresh = () => void qc.invalidateQueries({ queryKey: ["webhooks"] })

  const query = useQuery({
    queryKey: ["webhooks"],
    queryFn: api.webhooks.getAll,
    refetchInterval: (q) => (q.state.data?.some((w) => w.lastDelivery?.status === "PENDING") ? PENDING_POLL_MS : false),
  })
  const webhooks = query.data ?? []
  const full = webhooks.length >= MAX_WEBHOOKS

  const rotate = useMutation({
    mutationFn: (w: WebhookRecord) => api.webhooks.rotateSecret(w.id),
    onSuccess: (w) => { setToRotate(null); setSecretOf(w); refresh() },
  })
  const del = useMutation({
    mutationFn: (w: WebhookRecord) => api.webhooks.delete(w.id),
    onSuccess: () => { setToDelete(null); setNotice("Webhook deleted."); refresh() },
  })
  const openForm = (target: WebhookRecord | "new") => { setNotice(""); setEditing(target) }

  return (
    <div>
      <PageHeader
        title="Webhooks"
        description="Send events from this workspace to your own systems as they happen."
        actions={<Button disabled={full || !query.data} onClick={() => openForm("new")}><Plus aria-hidden /> New webhook</Button>}
      />
      {full ? <p className="mb-4 text-sm text-muted-foreground">A workspace can have at most {MAX_WEBHOOKS} webhooks. Delete one to add another.</p> : null}
      <p role="status" className={notice ? "mb-4 text-sm" : undefined}>{notice}</p>

      <QueryState
        query={query}
        isEmpty={webhooks.length === 0}
        empty={<EmptyState icon={<Webhook className="h-8 w-8" />} title="No webhooks yet" description="Add the address of a system that should be told when people join, enroll or finish a course." />}
      >
        <ul aria-label="Webhooks" className="space-y-4">
          {webhooks.map((w) => (
            <WebhookCard
              key={w.id}
              webhook={w}
              onEdit={() => openForm(w)}
              onRotate={() => { setNotice(""); rotate.reset(); setToRotate(w) }}
              onDelete={() => { setNotice(""); del.reset(); setToDelete(w) }}
            />
          ))}
        </ul>
      </QueryState>

      <WebhookDocs />

      <Dialog open={editing !== null} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editing === "new" ? "New webhook" : "Edit webhook"}</DialogTitle>
            <DialogDescription>Choose where to send events and which ones.</DialogDescription>
          </DialogHeader>
          {editing !== null ? (
            <WebhookForm
              webhook={editing === "new" ? null : editing}
              onCreated={(w) => { setEditing(null); setSecretOf(w); refresh() }}
              onUpdated={() => { setEditing(null); setNotice("Webhook saved."); refresh() }}
            />
          ) : null}
        </DialogContent>
      </Dialog>

      <SecretDialog webhook={secretOf} onClose={() => setSecretOf(null)} />
      <ConfirmDialog
        open={toRotate !== null}
        onOpenChange={(o) => !o && setToRotate(null)}
        title="Rotate the signing secret?"
        description={`The current secret of ${toRotate?.url ?? "this webhook"} stops working at once. Requests fail your signature check until your system uses the new secret.`}
        confirmLabel="Rotate secret"
        pending={rotate.isPending}
        error={rotate.error}
        onConfirm={() => toRotate && rotate.mutate(toRotate)}
      />
      <ConfirmDialog
        open={toDelete !== null}
        onOpenChange={(o) => !o && setToDelete(null)}
        title="Delete this webhook?"
        description={`Events are no longer sent to ${toDelete?.url ?? "it"}, including deliveries that are still waiting. Its delivery history is deleted too. This cannot be undone.`}
        confirmLabel="Delete webhook"
        pending={del.isPending}
        error={del.error}
        onConfirm={() => toDelete && del.mutate(toDelete)}
      />
    </div>
  )
}

function WebhookForm({ webhook, onCreated, onUpdated }: { webhook: WebhookRecord | null; onCreated: (w: WebhookWithSecret) => void; onUpdated: () => void }) {
  const [url, setUrl] = React.useState(webhook?.url ?? "")
  const [description, setDescription] = React.useState(webhook?.description ?? "")
  const [events, setEvents] = React.useState<WebhookEventId[]>(webhook?.events ?? [])
  const [missing, setMissing] = React.useState(false)
  const save = useMutation({
    mutationFn: async () => {
      const body = { url: url.trim(), description: description.trim(), events }
      if (webhook) {
        await api.webhooks.update(webhook.id, body)
        return null
      }
      return api.webhooks.create(body)
    },
    onSuccess: (created) => (created ? onCreated(created) : onUpdated()),
  })
  const toggle = (id: WebhookEventId) => {
    setMissing(false)
    setEvents((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]))
  }
  return (
    <form
      className="min-w-0 space-y-4"
      onSubmit={(e) => {
        e.preventDefault()
        if (save.isPending) return
        if (events.length === 0) return setMissing(true)
        save.mutate()
      }}
    >
      <Field label="URL" htmlFor="wh-url" hint="Must start with https:// and be reachable from the internet.">
        <input id="wh-url" type="url" required maxLength={2048} className={inputClass} value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://example.com/hooks" />
      </Field>
      <Field label="Description (optional)" htmlFor="wh-desc">
        <input id="wh-desc" maxLength={200} className={inputClass} value={description} onChange={(e) => setDescription(e.target.value)} />
      </Field>
      <fieldset aria-describedby={missing ? "wh-events-error" : undefined}>
        <legend className="mb-1 text-sm font-medium">Events</legend>
        {WEBHOOK_EVENTS.map((e) => (
          <label key={e.id} className="flex min-h-10 cursor-pointer items-center gap-3 rounded-md px-2 text-sm hover:bg-accent">
            <input type="checkbox" className="h-4 w-4 shrink-0 accent-primary" checked={events.includes(e.id)} onChange={() => toggle(e.id)} /> {e.label}
          </label>
        ))}
        {missing ? <p id="wh-events-error" role="alert" className="mt-1 text-sm font-medium">Select at least one event.</p> : null}
      </fieldset>
      <FormError error={save.error} />
      <DialogFooter><SubmitButton pending={save.isPending} pendingLabel="Saving...">{webhook ? "Save webhook" : "Create webhook"}</SubmitButton></DialogFooter>
    </form>
  )
}

/** The API returns the secret only on creation and rotation, so a stray click outside must not dismiss it. */
function SecretDialog({ webhook, onClose }: { webhook: WebhookWithSecret | null; onClose: () => void }) {
  return (
    <Dialog open={webhook !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent onInteractOutside={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle>Copy the signing secret</DialogTitle>
          <DialogDescription>This is the only time it is shown. Store it in the system that receives the events. If you lose it, rotate the secret to get a new one.</DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="wh-secret" className="sr-only">Signing secret</label>
          <input id="wh-secret" readOnly value={webhook?.secret ?? ""} onFocus={(e) => e.currentTarget.select()} className={`${inputClass} min-w-0 flex-1 font-mono text-xs`} />
          <CopyButton text={webhook?.secret ?? ""} label="Copy secret" />
        </div>
        <DialogFooter><Button onClick={onClose}>I have saved it</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
