"use client"

import * as React from "react"
import Link from "next/link"
import { ArrowLeft, ArrowRight, Check, ChevronDown } from "lucide-react"
import { useQuery } from "@tanstack/react-query"
import { api } from "@/lib/api"
import { Button } from "@/components/ui/button"
import { EmptyState, ErrorState, ListSkeleton } from "@/components/page/kit"
import { EnrollCta } from "@/components/learn/EnrollCta"
import { LessonPlayer, type PlayerLesson } from "@/components/learn/LessonPlayer"
import { lessonHref, sortOutline, useMyCourse, usePublicCourse } from "@/components/learn/public"

export default function LessonPage({ params }: { params: Promise<{ orgSlug: string; courseSlug: string; lessonSlug: string }> }) {
  const { orgSlug, courseSlug, lessonSlug: lessonId } = React.use(params)
  const [outlineOpen, setOutlineOpen] = React.useState(false)
  const course = usePublicCourse(orgSlug, courseSlug)
  const mine = useMyCourse(orgSlug, course.data?.id)
  const enrolled = mine.enrolled
  const lessonQ = useQuery({ queryKey: ["lesson", lessonId], queryFn: () => api.learner.getLesson(lessonId), enabled: enrolled, retry: false })

  // Content that is already on screen stays there when a background refresh fails: a learner may be typing.
  const c = course.data
  if (!c) return <div className="mx-auto w-full max-w-5xl p-4 md:p-8">{course.isError ? <ErrorState error={course.error} onRetry={() => void course.refetch()} /> : <ListSkeleton rows={4} label="Loading lesson" />}</div>

  const slug: string = c.slug ?? courseSlug
  const modules = enrolled ? mine.modules : sortOutline(c.modules)
  const flat = modules.flatMap((m) => m.lessons)
  const idx = flat.findIndex((l) => l.id === lessonId)
  const prev = idx > 0 ? flat[idx - 1] : undefined
  const next = idx >= 0 ? flat[idx + 1] : undefined
  const previewLesson = c.modules.flatMap((m) => m.lessons).find((l) => l.id === lessonId && l.isPreview)

  const refreshLessonMedia = async () => (await lessonQ.refetch({ throwOnError: true })).data?.media
  const refreshPreviewMedia = async () => (await course.refetch({ throwOnError: true })).data?.modules.flatMap((m) => m.lessons).find((l) => l.id === lessonId)?.media

  let body: React.ReactNode
  if (enrolled) {
    body = lessonQ.data ? <LessonPlayer key={lessonId} lesson={lessonQ.data} onRefreshMedia={refreshLessonMedia} /> : lessonQ.isError ? <ErrorState error={lessonQ.error} onRetry={() => void lessonQ.refetch()} /> : <ListSkeleton rows={3} label="Loading lesson" />
  } else if (mine.isLoading) {
    body = <ListSkeleton rows={3} label="Loading lesson" />
  } else if (mine.error) {
    body = <ErrorState error={mine.error} onRetry={() => void mine.refetch()} />
  } else if (previewLesson) {
    body = (<div className="space-y-6"><LessonPlayer key={lessonId} lesson={{ ...previewLesson, type: previewLesson.type as PlayerLesson["type"] }} previewOnly onRefreshMedia={refreshPreviewMedia} /><div className="rounded-2xl border border-border bg-card p-5"><p className="mb-3 text-sm">This is a free preview. Enroll to access the whole course.</p><EnrollCta orgSlug={orgSlug} courseId={c.id} courseSlug={slug} enrolled={false} firstLessonId={flat[0]?.id} /></div></div>)
  } else {
    body = (<EmptyState title="Enroll to view this lesson" description="This lesson is available to enrolled learners." action={<EnrollCta orgSlug={orgSlug} courseId={c.id} courseSlug={slug} enrolled={false} firstLessonId={flat[0]?.id} />} />)
  }

  const canNavigate = enrolled || previewLesson
  return (
    <div className="mx-auto grid w-full max-w-7xl gap-6 px-4 py-6 md:px-6 lg:grid-cols-[18rem_1fr] lg:gap-8 lg:py-8">
      <nav aria-label="Course outline" className="min-w-0 space-y-3 lg:sticky lg:top-4 lg:max-h-[calc(100vh-2rem)] lg:self-start lg:overflow-y-auto">
        <Link href={`/${orgSlug}/course/${slug}`} className="block break-words text-sm font-semibold hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{c.title}</Link>
        <Button type="button" variant="outline" className="w-full justify-between lg:hidden" aria-expanded={outlineOpen} aria-controls="course-outline" onClick={() => setOutlineOpen((o) => !o)}>
          <span>Course outline{" "}{idx >= 0 ? <span className="font-normal text-muted-foreground">(lesson {idx + 1} of {flat.length})</span> : null}</span>
          <ChevronDown className={outlineOpen ? "rotate-180" : ""} aria-hidden />
        </Button>
        <div id="course-outline" className={`space-y-4 lg:block ${outlineOpen ? "" : "hidden"}`}>
          {modules.map((m) => (
            <div key={m.id}>
              <p className="mb-1 break-words text-xs font-semibold uppercase tracking-wider text-muted-foreground">{m.title}</p>
              <ul className="space-y-0.5">
                {m.lessons.map((l) => (
                  <li key={l.id}>
                    <Link href={lessonHref(orgSlug, slug, l.id)} onClick={() => setOutlineOpen(false)} aria-current={l.id === lessonId ? "page" : undefined} className={`flex min-h-10 items-center gap-2 rounded-lg px-3 py-1.5 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring ${l.id === lessonId ? "bg-accent font-medium text-foreground" : "text-muted-foreground hover:bg-accent hover:text-foreground"}`}>
                      <span className="min-w-0 flex-1 truncate">{l.title}</span>{l.completed ? <><Check className="h-3.5 w-3.5 shrink-0 text-success" aria-hidden /><span className="sr-only">(completed)</span></> : null}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </nav>
      <div className="min-w-0 space-y-8">
        {body}
        {canNavigate ? (
          <div className="flex justify-between gap-4 border-t border-border pt-4">
            {prev ? <Link href={lessonHref(orgSlug, slug, prev.id)} aria-label={`Previous lesson: ${prev.title}`} className="inline-flex min-h-10 min-w-0 items-center gap-2 text-sm font-medium hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><ArrowLeft className="h-4 w-4 shrink-0" aria-hidden /> <span className="truncate">{prev.title}</span></Link> : <span />}
            {next ? <Link href={lessonHref(orgSlug, slug, next.id)} aria-label={`Next lesson: ${next.title}`} className="inline-flex min-h-10 min-w-0 items-center gap-2 text-sm font-medium hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><span className="truncate">{next.title}</span> <ArrowRight className="h-4 w-4 shrink-0" aria-hidden /></Link> : <span />}
          </div>
        ) : null}
      </div>
    </div>
  )
}
