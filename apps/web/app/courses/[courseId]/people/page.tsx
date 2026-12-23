"use client"

import * as React from "react"
import Link from "next/link"
import { useParams } from "next/navigation"
import { Download, Search, UserPlus, Users } from "lucide-react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { api, type BulkEnrollResult, type CoursePerson } from "@/lib/api"
import { Button } from "@/components/ui/button"
import { ConfirmDialog, EmptyState, FormError, PageHeader, QueryState, SubmitButton, formatDate } from "@/components/page/kit"
import { useCourse } from "@/components/builder/hooks"
import { BulkInviteDialog, BulkInviteResultBanner, nameSome, type BulkInviteSummary } from "@/components/people/BulkInviteDialog"
import { EnrollDialog } from "@/components/people/EnrollDialog"
import { plural } from "@/components/people/batches"
import { Notice, Pagination, ProgressBar, linkClass, pageCount } from "@/components/people/ui"

type Person = CoursePerson

/** Page size of `api.courses.getPeople`. */
const PAGE_SIZE = 100

const personId = (p: Person) => p.userId ?? p.user?.id ?? p.id ?? ""
const personName = (p: Person) => p.user?.name ?? p.name ?? ""
const personEmail = (p: Person) => p.user?.email ?? p.email ?? ""
const label = (p: Person | null) => (p ? personName(p) || personEmail(p) : "")

function csvOf(rows: Person[]): string {
  // A leading apostrophe stops spreadsheets from running a name such as "=1+1" as a formula.
  const esc = (v: string) => `"${(/^[=+\-@\t\r]/.test(v) ? `'${v}` : v).replace(/"/g, '""')}"`
  const lines = rows.map((p) => [personName(p), personEmail(p), String(p.progress ?? 0), p.enrolledAt ?? "", p.completedAt ? "Completed" : "In progress"].map(esc).join(","))
  return ["Name,Email,Progress,Enrolled,Status", ...lines].join("\n")
}

async function loadEveryone(courseId: string): Promise<Person[]> {
  const people: Person[] = []
  for (let page = 1; ; page++) {
    const res = await api.courses.getPeople(courseId, page)
    people.push(...res.items)
    if (res.items.length < PAGE_SIZE || people.length >= (res.total ?? 0)) return people
  }
}

export default function CoursePeoplePage() {
  const { courseId } = useParams<{ courseId: string }>()
  const qc = useQueryClient()
  const course = useCourse(courseId)
  const [page, setPage] = React.useState(1)
  const [search, setSearch] = React.useState("")
  const [enrollOpen, setEnrollOpen] = React.useState(false)
  const [resetTarget, setResetTarget] = React.useState<Person | null>(null)
  const [removeTarget, setRemoveTarget] = React.useState<Person | null>(null)
  const [notice, setNotice] = React.useState("")
  const [enrolled, setEnrolled] = React.useState<BulkEnrollResult | null>(null)
  const [invited, setInvited] = React.useState<BulkInviteSummary | null>(null)

  const query = useQuery({ queryKey: ["course-people", courseId, page], queryFn: () => api.courses.getPeople(courseId, page) })
  const total = query.data?.total ?? query.data?.items.length ?? 0
  const pages = pageCount(total, PAGE_SIZE)
  // Removing the last learner of the last page leaves that page empty.
  if (query.data && page > pages) setPage(pages)

  // The API has no roster search, so searching a long roster loads all of it once.
  const everyoneQuery = { queryKey: ["course-people", courseId, "all"], queryFn: () => loadEveryone(courseId) }
  const term = search.trim().toLowerCase()
  const searchAll = term !== "" && pages > 1
  const everyone = useQuery({ ...everyoneQuery, enabled: searchAll })
  const shownQuery = searchAll ? everyone : query
  const matches = (list: Person[]) => list.filter((p) => `${personName(p)} ${personEmail(p)}`.toLowerCase().includes(term))
  const filtered = matches(searchAll ? (everyone.data ?? []) : (query.data?.items ?? []))

  const refresh = () => void qc.invalidateQueries({ queryKey: ["course-people", courseId] })
  const clearMessages = () => { setNotice(""); setEnrolled(null); setInvited(null) }
  const reset = useMutation({
    mutationFn: (p: Person) => api.audience.resetStudentProgress(courseId, personId(p)),
    onSuccess: (_, p) => { setResetTarget(null); setNotice(`Progress of ${label(p)} was reset.`); refresh() },
  })
  const remove = useMutation({
    mutationFn: (p: Person) => api.courses.unenroll(courseId, personId(p)),
    onSuccess: (_, p) => { setRemoveTarget(null); setNotice(`${label(p)} was removed from this course.`); refresh(); void qc.invalidateQueries({ queryKey: ["audience"] }) },
  })
  const exportCsv = useMutation({
    mutationFn: async () => {
      const rows = matches(pages > 1 ? await qc.fetchQuery(everyoneQuery) : (query.data?.items ?? []))
      const url = URL.createObjectURL(new Blob(["\uFEFF", csvOf(rows)], { type: "text/csv;charset=utf-8" }))
      const a = document.createElement("a")
      a.href = url
      a.download = `course-${courseId}-people.csv`
      a.click()
      URL.revokeObjectURL(url)
    },
  })

  const draft = course.data?.published === false
  const enrollButton = <Button disabled={draft} onClick={() => { clearMessages(); setEnrollOpen(true) }}><UserPlus aria-hidden /> Enroll members</Button>

  return (
    <div className="flex-1 overflow-y-auto p-4 sm:p-8">
      <div className="mx-auto max-w-6xl space-y-6">
        <PageHeader
          title="People and progress"
          description={query.data ? `${plural(total, "learner")} enrolled in this course.` : "Learners enrolled in this course."}
          actions={
            <div className="flex flex-wrap gap-2">
              <SubmitButton type="button" variant="outline" pending={exportCsv.isPending} pendingLabel="Exporting..." disabled={total === 0 || (term !== "" && filtered.length === 0)} onClick={() => exportCsv.mutate()}><Download aria-hidden /> Export CSV</SubmitButton>
              {enrollButton}
            </div>
          }
        />
        {draft ? <p className="rounded-lg border border-warning/50 bg-warning/10 px-3 py-2 text-sm">This course is a draft. Publish it in the <Link href={`/courses/${courseId}/settings`} className={linkClass}>course settings</Link> before you enroll people.</p> : null}
        {notice ? <Notice>{notice}</Notice> : null}
        {enrolled ? <EnrollResult key={enrolled.notMembers.join()} result={enrolled} courseId={courseId} onInvited={(r) => { setEnrolled(null); setInvited(r) }} onDismiss={() => setEnrolled(null)} /> : null}
        {invited ? <BulkInviteResultBanner result={invited} onDismiss={() => setInvited(null)} /> : null}
        <FormError error={exportCsv.error} />

        <div className="relative max-w-sm">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <label htmlFor="people-search" className="sr-only">Search learners</label>
          <input id="people-search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by name or email" className="h-10 w-full rounded-lg border border-border bg-background pl-9 pr-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" />
        </div>
        <QueryState query={shownQuery} isEmpty={total === 0} empty={<EmptyState icon={<Users className="h-8 w-8" />} title="No learners enrolled yet" description={draft ? "Publish the course, then enroll members or share its public page." : "Enroll members of your workspace, or share the public course page so they can enroll themselves."} />}>
          <div className="overflow-x-auto rounded-xl border border-border bg-card">
            <table className="w-full text-left text-sm">
              <caption className="sr-only">Enrolled learners</caption>
              <thead className="border-b border-border bg-muted/50">
                <tr><th scope="col" className="px-4 py-3 font-medium">Name</th><th scope="col" className="px-4 py-3 font-medium">Email</th><th scope="col" className="px-4 py-3 font-medium">Progress</th><th scope="col" className="px-4 py-3 font-medium">Enrolled</th><th scope="col" className="px-4 py-3 text-right font-medium">Actions</th></tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filtered.map((p) => (
                  <tr key={personId(p)}>
                    <td className="max-w-56 break-words px-4 py-3 font-medium">{personName(p) || "-"}</td>
                    <td className="px-4 py-3 text-muted-foreground">{personEmail(p)}</td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <ProgressBar value={p.progress ?? 0} label={`Progress for ${label(p)}`} className="w-24 shrink-0" />
                        <span className="text-xs text-muted-foreground">{p.progress ?? 0}%{p.completedAt ? ", completed" : ""}</span>
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-muted-foreground">{formatDate(p.enrolledAt)}</td>
                    <td className="px-4 py-3">
                      <div className="flex justify-end gap-1">
                        <Button size="sm" variant="ghost" aria-label={`Reset progress of ${label(p)}`} onClick={() => { reset.reset(); clearMessages(); setResetTarget(p) }}>Reset progress</Button>
                        <Button size="sm" variant="ghost" aria-label={`Remove ${label(p)} from this course`} onClick={() => { remove.reset(); clearMessages(); setRemoveTarget(p) }}>Remove</Button>
                      </div>
                    </td>
                  </tr>
                ))}
                {filtered.length === 0 ? <tr><td colSpan={5} className="px-4 py-8 text-center text-muted-foreground">No learners match your search.</td></tr> : null}
              </tbody>
            </table>
          </div>
          {searchAll ? null : <Pagination page={page} pages={pages} onPage={setPage} />}
        </QueryState>

        <EnrollDialog courseId={courseId} open={enrollOpen} onOpenChange={setEnrollOpen} onDone={setEnrolled} />
        <ConfirmDialog open={resetTarget !== null} onOpenChange={(o) => !o && setResetTarget(null)} title="Reset progress?" description={`All lesson progress for ${label(resetTarget)} in this course will be cleared.`} confirmLabel="Reset progress" pending={reset.isPending} error={reset.error} onConfirm={() => resetTarget && reset.mutate(resetTarget)} />
        <ConfirmDialog open={removeTarget !== null} onOpenChange={(o) => !o && setRemoveTarget(null)} title="Remove from this course?" description={`${label(removeTarget)} is no longer enrolled in this course. Completed lessons and certificates are kept, and they stay a member of your workspace. While the course is published they can enroll again themselves.`} confirmLabel="Remove from course" pending={remove.isPending} error={remove.error} onConfirm={() => removeTarget && remove.mutate(removeTarget)} />
      </div>
    </div>
  )
}

/** What an enrollment did, with a way to invite the addresses that are not members yet. */
function EnrollResult({ result, courseId, onInvited, onDismiss }: { result: BulkEnrollResult; courseId: string; onInvited: (r: BulkInviteSummary) => void; onDismiss: () => void }) {
  const [inviteOpen, setInviteOpen] = React.useState(false)
  const emails = result.notMembers.filter((x) => x.includes("@"))
  const gone = result.notMembers.length - emails.length
  return (
    <div className="space-y-3 rounded-xl border border-border bg-card p-4 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div role="status" className="min-w-0 flex-1 space-y-1">
          <p>{plural(result.enrolled, "person", "people")} enrolled.{result.alreadyEnrolled ? ` ${plural(result.alreadyEnrolled, "person was", "people were")} already enrolled.` : ""}</p>
          {emails.length ? <p className="break-words">{emails.length === 1 ? "1 address does" : `${emails.length} addresses do`} not belong to a member of this workspace: {nameSome(emails)}.</p> : null}
          {gone ? <p>{plural(gone, "person is", "people are")} no longer a member of this workspace.</p> : null}
        </div>
        <Button size="sm" variant="ghost" onClick={onDismiss}>Dismiss</Button>
      </div>
      {emails.length ? <Button size="sm" variant="outline" onClick={() => setInviteOpen(true)}>{emails.length === 1 ? "Invite this person" : `Invite these ${emails.length} people`}</Button> : null}
      <BulkInviteDialog open={inviteOpen} onOpenChange={setInviteOpen} initialEmails={emails} initialCourseIds={[courseId]} onDone={onInvited} />
    </div>
  )
}
