"use client"

import * as React from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { BookOpen, Plus, Search, Trash2 } from "lucide-react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { api, toItems, type Course } from "@/lib/api"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { ConfirmDialog, EmptyState, Field, FormError, PageHeader, QueryState, SubmitButton, inputClass, useRole } from "@/components/page/kit"

export default function CoursesPage() {
  const router = useRouter()
  const qc = useQueryClient()
  const { isStaff, role } = useRole()
  const [search, setSearch] = React.useState("")
  const [createOpen, setCreateOpen] = React.useState(false)
  const [toDelete, setToDelete] = React.useState<Course | null>(null)

  const query = useQuery({ queryKey: ["courses"], queryFn: api.courses.getAll })
  const courses = toItems<Course>(query.data)
  const filtered = courses.filter((c) => c.title.toLowerCase().includes(search.trim().toLowerCase()))

  const del = useMutation({
    mutationFn: (c: Course) => api.courses.delete(c.id),
    onSuccess: () => { setToDelete(null); void qc.invalidateQueries({ queryKey: ["courses"] }) },
  })
  const publish = useMutation({
    mutationFn: (c: Course) => api.courses.setPublished(c.id, !c.published),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["courses"] }),
  })

  return (
    <div>
      <PageHeader
        title={isStaff ? "Courses" : "Course catalog"}
        description={isStaff ? "Create, edit and publish your courses." : "Courses available to you."}
        actions={isStaff ? <Button onClick={() => setCreateOpen(true)}><Plus aria-hidden /> New course</Button> : null}
      />
      <div className="relative mb-5 max-w-sm">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <label htmlFor="course-search" className="sr-only">Search courses</label>
        <input id="course-search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search courses" className="w-full rounded-lg border border-border bg-background py-2 pl-9 pr-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" />
      </div>
      <FormError error={publish.error} />
      <QueryState
        query={query}
        isEmpty={courses.length === 0}
        empty={<EmptyState icon={<BookOpen className="h-8 w-8" />} title="No courses yet" description={isStaff ? "Create your first course to get started." : "Nothing has been published yet."} action={isStaff ? <Button onClick={() => setCreateOpen(true)}>New course</Button> : undefined} />}
      >
        {filtered.length === 0 ? (
          <p className="py-10 text-center text-sm text-muted-foreground">No courses match &ldquo;{search}&rdquo;.</p>
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {filtered.map((c) => {
              const lessonCount = (c.modules ?? []).reduce((n, m) => n + (m.lessons?.length ?? 0), 0)
              return (
                <li key={c.id} className="flex flex-col rounded-xl border border-border bg-card p-5">
                  <div className="mb-2 flex items-start justify-between gap-2">
                    <h2 className="font-semibold leading-tight">
                      <Link href={isStaff ? `/courses/${c.id}/builder` : `/learn`} className="hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{c.title}</Link>
                    </h2>
                    <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${c.published ? "bg-green-500/10 text-green-600" : "bg-amber-500/10 text-amber-600"}`}>{c.published ? "Published" : "Draft"}</span>
                  </div>
                  <p className="line-clamp-2 flex-1 text-sm text-muted-foreground">{c.description || "No description."}</p>
                  <p className="mt-3 text-xs text-muted-foreground">{c.modules?.length ?? 0} modules, {lessonCount} lessons</p>
                  {isStaff ? (
                    <div className="mt-4 flex items-center gap-2">
                      <Link href={`/courses/${c.id}/builder`} className="flex-1 rounded-lg bg-primary px-3 py-1.5 text-center text-xs font-medium text-primary-foreground hover:bg-primary/90">Open builder</Link>
                      <button type="button" disabled={publish.isPending} onClick={() => publish.mutate(c)} className="rounded-lg border border-border px-3 py-1.5 text-xs font-medium hover:bg-accent disabled:opacity-50">{c.published ? "Unpublish" : "Publish"}</button>
                      <button type="button" aria-label={`Delete course ${c.title}`} onClick={() => setToDelete(c)} className="rounded-lg p-2 text-muted-foreground hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><Trash2 className="h-4 w-4" aria-hidden /></button>
                    </div>
                  ) : null}
                </li>
              )
            })}
          </ul>
        )}
      </QueryState>

      {role ? <CreateCourseDialog open={createOpen} onOpenChange={setCreateOpen} onCreated={(id) => router.push(`/courses/${id}/builder`)} /> : null}
      <ConfirmDialog open={toDelete !== null} onOpenChange={(o) => !o && setToDelete(null)} title={`Delete "${toDelete?.title ?? ""}"?`} description="The course, its modules, lessons and enrollments will be permanently removed." confirmLabel="Delete course" pending={del.isPending} error={del.error} onConfirm={() => toDelete && del.mutate(toDelete)} />
    </div>
  )
}

function CreateCourseDialog({ open, onOpenChange, onCreated }: { open: boolean; onOpenChange: (o: boolean) => void; onCreated: (id: string) => void }) {
  const qc = useQueryClient()
  const [title, setTitle] = React.useState("")
  const [description, setDescription] = React.useState("")
  const [type, setType] = React.useState("SELF_PACED")
  const create = useMutation({
    mutationFn: () => api.courses.create({ title: title.trim(), description: description.trim() || undefined, type }),
    onSuccess: (c) => { void qc.invalidateQueries({ queryKey: ["courses"] }); setTitle(""); setDescription(""); onOpenChange(false); onCreated(c.id) },
  })
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>New course</DialogTitle>
          <DialogDescription>You can add modules and lessons in the builder next.</DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (title.trim() && !create.isPending) create.mutate() }}>
          <Field label="Title" htmlFor="new-course-title"><input id="new-course-title" className={inputClass} value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} autoFocus required /></Field>
          <Field label="Description (optional)" htmlFor="new-course-desc"><textarea id="new-course-desc" rows={3} className={inputClass} value={description} onChange={(e) => setDescription(e.target.value)} /></Field>
          <Field label="Type" htmlFor="new-course-type">
            <select id="new-course-type" className={inputClass} value={type} onChange={(e) => setType(e.target.value)}>
              <option value="SELF_PACED">Self-paced</option><option value="LIVE_CLASS">Live class</option><option value="COMPLIANCE">Compliance</option>
            </select>
          </Field>
          <FormError error={create.error} />
          <SubmitButton pending={create.isPending} pendingLabel="Creating..." disabled={!title.trim()}>Create course</SubmitButton>
        </form>
      </DialogContent>
    </Dialog>
  )
}
