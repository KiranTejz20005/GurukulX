import * as React from "react"
import { describe, it, expect } from "vitest"
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { QuizQuestion } from "@/lib/api"
import { QuizEditor, parseQuiz, quizPayload, validateQuiz, type QuizDraft } from "./QuizEditor"

describe("quiz helpers", () => {
  it("parses stringified questions and defaults the passing score", () => {
    const q = parseQuiz({ questions: JSON.stringify([{ id: "a", text: "T", options: ["x", "y"], correctAnswer: "x" }]), passingScore: 80 })
    expect(q.questions).toHaveLength(1)
    expect(q.passingScore).toBe(80)
    expect(parseQuiz(null)).toEqual({ questions: [], passingScore: 70 })
    expect(parseQuiz({ questions: "{bad", passingScore: 70 }).questions).toEqual([])
  })
  it("validates questions", () => {
    expect(validateQuiz({ passingScore: 70, questions: [] })).toBeNull()
    expect(validateQuiz({ passingScore: 120, questions: [] })).toMatch(/between 0 and 100/)
    expect(validateQuiz({ passingScore: 70, questions: [{ id: "1", text: "", options: ["a", "b"] }] })).toMatch(/needs text/)
    expect(validateQuiz({ passingScore: 70, questions: [{ id: "1", text: "Q", options: ["a"] }] })).toMatch(/two options/)
    expect(validateQuiz({ passingScore: 70, questions: [{ id: "1", text: "Q", options: ["a", "b"] }] })).toMatch(/correct answer/)
    expect(validateQuiz({ passingScore: 70, questions: [{ id: "1", text: "Q", options: ["a", "b"], correctAnswer: "b" }] })).toBeNull()
  })
})

const check = (q: Partial<QuizQuestion>, passingScore = 70) => validateQuiz({ passingScore, questions: [{ id: "1", text: "Q", ...q }] })

describe("quiz validation", () => {
  it("accepts several correct answers and text answers", () => {
    expect(check({ options: ["a", "b", "c"], correctAnswer: ["a", "C "] })).toBeNull()
    expect(check({ options: [], correctAnswer: "Paris" })).toBeNull()
    expect(check({ options: [], correctAnswer: ["red", "blue"] })).toBeNull()
  })
  it("needs a correct answer for every kind of question", () => {
    expect(check({ options: ["a", "b"], correctAnswer: [] })).toMatch(/at least one correct answer/)
    expect(check({ options: ["a", "b"], correctAnswer: ["a", "z"] })).toMatch(/chosen from its options/)
    expect(check({ options: [], correctAnswer: "  " })).toMatch(/needs a correct answer/)
    expect(check({ options: [], correctAnswer: ["", " "] })).toMatch(/needs a correct answer/)
  })
  it("refuses empty options and options the API would treat as equal", () => {
    expect(check({ options: ["a", "b", " "], correctAnswer: "a" })).toMatch(/empty option/)
    expect(check({ options: ["Paris", " paris "], correctAnswer: "Paris" })).toMatch(/same option twice/)
  })
  it("refuses an empty or fractional passing score", () => {
    expect(validateQuiz({ passingScore: NaN, questions: [] })).toMatch(/between 0 and 100/)
    expect(validateQuiz({ passingScore: 70.5, questions: [] })).toMatch(/whole number/)
  })
})

describe("quiz editor", () => {
  let latest: QuizDraft
  function Harness({ initial }: { initial: QuizDraft }) {
    const [quiz, setQuiz] = React.useState(initial)
    React.useEffect(() => { latest = quiz }, [quiz])
    return <QuizEditor value={quiz} onChange={setQuiz} />
  }
  const open = (q: Partial<QuizQuestion>) => render(<Harness initial={{ passingScore: 70, questions: [{ id: "1", text: "Q", points: 5, ...q }] }} />)
  const option = (n: number) => screen.getByLabelText(`Question 1 option ${n}`)
  const mark = (n: number) => screen.getByLabelText(`Mark option ${n} of question 1 as correct`)

  it("opens a stored answer in another case and leaves the quiz untouched", () => {
    const stored = [{ id: "1", text: "Q", options: ["Paris", "Rome"], correctAnswer: "paris", points: 5 }]
    render(<Harness initial={parseQuiz({ questions: JSON.stringify(stored), passingScore: 60 })} />)
    expect(mark(1)).toBeChecked()
    expect(quizPayload(latest)).toEqual({ passingScore: 60, questions: stored })
  })

  it("keeps the correct option when another option has the same text while typing", async () => {
    open({ options: ["a", ""], correctAnswer: "a" })
    await userEvent.type(option(2), "ab")
    expect(latest.questions[0]!.correctAnswer).toBe("a")
    expect(mark(1)).toBeChecked()
    expect(mark(2)).not.toBeChecked()
  })

  it("follows a correct option that is renamed, even through an empty text", async () => {
    open({ options: ["a", "b"], correctAnswer: "a" })
    await userEvent.clear(option(1))
    await userEvent.type(option(1), "new")
    expect(latest.questions[0]!.correctAnswer).toBe("new")
  })

  it("supports several correct options and drops a removed one", async () => {
    open({ options: ["a", "b", "c"], correctAnswer: "a" })
    await userEvent.selectOptions(screen.getByLabelText(/^Answer type/), "multiple")
    expect(latest.questions[0]!.correctAnswer).toEqual(["a"])
    await userEvent.click(mark(3))
    expect(latest.questions[0]!.correctAnswer).toEqual(["a", "c"])
    await userEvent.click(screen.getByRole("button", { name: "Remove option 1 of question 1" }))
    expect(latest.questions[0]).toMatchObject({ options: ["b", "c"], correctAnswer: ["c"] })
    await userEvent.click(mark(2))
    expect(validateQuiz(latest)).toMatch(/at least one correct answer/)
  })

  it("switches to a text answer and back without losing the options", async () => {
    open({ options: ["a", "b"], correctAnswer: "b" })
    const kind = screen.getByLabelText(/^Answer type/)
    await userEvent.selectOptions(kind, "text")
    await userEvent.type(screen.getByLabelText(/^Correct answer/), "Paris")
    expect(latest.questions[0]).toMatchObject({ options: [], correctAnswer: "Paris" })
    await userEvent.selectOptions(kind, "single")
    expect(latest.questions[0]).toMatchObject({ options: ["a", "b"], correctAnswer: "b" })
  })
})
