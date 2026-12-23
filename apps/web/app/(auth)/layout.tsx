import React from "react"
import Link from "next/link"

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-background flex flex-col items-center gap-6 p-4">
      <div className="w-full sm:px-4 sm:pt-4">
        <Link href="/about" className="w-fit text-xl font-bold tracking-tight text-foreground flex items-center gap-2">
          <div aria-hidden className="w-6 h-6 bg-primary rounded-md flex items-center justify-center">
            <div className="w-2 h-2 bg-primary-foreground rounded-sm" />
          </div>
          GurukulX
        </Link>
      </div>
      <main className="my-auto w-full max-w-[400px]">{children}</main>
      <div className="text-center text-sm text-muted-foreground">
        © {new Date().getFullYear()} GurukulX. All rights reserved.
      </div>
    </div>
  )
}
