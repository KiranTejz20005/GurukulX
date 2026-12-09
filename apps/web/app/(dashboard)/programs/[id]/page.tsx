"use client"

import Link from "next/link"
import { useParams } from "next/navigation"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { api } from "@/lib/api"
import { PageHeader, QueryState, RoleGate } from "@/components/page/kit"
import { ProgramForm } from "../ProgramForm"

export default function EditProgramPage() {
  const { id } = useParams<{ id: string }>()
  const qc = useQueryClient()
  const query = useQuery({ queryKey: ["programs", id], queryFn: () => api.programs.getOne(id) })
  const save = useMutation({
    mutationFn: (v: { title: string; description: string; published: boolean; courseIds: string[] }) => api.programs.update(id, v),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["programs"] }),
  })
  const p = query.data
  return (
    <RoleGate roles={["ADMIN", "INSTRUCTOR"]} fallback="notice">
      <div className="mx-auto max-w-2xl">
        <Link href="/programs" className="mb-4 inline-block text-xs font-medium text-muted-foreground hover:text-foreground">Back to programs</Link>
        <PageHeader title="Edit program" />
        <QueryState query={query}>
          {p ? (<>
            <ProgramForm key={p.id} initial={{ title: p.title, description: p.description ?? "", published: Boolean(p.published), courseIds: [...(p.courses ?? [])].sort((a, b) => (a.order ?? 0) - (b.order ?? 0)).map((c) => c.courseId) }} submitLabel="Save program" pending={save.isPending} error={save.error} onSubmit={(v) => save.mutate(v)} />
            {save.isSuccess ? <p role="status" className="mt-3 text-sm text-green-600">Saved.</p> : null}
          </>) : null}
        </QueryState>
      </div>
    </RoleGate>
  )
}
