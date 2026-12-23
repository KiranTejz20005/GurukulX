"use client"

import * as React from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { useAuth } from "@/hooks/useAuth"
import { brandTokens } from "@/lib/brand"
import { usePublicOrg } from "./public"

/** Header, footer and brand colors around every public page of an academy. */
export function AcademyShell({ orgSlug, children }: { orgSlug: string; children: React.ReactNode }) {
  const pathname = usePathname()
  const { status, user } = useAuth()
  const org = usePublicOrg(orgSlug)
  const brand = org.data?.branding ?? {}
  const brandName: string = brand.displayName || org.data?.name || orgSlug
  const next = encodeURIComponent(pathname)

  return (
    <div className="flex min-h-screen flex-col bg-background" style={{ ...brandTokens(brand), fontFamily: brand.fontFamily || undefined }}>
      <header className="border-b border-border bg-card">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 md:px-6">
          <Link href={`/${orgSlug}`} className="flex min-w-0 items-center gap-2 rounded text-xl font-bold tracking-tight focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            {brand.logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={brand.logoUrl} alt="" className="h-8 w-8 shrink-0 rounded-lg object-contain" />
            ) : (
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary font-bold text-primary-foreground" aria-hidden>{brandName.charAt(0).toUpperCase()}</span>
            )}
            <span className="truncate">{brandName}</span>
          </Link>
          <nav aria-label="Academy" className="hidden items-center gap-6 md:flex">
            <Link href={`/${orgSlug}`} className="text-sm font-medium text-muted-foreground hover:text-foreground">Courses</Link>
            <Link href={`/${orgSlug}/about`} className="text-sm font-medium text-muted-foreground hover:text-foreground">About</Link>
          </nav>
          <div className="flex shrink-0 items-center gap-4">
            {status === "authenticated" ? (
              <Link href="/learn" className="flex min-h-10 items-center text-sm font-medium hover:underline">{user?.name ? <span className="hidden max-w-48 truncate md:inline">{user.name}</span> : null}{user?.name ? <span className="hidden whitespace-pre md:inline"> - </span> : null}My learning</Link>
            ) : status === "unauthenticated" ? (
              <Link href={`/login?next=${next}`} className="flex min-h-10 items-center text-sm font-medium hover:underline">Log in</Link>
            ) : null}
          </div>
        </div>
      </header>
      <main className="flex flex-1 flex-col">
        {org.isError ? (
          <div role="alert" className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
            <h1 className="text-xl font-semibold">Academy not found</h1>
            <p className="text-sm text-muted-foreground">We could not find an academy at &ldquo;{orgSlug}&rdquo;. Check the address and try again.</p>
            <Link href="/" className="text-sm font-medium text-primary hover:underline">Go home</Link>
          </div>
        ) : children}
      </main>
      <footer className="border-t border-border bg-card py-8">
        {/* The header has no room for these links on a phone. */}
        <nav aria-label="Academy pages" className="mb-2 flex justify-center gap-6 md:hidden">
          <Link href={`/${orgSlug}`} className="flex min-h-10 items-center text-sm font-medium hover:underline">Courses</Link>
          <Link href={`/${orgSlug}/about`} className="flex min-h-10 items-center text-sm font-medium hover:underline">About</Link>
        </nav>
        <div className="mx-auto max-w-7xl px-4 text-center text-sm text-muted-foreground md:px-6">&copy; {new Date().getFullYear()} {brandName}. Powered by GurukulX.</div>
      </footer>
    </div>
  )
}
