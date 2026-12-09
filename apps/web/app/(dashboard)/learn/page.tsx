"use client"

import Link from "next/link"
import { Award, BookOpen } from "lucide-react"
import { useQuery } from "@tanstack/react-query"
import { api } from "@/lib/api"
import { useAuth } from "@/hooks/useAuth"
import { EmptyState, PageHeader, QueryState, formatDate } from "@/components/page/kit"

interface Enrollment { id: string; courseId: string; progress: number; completedAt?: string | null; course: { id: string; title: string; slug?: string; description?: string | null } }
interface Cert { id: string; certificateNumber: string; issuedAt: string; course?: { title: string } }

/** Learner home: my enrollments, certificates, and a way into the academy catalog. */
export default function LearnPage() {
  const { workspaces, workspaceId } = useAuth()
  const orgSlug = workspaces.find((w) => w.workspaceId === workspaceId)?.slug
  const enrollments = useQuery({ queryKey: ["learn", "enrollments"], queryFn: api.learner.myEnrollments })
  const certs = useQuery({ queryKey: ["learn", "certificates"], queryFn: api.learner.myCertificates })
  const items = (enrollments.data?.items ?? []) as Enrollment[]
  const certItems = (certs.data?.items ?? []) as Cert[]

  return (
    <div className="space-y-10">
      <PageHeader title="My learning" description="Pick up where you left off." actions={orgSlug ? <Link href={`/${orgSlug}`} className="inline-flex h-10 items-center rounded-md border border-input px-4 text-sm font-medium hover:bg-accent">Browse catalog</Link> : null} />
      <section aria-labelledby="enrolled-h" className="space-y-4">
        <h2 id="enrolled-h" className="text-lg font-semibold">Enrolled courses</h2>
        <QueryState query={enrollments} isEmpty={items.length === 0} empty={<EmptyState icon={<BookOpen className="h-8 w-8" />} title="You are not enrolled in any course yet" description="Browse the catalog and enroll in a course to start learning." action={orgSlug ? <Link href={`/${orgSlug}`} className="text-sm font-medium text-primary hover:underline">Browse catalog</Link> : undefined} />}>
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {items.map((e) => (
              <li key={e.id} className="rounded-xl border border-border bg-card p-5">
                <h3 className="font-semibold"><Link href={`/${orgSlug}/course/${e.course.slug ?? e.course.id}`} className="hover:underline">{e.course.title}</Link></h3>
                <div className="mt-3 h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label={`Progress in ${e.course.title}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={e.progress}><div className="h-full bg-primary" style={{ width: `${e.progress}%` }} /></div>
                <p className="mt-1 text-xs text-muted-foreground">{e.completedAt ? `Completed ${formatDate(e.completedAt)}` : `${e.progress}% complete`}</p>
              </li>
            ))}
          </ul>
        </QueryState>
      </section>
      <section aria-labelledby="certs-h" className="space-y-4">
        <h2 id="certs-h" className="text-lg font-semibold">Certificates</h2>
        <QueryState query={certs} isEmpty={certItems.length === 0} empty={<EmptyState icon={<Award className="h-8 w-8" />} title="No certificates yet" description="Finish a course to earn a certificate." />}>
          <ul className="divide-y divide-border rounded-xl border border-border bg-card">
            {certItems.map((c) => (<li key={c.id} className="flex items-center justify-between px-4 py-3 text-sm"><span>{c.course?.title ?? "Course"}</span><span className="text-xs text-muted-foreground"><span className="font-mono">{c.certificateNumber}</span> - {formatDate(c.issuedAt)}</span></li>))}
          </ul>
        </QueryState>
      </section>
    </div>
  )
}
