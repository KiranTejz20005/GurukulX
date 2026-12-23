"use client"

import * as React from "react"
import { useMutation } from "@tanstack/react-query"
import { api } from "@/lib/api"
import { DialogFooter } from "@/components/ui/dialog"
import { Field, FormError, SubmitButton, inputClass } from "@/components/page/kit"

export function CreateCourseForm({ onCreated }: { onCreated: (course: { id: string; title: string }) => void }) {
  const [title, setTitle] = React.useState("")
  const [description, setDescription] = React.useState("")
  const [months, setMonths] = React.useState("12")
  const [days, setDays] = React.useState("14")
  const create = useMutation({
    mutationFn: async () => {
      const res = await api.compliance.createCourse({
        title: title.trim(),
        ...(description.trim() ? { description: description.trim() } : {}),
        validityMonths: Number(months),
        gracePeriodDays: Number(days),
      })
      return { id: (res as { id: string }).id, title: title.trim() }
    },
    onSuccess: onCreated,
  })
  return (
    <form className="min-w-0 space-y-4" onSubmit={(e) => { e.preventDefault(); if (title.trim() && !create.isPending) create.mutate() }}>
      <Field label="Course title" htmlFor="cc-title"><input id="cc-title" required maxLength={200} className={inputClass} value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
      <Field label="Description (optional)" htmlFor="cc-desc"><textarea id="cc-desc" rows={3} maxLength={5000} className={inputClass} value={description} onChange={(e) => setDescription(e.target.value)} /></Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Valid for (months)" htmlFor="cc-validity" hint="0 means it never expires."><input id="cc-validity" type="number" required min={0} max={240} step={1} className={inputClass} value={months} onChange={(e) => setMonths(e.target.value)} /></Field>
        <Field label="Grace period (days)" htmlFor="cc-grace" hint="Time after expiry before a learner is non-compliant."><input id="cc-grace" type="number" required min={0} max={365} step={1} className={inputClass} value={days} onChange={(e) => setDays(e.target.value)} /></Field>
      </div>
      <FormError error={create.error} />
      <DialogFooter><SubmitButton pending={create.isPending} pendingLabel="Creating...">Create course</SubmitButton></DialogFooter>
    </form>
  )
}
