"use client"

import { CopyButton } from "@/components/page/kit"
import { NODE_EXAMPLE } from "./verify-example"

const code = "rounded bg-muted px-1 py-0.5 font-mono text-xs text-foreground"

export function WebhookDocs() {
  return (
    <section aria-labelledby="webhook-docs" className="mt-10 space-y-6 rounded-xl border border-border bg-card p-4 text-sm sm:p-6">
      <h2 id="webhook-docs" className="text-lg font-semibold">How webhooks work</h2>

      <div className="space-y-2">
        <h3 className="font-semibold">The request</h3>
        <p>Each event is a POST request with a JSON body that contains <code className={code}>id</code>, <code className={code}>type</code>, <code className={code}>createdAt</code>, <code className={code}>workspace</code> and <code className={code}>data</code>. It carries these headers:</p>
        <dl className="space-y-2">
          <div><dt><code className={code}>X-GurukulX-Event</code></dt><dd className="text-muted-foreground">The event type, for example course.completed. Test events use webhook.test.</dd></div>
          <div><dt><code className={code}>X-GurukulX-Delivery</code></dt><dd className="text-muted-foreground">The id of the delivery. Automatic retries keep it; resending creates a new one.</dd></div>
          <div><dt><code className={`${code} break-all`}>X-GurukulX-Signature: t=&lt;unix seconds&gt;,v1=&lt;hex hmac&gt;</code></dt><dd className="text-muted-foreground">Proves that the request comes from GurukulX.</dd></div>
        </dl>
      </div>

      <div className="space-y-2">
        <h3 className="font-semibold">Answers and retries</h3>
        <ul className="list-disc space-y-1 pl-5">
          <li>Answer with any 2xx status within 10 seconds. Anything else counts as a failure, including redirects, which are not followed.</li>
          <li>A failed delivery is tried up to 6 times in total. The waits between attempts are 30 seconds, 2 minutes, 8 minutes, 32 minutes and 2 hours 8 minutes, so about 2 hours 50 minutes altogether. After that it is marked as failed.</li>
          <li>The same event can arrive more than once. Use the <code className={code}>id</code> in the body to ignore repeats; it stays the same when you resend a delivery.</li>
          <li>Finished deliveries are removed from the history after 30 days.</li>
        </ul>
      </div>

      <div className="space-y-2">
        <h3 className="font-semibold">Verify the signature</h3>
        <ol className="list-decimal space-y-1 pl-5">
          <li>Take <code className={code}>t</code> and <code className={code}>v1</code> from the signature header.</li>
          <li>Compute HMAC-SHA256 of <code className={code}>&lt;t&gt;.&lt;raw body&gt;</code>. The key is the full signing secret, including <code className={code}>whsec_</code>.</li>
          <li>Compare it with <code className={code}>v1</code> in constant time, and refuse old timestamps. Every attempt is signed with the current time.</li>
        </ol>
        <pre tabIndex={0} aria-label="Node.js example" className="max-h-96 overflow-auto rounded-lg border border-border bg-muted/40 p-3 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><code>{NODE_EXAMPLE}</code></pre>
        <CopyButton text={NODE_EXAMPLE} label="Copy example" />
      </div>
    </section>
  )
}
