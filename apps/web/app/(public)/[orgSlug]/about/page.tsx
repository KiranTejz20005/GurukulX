"use client"

import * as React from "react"
import Link from "next/link"
import { ErrorState, ListSkeleton } from "@/components/page/kit"
import { usePublicOrg } from "@/components/learn/public"

export default function AboutPage({ params }: { params: Promise<{ orgSlug: string }> }) {
  const { orgSlug } = React.use(params)
  const org = usePublicOrg(orgSlug)
  if (org.isLoading) return <div className="mx-auto w-full max-w-3xl p-8"><ListSkeleton rows={2} label="Loading" /></div>
  if (org.isError) return <div className="mx-auto w-full max-w-3xl p-8"><ErrorState error={org.error} onRetry={() => void org.refetch()} /></div>
  if (!org.data) return null
  const brand = org.data.branding ?? {}
  return (
    <div className="mx-auto w-full max-w-3xl space-y-6 px-4 py-16 md:px-6">
      <h1 className="text-4xl font-extrabold tracking-tight">About {brand.displayName || org.data.name}</h1>
      {brand.tagline ? <p className="text-lg text-muted-foreground">{brand.tagline}</p> : null}
      <p className="text-muted-foreground">{org.data.courseCount} published course{org.data.courseCount === 1 ? "" : "s"} available.</p>
      <Link href={`/${orgSlug}`} className="inline-block rounded-lg bg-primary px-5 py-2.5 text-sm font-medium text-primary-foreground hover:bg-primary/90">Browse courses</Link>
    </div>
  )
}
