"use client"

import * as React from "react"
import { useParams, useSearchParams } from "next/navigation"
import { LeftPanel } from "@/components/builder/LeftPanel"
import { MiddlePanel } from "@/components/builder/MiddlePanel"
import { RightPanel } from "@/components/builder/RightPanel"
import { useCourse, sortedModules } from "@/components/builder/hooks"
import { ListSkeleton, QueryState, useRole } from "@/components/page/kit"

export default function CourseBuilderPage() {
  const { courseId } = useParams<{ courseId: string }>()
  const search = useSearchParams()
  const query = useCourse(courseId)
  const { isStaff } = useRole()
  const [sel, setSel] = React.useState<{ moduleId: string | null; lessonId: string | null }>({
    moduleId: search.get("module"),
    lessonId: search.get("lesson"),
  })

  const course = query.data
  // Default to the first module once data arrives, and drop selections that no longer exist.
  const moduleId =
    course?.modules?.some((m) => m.id === sel.moduleId) ? sel.moduleId : sortedModules(course)[0]?.id ?? null
  const lessonId =
    course?.modules?.find((m) => m.id === moduleId)?.lessons?.some((l) => l.id === sel.lessonId) ? sel.lessonId : null

  return (
    <div className="flex h-[calc(100vh-64px)] w-full overflow-hidden bg-background text-foreground">
      <QueryState query={query} skeleton={<div className="w-full p-6"><ListSkeleton rows={5} label="Loading builder" /></div>}>
        {course ? (
          <>
            <LeftPanel course={course} activeModuleId={moduleId} activeLessonId={lessonId} onSelect={(m, l) => setSel({ moduleId: m, lessonId: l })} canEdit={isStaff} />
            <MiddlePanel course={course} activeModuleId={moduleId} activeLessonId={lessonId} canEdit={isStaff} />
            <RightPanel course={course} activeModuleId={moduleId} activeLessonId={lessonId} canEdit={isStaff} />
          </>
        ) : null}
      </QueryState>
    </div>
  )
}
