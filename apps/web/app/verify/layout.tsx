import type { Metadata } from "next"

// The result names a person, so search engines should not list it.
export const metadata: Metadata = { title: "Verify a certificate - GurukulX", robots: { index: false, follow: false } }

export default function VerifyLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <header className="border-b border-border bg-card">
        <div className="mx-auto flex h-16 w-full max-w-2xl items-center px-4 text-lg font-bold tracking-tight">GurukulX</div>
      </header>
      <main className="mx-auto w-full max-w-2xl flex-1 px-4 py-10">{children}</main>
    </div>
  )
}
