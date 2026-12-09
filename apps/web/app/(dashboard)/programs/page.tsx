"use client"

import * as React from "react"
import Link from "next/link"
import { Layers, Plus, Trash2 } from "lucide-react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { api, toItems, type Program } from "@/lib/api"
import { ConfirmDialog, EmptyState, FormError, PageHeader, QueryState, useRole } from "@/components/page/kit"

export default function ProgramsPage() {
  const qc = useQueryClient()
  const { isStaff } = useRole()
  const [toDelete, setToDelete] = React.useState<Program | null>(null)
  const query = useQuery({ queryKey: ["programs"], queryFn: api.programs.getAll })
  const programs = toItems(query.data)
  const refresh = () => void qc.invalidateQueries({ queryKey: ["programs"] })
  const del = useMutation({ mutationFn: (p: Program) => api.programs.delete(p.id), onSuccess: () => { setToDelete(null); refresh() } })
  const toggle = useMutation({ mutationFn: (p: Program) => api.programs.update(p.id, { published: !p.published }), onSuccess: refresh })

  return (
    <div>
      <PageHeader title="Programs" description="Bundle courses into ordered learning paths." actions={isStaff ? <Link href="/programs/new" className="inline-flex h-10 items-center gap-2 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90"><Plus className="h-4 w-4" aria-hidden /> New program</Link> : null} />
      <FormError error={toggle.error} />
      <QueryState query={query} isEmpty={programs.length === 0} empty={<EmptyState icon={<Layers className="h-8 w-8" />} title="No programs yet" description={isStaff ? "Create a program to group related courses into a path." : "No programs have been published yet."} action={isStaff ? <Link href="/programs/new" className="text-sm font-medium text-primary hover:underline">Create a program</Link> : undefined} />}>
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {programs.map((p) => (
            <li key={p.id} className="flex flex-col rounded-xl border border-border bg-card p-5">
              <div className="mb-2 flex items-start justify-between gap-2">
                <h2 className="font-semibold">{isStaff ? <Link href={`/programs/${p.id}`} className="hover:underline">{p.title}</Link> : p.title}</h2>
                <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${p.published ? "bg-green-500/10 text-green-600" : "bg-amber-500/10 text-amber-600"}`}>{p.published ? "Published" : "Draft"}</span>
              </div>
              <p className="line-clamp-2 flex-1 text-sm text-muted-foreground">{p.description || "No description."}</p>
              <p className="mt-3 text-xs text-muted-foreground">{p.courses?.length ?? 0} course{(p.courses?.length ?? 0) === 1 ? "" : "s"}</p>
              {isStaff ? (
                <div className="mt-4 flex gap-2">
                  <Link href={`/programs/${p.id}`} className="flex-1 rounded-lg border border-border px-3 py-1.5 text-center text-xs font-medium hover:bg-accent">Edit</Link>
                  <button type="button" disabled={toggle.isPending} onClick={() => toggle.mutate(p)} className="rounded-lg border border-border px-3 py-1.5 text-xs font-medium hover:bg-accent disabled:opacity-50">{p.published ? "Unpublish" : "Publish"}</button>
                  <button type="button" aria-label={`Delete program ${p.title}`} onClick={() => setToDelete(p)} className="rounded-lg p-2 text-muted-foreground hover:text-destructive"><Trash2 className="h-4 w-4" aria-hidden /></button>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      </QueryState>
      <ConfirmDialog open={toDelete !== null} onOpenChange={(o) => !o && setToDelete(null)} title={`Delete program "${toDelete?.title ?? ""}"?`} description="The courses inside it are not deleted." pending={del.isPending} error={del.error} onConfirm={() => toDelete && del.mutate(toDelete)} />
    </div>
  )
}
