import { describe, it, expect } from "vitest"
import type { Lesson } from "@/lib/api"
import { isoToLocalInput, lessonPatch, lessonProblem, localInputToIso, toDraft, type LessonDraft } from "./lesson-draft"

const lesson: Lesson = { id: "l1", moduleId: "m1", title: "One", type: "TEXT", order: 0, content: "Hi" }
const draftOf = (l: Partial<Lesson>, change: Partial<LessonDraft> = {}) => {
  const base = toDraft({ ...lesson, ...l })
  return [{ ...base, ...change }, base] as const
}

describe("due date conversion", () => {
  it("shows a timestamp in local time and converts it back", () => {
    const iso = new Date(2030, 4, 1, 9, 5).toISOString()
    expect(isoToLocalInput(iso)).toBe("2030-05-01T09:05")
    expect(localInputToIso("2030-05-01T09:05")).toBe(iso)
  })
  it("handles missing and broken dates", () => {
    expect(isoToLocalInput(null)).toBe("")
    expect(isoToLocalInput("nonsense")).toBe("")
    expect(localInputToIso("")).toBeNull()
    expect(localInputToIso("nonsense")).toBeNull()
  })
})

describe("lesson patch", () => {
  const assignment = { id: "a1", prompt: "Essay", dueDate: "2030-05-01T12:00:59.000Z" }

  it("leaves an unchanged due date out, so its seconds survive a prompt edit", () => {
    expect(lessonPatch(...draftOf({ type: "ASSIGNMENT", assignment }, { prompt: "New" }))).toEqual({ assignment: { prompt: "New" } })
  })
  it("sends null for a cleared due date and ISO for a new one", () => {
    expect(lessonPatch(...draftOf({ type: "ASSIGNMENT", assignment }, { dueDate: "" })).assignment).toEqual({ prompt: "Essay", dueDate: null })
    expect(lessonPatch(...draftOf({ type: "ASSIGNMENT", assignment }, { dueDate: "2031-01-02T03:04" })).assignment).toEqual({ prompt: "Essay", dueDate: new Date(2031, 0, 2, 3, 4).toISOString() })
  })
  it("sends only the fields that changed", () => {
    expect(lessonPatch(...draftOf({}, { title: " Two " }))).toEqual({ title: "Two" })
    const media = { id: "f1", filename: "a.mp4", mimeType: "video/mp4" }
    expect(lessonPatch(...draftOf({ media }, { media: null }))).toEqual({ mediaId: null })
    expect(lessonPatch(...draftOf({}, { type: "VIDEO", media }))).toEqual({ type: "VIDEO", mediaId: "f1" })
  })
  it("sends a quiz with the type change in one request and without unknown fields", () => {
    const question = { id: "q", text: "Q", options: ["a", "b"], correctAnswer: ["a"], points: 1, legacy: true }
    expect(lessonPatch(...draftOf({}, { type: "QUIZ", quiz: { passingScore: 50, questions: [question] } }))).toEqual({
      type: "QUIZ", quiz: { passingScore: 50, questions: [{ id: "q", text: "Q", options: ["a", "b"], correctAnswer: ["a"], points: 1 }] },
    })
  })
})

describe("lesson validation", () => {
  it("lets an older quiz that breaks a newer rule be renamed, but not edited", () => {
    const quiz = { passingScore: 70, questions: JSON.stringify([{ id: "q", text: "Q", options: ["a", "A"], correctAnswer: "a" }]) }
    expect(lessonProblem(...draftOf({ type: "QUIZ", quiz }, { title: "New" }))).toBeNull()
    const [draft, base] = draftOf({ type: "QUIZ", quiz })
    expect(lessonProblem({ ...draft, quiz: { ...draft.quiz, passingScore: 80 } }, base)).toMatch(/same option twice/)
  })
  it("refuses to empty a quiz, a non-video file on a video lesson and a bad address", () => {
    expect(lessonProblem(...draftOf({ type: "QUIZ" }, { quiz: { questions: [], passingScore: 10 } }))).toMatch(/at least one question/)
    expect(lessonProblem(...draftOf({ media: { id: "f", filename: "a.pdf", mimeType: "application/pdf" } }, { type: "VIDEO" }))).toMatch(/needs a video file/)
    expect(lessonProblem(...draftOf({ type: "VIDEO" }, { videoUrl: "javascript:alert(1)" }))).toMatch(/not a valid web address/)
    expect(lessonProblem(...draftOf({ type: "ASSIGNMENT" }, { dueDate: "2031-01-02T03:04" }))).toMatch(/prompt is required/)
  })
})
