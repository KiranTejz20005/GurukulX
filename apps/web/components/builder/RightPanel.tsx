"use client"

import * as React from "react"
import Link from "next/link"
import { Eye, EyeOff, Globe } from "lucide-react"
import { api, type Course } from "@/lib/api"
import { FormError } from "@/components/page/kit"
import { useCourseMutation, sortedLessons } from "./hooks"

interface Props {
  course: Course
  activeModuleId: string | null
  activeLessonId: string | null
  canEdit?: boolean
}

/** Inspector: publish state for the course and the selected lesson. */
export function RightPanel({ course, activeModuleId, activeLessonId, canEdit = true }: Props) {
  const mod = course.modules?.find((m) => m.id === activeModuleId)
  const lesson = sortedLessons(mod?.lessons).find((l) => l.id === activeLessonId)

  const publishCourse = useCourseMutation(course.id, (published: boolean) => api.courses.setPublished(course.id, published))
  const publishLesson = useCourseMutation(course.id, (isPublished: boolean) =>
    api.lessons.update(mod!.id, lesson!.id, { isPublished }),
  )

  const lessonCount = (course.modules ?? []).reduce((n, m) => n + (m.lessons?.length ?? 0), 0)

  return (
    <aside aria-label="Publishing" className="hidden w-72 shrink-0 space-y-5 overflow-y-auto border-l border-border bg-card p-4 xl:block">
      <section className="space-y-3 rounded-xl border border-border bg-background p-4">
        <div className="flex items-center gap-3">
          <div className={`rounded-lg p-2 ${course.published ? "bg-green-500/10 text-green-500" : "bg-amber-500/10 text-amber-500"}`}>
            {course.published ? <Globe className="h-5 w-5" aria-hidden /> : <EyeOff className="h-5 w-5" aria-hidden />}
          </div>
          <div>
            <p className="text-sm font-semibold">{course.published ? "Course published" : "Course is a draft"}</p>
            <p className="text-xs text-muted-foreground">{course.published ? "Visible to learners" : "Only staff can see it"}</p>
          </div>
        </div>
        <p className="text-xs text-muted-foreground">{course.modules?.length ?? 0} modules, {lessonCount} lessons</p>
        {canEdit ? (
          <button
            type="button"
            disabled={publishCourse.isPending}
            aria-busy={publishCourse.isPending}
            onClick={() => publishCourse.mutate(!course.published)}
            className="w-full rounded-lg bg-primary px-3 py-2 text-xs font-medium text-primary-foreground hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
          >
            {course.published ? "Unpublish course" : "Publish course"}
          </button>
        ) : null}
        <FormError error={publishCourse.error} />
        <Link href={`/courses/${course.id}/settings`} className="block text-xs text-primary hover:underline">Course settings and share link</Link>
      </section>

      {lesson && mod ? (
        <section className="space-y-3 rounded-xl border border-border bg-background p-4">
          <h2 className="text-sm font-semibold">Lesson visibility</h2>
          <p className="truncate text-xs text-muted-foreground">{lesson.title}</p>
          {canEdit ? (
            <button
              type="button"
              disabled={publishLesson.isPending}
              aria-pressed={lesson.isPublished !== false}
              onClick={() => publishLesson.mutate(lesson.isPublished === false)}
              className="flex w-full items-center justify-center gap-2 rounded-lg border border-border px-3 py-2 text-xs font-medium hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
            >
              {lesson.isPublished === false ? <><Eye className="h-3.5 w-3.5" aria-hidden /> Publish lesson</> : <><EyeOff className="h-3.5 w-3.5" aria-hidden /> Unpublish lesson</>}
            </button>
          ) : null}
          <FormError error={publishLesson.error} />
        </section>
      ) : null}
    </aside>
  )
}
