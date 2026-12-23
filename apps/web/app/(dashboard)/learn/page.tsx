"use client"

import Link from "next/link"
import { Award, BookOpen } from "lucide-react"
import { useQuery } from "@tanstack/react-query"
import { api } from "@/lib/api"
import { useAuth } from "@/hooks/useAuth"
import { EmptyState, PageHeader, QueryState, formatDate } from "@/components/page/kit"
import { FinishCourse } from "@/components/learn/FinishCourse"
import { CertificateBadge, certificateHref, certificateState } from "@/components/learn/certificate"

const textLink = "font-medium underline underline-offset-4 hover:no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"

/** Learner home: my enrollments, certificates, and a way into the academy catalog. */
export default function LearnPage() {
  const { workspaces, workspaceId } = useAuth()
  const orgSlug = workspaces.find((w) => w.workspaceId === workspaceId)?.slug
  const enrollments = useQuery({ queryKey: ["learn", "enrollments"], queryFn: api.learner.myEnrollments })
  const certs = useQuery({ queryKey: ["learn", "certificates"], queryFn: api.learner.myCertificates })
  const items = enrollments.data?.items ?? []
  const total = enrollments.data?.total ?? items.length
  const recent = (certs.data?.items ?? []).slice(0, 5)

  return (
    <div className="space-y-10">
      <PageHeader title="My learning" description="Pick up where you left off." actions={orgSlug ? <Link href={`/${orgSlug}`} className="inline-flex h-10 items-center rounded-md border border-input px-4 text-sm font-medium hover:bg-accent">Browse catalog</Link> : null} />
      <section aria-labelledby="enrolled-h" className="space-y-4">
        <h2 id="enrolled-h" className="text-lg font-semibold">Enrolled courses</h2>
        <QueryState query={enrollments} isEmpty={items.length === 0} empty={<EmptyState icon={<BookOpen className="h-8 w-8" />} title="You are not enrolled in any course yet" description="Browse the catalog and enroll in a course to start learning." action={orgSlug ? <Link href={`/${orgSlug}`} className={`text-sm ${textLink}`}>Browse catalog</Link> : undefined} />}>
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {items.map((e) => (
              <li key={e.id} className="min-w-0 rounded-xl border border-border bg-card p-5">
                <h3 className="break-words font-semibold">{orgSlug ? <Link href={`/${orgSlug}/course/${e.course.slug ?? e.course.id}`} className="hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{e.course.title}</Link> : e.course.title}</h3>
                <div className="mt-3 h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label={`Progress in ${e.course.title}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={e.progress}><div className="h-full bg-primary" style={{ width: `${e.progress}%` }} /></div>
                <p className="mt-1 text-xs text-muted-foreground">{e.completedAt ? `Completed ${formatDate(e.completedAt)}` : `${e.progress}% complete`}</p>
                {e.progress === 100 && !e.completedAt ? <div className="mt-3"><FinishCourse courseId={e.courseId} title={e.course.title} /></div> : null}
              </li>
            ))}
          </ul>
          {total > items.length ? <p className="mt-3 text-sm text-muted-foreground">Showing your {items.length} most recent courses of {total}.</p> : null}
        </QueryState>
      </section>
      <section aria-labelledby="certs-h" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="certs-h" className="text-lg font-semibold">Certificates</h2>
          {recent.length > 0 ? <Link href="/certificates" className={`inline-flex min-h-10 items-center text-sm ${textLink}`}>All certificates</Link> : null}
        </div>
        <QueryState query={certs} isEmpty={recent.length === 0} empty={<EmptyState icon={<Award className="h-8 w-8" />} title="No certificates yet" description="Finish a course to earn a certificate." />}>
          <ul className="divide-y divide-border rounded-xl border border-border bg-card">
            {recent.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-3 text-sm">
                <Link href={certificateHref(c.certificateNumber)} className={`min-w-0 break-words ${textLink}`}>{c.course.title}</Link>
                <span className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground"><span><span className="font-mono">{c.certificateNumber}</span> - {formatDate(c.issuedAt)}</span><span className="text-foreground"><CertificateBadge state={certificateState(c)} /></span></span>
              </li>
            ))}
          </ul>
        </QueryState>
      </section>
    </div>
  )
}
