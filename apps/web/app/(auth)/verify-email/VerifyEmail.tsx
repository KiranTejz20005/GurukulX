"use client"

import * as React from "react"
import axios from "axios"
import Link from "next/link"
import { useSearchParams } from "next/navigation"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { CheckCircle2, Loader2, MailX, TriangleAlert } from "lucide-react"
import { api } from "@/lib/api"
import { errorMessage } from "@/lib/http"
import { useAuth } from "@/providers/AuthProvider"
import { useResendVerification } from "@/components/layout/useResendVerification"

const buttonClass =
  "inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"

function Card({ icon, title, children }: { icon: React.ReactNode; title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-border bg-card p-6 text-center shadow-lg sm:p-8">
      <div className="mb-3 flex justify-center" aria-hidden>{icon}</div>
      <h1 className="text-xl font-bold text-foreground">{title}</h1>
      <div className="mt-3 space-y-4 text-sm text-muted-foreground">{children}</div>
    </div>
  )
}

export function VerifyEmail() {
  const token = useSearchParams().get("token")
  const qc = useQueryClient()
  const { status, updateSession } = useAuth()

  // A query rather than an effect: however often the page mounts, the same token is sent once.
  const check = useQuery({
    queryKey: ["verify-email", token],
    queryFn: () => api.account.verifyEmail(token ?? ""),
    enabled: !!token,
    retry: false,
    retryOnMount: false,
    staleTime: Infinity,
    refetchOnReconnect: false,
  })

  // The link may belong to a different account than the one signed in here, so ask instead of assuming.
  const signedIn = status === "authenticated"
  const verified = check.isSuccess
  React.useEffect(() => {
    if (!verified || !signedIn) return
    let current = true
    api.account.get().then(
      (account) => {
        if (!current) return
        qc.setQueryData(["account"], account)
        updateSession({ user: { emailVerified: account.emailVerified } })
      },
      () => { /* the reminder in the dashboard corrects itself later */ },
    )
    return () => { current = false }
  }, [verified, signedIn, qc, updateSession])

  if (verified) {
    return (
      <Card icon={<CheckCircle2 className="h-8 w-8 text-success" />} title="Email confirmed">
        <p role="status">Your email address is confirmed.</p>
        {status === "loading" ? null : (
          <Link href={signedIn ? "/dashboard" : "/login"} className={buttonClass}>{signedIn ? "Continue" : "Sign in"}</Link>
        )}
      </Card>
    )
  }

  const rejected = axios.isAxiosError(check.error) && check.error.response?.status === 400
  if (!token || rejected) return <BadLink />

  if (check.isError && !check.isFetching) {
    return (
      <Card icon={<TriangleAlert className="h-8 w-8 text-warning" />} title="We could not check this link">
        <p role="alert">{errorMessage(check.error)}</p>
        <button type="button" className={buttonClass} onClick={() => void check.refetch()}>Try again</button>
      </Card>
    )
  }

  return (
    <Card icon={<Loader2 className="h-8 w-8 animate-spin" />} title="Confirming your email">
      <p role="status">This takes a moment.</p>
    </Card>
  )
}

function BadLink() {
  const { status, user } = useAuth()
  const resend = useResendVerification()
  const icon = <MailX className="h-8 w-8" />

  if (user?.emailVerified) {
    return (
      <Card icon={icon} title="This link no longer works">
        <p role="status">You do not need it: <strong className="break-all text-foreground">{user.email}</strong> is already confirmed.</p>
        <Link href="/dashboard" className={buttonClass}>Continue</Link>
      </Card>
    )
  }
  return (
    <Card icon={icon} title="This link does not work">
      <p role="alert">It is incomplete or has expired.</p>
      {status === "loading" ? null : user ? (
        resend.isSuccess ? (
          <p role="status">A new confirmation email to <strong className="break-all text-foreground">{user.email}</strong> is on its way.</p>
        ) : (
          <>
            {resend.isError ? <p role="alert" className="text-foreground">{errorMessage(resend.error)}</p> : null}
            <button type="button" className={buttonClass} disabled={resend.isPending} aria-busy={resend.isPending} onClick={() => resend.mutate()}>
              {resend.isPending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
              Send a new link
            </button>
          </>
        )
      ) : (
        <>
          <p>Sign in to get a new link.</p>
          <Link href="/login?next=/account" className={buttonClass}>Sign in</Link>
        </>
      )}
    </Card>
  )
}
