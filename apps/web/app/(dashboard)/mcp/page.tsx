"use client"

import { Terminal } from "lucide-react"
import Link from "next/link"
import { API_URL } from "@/lib/config"
import { CopyButton, PageHeader, RoleGate } from "@/components/page/kit"

export default function McpPage() {
  return (
    <RoleGate roles={["ADMIN", "INSTRUCTOR"]} fallback="notice">
      <McpInfo />
    </RoleGate>
  )
}

function McpInfo() {
  const curl = `curl ${API_URL}/courses \\\n  -H "x-api-key: gk_live_YOUR_KEY"`
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader title="AI assistants and MCP" description="How to connect AI tools and scripts to your workspace today." />
      <section className="space-y-3 rounded-xl border border-border bg-card p-6">
        <h2 className="font-semibold">Current status</h2>
        <p className="text-sm text-muted-foreground">GurukulX does not ship a hosted Model Context Protocol (MCP) server yet. What exists today is the authenticated REST API, which an MCP server or any script can call using a workspace API key.</p>
      </section>
      <section className="space-y-3 rounded-xl border border-border bg-card p-6">
        <h2 className="font-semibold">Call the API with a key</h2>
        <ol className="list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
          <li>Admins create a key on the <Link href="/api-settings" className="text-primary hover:underline">API keys</Link> page and copy it when it is shown.</li>
          <li>Send it in the <code className="rounded bg-muted px-1">x-api-key</code> header of every request.</li>
          <li>Keys act as an instructor at most; they cannot manage members or other keys.</li>
        </ol>
        <pre className="overflow-x-auto rounded-lg bg-muted/40 p-3 text-xs"><code>{curl}</code></pre>
        <CopyButton text={curl} label="Copy example" />
      </section>
      <section className="rounded-xl border border-border bg-card p-6">
        <h2 className="mb-2 flex items-center gap-2 font-semibold"><Terminal className="h-4 w-4" aria-hidden /> Useful endpoints</h2>
        <ul className="space-y-1 font-mono text-xs text-muted-foreground">
          <li>GET /courses, POST /courses</li>
          <li>GET /courses/:id (modules and lessons)</li>
          <li>POST /audience/invite</li>
          <li>GET /compliance/overview</li>
          <li>GET /analytics/landing-stats</li>
        </ul>
      </section>
    </div>
  )
}
