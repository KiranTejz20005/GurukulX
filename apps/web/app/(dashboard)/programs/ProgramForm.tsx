"use client"

import * as React from "react"
import { ArrowDown, ArrowUp, X } from "lucide-react"
import { useQuery } from "@tanstack/react-query"
import { api, toItems, type Course } from "@/lib/api"
import { Field, FormError, SubmitButton, inputClass } from "@/components/page/kit"

export interface ProgramValues { title: string; description: string; published: boolean; courseIds: string[] }

export function ProgramForm({ initial, submitLabel, pending, error, onSubmit }: { initial: ProgramValues; submitLabel: string; pending: boolean; error: unknown; onSubmit: (v: ProgramValues) => void }) {
  const [v, setV] = React.useState(initial)
  const courses = useQuery({ queryKey: ["courses"], queryFn: api.courses.getAll })
  const all = toItems<Course>(courses.data)
  const byId = new Map(all.map((c) => [c.id, c]))
  const available = all.filter((c) => !v.courseIds.includes(c.id))
  const move = (i: number, to: number) => setV((s) => { const ids = s.courseIds.slice(); const [x] = ids.splice(i, 1); ids.splice(to, 0, x as string); return { ...s, courseIds: ids } })
  return (
    <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); if (v.title.trim() && !pending) onSubmit({ ...v, title: v.title.trim() }) }}>
      <Field label="Title" htmlFor="p-title"><input id="p-title" required maxLength={200} className={inputClass} value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} /></Field>
      <Field label="Description" htmlFor="p-desc"><textarea id="p-desc" rows={3} className={inputClass} value={v.description} onChange={(e) => setV({ ...v, description: e.target.value })} /></Field>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={v.published} onChange={(e) => setV({ ...v, published: e.target.checked })} /> Published (visible to learners)</label>
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Courses in this program (in order)</legend>
        {v.courseIds.length === 0 ? <p className="text-sm text-muted-foreground">No courses added yet.</p> : (
          <ol className="space-y-1">
            {v.courseIds.map((id, i) => (
              <li key={id} className="flex items-center gap-2 rounded-lg border border-border px-3 py-1.5 text-sm">
                <span className="w-5 text-muted-foreground">{i + 1}.</span><span className="flex-1 truncate">{byId.get(id)?.title ?? id}</span>
                <button type="button" aria-label={`Move ${byId.get(id)?.title ?? id} up`} disabled={i === 0} onClick={() => move(i, i - 1)} className="rounded p-1 disabled:opacity-30"><ArrowUp className="h-4 w-4" aria-hidden /></button>
                <button type="button" aria-label={`Move ${byId.get(id)?.title ?? id} down`} disabled={i === v.courseIds.length - 1} onClick={() => move(i, i + 1)} className="rounded p-1 disabled:opacity-30"><ArrowDown className="h-4 w-4" aria-hidden /></button>
                <button type="button" aria-label={`Remove ${byId.get(id)?.title ?? id}`} onClick={() => setV({ ...v, courseIds: v.courseIds.filter((x) => x !== id) })} className="rounded p-1 text-muted-foreground hover:text-destructive"><X className="h-4 w-4" aria-hidden /></button>
              </li>
            ))}
          </ol>
        )}
        <div className="flex items-center gap-2">
          <label htmlFor="p-add" className="sr-only">Add a course</label>
          <select id="p-add" className={inputClass} value="" onChange={(e) => e.target.value && setV({ ...v, courseIds: [...v.courseIds, e.target.value] })} disabled={courses.isLoading || available.length === 0}>
            <option value="">{courses.isLoading ? "Loading courses..." : available.length === 0 ? "No more courses to add" : "Add a course..."}</option>
            {available.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
          </select>
        </div>
      </fieldset>
      <FormError error={error ?? (courses.isError ? courses.error : null)} />
      <SubmitButton pending={pending} pendingLabel="Saving...">{submitLabel}</SubmitButton>
    </form>
  )
}
