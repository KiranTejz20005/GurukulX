"use client"

import * as React from "react"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { useAuth } from "@/providers/AuthProvider"
import { errorMessage } from "@/lib/http"
import { internalPath } from "@/components/layout/internal-link"
import { Field, FormAlert, SubmitButton } from "../_components/fields"

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export function LoginForm() {
  const router = useRouter()
  const params = useSearchParams()
  const { login, switchWorkspace, workspaceId: activeId, status } = useAuth()
  const next = internalPath(params.get("next")) ?? "/dashboard"
  const reason = params.get("reason")
  const expired = reason === "expired"

  const [email, setEmail] = React.useState("")
  const [password, setPassword] = React.useState("")
  const [choices, setChoices] = React.useState<{ workspaceId: string; name: string; role: string }[] | null>(null)
  const [fieldErrors, setFieldErrors] = React.useState<{ email?: string; password?: string }>({})
  const [error, setError] = React.useState<string | null>(null)
  const [loading, setLoading] = React.useState(false)
  const emailRef = React.useRef<HTMLInputElement>(null)
  const passwordRef = React.useRef<HTMLInputElement>(null)

  // Already signed in (visited /login while authenticated): skip the form. Not while a submit is in
  // flight or the workspace chooser is showing, otherwise the user never gets to choose.
  React.useEffect(() => {
    if (status === "authenticated" && !loading && !choices) router.replace(next)
  }, [status, loading, choices, next, router])

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    const errs: typeof fieldErrors = {}
    if (!EMAIL_RE.test(email.trim())) errs.email = "Enter a valid email address."
    if (!password) errs.password = "Enter your password."
    setFieldErrors(errs)
    setError(null)
    if (errs.email) return emailRef.current?.focus()
    if (errs.password) return passwordRef.current?.focus()

    setLoading(true)
    try {
      const s = await login({ email: email.trim(), password })
      // Several workspaces and the user has not chosen: let them pick before continuing.
      if (s.workspaces.length > 1) {
        setChoices(s.workspaces)
        setLoading(false)
        return
      }
      router.replace(next)
    } catch (err) {
      setError(errorMessage(err, "Could not sign in. Check your email and password."))
      setLoading(false)
    }
  }

  const choose = async (id: string) => {
    setLoading(true)
    setError(null)
    try {
      // Already signed in to one of them: move this session instead of starting a second one.
      if (id !== activeId) await switchWorkspace(id)
      router.replace(next)
    } catch (err) {
      setError(errorMessage(err))
      setLoading(false)
    }
  }

  if (choices) {
    return (
      <div className="bg-card border border-border shadow-lg rounded-2xl p-8">
        <h1 className="text-2xl font-bold text-foreground text-center">Choose a workspace</h1>
        <p className="text-sm text-muted-foreground mt-2 mb-6 text-center">You belong to several workspaces.</p>
        <FormAlert message={error} />
        <ul className="space-y-2 mt-2">
          {choices.map((w) => (
            <li key={w.workspaceId}>
              <button
                type="button"
                disabled={loading}
                onClick={() => choose(w.workspaceId)}
                className="w-full flex items-center justify-between rounded-lg border border-border p-3 text-left hover:bg-muted/50 disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
              >
                <span className="font-medium text-sm text-foreground">{w.name}</span>
                <span className="text-xs text-muted-foreground">{w.role.toLowerCase()}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    )
  }

  return (
    <div className="bg-card border border-border shadow-lg rounded-2xl p-8">
      <div className="text-center mb-8">
        <h1 className="text-2xl font-bold text-foreground">Welcome back</h1>
        <p className="text-sm text-muted-foreground mt-2">Sign in to your account to continue</p>
      </div>

      {expired ? <div className="mb-4"><FormAlert tone="info" message="Your session expired. Please sign in again." /></div> : null}
      {reason === "offline" ? <div className="mb-4"><FormAlert tone="info" message="The server could not be reached. Wait a moment, then reload this page or sign in." /></div> : null}

      <form onSubmit={submit} noValidate className="space-y-4">
        <FormAlert message={error} />
        <Field
          ref={emailRef}
          label="Email"
          type="email"
          autoComplete="email"
          autoFocus
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="you@domain.com"
          error={fieldErrors.email}
        />
        <Field
          ref={passwordRef}
          label="Password"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="••••••••"
          error={fieldErrors.password}
          labelAside={
            <Link href="/forgot-password" className="text-xs text-primary hover:underline font-medium">
              Forgot password?
            </Link>
          }
        />
        <SubmitButton loading={loading}>Sign in</SubmitButton>
      </form>

      <div className="mt-6 text-center text-sm text-muted-foreground">
        Don&apos;t have an account?{" "}
        <Link href="/signup" className="text-primary hover:underline font-medium">
          Sign up
        </Link>
      </div>
    </div>
  )
}
