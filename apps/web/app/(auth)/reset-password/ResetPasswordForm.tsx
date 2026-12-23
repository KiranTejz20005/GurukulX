"use client"

import * as React from "react"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import axios from "axios"
import { authHttp, errorMessage } from "@/lib/http"
import { passwordValid } from "@/lib/password"
import { clearSession } from "@/lib/session"
import { Field, FormAlert, PasswordRules, SubmitButton } from "../_components/fields"

export function ResetPasswordForm() {
  const router = useRouter()
  const token = useSearchParams().get("token")
  const [password, setPassword] = React.useState("")
  const [confirm, setConfirm] = React.useState("")
  const [errors, setErrors] = React.useState<{ password?: string; confirm?: string }>({})
  const [error, setError] = React.useState<string | null>(null)
  const [loading, setLoading] = React.useState(false)
  const [linkRejected, setLinkRejected] = React.useState(false)
  const [done, setDone] = React.useState(false)

  React.useEffect(() => {
    if (!done) return
    const timer = window.setTimeout(() => router.replace("/login"), 1500)
    return () => window.clearTimeout(timer)
  }, [done, router])

  if (!token) {
    return (
      <div className="bg-card border border-border shadow-lg rounded-2xl p-8 text-center">
        <h1 className="text-xl font-bold text-foreground mb-2">Invalid reset link</h1>
        <p className="text-sm text-muted-foreground mb-4">This link is missing its token. Request a new one.</p>
        <Link href="/forgot-password" className="text-primary hover:underline font-medium text-sm">Request a new link</Link>
      </div>
    )
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    const errs: typeof errors = {}
    if (!passwordValid(password)) errs.password = "Password does not meet the requirements."
    if (confirm !== password) errs.confirm = "Passwords do not match."
    setErrors(errs)
    setError(null)
    if (errs.password || errs.confirm) return
    setLoading(true)
    try {
      await authHttp.post("/auth/reset-password", { token, newPassword: password })
      // The reset ended every session, this browser's included.
      clearSession()
      setDone(true)
    } catch (err) {
      setError(errorMessage(err, "This reset link is invalid or has expired."))
      setLinkRejected(axios.isAxiosError(err) && err.response?.status === 400)
      setLoading(false)
    }
  }

  return (
    <div className="bg-card border border-border shadow-lg rounded-2xl p-8">
      <div className="text-center mb-8">
        <h1 className="text-2xl font-bold text-foreground">Choose a new password</h1>
      </div>
      {done ? (
        <p role="status" className="text-center text-sm text-foreground">
          Password updated. Redirecting to sign in...
        </p>
      ) : (
        <form onSubmit={submit} noValidate className="space-y-4">
          <FormAlert message={error} />
          {linkRejected ? (
            <Link href="/forgot-password" className="block text-sm text-primary hover:underline font-medium">Request a new link</Link>
          ) : null}
          <Field label="New password" type="password" autoComplete="new-password" autoFocus value={password} onChange={(e) => setPassword(e.target.value)} error={errors.password} hint={<PasswordRules value={password} />} />
          <Field label="Confirm password" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} error={errors.confirm} />
          <SubmitButton loading={loading}>Update password</SubmitButton>
        </form>
      )}
      <div className="mt-6 text-center text-sm text-muted-foreground">
        <Link href="/login" className="text-primary hover:underline font-medium">Back to login</Link>
      </div>
    </div>
  )
}
