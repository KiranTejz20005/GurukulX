export function formatDateTime(d?: string | null): string {
  if (!d) return "-"
  const date = new Date(d)
  return Number.isNaN(date.getTime()) ? "-" : date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })
}

/** Stored payloads are JSON text; anything else is shown as it is. */
export function prettyJson(raw: string): string {
  try {
    return JSON.stringify(JSON.parse(raw), null, 2)
  } catch {
    return raw
  }
}
