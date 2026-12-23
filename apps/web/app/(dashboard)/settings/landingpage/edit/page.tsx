"use client"

import * as React from "react"
import Link from "next/link"
import { ArrowLeft } from "lucide-react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { api, type Branding, type CurrentWorkspace } from "@/lib/api"
import { brandBanner, brandTokens, longHex } from "@/lib/brand"
import { Button } from "@/components/ui/button"
import { Field, FormError, PageHeader, QueryState, RoleGate, SubmitButton, inputClass } from "@/components/page/kit"

const FIELDS = ["displayName", "tagline", "primaryColor", "secondaryColor", "logoUrl", "faviconUrl", "fontFamily"] as const
const FONTS = [["Inter", "Inter"], ["Georgia", "Georgia"], ["monospace", "Monospace"]] as const
const DEFAULT_COLOR = { primaryColor: "#4f46e5", secondaryColor: "#0ea5e9" }

/** Only fields the API knows and that have a value: it rejects unknown fields and empty addresses or colors. */
function clean(b: Branding): Branding {
  const out: Branding = {}
  for (const k of FIELDS) {
    const v = b[k]
    if (typeof v === "string" && v.trim()) out[k] = v.trim()
  }
  return out
}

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
      <Link href="/settings" className="mb-4 inline-flex min-h-10 items-center gap-1 text-sm font-medium underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><ArrowLeft className="h-4 w-4" aria-hidden /> Back to settings</Link>
      <PageHeader title="Branding" description="How your public academy pages look." />
      {query.data ? <BrandingForm name={query.data.name} slug={query.data.slug} saved={clean(query.data.branding ?? {})} /> : <QueryState query={query}>{null}</QueryState>}
    </div>
  )
}

function BrandingForm({ name, slug, saved }: { name: string; slug: string; saved: Branding }) {
  const qc = useQueryClient()
  const [b, setB] = React.useState<Branding>(saved)
  const value = clean(b)
  const dirty = FIELDS.some((k) => value[k] !== saved[k])
  const set = (k: keyof Branding) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const v = e.target.value
    setB((s) => ({ ...s, [k]: v }))
  }
  const save = useMutation({
    mutationFn: (branding: Branding) => api.workspaces.updateCurrent({ branding }),
    onSuccess: (_, branding) => {
      qc.setQueryData<CurrentWorkspace>(["workspace"], (old) => (old ? { ...old, branding } : old))
      void qc.invalidateQueries({ queryKey: ["workspace"] })
      void qc.invalidateQueries({ queryKey: ["setup-progress"] })
      void qc.invalidateQueries({ queryKey: ["public", "org", slug] })
    },
  })
  const colorField = (k: "primaryColor" | "secondaryColor", id: string, label: string, hint: string) => (
    <Field label={label} htmlFor={id} hint={hint}>
      <div className="flex items-center gap-2">
        <input id={id} type="color" className="h-10 min-w-0 flex-1 rounded-lg border border-border bg-background p-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" value={longHex(b[k]) ?? DEFAULT_COLOR[k]} onChange={set(k)} />
        {b[k] ? <Button type="button" size="sm" variant="outline" aria-label={`Clear ${label.toLowerCase()}`} onClick={() => setB((s) => ({ ...s, [k]: undefined }))}>Clear</Button> : <span className="text-xs text-muted-foreground">Not set</span>}
      </div>
    </Field>
  )
  const logo = value.logoUrl && /^https?:\/\//i.test(value.logoUrl) ? value.logoUrl : undefined
  const shownName = value.displayName ?? name

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <form className="min-w-0 space-y-4" onSubmit={(e) => { e.preventDefault(); if (dirty && !save.isPending) save.mutate(value) }}>
        <Field label="Display name" htmlFor="b-name"><input id="b-name" maxLength={100} className={inputClass} value={b.displayName ?? ""} placeholder={name} onChange={set("displayName")} /></Field>
        <Field label="Tagline" htmlFor="b-tag"><input id="b-tag" maxLength={200} className={inputClass} value={b.tagline ?? ""} onChange={set("tagline")} /></Field>
        <div className="grid gap-4 sm:grid-cols-2">
          {colorField("primaryColor", "b-pc", "Primary color", "Buttons, progress bars and the letter shown when there is no logo.")}
          {colorField("secondaryColor", "b-sc", "Secondary color", "The tint behind the welcome title. Without it, the primary color is used.")}
        </div>
        <Field label="Logo URL" htmlFor="b-logo" hint="A public image address starting with https://. Download links from the media library expire after a few minutes, so they do not work here."><input id="b-logo" type="url" maxLength={500} className={inputClass} value={b.logoUrl ?? ""} onChange={set("logoUrl")} placeholder="https://..." /></Field>
        <Field label="Favicon URL" htmlFor="b-fav" hint="The small icon in the browser tab. A public image address starting with https://. Changes can take a minute to appear."><input id="b-fav" type="url" maxLength={500} className={inputClass} value={b.faviconUrl ?? ""} onChange={set("faviconUrl")} placeholder="https://..." /></Field>
        <Field label="Font" htmlFor="b-font" hint="Visitors see it if the font is installed on their device.">
          <select id="b-font" className={inputClass} value={b.fontFamily ?? ""} onChange={set("fontFamily")}>
            <option value="">Default</option>
            {FONTS.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
            {saved.fontFamily && !FONTS.some(([v]) => v === saved.fontFamily) ? <option value={saved.fontFamily}>{saved.fontFamily}</option> : null}
          </select>
        </Field>
        <FormError error={save.error} />
        <div className="flex flex-wrap items-center gap-3">
          <SubmitButton disabled={!dirty} pending={save.isPending} pendingLabel="Saving...">Save branding</SubmitButton>
          <p role="status" className="text-sm">{dirty ? (save.isPending ? "" : "You have unsaved changes.") : save.isSuccess ? "Branding saved." : ""}</p>
        </div>
      </form>
      <section aria-label="Preview" className="min-w-0 self-start overflow-hidden rounded-xl border border-border" style={{ ...brandTokens(value), fontFamily: value.fontFamily }}>
        <div className="flex items-center gap-2 border-b border-border bg-card p-4 text-xl font-bold">
          {logo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={logo} alt="" className="h-8 w-8 shrink-0 rounded-lg object-contain" />
          ) : (
            <span aria-hidden className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground">{shownName.charAt(0).toUpperCase()}</span>
          )}
          <span className="min-w-0 break-words">{shownName}</span>
        </div>
        <div className="space-y-3 px-4 py-10 text-center" style={brandBanner(value)}>
          <p className="break-words text-2xl font-extrabold">Welcome to {shownName}</p>
          {value.tagline ? <p className="break-words">{value.tagline}</p> : null}
          <p className="inline-block rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground">View course</p>
        </div>
      </section>
    </div>
  )
}
