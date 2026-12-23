"use client"

import * as React from "react"
import Link from "next/link"
import { Check, FileText, HelpCircle, Lock, PlayCircle } from "lucide-react"
import { api } from "@/lib/api"
import { ErrorState, ListSkeleton, formatDate } from "@/components/page/kit"
import { EnrollCta } from "@/components/learn/EnrollCta"
import { FinishCourse } from "@/components/learn/FinishCourse"
import { lessonHref, sortOutline, useMyCourse, usePublicCourse } from "@/components/learn/public"

const icon = (t: string) => (t === "VIDEO" ? PlayCircle : t === "QUIZ" ? HelpCircle : FileText)

export default function CourseDetailsPage({ params }: { params: Promise<{ orgSlug: string; courseSlug: string }> }) {
  const { orgSlug, courseSlug } = React.use(params)
  const course = usePublicCourse(orgSlug, courseSlug)
  const courseId: string | undefined = course.data?.id

  // Enrollment state is only available to an authenticated member of this academy.
  const mine = useMyCourse(orgSlug, courseId)
  const { enrolled, progress } = mine

  React.useEffect(() => {
    if (courseId) api.analytics.track(orgSlug, [{ eventType: "course_page_view", courseId }]).catch(() => undefined)
  }, [orgSlug, courseId])

  const c = course.data
  if (!c) return <div className="mx-auto w-full max-w-5xl p-4 md:p-8">{course.isError ? <ErrorState error={course.error} onRetry={() => void course.refetch()} /> : <ListSkeleton rows={4} label="Loading course" />}</div>

  const completed = new Set(mine.modules.flatMap((m) => m.lessons).filter((l) => l.completed).map((l) => l.id))
  const modules = sortOutline(c.modules)
  const firstLesson = modules.flatMap((m) => m.lessons)[0]

  return (
    <div className="mx-auto w-full max-w-5xl space-y-8 px-4 py-10 md:px-6">
      <div className="space-y-3">
        <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{String(c.type ?? "").replace("_", " ").toLowerCase()}</p>
        <h1 className="break-words text-3xl font-extrabold tracking-tight md:text-4xl">{c.title}</h1>
        {c.description ? <p className="max-w-3xl whitespace-pre-wrap break-words text-muted-foreground">{c.description}</p> : null}
        {c.instructor?.name ? <p className="text-sm text-muted-foreground">Taught by {c.instructor.name}</p> : null}
      </div>
      <div className="rounded-2xl border border-border bg-card p-5">
        {enrolled ? (
          <div className="mb-4">
            <div className="mb-1 flex justify-between text-sm"><span>Your progress</span><span>{progress}%</span></div>
            <div className="h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label="Course progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}><div className="h-full bg-primary" style={{ width: `${progress}%` }} /></div>
          </div>
        ) : null}
        {enrolled && progress === 100 && mine.completedAt === null ? <div className="mb-4"><FinishCourse courseId={c.id} title={c.title} /></div> : null}
        {mine.completedAt ? <p className="mb-4 text-sm">Completed {formatDate(mine.completedAt)}. <Link href="/certificates" className="font-medium underline underline-offset-4 hover:no-underline">View your certificates</Link></p> : null}
        {mine.isLoading ? <ListSkeleton rows={1} label="Loading your enrollment" /> : mine.error ? <ErrorState error={mine.error} onRetry={() => void mine.refetch()} /> : (
          <EnrollCta orgSlug={orgSlug} courseId={c.id} courseSlug={c.slug ?? courseSlug} enrolled={enrolled} firstLessonId={firstLesson?.id} resumeLessonId={mine.nextLessonId} />
        )}
      </div>
      <section aria-labelledby="outline-h" className="space-y-4">
        <h2 id="outline-h" className="text-xl font-bold">Curriculum</h2>
        {modules.length === 0 ? <p className="text-sm text-muted-foreground">No lessons have been published yet.</p> : modules.map((m, i) => (
          <div key={m.id} className="overflow-hidden rounded-xl border border-border">
            <h3 className="bg-muted/40 px-4 py-3 text-sm font-semibold">Module {i + 1}: {m.title}</h3>
            <ul className="divide-y divide-border">
              {m.lessons.map((l) => {
                const Icon = icon(l.type)
                const accessible = enrolled || l.isPreview
                return (
                  <li key={l.id} className="flex items-center gap-3 px-4 py-3 text-sm">
                    <Icon className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                    {accessible ? <Link href={lessonHref(orgSlug, c.slug ?? courseSlug, l.id)} className="min-w-0 flex-1 break-words hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{l.title}</Link> : <span className="min-w-0 flex-1 break-words text-muted-foreground">{l.title}</span>}
                    {l.isPreview && !enrolled ? <span className="shrink-0 rounded border border-border bg-muted px-2 py-0.5 text-xs">Free preview</span> : null}
                    {completed.has(l.id) ? <span className="flex shrink-0 items-center gap-1 text-xs"><Check className="h-3.5 w-3.5 text-success" aria-hidden /> Completed</span> : null}
                    {!accessible ? <><Lock className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden /><span className="sr-only">Locked until you enroll</span></> : null}
                  </li>
                )
              })}
            </ul>
          </div>
        ))}
      </section>
    </div>
  )
}
