"use client"

import * as React from "react"
import Link from "next/link"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { api } from "@/lib/api"
import { Field, FormError, PageHeader, QueryState, RoleGate, SubmitButton, inputClass } from "@/components/page/kit"

interface Branding { displayName?: string; tagline?: string; primaryColor?: string; secondaryColor?: string; logoUrl?: string; faviconUrl?: string; fontFamily?: string }

export default function BrandingEditorPage() {
  return (
    <RoleGate roles={["ADMIN"]} fallback="notice">
      <Editor />
    </RoleGate>
  )
}

function Editor() {
  const query = useQuery({ queryKey: ["workspace"], queryFn: api.workspaces.getCurrent })
  return (
    <div className="mx-auto max-w-5xl">
      <Link href="/settings" className="mb-4 inline-block text-xs font-medium text-muted-foreground hover:text-foreground">Back to settings</Link>
      <PageHeader title="Branding" description="How your public academy page looks." />
      <QueryState query={query}>{query.data ? <BrandingForm name={query.data.name} initial={query.data.branding ?? {}} /> : null}</QueryState>
    </div>
  )
}

function BrandingForm({ name, initial }: { name: string; initial: Branding }) {
  const qc = useQueryClient()
  const [b, setB] = React.useState<Branding>({ primaryColor: "#4f46e5", secondaryColor: "#0ea5e9", ...initial })
  const set = (k: keyof Branding) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setB((s) => ({ ...s, [k]: e.target.value }))
  const save = useMutation({
    mutationFn: () => {
      // Empty strings are dropped so the API's URL/hex validators only see real values.
      const branding = Object.fromEntries(Object.entries(b).filter(([, v]) => typeof v === "string" && v.trim() !== "").map(([k, v]) => [k, (v as string).trim()]))
      return api.workspaces.updateCurrent({ branding })
    },
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ["workspace"] }); void qc.invalidateQueries({ queryKey: ["setup-progress"] }) },
  })
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (!save.isPending) save.mutate() }}>
        <Field label="Display name" htmlFor="b-name"><input id="b-name" className={inputClass} value={b.displayName ?? ""} placeholder={name} onChange={set("displayName")} /></Field>
        <Field label="Tagline" htmlFor="b-tag"><input id="b-tag" className={inputClass} value={b.tagline ?? ""} onChange={set("tagline")} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Primary color" htmlFor="b-pc"><input id="b-pc" type="color" className="h-10 w-full rounded-lg border border-border bg-background p-1" value={b.primaryColor ?? "#4f46e5"} onChange={set("primaryColor")} /></Field>
          <Field label="Secondary color" htmlFor="b-sc"><input id="b-sc" type="color" className="h-10 w-full rounded-lg border border-border bg-background p-1" value={b.secondaryColor ?? "#0ea5e9"} onChange={set("secondaryColor")} /></Field>
        </div>
        <Field label="Logo URL" htmlFor="b-logo" hint="A public http(s) image address. Upload files in Media and paste the link."><input id="b-logo" type="url" className={inputClass} value={b.logoUrl ?? ""} onChange={set("logoUrl")} placeholder="https://..." /></Field>
        <Field label="Favicon URL" htmlFor="b-fav"><input id="b-fav" type="url" className={inputClass} value={b.faviconUrl ?? ""} onChange={set("faviconUrl")} placeholder="https://..." /></Field>
        <Field label="Font" htmlFor="b-font"><select id="b-font" className={inputClass} value={b.fontFamily ?? ""} onChange={set("fontFamily")}><option value="">Default</option><option value="Inter">Inter</option><option value="Georgia">Georgia</option><option value="monospace">Monospace</option></select></Field>
        <FormError error={save.error} />
        {save.isSuccess ? <p role="status" className="text-sm text-green-600">Branding saved.</p> : null}
        <SubmitButton pending={save.isPending} pendingLabel="Saving...">Save branding</SubmitButton>
      </form>
      <div aria-label="Preview" className="rounded-xl border border-border p-6" style={{ fontFamily: b.fontFamily || undefined }}>
        <p className="mb-4 text-xs uppercase tracking-wider text-muted-foreground">Preview</p>
        <div className="flex items-center gap-3">
          {b.logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={b.logoUrl} alt="" className="h-10 w-10 rounded object-contain" />
          ) : (
            <span className="h-10 w-10 rounded" style={{ background: b.primaryColor }} aria-hidden />
          )}
          <span className="text-xl font-bold">{b.displayName || name}</span>
        </div>
        <p className="mt-3 text-muted-foreground">{b.tagline || "Your tagline appears here."}</p>
        <span className="mt-6 inline-block rounded-lg px-4 py-2 text-sm font-medium text-white" style={{ background: b.primaryColor }}>Browse courses</span>
        <span className="ml-3 inline-block rounded-lg border px-4 py-2 text-sm font-medium" style={{ borderColor: b.secondaryColor, color: b.secondaryColor }}>About us</span>
      </div>
    </div>
  )
}
