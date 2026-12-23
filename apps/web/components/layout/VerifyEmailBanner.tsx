"use client"

import * as React from "react"
import { useQuery } from "@tanstack/react-query"
import { Loader2, MailWarning, X } from "lucide-react"
import { api } from "@/lib/api"
import { errorMessage } from "@/lib/http"
import { useAuth } from "@/providers/AuthProvider"
import { Button } from "@/components/ui/button"
import { useResendVerification } from "@/components/layout/useResendVerification"

const dismissKey = (userId: string) => `gurukulx-verify-dismissed-${userId}`

function wasDismissed(userId: string): boolean {
  try {
    return sessionStorage.getItem(dismissKey(userId)) === "1"
  } catch {
    return false
  }
}

/** Reminder for people who have not confirmed their email. Nothing is blocked; it can be dismissed. */
export function VerifyEmailBanner() {
  const { user } = useAuth()
  // `undefined` means the API did not say, so there is nothing to claim.
  if (!user || user.emailVerified !== false) return null
  return <Banner key={user.id} userId={user.id} email={user.email} />
}

function Banner({ userId, email }: { userId: string; email: string }) {
  const { updateSession } = useAuth()
  const [dismissed, setDismissed] = React.useState(() => wasDismissed(userId))
  const resend = useResendVerification()

  // The link usually opens in another tab, so look again when the person comes back to this one.
  const account = useQuery({
    queryKey: ["account"],
    queryFn: api.account.get,
    enabled: !dismissed,
    refetchOnWindowFocus: "always",
  })
  const verified = account.data?.emailVerified === true
  React.useEffect(() => {
    if (verified) updateSession({ user: { emailVerified: true } })
  }, [verified, updateSession])

  if (dismissed || verified) return null
  const dismiss = () => {
    setDismissed(true)
    try {
      sessionStorage.setItem(dismissKey(userId), "1")
    } catch {
      /* storage unavailable: dismissed until the next page load */
    }
  }
  return (
    <section aria-label="Email confirmation" className="flex items-start gap-3 border-b border-warning/40 bg-warning/10 px-4 py-2 text-sm">
      <MailWarning className="mt-2.5 h-4 w-4 shrink-0" aria-hidden />
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
        <p className="min-w-0 break-words py-2">
          Please confirm your email address <strong className="break-all">{email}</strong>. Use the link in the email we sent you.
        </p>
        {resend.isSuccess ? null : (
          <Button variant="outline" size="sm" onClick={() => resend.mutate()} disabled={resend.isPending} aria-busy={resend.isPending}>
            {resend.isPending ? <Loader2 className="animate-spin" aria-hidden /> : null}
            Send the email again
          </Button>
        )}
        {resend.isSuccess ? <p role="status">A new confirmation email is on its way.</p> : null}
        {resend.isError ? <p role="alert">{errorMessage(resend.error)}</p> : null}
      </div>
      <button
        type="button"
        onClick={dismiss}
        aria-label="Dismiss email reminder"
        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md hover:bg-warning/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <X className="h-4 w-4" aria-hidden />
      </button>
    </section>
  )
}
