"use client"

import * as React from "react"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { ArrowLeft, ClipboardCheck } from "lucide-react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { api, type Page, type SubmissionRow, type SubmissionStatus } from "@/lib/api"
import { Button } from "@/components/ui/button"
import { EmptyState, FormError, ListSkeleton, PageHeader, QueryState, RoleGate, SubmitButton, inputClass } from "@/components/page/kit"
import { Markdown } from "@/components/page/markdown"
import { plural } from "@/components/people/batches"
import { Badge, Pagination, pageCount } from "@/components/people/ui"

const PAGE_SIZE = 20
const FEEDBACK_MAX = 5000
const STATUSES: Array<[SubmissionStatus, string]> = [["ungraded", "To grade"], ["graded", "Graded"], ["all", "All"]]

interface Draft { grade: string; feedback: string }

const learner = (s: SubmissionRow) => s.user.name || s.user.email
const savedDraft = (s: SubmissionRow): Draft => ({ grade: s.grade === null ? "" : String(s.grade), feedback: s.feedback ?? "" })
const dateTime = (d: string) => new Date(d).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })

export default function GradingPage() {
  return (
    <RoleGate roles={["ADMIN", "INSTRUCTOR"]} fallback="notice">
      <React.Suspense fallback={<ListSkeleton label="Loading submissions" />}>
        <Grading />
      </React.Suspense>
    </RoleGate>
  )
}

function Grading() {
  const qc = useQueryClient()
  const router = useRouter()
  const pathname = usePathname()
  const params = useSearchParams()
  const courseId = params.get("courseId") ?? ""
  const status = STATUSES.find(([id]) => id === params.get("status"))?.[0] ?? "ungraded"
  const page = Math.min(100_000, Math.max(1, Math.trunc(Number(params.get("page"))) || 1))
  const filter = `${courseId}|${status}|${page}`

  // The whole row is kept: a reload of the list must not take away the submission someone is grading.
  const [selection, setSelection] = React.useState<{ filter: string; row: SubmissionRow } | null>(null)
  // Unsaved grades and feedback per submission, so moving around or a failed save loses nothing.
  const [drafts, setDrafts] = React.useState<Record<string, Draft>>({})
  const [message, setMessage] = React.useState("")
  const headingRef = React.useRef<HTMLHeadingElement>(null)
  const moveFocus = React.useRef(false)

  const queryKey = ["grading", courseId, status, page]
  const query = useQuery({ queryKey, queryFn: () => api.grading.getSubmissions({ status, courseId: courseId || undefined, page, pageSize: PAGE_SIZE }), staleTime: 0 })
  const courses = useQuery({ queryKey: ["courses"], queryFn: api.courses.getAll })
  const courseList = courses.data?.items ?? []
  const items = query.data?.items ?? []
  const total = query.data?.total ?? items.length
  const pages = pageCount(total, PAGE_SIZE)

  const chosen = selection?.filter === filter ? selection.row : null
  const current = chosen ? (items.find((s) => s.id === chosen.id) ?? chosen) : (items[0] ?? null)

  const go = React.useCallback((next: { courseId?: string; status?: SubmissionStatus; page?: number }) => {
    const v = { courseId, status, page: 1, ...next }
    const sp = new URLSearchParams()
    if (v.courseId) sp.set("courseId", v.courseId)
    if (v.status !== "ungraded") sp.set("status", v.status)
    if (v.page > 1) sp.set("page", String(v.page))
    const s = sp.toString()
    router.replace(s ? `${pathname}?${s}` : pathname, { scroll: false })
  }, [courseId, status, router, pathname])

  // Grading everything on the last page leaves that page empty.
  const beyondEnd = Boolean(query.data) && page > pages
  React.useEffect(() => { if (beyondEnd) go({ page: pages }) }, [beyondEnd, go, pages])

  const currentId = current?.id
  React.useEffect(() => {
    if (!moveFocus.current) return
    moveFocus.current = false
    headingRef.current?.focus()
  }, [currentId, chosen])

  const setDraft = (row: SubmissionRow, draft: Draft | null) => {
    const saved = savedDraft(row)
    const changed = draft !== null && (draft.grade !== saved.grade || draft.feedback !== saved.feedback)
    setDrafts((all) => {
      const next = { ...all }
      if (changed) next[row.id] = draft
      else delete next[row.id]
      return next
    })
  }

  const select = (row: SubmissionRow | null) => {
    moveFocus.current = row !== null
    setSelection(row ? { filter, row } : null)
  }

  const save = useMutation({
    mutationFn: (v: { row: SubmissionRow; filter: string; queryKey: unknown[]; grade: number; feedback?: string }) => api.grading.grade(v.row.id, { grade: v.grade, ...(v.feedback === undefined ? {} : { feedback: v.feedback }) }),
    onSuccess: (_, v) => {
      setDraft(v.row, null)
      const graded: SubmissionRow = { ...v.row, grade: v.grade, feedback: v.feedback === undefined ? v.row.feedback : v.feedback || null }
      qc.setQueryData<Page<SubmissionRow>>(v.queryKey, (old) => old && { ...old, items: old.items.map((s) => (s.id === graded.id ? graded : s)) })
      void qc.invalidateQueries({ queryKey: ["grading"] })
      const saved = `Grade of ${v.grade} saved for ${learner(v.row)}.`
      const stillHere = v.filter === filter && current?.id === v.row.id
      if (!stillHere || v.row.grade !== null) {
        // Keep a re-graded submission open, showing what was just saved.
        if (stillHere) setSelection({ filter, row: graded })
        setMessage(saved)
        return
      }
      const at = items.findIndex((s) => s.id === v.row.id)
      const next = [...items.slice(at + 1), ...items.slice(0, Math.max(0, at))].find((s) => s.grade === null && s.id !== v.row.id)
      if (next) {
        select(next)
        setMessage(`${saved} Next: ${learner(next)}, ${next.lesson.title}.`)
      } else {
        const more = status === "ungraded" && total > items.length
        moveFocus.current = more
        setSelection(null)
        setMessage(`${saved} ${more ? "Loading the next submissions." : status === "ungraded" ? "Nothing is left to grade here." : "No other submission on this page needs a grade."}`)
      }
    },
  })

  const changeFilter = (next: { courseId?: string; status?: SubmissionStatus; page?: number }) => { setMessage(""); go(next) }
  const knownCourse = items.find((s) => s.course.id === courseId)?.course.title
  const listed = courseList.some((c) => c.id === courseId)

  return (
    <div>
      <PageHeader title="Grading" description="Read assignment submissions and give each a grade from 0 to 100." />
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <div role="group" aria-label="Filter by status" className="flex flex-wrap gap-2">
          {STATUSES.map(([id, text]) => <Button key={id} variant={status === id ? "secondary" : "outline"} aria-pressed={status === id} onClick={() => changeFilter({ status: id })}>{text}</Button>)}
        </div>
        <div className="min-w-0 max-w-full flex-1 sm:max-w-xs">
          <label htmlFor="grading-course" className="sr-only">Course</label>
          <select id="grading-course" value={courseId} onChange={(e) => changeFilter({ courseId: e.target.value })} className={`${inputClass} h-10`}>
            <option value="">All courses</option>
            {courseId && !listed ? <option value={courseId}>{knownCourse ?? (courses.isLoading ? "Loading..." : "Selected course")}</option> : null}
            {courseList.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
          </select>
        </div>
      </div>
      {courses.isError ? <div className="mb-4"><FormError error={courses.error} /></div> : null}

      <p role="status" className={message ? "mb-4 break-words rounded-lg border border-success/40 bg-success/10 px-3 py-2 text-sm" : "sr-only"}>{message}</p>

      <QueryState
        query={query}
        isEmpty={items.length === 0 && !current}
        empty={beyondEnd ? <ListSkeleton label="Loading submissions" /> : <EmptyState icon={<ClipboardCheck className="h-8 w-8" />} title={status === "ungraded" ? "Nothing to grade" : "No submissions"} description={status === "ungraded" ? "Submissions waiting for a grade appear here." : status === "graded" ? "Graded submissions appear here." : "Submissions appear here when learners hand in an assignment."} />}
      >
        <div className="grid gap-6 lg:grid-cols-[20rem_minmax(0,1fr)]">
          <section aria-label="Submissions" className={`min-w-0 ${chosen ? "hidden lg:block" : ""}`}>
            <p className="mb-2 text-sm text-muted-foreground">{plural(total, "submission")}</p>
            <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
              {items.map((s) => (
                <li key={s.id}>
                  <button type="button" aria-current={s.id === currentId ? "true" : undefined} onClick={() => { setMessage(""); select(s) }} className={`block w-full px-4 py-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring ${s.id === currentId ? "bg-accent" : "hover:bg-accent"}`}>
                    <span className="flex items-center justify-between gap-2">
                      <span className="min-w-0 truncate text-sm font-medium">{learner(s)}</span>
                      <span className="flex shrink-0 gap-1">
                        {s.late ? <Badge tone="warning">Late</Badge> : null}
                        {s.grade === null ? <Badge>Ungraded</Badge> : <Badge tone="success">{s.grade} / 100</Badge>}
                      </span>
                    </span>
                    <span className="mt-0.5 block truncate text-sm">{s.lesson.title}</span>
                    <span className="block truncate text-xs text-muted-foreground">{s.course.title}</span>
                    <span className="block text-xs text-muted-foreground">{dateTime(s.submittedAt)}{drafts[s.id] ? " (unsaved changes)" : ""}</span>
                  </button>
                </li>
              ))}
            </ul>
            <Pagination page={page} pages={pages} onPage={(p) => changeFilter({ page: p })} />
          </section>

          {current ? (
            <article aria-labelledby="submission-title" className={`min-w-0 space-y-6 rounded-xl border border-border bg-card p-4 sm:p-6 ${chosen ? "" : "hidden lg:block"}`}>
              <Button variant="ghost" className="lg:hidden" onClick={() => select(null)}><ArrowLeft aria-hidden /> Back to the list</Button>
              <header className="space-y-1">
                <h2 id="submission-title" ref={headingRef} tabIndex={-1} className="break-words text-lg font-semibold focus:outline-none">{learner(current)}: {current.lesson.title}</h2>
                <p className="break-words text-sm text-muted-foreground">{current.user.email}</p>
                <p className="break-words text-sm text-muted-foreground">{current.course.title}</p>
                <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                  Submitted {dateTime(current.submittedAt)}
                  {current.assignment.dueDate ? `, due ${dateTime(current.assignment.dueDate)}` : ""}
                  {current.late ? <Badge tone="warning">Late</Badge> : null}
                </p>
                {current.gradedAt ? <p className="text-sm text-muted-foreground">Graded {dateTime(current.gradedAt)}{current.gradedBy ? ` by ${current.gradedBy.name ?? "a member of staff"}` : ""}</p> : null}
              </header>
              <section aria-labelledby="prompt-h" className="space-y-2">
                <h3 id="prompt-h" className="text-sm font-semibold">Assignment</h3>
                <div className="max-h-72 overflow-y-auto rounded-lg border border-border p-4" tabIndex={0} role="region" aria-label="Assignment text"><Markdown className="text-sm leading-6">{current.assignment.prompt}</Markdown></div>
              </section>
              <section aria-labelledby="answer-h" className="space-y-2">
                <h3 id="answer-h" className="text-sm font-semibold">Submission</h3>
                {/* Plain text on purpose: nothing a learner wrote becomes a link or markup. */}
                <div className="max-h-[60vh] overflow-y-auto whitespace-pre-wrap rounded-lg border border-border bg-background p-4 text-sm leading-6 [overflow-wrap:anywhere]" tabIndex={0} role="region" aria-label="Submitted text">{current.content}</div>
              </section>
              <GradeForm
                key={current.id}
                row={current}
                draft={drafts[current.id] ?? savedDraft(current)}
                onDraft={(d) => setDraft(current, d)}
                pending={save.isPending}
                error={save.variables?.row.id === current.id ? save.error : null}
                onSave={(grade, feedback) => { setMessage(""); save.mutate({ row: current, filter, queryKey, grade, feedback }) }}
              />
            </article>
          ) : null}
        </div>
      </QueryState>
    </div>
  )
}

function GradeForm({ row, draft, onDraft, pending, error, onSave }: { row: SubmissionRow; draft: Draft; onDraft: (d: Draft) => void; pending: boolean; error: unknown; onSave: (grade: number, feedback?: string) => void }) {
  const [invalid, setInvalid] = React.useState(false)
  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    if (pending) return
    const text = draft.grade.trim()
    const ok = /^\d{1,3}$/.test(text) && Number(text) <= 100
    setInvalid(!ok)
    if (!ok) {
      document.getElementById("grade")?.focus()
      return
    }
    // Leaving feedback out keeps what is stored; an empty text removes it.
    const feedback = draft.feedback.trim()
    onSave(Number(text), feedback === (row.feedback ?? "") ? undefined : feedback)
  }
  return (
    <form noValidate className="space-y-4 border-t border-border pt-6" onSubmit={submit}>
      <div className="space-y-1.5">
        <label htmlFor="grade" className="text-sm font-medium">Grade (0 to 100)</label>
        <input id="grade" inputMode="numeric" autoComplete="off" maxLength={20} className={`${inputClass} block h-10 !w-28`} value={draft.grade} readOnly={pending} aria-invalid={invalid} aria-describedby={invalid ? "grade-error" : undefined} onChange={(e) => { setInvalid(false); onDraft({ ...draft, grade: e.target.value }) }} />
        {invalid ? <p id="grade-error" role="alert" className="text-sm font-medium text-destructive">Enter a whole number from 0 to 100.</p> : null}
      </div>
      <div className="space-y-1.5">
        <label htmlFor="feedback" className="text-sm font-medium">Feedback (optional)</label>
        <textarea id="feedback" rows={5} maxLength={FEEDBACK_MAX} className={inputClass} value={draft.feedback} readOnly={pending} aria-describedby="feedback-hint" onChange={(e) => onDraft({ ...draft, feedback: e.target.value })} />
        <p id="feedback-hint" className="text-xs text-muted-foreground">The learner sees this with the grade. {draft.feedback.length} of {FEEDBACK_MAX} characters.</p>
      </div>
      <FormError error={error} />
      <SubmitButton pending={pending} pendingLabel="Saving...">{row.grade === null ? "Save grade" : "Update grade"}</SubmitButton>
    </form>
  )
}
