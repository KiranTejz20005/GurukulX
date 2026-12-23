"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { api } from "@/lib/api"
import { errorMessage } from "@/lib/http"
import { useAuth } from "@/providers/AuthProvider"
import { Field, FormAlert, SubmitButton } from "../_components/fields"

/** Same rule as the API: 3-40 characters. */
const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/
const slugify = (v: string) => v.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40).replace(/-+$/, "")

export default function OnboardingPage() {
  const router = useRouter()
  const { status, workspaceId, workspaces, role, updateSession } = useAuth()
  const current = workspaces.find((w) => w.workspaceId === workspaceId)
  const [orgName, setOrgName] = React.useState("")
  const [slug, setSlug] = React.useState("")
  const [slugTouched, setSlugTouched] = React.useState(false)
  const [errors, setErrors] = React.useState<{ orgName?: string; slug?: string }>({})
  const [error, setError] = React.useState<string | null>(null)
  const [loading, setLoading] = React.useState(false)
  const seeded = React.useRef(false)

  React.useEffect(() => {
    if (current && !seeded.current) {
      seeded.current = true
      setOrgName(current.name)
      setSlug(current.slug)
    }
  }, [current])

  React.useEffect(() => {
    if (status === "unauthenticated") router.replace("/login?next=/onboarding")
  }, [status, router])

  if (status === "loading") {
    return <p role="status" className="text-center text-sm text-muted-foreground">Loading...</p>
  }

  const canEdit = role === "ADMIN"

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    if (!canEdit) return router.replace("/dashboard")
    const errs: typeof errors = {}
    if (orgName.trim().length < 2) errs.orgName = "Enter a name of at least 2 characters."
    if (!SLUG_RE.test(slug)) errs.slug = "Use 3 to 40 lowercase letters, numbers and hyphens, without a hyphen at the start or end."
    setErrors(errs)
    if (errs.orgName || errs.slug) return
    if (!workspaceId) return
    setLoading(true)
    try {
      await api.workspaces.update(workspaceId, { name: orgName.trim(), slug })
      updateSession({ workspace: { name: orgName.trim(), slug } })
      router.replace("/dashboard")
    } catch (err) {
      setError(errorMessage(err, "Could not save your academy settings."))
      setLoading(false)
    }
  }

  return (
    <div className="bg-card border border-border shadow-lg rounded-2xl p-8 max-w-lg mx-auto w-full">
      <div className="text-center mb-8">
        <div aria-hidden className="w-12 h-12 bg-primary/10 text-primary rounded-xl flex items-center justify-center mx-auto mb-4 font-bold text-xl">G</div>
        <h1 className="text-2xl font-bold text-foreground">Welcome to GurukulX!</h1>
        <p className="text-sm text-muted-foreground mt-2">Let&apos;s set up your academy.</p>
      </div>
      <form onSubmit={submit} noValidate className="space-y-4">
        <FormAlert message={error} />
        <Field
          label="Academy name"
          autoFocus
          disabled={!canEdit}
          maxLength={100}
          value={orgName}
          onChange={(e) => {
            setOrgName(e.target.value)
            if (!slugTouched) setSlug(slugify(e.target.value))
          }}
          placeholder="e.g. Design Mastery"
          error={errors.orgName}
        />
        <Field
          label="Academy address"
          disabled={!canEdit}
          maxLength={40}
          value={slug}
          onChange={(e) => {
            setSlugTouched(true)
            setSlug(e.target.value)
          }}
          placeholder="design-mastery"
          error={errors.slug}
          hint="Your public pages live at /your-address"
        />
        <SubmitButton loading={loading}>{canEdit ? "Finish setup" : "Continue"}</SubmitButton>
      </form>
    </div>
  )
}
