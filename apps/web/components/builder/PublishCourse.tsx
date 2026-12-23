"use client"

import * as React from "react"
import { api, type Course } from "@/lib/api"
import { ConfirmDialog, FormError, SubmitButton } from "@/components/page/kit"
import { useCourseMutation } from "./hooks"
import { lessonCounts } from "./lesson-draft"

/** Publish or unpublish a course, with a warning when learners would find nothing in it. */
export function PublishCourse({ course, publishLabel, unpublishLabel, className }: { course: Course; publishLabel: string; unpublishLabel: string; className?: string }) {
  const [confirming, setConfirming] = React.useState(false)
  const { total, published } = lessonCounts(course)
  const publish = useCourseMutation(course.id, (next: boolean) => api.courses.setPublished(course.id, next), { onSuccess: () => setConfirming(false) })

  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">
        {total === 0 ? "This course has no lessons." : `${published} of ${total} lesson${total === 1 ? "" : "s"} published.`}
        {total > 0 && published === 0 ? " Learners cannot see a lesson until you publish it." : ""}
      </p>
      <SubmitButton
        type="button"
        className={className}
        variant={course.published ? "outline" : "default"}
        pending={publish.isPending}
        onClick={() => (!course.published && total === 0 ? setConfirming(true) : publish.mutate(!course.published))}
      >
        {course.published ? unpublishLabel : publishLabel}
      </SubmitButton>
      {confirming ? null : <FormError error={publish.error} />}
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title="Publish a course without lessons?"
        description="Learners can enroll, but they will find nothing in it until you add lessons and publish them."
        confirmLabel="Publish anyway"
        pending={publish.isPending}
        error={publish.error}
        onConfirm={() => publish.mutate(true)}
      />
    </div>
  )
}
