"use client"

import * as React from "react"
import Link from "next/link"
import { useParams } from "next/navigation"
import { ArrowLeft, Printer } from "lucide-react"
import { useQuery } from "@tanstack/react-query"
import { api, type CertificateDetail } from "@/lib/api"
import { useAuth } from "@/hooks/useAuth"
import { Button } from "@/components/ui/button"
import { CopyButton, EmptyState, ErrorState, ListSkeleton } from "@/components/page/kit"
import { CertificateIcon, certificateNotice, certificateState, decodeParam, longDate, verifyHref, verifyUrl } from "@/components/learn/certificate"
import { isNotFound } from "@/components/learn/public"

/**
 * Prints the certificate and nothing else, on one landscape page: everything that neither contains the sheet
 * nor belongs to it is removed, and the elements around it lose their layout. Rendered only on this page, so
 * the page size does not affect how other pages print.
 */
const PRINT_CSS = `
@page { size: landscape; margin: 10mm; }
@media print {
  html, body { background: white !important; }
  body *:not(:has([data-certificate])):not([data-certificate]):not([data-certificate] *) { display: none !important; }
  body *:has([data-certificate]) { display: block !important; position: static !important; width: auto !important; max-width: none !important; height: auto !important; min-height: 0 !important; margin: 0 !important; padding: 0 !important; overflow: visible !important; background: none !important; }
  [data-certificate] { box-sizing: border-box; width: 100% !important; height: 180mm !important; min-height: 0 !important; margin: 0 !important; overflow: hidden; border-radius: 0 !important; break-inside: avoid; print-color-adjust: exact; -webkit-print-color-adjust: exact; }
}`

/** A certificate is paper: it keeps the light theme on screen and in print. Values are those of :root in globals.css. */
const PAPER = {
  "--background": "0 0% 100%",
  "--foreground": "222 47% 11%",
  "--muted-foreground": "215 16% 40%",
  "--border": "220 13% 80%",
  colorScheme: "light",
} as React.CSSProperties

export default function CertificatePage() {
  const number = decodeParam(useParams<{ number: string }>().number)
  const { user } = useAuth()
  const q = useQuery({ queryKey: ["learn", "certificate", number], queryFn: () => api.learner.getCertificate(number) })
  const c = q.data

  // Browsers suggest the page title as the file name of the PDF.
  const title = c ? `Certificate ${c.certificateNumber}` : null
  React.useEffect(() => {
    if (!title) return
    const before = document.title
    document.title = title
    return () => { document.title = before }
  }, [title])

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link href="/certificates" className="inline-flex min-h-10 items-center gap-2 text-sm font-medium hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><ArrowLeft className="h-4 w-4" aria-hidden /> My certificates</Link>
        {c ? (
          <div className="flex flex-wrap items-center gap-2">
            <CopyButton text={verifyUrl(c.certificateNumber)} label="Copy link" />
            <Button size="sm" onClick={() => window.print()}><Printer aria-hidden /> Print or save as PDF</Button>
          </div>
        ) : null}
      </div>
      {c ? (
        <>
          <style>{PRINT_CSS}</style>
          <Sheet certificate={c} />
          {!c.user.name && c.user.id === user?.id ? <p className="text-sm">Your account has no name, so the certificate cannot show one. <Link href="/account" className="font-medium underline underline-offset-4 hover:no-underline">Add your name</Link></p> : null}
          <p className="text-sm text-muted-foreground">Anyone with the link can check this certificate without signing in. <Link href={verifyHref(c.certificateNumber)} className="font-medium text-foreground underline underline-offset-4 hover:no-underline">Open the verification page</Link></p>
        </>
      ) : isNotFound(q.error) ? (
        <EmptyState title="Certificate not found" description="Check the address. You can open your own certificates only, in the workspace that issued them." />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : (
        <ListSkeleton rows={3} label="Loading certificate" />
      )}
    </div>
  )
}

function Sheet({ certificate: c }: { certificate: CertificateDetail }) {
  const [logoFailed, setLogoFailed] = React.useState(false)
  const logoUrl = c.organization.branding?.logoUrl
  const state = certificateState(c)
  const notice = certificateNotice(state, c.expiresAt)
  const title = c.course.title
  return (
    <article data-certificate aria-label="Certificate" style={PAPER} className="flex min-h-[32rem] flex-col items-center justify-between gap-6 rounded-xl border border-border bg-background p-6 text-center text-foreground sm:p-10">
      <header className="flex max-w-full flex-col items-center gap-3">
        {logoUrl && !logoFailed ? (
          // Workspace logos come from any host, so next/image (which needs an allow-list) does not fit.
          // eslint-disable-next-line @next/next/no-img-element
          <img src={logoUrl} alt="" onError={() => setLogoFailed(true)} className="h-14 max-w-48 object-contain" />
        ) : null}
        <p className="max-w-full text-lg font-semibold [overflow-wrap:anywhere]">{c.organization.name}</p>
      </header>
      <div className="flex max-w-3xl flex-col items-center gap-3">
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Certificate of completion</h1>
        <p className="text-sm text-muted-foreground">This certifies that</p>
        <p className="max-w-full text-2xl font-semibold [overflow-wrap:anywhere] sm:text-4xl">{c.user.name || "Name not provided"}</p>
        <p className="text-sm text-muted-foreground">completed the course</p>
        <p className={`max-w-full font-semibold [overflow-wrap:anywhere] ${title.length > 90 ? "text-lg" : "text-xl sm:text-2xl"}`}>{title}</p>
      </div>
      {notice ? <p className="flex items-center gap-2 rounded-lg border border-foreground px-4 py-2 text-sm font-medium"><CertificateIcon state={state} /> {notice}</p> : null}
      <footer className="w-full space-y-4 border-t border-border pt-4 text-sm">
        <dl className="flex flex-wrap justify-center gap-x-10 gap-y-3">
          <div><dt className="text-muted-foreground">Issued</dt><dd className="font-medium">{longDate(c.issuedAt)}</dd></div>
          {c.expiresAt ? <div><dt className="text-muted-foreground">Valid until</dt><dd className="font-medium">{longDate(c.expiresAt)}</dd></div> : null}
          <div><dt className="text-muted-foreground">Certificate number</dt><dd className="break-all font-mono font-medium">{c.certificateNumber}</dd></div>
        </dl>
        <p className="text-muted-foreground">Verify at <span className="break-all text-foreground">{verifyUrl(c.certificateNumber)}</span></p>
      </footer>
    </article>
  )
}
