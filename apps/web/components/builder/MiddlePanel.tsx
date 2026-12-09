"use client"

import * as React from "react"
import { Check, Loader2, Save } from "lucide-react"
import { api, type Course, type Lesson, type LessonType } from "@/lib/api"
import { FormError } from "@/components/page/kit"
import { useCourseMutation, sortedLessons } from "./hooks"
import { QuizEditor, parseQuiz, validateQuiz, type QuizDraft } from "./QuizEditor"

interface Props {
  course: Course
  activeModuleId: string | null
  activeLessonId: string | null
  canEdit?: boolean
}

const TYPES: LessonType[] = ["TEXT", "VIDEO", "QUIZ", "ASSIGNMENT"]
const inputCls =
  "w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"

export function MiddlePanel({ course, activeModuleId, activeLessonId, canEdit = true }: Props) {
  const mod = course.modules?.find((m) => m.id === activeModuleId)
  const lesson = sortedLessons(mod?.lessons).find((l) => l.id === activeLessonId)

  if (!mod) {
    return (
      <div className="flex flex-1 items-center justify-center p-8 text-center text-muted-foreground">
        <div>
          <p className="mb-1 text-lg font-semibold text-foreground">Nothing selected</p>
          <p className="text-sm">Pick a module or lesson from the curriculum, or add a new module.</p>
        </div>
      </div>
    )
  }
  return lesson ? (
    <LessonEditor key={lesson.id} courseId={course.id} moduleId={mod.id} lesson={lesson} canEdit={canEdit} />
  ) : (
    <ModuleEditor key={mod.id} courseId={course.id} moduleId={mod.id} title={mod.title} lessonCount={mod.lessons?.length ?? 0} canEdit={canEdit} />
  )
}

function SavedFlag({ show }: { show: boolean }) {
  return (
    <span role="status" className="flex items-center gap-1 text-xs text-green-600">
      {show ? (<><Check className="h-3.5 w-3.5" aria-hidden /> Saved</>) : null}
    </span>
  )
}

function ModuleEditor({ courseId, moduleId, title: initial, lessonCount, canEdit }: { courseId: string; moduleId: string; title: string; lessonCount: number; canEdit: boolean }) {
  const [title, setTitle] = React.useState(initial)
  const save = useCourseMutation(courseId, (t: string) => api.modules.update(courseId, moduleId, { title: t }))
  return (
    <form
      className="flex-1 space-y-4 overflow-y-auto p-6"
      onSubmit={(e) => {
        e.preventDefault()
        if (title.trim() && !save.isPending) save.mutate(title.trim())
      }}
    >
      <h2 className="text-lg font-semibold">Module</h2>
      <div className="space-y-1.5">
        <label htmlFor="module-title" className="text-sm font-medium">Module title</label>
        <input id="module-title" className={inputCls} value={title} disabled={!canEdit} maxLength={200} onChange={(e) => setTitle(e.target.value)} />
      </div>
      <p className="text-sm text-muted-foreground">{lessonCount} lesson{lessonCount === 1 ? "" : "s"} in this module.</p>
      <FormError error={save.error} />
      {canEdit ? (
        <div className="flex items-center gap-3">
          <button type="submit" disabled={save.isPending || !title.trim() || title === initial} className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50">
            {save.isPending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Save className="h-4 w-4" aria-hidden />} Save module
          </button>
          <SavedFlag show={save.isSuccess} />
        </div>
      ) : null}
    </form>
  )
}

function LessonEditor({ courseId, moduleId, lesson, canEdit }: { courseId: string; moduleId: string; lesson: Lesson; canEdit: boolean }) {
  const [title, setTitle] = React.useState(lesson.title)
  const [type, setType] = React.useState<LessonType>(lesson.type)
  const [content, setContent] = React.useState(lesson.content ?? "")
  const [videoUrl, setVideoUrl] = React.useState(lesson.videoUrl ?? "")
  const [quiz, setQuiz] = React.useState<QuizDraft>(() => parseQuiz(lesson.quiz))
  const [isPreview, setIsPreview] = React.useState(Boolean(lesson.isPreview))
  const [localError, setLocalError] = React.useState<string | null>(null)

  const [prompt, setPrompt] = React.useState(lesson.assignment?.prompt ?? "")
  const save = useCourseMutation(courseId, async () => {
    const saved = await api.lessons.update(moduleId, lesson.id, {
      title: title.trim(),
      type,
      content,
      isPreview,
      ...(type === "VIDEO" ? { videoUrl: videoUrl.trim() } : {}),
    })
    if (type === "QUIZ") await api.lessons.saveQuiz(moduleId, lesson.id, quiz)
    if (type === "ASSIGNMENT" && prompt.trim()) await api.lessons.saveAssignment(moduleId, lesson.id, { prompt: prompt.trim() })
    return saved
  })

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    setLocalError(null)
    if (!title.trim()) return setLocalError("Lesson title is required.")
    if (type === "VIDEO" && videoUrl.trim() && !/^https?:\/\//i.test(videoUrl.trim())) return setLocalError("Video URL must start with http:// or https://")
    if (type === "QUIZ") {
      const problem = validateQuiz(quiz)
      if (problem) return setLocalError(problem)
    }
    if (!save.isPending) save.mutate(undefined)
  }

  return (
    <form onSubmit={onSubmit} className="flex-1 space-y-5 overflow-y-auto p-6" aria-label="Lesson editor">
      <div className="grid gap-4 sm:grid-cols-[1fr_180px]">
        <div className="space-y-1.5">
          <label htmlFor="lesson-title" className="text-sm font-medium">Lesson title</label>
          <input id="lesson-title" className={inputCls} value={title} disabled={!canEdit} maxLength={200} onChange={(e) => setTitle(e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="lesson-type" className="text-sm font-medium">Type</label>
          <select id="lesson-type" className={inputCls} value={type} disabled={!canEdit} onChange={(e) => setType(e.target.value as LessonType)}>
            {TYPES.map((t) => (<option key={t} value={t}>{t.charAt(0) + t.slice(1).toLowerCase()}</option>))}
          </select>
        </div>
      </div>

      {type === "VIDEO" ? (
        <div className="space-y-1.5">
          <label htmlFor="lesson-video" className="text-sm font-medium">Video URL</label>
          <input id="lesson-video" type="url" className={inputCls} value={videoUrl} disabled={!canEdit} placeholder="https://..." onChange={(e) => setVideoUrl(e.target.value)} />
          <p className="text-xs text-muted-foreground">Paste a hosted video link. Files you upload in Media can be linked from there.</p>
        </div>
      ) : null}

      {type === "ASSIGNMENT" ? (
        <div className="space-y-1.5">
          <label htmlFor="lesson-prompt" className="text-sm font-medium">Assignment prompt</label>
          <textarea id="lesson-prompt" rows={4} className={inputCls} value={prompt} disabled={!canEdit} onChange={(e) => setPrompt(e.target.value)} placeholder="What should learners submit?" />
        </div>
      ) : null}

      {type !== "QUIZ" ? (
        <div className="space-y-1.5">
          <label htmlFor="lesson-content" className="text-sm font-medium">Lesson content</label>
          <textarea id="lesson-content" rows={14} className={`${inputCls} font-mono`} value={content} disabled={!canEdit} onChange={(e) => setContent(e.target.value)} placeholder="Write the lesson content. Plain text and line breaks are preserved." />
        </div>
      ) : (
        <QuizEditor value={quiz} onChange={setQuiz} readOnly={!canEdit} />
      )}

      {type === "TEXT" || type === "VIDEO" ? (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={isPreview} disabled={!canEdit} onChange={(e) => setIsPreview(e.target.checked)} />
          Free preview (visible on the public course page without enrolling)
        </label>
      ) : null}

      {localError ? <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">{localError}</p> : null}
      <FormError error={save.error} />
      {canEdit ? (
        <div className="flex items-center gap-3">
          <button type="submit" disabled={save.isPending} aria-busy={save.isPending} className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50">
            {save.isPending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Save className="h-4 w-4" aria-hidden />} Save lesson
          </button>
          <SavedFlag show={save.isSuccess} />
        </div>
      ) : null}
    </form>
  )
}
