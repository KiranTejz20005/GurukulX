"use client"

import * as React from "react"
import { Save } from "lucide-react"
import { useQueryClient } from "@tanstack/react-query"
import { api, type Course } from "@/lib/api"
import { Field, FormError, SubmitButton, inputClass } from "@/components/page/kit"
import { sortedLessons, updateCachedCourse, useCourseMutation, useDraft } from "./hooks"
import { LessonEditor } from "./LessonEditor"
import { SaveStatus, useReportDirty } from "./unsaved-guard"

interface Props {
  course: Course
  activeModuleId: string | null
  activeLessonId: string | null
  canEdit?: boolean
  onDirtyChange?: (dirty: boolean) => void
}

export function MiddlePanel({ course, activeModuleId, activeLessonId, canEdit = true, onDirtyChange }: Props) {
  const mod = course.modules?.find((m) => m.id === activeModuleId)
  const lesson = sortedLessons(mod?.lessons).find((l) => l.id === activeLessonId)

  if (!mod) {
    return (
      <div className="flex flex-1 items-center justify-center p-8 text-center text-muted-foreground">
        <div>
          <p className="mb-1 text-lg font-semibold text-foreground">Nothing selected</p>
          <p className="text-sm">Pick a module or lesson from the outline, or add a new module.</p>
        </div>
      </div>
    )
  }
  return lesson ? (
    <LessonEditor key={lesson.id} courseId={course.id} moduleId={mod.id} lesson={lesson} canEdit={canEdit} onDirtyChange={onDirtyChange} />
  ) : (
    <ModuleEditor key={mod.id} courseId={course.id} moduleId={mod.id} title={mod.title} lessonCount={mod.lessons?.length ?? 0} canEdit={canEdit} onDirtyChange={onDirtyChange} />
  )
}

function ModuleEditor({ courseId, moduleId, title, lessonCount, canEdit, onDirtyChange }: { courseId: string; moduleId: string; title: string; lessonCount: number; canEdit: boolean; onDirtyChange?: (dirty: boolean) => void }) {
  const qc = useQueryClient()
  const { draft, setDraft, dirty, markSaved } = useDraft(title)
  useReportDirty(dirty, onDirtyChange)
  const save = useCourseMutation(courseId, (sent: string) => api.modules.update(courseId, moduleId, { title: sent.trim() }), {
    onSuccess: (_saved, sent) => {
      markSaved(sent)
      updateCachedCourse(qc, courseId, (c) => ({ ...c, modules: c.modules?.map((m) => (m.id === moduleId ? { ...m, title: sent.trim() } : m)) }))
    },
  })
  return (
    <form
      aria-label="Module editor"
      className="min-w-0 flex-1 space-y-4 overflow-y-auto p-4 sm:p-6"
      onSubmit={(e) => {
        e.preventDefault()
        if (dirty && draft.trim() && !save.isPending) save.mutate(draft)
      }}
    >
      <h2 className="text-lg font-semibold">Module</h2>
      <Field label="Module title" htmlFor="module-title">
        <input id="module-title" className={`${inputClass} min-h-10 disabled:opacity-60`} value={draft} disabled={!canEdit} maxLength={200} onChange={(e) => setDraft(e.target.value)} />
      </Field>
      <p className="text-sm text-muted-foreground">{lessonCount} lesson{lessonCount === 1 ? "" : "s"} in this module.</p>
      <FormError error={save.error} />
      {canEdit ? (
        <div className="flex items-center gap-3">
          <SubmitButton pending={save.isPending} disabled={!dirty || !draft.trim()}>{save.isPending ? null : <Save aria-hidden />} Save module</SubmitButton>
          <SaveStatus dirty={dirty} saved={save.isSuccess} />
        </div>
      ) : null}
    </form>
  )
}
