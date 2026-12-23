"use client"

import * as React from "react"
import Link from "next/link"
import { Palette } from "lucide-react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { api, type CurrentWorkspace } from "@/lib/api"
import { refreshAccessToken } from "@/lib/http"
import { getWebOrigin } from "@/lib/config"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Field, FormError, PageHeader, QueryState, RoleGate, SubmitButton, inputClass } from "@/components/page/kit"
import { useAuth } from "@/hooks/useAuth"

/** Same rule as the API: 3-40 lowercase letters, digits and hyphens, no hyphen at either end. */
const SLUG_RE = /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/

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
      {/* Loaded data stays on screen when a background refresh fails, so typed changes are never lost. */}
      {query.data ? <SettingsForm ws={query.data} /> : <QueryState query={query}>{null}</QueryState>}
    </div>
  )
}

function SettingsForm({ ws }: { ws: CurrentWorkspace }) {
  const qc = useQueryClient()
  const [name, setName] = React.useState(ws.name)
  const [slug, setSlug] = React.useState(ws.slug)
  const [domain, setDomain] = React.useState(ws.customDomain ?? "")
  const [deleteOpen, setDeleteOpen] = React.useState(false)

  const next = { name: name.trim(), slug: slug.trim().toLowerCase(), customDomain: domain.trim().toLowerCase() || null }
  const changes: Partial<typeof next> = {}
  if (next.name !== ws.name) changes.name = next.name
  if (next.slug !== ws.slug) changes.slug = next.slug
  if (next.customDomain !== (ws.customDomain ?? null)) changes.customDomain = next.customDomain
  const dirty = Object.keys(changes).length > 0
  const slugOk = SLUG_RE.test(next.slug)
  const nameOk = next.name.length >= 2

  const save = useMutation({
    mutationFn: async (body: Partial<typeof next>) => {
      await api.workspaces.updateCurrent(body)
      if (body.name === undefined && body.slug === undefined) return { menuUpdated: true }
      // The menu and the academy links read the name and address from the session.
      return { menuUpdated: await refreshAccessToken().then(() => true, () => false) }
    },
    onSuccess: (_, body) => {
      qc.setQueryData<CurrentWorkspace>(["workspace"], (old) => (old ? { ...old, ...body } : old))
      if (body.name !== undefined) setName(body.name)
      if (body.slug !== undefined) setSlug(body.slug)
      if (body.customDomain !== undefined) setDomain(body.customDomain ?? "")
      void qc.invalidateQueries({ queryKey: ["workspace"] })
      void qc.invalidateQueries({ queryKey: ["setup-progress"] })
    },
  })

  return (
    <>
      <form
        noValidate
        className="space-y-5 rounded-xl border border-border bg-card p-4 sm:p-6"
        onSubmit={(e) => { e.preventDefault(); if (dirty && slugOk && nameOk && !save.isPending) save.mutate(changes) }}
      >
        <Field label="Workspace name" htmlFor="ws-name">
          <input id="ws-name" required maxLength={100} aria-invalid={!nameOk} aria-describedby={nameOk ? undefined : "ws-name-error"} className={inputClass} value={name} onChange={(e) => setName(e.target.value)} />
          {nameOk ? null : <p id="ws-name-error" className="text-sm font-medium">Use at least 2 characters.</p>}
        </Field>
        <Field label="Public address" htmlFor="ws-slug">
          <input id="ws-slug" required maxLength={40} autoCapitalize="none" spellCheck={false} aria-invalid={!slugOk} aria-describedby="ws-slug-help" className={inputClass} value={slug} onChange={(e) => setSlug(e.target.value)} />
          <div id="ws-slug-help" className="space-y-1 text-xs text-muted-foreground">
            <p className="break-all">Your academy is at {getWebOrigin()}/{next.slug || "your-address"}</p>
            {slugOk ? null : <p className="text-sm font-medium text-foreground">Use 3 to 40 lowercase letters, numbers and hyphens. It cannot start or end with a hyphen.</p>}
            {slugOk && changes.slug ? <p className="text-sm font-medium text-foreground">Existing links to /{ws.slug} will stop working when you save.</p> : null}
          </div>
        </Field>
        <Field label="Custom domain (optional)" htmlFor="ws-domain" hint="Only stored for now: GurukulX does not check the domain or serve your academy on it.">
          <input id="ws-domain" maxLength={253} autoCapitalize="none" spellCheck={false} className={inputClass} value={domain} placeholder="learn.example.com" onChange={(e) => setDomain(e.target.value)} />
        </Field>
        <FormError error={save.error} />
        <div className="flex flex-wrap items-center gap-3">
          <SubmitButton disabled={!dirty || !slugOk || !nameOk} pending={save.isPending} pendingLabel="Saving...">Save settings</SubmitButton>
          <p role="status" className="text-sm">
            {dirty ? (save.isPending ? "" : "You have unsaved changes.") : save.isSuccess ? `Settings saved.${save.data.menuUpdated ? "" : " Reload the page to update the menu and links."}` : ""}
          </p>
        </div>
      </form>

      <section className="rounded-xl border border-border bg-card p-4 sm:p-6">
        <h2 className="mb-1 font-semibold">Branding</h2>
        <p className="mb-3 text-sm text-muted-foreground">Name, tagline, logo, color and font of your public academy pages.</p>
        <Button asChild variant="outline"><Link href="/settings/landingpage/edit"><Palette aria-hidden /> Edit branding</Link></Button>
      </section>

      <section className="space-y-3 rounded-xl border border-destructive/50 p-4 sm:p-6" aria-labelledby="ws-danger">
        <h2 id="ws-danger" className="font-semibold">Delete workspace</h2>
        <p className="text-sm text-muted-foreground">Permanently deletes all courses, learner progress, certificates and media of this workspace. People keep their accounts.</p>
        <Button variant="destructive" onClick={() => setDeleteOpen(true)}>Delete workspace</Button>
      </section>

      <Dialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete this workspace?</DialogTitle>
            <DialogDescription>Type <strong className="break-all text-foreground">{ws.slug}</strong> to confirm. This cannot be undone, and you will be signed out.</DialogDescription>
          </DialogHeader>
          <DeleteWorkspaceForm slug={ws.slug} />
        </DialogContent>
      </Dialog>
    </>
  )
}

function DeleteWorkspaceForm({ slug }: { slug: string }) {
  const { logout } = useAuth()
  const [confirm, setConfirm] = React.useState("")
  const matches = confirm.trim() === slug
  // Signing out also clears cached data and opens the login page.
  const del = useMutation({ mutationFn: () => api.workspaces.deleteCurrent(slug), onSuccess: () => logout() })
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (matches && !del.isPending) del.mutate() }}>
      <Field label="Workspace address" htmlFor="ws-confirm"><input id="ws-confirm" className={inputClass} value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="off" autoCapitalize="none" spellCheck={false} /></Field>
      <FormError error={del.error} />
      <DialogFooter><SubmitButton variant="destructive" disabled={!matches || del.isSuccess} pending={del.isPending} pendingLabel="Deleting...">Delete permanently</SubmitButton></DialogFooter>
    </form>
  )
}
