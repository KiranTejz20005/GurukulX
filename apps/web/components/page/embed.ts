import { getWebOrigin } from "@/lib/config"

const escapeAttribute = (v: string) =>
  v.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;")

export function embedUrl(id: string, origin = getWebOrigin()) {
  return `${origin}/embed/${encodeURIComponent(id)}`
}

/** HTML for other websites. The widget name is free text, so it is escaped before it becomes an attribute. */
export function embedSnippet(id: string, name = "Courses", origin = getWebOrigin()) {
  return `<iframe src="${escapeAttribute(embedUrl(id, origin))}" title="${escapeAttribute(name)}" width="100%" height="520" style="border:0;border-radius:12px;" loading="lazy"></iframe>`
}
