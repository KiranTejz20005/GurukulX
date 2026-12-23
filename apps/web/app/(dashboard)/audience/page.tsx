"use client"

import * as React from "react"
import { Mail, RotateCcw, Search, Trash2, UserPlus, Users, UsersRound } from "lucide-react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { api, type AudienceMember, type Invite, type InviteResult, type RoleName } from "@/lib/api"
import { useAuth } from "@/hooks/useAuth"
import { BulkInviteDialog, BulkInviteResultBanner, InviteError, ROLES, type BulkInviteSummary } from "@/components/people/BulkInviteDialog"
import { plural } from "@/components/people/batches"
import { Notice, Pagination, useDebounced, usePagedList } from "@/components/people/ui"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { ConfirmDialog, EmptyState, Field, FormError, PageHeader, QueryState, SubmitButton, formatDate, inputClass, useRole } from "@/components/page/kit"

export default function AudiencePage() {
  const qc = useQueryClient()
  const { user } = useAuth()
  const { isAdmin, isStaff } = useRole()
  const [tab, setTab] = React.useState<"members" | "invites">("members")
  const [search, setSearch] = React.useState("")
  const [roleFilter, setRoleFilter] = React.useState("")
  const term = useDebounced(search.trim())
  const [inviteOpen, setInviteOpen] = React.useState(false)
  const [removeTarget, setRemoveTarget] = React.useState<AudienceMember | null>(null)
  const [resetTarget, setResetTarget] = React.useState<AudienceMember | null>(null)
  const [bulkOpen, setBulkOpen] = React.useState(false)
  const [lastInvite, setLastInvite] = React.useState<InviteResult | null>(null)
  const [bulkResult, setBulkResult] = React.useState<BulkInviteSummary | null>(null)
  const [notice, setNotice] = React.useState("")

  const members = usePagedList(["audience", "members", term, roleFilter], (page, size) => api.audience.getMembers(term || undefined, roleFilter || undefined, page, size), isStaff)
  const invites = usePagedList(["audience", "invites"], api.audience.getPendingInvites, isStaff)

  // One message at a time: the latest action replaces what is on screen.
  const announce = (v: { notice?: string; invite?: InviteResult; bulk?: BulkInviteSummary } = {}) => {
    setNotice(v.notice ?? "")
    setLastInvite(v.invite ?? null)
    setBulkResult(v.bulk ?? null)
  }
  // New invitations are at the top of the first page.
  const showInvites = () => { invites.setPage(1); setTab("invites") }
  const refresh = () => { void qc.invalidateQueries({ queryKey: ["audience"] }) }
  const changeRole = useMutation({ mutationFn: (v: { userId: string; role: string }) => api.audience.updateMemberRole(v.userId, v.role), onMutate: () => announce(), onSuccess: (_, v) => { announce({ notice: `Role changed to ${v.role.toLowerCase()}.` }); refresh() } })
  const remove = useMutation({ mutationFn: (m: AudienceMember) => api.audience.removeMember(m.user.id), onSuccess: () => { setRemoveTarget(null); announce({ notice: "The member was removed." }); refresh() } })
  const revoke = useMutation({ mutationFn: (i: Invite) => api.audience.revokeInvite(i.id), onSuccess: (_, i) => { announce({ notice: `The invitation for ${i.email} was revoked.` }); refresh() } })
  const resend = useMutation({ mutationFn: (i: Invite) => api.audience.resendInvite(i.id), onSuccess: (r) => { announce({ invite: r }); refresh() } })

  if (!isStaff) return <EmptyState title="You do not have access to this page" description="Only instructors and admins can manage the audience." />

  return (
    <div>
      <PageHeader title="Audience" description="Members of your workspace and pending invitations." actions={<div className="flex flex-wrap gap-2"><Button onClick={() => { announce(); setInviteOpen(true) }}><UserPlus aria-hidden /> Invite people</Button><Button variant="outline" onClick={() => { announce(); setBulkOpen(true) }}><UsersRound aria-hidden /> Invite many</Button></div>} />

      {lastInvite ? <InviteResultBanner result={lastInvite} onResend={() => resend.mutate(lastInvite.invite)} resending={resend.isPending} onDismiss={() => announce()} /> : null}
      {bulkResult ? <BulkInviteResultBanner result={bulkResult} onDismiss={() => announce()} /> : null}
      {notice ? <Notice className="mb-4">{notice}</Notice> : null}
      <FormError error={changeRole.error ?? revoke.error ?? resend.error} />

      <div role="tablist" aria-label="Audience sections" className="mb-4 mt-2 flex gap-2 border-b border-border">
        {([["members", `Members${members.loaded ? ` (${members.total})` : ""}`], ["invites", `Pending invitations${invites.loaded ? ` (${invites.total})` : ""}`]] as const).map(([id, label]) => (
          <button key={id} role="tab" id={`tab-${id}`} aria-selected={tab === id} aria-controls={`panel-${id}`} onClick={() => setTab(id)} className={`border-b-2 px-3 py-2 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${tab === id ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"}`}>{label}</button>
        ))}
      </div>

      {tab === "members" ? (
        <div role="tabpanel" id="panel-members" aria-labelledby="tab-members" className="space-y-4">
          <div className="flex flex-wrap gap-3">
            <div className="relative min-w-48 max-w-sm flex-1">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <label htmlFor="member-search" className="sr-only">Search members</label>
              <input id="member-search" maxLength={100} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by name or email" className="w-full rounded-lg border border-border bg-background py-2 pl-9 pr-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" />
            </div>
            <label htmlFor="role-filter" className="sr-only">Filter by role</label>
            <select id="role-filter" value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)} className="rounded-lg border border-border bg-background px-3 py-2 text-sm">
              <option value="">All roles</option>{ROLES.map((r) => <option key={r} value={r} className="capitalize">{r.toLowerCase()}</option>)}
            </select>
          </div>
          <QueryState query={members.state} isEmpty={members.items.length === 0} empty={<EmptyState icon={<Users className="h-8 w-8" />} title="No members found" description={search || roleFilter ? "Try a different search or filter." : "Invite people to get started."} />}>
            <div aria-busy={members.busy} className={`overflow-x-auto rounded-xl border border-border bg-card ${members.busy ? "opacity-60" : ""}`}>
              <table className="w-full text-left text-sm">
                <caption className="sr-only">Workspace members</caption>
                <thead className="border-b border-border bg-muted/50 text-muted-foreground"><tr><th scope="col" className="px-4 py-3 font-medium">Name</th><th scope="col" className="px-4 py-3 font-medium">Email</th><th scope="col" className="px-4 py-3 font-medium">Role</th><th scope="col" className="px-4 py-3 font-medium">Joined</th><th scope="col" className="px-4 py-3 text-right font-medium">Actions</th></tr></thead>
                <tbody className="divide-y divide-border">
                  {members.items.map((m) => {
                    const self = m.user.id === user?.id
                    return (
                      <tr key={m.id}>
                        <td className="max-w-56 break-words px-4 py-3 font-medium">{m.user.name || "-"}{self ? <span className="ml-2 text-xs text-muted-foreground">(you)</span> : null}</td>
                        <td className="px-4 py-3 text-muted-foreground">{m.user.email}</td>
                        <td className="px-4 py-3">
                          {isAdmin && !self ? (
                            <select aria-label={`Role of ${m.user.email}`} value={m.role} disabled={changeRole.isPending} onChange={(e) => changeRole.mutate({ userId: m.user.id, role: e.target.value })} className="h-9 rounded-md border border-border bg-background px-2 text-xs capitalize">
                              {ROLES.map((r) => <option key={r} value={r}>{r.toLowerCase()}</option>)}
                            </select>
                          ) : <span className="text-xs capitalize">{m.role.toLowerCase()}</span>}
                        </td>
                        <td className="px-4 py-3 text-muted-foreground">{formatDate(m.joinedAt)}</td>
                        <td className="px-4 py-3">
                          <div className="flex justify-end gap-1">
                            {m.role === "STUDENT" ? <button type="button" aria-label={`Reset progress for ${m.user.email}`} title="Reset progress" onClick={() => { announce(); setResetTarget(m) }} className="rounded p-2.5 text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><RotateCcw className="h-4 w-4" aria-hidden /></button> : null}
                            {isAdmin && !self ? <button type="button" aria-label={`Remove ${m.user.email}`} title="Remove member" onClick={() => { remove.reset(); announce(); setRemoveTarget(m) }} className="rounded p-2.5 text-muted-foreground hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><Trash2 className="h-4 w-4" aria-hidden /></button> : null}
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            <Pagination page={members.page} pages={members.pages} total={plural(members.total, "member")} onPage={members.setPage} />
          </QueryState>
        </div>
      ) : (
        <div role="tabpanel" id="panel-invites" aria-labelledby="tab-invites">
          <QueryState query={invites.state} isEmpty={invites.items.length === 0} empty={<EmptyState icon={<Mail className="h-8 w-8" />} title="No pending invitations" description="Invitations you send appear here until they are accepted or expire." />}>
            <ul aria-busy={invites.busy} className={`divide-y divide-border rounded-xl border border-border bg-card ${invites.busy ? "opacity-60" : ""}`}>
              {invites.items.map((i) => (
                <li key={i.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                  <div className="min-w-0"><p className="break-words text-sm font-medium">{i.email}</p><p className="text-xs text-muted-foreground">{i.role.toLowerCase()} - expires {formatDate(i.expiresAt)}</p></div>
                  {/* The API lets instructors manage student invitations only. */}
                  {isAdmin || i.role === "STUDENT" ? (
                    <div className="flex gap-2">
                      <Button variant="outline" size="sm" disabled={resend.isPending} onClick={() => resend.mutate(i)} aria-label={`Resend invitation to ${i.email}`}>Resend</Button>
                      <Button variant="outline" size="sm" disabled={revoke.isPending} onClick={() => revoke.mutate(i)} aria-label={`Revoke invitation for ${i.email}`}>Revoke</Button>
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
            <Pagination page={invites.page} pages={invites.pages} total={plural(invites.total, "invitation")} onPage={invites.setPage} />
          </QueryState>
        </div>
      )}

      <InviteDialog open={inviteOpen} onOpenChange={setInviteOpen} isAdmin={isAdmin} onSent={(r) => { announce({ invite: r }); showInvites(); refresh() }} />
      <BulkInviteDialog open={bulkOpen} onOpenChange={setBulkOpen} onDone={(r) => { announce({ bulk: r }); if (r.queued) showInvites() }} />
      <ConfirmDialog open={removeTarget !== null} onOpenChange={(o) => !o && setRemoveTarget(null)} title="Remove member?" description={`${removeTarget?.user.email ?? ""} will lose access to this workspace.`} confirmLabel="Remove" pending={remove.isPending} error={remove.error} onConfirm={() => removeTarget && remove.mutate(removeTarget)} />
      <ResetProgressDialog key={resetTarget?.id ?? "none"} member={resetTarget} onClose={() => setResetTarget(null)} onReset={() => announce({ notice: "Course progress was reset." })} />
    </div>
  )
}

function InviteResultBanner({ result, onResend, resending, onDismiss }: { result: InviteResult; onResend: () => void; resending: boolean; onDismiss: () => void }) {
  return (
    <div role="status" className={`mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4 text-sm ${result.emailSent ? "border-success/40 bg-success/10" : "border-warning/50 bg-warning/10"}`}>
      <span className="min-w-0 break-words">
        {result.emailSent ? `Invitation emailed to ${result.invite.email}.` : `Invitation for ${result.invite.email} was created but the email was not delivered${result.emailError ? `: ${result.emailError}` : "."}`}
      </span>
      <span className="flex gap-2">
        {!result.emailSent ? <Button size="sm" variant="outline" onClick={onResend} disabled={resending}>Resend email</Button> : null}
        <Button size="sm" variant="ghost" onClick={onDismiss}>Dismiss</Button>
      </span>
    </div>
  )
}

function InviteDialog({ open, onOpenChange, isAdmin, onSent }: { open: boolean; onOpenChange: (o: boolean) => void; isAdmin: boolean; onSent: (r: InviteResult) => void }) {
  const [email, setEmail] = React.useState("")
  const [role, setRole] = React.useState<RoleName>("STUDENT")
  const invite = useMutation({
    mutationFn: () => api.audience.inviteMember(email.trim(), role),
    onSuccess: (r) => { setEmail(""); onOpenChange(false); onSent(r) },
  })
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader><DialogTitle>Invite people</DialogTitle><DialogDescription>They receive an email with a link to join your workspace.</DialogDescription></DialogHeader>
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (email.trim() && !invite.isPending) invite.mutate() }}>
          <Field label="Email address" htmlFor="invite-email"><input id="invite-email" type="email" required autoFocus className={inputClass} value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
          <Field label="Role" htmlFor="invite-role" hint={isAdmin ? undefined : "Instructors can invite students only."}>
            <select id="invite-role" className={`${inputClass} capitalize`} value={role} onChange={(e) => setRole(e.target.value as RoleName)}>
              {(isAdmin ? ROLES : (["STUDENT"] as RoleName[])).map((r) => <option key={r} value={r}>{r.toLowerCase()}</option>)}
            </select>
          </Field>
          <InviteError error={invite.error} />
          <DialogFooter><SubmitButton pending={invite.isPending} pendingLabel="Sending...">Send invitation</SubmitButton></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function ResetProgressDialog({ member, onClose, onReset }: { member: AudienceMember | null; onClose: () => void; onReset: () => void }) {
  const [courseId, setCourseId] = React.useState("")
  const courses = useQuery({ queryKey: ["courses"], queryFn: api.courses.getAll, enabled: member !== null })
  const list = courses.data?.items ?? []
  const reset = useMutation({ mutationFn: () => api.audience.resetStudentProgress(courseId, member!.user.id), onSuccess: () => { onClose(); onReset() } })
  return (
    <Dialog open={member !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>Reset progress</DialogTitle><DialogDescription>Clears {member?.user.name || member?.user.email}&rsquo;s lesson progress in one course.</DialogDescription></DialogHeader>
        <Field label="Course" htmlFor="reset-course">
          <select id="reset-course" className={inputClass} value={courseId} onChange={(e) => setCourseId(e.target.value)}>
            <option value="">Select a course</option>{list.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
          </select>
        </Field>
        <FormError error={reset.error ?? (courses.isError ? courses.error : null)} />
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={reset.isPending}>Cancel</Button>
          <Button variant="destructive" disabled={!courseId || reset.isPending} aria-busy={reset.isPending} onClick={() => reset.mutate()}>Reset progress</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
