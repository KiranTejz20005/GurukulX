"use client"

import * as React from "react"
import { Key, Plus, ShieldAlert } from "lucide-react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { api, API_SCOPE_RESOURCES, toItems, type ApiKeyCreated, type ApiKeyRecord } from "@/lib/api"
import { API_URL } from "@/lib/config"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { ConfirmDialog, CopyButton, EmptyState, Field, FormError, PageHeader, QueryState, RoleGate, SubmitButton, formatDate, inputClass } from "@/components/page/kit"
import { formatDateTime } from "../webhooks/format"
import { describeScopes, toScopes, type Access, type Level } from "./scopes"

const CURL = `curl "${API_URL}/courses" -H "x-api-key: gk_live_YOUR_KEY"`
const codeClass = "rounded bg-muted px-1 py-0.5 font-mono text-xs"

export default function ApiSettingsPage() {
  return (
    <RoleGate roles={["ADMIN"]} fallback="notice">
      <ApiKeys />
    </RoleGate>
  )
}

function keyStatus(k: ApiKeyRecord): "Active" | "Expired" | "Revoked" {
  if (k.revokedAt) return "Revoked"
  return k.expiresAt && new Date(k.expiresAt) < new Date() ? "Expired" : "Active"
}
const DOT = { Active: "bg-success", Expired: "bg-warning", Revoked: "bg-destructive" }

function ApiKeys() {
  const qc = useQueryClient()
  const [createOpen, setCreateOpen] = React.useState(false)
  const [created, setCreated] = React.useState<ApiKeyCreated | null>(null)
  const [revokeTarget, setRevokeTarget] = React.useState<ApiKeyRecord | null>(null)

  const query = useQuery({ queryKey: ["api-keys"], queryFn: api.apiKeys.getAll })
  const keys = toItems(query.data)
  const revoke = useMutation({
    mutationFn: (k: ApiKeyRecord) => api.apiKeys.delete(k.id),
    onSuccess: () => { setRevokeTarget(null); void qc.invalidateQueries({ queryKey: ["api-keys"] }) },
  })
  const th = "px-4 py-3 font-medium"

  return (
    <div>
      <PageHeader title="API keys" description="Keys let scripts and integrations call the GurukulX API for this workspace." actions={<Button onClick={() => setCreateOpen(true)}><Plus aria-hidden /> Create key</Button>} />
      <div className="mb-6 flex gap-3 rounded-xl border border-warning/40 bg-warning/10 p-4 text-sm">
        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
        <ul className="min-w-0 space-y-1">
          <li>A key is shown in full only once, when you create it. Never put it in client-side code or a public repository.</li>
          <li>A key without limits can do everything an instructor can. No key can manage API keys or webhooks, change roles or change workspace settings.</li>
          <li>A key stops working if the person who created it leaves the workspace.</li>
        </ul>
      </div>
      {revoke.isSuccess ? <p role="status" className="mb-4 text-sm">Key revoked.</p> : null}

      <QueryState query={query} isEmpty={keys.length === 0} empty={<EmptyState icon={<Key className="h-8 w-8" />} title="No API keys yet" description="Create a key to call the API from scripts or other systems." action={<Button onClick={() => setCreateOpen(true)}>Create key</Button>} />}>
        <div role="region" aria-label="API keys" tabIndex={0} className="overflow-x-auto rounded-xl border border-border bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <table className="w-full min-w-[56rem] text-left text-sm">
            <caption className="sr-only">API keys</caption>
            <thead className="border-b border-border bg-muted/50">
              <tr>{["Name", "Key", "Access", "Created", "Expires", "Last used", "Status"].map((h) => <th key={h} scope="col" className={th}>{h}</th>)}<th scope="col" className={`${th} text-right`}>Actions</th></tr>
            </thead>
            <tbody className="divide-y divide-border align-top">
              {keys.map((k) => {
                const status = keyStatus(k)
                const access = describeScopes(k.scopes ?? [])
                return (
                  <tr key={k.id}>
                    <td className="max-w-48 break-words px-4 py-3 font-medium">{k.name}</td>
                    <td className="whitespace-nowrap px-4 py-3 font-mono text-xs">{k.keyPrefix}&hellip;</td>
                    <td className="px-4 py-3 text-xs">{access.length === 0 ? "Full instructor access" : <ul className="space-y-0.5">{access.map((a) => <li key={a}>{a}</li>)}</ul>}</td>
                    <td className="whitespace-nowrap px-4 py-3">{formatDate(k.createdAt)}</td>
                    <td className="whitespace-nowrap px-4 py-3">{k.expiresAt ? formatDate(k.expiresAt) : "Never"}</td>
                    <td className="whitespace-nowrap px-4 py-3">{k.lastUsedAt ? formatDateTime(k.lastUsedAt) : "Not used yet"}</td>
                    <td className="px-4 py-3"><span className="inline-flex items-center gap-2"><span className={`h-2 w-2 rounded-full ${DOT[status]}`} aria-hidden />{status}</span></td>
                    <td className="px-4 py-2 text-right">{k.revokedAt ? null : <Button type="button" size="sm" variant="outline" onClick={() => { revoke.reset(); setRevokeTarget(k) }} aria-label={`Revoke key ${k.name}`}>Revoke</Button>}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-xs text-muted-foreground">&ldquo;Last used&rdquo; is updated at most once a minute.</p>
      </QueryState>

      <section aria-labelledby="use-key" className="mt-8 space-y-3 rounded-xl border border-border bg-card p-4 text-sm sm:p-6">
        <h2 id="use-key" className="font-semibold">Use a key</h2>
        <p>Send the key in the <code className={codeClass}>x-api-key</code> header of every request. This example lists the courses of the workspace:</p>
        <pre tabIndex={0} aria-label="Example request" className="overflow-x-auto rounded-lg border border-border bg-muted/40 p-3 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><code>{CURL}</code></pre>
        <CopyButton text={CURL} label="Copy example" />
      </section>

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader><DialogTitle>Create API key</DialogTitle><DialogDescription>Say where it is used and what it may do.</DialogDescription></DialogHeader>
          <CreateKeyForm onCreated={(k) => { revoke.reset(); setCreateOpen(false); setCreated(k); void qc.invalidateQueries({ queryKey: ["api-keys"] }) }} />
        </DialogContent>
      </Dialog>
      <RevealDialog created={created} onClose={() => setCreated(null)} />
      <ConfirmDialog open={revokeTarget !== null} onOpenChange={(o) => !o && setRevokeTarget(null)} title={`Revoke "${revokeTarget?.name ?? ""}"?`} description="Requests that use this key are refused from now on. This cannot be undone." confirmLabel="Revoke key" pending={revoke.isPending} error={revoke.error} onConfirm={() => revokeTarget && revoke.mutate(revokeTarget)} />
    </div>
  )
}

function CreateKeyForm({ onCreated }: { onCreated: (k: ApiKeyCreated) => void }) {
  const [name, setName] = React.useState("")
  const [expiry, setExpiry] = React.useState("")
  const [limited, setLimited] = React.useState(false)
  const [access, setAccess] = React.useState<Access>({})
  const [missing, setMissing] = React.useState(false)
  const scopes = toScopes(access)
  const create = useMutation({
    mutationFn: () => api.apiKeys.create({ name: name.trim(), ...(expiry ? { expiresInDays: Number(expiry) } : {}), ...(limited ? { scopes } : {}) }),
    onSuccess: onCreated,
  })
  const choice = "flex min-h-10 cursor-pointer items-center gap-3 rounded-md px-2 text-sm hover:bg-accent"
  return (
    <form
      className="min-w-0 space-y-4"
      onSubmit={(e) => {
        e.preventDefault()
        if (!name.trim() || create.isPending) return
        // An empty scope list means full access to the API, so it must never be sent by accident.
        if (limited && scopes.length === 0) return setMissing(true)
        create.mutate()
      }}
    >
      <Field label="Name" htmlFor="key-name"><input id="key-name" required autoFocus maxLength={100} className={inputClass} value={name} onChange={(e) => setName(e.target.value)} placeholder="CI pipeline" /></Field>
      <Field label="Expires" htmlFor="key-expiry">
        <select id="key-expiry" className={inputClass} value={expiry} onChange={(e) => setExpiry(e.target.value)}>
          <option value="">Never</option><option value="30">In 30 days</option><option value="90">In 90 days</option><option value="365">In 1 year</option>
        </select>
      </Field>
      <fieldset>
        <legend className="mb-1 text-sm font-medium">Access</legend>
        <label className={choice}><input type="radio" className="h-4 w-4 shrink-0 accent-primary" checked={!limited} onChange={() => { setLimited(false); setMissing(false) }} /> Full access: everything an instructor can do</label>
        <label className={choice}><input type="radio" className="h-4 w-4 shrink-0 accent-primary" checked={limited} onChange={() => setLimited(true)} /> Only the areas I choose</label>
      </fieldset>
      {limited ? (
        <fieldset className="space-y-2 rounded-lg border border-border p-3" aria-describedby={missing ? "key-scopes-error" : undefined}>
          <legend className="px-1 text-sm font-medium">Areas</legend>
          {API_SCOPE_RESOURCES.map((r) => (
            <div key={r.id} className="flex flex-wrap items-center justify-between gap-2">
              <label htmlFor={`scope-${r.id}`} className="text-sm">{r.label}</label>
              <select id={`scope-${r.id}`} className={`${inputClass} !w-44`} value={access[r.id] ?? ""} onChange={(e) => { setMissing(false); setAccess((a) => ({ ...a, [r.id]: e.target.value as Level })) }}>
                <option value="">No access</option><option value="read">Read</option><option value="write">Read and write</option>
              </select>
            </div>
          ))}
          {missing ? <p id="key-scopes-error" role="alert" className="text-sm font-medium">Choose access for at least one area, or select full access.</p> : null}
        </fieldset>
      ) : null}
      <FormError error={create.error} />
      <DialogFooter><SubmitButton pending={create.isPending} pendingLabel="Creating...">Create key</SubmitButton></DialogFooter>
    </form>
  )
}

/** Shows the full secret once; the user must acknowledge before it disappears for good. */
function RevealDialog({ created, onClose }: { created: ApiKeyCreated | null; onClose: () => void }) {
  return (
    <Dialog open={created !== null} onOpenChange={(o) => { if (!o) onClose() }}>
      <DialogContent onInteractOutside={(e) => e.preventDefault()}>
        <DialogHeader><DialogTitle>Copy your new key</DialogTitle><DialogDescription>This is the only time the full key is shown. After you close this dialog it cannot be retrieved.</DialogDescription></DialogHeader>
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="new-key" className="sr-only">New API key</label>
          <input id="new-key" readOnly value={created?.key ?? ""} onFocus={(e) => e.currentTarget.select()} className={`${inputClass} min-w-0 flex-1 font-mono text-xs`} />
          <CopyButton text={created?.key ?? ""} label="Copy key" />
        </div>
        <p className="text-sm">If you lose it, revoke it and create a new one.</p>
        <DialogFooter><Button onClick={onClose}>I have copied it</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
