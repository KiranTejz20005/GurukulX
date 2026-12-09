"use client"

import * as React from "react"
import { Plus, Trash2 } from "lucide-react"
import type { QuizQuestion } from "@/lib/api"

export interface QuizDraft {
  questions: QuizQuestion[]
  passingScore: number
}

export function parseQuiz(raw: unknown): QuizDraft {
  const quiz = raw as { questions?: unknown; passingScore?: number } | null | undefined
  let questions: QuizQuestion[] = []
  if (quiz?.questions) {
    try {
      const parsed = typeof quiz.questions === "string" ? JSON.parse(quiz.questions) : quiz.questions
      if (Array.isArray(parsed)) questions = parsed as QuizQuestion[]
    } catch {
      questions = []
    }
  }
  return { questions, passingScore: quiz?.passingScore ?? 70 }
}

/** Returns a validation message, or null when the quiz can be saved. */
export function validateQuiz(q: QuizDraft): string | null {
  if (q.passingScore < 0 || q.passingScore > 100) return "Passing score must be between 0 and 100."
  for (const [i, question] of q.questions.entries()) {
    if (!question.text.trim()) return `Question ${i + 1} needs text.`
    const options = (question.options ?? []).map((o) => o.trim()).filter(Boolean)
    if (options.length < 2) return `Question ${i + 1} needs at least two options.`
    if (!question.correctAnswer || !options.includes(question.correctAnswer.trim())) {
      return `Question ${i + 1} needs a correct answer chosen from its options.`
    }
  }
  return null
}

let counter = 0
const newId = () => `q_${Date.now().toString(36)}_${counter++}`

export function QuizEditor({ value, onChange, readOnly }: { value: QuizDraft; onChange: (v: QuizDraft) => void; readOnly?: boolean }) {
  const setQuestion = (i: number, patch: Partial<QuizQuestion>) =>
    onChange({ ...value, questions: value.questions.map((q, idx) => (idx === i ? { ...q, ...patch } : q)) })

  return (
    <section aria-label="Quiz questions" className="space-y-4">
      <div className="flex items-center gap-3">
        <label htmlFor="passing-score" className="text-sm font-medium">Passing score (%)</label>
        <input
          id="passing-score"
          type="number"
          min={0}
          max={100}
          disabled={readOnly}
          value={value.passingScore}
          onChange={(e) => onChange({ ...value, passingScore: Number(e.target.value) })}
          className="w-24 rounded-lg border border-border bg-background px-2 py-1.5 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
      </div>

      {value.questions.length === 0 ? <p className="text-sm text-muted-foreground">No questions yet.</p> : null}

      {value.questions.map((q, i) => {
        const options = q.options ?? []
        return (
          <fieldset key={q.id} className="space-y-3 rounded-xl border border-border p-4">
            <legend className="px-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Question {i + 1}</legend>
            <div className="flex gap-2">
              <input
                aria-label={`Question ${i + 1} text`}
                value={q.text}
                disabled={readOnly}
                onChange={(e) => setQuestion(i, { text: e.target.value })}
                placeholder="Question text"
                className="flex-1 rounded-lg border border-border bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
              {!readOnly ? (
                <button
                  type="button"
                  aria-label={`Remove question ${i + 1}`}
                  onClick={() => onChange({ ...value, questions: value.questions.filter((_, idx) => idx !== i) })}
                  className="rounded p-2 text-muted-foreground hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <Trash2 className="h-4 w-4" aria-hidden />
                </button>
              ) : null}
            </div>
            {options.map((opt, oi) => (
              <div key={oi} className="flex items-center gap-2">
                <input
                  type="radio"
                  name={`correct-${q.id}`}
                  aria-label={`Mark option ${oi + 1} of question ${i + 1} as correct`}
                  checked={Boolean(opt) && q.correctAnswer === opt}
                  disabled={readOnly || !opt.trim()}
                  onChange={() => setQuestion(i, { correctAnswer: opt })}
                />
                <input
                  aria-label={`Question ${i + 1} option ${oi + 1}`}
                  value={opt}
                  disabled={readOnly}
                  onChange={(e) => {
                    const next = options.slice()
                    next[oi] = e.target.value
                    setQuestion(i, { options: next, correctAnswer: q.correctAnswer === opt ? e.target.value : q.correctAnswer })
                  }}
                  className="flex-1 rounded-lg border border-border bg-background px-3 py-1.5 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
                {!readOnly && options.length > 2 ? (
                  <button
                    type="button"
                    aria-label={`Remove option ${oi + 1} of question ${i + 1}`}
                    onClick={() => setQuestion(i, { options: options.filter((_, k) => k !== oi), correctAnswer: q.correctAnswer === opt ? undefined : q.correctAnswer })}
                    className="rounded p-1 text-muted-foreground hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden />
                  </button>
                ) : null}
              </div>
            ))}
            {!readOnly ? (
              <button type="button" onClick={() => setQuestion(i, { options: [...options, ""] })} className="text-xs font-medium text-primary hover:underline">
                Add option
              </button>
            ) : null}
          </fieldset>
        )
      })}

      {!readOnly ? (
        <button
          type="button"
          onClick={() => onChange({ ...value, questions: [...value.questions, { id: newId(), text: "", options: ["", ""], points: 10 }] })}
          className="inline-flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm font-medium hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Plus className="h-4 w-4" aria-hidden /> Add question
        </button>
      ) : null}
    </section>
  )
}
