import { describe, it, expect } from "vitest"
import { parseQuiz, validateQuiz } from "./QuizEditor"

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
