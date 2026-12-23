"use client"

import * as React from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { api } from "@/lib/api"
import { Button } from "@/components/ui/button"
import { ConfirmDialog, Field, formatDate, inputClass } from "@/components/page/kit"
import { Loaded, Panel, TableScroll } from "../shared"
import { STATUSES, parseLearners, type ComplianceCourse, type ComplianceLearner, type StatusId } from "./types"

const PAGE_SIZE = 25

export function StatusBadge({ status }: { status: StatusId }) {
  const s = STATUSES.find((x) => x.id === status)
  if (!s) return <span>{status}</span>
  return <span className="inline-flex items-center gap-1.5 whitespace-nowrap"><s.icon className={`h-4 w-4 ${s.color}`} aria-hidden /> {s.label}</span>
}

export function LearnersPanel({ courses, courseId, onCourseChange }: { courses: ComplianceCourse[]; courseId: string; onCourseChange: (id: string) => void }) {
  const qc = useQueryClient()
  const [search, setSearch] = React.useState("")
  const [status, setStatus] = React.useState<StatusId | "">("")
  const [page, setPage] = React.useState(1)
  const [target, setTarget] = React.useState<{ kind: "waive" | "reset"; learner: ComplianceLearner } | null>(null)
  const [notice, setNotice] = React.useState("")

  // The complete list, so search and filters cover everybody and not only the first page.
  const query = useQuery({ queryKey: ["compliance", "learners"], queryFn: async () => parseLearners(await api.stats.getCompliance()) })
  const act = useMutation({
    mutationFn: ({ kind, learner }: NonNullable<typeof target>) => api.compliance[kind](learner.courseId, learner.userId),
    onSuccess: (_, { kind, learner }) => {
      setTarget(null)
      setNotice(kind === "waive" ? `Requirement waived for ${learner.name}.` : `${learner.name} has to complete "${learner.courseTitle}" again.`)
      void qc.invalidateQueries({ queryKey: ["compliance"] })
    },
  })
  const ask = (kind: "waive" | "reset", learner: ComplianceLearner) => { setNotice(""); act.reset(); setTarget({ kind, learner }) }

  const needle = search.trim().toLowerCase()
  const matches = (query.data ?? []).filter((l) =>
    (!courseId || l.courseId === courseId) && (!status || l.status === status) &&
    (!needle || [l.name, l.email, l.courseTitle].some((v) => v.toLowerCase().includes(needle))),
  )
  const pages = Math.max(1, Math.ceil(matches.length / PAGE_SIZE))
  const current = Math.min(page, pages)
  const rows = matches.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE)
  const th = "px-3 py-2 font-medium"
  const td = "px-3 py-2"

  return (
    <Panel title="Learners" description="One row for each learner and compliance course.">
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <Field label="Search" htmlFor="cl-search"><input id="cl-search" type="search" className={inputClass} value={search} placeholder="Name, email or course" onChange={(e) => { setSearch(e.target.value); setPage(1) }} /></Field>
        <Field label="Status" htmlFor="cl-status">
          <select id="cl-status" className={inputClass} value={status} onChange={(e) => { setStatus(e.target.value as StatusId | ""); setPage(1) }}>
            <option value="">All statuses</option>{STATUSES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
          </select>
        </Field>
        <Field label="Course" htmlFor="cl-course">
          <select id="cl-course" className={inputClass} value={courseId} onChange={(e) => { onCourseChange(e.target.value); setPage(1) }}>
            <option value="">All courses</option>{courses.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
          </select>
        </Field>
      </div>
      <p role="status" className={notice ? "mb-4 text-sm" : undefined}>{notice}</p>

      <Loaded query={query} label="Loading learners">
        {(all) => rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">{all.length === 0 ? "Nobody is enrolled in a compliance course yet." : "No learners match these filters."}</p>
        ) : (
          <>
            <TableScroll label="Learner compliance">
              <table className="w-full min-w-[52rem] text-left text-sm">
                <caption className="sr-only">Learner compliance</caption>
                <thead className="border-b border-border bg-muted/50"><tr>{["Learner", "Course", "Status", "Progress", "Completed", "Valid until"].map((h) => <th key={h} scope="col" className={th}>{h}</th>)}<th scope="col" className={`${th} text-right`}>Actions</th></tr></thead>
                <tbody className="divide-y divide-border">
                  {rows.map((l) => (
                    <tr key={l.id}>
                      <th scope="row" className="max-w-60 px-3 py-2 font-normal"><span className="block break-words font-medium">{l.name}</span><span className="block break-all text-xs text-muted-foreground">{l.email}</span></th>
                      <td className="max-w-60 break-words px-3 py-2">{l.courseTitle}</td>
                      <td className={td}><StatusBadge status={l.status} /></td>
                      <td className={`${td} tabular-nums`}>{l.progressPercentage}%</td>
                      <td className={td}>{formatDate(l.certifiedAt)}</td>
                      <td className={td}>{l.validUntil ? formatDate(l.validUntil) : l.certifiedAt ? "Does not expire" : "-"}</td>
                      <td className={td}>
                        <div className="flex justify-end gap-2">
                          {l.status !== "waived" ? <Button type="button" size="sm" variant="outline" aria-label={`Waive ${l.courseTitle} for ${l.name}`} onClick={() => ask("waive", l)}>Waive</Button> : null}
                          <Button type="button" size="sm" variant="outline" aria-label={`Reset ${l.courseTitle} for ${l.name}`} onClick={() => ask("reset", l)}>Reset</Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableScroll>
            {pages > 1 ? (
              <nav aria-label="Learner pages" className="flex items-center justify-between gap-2 text-sm">
                <Button type="button" size="sm" variant="outline" disabled={current <= 1} onClick={() => setPage(current - 1)}>Previous</Button>
                <span>Page {current} of {pages} ({matches.length.toLocaleString()} rows)</span>
                <Button type="button" size="sm" variant="outline" disabled={current >= pages} onClick={() => setPage(current + 1)}>Next</Button>
              </nav>
            ) : null}
          </>
        )}
      </Loaded>

      <ConfirmDialog
        open={target !== null}
        onOpenChange={(o) => !o && setTarget(null)}
        title={target?.kind === "reset" ? "Reset this learner?" : "Waive this requirement?"}
        description={target?.kind === "reset"
          ? `This deletes the lesson progress of ${target.learner.name} in "${target.learner.courseTitle}". The course has to be completed again.`
          : `${target?.learner.name ?? "This learner"} no longer has to complete "${target?.learner.courseTitle ?? "this course"}". The waiver does not expire; reset the learner to end it.`}
        confirmLabel={target?.kind === "reset" ? "Reset progress" : "Waive requirement"}
        pending={act.isPending}
        error={act.error}
        onConfirm={() => target && act.mutate(target)}
      />
    </Panel>
  )
}
