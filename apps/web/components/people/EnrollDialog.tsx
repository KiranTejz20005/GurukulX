"use client"

import * as React from "react"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { api, type BulkEnrollResult } from "@/lib/api"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { FormError, QueryState, SubmitButton, inputClass } from "@/components/page/kit"
import { BATCH_SIZE, MAX_PEOPLE, parseEmails } from "./emails"
import { inBatches, plural } from "./batches"
import { EmailListInput } from "./EmailListInput"
import { Notice, Pagination, useDebounced, usePagedList } from "./ui"

const NOTHING: BulkEnrollResult = { enrolled: 0, alreadyEnrolled: 0, notMembers: [] }

/** Enrolls workspace members in one course: picked from a list, or by pasted addresses. */
export function EnrollDialog({ courseId, open, onOpenChange, onDone }: { courseId: string; open: boolean; onOpenChange: (o: boolean) => void; onDone: (r: BulkEnrollResult) => void }) {
  const qc = useQueryClient()
  const [mode, setMode] = React.useState<"members" | "emails">("members")
  const [picked, setPicked] = React.useState<string[]>([])
  const [text, setText] = React.useState("")
  const [partial, setPartial] = React.useState(NOTHING)
  const parsed = React.useMemo(() => parseEmails(text), [text])
  const people = mode === "members" ? picked : parsed.valid

  const enroll = useMutation({
    mutationFn: (v: { mode: typeof mode; people: string[]; invalid: string[] }) =>
      inBatches(v.people, BATCH_SIZE, (batch) => api.courses.enrollMany(courseId, v.mode === "members" ? { userIds: batch } : { emails: batch })),
    onSuccess: ({ results, rest, error }, v) => {
      const sum = results.reduce((a, r) => ({ enrolled: a.enrolled + r.enrolled, alreadyEnrolled: a.alreadyEnrolled + r.alreadyEnrolled, notMembers: [...a.notMembers, ...r.notMembers] }), partial)
      if (results.length) {
        void qc.invalidateQueries({ queryKey: ["course-people", courseId] })
        void qc.invalidateQueries({ queryKey: ["audience"] })
      }
      if (error) {
        setPartial(sum)
        if (results.length && v.mode === "members") setPicked(rest)
        if (results.length && v.mode === "emails") setText([...rest, ...v.invalid].join("\n"))
        return
      }
      setPartial(NOTHING)
      setPicked([])
      setText("")
      onOpenChange(false)
      onDone(sum)
    },
  })
  const ready = people.length > 0 && people.length <= MAX_PEOPLE

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Enroll members</DialogTitle>
          <DialogDescription>They get access to this course right away.</DialogDescription>
        </DialogHeader>
        <form className="min-w-0 space-y-4" onSubmit={(e) => { e.preventDefault(); if (ready && !enroll.isPending) enroll.mutate({ mode, people, invalid: parsed.invalid }) }}>
          <div role="group" aria-label="How to add people" className="flex flex-wrap gap-2">
            {([["members", "Choose members"], ["emails", "Paste emails"]] as const).map(([id, label]) => (
              <Button key={id} type="button" variant={mode === id ? "secondary" : "outline"} aria-pressed={mode === id} disabled={enroll.isPending} onClick={() => { setMode(id); enroll.reset() }}>{label}</Button>
            ))}
          </div>
          {mode === "members" ? <MemberPicker picked={picked} onChange={setPicked} disabled={enroll.isPending} /> : <EmailListInput id="enroll-emails" value={text} onChange={setText} parsed={parsed} disabled={enroll.isPending} />}
          {mode === "members" && picked.length > MAX_PEOPLE ? <p className="text-sm font-medium">At most {MAX_PEOPLE} people can be added at once.</p> : null}
          {partial.enrolled || partial.alreadyEnrolled ? <Notice>{plural(partial.enrolled, "person", "people")} enrolled before the error. Only the people still listed remain.</Notice> : null}
          <FormError error={enroll.data?.error} />
          <DialogFooter>
            <SubmitButton pending={enroll.isPending} pendingLabel="Enrolling..." disabled={!ready}>{people.length ? `Enroll ${plural(people.length, "person", "people")}` : "Enroll"}</SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** Searchable list of workspace members. The selection is kept while searching and paging. */
function MemberPicker({ picked, onChange, disabled }: { picked: string[]; onChange: (ids: string[]) => void; disabled: boolean }) {
  const [search, setSearch] = React.useState("")
  const term = useDebounced(search.trim())
  const members = usePagedList(["audience", "members", term, ""], (page, size) => api.audience.getMembers(term || undefined, undefined, page, size))
  const { items } = members
  const chosen = new Set(picked)
  const unpicked = items.filter((m) => !chosen.has(m.user.id))
  return (
    <fieldset className="min-w-0 space-y-2" disabled={disabled}>
      <legend className="sr-only">Workspace members</legend>
      <label htmlFor="enroll-search" className="text-sm font-medium">Search members</label>
      <input id="enroll-search" className={inputClass} value={search} maxLength={100} onChange={(e) => setSearch(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault() }} placeholder="Name or email" />
      <div className="flex min-h-9 flex-wrap items-center justify-between gap-2 text-sm">
        <span aria-live="polite">{picked.length} selected</span>
        <span className="flex gap-1">
          <Button type="button" size="sm" variant="ghost" disabled={unpicked.length === 0} onClick={() => onChange([...picked, ...unpicked.map((m) => m.user.id)])}>Select all shown</Button>
          <Button type="button" size="sm" variant="ghost" disabled={picked.length === 0} onClick={() => onChange([])}>Clear</Button>
        </span>
      </div>
      <QueryState query={members.state} isEmpty={items.length === 0} empty={<p className="rounded-lg border border-border px-3 py-6 text-center text-sm text-muted-foreground">{term ? "No members match your search." : "This workspace has no members yet."}</p>}>
        <ul key={members.page} aria-busy={members.busy} className={`max-h-64 overflow-y-auto rounded-lg border border-border ${members.busy ? "opacity-60" : ""}`}>
          {items.map((m) => {
            const id = m.user.id
            return (
              <li key={m.id}>
                <label className="flex min-h-11 cursor-pointer items-center gap-3 px-3 py-2 text-sm hover:bg-accent">
                  <input type="checkbox" className="h-4 w-4 shrink-0" checked={chosen.has(id)} onChange={() => onChange(chosen.has(id) ? picked.filter((x) => x !== id) : [...picked, id])} />
                  <span className="min-w-0">
                    {m.user.name ? <span className="block truncate font-medium">{m.user.name}</span> : null}
                    <span className="block truncate text-muted-foreground">{m.user.email}</span>
                  </span>
                </label>
              </li>
            )
          })}
        </ul>
        <Pagination page={members.page} pages={members.pages} total={plural(members.total, "member")} onPage={members.setPage} />
      </QueryState>
    </fieldset>
  )
}
