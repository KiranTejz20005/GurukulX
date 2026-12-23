"use client"

import * as React from "react"
import Link from "next/link"
import { Award, Check } from "lucide-react"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { api, type LessonMedia } from "@/lib/api"
import { Button } from "@/components/ui/button"
import { FormError, SubmitButton, inputClass } from "@/components/page/kit"
import { Markdown } from "@/components/page/markdown"
import { certificateHref } from "./certificate"
import { LessonAttachment, LessonVideo, type RefreshMedia } from "./LessonMedia"

/** Learners receive `multiple`; staff receive the stored question with `correctAnswer` instead. */
export interface PlayerQuestion { id: string; text: string; options?: string[]; points?: number; multiple?: boolean; correctAnswer?: string | string[] }
export interface PlayerAttempt { id?: string; score: number; passed: boolean; createdAt?: string }
export interface PlayerSubmission { id?: string; content: string; grade?: number | null; feedback?: string | null; submittedAt?: string; gradedAt?: string | null }
export interface PlayerLesson {
  id: string
  title: string
  type: "TEXT" | "VIDEO" | "QUIZ" | "ASSIGNMENT"
  content?: string | null
  videoUrl?: string | null
  media?: LessonMedia | null
  completed?: boolean
  quiz?: { questions: PlayerQuestion[]; passingScore: number; attempts?: PlayerAttempt[] } | null
  assignment?: { id: string; prompt: string; dueDate?: string | null; mySubmission?: PlayerSubmission | null } | null
}

export interface Outcome { percentage?: number; passed?: boolean; passingScore?: number; courseCompleted?: boolean; certificate?: { certificateNumber?: string } | null; submission?: PlayerSubmission | null }

type OnDone = (o: Outcome) => Promise<void>

const formatDateTime = (d: string) => new Date(d).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })
const time = (d?: string | null) => (d ? new Date(d).getTime() : 0)

export function LessonPlayer({ lesson, previewOnly, onRefreshMedia }: { lesson: PlayerLesson; previewOnly?: boolean; onRefreshMedia?: RefreshMedia }) {
  const qc = useQueryClient()
  const [certificate, setCertificate] = React.useState<string | null>(null)
  // Awaited by the mutations, so their buttons stay disabled until the lesson shows the new state.
  const done: OnDone = async (o) => {
    // `courseCompleted` stays true once a course was completed; only a finished course returns its certificate.
    setCertificate((o.courseCompleted && o.certificate?.certificateNumber) || null)
    void qc.invalidateQueries({ queryKey: ["programs"] })
    await Promise.all([qc.invalidateQueries({ queryKey: ["learn"] }), qc.invalidateQueries({ queryKey: ["lesson", lesson.id] })])
  }

  const complete = useMutation({ mutationFn: () => api.learner.completeLesson(lesson.id, !lesson.completed), onSuccess: done })
  // A quiz or assignment lesson that was saved without its quiz or assignment is completed by hand.
  const manual = lesson.type === "TEXT" || lesson.type === "VIDEO" || (lesson.type === "QUIZ" ? !lesson.quiz : !lesson.assignment)

  return (
    <article className="space-y-6">
      <h1 className="break-words text-2xl font-bold tracking-tight">{lesson.title}</h1>

      {lesson.type === "VIDEO" ? <LessonVideo media={lesson.media} videoUrl={lesson.videoUrl} title={lesson.title} onRefresh={onRefreshMedia} /> : null}
      {lesson.content ? <Markdown>{lesson.content}</Markdown> : null}
      {lesson.type !== "VIDEO" && lesson.media ? <LessonAttachment media={lesson.media} onRefresh={onRefreshMedia} /> : null}

      {previewOnly && lesson.type === "QUIZ" ? <p className="text-sm text-muted-foreground">Enroll to take this quiz.</p> : null}
      {previewOnly && lesson.type === "ASSIGNMENT" ? <p className="text-sm text-muted-foreground">Enroll to see and submit this assignment.</p> : null}
      {!previewOnly && lesson.type === "QUIZ" && lesson.quiz ? <QuizForm lessonId={lesson.id} quiz={lesson.quiz} onDone={done} /> : null}
      {!previewOnly && lesson.type === "ASSIGNMENT" && lesson.assignment ? <AssignmentForm lessonId={lesson.id} assignment={lesson.assignment} onDone={done} /> : null}

      {!previewOnly && manual ? (
        <div className="space-y-2">
          <Button onClick={() => complete.mutate()} disabled={complete.isPending} aria-busy={complete.isPending} variant={lesson.completed ? "outline" : "default"}>
            <Check aria-hidden /> {lesson.completed ? "Completed (undo)" : "Mark as complete"}
          </Button>
          <FormError error={complete.error} />
        </div>
      ) : null}

      {certificate ? (
        <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-success/40 bg-success/10 p-4 text-sm">
          <Award className="h-5 w-5 shrink-0 text-success" aria-hidden />
          <p>Course completed. Certificate {certificate} issued.</p>
          <Link href={certificateHref(certificate)} className="inline-flex min-h-10 items-center font-medium underline underline-offset-4 hover:no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">View certificate</Link>
        </div>
      ) : null}
    </article>
  )
}

type Answers = Record<string, string | string[]>

const isMultiple = (q: PlayerQuestion) => q.multiple ?? Array.isArray(q.correctAnswer)
const lines = (s: string) => s.split("\n").map((l) => l.trim()).filter(Boolean)

function QuizForm({ lessonId, quiz, onDone }: { lessonId: string; quiz: NonNullable<PlayerLesson["quiz"]>; onDone: OnDone }) {
  const [answers, setAnswers] = React.useState<Answers>({})
  const [result, setResult] = React.useState<{ outcome: Outcome; answers: Answers } | null>(null)
  const formRef = React.useRef<HTMLFormElement>(null)
  const uid = React.useId()
  const submit = useMutation({
    mutationFn: (given: Answers) => api.learner.submitQuiz(lessonId, given),
    onSuccess: (outcome: Outcome, given) => { setResult({ outcome, answers: given }); return onDone(outcome) },
  })
  const answered = quiz.questions.every((q) => { const a = answers[q.id]; return Array.isArray(a) ? a.length > 0 : Boolean(a?.trim()) })
  // Every change makes a new object, so this is true only for exactly what was just graded.
  const unchanged = result !== null && result.answers === answers
  const attempts = quiz.attempts ?? []
  const passedBefore = attempts.some((a) => a.passed)

  const answer = (qid: string, value: string | string[]) => setAnswers((s) => ({ ...s, [qid]: value }))
  const toggle = (qid: string, opt: string) => setAnswers((s) => { const cur = s[qid]; const list = Array.isArray(cur) ? cur : []; return { ...s, [qid]: list.includes(opt) ? list.filter((x) => x !== opt) : [...list, opt] } })
  const retake = () => {
    setAnswers({})
    setResult(null)
    formRef.current?.querySelector<HTMLElement>("input, textarea")?.focus()
  }

  if (quiz.questions.length === 0) return <p className="rounded-xl border border-border bg-muted/40 p-5 text-sm">This quiz has no questions yet.</p>

  return (
    <div className="space-y-6">
      <form ref={formRef} className="space-y-6" onSubmit={(e) => { e.preventDefault(); if (answered && !unchanged && !submit.isPending) submit.mutate(answers) }}>
        <p className="text-sm text-muted-foreground">Passing score: {quiz.passingScore}%.{passedBefore ? " You have already passed this quiz." : ""}</p>
        {quiz.questions.map((q, i) => {
          const multiple = isMultiple(q)
          const options = q.options ?? []
          const given = answers[q.id]
          const hintId = `${uid}-hint-${i}`
          const inputId = `${uid}-answer-${i}`
          const hint = multiple ? (options.length ? "Select all that apply." : "Write one answer per line.") : null
          return (
            <fieldset key={q.id} disabled={submit.isPending} aria-describedby={hint ? hintId : undefined} className="min-w-0 space-y-2 rounded-xl border border-border p-4">
              <legend className="max-w-full break-words px-1 text-sm font-semibold">{i + 1}. {q.text}</legend>
              {hint ? <p id={hintId} className="px-2 text-sm text-muted-foreground">{hint}</p> : null}
              {options.map((opt, n) => (
                <label key={n} className="flex min-h-10 cursor-pointer items-center gap-3 rounded px-2 py-1 text-sm hover:bg-accent">
                  {multiple
                    ? <input type="checkbox" className="h-4 w-4 shrink-0 accent-primary" checked={Array.isArray(given) && given.includes(opt)} onChange={() => toggle(q.id, opt)} />
                    : <input type="radio" className="h-4 w-4 shrink-0 accent-primary" name={`${uid}-${i}`} checked={given === opt} onChange={() => answer(q.id, opt)} />}
                  <span className="min-w-0 break-words">{opt}</span>
                </label>
              ))}
              {options.length === 0 ? (
                <div className="space-y-1.5 px-2 pb-1">
                  <label htmlFor={inputId} className="text-sm font-medium">Your answer{" "}<span className="sr-only">to question {i + 1}</span></label>
                  {multiple
                    ? <TextList id={inputId} describedBy={hintId} empty={given === undefined} onChange={(v) => answer(q.id, v)} />
                    : <input id={inputId} type="text" autoComplete="off" maxLength={500} className={inputClass} value={typeof given === "string" ? given : ""} onChange={(e) => answer(q.id, e.target.value)} />}
                </div>
              ) : null}
            </fieldset>
          )
        })}
        <FormError error={submit.error} />
        <SubmitButton pending={submit.isPending} pendingLabel="Submitting..." disabled={!answered || unchanged}>Submit answers</SubmitButton>
        <div role="status">
          {result ? (
            <p className={`rounded-lg border p-3 text-sm ${result.outcome.passed ? "border-success/40 bg-success/10" : "border-warning/40 bg-warning/10"}`}>
              You scored {result.outcome.percentage}%. {result.outcome.passed ? "You passed." : `You need ${result.outcome.passingScore ?? quiz.passingScore}% to pass. Change your answers and submit again.`}
            </p>
          ) : null}
        </div>
        {result && !submit.isPending ? <Button type="button" variant="outline" onClick={retake}>Clear answers and retake</Button> : null}
      </form>
      {attempts.length > 0 ? (
        <section aria-labelledby={`${uid}-attempts`} className="space-y-2">
          <h2 id={`${uid}-attempts`} className="text-sm font-semibold">Your latest attempts</h2>
          <ul className="divide-y divide-border rounded-xl border border-border text-sm">
            {attempts.map((a, i) => (
              <li key={a.id ?? i} className="flex flex-wrap justify-between gap-x-4 px-4 py-2">
                <span className="text-muted-foreground">{a.createdAt ? formatDateTime(a.createdAt) : `Attempt ${attempts.length - i}`}</span>
                <span>{a.score}%, {a.passed ? "passed" : "not passed"}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  )
}

/** Several free-text answers, one per line. Keeps what was typed, including blank lines, until answers are cleared. */
function TextList({ id, describedBy, empty, onChange }: { id: string; describedBy: string; empty: boolean; onChange: (v: string[]) => void }) {
  const [text, setText] = React.useState("")
  return <textarea id={id} aria-describedby={describedBy} rows={4} className={inputClass} value={empty ? "" : text} onChange={(e) => { setText(e.target.value); onChange(lines(e.target.value)) }} />
}

function AssignmentForm({ lessonId, assignment, onDone }: { lessonId: string; assignment: NonNullable<PlayerLesson["assignment"]>; onDone: OnDone }) {
  const [content, setContent] = React.useState(assignment.mySubmission?.content ?? "")
  const submit = useMutation({ mutationFn: (text: string) => api.learner.submitAssignment(lessonId, text), onSuccess: onDone })
  const [openedAt] = React.useState(() => Date.now())

  // The answer to a submit is newer than the lesson until the lesson is loaded again.
  const sent = submit.data?.submission
  const loaded = assignment.mySubmission
  const mine = sent && time(sent.submittedAt) > time(loaded?.submittedAt) ? sent : loaded
  const graded = mine?.grade != null
  const text = content.trim()
  const unchanged = Boolean(mine) && text === mine?.content.trim()
  const due = assignment.dueDate
  const overdue = Boolean(due) && time(due) < openedAt
  const late = Boolean(due && mine?.submittedAt) && time(mine?.submittedAt) > time(due)

  return (
    <div className="space-y-6">
      <section aria-label="Assignment" className="space-y-3 rounded-xl border border-border bg-muted/40 p-4">
        <Markdown>{assignment.prompt}</Markdown>
        {due ? <p className="text-sm"><span className="font-medium">Due:</span> <time dateTime={due}>{formatDateTime(due)}</time></p> : null}
        {overdue ? <p className="text-sm">The due date has passed. You can still submit, but it will be marked as late.</p> : null}
      </section>

      {mine ? (
        <section aria-label="Your last submission" className="space-y-2 rounded-xl border border-border p-4 text-sm">
          <p>{mine.submittedAt ? `Submitted ${formatDateTime(mine.submittedAt)}${late ? " (late)" : ""}. ` : ""}{graded ? "" : "Waiting for a grade."}</p>
          {graded ? <p className="font-medium">Grade: {mine.grade}/100</p> : null}
          {mine.feedback ? (
            <div>
              <p className="font-medium">Feedback</p>
              <p className="whitespace-pre-wrap break-words">{mine.feedback}</p>
            </div>
          ) : null}
        </section>
      ) : null}

      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (text && !unchanged && !submit.isPending) submit.mutate(text) }}>
        <label htmlFor="assignment-answer" className="text-sm font-medium">Your submission</label>
        <textarea id="assignment-answer" aria-describedby="assignment-hint" rows={8} maxLength={50000} readOnly={submit.isPending} className={inputClass} value={content} onChange={(e) => setContent(e.target.value)} />
        <p id="assignment-hint" className="text-sm text-muted-foreground">
          {!mine
            ? "You can change your submission until it is graded."
            : graded
              ? "Change your text to submit again. Your graded submission is kept and the new one is sent for grading."
              : "Change your text to submit again. It replaces the submission above, which is not graded yet."}
        </p>
        <FormError error={submit.error} />
        <SubmitButton pending={submit.isPending} pendingLabel="Submitting..." disabled={!text || unchanged}>{mine ? "Submit again" : "Submit assignment"}</SubmitButton>
        <div role="status">{submit.isSuccess && unchanged ? <p className="flex items-center gap-2 text-sm"><Check className="h-4 w-4 text-success" aria-hidden /> Your assignment was submitted.</p> : null}</div>
      </form>
    </div>
  )
}
