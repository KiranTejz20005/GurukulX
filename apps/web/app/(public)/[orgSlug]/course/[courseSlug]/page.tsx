"use client"

import * as React from "react"
import Link from "next/link"
import { Check, FileText, HelpCircle, Lock, PlayCircle } from "lucide-react"
import { useQuery } from "@tanstack/react-query"
import { api } from "@/lib/api"
import { ErrorState, ListSkeleton } from "@/components/page/kit"
import { EnrollCta } from "@/components/learn/EnrollCta"
import { lessonHref, useMembership, usePublicCourse } from "@/components/learn/public"

interface OutlineLesson { id: string; title: string; type: string; order: number; isPreview?: boolean; completed?: boolean }
interface OutlineModule { id: string; title: string; order: number; lessons: OutlineLesson[] }

const icon = (t: string) => (t === "VIDEO" ? PlayCircle : t === "QUIZ" ? HelpCircle : FileText)

export default function CourseDetailsPage({ params }: { params: Promise<{ orgSlug: string; courseSlug: string }> }) {
  const { orgSlug, courseSlug } = React.use(params)
  const course = usePublicCourse(orgSlug, courseSlug)
  const { isActiveWorkspace } = useMembership(orgSlug)
  const courseId: string | undefined = course.data?.id

  // Enrollment state is only available to an authenticated member of this academy.
  const mine = useQuery({ queryKey: ["learn", "course", courseId], queryFn: () => api.learner.myCourse(courseId!), enabled: Boolean(courseId) && isActiveWorkspace, retry: false })
  const enrolled = mine.isSuccess && Boolean(mine.data?.enrollment)

  React.useEffect(() => {
    if (courseId) api.analytics.track(orgSlug, [{ eventType: "course_page_view", courseId }]).catch(() => undefined)
  }, [orgSlug, courseId])

  if (course.isLoading) return <div className="mx-auto w-full max-w-5xl p-8"><ListSkeleton rows={4} label="Loading course" /></div>
  if (course.isError) return <div className="mx-auto w-full max-w-5xl p-8"><ErrorState error={course.error} onRetry={() => void course.refetch()} /></div>

  const c = course.data
  if (!c) return null
  const completed = new Map<string, boolean>()
  for (const m of (mine.data?.modules ?? []) as OutlineModule[]) for (const l of m.lessons) completed.set(l.id, Boolean(l.completed))
  const modules: OutlineModule[] = [...(c.modules ?? [])].sort((a: OutlineModule, b: OutlineModule) => a.order - b.order)
  const firstLesson = modules.flatMap((m) => [...m.lessons].sort((a, b) => a.order - b.order))[0]
  const progress: number = mine.data?.enrollment?.progress ?? 0

  return (
    <div className="mx-auto w-full max-w-5xl space-y-8 px-4 py-10 md:px-6">
      <div className="space-y-3">
        <p className="text-xs font-semibold uppercase tracking-wider text-primary">{String(c.type ?? "").replace("_", " ").toLowerCase()}</p>
        <h1 className="text-3xl font-extrabold tracking-tight md:text-4xl">{c.title}</h1>
        {c.description ? <p className="max-w-3xl text-muted-foreground">{c.description}</p> : null}
        {c.instructor?.name ? <p className="text-sm text-muted-foreground">Taught by {c.instructor.name}</p> : null}
      </div>
      <div className="rounded-2xl border border-border bg-card p-5">
        {enrolled ? (
          <div className="mb-4">
            <div className="mb-1 flex justify-between text-sm"><span>Your progress</span><span>{progress}%</span></div>
            <div className="h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label="Course progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}><div className="h-full bg-primary" style={{ width: `${progress}%` }} /></div>
          </div>
        ) : null}
        <EnrollCta orgSlug={orgSlug} courseId={c.id} courseSlug={c.slug ?? courseSlug} enrolled={enrolled} firstLessonId={firstLesson?.id} resumeLessonId={mine.data?.resume?.nextLesson?.id ?? null} />
      </div>
      <section aria-labelledby="outline-h" className="space-y-4">
        <h2 id="outline-h" className="text-xl font-bold">Curriculum</h2>
        {modules.length === 0 ? <p className="text-sm text-muted-foreground">No lessons have been published yet.</p> : modules.map((m, i) => (
          <div key={m.id} className="overflow-hidden rounded-xl border border-border">
            <h3 className="bg-muted/40 px-4 py-3 text-sm font-semibold">Module {i + 1}: {m.title}</h3>
            <ul className="divide-y divide-border">
              {[...m.lessons].sort((a, b) => a.order - b.order).map((l) => {
                const Icon = icon(l.type)
                const accessible = enrolled || l.isPreview
                return (
                  <li key={l.id} className="flex items-center gap-3 px-4 py-3 text-sm">
                    <Icon className="h-4 w-4 text-muted-foreground" aria-hidden />
                    {accessible ? <Link href={lessonHref(orgSlug, c.slug ?? courseSlug, l.id)} className="flex-1 hover:underline">{l.title}</Link> : <span className="flex-1 text-muted-foreground">{l.title}</span>}
                    {l.isPreview && !enrolled ? <span className="rounded bg-primary/10 px-2 py-0.5 text-xs text-primary">Free preview</span> : null}
                    {completed.get(l.id) ? <span className="flex items-center gap-1 text-xs text-green-600"><Check className="h-3.5 w-3.5" aria-hidden /> Completed</span> : null}
                    {!accessible ? <Lock className="h-3.5 w-3.5 text-muted-foreground" aria-label="Locked until you enroll" /> : null}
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
