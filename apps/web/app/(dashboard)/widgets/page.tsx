"use client"

import * as React from "react"
import { Code2, LayoutGrid, Pencil, Plus, Trash2 } from "lucide-react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { api, toItems, type Course, type Widget } from "@/lib/api"
import { embedSnippet, embedUrl } from "@/components/page/embed"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { ConfirmDialog, CopyButton, EmptyState, ErrorState, Field, FormError, PageHeader, QueryState, RoleGate, SubmitButton, inputClass } from "@/components/page/kit"

const MAX_COURSES = 100
const widgetCourseIds = (w: Widget) => w.courseIds ?? (w.courses ?? []).map((c) => c.courseId)
const hiddenCount = (w: Widget) => (w.courses ?? []).filter((c) => c.course?.published === false).length
/** `<input type="color">` only understands #rrggbb; the API also accepts shorter and longer forms. */
const colorValue = (v: string) => (/^#[0-9a-f]{3,4}$/i.test(v) ? `#${[...v.slice(1, 4)].map((c) => c + c).join("")}` : v.slice(0, 7))

export default function WidgetsPage() {
  return (
    <RoleGate roles={["ADMIN", "INSTRUCTOR"]} fallback="notice">
      <Widgets />
    </RoleGate>
  )
}

function Widgets() {
  const qc = useQueryClient()
  const [editing, setEditing] = React.useState<Widget | "new" | null>(null)
  const [embedFor, setEmbedFor] = React.useState<Widget | null>(null)
  const [toDelete, setToDelete] = React.useState<Widget | null>(null)
  const [notice, setNotice] = React.useState("")
  const query = useQuery({ queryKey: ["widgets"], queryFn: api.widgets.findAll })
  const widgets = toItems(query.data)
  const del = useMutation({
    mutationFn: (w: Widget) => api.widgets.delete(w.id),
    onSuccess: () => { setToDelete(null); setNotice("Widget deleted."); void qc.invalidateQueries({ queryKey: ["widgets"] }) },
  })
  const openForm = (w: Widget | "new") => { setNotice(""); setEditing(w) }

  return (
    <div>
      <PageHeader title="Embeddable widgets" description="Show a grid, list or carousel of your published courses on any website." actions={<Button onClick={() => openForm("new")}><Plus aria-hidden /> Create widget</Button>} />
      <p role="status" className={notice ? "mb-4 text-sm" : undefined}>{notice}</p>
      <QueryState query={query} isEmpty={widgets.length === 0} empty={<EmptyState icon={<LayoutGrid className="h-8 w-8" />} title="No widgets yet" description="Create a widget, pick the courses to show, and paste the embed code into your site." action={<Button onClick={() => openForm("new")}>Create widget</Button>} />}>
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {widgets.map((w) => {
            const count = widgetCourseIds(w).length
            const hidden = hiddenCount(w)
            return (
              <li key={w.id} className="min-w-0 rounded-xl border border-border bg-card p-5">
                <div className="mb-3 flex items-center gap-2"><span className="h-3 w-3 shrink-0 rounded-full border border-border" style={{ background: w.primaryColor }} aria-hidden /><h2 className="min-w-0 break-words font-semibold">{w.name}</h2></div>
                <p className="text-sm text-muted-foreground">{w.layout} layout, {w.theme} theme, {count} course{count === 1 ? "" : "s"}{hidden ? ` (${hidden} not published, so not shown)` : ""}</p>
                <div className="mt-4 flex flex-wrap gap-2">
                  <Button size="sm" variant="outline" aria-label={`Embed code and preview: ${w.name}`} onClick={() => setEmbedFor(w)}><Code2 aria-hidden /> Embed code</Button>
                  <Button size="sm" variant="outline" onClick={() => openForm(w)} aria-label={`Edit widget ${w.name}`}><Pencil aria-hidden /></Button>
                  <Button size="sm" variant="outline" onClick={() => { setNotice(""); del.reset(); setToDelete(w) }} aria-label={`Delete widget ${w.name}`}><Trash2 aria-hidden /></Button>
                </div>
              </li>
            )
          })}
        </ul>
      </QueryState>

      <Dialog open={editing !== null} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader><DialogTitle>{editing === "new" ? "Create widget" : "Edit widget"}</DialogTitle><DialogDescription>Choose how courses are displayed.</DialogDescription></DialogHeader>
          {editing !== null ? <WidgetForm widget={editing === "new" ? null : editing} onSaved={() => { setEditing(null); setNotice("Widget saved.") }} /> : null}
        </DialogContent>
      </Dialog>
      <Dialog open={embedFor !== null} onOpenChange={(o) => !o && setEmbedFor(null)}>
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
          <DialogHeader><DialogTitle className="break-words">Embed {embedFor?.name}</DialogTitle><DialogDescription>Paste this HTML where the widget should appear. Later changes to the widget show up without changing the code.</DialogDescription></DialogHeader>
          {embedFor ? <EmbedDetails widget={embedFor} /> : null}
        </DialogContent>
      </Dialog>
      <ConfirmDialog open={toDelete !== null} onOpenChange={(o) => !o && setToDelete(null)} title={`Delete widget "${toDelete?.name ?? ""}"?`} description="Sites that embed it will show an error instead of your courses. This cannot be undone." confirmLabel="Delete widget" pending={del.isPending} error={del.error} onConfirm={() => toDelete && del.mutate(toDelete)} />
    </div>
  )
}

function EmbedDetails({ widget }: { widget: Widget }) {
  const code = embedSnippet(widget.id, widget.name)
  return (
    <div className="min-w-0 space-y-4">
      <div className="space-y-2">
        <label htmlFor="embed-code" className="text-sm font-medium">Embed code</label>
        <textarea id="embed-code" readOnly rows={4} value={code} onFocus={(e) => e.currentTarget.select()} className={`${inputClass} font-mono text-xs`} />
        <CopyButton text={code} label="Copy code" />
      </div>
      <div className="space-y-2">
        <h3 className="text-sm font-medium">Preview</h3>
        {/* The real embed page. Without the top-navigation permission its links cannot replace the dashboard. */}
        <iframe src={embedUrl(widget.id)} title={`Preview of ${widget.name}`} sandbox="allow-scripts allow-same-origin" className="h-80 w-full rounded-lg border border-border" />
        <p className="text-xs text-muted-foreground">Links are turned off in this preview.</p>
      </div>
    </div>
  )
}

function WidgetForm({ widget, onSaved }: { widget: Widget | null; onSaved: () => void }) {
  const qc = useQueryClient()
  const [name, setName] = React.useState(widget?.name ?? "")
  const [theme, setTheme] = React.useState(widget?.theme ?? "dark")
  const [layout, setLayout] = React.useState(widget?.layout ?? "grid")
  const [color, setColor] = React.useState(colorValue(widget?.primaryColor ?? "#3b82f6"))
  const [selected, setSelected] = React.useState<string[]>(widget ? widgetCourseIds(widget) : [])
  const courses = useQuery({ queryKey: ["courses"], queryFn: api.courses.getAll })

  // Courses already in the widget stay listed even when unpublished; otherwise they could not be removed.
  const all = toItems<Course>(courses.data)
  const attached = (widget?.courses ?? []).flatMap((c) => (c.course && !all.some((x) => x.id === c.courseId) ? [c.course] : []))
  const initial = widget ? widgetCourseIds(widget) : []
  const options = [...all, ...attached].filter((c) => c.published || initial.includes(c.id))

  const save = useMutation({
    mutationFn: () => {
      const body = { name: name.trim(), theme, layout, primaryColor: color, courseIds: selected }
      return widget ? api.widgets.update(widget.id, body) : api.widgets.create(body)
    },
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ["widgets"] }); onSaved() },
  })
  const toggle = (id: string) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]))
  return (
    <form className="min-w-0 space-y-4" onSubmit={(e) => { e.preventDefault(); if (name.trim() && !save.isPending) save.mutate() }}>
      <Field label="Name" htmlFor="w-name"><input id="w-name" required maxLength={100} className={inputClass} value={name} onChange={(e) => setName(e.target.value)} /></Field>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Theme" htmlFor="w-theme"><select id="w-theme" className={inputClass} value={theme} onChange={(e) => setTheme(e.target.value)}><option value="dark">Dark</option><option value="light">Light</option><option value="system">System</option></select></Field>
        <Field label="Layout" htmlFor="w-layout"><select id="w-layout" className={inputClass} value={layout} onChange={(e) => setLayout(e.target.value)}><option value="grid">Grid</option><option value="list">List</option><option value="carousel">Carousel</option></select></Field>
        <Field label="Button color" htmlFor="w-color"><input id="w-color" type="color" className="h-10 w-full rounded-lg border border-border bg-background p-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" value={color} onChange={(e) => setColor(e.target.value)} /></Field>
      </div>
      <fieldset className="min-w-0 space-y-2">
        <legend className="text-sm font-medium">Courses to show</legend>
        {courses.isLoading ? <p role="status" className="text-sm text-muted-foreground">Loading courses...</p> : courses.isError ? <ErrorState error={courses.error} onRetry={() => void courses.refetch()} /> : options.length === 0 ? <p className="text-sm text-muted-foreground">No published courses yet. Publish a course first.</p> : (
          <>
            <p className="text-xs text-muted-foreground">They appear in the order you select them. The number shows the position.</p>
            <ul className="max-h-48 overflow-y-auto rounded-lg border border-border p-2">
              {options.map((c) => {
                const position = selected.indexOf(c.id) + 1
                return (
                  <li key={c.id}>
                    <label className="flex min-h-10 cursor-pointer items-center gap-3 rounded px-2 text-sm hover:bg-accent">
                      <input type="checkbox" className="h-4 w-4 shrink-0 accent-primary" checked={position > 0} disabled={position === 0 && selected.length >= MAX_COURSES} onChange={() => toggle(c.id)} />
                      <span className="min-w-0 flex-1 break-words">{c.title}{c.published ? "" : " (not published, so not shown)"}</span>
                      {position ? <span className="tabular-nums text-muted-foreground" aria-hidden>{position}</span> : null}
                    </label>
                  </li>
                )
              })}
            </ul>
          </>
        )}
      </fieldset>
      <FormError error={save.error} />
      <SubmitButton pending={save.isPending} pendingLabel="Saving...">{widget ? "Save widget" : "Create widget"}</SubmitButton>
    </form>
  )
}
