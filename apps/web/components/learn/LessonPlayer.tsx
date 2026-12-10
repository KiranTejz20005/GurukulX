"use client"

import * as React from "react"
import { Award, Check } from "lucide-react"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { api } from "@/lib/api"
import { Button } from "@/components/ui/button"
import { FormError, SubmitButton, inputClass } from "@/components/page/kit"

export interface PlayerQuestion { id: string; text: string; options?: string[]; points?: number; multiple?: boolean }
export interface PlayerLesson {
  id: string
  title: string
  type: "TEXT" | "VIDEO" | "QUIZ" | "ASSIGNMENT"
  content?: string | null
  videoUrl?: string | null
  completed?: boolean
  quiz?: { questions: PlayerQuestion[]; passingScore: number; attempts?: Array<{ score: number; passed: boolean }> } | null
  assignment?: { id: string; prompt: string; mySubmission?: { content: string; grade?: number | null } | null } | null
}

export interface Outcome { percentage?: number; passed?: boolean; passingScore?: number; courseCompleted?: boolean; certificate?: { certificateNumber?: string } | null }

const isDirectVideo = (u: string) => /\.(mp4|webm)(\?|$)/i.test(u)

export function LessonPlayer({ lesson, previewOnly }: { lesson: PlayerLesson; previewOnly?: boolean }) {
  const qc = useQueryClient()
  const [outcome, setOutcome] = React.useState<Outcome | null>(null)
  const done = (o: Outcome) => { setOutcome((prev) => ({ ...prev, ...o })); void qc.invalidateQueries({ queryKey: ["learn"] }); void qc.invalidateQueries({ queryKey: ["lesson", lesson.id] }) }

  const complete = useMutation({ mutationFn: () => api.learner.completeLesson(lesson.id, !lesson.completed), onSuccess: done })

  return (
    <article className="space-y-6">
      <h1 className="text-2xl font-bold tracking-tight">{lesson.title}</h1>

      {lesson.type === "VIDEO" && lesson.videoUrl ? (
        isDirectVideo(lesson.videoUrl) ? <video controls src={lesson.videoUrl} className="w-full rounded-xl bg-black" aria-label={lesson.title} /> : <a href={lesson.videoUrl} target="_blank" rel="noreferrer" className="inline-block text-sm font-medium text-primary hover:underline">Open the video in a new tab</a>
      ) : null}

      {lesson.content ? <div className="whitespace-pre-wrap text-base leading-7">{lesson.content}</div> : null}

      {!previewOnly && lesson.type === "QUIZ" && lesson.quiz ? <QuizForm lesson={lesson} onDone={done} /> : null}
      {!previewOnly && lesson.type === "ASSIGNMENT" && lesson.assignment ? <AssignmentForm lesson={lesson} onDone={done} /> : null}

      {!previewOnly && (lesson.type === "TEXT" || lesson.type === "VIDEO") ? (
        <div className="space-y-2">
          <Button onClick={() => complete.mutate()} disabled={complete.isPending} aria-pressed={Boolean(lesson.completed)} variant={lesson.completed ? "outline" : "default"}>
            <Check aria-hidden /> {lesson.completed ? "Completed (undo)" : "Mark as complete"}
          </Button>
          <FormError error={complete.error} />
        </div>
      ) : null}

      {outcome?.courseCompleted ? (
        <p role="status" className="flex items-center gap-2 rounded-xl border border-green-500/30 bg-green-500/10 p-4 text-sm"><Award className="h-5 w-5 text-green-600" aria-hidden /> Course completed!{outcome.certificate?.certificateNumber ? ` Certificate ${outcome.certificate.certificateNumber} issued.` : ""}</p>
      ) : null}
    </article>
  )
}

function QuizForm({ lesson, onDone }: { lesson: PlayerLesson; onDone: (o: Outcome) => void }) {
  const quiz = lesson.quiz!
  const [answers, setAnswers] = React.useState<Record<string, string | string[]>>({})
  const [result, setResult] = React.useState<Outcome | null>(null)
  const submit = useMutation({ mutationFn: () => api.learner.submitQuiz(lesson.id, answers), onSuccess: (r: Outcome) => { setResult(r); onDone(r) } })
  const answered = quiz.questions.every((q) => { const a = answers[q.id]; return Array.isArray(a) ? a.length > 0 : Boolean(a) })
  const best = quiz.attempts?.some((a) => a.passed)

  const toggleMulti = (qid: string, opt: string) => setAnswers((s) => { const cur = Array.isArray(s[qid]) ? (s[qid] as string[]) : []; return { ...s, [qid]: cur.includes(opt) ? cur.filter((x) => x !== opt) : [...cur, opt] } })

  return (
    <form className="space-y-6" onSubmit={(e) => { e.preventDefault(); if (answered && !submit.isPending) submit.mutate() }}>
      <p className="text-sm text-muted-foreground">Passing score: {quiz.passingScore}%{best ? " - you have already passed this quiz." : ""}</p>
      {quiz.questions.map((q, i) => (
        <fieldset key={q.id} className="space-y-2 rounded-xl border border-border p-4">
          <legend className="px-1 text-sm font-semibold">{i + 1}. {q.text}</legend>
          {(q.options ?? []).map((opt) => (
            <label key={opt} className="flex cursor-pointer items-center gap-2 rounded px-2 py-1 text-sm hover:bg-accent">
              {q.multiple ? <input type="checkbox" checked={Array.isArray(answers[q.id]) && (answers[q.id] as string[]).includes(opt)} onChange={() => toggleMulti(q.id, opt)} /> : <input type="radio" name={`q-${q.id}`} checked={answers[q.id] === opt} onChange={() => setAnswers((s) => ({ ...s, [q.id]: opt }))} />}
              {opt}
            </label>
          ))}
        </fieldset>
      ))}
      <FormError error={submit.error} />
      <SubmitButton pending={submit.isPending} pendingLabel="Submitting..." disabled={!answered}>Submit answers</SubmitButton>
      {result ? <p role="status" className={`rounded-lg p-3 text-sm ${result.passed ? "bg-green-500/10 text-green-700" : "bg-amber-500/10 text-amber-700"}`}>You scored {result.percentage}%. {result.passed ? "You passed." : `You need ${result.passingScore ?? quiz.passingScore}% to pass. Try again.`}</p> : null}
    </form>
  )
}

function AssignmentForm({ lesson, onDone }: { lesson: PlayerLesson; onDone: (o: Outcome) => void }) {
  const a = lesson.assignment!
  const [content, setContent] = React.useState(a.mySubmission?.content ?? "")
  const submit = useMutation({ mutationFn: () => api.learner.submitAssignment(lesson.id, content.trim()), onSuccess: onDone })
  return (
    <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (content.trim() && !submit.isPending) submit.mutate() }}>
      <p className="rounded-lg bg-muted/40 p-3 text-sm">{a.prompt}</p>
      <label htmlFor="assignment-answer" className="text-sm font-medium">Your submission</label>
      <textarea id="assignment-answer" rows={8} className={inputClass} value={content} onChange={(e) => setContent(e.target.value)} />
      {a.mySubmission?.grade != null ? <p className="text-sm">Grade: {a.mySubmission.grade}/100</p> : null}
      <FormError error={submit.error} />
      <SubmitButton pending={submit.isPending} pendingLabel="Submitting..." disabled={!content.trim()}>{a.mySubmission ? "Resubmit" : "Submit assignment"}</SubmitButton>
      {submit.isSuccess ? <p role="status" className="text-sm text-green-600">Submitted.</p> : null}
    </form>
  )
}
