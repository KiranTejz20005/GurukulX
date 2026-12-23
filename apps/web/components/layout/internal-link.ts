import { safeNext } from "@/lib/route-guard"

/**
 * Path of a link that stays on this site, or null. The URL parser has the last word because it drops
 * tabs and newlines, which would let "/<tab>/evil.example" slip past a plain prefix check.
 */
export function internalPath(link: string | null | undefined): string | null {
  const path = safeNext(link, "")
  if (!path) return null
  try {
    const base = window.location.origin
    const url = new URL(path, base)
    return url.origin === base ? url.pathname + url.search + url.hash : null
  } catch {
    return null
  }
}
