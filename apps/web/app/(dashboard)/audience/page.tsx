"use client"

import * as React from "react"
import { Mail, RotateCcw, Search, Trash2, UserPlus, Users } from "lucide-react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { api, toItems, type AudienceMember, type Course, type Invite, type InviteResult, type RoleName } from "@/lib/api"
import { useAuth } from "@/hooks/useAuth"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { ConfirmDialog, EmptyState, Field, FormError, PageHeader, QueryState, SubmitButton, formatDate, inputClass, useRole } from "@/components/page/kit"

const ROLES: RoleName[] = ["STUDENT", "INSTRUCTOR", "ADMIN"]

export default function AudiencePage() {
  const qc = useQueryClient()
  const { user } = useAuth()
  const { isAdmin, isStaff } = useRole()
  const [tab, setTab] = React.useState<"members" | "invites">("members")
  const [search, setSearch] = React.useState("")
  const [roleFilter, setRoleFilter] = React.useState("")
  const deferredSearch = React.useDeferredValue(search.trim())
  const [inviteOpen, setInviteOpen] = React.useState(false)
  const [removeTarget, setRemoveTarget] = React.useState<AudienceMember | null>(null)
  const [resetTarget, setResetTarget] = React.useState<AudienceMember | null>(null)
  const [lastInvite, setLastInvite] = React.useState<InviteResult | null>(null)

  const members = useQuery({ queryKey: ["audience", "members", deferredSearch, roleFilter], queryFn: () => api.audience.getMembers(deferredSearch || undefined, roleFilter || undefined), enabled: isStaff })
  const invites = useQuery({ queryKey: ["audience", "invites"], queryFn: api.audience.getPendingInvites, enabled: isStaff })
  const memberList = toItems(members.data)
  const inviteList = toItems(invites.data)

  const refresh = () => { void qc.invalidateQueries({ queryKey: ["audience"] }) }
  const changeRole = useMutation({ mutationFn: (v: { userId: string; role: string }) => api.audience.updateMemberRole(v.userId, v.role), onSuccess: refresh })
  const remove = useMutation({ mutationFn: (m: AudienceMember) => api.audience.removeMember(m.user.id), onSuccess: () => { setRemoveTarget(null); refresh() } })
  const revoke = useMutation({ mutationFn: (i: Invite) => api.audience.revokeInvite(i.id), onSuccess: refresh })
  const resend = useMutation({ mutationFn: (i: Invite) => api.audience.resendInvite(i.id), onSuccess: (r) => { setLastInvite(r); refresh() } })

  if (!isStaff) return <EmptyState title="You do not have access to this page" description="Only instructors and admins can manage the audience." />

  return (
    <div>
      <PageHeader title="Audience" description="Members of your workspace and pending invitations." actions={<Button onClick={() => { setLastInvite(null); setInviteOpen(true) }}><UserPlus aria-hidden /> Invite people</Button>} />

      {lastInvite ? <InviteResultBanner result={lastInvite} onResend={() => resend.mutate(lastInvite.invite)} resending={resend.isPending} onDismiss={() => setLastInvite(null)} /> : null}
      <FormError error={changeRole.error ?? revoke.error ?? resend.error} />

      <div role="tablist" aria-label="Audience sections" className="mb-4 mt-2 flex gap-2 border-b border-border">
        {([["members", `Members${members.data ? ` (${members.data.total ?? memberList.length})` : ""}`], ["invites", `Pending invitations${invites.data ? ` (${inviteList.length})` : ""}`]] as const).map(([id, label]) => (
          <button key={id} role="tab" id={`tab-${id}`} aria-selected={tab === id} aria-controls={`panel-${id}`} onClick={() => setTab(id)} className={`border-b-2 px-3 py-2 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${tab === id ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground"}`}>{label}</button>
        ))}
      </div>

      {tab === "members" ? (
        <div role="tabpanel" id="panel-members" aria-labelledby="tab-members" className="space-y-4">
          <div className="flex flex-wrap gap-3">
            <div className="relative max-w-sm flex-1">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <label htmlFor="member-search" className="sr-only">Search members</label>
              <input id="member-search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by name or email" className="w-full rounded-lg border border-border bg-background py-2 pl-9 pr-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" />
            </div>
            <label htmlFor="role-filter" className="sr-only">Filter by role</label>
            <select id="role-filter" value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)} className="rounded-lg border border-border bg-background px-3 py-2 text-sm">
              <option value="">All roles</option>{ROLES.map((r) => <option key={r} value={r}>{r.toLowerCase()}</option>)}
            </select>
          </div>
          <QueryState query={members} isEmpty={memberList.length === 0} empty={<EmptyState icon={<Users className="h-8 w-8" />} title="No members found" description={search || roleFilter ? "Try a different search or filter." : "Invite people to get started."} />}>
            <div className="overflow-x-auto rounded-xl border border-border bg-card">
              <table className="w-full text-left text-sm">
                <caption className="sr-only">Workspace members</caption>
                <thead className="border-b border-border bg-muted/50 text-muted-foreground"><tr><th scope="col" className="px-4 py-3 font-medium">Name</th><th scope="col" className="px-4 py-3 font-medium">Email</th><th scope="col" className="px-4 py-3 font-medium">Role</th><th scope="col" className="px-4 py-3 font-medium">Joined</th><th scope="col" className="px-4 py-3 text-right font-medium">Actions</th></tr></thead>
                <tbody className="divide-y divide-border">
                  {memberList.map((m) => {
                    const self = m.user.id === user?.id
                    return (
                      <tr key={m.id}>
                        <td className="px-4 py-3 font-medium">{m.user.name || "-"}{self ? <span className="ml-2 text-xs text-muted-foreground">(you)</span> : null}</td>
                        <td className="px-4 py-3 text-muted-foreground">{m.user.email}</td>
                        <td className="px-4 py-3">
                          {isAdmin && !self ? (
                            <select aria-label={`Role of ${m.user.email}`} value={m.role} disabled={changeRole.isPending} onChange={(e) => changeRole.mutate({ userId: m.user.id, role: e.target.value })} className="rounded-md border border-border bg-background px-2 py-1 text-xs">
                              {ROLES.map((r) => <option key={r} value={r}>{r.toLowerCase()}</option>)}
                            </select>
                          ) : <span className="text-xs capitalize">{m.role.toLowerCase()}</span>}
                        </td>
                        <td className="px-4 py-3 text-muted-foreground">{formatDate(m.joinedAt)}</td>
                        <td className="px-4 py-3">
                          <div className="flex justify-end gap-1">
                            {m.role === "STUDENT" ? <button type="button" aria-label={`Reset progress for ${m.user.email}`} title="Reset progress" onClick={() => setResetTarget(m)} className="rounded p-1.5 text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><RotateCcw className="h-4 w-4" aria-hidden /></button> : null}
                            {isAdmin && !self ? <button type="button" aria-label={`Remove ${m.user.email}`} title="Remove member" onClick={() => setRemoveTarget(m)} className="rounded p-1.5 text-muted-foreground hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><Trash2 className="h-4 w-4" aria-hidden /></button> : null}
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </QueryState>
        </div>
      ) : (
        <div role="tabpanel" id="panel-invites" aria-labelledby="tab-invites">
          <QueryState query={invites} isEmpty={inviteList.length === 0} empty={<EmptyState icon={<Mail className="h-8 w-8" />} title="No pending invitations" description="Invitations you send appear here until they are accepted or expire." />}>
            <ul className="divide-y divide-border rounded-xl border border-border bg-card">
              {inviteList.map((i) => (
                <li key={i.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                  <div><p className="text-sm font-medium">{i.email}</p><p className="text-xs text-muted-foreground">{i.role.toLowerCase()} - expires {formatDate(i.expiresAt)}</p></div>
                  <div className="flex gap-2">
                    <Button variant="outline" size="sm" disabled={resend.isPending} onClick={() => resend.mutate(i)}>Resend</Button>
                    <Button variant="outline" size="sm" disabled={revoke.isPending} onClick={() => revoke.mutate(i)} aria-label={`Revoke invitation for ${i.email}`}>Revoke</Button>
                  </div>
                </li>
              ))}
            </ul>
          </QueryState>
        </div>
      )}

      <InviteDialog open={inviteOpen} onOpenChange={setInviteOpen} isAdmin={isAdmin} onSent={(r) => { setLastInvite(r); setTab("invites"); refresh() }} />
      <ConfirmDialog open={removeTarget !== null} onOpenChange={(o) => !o && setRemoveTarget(null)} title="Remove member?" description={`${removeTarget?.user.email ?? ""} will lose access to this workspace.`} confirmLabel="Remove" pending={remove.isPending} error={remove.error} onConfirm={() => removeTarget && remove.mutate(removeTarget)} />
      <ResetProgressDialog member={resetTarget} onClose={() => setResetTarget(null)} />
    </div>
  )
}

function InviteResultBanner({ result, onResend, resending, onDismiss }: { result: InviteResult; onResend: () => void; resending: boolean; onDismiss: () => void }) {
  return (
    <div role="status" className={`mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4 text-sm ${result.emailSent ? "border-green-500/30 bg-green-500/10" : "border-amber-500/40 bg-amber-500/10"}`}>
      <span>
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
            <select id="invite-role" className={inputClass} value={role} onChange={(e) => setRole(e.target.value as RoleName)}>
              {(isAdmin ? ROLES : (["STUDENT"] as RoleName[])).map((r) => <option key={r} value={r}>{r.toLowerCase()}</option>)}
            </select>
          </Field>
          <FormError error={invite.error} />
          <DialogFooter><SubmitButton pending={invite.isPending} pendingLabel="Sending...">Send invitation</SubmitButton></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function ResetProgressDialog({ member, onClose }: { member: AudienceMember | null; onClose: () => void }) {
  const [courseId, setCourseId] = React.useState("")
  const courses = useQuery({ queryKey: ["courses"], queryFn: api.courses.getAll, enabled: member !== null })
  const list = toItems<Course>(courses.data)
  const reset = useMutation({ mutationFn: () => api.audience.resetStudentProgress(courseId, member!.user.id), onSuccess: () => { setCourseId(""); onClose() } })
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
          <Button variant="destructive" disabled={!courseId || reset.isPending} onClick={() => reset.mutate()}>Reset progress</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
