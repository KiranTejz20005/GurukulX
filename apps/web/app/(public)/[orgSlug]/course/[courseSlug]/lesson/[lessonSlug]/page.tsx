"use client"

import * as React from "react"
import Link from "next/link"
import { ArrowLeft, ArrowRight, Check } from "lucide-react"
import { useQuery } from "@tanstack/react-query"
import { api } from "@/lib/api"
import { EmptyState, ErrorState, ListSkeleton } from "@/components/page/kit"
import { EnrollCta } from "@/components/learn/EnrollCta"
import { LessonPlayer } from "@/components/learn/LessonPlayer"
import { lessonHref, useMembership, usePublicCourse } from "@/components/learn/public"

interface L { id: string; title: string; type: string; order: number; isPreview?: boolean; content?: string; videoUrl?: string; completed?: boolean }
interface M { id: string; title: string; order: number; lessons: L[] }

export default function LessonPage({ params }: { params: Promise<{ orgSlug: string; courseSlug: string; lessonSlug: string }> }) {
  const { orgSlug, courseSlug, lessonSlug: lessonId } = React.use(params)
  const course = usePublicCourse(orgSlug, courseSlug)
  const { isActiveWorkspace } = useMembership(orgSlug)
  const courseId: string | undefined = course.data?.id

  const mine = useQuery({ queryKey: ["learn", "course", courseId], queryFn: () => api.learner.myCourse(courseId!), enabled: Boolean(courseId) && isActiveWorkspace, retry: false })
  const enrolled = mine.isSuccess && Boolean(mine.data?.enrollment)
  const lessonQ = useQuery({ queryKey: ["lesson", lessonId], queryFn: () => api.learner.getLesson(lessonId), enabled: enrolled, retry: false })

  if (course.isLoading) return <div className="mx-auto w-full max-w-5xl p-8"><ListSkeleton rows={4} label="Loading lesson" /></div>
  if (course.isError) return <div className="mx-auto w-full max-w-5xl p-8"><ErrorState error={course.error} onRetry={() => void course.refetch()} /></div>

  const c = course.data
  if (!c) return null
  const slug: string = c.slug ?? courseSlug
  const outlineSrc: M[] = (enrolled ? mine.data?.modules : c.modules) ?? []
  const modules = [...outlineSrc].sort((a, b) => a.order - b.order)
  const flat = modules.flatMap((m) => [...m.lessons].sort((a, b) => a.order - b.order))
  const idx = flat.findIndex((l) => l.id === lessonId)
  const prev = idx > 0 ? flat[idx - 1] : undefined
  const next = idx >= 0 ? flat[idx + 1] : undefined
  const previewLesson = (c.modules as M[]).flatMap((m) => m.lessons).find((l) => l.id === lessonId && l.isPreview)

  let body: React.ReactNode
  if (enrolled) {
    body = lessonQ.isLoading ? <ListSkeleton rows={3} label="Loading lesson" /> : lessonQ.isError ? <ErrorState error={lessonQ.error} onRetry={() => void lessonQ.refetch()} /> : lessonQ.data ? <LessonPlayer key={lessonId} lesson={lessonQ.data} /> : null
  } else if (mine.isLoading && isActiveWorkspace) {
    body = <ListSkeleton rows={3} label="Loading lesson" />
  } else if (previewLesson) {
    body = (<div className="space-y-6"><LessonPlayer lesson={{ ...previewLesson, type: previewLesson.type as "TEXT" | "VIDEO" }} previewOnly /><div className="rounded-2xl border border-border bg-card p-5"><p className="mb-3 text-sm">This is a free preview. Enroll to access the whole course.</p><EnrollCta orgSlug={orgSlug} courseId={c.id} courseSlug={slug} enrolled={false} firstLessonId={flat[0]?.id} /></div></div>)
  } else {
    body = (<EmptyState title="Enroll to view this lesson" description="This lesson is available to enrolled learners." action={<EnrollCta orgSlug={orgSlug} courseId={c.id} courseSlug={slug} enrolled={false} firstLessonId={flat[0]?.id} />} />)
  }

  const canNavigate = enrolled || previewLesson
  return (
    <div className="mx-auto grid w-full max-w-7xl gap-8 px-4 py-8 md:px-6 lg:grid-cols-[18rem_1fr]">
      <nav aria-label="Course outline" className="space-y-4 lg:sticky lg:top-4 lg:self-start">
        <Link href={`/${orgSlug}/course/${slug}`} className="text-sm font-semibold hover:underline">{c.title}</Link>
        {modules.map((m) => (
          <div key={m.id}>
            <p className="mb-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground">{m.title}</p>
            <ul className="space-y-0.5">
              {[...m.lessons].sort((a, b) => a.order - b.order).map((l) => (
                <li key={l.id}>
                  <Link href={lessonHref(orgSlug, slug, l.id)} aria-current={l.id === lessonId ? "page" : undefined} className={`flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${l.id === lessonId ? "bg-primary/10 font-medium text-primary" : "text-muted-foreground hover:bg-accent hover:text-foreground"}`}>
                    <span className="flex-1 truncate">{l.title}</span>{l.completed ? <Check className="h-3.5 w-3.5 text-green-600" aria-label="Completed" /> : null}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>
      <div className="min-w-0 space-y-8">
        {body}
        {canNavigate ? (
          <div className="flex justify-between border-t border-border pt-4">
            {prev ? <Link href={lessonHref(orgSlug, slug, prev.id)} className="inline-flex items-center gap-2 text-sm font-medium hover:underline"><ArrowLeft className="h-4 w-4" aria-hidden /> {prev.title}</Link> : <span />}
            {next ? <Link href={lessonHref(orgSlug, slug, next.id)} className="inline-flex items-center gap-2 text-sm font-medium hover:underline">{next.title} <ArrowRight className="h-4 w-4" aria-hidden /></Link> : <span />}
          </div>
        ) : null}
      </div>
    </div>
  )
}
