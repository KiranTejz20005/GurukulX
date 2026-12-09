"use client"

import * as React from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { Palette } from "lucide-react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { api } from "@/lib/api"
import { getWebOrigin } from "@/lib/config"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Field, FormError, PageHeader, QueryState, RoleGate, SubmitButton, inputClass } from "@/components/page/kit"
import { useAuth } from "@/hooks/useAuth"

export default function SettingsPage() {
  return (
    <RoleGate roles={["ADMIN"]} fallback="notice">
      <WorkspaceSettings />
    </RoleGate>
  )
}

function WorkspaceSettings() {
  const query = useQuery({ queryKey: ["workspace"], queryFn: api.workspaces.getCurrent })
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <PageHeader title="Workspace settings" description="Name, public address and domain of your academy." />
      <QueryState query={query}>{query.data ? <SettingsForm ws={query.data} /> : null}</QueryState>
    </div>
  )
}

function SettingsForm({ ws }: { ws: { name: string; slug: string; customDomain?: string | null } }) {
  const qc = useQueryClient()
  const router = useRouter()
  const { logout } = useAuth()
  const [name, setName] = React.useState(ws.name)
  const [slug, setSlug] = React.useState(ws.slug)
  const [domain, setDomain] = React.useState(ws.customDomain ?? "")
  const [deleteOpen, setDeleteOpen] = React.useState(false)
  const [confirm, setConfirm] = React.useState("")
  const save = useMutation({
    mutationFn: () => api.workspaces.updateCurrent({ name: name.trim(), slug: slug.trim().toLowerCase(), customDomain: domain.trim() || null }),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ["workspace"] }); void qc.invalidateQueries({ queryKey: ["setup-progress"] }) },
  })
  const del = useMutation({ mutationFn: () => api.workspaces.deleteCurrent(confirm), onSuccess: async () => { await logout(); router.push("/login") } })

  return (
    <>
      <form className="space-y-5 rounded-xl border border-border bg-card p-6" onSubmit={(e) => { e.preventDefault(); if (name.trim() && slug.trim() && !save.isPending) save.mutate() }}>
        <Field label="Workspace name" htmlFor="ws-name"><input id="ws-name" required maxLength={100} className={inputClass} value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Public address" htmlFor="ws-slug" hint={`Your academy is at ${getWebOrigin()}/${slug || "your-slug"}. Changing it breaks old links.`}><input id="ws-slug" required pattern="[a-z0-9-]+" title="Lowercase letters, numbers and dashes" className={inputClass} value={slug} onChange={(e) => setSlug(e.target.value)} /></Field>
        <Field label="Custom domain (optional)" htmlFor="ws-domain" hint="Saved for your records. Point the domain's DNS at this app yourself; GurukulX does not verify it."><input id="ws-domain" className={inputClass} value={domain} placeholder="learn.example.com" onChange={(e) => setDomain(e.target.value)} /></Field>
        <FormError error={save.error} />
        {save.isSuccess ? <p role="status" className="text-sm text-green-600">Settings saved.</p> : null}
        <SubmitButton pending={save.isPending} pendingLabel="Saving...">Save settings</SubmitButton>
      </form>

      <section className="rounded-xl border border-border bg-card p-6">
        <h2 className="mb-1 font-semibold">Branding</h2>
        <p className="mb-3 text-sm text-muted-foreground">Colors, logo and tagline shown on your public academy page.</p>
        <Link href="/settings/landingpage/edit" className="inline-flex items-center gap-2 rounded-lg border border-border px-4 py-2 text-sm font-medium hover:bg-accent"><Palette className="h-4 w-4" aria-hidden /> Edit branding</Link>
      </section>

      <section className="space-y-3 rounded-xl border border-destructive/30 p-6" aria-labelledby="ws-danger">
        <h2 id="ws-danger" className="font-semibold text-destructive">Delete workspace</h2>
        <p className="text-sm text-muted-foreground">Permanently deletes all courses, learners and media in this workspace.</p>
        <Button variant="destructive" onClick={() => setDeleteOpen(true)}>Delete workspace</Button>
      </section>

      <Dialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Delete this workspace?</DialogTitle><DialogDescription>Type <strong>{ws.slug}</strong> to confirm. This cannot be undone.</DialogDescription></DialogHeader>
          <Field label="Workspace address" htmlFor="ws-confirm"><input id="ws-confirm" className={inputClass} value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="off" /></Field>
          <FormError error={del.error} />
          <Button variant="destructive" disabled={confirm !== ws.slug || del.isPending} aria-busy={del.isPending} onClick={() => del.mutate()}>Delete permanently</Button>
        </DialogContent>
      </Dialog>
    </>
  )
}
