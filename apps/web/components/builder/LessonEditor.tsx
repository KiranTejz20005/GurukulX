"use client"

import * as React from "react"
import axios from "axios"
import { Save } from "lucide-react"
import { useQueryClient } from "@tanstack/react-query"
import { api, type Lesson, type LessonType } from "@/lib/api"
import { videoSource } from "@/lib/video"
import { Button } from "@/components/ui/button"
import { Field, FormError, SubmitButton, inputClass } from "@/components/page/kit"
import { cacheSavedLesson, useCourseMutation, useDraft } from "./hooks"
import { MAX_CONTENT, MAX_PROMPT, MAX_VIDEO_URL, lessonPatch, lessonProblem, localInputToIso, toDraft, type LessonDraft } from "./lesson-draft"
import { LessonFile } from "./LessonFile"
import { MarkdownEditor } from "./MarkdownEditor"
import { QuizEditor } from "./QuizEditor"
import { SaveStatus, useReportDirty } from "./unsaved-guard"

const TYPES: LessonType[] = ["TEXT", "VIDEO", "QUIZ", "ASSIGNMENT"]
const inputCls = `${inputClass} min-h-10 disabled:opacity-60`

export function LessonEditor({ courseId, moduleId, lesson, canEdit, onDirtyChange }: { courseId: string; moduleId: string; lesson: Lesson; canEdit: boolean; onDirtyChange?: (dirty: boolean) => void }) {
  const qc = useQueryClient()
  const { draft, setDraft, base, dirty, version, markSaved } = useDraft(React.useMemo(() => toDraft(lesson), [lesson]))
  const [localError, setLocalError] = React.useState<string | null>(null)
  const dueRef = React.useRef<HTMLInputElement>(null)
  const set = (patch: Partial<LessonDraft>) => setDraft((d) => ({ ...d, ...patch }))
  useReportDirty(dirty, onDirtyChange)

  const save = useCourseMutation(
    courseId,
    (sent: { draft: LessonDraft; body: Record<string, unknown> }) => api.lessons.update(moduleId, lesson.id, sent.body),
    {
      onSuccess: (saved, sent) => {
        const { revision } = saved
        markSaved({ ...sent.draft, revision })
        setDraft((d) => ({ ...d, revision })) // text typed since then builds on what was just saved
        cacheSavedLesson(qc, courseId, lesson.id, saved)
      },
    },
  )

  const submit = (overwrite: boolean) => {
    if (!dirty || save.isPending) return
    // A half-typed date reads as empty and would silently remove the due date.
    const problem = dueRef.current?.validity.badInput ? "The due date is incomplete. Fill in the date and time, or clear it." : lessonProblem(draft, base)
    setLocalError(problem)
    if (problem) return save.reset()
    save.mutate({ draft, body: { ...lessonPatch(draft, base), revision: overwrite ? undefined : base.revision } })
  }
  const conflict = axios.isAxiosError(save.error) && save.error.response?.status === 409
  // The refetch after the refused save brings their version, and it replaces the draft once nothing is unsaved.
  const loadTheirs = () => {
    setLocalError(null)
    setDraft(base)
    save.reset()
  }

  const { type } = draft
  return (
    <form onSubmit={(e) => { e.preventDefault(); submit(false) }} noValidate className="flex min-h-0 min-w-0 flex-1 flex-col" aria-label="Lesson editor">
      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4 sm:p-6">
        <div className="grid gap-4 sm:grid-cols-[1fr_180px]">
          <Field label="Lesson title" htmlFor="lesson-title">
            <input id="lesson-title" className={inputCls} value={draft.title} disabled={!canEdit} maxLength={200} onChange={(e) => set({ title: e.target.value })} />
          </Field>
          <Field label="Type" htmlFor="lesson-type">
            <select id="lesson-type" className={inputCls} value={type} disabled={!canEdit} onChange={(e) => set({ type: e.target.value as LessonType })}>
              {TYPES.map((t) => (<option key={t} value={t}>{t.charAt(0) + t.slice(1).toLowerCase()}</option>))}
            </select>
          </Field>
        </div>

        {type === "VIDEO" ? (
          <div className="space-y-1.5">
            <label htmlFor="lesson-video" className="text-sm font-medium">Video URL</label>
            <input id="lesson-video" type="url" className={inputCls} value={draft.videoUrl} disabled={!canEdit} maxLength={MAX_VIDEO_URL} placeholder="https://..." aria-describedby="lesson-video-hint" onChange={(e) => set({ videoUrl: e.target.value })} />
            <p id="lesson-video-hint" className="text-sm text-muted-foreground">{videoHint(draft)}</p>
          </div>
        ) : null}

        {type === "ASSIGNMENT" ? (
          <>
            <Field label="Assignment prompt" htmlFor="lesson-prompt">
              <textarea id="lesson-prompt" rows={4} className={inputCls} value={draft.prompt} disabled={!canEdit} maxLength={MAX_PROMPT} onChange={(e) => set({ prompt: e.target.value })} placeholder="What should learners submit?" />
            </Field>
            <DueDate inputRef={dueRef} value={draft.dueDate} disabled={!canEdit} onChange={(dueDate) => set({ dueDate })} />
          </>
        ) : null}

        <MarkdownEditor
          id="lesson-content"
          label="Lesson content"
          value={draft.content}
          onChange={(content) => set({ content })}
          maxLength={MAX_CONTENT}
          disabled={!canEdit}
          placeholder={type === "QUIZ" ? "Optional text shown above the questions." : "Write the lesson content."}
        />

        <LessonFile file={draft.media} onChange={(media) => set({ media })} videoOnly={type === "VIDEO"} readOnly={!canEdit} />

        {type === "QUIZ" ? <QuizEditor key={version} value={draft.quiz} onChange={(quiz) => set({ quiz })} readOnly={!canEdit} /> : null}

        {type === "TEXT" || type === "VIDEO" ? (
          <label className="flex min-h-10 items-center gap-3 text-sm">
            <input type="checkbox" className="h-4 w-4 shrink-0 accent-primary" checked={draft.isPreview} disabled={!canEdit} onChange={(e) => set({ isPreview: e.target.checked })} />
            Free preview (visible on the public course page without enrolling)
          </label>
        ) : null}
      </div>

      {canEdit ? (
        <div className="shrink-0 space-y-3 border-t border-border bg-background px-4 py-3 sm:px-6">
          {localError ? <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">{localError}</p> : null}
          {conflict ? (
            <div role="alert" className="space-y-3 rounded-md border border-warning/40 bg-warning/10 px-3 py-3 text-sm">
              <p><strong className="font-semibold">Someone else changed this lesson while you were editing.</strong> Your changes are not saved yet. If you save them anyway, they replace only the parts you changed.</p>
              <div className="flex flex-wrap gap-2">
                <Button type="button" size="sm" disabled={save.isPending} onClick={() => submit(true)}>Save my changes anyway</Button>
                <Button type="button" size="sm" variant="outline" disabled={save.isPending} onClick={loadTheirs}>Discard mine and load theirs</Button>
              </div>
            </div>
          ) : <FormError error={save.error} />}
          <div className="flex items-center gap-3">
            <SubmitButton pending={save.isPending} disabled={!dirty}>{save.isPending ? null : <Save aria-hidden />} Save lesson</SubmitButton>
            <SaveStatus dirty={dirty} saved={save.isSuccess} />
          </div>
        </div>
      ) : null}
    </form>
  )
}

function videoHint({ videoUrl, media }: LessonDraft): string {
  const attached = Boolean(media?.mimeType.startsWith("video/"))
  if (!videoUrl.trim()) return attached ? "Not needed while a video file is attached." : "Paste a video address, or attach a video file below."
  const source = videoSource(videoUrl)
  if (!source) return "This is not a valid web address. It has to start with http:// or https://."
  if (attached) return "The attached video file is shown instead of this address."
  if (source.kind === "embed") return `This ${source.provider} video will be embedded in the lesson.`
  if (source.kind === "file") return "This video file will be played in the lesson."
  return "This page cannot be shown in the lesson. Learners will get a link that opens it."
}

function DueDate({ inputRef, value, disabled, onChange }: { inputRef: React.Ref<HTMLInputElement>; value: string; disabled: boolean; onChange: (v: string) => void }) {
  const [now] = React.useState(() => Date.now())
  const iso = localInputToIso(value)
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
  return (
    <div className="space-y-1.5">
      <label htmlFor="lesson-due" className="text-sm font-medium">Due date (optional)</label>
      <div className="flex flex-wrap items-center gap-2">
        <input id="lesson-due" ref={inputRef} type="datetime-local" max="9999-12-31T23:59" className={`${inputCls} sm:!w-64`} value={value} disabled={disabled} aria-describedby="lesson-due-hint" onChange={(e) => onChange(e.target.value)} />
        {value && !disabled ? <button type="button" onClick={() => onChange("")} className="min-h-10 rounded-md px-2 text-sm font-medium underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Clear due date</button> : null}
      </div>
      <p id="lesson-due-hint" className="text-sm text-muted-foreground">
        {iso && new Date(iso).getTime() < now ? "This date is in the past. " : ""}Times are in your time zone{zone ? ` (${zone})` : ""}.
      </p>
    </div>
  )
}
