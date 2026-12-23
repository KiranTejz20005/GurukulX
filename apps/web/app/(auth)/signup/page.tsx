"use client"

import * as React from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useAuth } from "@/providers/AuthProvider"
import { errorMessage } from "@/lib/http"
import { passwordValid } from "@/lib/password"
import { Field, FormAlert, PasswordRules, SubmitButton } from "../_components/fields"

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export default function SignupPage() {
  const router = useRouter()
  const { signup } = useAuth()
  const [name, setName] = React.useState("")
  const [email, setEmail] = React.useState("")
  const [workspaceName, setWorkspaceName] = React.useState("")
  const [password, setPassword] = React.useState("")
  const [errors, setErrors] = React.useState<{ name?: string; email?: string; password?: string }>({})
  const [error, setError] = React.useState<string | null>(null)
  const [loading, setLoading] = React.useState(false)
  const refs = {
    name: React.useRef<HTMLInputElement>(null),
    email: React.useRef<HTMLInputElement>(null),
    password: React.useRef<HTMLInputElement>(null),
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    const errs: typeof errors = {}
    if (!name.trim()) errs.name = "Enter your name."
    if (!EMAIL_RE.test(email.trim())) errs.email = "Enter a valid email address."
    if (!passwordValid(password)) errs.password = "Password does not meet the requirements."
    setErrors(errs)
    setError(null)
    const first = (["name", "email", "password"] as const).find((k) => errs[k])
    if (first) return refs[first].current?.focus()

    setLoading(true)
    try {
      await signup({
        name: name.trim(),
        email: email.trim(),
        password,
        ...(workspaceName.trim() ? { workspaceName: workspaceName.trim() } : {}),
      })
      router.replace("/onboarding")
    } catch (err) {
      setError(errorMessage(err, "Could not create your account."))
      setLoading(false)
    }
  }

  return (
    <div className="bg-card border border-border shadow-lg rounded-2xl p-8">
      <div className="text-center mb-8">
        <h1 className="text-2xl font-bold text-foreground">Create an account</h1>
        <p className="text-sm text-muted-foreground mt-2">Get started with your free learning platform</p>
      </div>

      <form onSubmit={submit} noValidate className="space-y-4">
        <FormAlert message={error} />
        <Field ref={refs.name} label="Full name" autoComplete="name" autoFocus maxLength={100} value={name} onChange={(e) => setName(e.target.value)} placeholder="Jane Doe" error={errors.name} />
        <Field ref={refs.email} label="Email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@domain.com" error={errors.email} />
        <Field label="Academy name (optional)" autoComplete="organization" maxLength={100} value={workspaceName} onChange={(e) => setWorkspaceName(e.target.value)} placeholder="Design Mastery" />
        <Field
          ref={refs.password}
          label="Password"
          type="password"
          autoComplete="new-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="••••••••"
          error={errors.password}
          hint={<PasswordRules value={password} />}
        />
        <SubmitButton loading={loading}>Sign up</SubmitButton>
      </form>

      <div className="mt-6 text-center text-sm text-muted-foreground">
        Already have an account?{" "}
        <Link href="/login" className="text-primary hover:underline font-medium">
          Sign in
        </Link>
      </div>
    </div>
  )
}
