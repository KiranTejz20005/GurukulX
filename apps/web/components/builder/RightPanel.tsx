"use client"

import * as React from "react"
import Link from "next/link"
import { Eye, EyeOff, Globe } from "lucide-react"
import { api, type Course } from "@/lib/api"
import { cn } from "@/lib/utils"
import { FormError, SubmitButton } from "@/components/page/kit"
import { sortedLessons, useCourseMutation } from "./hooks"
import { lessonGap } from "./lesson-draft"
import { PublishCourse } from "./PublishCourse"

interface Props {
  course: Course
  activeModuleId: string | null
  activeLessonId: string | null
  canEdit?: boolean
  /** the open lesson has edits that are not saved yet */
  dirty?: boolean
  className?: string
}

/** Inspector: publish state for the course and the selected lesson. */
export function RightPanel({ course, activeModuleId, activeLessonId, canEdit = true, dirty = false, className }: Props) {
  const mod = course.modules?.find((m) => m.id === activeModuleId)
  const lesson = sortedLessons(mod?.lessons).find((l) => l.id === activeLessonId)

  return (
    <aside aria-label="Publishing" className={cn("space-y-5 overflow-y-auto bg-card p-4", className)}>
      <section className="space-y-3 rounded-xl border border-border bg-background p-4">
        <div className="flex items-center gap-3">
          <div className={`rounded-lg p-2 ${course.published ? "bg-success/10 text-success" : "bg-warning/10 text-warning"}`}>
            {course.published ? <Globe className="h-5 w-5" aria-hidden /> : <EyeOff className="h-5 w-5" aria-hidden />}
          </div>
          <div role="status">
            <p className="text-sm font-semibold">{course.published ? "Course published" : "Course is a draft"}</p>
            <p className="text-xs text-muted-foreground">{course.published ? "Visible to learners" : "Only staff can see it"}</p>
          </div>
        </div>
        {canEdit ? <PublishCourse course={course} publishLabel="Publish course" unpublishLabel="Unpublish course" className="w-full" /> : null}
        <Link href={`/courses/${course.id}/settings`} className="inline-flex min-h-10 items-center rounded text-sm font-medium underline underline-offset-4 hover:no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Course settings</Link>
      </section>

      {lesson && mod ? (
        <LessonVisibility key={lesson.id} courseId={course.id} moduleId={mod.id} lessonId={lesson.id} title={lesson.title} published={lesson.isPublished !== false} gap={lessonGap(lesson)} canEdit={canEdit} dirty={dirty} />
      ) : null}
    </aside>
  )
}

function LessonVisibility({ courseId, moduleId, lessonId, title, published, gap, canEdit, dirty }: { courseId: string; moduleId: string; lessonId: string; title: string; published: boolean; gap: string | null; canEdit: boolean; dirty: boolean }) {
  const publish = useCourseMutation(courseId, (isPublished: boolean) => api.lessons.update(moduleId, lessonId, { isPublished }))
  return (
    <section aria-labelledby="lesson-visibility" className="space-y-3 rounded-xl border border-border bg-background p-4">
      <h2 id="lesson-visibility" className="text-sm font-semibold">Lesson visibility</h2>
      <p className="break-words text-sm">{title}</p>
      <p role="status" className="text-sm text-muted-foreground">{published ? "Published: learners see it once the course is published." : "Draft: only staff can see it."}</p>
      {gap ? <p className="text-sm text-muted-foreground">{gap}</p> : null}
      {dirty ? <p className="text-sm text-muted-foreground">Learners see the last saved version. Save the lesson to include your edits.</p> : null}
      {canEdit ? (
        <SubmitButton type="button" variant="outline" className="w-full" pending={publish.isPending} onClick={() => publish.mutate(!published)}>
          {publish.isPending ? null : published ? <EyeOff aria-hidden /> : <Eye aria-hidden />}
          {published ? "Unpublish lesson" : "Publish lesson"}
        </SubmitButton>
      ) : null}
      <FormError error={publish.error} />
    </section>
  )
}
