"use client"

import * as React from "react"
import { Plus, Trash2 } from "lucide-react"
import type { QuizQuestion } from "@/lib/api"
import { inputClass } from "@/components/page/kit"

export interface QuizDraft {
  questions: QuizQuestion[]
  /** NaN while the field is empty */
  passingScore: number
}

/** Limits of the API's QuizDto. */
const MAX = { questions: 200, options: 20, text: 2000, option: 500 }

type Kind = "single" | "multiple" | "text"
const KINDS: Array<[Kind, string]> = [["single", "One correct option"], ["multiple", "Several correct options"], ["text", "Short text answer"]]

/** The API compares answers trimmed and without case. */
const norm = (s: unknown) => String(s ?? "").trim().toLowerCase()
const answersOf = (q: QuizQuestion): string[] => (Array.isArray(q.correctAnswer) ? q.correctAnswer : q.correctAnswer === undefined ? [] : [q.correctAnswer])
/** Blank lines of a one-answer-per-line list are not answers. */
const filled = (list: string[]) => list.filter((a) => a.trim())
const kindOf = (q: QuizQuestion): Kind => (!q.options?.length ? "text" : Array.isArray(q.correctAnswer) ? "multiple" : "single")

export function parseQuiz(raw: unknown): QuizDraft {
  const quiz = raw as { questions?: unknown; passingScore?: number } | null | undefined
  let questions: QuizQuestion[] = []
  if (quiz?.questions) {
    try {
      const parsed: unknown = typeof quiz.questions === "string" ? JSON.parse(quiz.questions) : quiz.questions
      if (Array.isArray(parsed)) questions = (parsed as QuizQuestion[]).map((q, i) => ({ ...q, id: q.id || `q${i + 1}` }))
    } catch {
      questions = []
    }
  }
  return { questions, passingScore: quiz?.passingScore ?? 70 }
}

/** Exactly the fields the API accepts; it refuses requests with any other. */
export function quizPayload(quiz: QuizDraft) {
  return {
    passingScore: quiz.passingScore,
    questions: quiz.questions.map((q) => ({
      id: q.id,
      text: q.text,
      options: q.options,
      correctAnswer: Array.isArray(q.correctAnswer) && kindOf(q) === "text" ? filled(q.correctAnswer) : q.correctAnswer,
      points: q.points,
    })),
  }
}

/** Returns a validation message, or null when the quiz can be saved. */
export function validateQuiz(q: QuizDraft): string | null {
  if (!Number.isInteger(q.passingScore) || q.passingScore < 0 || q.passingScore > 100) return "Passing score must be a whole number between 0 and 100."
  for (const [i, question] of q.questions.entries()) {
    const name = `Question ${i + 1}`
    if (!question.text?.trim()) return `${name} needs text.`
    if (kindOf(question) === "text") {
      if (filled(answersOf(question)).length === 0) return `${name} needs a correct answer.`
      continue
    }
    const answers = answersOf(question).map(norm)
    const options = (question.options ?? []).map(norm)
    if (options.filter(Boolean).length < 2) return `${name} needs at least two options.`
    if (!options.every(Boolean)) return `${name} has an empty option. Fill it in or remove it.`
    if (new Set(options).size !== options.length) return `${name} has the same option twice. Capital letters and spaces around the text do not count as a difference.`
    if (answers.length === 0 || !answers.every((a) => options.includes(a))) {
      return Array.isArray(question.correctAnswer)
        ? `${name} needs at least one correct answer chosen from its options.`
        : `${name} needs a correct answer chosen from its options.`
    }
  }
  return null
}

let counter = 0
const newId = () => `q_${Date.now().toString(36)}_${counter++}`

const iconButton = "flex h-10 w-10 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"

/** Give it a new `key` when `value` is replaced from outside: the questions remember which options are marked. */
export function QuizEditor({ value, onChange, readOnly }: { value: QuizDraft; onChange: (v: QuizDraft) => void; readOnly?: boolean }) {
  const full = value.questions.length >= MAX.questions
  return (
    <section aria-label="Quiz questions" className="space-y-4">
      <div className="flex items-center gap-3">
        <label htmlFor="passing-score" className="text-sm font-medium">Passing score (%)</label>
        <input
          id="passing-score"
          type="number"
          min={0}
          max={100}
          step={1}
          disabled={readOnly}
          value={Number.isNaN(value.passingScore) ? "" : value.passingScore}
          onChange={(e) => onChange({ ...value, passingScore: e.target.value === "" ? NaN : Number(e.target.value) })}
          className={`${inputClass} !w-24`}
        />
      </div>

      {value.questions.length === 0 ? <p className="text-sm text-muted-foreground">No questions yet.</p> : null}

      {value.questions.map((q, i) => (
        <QuestionEditor
          key={q.id}
          number={i + 1}
          question={q}
          readOnly={readOnly}
          onChange={(next) => onChange({ ...value, questions: value.questions.map((x, idx) => (idx === i ? next : x)) })}
          onRemove={() => onChange({ ...value, questions: value.questions.filter((_, idx) => idx !== i) })}
        />
      ))}

      {!readOnly ? (
        <button
          type="button"
          disabled={full}
          onClick={() => onChange({ ...value, questions: [...value.questions, { id: newId(), text: "", options: ["", ""], points: 10 }] })}
          className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm font-medium hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
        >
          <Plus className="h-4 w-4" aria-hidden /> Add question
        </button>
      ) : null}
      {full ? <p className="text-sm text-muted-foreground">A quiz can have at most {MAX.questions} questions.</p> : null}
    </section>
  )
}

/** Which options start out as correct. A single-choice question marks one option even if its text occurs twice. */
function initialMarks(q: QuizQuestion): boolean[] {
  const answers = answersOf(q).map(norm).filter(Boolean)
  const marks = (q.options ?? []).map((o) => answers.includes(norm(o)))
  return Array.isArray(q.correctAnswer) ? marks : marks.map((m, i) => m && marks.indexOf(true) === i)
}

function QuestionEditor({ number, question: q, readOnly, onChange, onRemove }: {
  number: number
  question: QuizQuestion
  readOnly?: boolean
  onChange: (q: QuizQuestion) => void
  onRemove: () => void
}) {
  const uid = React.useId()
  const kind = kindOf(q)
  const options = q.options ?? []
  // Correct answers are tracked by position. Matching by text would move the mark to another option whenever two
  // options have the same text for a moment while the author types.
  const [marks, setMarks] = React.useState(() => initialMarks(q))
  // Options stay available when the author switches to a text answer and back.
  const [setAside, setSetAside] = React.useState<{ options: string[]; marks: boolean[] } | null>(null)

  const setChoices = (nextOptions: string[], nextMarks: boolean[], nextKind: Kind) => {
    const correct = nextOptions.filter((_, i) => nextMarks[i])
    setMarks(nextMarks)
    onChange({ ...q, options: nextOptions, correctAnswer: nextKind === "multiple" ? correct : correct[0] })
  }

  const setKind = (next: Kind) => {
    if (next === kind) return
    if (next === "text") {
      setSetAside({ options, marks })
      onChange({ ...q, options: [], correctAnswer: "" })
      return
    }
    const from = kind === "text" ? (setAside ?? { options: ["", ""], marks: [] }) : { options, marks }
    const first = from.marks.indexOf(true)
    setChoices(from.options, next === "single" ? from.options.map((_, i) => i === first) : from.marks, next)
  }

  const toggle = (index: number) =>
    setChoices(options, options.map((_, i) => (kind === "single" ? i === index : i === index ? !marks[i] : Boolean(marks[i]))), kind)

  return (
    <fieldset className="min-w-0 space-y-3 rounded-xl border border-border p-4">
      <legend className="px-1 text-sm font-semibold">Question {number}</legend>
      <div className="flex gap-2">
        <input
          aria-label={`Question ${number} text`}
          value={q.text ?? ""}
          disabled={readOnly}
          maxLength={MAX.text}
          onChange={(e) => onChange({ ...q, text: e.target.value })}
          placeholder="Question text"
          className={`${inputClass} min-w-0 flex-1`}
        />
        {!readOnly ? (
          <button type="button" aria-label={`Remove question ${number}`} onClick={onRemove} className={iconButton}>
            <Trash2 className="h-4 w-4" aria-hidden />
          </button>
        ) : null}
      </div>

      <div className="space-y-1.5">
        <label htmlFor={`${uid}-kind`} className="text-sm font-medium">Answer type<span className="sr-only"> of question {number}</span></label>
        <select id={`${uid}-kind`} value={kind} disabled={readOnly} onChange={(e) => setKind(e.target.value as Kind)} className={`${inputClass} min-h-10 sm:!w-64`}>
          {KINDS.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
        </select>
      </div>

      {kind === "text" ? (
        <TextAnswer uid={uid} number={number} question={q} readOnly={readOnly} onChange={onChange} />
      ) : (
        <>
          <p className="text-xs text-muted-foreground">
            {kind === "single" ? "Mark the correct option." : "Mark every correct option. Learners have to pick all of them and no others."}
          </p>
          {options.map((opt, oi) => (
            <div key={oi} className="flex items-center gap-1">
              <label className="flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center">
                <input
                  type={kind === "single" ? "radio" : "checkbox"}
                  name={`${uid}-correct`}
                  aria-label={`Mark option ${oi + 1} of question ${number} as correct`}
                  checked={Boolean(marks[oi])}
                  disabled={readOnly || !opt.trim()}
                  onChange={() => toggle(oi)}
                  className="h-4 w-4 accent-primary"
                />
              </label>
              <input
                aria-label={`Question ${number} option ${oi + 1}`}
                value={opt}
                disabled={readOnly}
                maxLength={MAX.option}
                onChange={(e) => setChoices(options.map((o, i) => (i === oi ? e.target.value : o)), marks, kind)}
                className={`${inputClass} min-w-0 flex-1`}
              />
              {!readOnly && options.length > 2 ? (
                <button
                  type="button"
                  aria-label={`Remove option ${oi + 1} of question ${number}`}
                  onClick={() => setChoices(options.filter((_, i) => i !== oi), options.map((_, i) => Boolean(marks[i])).filter((_, i) => i !== oi), kind)}
                  className={iconButton}
                >
                  <Trash2 className="h-4 w-4" aria-hidden />
                </button>
              ) : null}
            </div>
          ))}
          {!readOnly && options.length < MAX.options ? (
            <button
              type="button"
              onClick={() => setChoices([...options, ""], marks, kind)}
              className="inline-flex min-h-10 items-center gap-2 rounded-md px-2 text-sm font-medium underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Plus className="h-4 w-4" aria-hidden /> Add option<span className="sr-only"> to question {number}</span>
            </button>
          ) : null}
        </>
      )}
    </fieldset>
  )
}

/** A stored list without options means the learner writes one answer per line, so it is edited the same way. */
function TextAnswer({ uid, number, question: q, readOnly, onChange }: { uid: string; number: number; question: QuizQuestion; readOnly?: boolean; onChange: (q: QuizQuestion) => void }) {
  const list = Array.isArray(q.correctAnswer) ? q.correctAnswer : null
  const id = `${uid}-answer`
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="text-sm font-medium">{list ? "Correct answers, one per line" : "Correct answer"}<span className="sr-only"> of question {number}</span></label>
      {list ? (
        <textarea id={id} rows={3} disabled={readOnly} value={list.join("\n")} aria-describedby={`${id}-hint`} onChange={(e) => onChange({ ...q, correctAnswer: e.target.value.split("\n") })} className={inputClass} />
      ) : (
        <input id={id} disabled={readOnly} maxLength={MAX.option} value={typeof q.correctAnswer === "string" ? q.correctAnswer : ""} aria-describedby={`${id}-hint`} onChange={(e) => onChange({ ...q, correctAnswer: e.target.value })} className={inputClass} />
      )}
      <p id={`${id}-hint`} className="text-xs text-muted-foreground">
        {list ? "Learners have to write all of these, in any order." : "The learner's answer has to match this text."} Capital letters and spaces around the text are ignored.
      </p>
    </div>
  )
}
