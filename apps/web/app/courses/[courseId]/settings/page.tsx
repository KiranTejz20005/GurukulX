"use client"

import * as React from "react"
import { useParams, useRouter } from "next/navigation"
import { Save } from "lucide-react"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { api, type Course } from "@/lib/api"
import { ConfirmDialog, Field, FormError, PageHeader, QueryState, SubmitButton, inputClass, useRole } from "@/components/page/kit"
import { courseKey, useCourse } from "@/components/builder/hooks"

export default function CourseSettingsPage() {
  const { courseId } = useParams<{ courseId: string }>()
  const query = useCourse(courseId)
  return (
    <div className="flex-1 overflow-y-auto p-8">
      <div className="mx-auto max-w-3xl space-y-6">
        <PageHeader title="Course settings" description="Title, description, type and visibility." />
        <QueryState query={query}>{query.data ? <SettingsForm course={query.data} /> : null}</QueryState>
      </div>
    </div>
  )
}

function SettingsForm({ course }: { course: Course }) {
  const qc = useQueryClient()
  const router = useRouter()
  const { isStaff } = useRole()
  const [title, setTitle] = React.useState(course.title)
  const [description, setDescription] = React.useState(course.description ?? "")
  const [type, setType] = React.useState(course.type ?? "SELF_PACED")
  const [confirmDelete, setConfirmDelete] = React.useState(false)

  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: courseKey(course.id) })
    void qc.invalidateQueries({ queryKey: ["courses"] })
  }
  const save = useMutation({
    mutationFn: () => api.courses.update(course.id, { title: title.trim(), description, type }),
    onSuccess: invalidate,
  })
  const publish = useMutation({ mutationFn: (p: boolean) => api.courses.setPublished(course.id, p), onSuccess: invalidate })
  const del = useMutation({ mutationFn: () => api.courses.delete(course.id), onSuccess: () => { void qc.invalidateQueries({ queryKey: ["courses"] }); router.push("/courses") } })

  return (
    <>
      <form
        className="space-y-5 rounded-xl border border-border bg-card p-6"
        onSubmit={(e) => { e.preventDefault(); if (title.trim() && !save.isPending) save.mutate() }}
      >
        <Field label="Course title" htmlFor="course-title">
          <input id="course-title" className={inputClass} value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} disabled={!isStaff} />
        </Field>
        <Field label="Description" htmlFor="course-description">
          <textarea id="course-description" rows={5} className={inputClass} value={description} onChange={(e) => setDescription(e.target.value)} disabled={!isStaff} />
        </Field>
        <Field label="Course type" htmlFor="course-type">
          <select id="course-type" className={inputClass} value={type} onChange={(e) => setType(e.target.value as typeof type)} disabled={!isStaff}>
            <option value="SELF_PACED">Self-paced</option>
            <option value="LIVE_CLASS">Live class</option>
            <option value="COMPLIANCE">Compliance</option>
          </select>
        </Field>
        <FormError error={save.error} />
        {save.isSuccess ? <p role="status" className="text-sm text-green-600">Saved.</p> : null}
        {isStaff ? <SubmitButton pending={save.isPending} pendingLabel="Saving..."><Save aria-hidden /> Save changes</SubmitButton> : null}
      </form>

      {isStaff ? (
        <section className="space-y-3 rounded-xl border border-border bg-card p-6" aria-labelledby="visibility-h">
          <h2 id="visibility-h" className="text-lg font-semibold">Visibility</h2>
          <p className="text-sm text-muted-foreground">{course.published ? "This course is published and visible to learners." : "This course is a draft and hidden from learners."}</p>
          <FormError error={publish.error} />
          <button type="button" disabled={publish.isPending} onClick={() => publish.mutate(!course.published)} className="rounded-lg border border-border px-4 py-2 text-sm font-medium hover:bg-accent disabled:opacity-50">
            {course.published ? "Unpublish" : "Publish"}
          </button>
        </section>
      ) : null}

      {isStaff ? (
        <section className="space-y-3 rounded-xl border border-destructive/30 p-6" aria-labelledby="danger-h">
          <h2 id="danger-h" className="text-lg font-semibold text-destructive">Danger zone</h2>
          <p className="text-sm text-muted-foreground">Deleting the course removes its modules, lessons and enrollments permanently.</p>
          <button type="button" onClick={() => setConfirmDelete(true)} className="rounded-lg bg-destructive px-4 py-2 text-sm font-medium text-destructive-foreground hover:bg-destructive/90">Delete course</button>
          <ConfirmDialog open={confirmDelete} onOpenChange={setConfirmDelete} title={`Delete "${course.title}"?`} confirmLabel="Delete course" pending={del.isPending} error={del.error} onConfirm={() => del.mutate()} />
        </section>
      ) : null}
    </>
  )
}
