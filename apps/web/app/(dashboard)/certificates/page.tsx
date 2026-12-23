"use client"

import Link from "next/link"
import { Award } from "lucide-react"
import { useQuery } from "@tanstack/react-query"
import { api } from "@/lib/api"
import { EmptyState, PageHeader, QueryState, formatDate } from "@/components/page/kit"
import { CertificateBadge, certificateHref, certificateState } from "@/components/learn/certificate"

/** The signed-in person's own certificates in this workspace, whatever their role. */
export default function CertificatesPage() {
  const certs = useQuery({ queryKey: ["learn", "certificates"], queryFn: api.learner.myCertificates })
  const items = certs.data?.items ?? []
  const total = certs.data?.total ?? items.length

  return (
    <div>
      <PageHeader title="Certificates" description="The certificates you earned in this workspace." />
      <QueryState
        query={certs}
        isEmpty={items.length === 0}
        empty={<EmptyState icon={<Award className="h-8 w-8" />} title="No certificates yet" description="You get a certificate when you complete a course." action={<Link href="/learn" className="inline-flex min-h-10 items-center text-sm font-medium underline underline-offset-4 hover:no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Go to my learning</Link>} />}
      >
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((c) => (
            <li key={c.id} className="flex min-w-0 flex-col gap-3 rounded-xl border border-border bg-card p-5">
              <h2 className="break-words font-semibold">{c.course.title}</h2>
              <CertificateBadge state={certificateState(c)} />
              <dl className="grid flex-1 grid-cols-[auto_1fr] content-start gap-x-4 gap-y-1 text-sm">
                <dt className="text-muted-foreground">Issued</dt><dd>{formatDate(c.issuedAt)}</dd>
                {c.expiresAt ? <><dt className="text-muted-foreground">Valid until</dt><dd>{formatDate(c.expiresAt)}</dd></> : null}
                <dt className="text-muted-foreground">Number</dt><dd className="break-all font-mono text-xs leading-5">{c.certificateNumber}</dd>
              </dl>
              <Link href={certificateHref(c.certificateNumber)} className="inline-flex h-10 items-center justify-center rounded-md border border-input px-4 text-sm font-medium hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">View certificate{" "}<span className="sr-only">for {c.course.title}</span></Link>
            </li>
          ))}
        </ul>
        {total > items.length ? <p className="mt-4 text-sm text-muted-foreground">Showing your {items.length} most recent certificates of {total}.</p> : null}
      </QueryState>
    </div>
  )
}
