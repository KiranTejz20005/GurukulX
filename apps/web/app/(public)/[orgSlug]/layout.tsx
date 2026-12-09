"use client"

import * as React from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { useAuth } from "@/hooks/useAuth"
import { usePublicOrg } from "@/components/learn/public"

export default function PublicAcademyLayout({ children, params }: { children: React.ReactNode; params: Promise<{ orgSlug: string }> }) {
  const { orgSlug } = React.use(params)
  const pathname = usePathname()
  const { status, user } = useAuth()
  const org = usePublicOrg(orgSlug)
  const brand = org.data?.branding ?? {}
  const brandName: string = brand.displayName || org.data?.name || orgSlug
  const next = encodeURIComponent(pathname)

  return (
    <div className="flex min-h-screen flex-col bg-background font-sans" style={{ fontFamily: brand.fontFamily || undefined }}>
      <header className="border-b border-border bg-card">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 md:px-6">
          <Link href={`/${orgSlug}`} className="flex items-center gap-2 rounded text-xl font-bold tracking-tight focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            {brand.logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={brand.logoUrl} alt="" className="h-8 w-8 rounded-lg object-contain" />
            ) : (
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary font-bold text-primary-foreground" style={brand.primaryColor ? { background: brand.primaryColor } : undefined} aria-hidden>{brandName.charAt(0).toUpperCase()}</span>
            )}
            {brandName}
          </Link>
          <nav aria-label="Academy" className="hidden items-center gap-6 md:flex">
            <Link href={`/${orgSlug}`} className="text-sm font-medium text-muted-foreground hover:text-foreground">Courses</Link>
            <Link href={`/${orgSlug}/about`} className="text-sm font-medium text-muted-foreground hover:text-foreground">About</Link>
          </nav>
          <div className="flex items-center gap-4">
            {status === "authenticated" ? (
              <Link href="/learn" className="text-sm font-medium hover:text-primary">{user?.name ? `${user.name} - My learning` : "My learning"}</Link>
            ) : status === "unauthenticated" ? (
              <Link href={`/login?next=${next}`} className="text-sm font-medium hover:text-primary">Log in</Link>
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
        <div className="mx-auto max-w-7xl px-4 text-center text-sm text-muted-foreground md:px-6">&copy; {new Date().getFullYear()} {brandName}. Powered by GurukulX.</div>
      </footer>
    </div>
  )
}
