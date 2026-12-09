import { describe, it, expect } from "vitest"
import { screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { fakeApi, renderPage } from "@/test/pages"
import { LessonPlayer, type PlayerLesson } from "./LessonPlayer"

const quizLesson: PlayerLesson = { id: "l1", title: "Check", type: "QUIZ", quiz: { passingScore: 70, questions: [{ id: "q1", text: "2+2?", options: ["3", "4"] }] } }

describe("LessonPlayer", () => {
  it("submits quiz answers and shows the graded result", async () => {
    const calls = fakeApi((m, u) => (m === "post" && u === "/enrollments/lessons/l1/quiz/submit" ? { data: { percentage: 100, passed: true, passingScore: 70, courseCompleted: true, certificate: { certificateNumber: "GX-2026-ABC" } } } : undefined))
    renderPage(<LessonPlayer lesson={quizLesson} />)
    const submit = screen.getByRole("button", { name: /submit answers/i })
    expect(submit).toBeDisabled()
    await userEvent.click(screen.getByLabelText("4"))
    await userEvent.click(submit)
    await waitFor(() => expect(calls.find((c) => c.url.endsWith("/quiz/submit"))?.body).toEqual({ answers: { q1: "4" } }))
    expect(await screen.findByText(/you scored 100%/i)).toBeInTheDocument()
    expect(screen.getByText(/certificate GX-2026-ABC issued/i)).toBeInTheDocument()
  })

  it("marks a text lesson complete", async () => {
    const calls = fakeApi((m, u) => (m === "post" && u === "/enrollments/lessons/l2/complete" ? { data: { completed: true } } : undefined))
    renderPage(<LessonPlayer lesson={{ id: "l2", title: "Read", type: "TEXT", content: "Hello" }} />)
    await userEvent.click(screen.getByRole("button", { name: /mark as complete/i }))
    await waitFor(() => expect(calls[0]?.body).toEqual({ completed: true }))
  })

  it("does not offer completion in preview mode", () => {
    fakeApi(() => undefined)
    renderPage(<LessonPlayer lesson={{ id: "l3", title: "Free", type: "TEXT", content: "Hi" }} previewOnly />)
    expect(screen.queryByRole("button", { name: /mark as complete/i })).not.toBeInTheDocument()
  })
})
