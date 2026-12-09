"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import { api } from "@/lib/api"
import { errorMessage } from "@/lib/http"
import { useAuth } from "@/providers/AuthProvider"

const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/

function slugify(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/g, "")
}

interface CreateWorkspaceDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

export function CreateWorkspaceDialog({ open, onOpenChange }: CreateWorkspaceDialogProps) {
  const router = useRouter()
  const { switchWorkspace } = useAuth()
  const [name, setName] = React.useState("")
  const [slug, setSlug] = React.useState("")
  const [pending, setPending] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [fieldError, setFieldError] = React.useState<string | null>(null)

  const reset = () => {
    setName("")
    setSlug("")
    setError(null)
    setFieldError(null)
  }

  const handleOpenChange = (next: boolean) => {
    if (pending) return
    if (!next) reset()
    onOpenChange(next)
  }

  const trimmedName = name.trim()
  const trimmedSlug = slug.trim()
  const preview = trimmedSlug || slugify(trimmedName)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (pending) return
    setError(null)
    if (trimmedName.length < 2 || trimmedName.length > 100) {
      setFieldError("Workspace name must be 2-100 characters.")
      return
    }
    if (trimmedSlug && !SLUG_RE.test(trimmedSlug)) {
      setFieldError("Slug must be 3-40 characters: lowercase letters, digits and hyphens.")
      return
    }
    setFieldError(null)
    setPending(true)
    try {
      const ws = await api.workspaces.create({ name: trimmedName, ...(trimmedSlug ? { slug: trimmedSlug } : {}) })
      await switchWorkspace(ws.id)
      reset()
      onOpenChange(false)
      router.push("/setup")
    } catch (err) {
      setError(errorMessage(err, "Could not create the workspace."))
    } finally {
      setPending(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-[420px] p-6 rounded-2xl border-border bg-popover/98 backdrop-blur-xl shadow-2xl">
        <DialogHeader className="text-left space-y-1">
          <DialogTitle className="text-lg font-bold text-foreground">Create workspace</DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground">
            A new, separate workspace. You will be its admin, and we will switch you to it.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} noValidate className="space-y-4 pt-2">
          <div className="space-y-1.5">
            <label htmlFor="create-ws-name" className="text-xs font-medium text-foreground">
              Workspace name
            </label>
            <Input
              id="create-ws-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              disabled={pending}
              maxLength={100}
              autoComplete="off"
              aria-invalid={fieldError ? true : undefined}
              aria-describedby="create-ws-slug-preview"
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="create-ws-slug" className="text-xs font-medium text-foreground">
              Slug (optional)
            </label>
            <Input
              id="create-ws-slug"
              value={slug}
              onChange={(e) => setSlug(e.target.value)}
              disabled={pending}
              maxLength={40}
              autoComplete="off"
              placeholder={slugify(trimmedName) || "generated-from-name"}
            />
            <p id="create-ws-slug-preview" className="text-xs text-muted-foreground">
              Address: {preview || "generated from the name"}
            </p>
          </div>
          <p role="alert" className="text-xs text-destructive min-h-4">
            {fieldError ?? error}
          </p>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" disabled={pending} onClick={() => handleOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? "Creating..." : "Create workspace"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
