"use client"

import * as React from "react"
import Link from "next/link"
import { BookOpen, Search } from "lucide-react"
import { useQuery } from "@tanstack/react-query"
import { api } from "@/lib/api"
import { brandBanner } from "@/lib/brand"
import { EmptyState, ErrorState, ListSkeleton } from "@/components/page/kit"
import { usePublicOrg } from "@/components/learn/public"

interface PublicCourse { id: string; slug: string; title: string; description?: string | null; instructorName?: string | null; moduleCount: number; lessonCount: number; tags?: Array<{ name?: string; tag?: { name: string } }> }

const count = (n: number, what: string) => `${n} ${what}${n === 1 ? "" : "s"}`

export default function AcademyHomePage({ params }: { params: Promise<{ orgSlug: string }> }) {
  const { orgSlug } = React.use(params)
  const [search, setSearch] = React.useState("")
  const q = React.useDeferredValue(search.trim())
  const org = usePublicOrg(orgSlug)
  const courses = useQuery({ queryKey: ["public", "courses", orgSlug, q], queryFn: () => api.public.getCourses(orgSlug, q || undefined), retry: false })

  // One landing view per page load; failures are irrelevant to the visitor.
  React.useEffect(() => {
    api.analytics.track(orgSlug, [{ eventType: "landing_view" }]).catch(() => undefined)
  }, [orgSlug])

  const brand = org.data?.branding ?? {}
  const items = (courses.data?.items ?? []) as PublicCourse[]
  const name = brand.displayName || org.data?.name || orgSlug

  return (
    <div className="flex-1 bg-background text-foreground">
      <section className="border-b border-border/50 bg-gradient-to-b from-primary/15 via-background to-background px-4 py-16 md:px-6" style={brandBanner(brand)}>
        <div className="mx-auto max-w-4xl space-y-4 text-center">
          <h1 className="text-4xl font-extrabold tracking-tight md:text-5xl">{org.isLoading ? " " : `Welcome to ${name}`}</h1>
          {brand.tagline ? <p className="mx-auto max-w-2xl text-lg">{brand.tagline}</p> : null}
        </div>
      </section>
      <section aria-labelledby="catalog-h" className="mx-auto max-w-7xl px-4 py-10 md:px-6">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <h2 id="catalog-h" className="text-2xl font-bold">Courses</h2>
          <div className="relative w-full max-w-xs">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <label htmlFor="pub-search" className="sr-only">Search courses</label>
            <input id="pub-search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search courses" className="w-full rounded-lg border border-border bg-background py-2 pl-9 pr-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" />
          </div>
        </div>
        {courses.isLoading ? <ListSkeleton rows={3} label="Loading courses" /> : courses.isError ? <ErrorState error={courses.error} onRetry={() => void courses.refetch()} /> : items.length === 0 ? (
          <EmptyState icon={<BookOpen className="h-8 w-8" />} title={q ? "No courses match your search" : "No courses published yet"} description={q ? "Try a different search." : "Check back soon."} />
        ) : (
          <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {items.map((c) => (
              <li key={c.id} className="flex flex-col rounded-2xl border border-border bg-card p-5">
                <h3 className="text-lg font-semibold"><Link href={`/${orgSlug}/course/${c.slug || c.id}`} className="hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{c.title}</Link></h3>
                <p className="mt-1 line-clamp-3 flex-1 text-sm text-muted-foreground">{c.description || "No description."}</p>
                <p className="mt-3 text-xs text-muted-foreground">{c.instructorName ? `${c.instructorName} - ` : ""}{count(c.moduleCount, "module")}, {count(c.lessonCount, "lesson")}</p>
                <Link href={`/${orgSlug}/course/${c.slug || c.id}`} className="mt-4 rounded-lg bg-primary px-4 py-2 text-center text-sm font-medium text-primary-foreground hover:bg-primary/90">View course</Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
