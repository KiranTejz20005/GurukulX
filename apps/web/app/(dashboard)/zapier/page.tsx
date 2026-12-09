"use client"

import Link from "next/link"
import { CopyButton, PageHeader, RoleGate } from "@/components/page/kit"
import { API_URL } from "@/lib/config"

export default function ZapierPage() {
  return (
    <RoleGate roles={["ADMIN", "INSTRUCTOR"]} fallback="notice">
      <ZapierInfo />
    </RoleGate>
  )
}

function ZapierInfo() {
  const url = `${API_URL}/audience/invite`
  const body = `{ "email": "learner@example.com", "role": "STUDENT" }`
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader title="Zapier and automation" description="Connect GurukulX to other tools using the REST API." />
      <section className="space-y-3 rounded-xl border border-border bg-card p-6">
        <h2 className="font-semibold">Current status</h2>
        <p className="text-sm text-muted-foreground">There is no native GurukulX app in Zapier or Make, and GurukulX does not send outgoing webhooks yet. You can still automate actions by having the &ldquo;Webhooks by Zapier&rdquo; step (or any HTTP step) call the API with an API key.</p>
      </section>
      <section className="space-y-3 rounded-xl border border-border bg-card p-6">
        <h2 className="font-semibold">Example: invite a learner from a Zap</h2>
        <ol className="list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
          <li>Create a key on the <Link href="/api-settings" className="text-primary hover:underline">API keys</Link> page (admins only).</li>
          <li>Add a &ldquo;Webhooks by Zapier&rdquo; POST action to the URL below.</li>
          <li>Add the header <code className="rounded bg-muted px-1">x-api-key</code> with your key and send this JSON body.</li>
        </ol>
        <p className="break-all font-mono text-xs">POST {url}</p>
        <pre className="overflow-x-auto rounded-lg bg-muted/40 p-3 text-xs"><code>{body}</code></pre>
        <div className="flex gap-2"><CopyButton text={url} label="Copy URL" /><CopyButton text={body} label="Copy body" /></div>
      </section>
    </div>
  )
}
