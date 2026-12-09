"use client"

import * as React from "react"
import Link from "next/link"
import { CheckCircle2 } from "lucide-react"
import { authHttp, errorMessage } from "@/lib/http"
import { Field, FormAlert, SubmitButton } from "../_components/fields"

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export default function ForgotPasswordPage() {
  const [loading, setLoading] = React.useState(false)
  const [email, setEmail] = React.useState("")
  const [fieldError, setFieldError] = React.useState<string | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [submitted, setSubmitted] = React.useState(false)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    if (!EMAIL_RE.test(email.trim())) return setFieldError("Enter a valid email address.")
    setFieldError(null)
    setLoading(true)
    try {
      await authHttp.post("/auth/forgot-password", { email: email.trim() })
      setSubmitted(true)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="bg-card border border-border shadow-lg rounded-2xl p-8">
      {!submitted ? (
        <>
          <div className="text-center mb-8">
            <h1 className="text-2xl font-bold text-foreground">Reset password</h1>
            <p className="text-sm text-muted-foreground mt-2">Enter your email and we&apos;ll send you a recovery link</p>
          </div>
          <form onSubmit={submit} noValidate className="space-y-4">
            <FormAlert message={error} />
            <Field label="Email" type="email" autoComplete="email" autoFocus value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@domain.com" error={fieldError} />
            <SubmitButton loading={loading}>Send recovery link</SubmitButton>
          </form>
        </>
      ) : (
        <div className="text-center py-4" role="status">
          <div className="w-12 h-12 bg-green-500/10 text-green-500 rounded-full flex items-center justify-center mx-auto mb-4">
            <CheckCircle2 className="w-6 h-6" aria-hidden />
          </div>
          <h2 className="text-xl font-bold text-foreground mb-2">Check your email</h2>
          <p className="text-sm text-muted-foreground">
            If an account exists for <strong>{email}</strong>, a password reset link is on its way.
          </p>
        </div>
      )}
      <div className="mt-6 text-center text-sm text-muted-foreground">
        Remember your password?{" "}
        <Link href="/login" className="text-primary hover:underline font-medium">
          Back to login
        </Link>
      </div>
    </div>
  )
}
