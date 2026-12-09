"use client"

import * as React from "react"
import { Key, Plus, ShieldAlert } from "lucide-react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { api, toItems, type ApiKeyCreated, type ApiKeyRecord } from "@/lib/api"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { ConfirmDialog, CopyButton, EmptyState, Field, FormError, PageHeader, QueryState, RoleGate, SubmitButton, formatDate, inputClass } from "@/components/page/kit"

export default function ApiSettingsPage() {
  return (
    <RoleGate roles={["ADMIN"]} fallback="notice">
      <ApiKeys />
    </RoleGate>
  )
}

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

  return (
    <div>
      <PageHeader title="API keys" description="Keys let scripts and integrations call the GurukulX API for this workspace." actions={<Button onClick={() => setCreateOpen(true)}><Plus aria-hidden /> Create key</Button>} />
      <div className="mb-6 flex gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm">
        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" aria-hidden />
        <p>A key is shown in full only once, when you create it. Store it in a secret manager and never put it in client-side code or a public repository. Send it in the <code className="rounded bg-muted px-1">x-api-key</code> header.</p>
      </div>

      <QueryState query={query} isEmpty={keys.length === 0} empty={<EmptyState icon={<Key className="h-8 w-8" />} title="No API keys yet" description="Create a key to call the API from scripts or other systems." action={<Button onClick={() => setCreateOpen(true)}>Create key</Button>} />}>
        <div className="overflow-x-auto rounded-xl border border-border bg-card">
          <table className="w-full text-left text-sm">
            <caption className="sr-only">API keys</caption>
            <thead className="border-b border-border bg-muted/50 text-muted-foreground"><tr><th scope="col" className="px-4 py-3 font-medium">Name</th><th scope="col" className="px-4 py-3 font-medium">Key</th><th scope="col" className="px-4 py-3 font-medium">Created</th><th scope="col" className="px-4 py-3 font-medium">Last used</th><th scope="col" className="px-4 py-3 font-medium">Status</th><th scope="col" className="px-4 py-3 text-right font-medium">Actions</th></tr></thead>
            <tbody className="divide-y divide-border">
              {keys.map((k) => (
                <tr key={k.id}>
                  <td className="px-4 py-3 font-medium">{k.name}</td>
                  <td className="px-4 py-3 font-mono text-xs">{k.keyPrefix}&hellip;</td>
                  <td className="px-4 py-3 text-muted-foreground">{formatDate(k.createdAt)}</td>
                  <td className="px-4 py-3 text-muted-foreground">{k.lastUsedAt ? formatDate(k.lastUsedAt) : "Never"}</td>
                  <td className="px-4 py-3">{k.revokedAt ? <span className="text-xs text-destructive">Revoked</span> : k.expiresAt && new Date(k.expiresAt) < new Date() ? <span className="text-xs text-amber-600">Expired</span> : <span className="text-xs text-green-600">Active</span>}</td>
                  <td className="px-4 py-3 text-right">{k.revokedAt ? null : <button type="button" onClick={() => setRevokeTarget(k)} aria-label={`Revoke key ${k.name}`} className="text-xs font-medium text-destructive hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Revoke</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </QueryState>

      <CreateKeyDialog open={createOpen} onOpenChange={setCreateOpen} onCreated={(k) => { setCreated(k); void qc.invalidateQueries({ queryKey: ["api-keys"] }) }} />
      <RevealDialog created={created} onClose={() => setCreated(null)} />
      <ConfirmDialog open={revokeTarget !== null} onOpenChange={(o) => !o && setRevokeTarget(null)} title={`Revoke "${revokeTarget?.name ?? ""}"?`} description="Anything using this key will immediately get 401 errors. This cannot be undone." confirmLabel="Revoke key" pending={revoke.isPending} error={revoke.error} onConfirm={() => revokeTarget && revoke.mutate(revokeTarget)} />
    </div>
  )
}

function CreateKeyDialog({ open, onOpenChange, onCreated }: { open: boolean; onOpenChange: (o: boolean) => void; onCreated: (k: ApiKeyCreated) => void }) {
  const [name, setName] = React.useState("")
  const [expiry, setExpiry] = React.useState("")
  const create = useMutation({
    mutationFn: () => api.apiKeys.create({ name: name.trim(), ...(expiry ? { expiresInDays: Number(expiry) } : {}) }),
    onSuccess: (k) => { setName(""); setExpiry(""); onOpenChange(false); onCreated(k) },
  })
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader><DialogTitle>Create API key</DialogTitle><DialogDescription>Give the key a name that tells you where it is used.</DialogDescription></DialogHeader>
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (name.trim() && !create.isPending) create.mutate() }}>
          <Field label="Name" htmlFor="key-name"><input id="key-name" required autoFocus maxLength={100} className={inputClass} value={name} onChange={(e) => setName(e.target.value)} placeholder="CI pipeline" /></Field>
          <Field label="Expires" htmlFor="key-expiry">
            <select id="key-expiry" className={inputClass} value={expiry} onChange={(e) => setExpiry(e.target.value)}>
              <option value="">Never</option><option value="30">In 30 days</option><option value="90">In 90 days</option><option value="365">In 1 year</option>
            </select>
          </Field>
          <FormError error={create.error} />
          <DialogFooter><SubmitButton pending={create.isPending} pendingLabel="Creating...">Create key</SubmitButton></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** Shows the full secret once; the user must acknowledge before it disappears for good. */
function RevealDialog({ created, onClose }: { created: ApiKeyCreated | null; onClose: () => void }) {
  return (
    <Dialog open={created !== null} onOpenChange={(o) => { if (!o) onClose() }}>
      <DialogContent>
        <DialogHeader><DialogTitle>Copy your new key</DialogTitle><DialogDescription>This is the only time the full key is shown. After you close this dialog it cannot be retrieved.</DialogDescription></DialogHeader>
        <div className="flex items-center gap-2">
          <label htmlFor="new-key" className="sr-only">New API key</label>
          <input id="new-key" readOnly value={created?.key ?? ""} onFocus={(e) => e.currentTarget.select()} className="flex-1 rounded-lg border border-border bg-muted/30 px-3 py-2 font-mono text-xs" />
          <CopyButton text={created?.key ?? ""} label="Copy key" />
        </div>
        <p role="alert" className="text-xs text-amber-600">Store it somewhere safe now. If you lose it, revoke it and create a new one.</p>
        <DialogFooter><Button onClick={onClose}>I have copied it</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
