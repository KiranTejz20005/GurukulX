"use client"

import * as React from "react"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { useAuth } from "@/providers/AuthProvider"
import { errorMessage } from "@/lib/http"
import { passwordValid } from "@/lib/password"
import { Field, FormAlert, PasswordRules, SubmitButton } from "../_components/fields"

export function AcceptInviteForm() {
  const router = useRouter()
  const token = useSearchParams().get("token")
  const { acceptInvite } = useAuth()
  const [name, setName] = React.useState("")
  const [password, setPassword] = React.useState("")
  const [errors, setErrors] = React.useState<{ password?: string }>({})
  const [error, setError] = React.useState<string | null>(null)
  const [loading, setLoading] = React.useState(false)

  if (!token) {
    return (
      <div className="bg-card border border-border shadow-lg rounded-2xl p-8 text-center">
        <h1 className="text-xl font-bold text-foreground mb-2">Invalid invitation link</h1>
        <p className="text-sm text-muted-foreground mb-4">This link is missing its token. Ask for a new invitation.</p>
        <Link href="/login" className="text-primary hover:underline font-medium text-sm">Go to sign in</Link>
      </div>
    )
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    // Existing users keep their password; the API only enforces strength for new accounts,
    // so we validate strength client-side as guidance but let the server decide.
    if (!password) return setErrors({ password: "Enter a password." })
    setErrors({})
    setLoading(true)
    try {
      await acceptInvite({ token, password, ...(name.trim() ? { name: name.trim() } : {}) })
      router.replace("/dashboard")
    } catch (err) {
      setError(errorMessage(err, "This invitation is invalid or has expired."))
      setLoading(false)
    }
  }

  return (
    <div className="bg-card border border-border shadow-lg rounded-2xl p-8">
      <div className="text-center mb-8">
        <h1 className="text-2xl font-bold text-foreground">Join your workspace</h1>
        <p className="text-sm text-muted-foreground mt-2">New to GurukulX? Choose a name and a password. Already have an account with the invited email? Enter its password.</p>
      </div>
      <form onSubmit={submit} noValidate className="space-y-4">
        <FormAlert message={error} />
        <Field label="Full name (new accounts)" autoComplete="name" autoFocus maxLength={100} value={name} onChange={(e) => setName(e.target.value)} />
        <Field label="Password" type="password" autoComplete="new-password" maxLength={128} value={password} onChange={(e) => setPassword(e.target.value)} error={errors.password} hint={passwordValid(password) || !password ? undefined : <><p>For a new account:</p><PasswordRules value={password} /></>} />
        <SubmitButton loading={loading}>Accept invitation</SubmitButton>
      </form>
      <div className="mt-6 text-center text-sm text-muted-foreground">
        <Link href="/forgot-password" className="text-primary hover:underline font-medium">Forgot the password of your account?</Link>
      </div>
    </div>
  )
}
