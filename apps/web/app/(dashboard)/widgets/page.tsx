"use client"

import * as React from "react"
import { Code2, LayoutGrid, Pencil, Plus, Trash2 } from "lucide-react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { api, toItems, type Course, type Widget } from "@/lib/api"
import { embedSnippet } from "@/components/page/embed"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { ConfirmDialog, CopyButton, EmptyState, Field, FormError, PageHeader, QueryState, RoleGate, SubmitButton, inputClass } from "@/components/page/kit"

const widgetCourseIds = (w: Widget) => w.courseIds ?? (w.courses ?? []).map((c) => c.courseId)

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
  const query = useQuery({ queryKey: ["widgets"], queryFn: api.widgets.findAll })
  const widgets = toItems(query.data)
  const del = useMutation({ mutationFn: (w: Widget) => api.widgets.delete(w.id), onSuccess: () => { setToDelete(null); void qc.invalidateQueries({ queryKey: ["widgets"] }) } })

  return (
    <div>
      <PageHeader title="Embeddable widgets" description="Show a grid, list or carousel of your published courses on any website." actions={<Button onClick={() => setEditing("new")}><Plus aria-hidden /> Create widget</Button>} />
      <QueryState query={query} isEmpty={widgets.length === 0} empty={<EmptyState icon={<LayoutGrid className="h-8 w-8" />} title="No widgets yet" description="Create a widget, pick the courses to show, and paste the embed code into your site." action={<Button onClick={() => setEditing("new")}>Create widget</Button>} />}>
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {widgets.map((w) => (
            <li key={w.id} className="rounded-xl border border-border bg-card p-5">
              <div className="mb-3 flex items-center gap-2"><span className="h-3 w-3 rounded-full" style={{ background: w.primaryColor }} aria-hidden /><h2 className="font-semibold">{w.name}</h2></div>
              <p className="text-xs text-muted-foreground">{w.layout} layout, {w.theme} theme, {widgetCourseIds(w).length} course{widgetCourseIds(w).length === 1 ? "" : "s"}</p>
              <div className="mt-4 flex gap-2">
                <Button size="sm" variant="outline" onClick={() => setEmbedFor(w)}><Code2 aria-hidden /> Embed code</Button>
                <Button size="sm" variant="outline" onClick={() => setEditing(w)} aria-label={`Edit widget ${w.name}`}><Pencil aria-hidden /></Button>
                <Button size="sm" variant="outline" onClick={() => setToDelete(w)} aria-label={`Delete widget ${w.name}`}><Trash2 aria-hidden /></Button>
              </div>
            </li>
          ))}
        </ul>
      </QueryState>

      <WidgetDialog target={editing} onClose={() => setEditing(null)} />
      <Dialog open={embedFor !== null} onOpenChange={(o) => !o && setEmbedFor(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Embed {embedFor?.name}</DialogTitle><DialogDescription>Paste this HTML where the widget should appear.</DialogDescription></DialogHeader>
          {embedFor ? (<><label htmlFor="embed-code" className="sr-only">Embed code</label><textarea id="embed-code" readOnly rows={4} value={embedSnippet(embedFor.id)} onFocus={(e) => e.currentTarget.select()} className="w-full rounded-lg border border-border bg-muted/30 p-3 font-mono text-xs" /><CopyButton text={embedSnippet(embedFor.id)} label="Copy code" /></>) : null}
        </DialogContent>
      </Dialog>
      <ConfirmDialog open={toDelete !== null} onOpenChange={(o) => !o && setToDelete(null)} title={`Delete widget "${toDelete?.name ?? ""}"?`} description="Sites that embed it will stop showing courses." pending={del.isPending} error={del.error} onConfirm={() => toDelete && del.mutate(toDelete)} />
    </div>
  )
}

function WidgetDialog({ target, onClose }: { target: Widget | "new" | null; onClose: () => void }) {
  return (
    <Dialog open={target !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader><DialogTitle>{target === "new" ? "Create widget" : "Edit widget"}</DialogTitle><DialogDescription>Choose how courses are displayed.</DialogDescription></DialogHeader>
        {target !== null ? <WidgetForm key={target === "new" ? "new" : target.id} widget={target === "new" ? null : target} onDone={onClose} /> : null}
      </DialogContent>
    </Dialog>
  )
}

function WidgetForm({ widget, onDone }: { widget: Widget | null; onDone: () => void }) {
  const qc = useQueryClient()
  const [name, setName] = React.useState(widget?.name ?? "")
  const [theme, setTheme] = React.useState(widget?.theme ?? "dark")
  const [layout, setLayout] = React.useState(widget?.layout ?? "grid")
  const [color, setColor] = React.useState(widget?.primaryColor ?? "#3b82f6")
  const [selected, setSelected] = React.useState<string[]>(widget ? widgetCourseIds(widget) : [])
  const courses = useQuery({ queryKey: ["courses"], queryFn: api.courses.getAll })
  const published = toItems<Course>(courses.data).filter((c) => c.published)
  const save = useMutation({
    mutationFn: () => {
      const body = { name: name.trim(), theme, layout, primaryColor: color, courseIds: selected }
      return widget ? api.widgets.update(widget.id, body) : api.widgets.create(body)
    },
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ["widgets"] }); onDone() },
  })
  const toggle = (id: string) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]))
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (name.trim() && !save.isPending) save.mutate() }}>
      <Field label="Name" htmlFor="w-name"><input id="w-name" required maxLength={100} className={inputClass} value={name} onChange={(e) => setName(e.target.value)} /></Field>
      <div className="grid grid-cols-3 gap-3">
        <Field label="Theme" htmlFor="w-theme"><select id="w-theme" className={inputClass} value={theme} onChange={(e) => setTheme(e.target.value)}><option value="dark">Dark</option><option value="light">Light</option><option value="system">System</option></select></Field>
        <Field label="Layout" htmlFor="w-layout"><select id="w-layout" className={inputClass} value={layout} onChange={(e) => setLayout(e.target.value)}><option value="grid">Grid</option><option value="list">List</option><option value="carousel">Carousel</option></select></Field>
        <Field label="Accent color" htmlFor="w-color"><input id="w-color" type="color" className="h-10 w-full rounded-lg border border-border bg-background p-1" value={color} onChange={(e) => setColor(e.target.value)} /></Field>
      </div>
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Courses to show</legend>
        {courses.isLoading ? <p className="text-sm text-muted-foreground">Loading courses...</p> : published.length === 0 ? <p className="text-sm text-muted-foreground">No published courses yet. Publish a course first.</p> : (
          <ul className="max-h-48 space-y-1 overflow-y-auto rounded-lg border border-border p-2">
            {published.map((c) => (<li key={c.id}><label className="flex cursor-pointer items-center gap-2 rounded px-2 py-1 text-sm hover:bg-accent"><input type="checkbox" checked={selected.includes(c.id)} onChange={() => toggle(c.id)} /> {c.title}</label></li>))}
          </ul>
        )}
      </fieldset>
      <FormError error={save.error ?? (courses.isError ? courses.error : null)} />
      <SubmitButton pending={save.isPending} pendingLabel="Saving...">{widget ? "Save widget" : "Create widget"}</SubmitButton>
    </form>
  )
}
