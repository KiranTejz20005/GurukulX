"use client"

import * as React from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { Award, Book, ExternalLink, RefreshCw, Users } from "lucide-react"
import { useQuery } from "@tanstack/react-query"
import { api } from "@/lib/api"
import { useAuth } from "@/hooks/useAuth"
import { Button } from "@/components/ui/button"
import { EmptyState, ErrorState, ListSkeleton, PageHeader, formatDate, useRole } from "@/components/page/kit"

export default function DashboardPage() {
  const router = useRouter()
  const { user, workspaces, workspaceId } = useAuth()
  const { role, isStaff } = useRole()
  React.useEffect(() => {
    if (role === "STUDENT") router.replace("/learn")
  }, [role, router])

  const enabled = isStaff
  const stats = useQuery({ queryKey: ["dash", "stats"], queryFn: api.dash.getStats, enabled })
  const certs = useQuery({ queryKey: ["dash", "certs"], queryFn: api.dash.getRecentCertifications, enabled })
  const activity = useQuery({ queryKey: ["dash", "activity"], queryFn: api.dash.getLoginActivity, enabled })
  const orgSlug = workspaces.find((w) => w.workspaceId === workspaceId)?.slug

  if (!isStaff) return <ListSkeleton />
  const refetchAll = () => { void stats.refetch(); void certs.refetch(); void activity.refetch() }
  const refreshing = stats.isFetching || certs.isFetching || activity.isFetching
  const hour = new Date().getHours()
  const greeting = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening"

  return (
    <div className="space-y-8">
      <PageHeader
        title={`${greeting}${user?.name ? `, ${user.name.split(" ")[0]}` : ""}`}
        description="Here is how your academy is doing."
        actions={
          <>
            <Button variant="outline" size="sm" onClick={refetchAll} disabled={refreshing} aria-label="Refresh dashboard"><RefreshCw className={refreshing ? "animate-spin" : ""} aria-hidden /> Refresh</Button>
            {orgSlug ? <Link href={`/${orgSlug}`} target="_blank" className="inline-flex h-9 items-center gap-2 rounded-md border border-input px-3 text-sm font-medium hover:bg-accent"><ExternalLink className="h-4 w-4" aria-hidden /> View public site</Link> : null}
          </>
        }
      />

      {stats.isLoading ? <ListSkeleton rows={2} label="Loading statistics" /> : stats.isError ? <ErrorState error={stats.error} onRetry={() => void stats.refetch()} /> : (
        <section aria-label="Key numbers" className="grid gap-4 sm:grid-cols-3">
          {[
            { label: "Courses", value: stats.data?.numberOfCourses ?? 0, icon: Book },
            { label: "Learners", value: stats.data?.totalStudents ?? 0, icon: Users },
            { label: "Certificates issued", value: stats.data?.certificatesIssued ?? 0, icon: Award },
          ].map((s) => (
            <div key={s.label} className="rounded-xl border border-border bg-card p-5">
              <div className="flex items-center gap-2 text-sm text-muted-foreground"><s.icon className="h-4 w-4" aria-hidden /> {s.label}</div>
              <p className="mt-2 text-3xl font-bold">{s.value}</p>
            </div>
          ))}
        </section>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <section aria-labelledby="top-h" className="rounded-xl border border-border bg-card p-5">
          <h2 id="top-h" className="mb-4 font-semibold">Top courses</h2>
          {stats.isLoading ? <ListSkeleton rows={3} label="Loading courses" /> : stats.isError ? <ErrorState error={stats.error} onRetry={() => void stats.refetch()} /> : (stats.data?.topCourses ?? []).length === 0 ? (
            <EmptyState title="No courses yet" description="Create a course to see enrollments here." action={<Link href="/courses" className="text-sm font-medium text-primary hover:underline">Go to courses</Link>} />
          ) : (
            <ol className="space-y-3">
              {(stats.data?.topCourses ?? []).map((c: { id: string; title: string; enrollments: number }) => (
                <li key={c.id} className="flex items-center justify-between gap-3 text-sm"><Link href={`/courses/${c.id}/builder`} className="min-w-0 break-words hover:underline">{c.title}</Link><span className="shrink-0 text-muted-foreground">{c.enrollments} enrolled</span></li>
              ))}
            </ol>
          )}
        </section>

        <section aria-labelledby="act-h" className="rounded-xl border border-border bg-card p-5">
          <h2 id="act-h" className="font-semibold">Activity by weekday</h2>
          <p className="mb-4 text-xs text-muted-foreground">Public site visits, enrollments and completions in the last 90 days.</p>
          {activity.isLoading ? <ListSkeleton rows={3} label="Loading activity" /> : activity.isError ? <ErrorState error={activity.error} onRetry={() => void activity.refetch()} /> : (
            <ul className="space-y-2">
              {(activity.data ?? []).map((d: { day: string; count: number; percentage: number }) => (
                <li key={d.day} className="flex items-center gap-3 text-xs">
                  <span className="w-8 text-muted-foreground">{d.day}</span>
                  <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted" role="img" aria-label={`${d.day}: ${d.count}`}><div className="h-full bg-primary" style={{ width: `${d.percentage}%` }} /></div>
                  <span className="w-8 text-right">{d.count}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section aria-labelledby="cert-h" className="rounded-xl border border-border bg-card p-5">
        <h2 id="cert-h" className="mb-4 font-semibold">Recent certifications</h2>
        {certs.isLoading ? <ListSkeleton rows={3} label="Loading certifications" /> : certs.isError ? <ErrorState error={certs.error} onRetry={() => void certs.refetch()} /> : (certs.data ?? []).length === 0 ? (
          <EmptyState icon={<Award className="h-8 w-8" />} title="No certificates yet" description="Certificates appear here when learners complete a course." />
        ) : (
          <div className="overflow-x-auto"><table className="w-full text-left text-sm"><caption className="sr-only">Recent certifications</caption>
            <thead className="text-muted-foreground"><tr><th scope="col" className="py-2 font-medium">Learner</th><th scope="col" className="py-2 font-medium">Course</th><th scope="col" className="py-2 font-medium">Number</th><th scope="col" className="py-2 font-medium">Issued</th></tr></thead>
            <tbody className="divide-y divide-border">
              {(certs.data ?? []).map((c: { id: string; certificateNumber: string; issuedAt: string; user: { name?: string; email: string }; course: { title: string } }) => (
                <tr key={c.id}><td className="py-2">{c.user.name || c.user.email}</td><td className="py-2">{c.course.title}</td><td className="py-2 font-mono text-xs">{c.certificateNumber}</td><td className="py-2">{formatDate(c.issuedAt)}</td></tr>
              ))}
            </tbody></table></div>
        )}
      </section>
    </div>
  )
}
