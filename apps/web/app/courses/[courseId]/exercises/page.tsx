"use client"

import Link from "next/link"
import { useParams } from "next/navigation"
import { FileText, ListChecks } from "lucide-react"
import { EmptyState, PageHeader, QueryState } from "@/components/page/kit"
import { sortedLessons, sortedModules, useCourse } from "@/components/builder/hooks"

/** Quizzes and assignments are lessons of type QUIZ / ASSIGNMENT; this lists them with a deep link into the builder. */
export default function CourseExercisesPage() {
  const { courseId } = useParams<{ courseId: string }>()
  const query = useCourse(courseId)
  const items = sortedModules(query.data).flatMap((m) =>
    sortedLessons(m.lessons)
      .filter((l) => l.type === "QUIZ" || l.type === "ASSIGNMENT")
      .map((l) => ({ ...l, moduleTitle: m.title, moduleId: m.id })),
  )

  return (
    <div className="flex-1 overflow-y-auto p-4 sm:p-8">
      <div className="mx-auto max-w-4xl space-y-6">
        <PageHeader title="Exercises and quizzes" description="Quiz and assignment lessons in this course. Open one in the builder to edit it." />
        <QueryState
          query={query}
          isEmpty={items.length === 0}
          empty={<EmptyState icon={<ListChecks className="h-8 w-8" />} title="No exercises yet" description="In the builder, add a lesson and set its type to Quiz or Assignment." action={<Link className="inline-flex min-h-10 items-center text-sm font-medium underline underline-offset-4 hover:no-underline" href={`/courses/${courseId}/builder`}>Go to builder</Link>} />}
        >
          <ul className="space-y-3">
            {items.map((ex) => (
              <li key={ex.id}>
                <Link href={`/courses/${courseId}/builder?module=${ex.moduleId}&lesson=${ex.id}`} className="flex items-center justify-between gap-3 rounded-xl border border-border bg-card p-4 hover:border-primary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <span className="flex min-w-0 items-center gap-4">
                    <span className="shrink-0 rounded-lg bg-primary/10 p-3 text-primary">{ex.type === "QUIZ" ? <ListChecks className="h-5 w-5" aria-hidden /> : <FileText className="h-5 w-5" aria-hidden />}</span>
                    <span className="min-w-0">
                      <span className="block break-words font-semibold">{ex.title}</span>
                      <span className="block break-words text-sm text-muted-foreground">{ex.type === "QUIZ" ? "Quiz" : "Assignment"} in {ex.moduleTitle}</span>
                    </span>
                  </span>
                  <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${ex.isPublished === false ? "bg-warning/15" : "bg-success/15"}`}>{ex.isPublished === false ? "Draft" : "Published"}</span>
                </Link>
              </li>
            ))}
          </ul>
        </QueryState>
      </div>
    </div>
  )
}
