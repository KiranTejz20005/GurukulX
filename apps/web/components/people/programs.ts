import type { Program } from "@/lib/api"

export type ProgramCourse = NonNullable<Program["courses"]>[number]

/** The program as a learner gets it: published courses only, in order, with progress over those courses. */
export function asLearner(program: Program): Program & { courses: ProgramCourse[] } {
  const courses = (program.courses ?? []).filter((c) => c.course?.published !== false).sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
  const sum = courses.reduce((n, c) => n + (c.progress ?? 0), 0)
  return {
    ...program,
    courses,
    progress: courses.length ? Math.floor(sum / courses.length) : 0,
    completed: courses.length > 0 && courses.every((c) => c.completed),
  }
}

export function courseStatus(c: ProgramCourse): "Completed" | "In progress" | "Not started" | "Not enrolled" {
  if (c.completed) return "Completed"
  if (!c.enrolled) return "Not enrolled"
  return (c.progress ?? 0) > 0 ? "In progress" : "Not started"
}
