"use client"

import * as React from "react"
import { useParams, useRouter } from "next/navigation"
import { Save } from "lucide-react"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { api, type Course } from "@/lib/api"
import { Button } from "@/components/ui/button"
import { ConfirmDialog, Field, FormError, PageHeader, QueryState, SubmitButton, inputClass, useRole } from "@/components/page/kit"
import { useCourse, useCourseMutation, useDraft } from "@/components/builder/hooks"
import { PublishCourse } from "@/components/builder/PublishCourse"
import { SaveStatus, useUnsavedGuard } from "@/components/builder/unsaved-guard"

export default function CourseSettingsPage() {
  const { courseId } = useParams<{ courseId: string }>()
  const query = useCourse(courseId)
  return (
    <div className="flex-1 overflow-y-auto p-4 sm:p-8">
      <div className="mx-auto max-w-3xl space-y-6">
        <PageHeader title="Course settings" description="Title, description, type and visibility." />
        {/* Once loaded, a failed background refetch must not take the form (and unsaved text) away. */}
        {query.data ? <SettingsForm course={query.data} /> : <QueryState query={query}>{null}</QueryState>}
      </div>
    </div>
  )
}

interface SettingsDraft {
  title: string
  description: string
  type: NonNullable<Course["type"]>
}
const toForm = (c: Course): SettingsDraft => ({ title: c.title, description: c.description ?? "", type: c.type ?? "SELF_PACED" })

function SettingsForm({ course }: { course: Course }) {
  const qc = useQueryClient()
  const router = useRouter()
  const { isStaff } = useRole()
  const { draft, setDraft, base, dirty, markSaved } = useDraft(React.useMemo(() => toForm(course), [course]))
  const [confirmDelete, setConfirmDelete] = React.useState(false)
  const { dialog } = useUnsavedGuard(dirty, "Your changes to the course settings have not been saved. If you continue, they are lost.")

  const save = useCourseMutation(
    course.id,
    (sent: SettingsDraft) => api.courses.update(course.id, {
      ...(sent.title !== base.title ? { title: sent.title.trim() } : {}),
      ...(sent.description !== base.description ? { description: sent.description } : {}),
      ...(sent.type !== base.type ? { type: sent.type } : {}),
    }),
    { onSuccess: (_saved, sent) => markSaved(sent) },
  )
  const del = useMutation({ mutationFn: () => api.courses.delete(course.id), onSuccess: () => { void qc.invalidateQueries({ queryKey: ["courses"] }); router.push("/courses") } })

  return (
    <>
      <form
        aria-label="Course details"
        className="space-y-5 rounded-xl border border-border bg-card p-4 sm:p-6"
        onSubmit={(e) => { e.preventDefault(); if (dirty && draft.title.trim() && !save.isPending) save.mutate(draft) }}
      >
        <Field label="Course title" htmlFor="course-title">
          <input id="course-title" className={inputClass} value={draft.title} maxLength={200} aria-describedby={draft.title.trim() ? undefined : "course-title-error"} onChange={(e) => setDraft((d) => ({ ...d, title: e.target.value }))} disabled={!isStaff} />
          {draft.title.trim() ? null : <p id="course-title-error" role="alert" className="text-sm text-destructive">Course title is required.</p>}
        </Field>
        <Field label="Description" htmlFor="course-description">
          <textarea id="course-description" rows={5} className={inputClass} value={draft.description} maxLength={10000} onChange={(e) => setDraft((d) => ({ ...d, description: e.target.value }))} disabled={!isStaff} />
        </Field>
        <Field label="Course type" htmlFor="course-type">
          <select id="course-type" className={inputClass} value={draft.type} onChange={(e) => setDraft((d) => ({ ...d, type: e.target.value as SettingsDraft["type"] }))} disabled={!isStaff}>
            <option value="SELF_PACED">Self-paced</option>
            <option value="LIVE_CLASS">Live class</option>
            <option value="COMPLIANCE">Compliance</option>
          </select>
        </Field>
        <FormError error={save.error} />
        {isStaff ? (
          <div className="flex items-center gap-3">
            <SubmitButton pending={save.isPending} pendingLabel="Saving..." disabled={!dirty || !draft.title.trim()}><Save aria-hidden /> Save changes</SubmitButton>
            <SaveStatus dirty={dirty} saved={save.isSuccess} />
          </div>
        ) : null}
      </form>

      {isStaff ? (
        <section className="space-y-3 rounded-xl border border-border bg-card p-4 sm:p-6" aria-labelledby="visibility-h">
          <h2 id="visibility-h" className="text-lg font-semibold">Visibility</h2>
          <p role="status" className="text-sm text-muted-foreground">{course.published ? "This course is published and visible to learners." : "This course is a draft and hidden from learners."}</p>
          <PublishCourse course={course} publishLabel="Publish" unpublishLabel="Unpublish" />
        </section>
      ) : null}

      {isStaff ? (
        <section className="space-y-3 rounded-xl border border-destructive/30 p-4 sm:p-6" aria-labelledby="danger-h">
          <h2 id="danger-h" className="text-lg font-semibold">Danger zone</h2>
          <p className="text-sm text-muted-foreground">Deleting the course removes its modules, lessons and enrollments permanently.</p>
          <Button type="button" variant="destructive" onClick={() => { del.reset(); setConfirmDelete(true) }}>Delete course</Button>
          <ConfirmDialog open={confirmDelete} onOpenChange={setConfirmDelete} title={`Delete "${course.title}"?`} description="Its modules, lessons and enrollments are removed permanently." confirmLabel="Delete course" pending={del.isPending} error={del.error} onConfirm={() => del.mutate()} />
        </section>
      ) : null}
      {dialog}
    </>
  )
}
