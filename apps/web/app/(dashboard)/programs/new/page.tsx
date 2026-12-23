"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { api } from "@/lib/api"
import { PageHeader, RoleGate } from "@/components/page/kit"
import { linkClass } from "@/components/people/ui"
import { ProgramForm } from "../ProgramForm"

export default function NewProgramPage() {
  const router = useRouter()
  const qc = useQueryClient()
  const create = useMutation({
    mutationFn: (v: { title: string; description: string; published: boolean; courseIds: string[] }) => api.programs.create({ title: v.title, description: v.description || undefined, courseIds: v.courseIds, published: v.published }),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ["programs"] }); router.push("/programs") },
  })
  return (
    <RoleGate roles={["ADMIN", "INSTRUCTOR"]} fallback="notice">
      <div className="mx-auto max-w-2xl">
        <Link href="/programs" className={`mb-4 inline-block text-sm ${linkClass}`}>Back to programs</Link>
        <PageHeader title="New program" />
        <ProgramForm initial={{ title: "", description: "", published: false, courseIds: [] }} submitLabel="Create program" pending={create.isPending} error={create.error} onSubmit={(v) => create.mutate(v)} />
      </div>
    </RoleGate>
  )
}
