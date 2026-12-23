"use client"

import Link from "next/link"
import { useParams } from "next/navigation"
import { CircleHelp } from "lucide-react"
import { useQuery } from "@tanstack/react-query"
import { api, type CertificateCheck } from "@/lib/api"
import { ErrorState, ListSkeleton } from "@/components/page/kit"
import { CertificateIcon, certificateNotice, certificateState, decodeParam, longDate } from "@/components/learn/certificate"
import { isNotFound } from "@/components/learn/public"

/** Public certificate check. Works signed out. */
export default function VerifyCertificatePage() {
  const number = decodeParam(useParams<{ number: string }>().number)
  // Never answered from a cache: a certificate can be revoked at any time.
  const q = useQuery({ queryKey: ["verify", number], queryFn: () => api.public.verifyCertificate(number), staleTime: 0, gcTime: 0, refetchOnMount: "always" })

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold tracking-tight">Certificate verification</h1>
      {q.isFetching || q.isPending ? (
        <ListSkeleton rows={3} label="Checking the certificate" />
      ) : isNotFound(q.error) ? (
        <section role="status" className="space-y-2 rounded-xl border border-border bg-card p-6">
          <h2 className="flex items-center gap-2 text-lg font-semibold"><CircleHelp className="h-6 w-6 shrink-0 text-muted-foreground" aria-hidden /> Certificate not found</h2>
          <p className="text-sm">No certificate has the number <span className="break-all font-mono">{number}</span>. Check that you copied it completely.</p>
        </section>
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : (
        <Result check={q.data} checkedAt={q.dataUpdatedAt} />
      )}
      <Link href="/verify" className="inline-flex min-h-10 items-center text-sm font-medium underline underline-offset-4 hover:no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Check another certificate</Link>
    </div>
  )
}

const HEADING = { valid: "This certificate is valid", expired: "This certificate has expired", revoked: "This certificate was revoked", invalid: "This certificate is not valid" }

function Result({ check: c, checkedAt }: { check: CertificateCheck; checkedAt: number }) {
  // The server's verdict decides; the visitor's clock may be wrong.
  const state = c.valid ? "valid" : certificateState(c) === "valid" ? "invalid" : certificateState(c)
  const notice = state === "expired" ? certificateNotice(state, c.expiresAt) : state === "revoked" ? "The organization withdrew it. Do not accept it as proof." : null
  return (
    <section role="status" className="space-y-5 rounded-xl border border-border bg-card p-6">
      <div className="space-y-1">
        <h2 className="flex items-center gap-2 text-lg font-semibold"><CertificateIcon state={state} className="h-6 w-6" /> {HEADING[state]}</h2>
        {notice ? <p className="text-sm">{notice}</p> : null}
      </div>
      <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-[auto_1fr]">
        <Row label="Recipient">{c.recipientName || "Name not provided"}</Row>
        <Row label="Course">{c.courseTitle}</Row>
        <Row label="Issued by">{c.organization}</Row>
        <Row label="Issued on">{longDate(c.issuedAt)}</Row>
        {c.expiresAt ? <Row label="Valid until">{longDate(c.expiresAt)}</Row> : null}
        <Row label="Certificate number"><span className="font-mono">{c.certificateNumber}</span></Row>
      </dl>
      <p className="text-xs text-muted-foreground">Checked {new Date(checkedAt).toLocaleString()}</p>
    </section>
  )
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="contents">
      <dt className="text-muted-foreground max-sm:-mb-3">{label}</dt>
      <dd className="min-w-0 font-medium [overflow-wrap:anywhere]">{children}</dd>
    </div>
  )
}
