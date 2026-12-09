"use client"

import * as React from "react"
import Link from "next/link"
import { useParams } from "next/navigation"
import { Download, Mail, Search, Users } from "lucide-react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { api, toItems } from "@/lib/api"
import { ConfirmDialog, EmptyState, PageHeader, QueryState, formatDate } from "@/components/page/kit"

interface Person {
  id?: string
  userId?: string
  progress?: number
  enrolledAt?: string
  completedAt?: string | null
  user?: { id?: string; name?: string | null; email?: string }
  name?: string | null
  email?: string
}

const personId = (p: Person) => p.userId ?? p.user?.id ?? p.id ?? ""
const personName = (p: Person) => p.user?.name ?? p.name ?? ""
const personEmail = (p: Person) => p.user?.email ?? p.email ?? ""

function csvOf(rows: Person[]): string {
  const esc = (v: string) => `"${v.replace(/"/g, '""')}"`
  const lines = rows.map((p) => [personName(p), personEmail(p), String(p.progress ?? 0), p.enrolledAt ?? "", p.completedAt ? "Completed" : "In progress"].map(esc).join(","))
  return ["Name,Email,Progress,Enrolled,Status", ...lines].join("\n")
}

export default function CoursePeoplePage() {
  const { courseId } = useParams<{ courseId: string }>()
  const qc = useQueryClient()
  const [search, setSearch] = React.useState("")
  const [resetTarget, setResetTarget] = React.useState<Person | null>(null)
  const query = useQuery({ queryKey: ["course-people", courseId], queryFn: () => api.courses.getPeople(courseId) })
  const people: Person[] = toItems<Person>(query.data)
  const filtered = people.filter((p) => `${personName(p)} ${personEmail(p)}`.toLowerCase().includes(search.trim().toLowerCase()))

  const reset = useMutation({
    mutationFn: (p: Person) => api.audience.resetStudentProgress(courseId, personId(p)),
    onSuccess: () => { setResetTarget(null); void qc.invalidateQueries({ queryKey: ["course-people", courseId] }) },
  })

  const exportCsv = () => {
    const url = URL.createObjectURL(new Blob([csvOf(filtered)], { type: "text/csv" }))
    const a = document.createElement("a")
    a.href = url
    a.download = `course-${courseId}-people.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="flex-1 overflow-y-auto p-8">
      <div className="mx-auto max-w-6xl space-y-6">
        <PageHeader
          title="People and progress"
          description="Learners enrolled in this course."
          actions={
            <>
              <button type="button" onClick={exportCsv} disabled={filtered.length === 0} className="inline-flex items-center gap-2 rounded-lg border border-border px-4 py-2 text-sm font-medium hover:bg-muted disabled:opacity-50"><Download className="h-4 w-4" aria-hidden /> Export CSV</button>
              <Link href="/audience" className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"><Mail className="h-4 w-4" aria-hidden /> Invite people</Link>
            </>
          }
        />
        <div className="relative max-w-sm">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <label htmlFor="people-search" className="sr-only">Search learners</label>
          <input id="people-search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by name or email" className="w-full rounded-lg border border-border bg-background py-2 pl-9 pr-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" />
        </div>
        <QueryState query={query} isEmpty={people.length === 0} empty={<EmptyState icon={<Users className="h-8 w-8" />} title="No learners enrolled yet" description="Learners appear here after they enroll from the public course page." />}>
          <div className="overflow-x-auto rounded-xl border border-border bg-card">
            <table className="w-full text-left text-sm">
              <caption className="sr-only">Enrolled learners</caption>
              <thead className="border-b border-border bg-muted/50 text-muted-foreground">
                <tr><th scope="col" className="px-6 py-3 font-medium">Name</th><th scope="col" className="px-6 py-3 font-medium">Email</th><th scope="col" className="px-6 py-3 font-medium">Progress</th><th scope="col" className="px-6 py-3 font-medium">Enrolled</th><th scope="col" className="px-6 py-3 text-right font-medium">Actions</th></tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filtered.map((p) => (
                  <tr key={personId(p)}>
                    <td className="px-6 py-4 font-medium">{personName(p) || "-"}</td>
                    <td className="px-6 py-4 text-muted-foreground">{personEmail(p)}</td>
                    <td className="px-6 py-4">
                      <div className="flex items-center gap-2">
                        <div className="h-2 w-24 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={p.progress ?? 0} aria-valuemin={0} aria-valuemax={100} aria-label={`Progress for ${personName(p) || personEmail(p)}`}><div className="h-full bg-primary" style={{ width: `${p.progress ?? 0}%` }} /></div>
                        <span className="text-xs text-muted-foreground">{p.progress ?? 0}%</span>
                      </div>
                    </td>
                    <td className="px-6 py-4 text-muted-foreground">{formatDate(p.enrolledAt)}</td>
                    <td className="px-6 py-4 text-right"><button type="button" onClick={() => setResetTarget(p)} className="text-xs font-medium text-destructive hover:underline">Reset progress</button></td>
                  </tr>
                ))}
                {filtered.length === 0 ? <tr><td colSpan={5} className="px-6 py-8 text-center text-muted-foreground">No learners match your search.</td></tr> : null}
              </tbody>
            </table>
          </div>
        </QueryState>
        <ConfirmDialog open={resetTarget !== null} onOpenChange={(o) => !o && setResetTarget(null)} title="Reset progress?" description={`All lesson progress for ${resetTarget ? personName(resetTarget) || personEmail(resetTarget) : ""} in this course will be cleared.`} confirmLabel="Reset progress" pending={reset.isPending} error={reset.error} onConfirm={() => resetTarget && reset.mutate(resetTarget)} />
      </div>
    </div>
  )
}
