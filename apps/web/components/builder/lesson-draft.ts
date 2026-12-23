import type { Course, Lesson, LessonMedia, LessonType } from "@/lib/api"
import { videoSource } from "@/lib/video"
import { parseQuiz, quizPayload, validateQuiz, type QuizDraft } from "./QuizEditor"

/** Limits of the API's CreateLessonDto and AssignmentDto. */
export const MAX_CONTENT = 200_000
export const MAX_PROMPT = 10_000
export const MAX_VIDEO_URL = 2048

export type AttachedFile = Pick<LessonMedia, "id" | "filename" | "mimeType">

export interface LessonDraft {
  title: string
  type: LessonType
  content: string
  videoUrl: string
  isPreview: boolean
  media: AttachedFile | null
  quiz: QuizDraft
  prompt: string
  /** value of a datetime-local input, in the author's time zone; empty for no due date */
  dueDate: string
  /** the server's revision these edits are based on */
  revision?: number
}

const pad = (n: number, width = 2) => String(n).padStart(width, "0")

/** ISO timestamp to the value of a datetime-local input (local time, to the minute). */
export function isoToLocalInput(iso: string | null | undefined): string {
  const d = iso ? new Date(iso) : null
  if (!d || Number.isNaN(d.getTime())) return ""
  return `${pad(d.getFullYear(), 4)}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** Value of a datetime-local input to an ISO timestamp, or null when it is empty or not a date. */
export function localInputToIso(value: string): string | null {
  const d = value ? new Date(value) : null
  return d && !Number.isNaN(d.getTime()) ? d.toISOString() : null
}

export function toDraft(lesson: Lesson): LessonDraft {
  const { media } = lesson
  return {
    title: lesson.title,
    type: lesson.type,
    content: lesson.content ?? "",
    videoUrl: lesson.videoUrl ?? "",
    isPreview: Boolean(lesson.isPreview),
    media: media ? { id: media.id, filename: media.filename, mimeType: media.mimeType } : null,
    quiz: parseQuiz(lesson.quiz),
    prompt: lesson.assignment?.prompt ?? "",
    dueDate: isoToLocalInput(lesson.assignment?.dueDate),
    revision: lesson.revision,
  }
}

const isVideo = (f: AttachedFile) => f.mimeType.startsWith("video/")
const quizChanged = (d: LessonDraft, base: LessonDraft) => JSON.stringify(quizPayload(d.quiz)) !== JSON.stringify(quizPayload(base.quiz))
const assignmentChanged = (d: LessonDraft, base: LessonDraft) => d.prompt.trim() !== base.prompt.trim() || d.dueDate !== base.dueDate

/** Only what changed is checked, so an older lesson that breaks a newer rule can still be renamed. */
export function lessonProblem(d: LessonDraft, base: LessonDraft): string | null {
  if (!d.title.trim()) return "Lesson title is required."
  if (d.content.length > MAX_CONTENT) return `Lesson content is limited to ${MAX_CONTENT.toLocaleString("en-US")} characters.`
  if (d.type === "VIDEO") {
    const url = d.videoUrl.trim()
    if (url && url !== base.videoUrl && !videoSource(url)) return "The video URL is not a valid web address. It has to start with http:// or https://."
    if (d.media && !isVideo(d.media)) return "A video lesson needs a video file. Replace or remove the attached file."
  }
  if (d.type === "QUIZ" && quizChanged(d, base)) {
    return validateQuiz(d.quiz) ?? (d.quiz.questions.length === 0 ? "Add at least one question to save the quiz." : null)
  }
  if (d.type === "ASSIGNMENT" && assignmentChanged(d, base)) {
    if (!d.prompt.trim()) return "Assignment prompt is required."
    if (d.dueDate && !localInputToIso(d.dueDate)) return "The due date is not a valid date."
  }
  return null
}

/**
 * The PATCH body for a lesson: one request, so the lesson and its quiz or assignment are saved together or not at all.
 * It holds only what changed, so saving after a conflict leaves someone else's changes to other fields alone.
 */
export function lessonPatch(d: LessonDraft, base: LessonDraft): Record<string, unknown> {
  const body: Record<string, unknown> = {}
  if (d.title !== base.title) body.title = d.title.trim()
  if (d.type !== base.type) body.type = d.type
  if (d.content !== base.content) body.content = d.content
  if (d.isPreview !== base.isPreview) body.isPreview = d.isPreview
  if (d.media?.id !== base.media?.id) body.mediaId = d.media?.id ?? null
  if (d.type === "VIDEO" && d.videoUrl.trim() !== base.videoUrl) body.videoUrl = d.videoUrl.trim()
  if (d.type === "QUIZ" && quizChanged(d, base)) body.quiz = quizPayload(d.quiz)
  if (d.type === "ASSIGNMENT" && assignmentChanged(d, base)) {
    body.assignment = {
      prompt: d.prompt.trim(),
      // Left out, the API keeps the date it has; null removes it.
      ...(d.dueDate !== base.dueDate ? { dueDate: localInputToIso(d.dueDate) } : {}),
    }
  }
  return body
}

/** What a learner would miss in the saved lesson, or null when it is complete. */
export function lessonGap(lesson: Lesson): string | null {
  const d = toDraft(lesson)
  if (d.type === "QUIZ" && d.quiz.questions.length === 0) return "This quiz has no questions yet."
  if (d.type === "ASSIGNMENT" && !d.prompt.trim()) return "This assignment has no prompt yet."
  if (d.type === "VIDEO" && !d.videoUrl && !d.media) return "This lesson has no video yet."
  if (d.type === "TEXT" && !d.content.trim() && !d.media) return "This lesson has no content yet."
  return null
}

export function lessonCounts(course: Course) {
  const lessons = (course.modules ?? []).flatMap((m) => m.lessons ?? [])
  return { total: lessons.length, published: lessons.filter((l) => l.isPublished !== false).length }
}
