"use client"

import * as React from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { api } from "@/lib/api"
import { Field, FormError, PageHeader, RoleGate, SubmitButton, inputClass } from "@/components/page/kit"
import { linkClass } from "@/components/people/ui"

export default function NewTagGroupPage() {
  const router = useRouter()
  const qc = useQueryClient()
  const [name, setName] = React.useState("")
  const [description, setDescription] = React.useState("")
  const [mode, setMode] = React.useState("SINGLE")
  const create = useMutation({
    mutationFn: () => api.tags.createGroup({ name: name.trim(), description: description.trim() || undefined, selectionMode: mode }),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ["tag-groups"] }); router.push("/tags") },
  })
  return (
    <RoleGate roles={["ADMIN", "INSTRUCTOR"]} fallback="notice">
      <div className="mx-auto max-w-xl">
        <Link href="/tags" className={`mb-4 inline-block text-sm ${linkClass}`}>Back to tags</Link>
        <PageHeader title="New tag group" />
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (name.trim() && !create.isPending) create.mutate() }}>
          <Field label="Group name" htmlFor="ng-name"><input id="ng-name" required maxLength={100} className={inputClass} value={name} onChange={(e) => setName(e.target.value)} /></Field>
          <Field label="Description (optional)" htmlFor="ng-desc"><input id="ng-desc" maxLength={1000} className={inputClass} value={description} onChange={(e) => setDescription(e.target.value)} /></Field>
          <Field label="Selection" htmlFor="ng-mode"><select id="ng-mode" className={inputClass} value={mode} onChange={(e) => setMode(e.target.value)}><option value="SINGLE">One tag per course</option><option value="MULTI">Several tags per course</option></select></Field>
          <FormError error={create.error} />
          <SubmitButton pending={create.isPending} pendingLabel="Creating...">Create group</SubmitButton>
        </form>
      </div>
    </RoleGate>
  )
}
