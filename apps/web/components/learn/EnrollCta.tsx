"use client"

import * as React from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { api } from "@/lib/api"
import { useAuth } from "@/hooks/useAuth"
import { Button } from "@/components/ui/button"
import { FormError } from "@/components/page/kit"
import { useMembership } from "./public"

/** Enroll / continue call-to-action. Anonymous visitors go through login; non-members are told how to join. */
export function EnrollCta({ orgSlug, courseId, courseSlug, enrolled, firstLessonId, resumeLessonId }: { orgSlug: string; courseId: string; courseSlug: string; enrolled: boolean; firstLessonId?: string; resumeLessonId?: string | null }) {
  const router = useRouter()
  const qc = useQueryClient()
  const { switchWorkspace, status } = useAuth()
  const { membership, isMember, isActiveWorkspace } = useMembership(orgSlug)
  const here = `/${orgSlug}/course/${courseSlug}`

  const enroll = useMutation({
    mutationFn: () => api.courses.enroll(courseId),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["learn"] })
      if (firstLessonId) router.push(`${here}/lesson/${firstLessonId}`)
    },
  })
  const swap = useMutation({ mutationFn: () => switchWorkspace(membership!.workspaceId), onSuccess: () => void qc.invalidateQueries() })

  if (status === "loading") return <Button disabled>Loading...</Button>
  if (status === "unauthenticated") {
    return (
      <div className="space-y-2">
        <Link href={`/login?next=${encodeURIComponent(here)}`} className="inline-flex h-10 items-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90">Log in to enroll</Link>
        <p className="text-xs text-muted-foreground">Accounts for this academy are created by invitation. Check your email for an invite link.</p>
      </div>
    )
  }
  if (!isMember) return <p role="status" className="rounded-lg border border-border p-3 text-sm text-muted-foreground">You are not a member of this academy. Ask its administrators for an invitation to enroll.</p>
  if (!isActiveWorkspace) {
    return (
      <div className="space-y-2">
        <Button onClick={() => swap.mutate()} disabled={swap.isPending}>Switch to this academy to enroll</Button>
        <FormError error={swap.error} />
      </div>
    )
  }
  if (enrolled) {
    const target = resumeLessonId ?? firstLessonId
    return target ? <Link href={`${here}/lesson/${target}`} className="inline-flex h-10 items-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90">Continue learning</Link> : <p className="text-sm text-muted-foreground">You are enrolled. Lessons will appear here once published.</p>
  }
  return (
    <div className="space-y-2">
      <Button onClick={() => enroll.mutate()} disabled={enroll.isPending} aria-busy={enroll.isPending}>{enroll.isPending ? "Enrolling..." : "Enroll in this course"}</Button>
      <FormError error={enroll.error} />
    </div>
  )
}
