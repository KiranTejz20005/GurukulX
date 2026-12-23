"use client"

import * as React from "react"
import Link from "next/link"
import { useParams, useSearchParams } from "next/navigation"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { api, type Program } from "@/lib/api"
import { useAuth } from "@/hooks/useAuth"
import { Button } from "@/components/ui/button"
import { ConfirmDialog, EmptyState, FormError, ListSkeleton, PageHeader, QueryState, SubmitButton, useRole } from "@/components/page/kit"
import { plural } from "@/components/people/batches"
import { asLearner, courseStatus } from "@/components/people/programs"
import { Badge, Notice, ProgressBar, linkClass } from "@/components/people/ui"
import { ProgramForm, type ProgramValues } from "../ProgramForm"
import { ViewSwitch } from "../ViewSwitch"

export default function ProgramPage() {
  return <React.Suspense fallback={<ListSkeleton label="Loading program" />}><ProgramView /></React.Suspense>
}

function ProgramView() {
  const { id } = useParams<{ id: string }>()
  const { isStaff } = useRole()
  const params = useSearchParams()
  const learnerView = !isStaff || params.get("view") === "learner"
  const query = useQuery({ queryKey: ["programs", id], queryFn: () => api.programs.getOne(id) })
  const p = query.data
  return (
    <div className="mx-auto max-w-2xl">
      <Link href={isStaff && learnerView ? "/programs?view=learner" : "/programs"} className={`mb-4 inline-block text-sm ${linkClass}`}>Back to programs</Link>
      {isStaff ? <ViewSwitch learnerView={learnerView} /> : null}
      {learnerView ? null : <PageHeader title="Edit program" description={p ? `${plural(p.learnerCount ?? 0, "learner")} joined.` : undefined} />}
      <QueryState query={query}>
        {p ? (learnerView ? <LearnerProgram program={p} /> : <EditProgram key={p.id} program={p} />) : null}
      </QueryState>
    </div>
  )
}

function EditProgram({ program: p }: { program: Program }) {
  const qc = useQueryClient()
  const save = useMutation({
    mutationFn: (v: ProgramValues) => api.programs.update(p.id, { title: v.title, description: v.description, published: v.published, courseIds: v.courseIds }),
    onSuccess: (updated) => { qc.setQueryData(["programs", p.id], updated); void qc.invalidateQueries({ queryKey: ["programs"] }) },
  })
  const courses = [...(p.courses ?? [])].sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
  return (
    <>
      <ProgramForm initial={{ title: p.title, description: p.description ?? "", published: Boolean(p.published), courseIds: courses.map((c) => c.courseId) }} known={courses.flatMap((c) => (c.course ? [c.course] : []))} submitLabel="Save program" pending={save.isPending} error={save.error} onSubmit={(v) => save.mutate(v)} onChange={() => { if (save.isSuccess) save.reset() }} />
      {save.isSuccess ? <Notice className="mt-3">Saved.</Notice> : null}
    </>
  )
}

/** Joining, progress and the way into each course. */
function LearnerProgram({ program }: { program: Program }) {
  const qc = useQueryClient()
  const { workspaces, workspaceId } = useAuth()
  const orgSlug = workspaces.find((w) => w.workspaceId === workspaceId)?.slug
  const [confirmLeave, setConfirmLeave] = React.useState(false)
  const [notice, setNotice] = React.useState("")
  const p = asLearner(program)
  const missing = p.courses.filter((c) => !c.enrolled).length

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["programs"] })
    void qc.invalidateQueries({ queryKey: ["learn"] })
  }
  const join = useMutation({
    mutationFn: () => api.programs.enroll(p.id),
    onMutate: () => setNotice(""),
    onSuccess: (updated) => {
      setNotice(p.enrolled ? "You are now enrolled in every course of this program." : "You joined this program and are enrolled in its courses.")
      qc.setQueryData(["programs", p.id], updated)
      refresh()
    },
  })
  const leave = useMutation({
    mutationFn: () => api.programs.leave(p.id),
    onSuccess: () => { setConfirmLeave(false); setNotice("You left this program. You are still enrolled in its courses."); refresh() },
  })

  return (
    <div className="space-y-6">
      <PageHeader title={p.title} description={p.description ? <span className="whitespace-pre-wrap break-words">{p.description}</span> : undefined} />
      {program.published ? null : <p className="rounded-lg border border-warning/50 bg-warning/10 px-3 py-2 text-sm">This program is a draft. Learners cannot see or join it yet.</p>}
      {notice ? <Notice>{notice}</Notice> : null}

      {p.courses.length === 0 ? <EmptyState title="No courses yet" description="Courses appear here once they are published." /> : (
        <>
          <section aria-label="Your progress" className="space-y-3 rounded-xl border border-border bg-card p-5">
            {p.enrolled ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm"><span>{p.progress}% complete</span>{p.completed ? <Badge tone="success">Completed</Badge> : null}</div>
                <ProgressBar value={p.progress ?? 0} label={`Progress in ${p.title}`} />
                {missing ? <p className="text-sm">You are not enrolled in {missing === 1 ? "1 course" : `${missing} courses`} of this program yet.</p> : null}
              </>
            ) : <p className="text-sm">Joining enrolls you in {p.courses.length === 1 ? "the course" : `all ${p.courses.length} courses`} below.</p>}
            <FormError error={join.error} />
            <div className="flex flex-wrap gap-2">
              {program.published && (!p.enrolled || missing) ? <SubmitButton type="button" pending={join.isPending} pendingLabel="Enrolling..." onClick={() => join.mutate()}>{p.enrolled ? `Enroll in the missing ${missing === 1 ? "course" : "courses"}` : "Join program"}</SubmitButton> : null}
              {p.enrolled ? <Button variant="outline" disabled={join.isPending} onClick={() => { leave.reset(); setNotice(""); setConfirmLeave(true) }}>Leave program</Button> : null}
            </div>
          </section>

          <section aria-labelledby="program-courses" className="space-y-3">
            <h2 id="program-courses" className="text-lg font-semibold">Courses</h2>
            <ol className="space-y-3">
              {p.courses.map((c, i) => {
                const title = c.course?.title ?? "Course"
                const status = courseStatus(c)
                return (
                  <li key={c.courseId} className="space-y-2 rounded-xl border border-border bg-card p-4">
                    <div className="flex items-start justify-between gap-3">
                      <h3 className="min-w-0 break-words font-medium">{i + 1}. {orgSlug ? <Link href={`/${orgSlug}/course/${c.course?.slug ?? c.courseId}`} className={linkClass}>{title}</Link> : title}</h3>
                      <Badge tone={status === "Completed" ? "success" : "neutral"}>{status}</Badge>
                    </div>
                    {c.course?.description ? <p className="line-clamp-2 break-words text-sm text-muted-foreground">{c.course.description}</p> : null}
                    {c.enrolled ? <div className="flex items-center gap-3"><ProgressBar className="flex-1" value={c.progress ?? 0} label={`Progress in ${title}`} /><span className="text-xs text-muted-foreground">{c.progress ?? 0}%</span></div> : null}
                  </li>
                )
              })}
            </ol>
          </section>
        </>
      )}
      {p.enrolled && p.courses.length === 0 ? <Button variant="outline" onClick={() => { leave.reset(); setNotice(""); setConfirmLeave(true) }}>Leave program</Button> : null}
      <ConfirmDialog open={confirmLeave} onOpenChange={setConfirmLeave} title="Leave this program?" description="You stay enrolled in its courses and keep your progress in them. You can join again later." confirmLabel="Leave program" pending={leave.isPending} error={leave.error} onConfirm={() => leave.mutate()} />
    </div>
  )
}
