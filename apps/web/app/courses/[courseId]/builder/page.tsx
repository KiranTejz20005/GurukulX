"use client"

import * as React from "react"
import { useParams, useSearchParams } from "next/navigation"
import { LeftPanel } from "@/components/builder/LeftPanel"
import { MiddlePanel } from "@/components/builder/MiddlePanel"
import { RightPanel } from "@/components/builder/RightPanel"
import { useCourse, sortedModules } from "@/components/builder/hooks"
import { useUnsavedGuard } from "@/components/builder/unsaved-guard"
import { FormError, ListSkeleton, QueryState, useRole } from "@/components/page/kit"

type View = "outline" | "edit" | "publish"
const VIEWS: Array<[View, string]> = [["outline", "Outline"], ["edit", "Edit"], ["publish", "Publish"]]

export default function CourseBuilderPage() {
  const { courseId } = useParams<{ courseId: string }>()
  const search = useSearchParams()
  const query = useCourse(courseId)
  const { isStaff } = useRole()
  const [sel, setSel] = React.useState<{ moduleId: string | null; lessonId: string | null }>({
    moduleId: search.get("module"),
    lessonId: search.get("lesson"),
  })
  // Narrow screens show one part at a time. All parts stay mounted, so switching never drops what was typed.
  const [view, setView] = React.useState<View>(search.get("lesson") ? "edit" : "outline")
  const [dirty, setDirty] = React.useState(false)
  const { guard, dialog } = useUnsavedGuard(dirty, "Your latest edits here have not been saved. If you continue, they are lost.")

  const course = query.data
  // Default to the first module once data arrives, and drop selections that no longer exist.
  const moduleId =
    course?.modules?.some((m) => m.id === sel.moduleId) ? sel.moduleId : sortedModules(course)[0]?.id ?? null
  const lessonId =
    course?.modules?.find((m) => m.id === moduleId)?.lessons?.some((l) => l.id === sel.lessonId) ? sel.lessonId : null

  const select = (m: string | null, l: string | null) => {
    const open = () => {
      setSel({ moduleId: m, lessonId: l })
      setView("edit")
    }
    if (m === moduleId && l === lessonId) open()
    else guard(open)
  }

  if (!course) {
    return (
      <div className="p-4 sm:p-6">
        <QueryState query={query} skeleton={<ListSkeleton rows={5} label="Loading builder" />}>{null}</QueryState>
      </div>
    )
  }

  const panels = { course, activeModuleId: moduleId, activeLessonId: lessonId, canEdit: isStaff }
  return (
    <div className="flex min-h-0 w-full flex-1 flex-col overflow-hidden bg-background text-foreground">
      <div role="group" aria-label="Builder view" className="flex shrink-0 border-b border-border bg-card xl:hidden">
        {/* From lg on, the outline is always visible next to the other part, so it needs no button there. */}
        {VIEWS.map(([id, label]) => {
          const active = view === id
          return (
            <button
              key={id}
              type="button"
              aria-pressed={active}
              onClick={() => setView(id)}
              className={`flex min-h-11 flex-1 items-center justify-center gap-2 border-b-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring ${active ? "border-primary font-semibold" : "border-transparent text-muted-foreground hover:text-foreground"} ${id === "outline" ? "lg:hidden" : ""} ${id === "edit" && view === "outline" ? "lg:border-primary lg:font-semibold lg:text-foreground" : ""}`}
            >
              {label}
              {id === "edit" && dirty ? <span role="img" aria-label="Unsaved changes" className="h-2 w-2 rounded-full bg-warning" /> : null}
            </button>
          )
        })}
      </div>
      {query.isError ? <div className="shrink-0 px-4 pt-3"><FormError error={query.error} /></div> : null}
      <div className="flex min-h-0 flex-1">
        <LeftPanel {...panels} dirty={dirty} onSelect={select} className={`w-full shrink-0 border-border lg:flex lg:w-72 lg:border-r ${view === "outline" ? "flex" : "hidden"}`} />
        <div className={`min-h-0 min-w-0 flex-1 xl:flex ${view === "edit" ? "flex" : view === "outline" ? "hidden lg:flex" : "hidden"}`}>
          <MiddlePanel {...panels} onDirtyChange={setDirty} />
        </div>
        <RightPanel {...panels} dirty={dirty} className={`min-w-0 flex-1 border-border xl:block xl:w-72 xl:flex-none xl:border-l ${view === "publish" ? "block" : "hidden"}`} />
      </div>
      {dialog}
    </div>
  )
}
