"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"
import { Field, inputClass } from "@/components/page/kit"
import { verifyHref } from "@/components/learn/certificate"

export default function VerifyLookupPage() {
  const router = useRouter()
  const [number, setNumber] = React.useState("")
  const value = number.trim().toUpperCase()
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Verify a certificate</h1>
        <p className="mt-1 text-sm text-muted-foreground">Enter the number printed on the certificate to check whether it is genuine and still valid.</p>
      </div>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (value) router.push(verifyHref(value)) }}>
        <Field label="Certificate number" htmlFor="certificate-number" hint="For example GX-2026-0123456789AB">
          <input id="certificate-number" value={number} onChange={(e) => setNumber(e.target.value)} maxLength={100} autoComplete="off" autoCapitalize="characters" spellCheck={false} className={`${inputClass} font-mono`} />
        </Field>
        <Button type="submit" disabled={!value}>Verify</Button>
      </form>
    </div>
  )
}
