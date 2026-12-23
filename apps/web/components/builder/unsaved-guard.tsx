"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { ConfirmDialog } from "@/components/page/kit"

/** The part of the browser's Navigation API used here; browsers without it simply skip the Back button check. */
interface NavigationLike extends EventTarget {
  traverseTo: (key: string) => { finished?: Promise<unknown> } | undefined
}
interface TraverseEvent extends Event {
  navigationType: string
  destination: { key: string; sameDocument: boolean }
}

/** The in-app address a click would open in this tab, or null when the click does not leave the page. */
function leavingHref(e: MouseEvent): string | null {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return null
  const link = e.target instanceof Element ? e.target.closest<HTMLAnchorElement>("a[href]") : null
  if (!link || (link.target && link.target !== "_self") || link.hasAttribute("download")) return null
  const url = new URL(link.href, window.location.href)
  if (url.origin !== window.location.origin || url.pathname === window.location.pathname) return null
  return url.pathname + url.search + url.hash
}

/**
 * Asks before unsaved work is lost: closing or reloading the tab (browser prompt), following an in-app link, going
 * back or forward, and any action passed to `guard`. Render `dialog` somewhere in the page.
 */
export function useUnsavedGuard(dirty: boolean, description: string) {
  const router = useRouter()
  const [pending, setPending] = React.useState<{ run: () => void } | null>(null)

  React.useEffect(() => {
    if (!dirty) return
    let leaving = false
    const onUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = ""
    }
    const onClick = (e: MouseEvent) => {
      const href = leavingHref(e)
      if (!href) return
      e.preventDefault()
      e.stopPropagation()
      setPending({ run: () => router.push(href) })
    }
    const nav = (window as unknown as { navigation?: NavigationLike }).navigation
    const onNavigate = (e: Event) => {
      const { navigationType, destination } = e as TraverseEvent
      if (leaving || navigationType !== "traverse" || !e.cancelable || !destination.sameDocument) return
      e.preventDefault()
      setPending({
        run: () => {
          leaving = true
          nav?.traverseTo(destination.key)?.finished?.catch(() => { leaving = false })
        },
      })
    }
    window.addEventListener("beforeunload", onUnload)
    document.addEventListener("click", onClick, true)
    nav?.addEventListener("navigate", onNavigate)
    return () => {
      window.removeEventListener("beforeunload", onUnload)
      document.removeEventListener("click", onClick, true)
      nav?.removeEventListener("navigate", onNavigate)
    }
  }, [dirty, router])

  const guard = (run: () => void) => (dirty ? setPending({ run }) : run())
  const dialog = (
    <ConfirmDialog
      open={pending !== null}
      onOpenChange={(o) => !o && setPending(null)}
      title="Discard unsaved changes?"
      description={description}
      confirmLabel="Discard changes"
      onConfirm={() => {
        setPending(null)
        pending?.run()
      }}
    />
  )
  return { guard, dialog }
}

/** Reports an editor's unsaved state to its page, and clears it when the editor closes. */
export function useReportDirty(dirty: boolean, onDirtyChange?: (dirty: boolean) => void) {
  React.useEffect(() => {
    onDirtyChange?.(dirty)
    return () => onDirtyChange?.(false)
  }, [dirty, onDirtyChange])
}

/** What happened to the form: unsaved, just saved, or nothing to say. */
export function SaveStatus({ dirty, saved }: { dirty: boolean; saved: boolean }) {
  return (
    <span role="status" className="flex items-center gap-2 text-sm">
      {dirty ? (
        <><span className="h-2 w-2 shrink-0 rounded-full bg-warning" aria-hidden /> Unsaved changes</>
      ) : saved ? (
        <><span className="h-2 w-2 shrink-0 rounded-full bg-success" aria-hidden /> Saved</>
      ) : null}
    </span>
  )
}
