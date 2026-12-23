"use client"

import * as React from "react"
import Link from "next/link"
import axios from "axios"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { api, type BulkEnrollResult, type BulkInviteResult, type RoleName } from "@/lib/api"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { ErrorState, Field, FormError, SubmitButton, errorMessage, inputClass, useRole } from "@/components/page/kit"
import { BATCH_SIZE, MAX_PEOPLE, parseEmails } from "./emails"
import { inBatches, plural } from "./batches"
import { EmailListInput } from "./EmailListInput"
import { Notice, linkClass } from "./ui"

export const ROLES: RoleName[] = ["STUDENT", "INSTRUCTOR", "ADMIN"]
const MAX_COURSES = 50

export interface BulkInviteSummary extends BulkInviteResult { courseIds: string[] }

/** An invitation error. When the API wants a confirmed email address first, it links to where that is done. */
export function InviteError({ error }: { error: unknown }) {
  if (!error) return null
  const unverified = axios.isAxiosError(error) && error.response?.status === 403 && /email/i.test(errorMessage(error))
  return (
    <div className="space-y-2">
      <FormError error={error} />
      {unverified ? <Link href="/account" className={`inline-block text-sm ${linkClass}`}>Go to your account</Link> : null}
    </div>
  )
}

/** Invites many people. The addresses stay in the box until every request went through. */
export function BulkInviteDialog({ open, onOpenChange, initialEmails, initialCourseIds, onDone }: { open: boolean; onOpenChange: (o: boolean) => void; initialEmails?: string[]; initialCourseIds?: string[]; onDone: (r: BulkInviteSummary) => void }) {
  const qc = useQueryClient()
  const { isAdmin } = useRole()
  const [text, setText] = React.useState((initialEmails ?? []).join("\n"))
  const [role, setRole] = React.useState<RoleName>("STUDENT")
  const [courseIds, setCourseIds] = React.useState(initialCourseIds ?? [])
  // What earlier requests of an interrupted run already did.
  const [partial, setPartial] = React.useState<BulkInviteResult>({ queued: 0, alreadyMembers: [] })
  const parsed = React.useMemo(() => parseEmails(text), [text])
  const count = parsed.valid.length

  const send = useMutation({
    mutationFn: () => inBatches(parsed.valid, BATCH_SIZE, (emails) => api.audience.inviteMany({ emails, role, ...(courseIds.length ? { courseIds } : {}) })),
    onSuccess: ({ results, rest, error }) => {
      const sum = {
        queued: results.reduce((n, r) => n + r.queued, partial.queued),
        alreadyMembers: [...partial.alreadyMembers, ...results.flatMap((r) => r.alreadyMembers)],
      }
      if (results.length) void qc.invalidateQueries({ queryKey: ["audience"] })
      if (error) {
        setPartial(sum)
        if (results.length) setText([...rest, ...parsed.invalid].join("\n"))
        return
      }
      setPartial({ queued: 0, alreadyMembers: [] })
      setText("")
      setCourseIds([])
      onOpenChange(false)
      onDone({ ...sum, courseIds })
    },
  })

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Invite many people</DialogTitle>
          <DialogDescription>Each person receives an email with a link to join your workspace. The link is valid for 7 days.</DialogDescription>
        </DialogHeader>
        <form className="min-w-0 space-y-4" onSubmit={(e) => { e.preventDefault(); if (count && count <= MAX_PEOPLE && !send.isPending) send.mutate() }}>
          <EmailListInput id="bulk-emails" value={text} onChange={setText} parsed={parsed} disabled={send.isPending} />
          <Field label="Role" htmlFor="bulk-role" hint={isAdmin ? undefined : "Instructors can invite students only."}>
            <select id="bulk-role" className={`${inputClass} capitalize`} value={role} disabled={send.isPending} onChange={(e) => setRole(e.target.value as RoleName)}>
              {(isAdmin ? ROLES : ROLES.slice(0, 1)).map((r) => <option key={r} value={r}>{r.toLowerCase()}</option>)}
            </select>
          </Field>
          <CoursePicker selected={courseIds} onChange={setCourseIds} disabled={send.isPending} />
          {partial.queued ? <Notice>{plural(partial.queued, "invitation")} queued before the error. The addresses still in the box have not been invited.</Notice> : null}
          <InviteError error={send.data?.error} />
          <DialogFooter>
            <SubmitButton pending={send.isPending} pendingLabel="Queuing..." disabled={!count || count > MAX_PEOPLE}>{count ? `Invite ${count === 1 ? "1 person" : `${count} people`}` : "Invite people"}</SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function CoursePicker({ selected, onChange, disabled }: { selected: string[]; onChange: (ids: string[]) => void; disabled: boolean }) {
  const courses = useQuery({ queryKey: ["courses"], queryFn: api.courses.getAll })
  const [filter, setFilter] = React.useState("")
  const list = courses.data?.items ?? []
  const shown = list.filter((c) => c.title.toLowerCase().includes(filter.trim().toLowerCase()))
  return (
    <fieldset className="min-w-0 space-y-2" disabled={disabled}>
      <legend className="text-sm font-medium">Enroll in courses on joining (optional)</legend>
      {courses.isLoading ? <p className="text-sm text-muted-foreground">Loading courses...</p> : courses.isError ? <ErrorState error={courses.error} onRetry={() => void courses.refetch()} /> : list.length === 0 ? <p className="text-sm text-muted-foreground">There are no courses yet.</p> : (
        <>
          {list.length > 8 ? <input aria-label="Filter courses" className={inputClass} value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter courses" /> : null}
          <ul className="max-h-44 overflow-y-auto rounded-lg border border-border">
            {shown.map((c) => {
              const checked = selected.includes(c.id)
              return (
                <li key={c.id}>
                  <label className="flex min-h-10 cursor-pointer items-center gap-3 px-3 py-2 text-sm hover:bg-accent">
                    <input type="checkbox" className="h-4 w-4 shrink-0" checked={checked} disabled={!checked && selected.length >= MAX_COURSES} onChange={() => onChange(checked ? selected.filter((x) => x !== c.id) : [...selected, c.id])} />
                    <span className="min-w-0 break-words">{c.title}{c.published ? "" : " (draft)"}</span>
                  </label>
                </li>
              )
            })}
            {shown.length === 0 ? <li className="px-3 py-2 text-sm text-muted-foreground">No courses match.</li> : null}
          </ul>
          <p className="text-xs text-muted-foreground">{selected.length ? `${selected.length} selected. ` : ""}A course that is still a draft when someone joins is skipped.{selected.length >= MAX_COURSES ? ` At most ${MAX_COURSES} courses can be chosen.` : ""}</p>
        </>
      )}
    </fieldset>
  )
}

/** Outcome of a bulk invitation. Members who were already here can be enrolled in the chosen courses from it. */
export function BulkInviteResultBanner({ result, onDismiss }: { result: BulkInviteSummary; onDismiss: () => void }) {
  const qc = useQueryClient()
  const { queued, alreadyMembers, courseIds } = result
  const enroll = useMutation({
    mutationFn: async () => {
      // Nobody can be enrolled in a draft course, so those are left out.
      const known = new Map((await qc.fetchQuery({ queryKey: ["courses"], queryFn: api.courses.getAll })).items.map((c) => [c.id, c]))
      const open = courseIds.filter((id) => known.get(id)?.published !== false)
      let enrolled = 0
      for (const id of open) {
        const { results, error } = await inBatches<string, BulkEnrollResult>(alreadyMembers, BATCH_SIZE, (emails) => api.courses.enrollMany(id, { emails }))
        enrolled += results.reduce((n, r) => n + r.enrolled, 0)
        if (error) throw error
      }
      return { enrolled, drafts: courseIds.length - open.length }
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ["audience"] })
      void qc.invalidateQueries({ queryKey: ["course-people"] })
    },
  })
  return (
    <div className="mb-4 space-y-3 rounded-xl border border-border bg-card p-4 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div role="status" className="min-w-0 flex-1 space-y-1">
          <p>{queued ? `${plural(queued, "invitation")} queued. The emails are sent in the background.` : "No new invitations were needed."}</p>
          {alreadyMembers.length ? <p className="break-words">{alreadyMembers.length === 1 ? "1 person is already a member" : `${alreadyMembers.length} people are already members`} and {alreadyMembers.length === 1 ? "was" : "were"} not invited: {nameSome(alreadyMembers)}.</p> : null}
          {enroll.data ? <p>{enroll.data.enrolled ? `${plural(enroll.data.enrolled, "enrollment")} added for existing members.` : "No enrollments were added for existing members."}{enroll.data.drafts ? ` ${plural(enroll.data.drafts, "draft course")} skipped.` : ""}</p> : null}
        </div>
        <Button size="sm" variant="ghost" onClick={onDismiss}>Dismiss</Button>
      </div>
      {alreadyMembers.length && courseIds.length && !enroll.isSuccess ? (
        <SubmitButton type="button" size="sm" variant="outline" pending={enroll.isPending} pendingLabel="Enrolling..." onClick={() => enroll.mutate()}>Enroll existing members in the chosen courses</SubmitButton>
      ) : null}
      <FormError error={enroll.error} />
    </div>
  )
}

/** The first few entries, then how many are left out. */
export const nameSome = (list: string[], max = 5) => (list.length > max ? `${list.slice(0, max).join(", ")} and ${list.length - max} more` : list.join(", "))
