"use client"

import Link from "next/link"
import { CopyButton, PageHeader, RoleGate } from "@/components/page/kit"
import { API_URL } from "@/lib/config"

const linkClass = "font-medium underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
const codeClass = "rounded bg-muted px-1 py-0.5 font-mono text-xs"
const cardClass = "space-y-3 rounded-xl border border-border bg-card p-4 text-sm sm:p-6"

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
      <PageHeader title="Zapier and automation" description="Connect GurukulX to other tools with webhooks and the REST API." />
      <section className={cardClass}>
        <h2 className="font-semibold">Current status</h2>
        <p>There is no GurukulX app in Zapier or Make. You can still connect them with their generic webhook and HTTP steps, as described below. Only admins can create webhooks and API keys.</p>
      </section>
      <section className={cardClass}>
        <h2 className="font-semibold">Start a Zap when something happens in GurukulX</h2>
        <ol className="list-decimal space-y-1 pl-5">
          <li>In Zapier, start with a &ldquo;Webhooks by Zapier&rdquo; trigger that catches a hook, and copy the address it gives you.</li>
          <li>Add that address on the <Link href="/webhooks" className={linkClass}>Webhooks</Link> page and choose the events.</li>
          <li>Use &ldquo;Send test event&rdquo; there to give Zapier a sample.</li>
        </ol>
      </section>
      <section className={cardClass}>
        <h2 className="font-semibold">Invite a learner from a Zap</h2>
        <ol className="list-decimal space-y-1 pl-5">
          <li>Create a key on the <Link href="/api-settings" className={linkClass}>API keys</Link> page. Read and write access to members and invitations is enough.</li>
          <li>Add a &ldquo;Webhooks by Zapier&rdquo; POST action to the URL below.</li>
          <li>Add the header <code className={codeClass}>x-api-key</code> with your key and send this JSON body. A key can only invite people as students.</li>
        </ol>
        <p className="break-all font-mono text-xs">POST {url}</p>
        <pre tabIndex={0} aria-label="JSON body" className="overflow-x-auto rounded-lg border border-border bg-muted/40 p-3 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><code>{body}</code></pre>
        <div className="flex flex-wrap gap-2"><CopyButton text={url} label="Copy URL" /><CopyButton text={body} label="Copy body" /></div>
      </section>
    </div>
  )
}
