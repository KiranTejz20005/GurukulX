"use client"

import Link from "next/link"
import { API_URL } from "@/lib/config"
import { CopyButton, PageHeader, RoleGate } from "@/components/page/kit"

const linkClass = "font-medium underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
const codeClass = "rounded bg-muted px-1 py-0.5 font-mono text-xs"
const cardClass = "space-y-3 rounded-xl border border-border bg-card p-4 text-sm sm:p-6"

const ENDPOINTS = [
  ["GET /courses", "List courses", "courses:read"],
  ["GET /courses/:id", "One course with its modules and lessons", "courses:read"],
  ["POST /courses", "Create a course", "courses:write"],
  ["POST /audience/invite", "Invite a student", "audience:write"],
  ["GET /compliance/overview", "Compliance status counts", "analytics:read"],
  ["GET /analytics/landing-stats", "Views, enrollments and completions", "analytics:read"],
] as const

export default function McpPage() {
  return (
    <RoleGate roles={["ADMIN", "INSTRUCTOR"]} fallback="notice">
      <McpInfo />
    </RoleGate>
  )
}

function McpInfo() {
  const curl = `curl "${API_URL}/courses" -H "x-api-key: gk_live_YOUR_KEY"`
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader title="AI assistants and MCP" description="How AI tools and scripts can work with this workspace today." />
      <section className={cardClass}>
        <h2 className="font-semibold">Current status</h2>
        <p>GurukulX has no Model Context Protocol (MCP) server. An MCP server or script that you run yourself can call the REST API with a key, and <Link href="/webhooks" className={linkClass}>webhooks</Link> can tell your systems when something happens. Only admins can create keys and webhooks.</p>
      </section>
      <section className={cardClass}>
        <h2 className="font-semibold">Call the API with a key</h2>
        <ol className="list-decimal space-y-1 pl-5">
          <li>Create a key on the <Link href="/api-settings" className={linkClass}>API keys</Link> page. Limit it to the areas the tool needs.</li>
          <li>Send it in the <code className={codeClass}>x-api-key</code> header of every request.</li>
        </ol>
        <p>A key can do at most what an instructor can. It cannot remove members, change roles, manage keys or webhooks, or change workspace settings.</p>
        <pre tabIndex={0} aria-label="Example request" className="overflow-x-auto rounded-lg border border-border bg-muted/40 p-3 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><code>{curl}</code></pre>
        <CopyButton text={curl} label="Copy example" />
      </section>
      <section className={cardClass}>
        <h2 className="font-semibold">Useful endpoints</h2>
        <p>The scope is what a limited key needs. A write scope includes read.</p>
        <ul className="divide-y divide-border">
          {ENDPOINTS.map(([call, what, scope]) => (
            <li key={call} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2">
              <span className="min-w-0"><code className="break-all font-mono text-xs">{call}</code><span className="block text-muted-foreground">{what}</span></span>
              <code className={codeClass}>{scope}</code>
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}
