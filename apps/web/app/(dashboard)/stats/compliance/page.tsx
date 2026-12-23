"use client"

import * as React from "react"
import Link from "next/link"
import { Book, Plus, RefreshCw } from "lucide-react"
import { useIsFetching, useQuery, useQueryClient } from "@tanstack/react-query"
import { api } from "@/lib/api"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { EmptyState, PageHeader, RoleGate } from "@/components/page/kit"
import { Bar, Loaded, Panel, StatTile, expectArray } from "../shared"
import { CreateCourseForm } from "./CreateCourseForm"
import { LearnersPanel } from "./LearnersPanel"
import { NO_RECORD, STATUSES, parseOverview, type ComplianceCourse } from "./types"

export default function CompliancePage() {
  return (
    <RoleGate roles={["ADMIN", "INSTRUCTOR"]} fallback="notice">
      <Compliance />
    </RoleGate>
  )
}

function Compliance() {
  const qc = useQueryClient()
  const fetching = useIsFetching({ queryKey: ["compliance"] }) > 0
  const [view, setView] = React.useState<"courses" | "learners">("courses")
  const [courseId, setCourseId] = React.useState("")
  const [createOpen, setCreateOpen] = React.useState(false)
  const [created, setCreated] = React.useState<{ id: string; title: string } | null>(null)

  const overview = useQuery({ queryKey: ["compliance", "overview"], queryFn: async () => parseOverview(await api.compliance.getOverview()) })
  const courses = useQuery({ queryKey: ["compliance", "courses"], queryFn: async () => expectArray<ComplianceCourse>(await api.compliance.getCourses(), "compliance courses") })

  return (
    <div className="space-y-6">
      <PageHeader
        title="Compliance training"
        description="Who has completed the required courses, and whose completion is running out."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => { setCreated(null); setCreateOpen(true) }}><Plus aria-hidden /> New compliance course</Button>
            <Button variant="outline" disabled={fetching} aria-busy={fetching} onClick={() => void qc.invalidateQueries({ queryKey: ["compliance"] })}><RefreshCw aria-hidden /> Refresh</Button>
          </div>
        }
      />
      {created ? <p role="status" className="text-sm">&ldquo;{created.title}&rdquo; was created and published. It has no lessons yet. <Link href={`/courses/${created.id}/builder`} className="font-medium underline underline-offset-4">Add lessons</Link></p> : null}

      <Panel title="Status overview" description="Counted per learner and course: somebody enrolled in two compliance courses counts twice. The last number is students who are in no compliance course.">
        <Loaded query={overview} label="Loading overview">
          {(o) => (
            <dl className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 lg:grid-cols-4">
              {[...STATUSES, NO_RECORD].map((s) => <StatTile key={s.id} label={s.label} value={o[s.id].toLocaleString()} icon={<s.icon className={`h-4 w-4 shrink-0 ${s.color}`} aria-hidden />} />)}
            </dl>
          )}
        </Loaded>
      </Panel>

      <div role="group" aria-label="View" className="flex w-fit rounded-lg border border-border p-1">
        {(["courses", "learners"] as const).map((v) => (
          <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)} className={`min-h-9 rounded-md px-3 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${view === v ? "bg-primary text-primary-foreground" : "hover:bg-accent"}`}>{v === "courses" ? "By course" : "By learner"}</button>
        ))}
      </div>

      {view === "courses" ? (
        <Loaded query={courses} label="Loading compliance courses">
          {(list) => list.length === 0 ? (
            <EmptyState icon={<Book className="h-8 w-8" />} title="No compliance courses yet" description="Create a course that learners must complete, and repeat if you want, to stay compliant." action={<Button onClick={() => setCreateOpen(true)}>Create compliance course</Button>} />
          ) : (
            <ul aria-label="Compliance courses" className="space-y-4">
              {list.map((c) => <CourseRow key={c.id} course={c} onShowLearners={() => { setCourseId(c.id); setView("learners") }} />)}
            </ul>
          )}
        </Loaded>
      ) : (
        <LearnersPanel courses={courses.data ?? []} courseId={courseId} onCourseChange={setCourseId} />
      )}

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader><DialogTitle>New compliance course</DialogTitle><DialogDescription>The course is published as soon as you create it. Add its lessons in the course builder afterwards.</DialogDescription></DialogHeader>
          <CreateCourseForm onCreated={(c) => { setCreateOpen(false); setCreated(c); void qc.invalidateQueries({ queryKey: ["compliance"] }); void qc.invalidateQueries({ queryKey: ["courses"] }) }} />
        </DialogContent>
      </Dialog>
    </div>
  )
}

function CourseRow({ course: c, onShowLearners }: { course: ComplianceCourse; onShowLearners: () => void }) {
  const counts = [
    ["Compliant", c.compliantCount], ["Expiring soon", c.expiringSoonCount], ["In grace period", c.gracePeriodCount], ["Non-compliant", c.nonCompliantCount],
    ["In progress", c.inProgressCount], ["Not started", c.notStartedCount], ["Waived", c.waivedCount],
  ] as const
  const rules = c.validityMonths > 0
    ? `Valid for ${c.validityMonths} month${c.validityMonths === 1 ? "" : "s"}, then ${c.gracePeriodDays} day${c.gracePeriodDays === 1 ? "" : "s"} of grace`
    : "Never expires"
  return (
    <li className="space-y-4 rounded-xl border border-border bg-card p-4 sm:p-6">
      <div className="min-w-0">
        <h2 className="break-words text-lg font-semibold">{c.title}</h2>
        <p className="mt-1 text-sm text-muted-foreground">{rules}{c.published ? "" : ". Not published"}</p>
        {c.description ? <p className="mt-2 line-clamp-2 break-words text-sm">{c.description}</p> : null}
      </div>
      {c.totalLearners > 0 ? (
        <>
          <div className="max-w-md space-y-1.5 text-sm">
            <div className="flex justify-between gap-3"><span>Compliant or waived</span><strong className="tabular-nums">{c.complianceRate}%</strong></div>
            <Bar percent={c.complianceRate} />
          </div>
          <ul className="flex flex-wrap gap-2 text-sm">
            {counts.filter(([, n]) => n > 0).map(([label, n]) => <li key={label} className="rounded-md border border-border px-2 py-1">{label}: <strong className="tabular-nums">{n}</strong></li>)}
          </ul>
        </>
      ) : <p className="text-sm text-muted-foreground">Nobody is enrolled yet.</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" variant="outline" aria-label={`Learners (${c.totalLearners}) of ${c.title}`} onClick={onShowLearners}>Learners ({c.totalLearners})</Button>
        <Button asChild size="sm" variant="outline"><Link href={`/courses/${c.id}/builder`} aria-label={`Edit course ${c.title}`}>Edit course</Link></Button>
      </div>
    </li>
  )
}
