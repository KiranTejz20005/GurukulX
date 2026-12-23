"use client"

import * as React from "react"
import { BadgeCheck, MailWarning, MonitorSmartphone } from "lucide-react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { api, type Account, type AccountSession } from "@/lib/api"
import { passwordValid } from "@/lib/password"
import { useAuth } from "@/providers/AuthProvider"
import { Button } from "@/components/ui/button"
import {
  ConfirmDialog,
  Field,
  FormError,
  ListSkeleton,
  PageHeader,
  QueryState,
  SubmitButton,
  inputClass,
} from "@/components/page/kit"
import { Field as PasswordField, PasswordRules } from "@/app/(auth)/_components/fields"
import { useResendVerification } from "@/components/layout/useResendVerification"
import { describeDevice } from "./device"

function Section({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) {
  const id = React.useId()
  return (
    <section aria-labelledby={id} className="rounded-xl border border-border bg-card p-4 sm:p-6">
      <h2 id={id} className="font-semibold">{title}</h2>
      {description ? <p className="mt-1 text-sm text-muted-foreground">{description}</p> : null}
      <div className="mt-4">{children}</div>
    </section>
  )
}

function Saved({ children }: { children: React.ReactNode }) {
  return <p role="status" className="text-sm text-foreground">{children}</p>
}

export default function AccountPage() {
  const account = useQuery({ queryKey: ["account"], queryFn: api.account.get })
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <PageHeader title="Your account" description="These settings apply to you in every workspace." />
      <QueryState query={account} skeleton={<ListSkeleton rows={3} label="Loading your account" />}>
        {account.data ? (
          <>
            <NameSection key={account.data.id} account={account.data} />
            <EmailSection account={account.data} />
          </>
        ) : null}
      </QueryState>
      <PasswordSection email={account.data?.email} />
      <SessionsSection />
    </div>
  )
}

function NameSection({ account }: { account: Account }) {
  const qc = useQueryClient()
  const { updateSession } = useAuth()
  const [name, setName] = React.useState(account.name ?? "")
  const trimmed = name.trim()
  const save = useMutation({
    mutationFn: () => api.account.update({ name: trimmed }),
    onSuccess: (updated) => {
      qc.setQueryData(["account"], updated)
      updateSession({ user: { name: updated.name } })
      setName(updated.name ?? "")
      void qc.invalidateQueries({ queryKey: ["setup-progress"] })
    },
  })
  const changed = trimmed !== (account.name ?? "")
  return (
    <Section title="Name">
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault()
          if (trimmed && changed && !save.isPending) save.mutate()
        }}
      >
        <Field label="Full name" htmlFor="account-name" hint="Shown to other members and printed on your certificates.">
          <input
            id="account-name"
            className={`${inputClass} h-10`}
            autoComplete="name"
            required
            maxLength={100}
            value={name}
            onChange={(e) => {
              setName(e.target.value)
              save.reset()
            }}
          />
        </Field>
        <FormError error={save.error} />
        {save.isSuccess ? <Saved>Name saved.</Saved> : null}
        <SubmitButton pending={save.isPending} pendingLabel="Saving..." disabled={!trimmed || !changed}>Save name</SubmitButton>
      </form>
    </Section>
  )
}

function EmailSection({ account }: { account: Account }) {
  const qc = useQueryClient()
  const hintId = React.useId()
  const resend = useResendVerification()
  const toggle = useMutation({
    mutationFn: (emailNotifications: boolean) => api.account.update({ emailNotifications }),
    onSuccess: (updated) => qc.setQueryData(["account"], updated),
  })
  const on = toggle.isPending ? toggle.variables : account.emailNotifications
  return (
    <Section title="Email">
      <p className="break-all text-sm font-medium">{account.email}</p>
      {account.emailVerified ? (
        <p className="mt-1 flex items-center gap-1.5 text-sm text-muted-foreground"><BadgeCheck className="h-4 w-4 text-success" aria-hidden /> Confirmed</p>
      ) : (
        <div className="mt-1 space-y-3">
          <p className="flex items-center gap-1.5 text-sm text-muted-foreground"><MailWarning className="h-4 w-4 text-warning" aria-hidden /> Not confirmed yet</p>
          <FormError error={resend.error} />
          {resend.isSuccess ? (
            <Saved>A new confirmation email is on its way.</Saved>
          ) : (
            <Button variant="outline" onClick={() => resend.mutate()} disabled={resend.isPending} aria-busy={resend.isPending}>
              {resend.isPending ? "Sending..." : "Resend confirmation"}
            </Button>
          )}
        </div>
      )}
      <div className="mt-5 space-y-2 border-t border-border pt-4">
        <label className="flex min-h-10 cursor-pointer items-center justify-between gap-4 text-sm font-medium">
          Email me about my courses
          <input
            type="checkbox"
            role="switch"
            aria-describedby={hintId}
            className="peer sr-only"
            checked={on}
            disabled={toggle.isPending}
            onChange={(e) => toggle.mutate(e.target.checked)}
          />
          <span
            aria-hidden
            className="relative h-6 w-11 shrink-0 rounded-full border border-muted-foreground bg-muted after:absolute after:left-0.5 after:top-0.5 after:h-[18px] after:w-[18px] after:rounded-full after:bg-foreground peer-checked:border-primary peer-checked:bg-primary peer-checked:after:translate-x-5 peer-checked:after:bg-primary-foreground peer-focus-visible:ring-2 peer-focus-visible:ring-ring peer-focus-visible:ring-offset-2 peer-focus-visible:ring-offset-background peer-disabled:opacity-60"
          />
        </label>
        <p id={hintId} className="text-sm text-muted-foreground">
          When someone enrolls you, grades your work, or you earn a certificate. Emails about your account and invitations are always sent.
        </p>
        <FormError error={toggle.error} />
        {toggle.isSuccess ? <Saved>{account.emailNotifications ? "Course emails are on." : "Course emails are off."}</Saved> : null}
      </div>
    </Section>
  )
}

function PasswordSection({ email }: { email?: string }) {
  const qc = useQueryClient()
  const [current, setCurrent] = React.useState("")
  const [next, setNext] = React.useState("")
  const [confirm, setConfirm] = React.useState("")
  const [errors, setErrors] = React.useState<{ current?: string; next?: string; confirm?: string }>({})
  const change = useMutation({
    mutationFn: () => api.account.changePassword({ currentPassword: current, newPassword: next }),
    onSuccess: () => {
      setCurrent("")
      setNext("")
      setConfirm("")
      void qc.invalidateQueries({ queryKey: ["account", "sessions"] })
    },
  })
  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    if (change.isPending) return
    const errs: typeof errors = {}
    if (!current) errs.current = "Enter your current password."
    if (!passwordValid(next)) errs.next = "The new password does not meet the requirements."
    if (confirm !== next) errs.confirm = "Passwords do not match."
    setErrors(errs)
    if (!errs.current && !errs.next && !errs.confirm) change.mutate()
  }
  const edit = (set: (v: string) => void) => (e: React.ChangeEvent<HTMLInputElement>) => {
    set(e.target.value)
    if (change.isSuccess) change.reset()
  }
  return (
    <Section title="Password" description="Changing it signs you out everywhere except here.">
      <form className="space-y-4" noValidate onSubmit={submit}>
        {/* Tells password managers which account this is. */}
        <input type="text" name="username" autoComplete="username" value={email ?? ""} readOnly hidden />
        <PasswordField label="Current password" type="password" autoComplete="current-password" maxLength={128} value={current} onChange={edit(setCurrent)} error={errors.current} />
        <PasswordField label="New password" type="password" autoComplete="new-password" maxLength={128} value={next} onChange={edit(setNext)} error={errors.next} hint={<PasswordRules value={next} />} />
        <PasswordField label="Confirm new password" type="password" autoComplete="new-password" maxLength={128} value={confirm} onChange={edit(setConfirm)} error={errors.confirm} />
        <FormError error={change.error} />
        {change.isSuccess ? <Saved>Password changed. Your other sessions were signed out.</Saved> : null}
        <SubmitButton pending={change.isPending} pendingLabel="Changing...">Change password</SubmitButton>
      </form>
    </Section>
  )
}

const dateTime = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })

function SessionsSection() {
  const qc = useQueryClient()
  const sessions = useQuery({ queryKey: ["account", "sessions"], queryFn: api.account.getSessions })
  const [target, setTarget] = React.useState<AccountSession | "others" | null>(null)
  const signOut = useMutation({
    mutationFn: async (t: AccountSession | "others") => {
      if (t === "others") return (await api.account.revokeOtherSessions()).revoked
      await api.account.revokeSession(t.id)
      return 1
    },
    onSuccess: () => setTarget(null),
    // Also after a failure: the session may have ended in the meantime.
    onSettled: () => qc.invalidateQueries({ queryKey: ["account", "sessions"] }),
  })
  const list = [...(sessions.data ?? [])].sort((a, b) => Number(b.current) - Number(a.current))
  const hasOthers = list.some((s) => s.current) && list.some((s) => !s.current)
  const ask = (t: AccountSession | "others") => {
    signOut.reset()
    setTarget(t)
  }

  return (
    <Section title="Where you are signed in" description="After you sign a device out, it can take up to 15 minutes to lose access.">
      <QueryState
        query={sessions}
        skeleton={<ListSkeleton rows={2} label="Loading sessions" />}
        isEmpty={list.length === 0}
        empty={<p className="text-sm text-muted-foreground">No active sessions were found.</p>}
      >
        <ul aria-label="Sessions" className="divide-y divide-border">
          {list.map((s) => {
            const device = describeDevice(s.userAgent)
            return (
              <li key={s.id} className="flex flex-wrap items-center gap-3 py-3">
                <MonitorSmartphone className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden />
                <div className="min-w-0 flex-1 basis-48">
                  <p className="text-sm font-medium">
                    {device}
                    {s.current ? <span className="ml-2 inline-block rounded-full border border-border bg-muted px-2 py-0.5 text-xs">This device</span> : null}
                  </p>
                  <p className="text-xs text-muted-foreground">Last active {dateTime(s.lastActiveAt)}</p>
                  <p className="text-xs text-muted-foreground">Signed in {dateTime(s.signedInAt)}</p>
                </div>
                {s.current ? null : (
                  <Button variant="outline" onClick={() => ask(s)} aria-label={`Sign out ${device}, last active ${dateTime(s.lastActiveAt)}`}>Sign out</Button>
                )}
              </li>
            )
          })}
        </ul>
        {hasOthers ? <Button variant="outline" className="mt-3 w-full sm:w-auto" onClick={() => ask("others")}>Sign out all other sessions</Button> : null}
      </QueryState>
      {signOut.isSuccess ? <Saved>{signOut.data === 1 ? "1 session was signed out." : `${signOut.data} sessions were signed out.`}</Saved> : null}
      <ConfirmDialog
        open={target !== null}
        onOpenChange={(o) => { if (!o && !signOut.isPending) setTarget(null) }}
        title={target === "others" ? "Sign out all other sessions?" : `Sign out ${target ? describeDevice(target.userAgent) : "this session"}?`}
        description="Signing in there again needs your email and password."
        confirmLabel="Sign out"
        pending={signOut.isPending}
        error={signOut.error}
        onConfirm={() => { if (target && !signOut.isPending) signOut.mutate(target) }}
      />
    </Section>
  )
}
