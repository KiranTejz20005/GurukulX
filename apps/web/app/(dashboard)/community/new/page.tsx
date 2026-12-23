"use client"

import * as React from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { api } from "@/lib/api"
import { Field, FormError, PageHeader, RoleGate, SubmitButton, inputClass } from "@/components/page/kit"
import { linkClass } from "@/components/people/ui"

export default function NewForumPage() {
  const router = useRouter()
  const qc = useQueryClient()
  const [title, setTitle] = React.useState("")
  const [description, setDescription] = React.useState("")
  const create = useMutation({
    mutationFn: () => api.forums.create({ title: title.trim(), description: description.trim() || undefined }),
    onSuccess: (f) => { void qc.invalidateQueries({ queryKey: ["forums"] }); router.push(`/community/${f.id}`) },
  })
  return (
    <RoleGate roles={["ADMIN", "INSTRUCTOR"]} fallback="notice">
      <div className="mx-auto max-w-xl">
        <Link href="/community" className={`mb-4 inline-block text-sm ${linkClass}`}>Back to community</Link>
        <PageHeader title="New forum" />
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (title.trim() && !create.isPending) create.mutate() }}>
          <Field label="Title" htmlFor="f-title"><input id="f-title" required maxLength={200} className={inputClass} value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
          <Field label="Description (optional)" htmlFor="f-desc"><textarea id="f-desc" rows={3} maxLength={2000} className={inputClass} value={description} onChange={(e) => setDescription(e.target.value)} /></Field>
          <FormError error={create.error} />
          <SubmitButton pending={create.isPending} pendingLabel="Creating...">Create forum</SubmitButton>
        </form>
      </div>
    </RoleGate>
  )
}
