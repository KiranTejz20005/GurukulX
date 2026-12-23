"use client"

import * as React from "react"
import Link from "next/link"
import { useSearchParams } from "next/navigation"
import { Layers, Plus, Trash2 } from "lucide-react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { api, type Program } from "@/lib/api"
import { Button } from "@/components/ui/button"
import { ConfirmDialog, EmptyState, FormError, ListSkeleton, PageHeader, QueryState, useRole } from "@/components/page/kit"
import { plural } from "@/components/people/batches"
import { asLearner } from "@/components/people/programs"
import { Badge, Notice, ProgressBar, linkClass } from "@/components/people/ui"
import { ViewSwitch } from "./ViewSwitch"

export default function ProgramsPage() {
  return <React.Suspense fallback={<ListSkeleton label="Loading programs" />}><Programs /></React.Suspense>
}

function Programs() {
  const { isStaff } = useRole()
  const params = useSearchParams()
  const learnerView = !isStaff || params.get("view") === "learner"
  const query = useQuery({ queryKey: ["programs"], queryFn: api.programs.getAll })
  const all = query.data?.items ?? []
  return (
    <div>
      <PageHeader
        title="Programs"
        description={learnerView ? "Courses grouped into learning paths." : "Bundle courses into ordered learning paths."}
        actions={learnerView ? null : <Link href="/programs/new" className="inline-flex h-10 items-center gap-2 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"><Plus className="h-4 w-4" aria-hidden /> New program</Link>}
      />
      {isStaff ? <ViewSwitch learnerView={learnerView} /> : null}
      {learnerView ? <LearnerList query={query} programs={all.filter((p) => p.published !== false).map(asLearner)} suffix={isStaff ? "?view=learner" : ""} /> : <StaffList query={query} programs={all} />}
    </div>
  )
}

type Query = React.ComponentProps<typeof QueryState>["query"]
const cardClass = "flex min-w-0 flex-col rounded-xl border border-border bg-card p-5"
const titleClass = "rounded-sm hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"

function LearnerList({ query, programs, suffix }: { query: Query; programs: ReturnType<typeof asLearner>[]; suffix: string }) {
  return (
    <QueryState query={query} isEmpty={programs.length === 0} empty={<EmptyState icon={<Layers className="h-8 w-8" />} title="No programs yet" description="No programs have been published yet." />}>
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {programs.map((p) => (
          <li key={p.id} className={cardClass}>
            <div className="mb-2 flex items-start justify-between gap-2">
              <h2 className="min-w-0 break-words font-semibold"><Link href={`/programs/${p.id}${suffix}`} className={titleClass}>{p.title}</Link></h2>
              {p.enrolled ? (p.completed ? <Badge tone="success">Completed</Badge> : <Badge>Joined</Badge>) : null}
            </div>
            <p className="line-clamp-3 flex-1 break-words text-sm text-muted-foreground">{p.description || "No description."}</p>
            <p className="mt-3 text-xs text-muted-foreground">{plural(p.courses.length, "course")}{p.enrolled ? `, ${p.progress}% complete` : ""}</p>
            {p.enrolled ? <ProgressBar className="mt-2" value={p.progress ?? 0} label={`Progress in ${p.title}`} /> : null}
          </li>
        ))}
      </ul>
    </QueryState>
  )
}

function StaffList({ query, programs }: { query: Query; programs: Program[] }) {
  const qc = useQueryClient()
  const [toDelete, setToDelete] = React.useState<Program | null>(null)
  const [notice, setNotice] = React.useState("")
  const refresh = () => void qc.invalidateQueries({ queryKey: ["programs"] })
  const del = useMutation({ mutationFn: (p: Program) => api.programs.delete(p.id), onSuccess: (_, p) => { setToDelete(null); setNotice(`"${p.title}" was deleted.`); refresh() } })
  const toggle = useMutation({ mutationFn: (p: Program) => api.programs.update(p.id, { published: !p.published }), onMutate: () => setNotice(""), onSuccess: (_, p) => { setNotice(`"${p.title}" is ${p.published ? "no longer visible to learners" : "now visible to learners"}.`); refresh() } })
  return (
    <>
      {notice ? <Notice className="mb-4">{notice}</Notice> : null}
      <FormError error={toggle.error} />
      <QueryState query={query} isEmpty={programs.length === 0} empty={<EmptyState icon={<Layers className="h-8 w-8" />} title="No programs yet" description="Create a program to group related courses into a path." action={<Link href="/programs/new" className={`text-sm ${linkClass}`}>Create a program</Link>} />}>
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {programs.map((p) => (
            <li key={p.id} className={cardClass}>
              <div className="mb-2 flex items-start justify-between gap-2">
                <h2 className="min-w-0 break-words font-semibold"><Link href={`/programs/${p.id}`} className={titleClass}>{p.title}</Link></h2>
                {p.published ? <Badge tone="success">Published</Badge> : <Badge tone="warning">Draft</Badge>}
              </div>
              <p className="line-clamp-2 flex-1 break-words text-sm text-muted-foreground">{p.description || "No description."}</p>
              <p className="mt-3 text-xs text-muted-foreground">{plural(p.courses?.length ?? 0, "course")}, {plural(p.learnerCount ?? 0, "learner")}</p>
              <div className="mt-4 flex gap-2">
                <Button asChild variant="outline" size="sm" className="flex-1"><Link href={`/programs/${p.id}`} aria-label={`Edit ${p.title}`}>Edit</Link></Button>
                <Button variant="outline" size="sm" disabled={toggle.isPending} aria-label={`${p.published ? "Unpublish" : "Publish"} ${p.title}`} onClick={() => toggle.mutate(p)}>{p.published ? "Unpublish" : "Publish"}</Button>
                <Button variant="ghost" size="sm" aria-label={`Delete program ${p.title}`} onClick={() => { del.reset(); setNotice(""); setToDelete(p) }}><Trash2 aria-hidden /></Button>
              </div>
            </li>
          ))}
        </ul>
      </QueryState>
      <ConfirmDialog open={toDelete !== null} onOpenChange={(o) => !o && setToDelete(null)} title={`Delete program "${toDelete?.title ?? ""}"?`} description="The courses inside it are not deleted, and learners stay enrolled in them." pending={del.isPending} error={del.error} onConfirm={() => toDelete && del.mutate(toDelete)} />
    </>
  )
}
