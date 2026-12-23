import { describe, it, expect, vi } from "vitest"
import { fireEvent, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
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

  it("links to the certificate when the course is completed, but not after undoing a lesson", async () => {
    let completed = false
    fakeApi((m, u) => {
      if (m !== "post" || u !== "/enrollments/lessons/l2/complete") return undefined
      completed = !completed
      // The API keeps `courseCompleted` true for good, and returns the certificate only at 100%.
      return { data: { courseCompleted: true, certificate: completed ? { certificateNumber: "GX-2026-ABC" } : null } }
    })
    renderPage(<LessonPlayer lesson={{ id: "l2", title: "Read", type: "TEXT", content: "Hello" }} />)
    await userEvent.click(screen.getByRole("button", { name: /mark as complete/i }))
    expect(await screen.findByRole("link", { name: "View certificate" })).toHaveAttribute("href", "/certificates/GX-2026-ABC")
    await userEvent.click(screen.getByRole("button", { name: /mark as complete/i }))
    await waitFor(() => expect(screen.queryByText(/course completed/i)).not.toBeInTheDocument())
  })

  it("renders Markdown and never runs HTML from the lesson", () => {
    const { container } = renderPage(<LessonPlayer lesson={{ id: "l3", title: "T", type: "TEXT", content: "**Bold**\n<script>alert(1)</script>" }} previewOnly />)
    expect(screen.getByText("Bold").tagName).toBe("STRONG")
    expect(container.querySelector("script")).toBeNull()
  })
})

describe("LessonPlayer video", () => {
  const media = { id: "m1", filename: "intro.mp4", mimeType: "video/mp4", url: "https://files.test/a?sig=1" }
  const video = (over: Partial<PlayerLesson> = {}): PlayerLesson => ({ id: "v1", title: "Intro", type: "VIDEO", media, ...over })

  it("prefers the uploaded file over the video address, and frames YouTube safely", () => {
    const { unmount } = renderPage(<LessonPlayer lesson={video({ videoUrl: "https://youtu.be/dQw4w9WgXcQ" })} />)
    expect(screen.getByLabelText("Intro")).toHaveAttribute("src", media.url)
    unmount()
    renderPage(<LessonPlayer lesson={video({ media: null, videoUrl: "https://youtu.be/dQw4w9WgXcQ" })} />)
    const frame = screen.getByTitle("Intro (YouTube video)")
    expect(frame).toHaveAttribute("src", "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ")
    expect(frame).toHaveAttribute("referrerpolicy", "strict-origin-when-cross-origin")
    expect(frame).toHaveAttribute("allowfullscreen")
  })

  it("links an address it cannot play and ignores an unsafe one", () => {
    const { unmount } = renderPage(<LessonPlayer lesson={video({ media: null, videoUrl: "https://example.com/watch" })} />)
    expect(screen.getByRole("link", { name: /open the video/i })).toHaveAttribute("href", "https://example.com/watch")
    unmount()
    renderPage(<LessonPlayer lesson={video({ media: null, videoUrl: "javascript:alert(1)" })} />)
    expect(screen.getByText(/no video yet/i)).toBeInTheDocument()
    expect(screen.queryByRole("link")).not.toBeInTheDocument()
  })

  it("fetches a new address once after an error and then stops offering it", async () => {
    const refresh = vi.fn(async () => ({ ...media, url: "https://files.test/a?sig=2" }))
    renderPage(<LessonPlayer lesson={video()} onRefreshMedia={refresh} />)
    fireEvent.error(screen.getByLabelText("Intro"))
    expect(refresh).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole("button", { name: "Try again" }))
    const again = await screen.findByLabelText("Intro")
    expect(again).toHaveAttribute("src", "https://files.test/a?sig=2")
    fireEvent.error(again)
    expect(screen.getByRole("alert")).toHaveTextContent(/still cannot be shown/i)
    expect(screen.queryByRole("button", { name: "Try again" })).not.toBeInTheDocument()
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  it("keeps the retry when loading the lesson again fails", async () => {
    renderPage(<LessonPlayer lesson={video({ media: { ...media, url: null } })} onRefreshMedia={async () => { throw new Error("offline") }} />)
    await userEvent.click(screen.getByRole("button", { name: "Try again" }))
    expect(await screen.findByText(/something went wrong/i)).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Try again" })).toBeEnabled()
  })

  it("does not restart a playing video when the lesson is refetched with a new address", () => {
    const { rerender } = renderPage(<LessonPlayer lesson={video()} />)
    const client = new QueryClient()
    rerender(<QueryClientProvider client={client}><LessonPlayer lesson={video({ completed: true, media: { ...media, url: "https://files.test/a?sig=9" } })} /></QueryClientProvider>)
    expect(screen.getByLabelText("Intro")).toHaveAttribute("src", media.url)
  })
})

describe("LessonPlayer attachment", () => {
  const lesson = (mimeType: string, filename: string, url: string | null = "https://files.test/f"): PlayerLesson => ({ id: "t1", title: "T", type: "TEXT", media: { id: "m", filename, mimeType, size: 2048, url } })

  it("previews images and PDFs and offers other files as a download with name and size", () => {
    const a = renderPage(<LessonPlayer lesson={lesson("image/png", "map.png")} />)
    expect(screen.getByRole("img", { name: "map.png" })).toHaveAttribute("src", "https://files.test/f")
    a.unmount()
    const b = renderPage(<LessonPlayer lesson={lesson("application/pdf", "notes.pdf")} />)
    expect(screen.getByTitle("notes.pdf")).toHaveAttribute("src", "https://files.test/f")
    b.unmount()
    renderPage(<LessonPlayer lesson={lesson("text/csv", "data.csv")} />)
    expect(screen.getByRole("link", { name: "Download data.csv (2.0 KB)" })).toHaveAttribute("href", "https://files.test/f")
  })

  it("says so when the file has no address", () => {
    renderPage(<LessonPlayer lesson={lesson("text/csv", "data.csv", null)} />)
    expect(screen.getByText(/data.csv \(2.0 KB\) is not available/i)).toBeInTheDocument()
    expect(screen.queryByRole("link")).not.toBeInTheDocument()
  })
})

describe("LessonPlayer quiz", () => {
  const quiz = (questions: NonNullable<PlayerLesson["quiz"]>["questions"], attempts: NonNullable<PlayerLesson["quiz"]>["attempts"] = []): PlayerLesson => ({ id: "q", title: "Quiz", type: "QUIZ", quiz: { passingScore: 70, questions, attempts } })
  const submitted = (calls: ReturnType<typeof fakeApi>) => calls.filter((c) => c.url.endsWith("/quiz/submit")).map((c) => c.body)

  it("gives staff checkboxes for a stored multi-select question without revealing the answer", async () => {
    const calls = fakeApi((m) => (m === "post" ? { data: { percentage: 100, passed: true } } : undefined))
    renderPage(<LessonPlayer lesson={quiz([{ id: "q1", text: "Primes?", options: ["2", "3", "4"], correctAnswer: ["2", "3"] }])} />)
    expect(screen.getByRole("group", { name: /primes/i })).toHaveAccessibleDescription("Select all that apply.")
    expect(screen.getAllByRole("checkbox").every((c) => !(c as HTMLInputElement).checked)).toBe(true)
    await userEvent.click(screen.getByRole("checkbox", { name: "2" }))
    await userEvent.click(screen.getByRole("checkbox", { name: "3" }))
    await userEvent.click(screen.getByRole("button", { name: "Submit answers" }))
    await waitFor(() => expect(submitted(calls)).toEqual([{ answers: { q1: ["2", "3"] } }]))
  })

  it("lets a question without options be answered in writing", async () => {
    const calls = fakeApi((m) => (m === "post" ? { data: { percentage: 0, passed: false } } : undefined))
    renderPage(<LessonPlayer lesson={quiz([{ id: "q1", text: "Capital?", options: [], multiple: false }, { id: "q2", text: "Two colours?", options: [], multiple: true }])} />)
    const submit = screen.getByRole("button", { name: "Submit answers" })
    await userEvent.type(screen.getByLabelText("Your answer to question 1"), "Paris")
    expect(submit).toBeDisabled()
    await userEvent.type(screen.getByLabelText("Your answer to question 2"), "red{Enter}{Enter} blue ")
    await userEvent.click(submit)
    await waitFor(() => expect(submitted(calls)).toEqual([{ answers: { q1: "Paris", q2: ["red", "blue"] } }]))
  })

  it("does not grade the same answers twice, and allows a retake", async () => {
    const calls = fakeApi((m) => (m === "post" ? { data: { percentage: 0, passed: false, passingScore: 70 } } : undefined))
    renderPage(<LessonPlayer lesson={quizLesson} />)
    await userEvent.click(screen.getByLabelText("3"))
    await userEvent.dblClick(screen.getByRole("button", { name: "Submit answers" }))
    expect(await screen.findByText(/you scored 0%.*you need 70% to pass/i)).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Submit answers" })).toBeDisabled()
    await userEvent.click(await screen.findByRole("button", { name: /retake/i }))
    expect(screen.queryByText(/you scored/i)).not.toBeInTheDocument()
    expect(screen.getByLabelText("3")).not.toBeChecked()
    await userEvent.click(screen.getByLabelText("4"))
    await userEvent.click(screen.getByRole("button", { name: "Submit answers" }))
    await waitFor(() => expect(submitted(calls)).toEqual([{ answers: { q1: "3" } }, { answers: { q1: "4" } }]))
  })

  it("lists earlier attempts and keeps answers when submitting fails", async () => {
    fakeApi(() => ({ status: 500, data: { message: "Try later" } }))
    renderPage(<LessonPlayer lesson={quiz(quizLesson.quiz!.questions, [{ id: "a2", score: 80, passed: true, createdAt: "2026-02-02T10:00:00Z" }, { id: "a1", score: 40, passed: false, createdAt: "2026-02-01T10:00:00Z" }])} />)
    const rows = within(screen.getByRole("region", { name: "Your latest attempts" })).getAllByRole("listitem")
    expect(rows.map((r) => r.textContent)).toEqual([expect.stringContaining("80%, passed"), expect.stringContaining("40%, not passed")])
    await userEvent.click(screen.getByLabelText("4"))
    await userEvent.click(screen.getByRole("button", { name: "Submit answers" }))
    expect(await screen.findByRole("alert")).toHaveTextContent("Try later")
    expect(screen.getByLabelText("4")).toBeChecked()
    expect(screen.getByRole("button", { name: "Submit answers" })).toBeEnabled()
  })
})

describe("LessonPlayer assignment", () => {
  const assignment = (over: Partial<NonNullable<PlayerLesson["assignment"]>> = {}): PlayerLesson => ({ id: "as", title: "Essay", type: "ASSIGNMENT", assignment: { id: "a1", prompt: "Write **500** words", ...over } })

  it("shows a late notice but still accepts the submission, and shows it as waiting", async () => {
    const calls = fakeApi((m) => (m === "post" ? { data: { submission: { id: "s1", content: "My text", grade: null, submittedAt: "2026-03-01T10:00:00Z" } } } : undefined))
    renderPage(<LessonPlayer lesson={assignment({ dueDate: "2026-02-01T10:00:00Z" })} />)
    expect(screen.getByText("500").tagName).toBe("STRONG")
    expect(screen.getByText(/due date has passed/i)).toBeInTheDocument()
    await userEvent.type(screen.getByLabelText("Your submission"), "  My text ")
    await userEvent.click(screen.getByRole("button", { name: "Submit assignment" }))
    expect(await screen.findByText("Your assignment was submitted.")).toBeInTheDocument()
    expect(calls[0]?.body).toEqual({ content: "My text" })
    expect(screen.getByRole("region", { name: "Your last submission" })).toHaveTextContent(/\(late\).*waiting for a grade/i)
    expect(screen.getByRole("button", { name: "Submit again" })).toBeDisabled()
  })

  it("keeps the typed text when the request fails", async () => {
    fakeApi(() => ({ status: 503, data: { message: "Service unavailable" } }))
    renderPage(<LessonPlayer lesson={assignment()} />)
    expect(screen.queryByText(/due/i)).not.toBeInTheDocument()
    await userEvent.type(screen.getByLabelText("Your submission"), "Long work")
    await userEvent.click(screen.getByRole("button", { name: "Submit assignment" }))
    expect(await screen.findByRole("alert")).toHaveTextContent("Service unavailable")
    expect(screen.getByLabelText("Your submission")).toHaveValue("Long work")
    expect(screen.getByRole("button", { name: "Submit assignment" })).toBeEnabled()
  })

  it("shows grade and plain-text feedback and explains what submitting again does", () => {
    const mine = { id: "s", content: "Old", submittedAt: "2026-01-01T00:00:00Z" }
    const { unmount } = renderPage(<LessonPlayer lesson={assignment({ mySubmission: { ...mine, grade: 0, feedback: "Add **sources**" } })} />)
    expect(screen.getByText("Grade: 0/100")).toBeInTheDocument()
    expect(screen.getByText("Add **sources**")).toBeInTheDocument()
    expect(screen.getByText(/graded submission is kept/i)).toBeInTheDocument()
    unmount()
    renderPage(<LessonPlayer lesson={assignment({ mySubmission: { ...mine, grade: null } })} />)
    expect(screen.getByText(/replaces the submission above/i)).toBeInTheDocument()
  })
})
