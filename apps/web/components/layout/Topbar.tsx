"use client"

import * as React from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { Search, ExternalLink } from "lucide-react"
import { SidebarTrigger, useSidebar } from "@/components/ui/sidebar"
import { CommandPalette } from "@/components/layout/CommandPalette"
import { useQuery } from "@tanstack/react-query"
import { api } from "@/lib/api"
import { useAuth } from "@/providers/AuthProvider"
import { NotificationsPopover } from "@/components/layout/NotificationsPopover"

/** "/" is a character first: leave it alone while someone types or while a dialog is open. */
function isBusy(target: EventTarget | null): boolean {
  if (document.querySelector('[role="dialog"]')) return true
  if (!(target instanceof HTMLElement)) return false
  return target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)
}

export function Topbar() {
  const [commandOpen, setCommandOpen] = React.useState(false)
  const [isMac, setIsMac] = React.useState(false)
  const { workspaces, workspaceId, isStaff, status } = useAuth()
  const { setOpenMobile } = useSidebar()
  const pathname = usePathname()
  const workspace = workspaces.find((w) => w.workspaceId === workspaceId) ?? null

  // The mobile menu covers the page, so it must not stay open after following one of its links.
  React.useEffect(() => {
    setOpenMobile(false)
  }, [pathname, setOpenMobile])

  // Setup progress is a staff-only widget; students never request it.
  const progress = useQuery({
    queryKey: ["setup-progress", workspaceId],
    queryFn: () => api.workspaces.getSetupProgress(),
    enabled: status === "authenticated" && isStaff,
  })
  const setupPercentage: number | null =
    typeof progress.data?.percentage === "number" ? progress.data.percentage : null

  // Detect OS for shortcut display & set up global keyboard shortcut
  React.useEffect(() => {
    setIsMac(navigator.platform.toUpperCase().indexOf("MAC") >= 0)

    const handleKeyDown = (e: KeyboardEvent) => {
      // Cmd+K or Ctrl+K
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault()
        setCommandOpen((prev) => !prev)
      } else if (e.key === "/" && !e.metaKey && !e.ctrlKey && !e.altKey && !isBusy(e.target)) {
        e.preventDefault()
        setCommandOpen(true)
      }
    }

    window.addEventListener("keydown", handleKeyDown)
    return () => window.removeEventListener("keydown", handleKeyDown)
  }, [])

  const orgName = workspace?.name || "GurukulX"
  const orgInitials = orgName.split(" ").map(w => w[0]).filter(Boolean).slice(0, 2).join("").toUpperCase() || "GX"

  return (
    <>
      <header className="h-14 bg-background/95 backdrop-blur-md border-b border-border flex items-center justify-between gap-2 px-3 sm:px-6 shrink-0 sticky top-0 z-40">
        {/* Left: Organization & Sidebar Toggle */}
        <div className="flex min-w-0 items-center gap-2 text-sm sm:gap-3">
          <SidebarTrigger className="h-10 w-10 shrink-0 sm:-ml-2" />
          <div aria-hidden className="hidden w-6 h-6 shrink-0 rounded bg-muted text-foreground sm:flex items-center justify-center text-xs font-semibold border border-border">
            {orgInitials}
          </div>
          <span className="truncate font-semibold text-foreground text-sm tracking-tight" title={orgName}>
            {orgName}
          </span>
        </div>

        {/* Right: Quick Links, Search Command, Notifications */}
        <div className="flex shrink-0 items-center gap-2 sm:gap-3">
          {isStaff && setupPercentage !== null ? (
            <Link
              href="/setup"
              aria-label={`Setup ${setupPercentage}% complete. View setup checklist`}
              title="View setup checklist"
              className="hidden h-9 min-w-9 items-center justify-center rounded-full border-2 border-primary/40 bg-primary/5 px-1 text-[11px] font-bold text-foreground hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:flex"
            >
              {setupPercentage}%
            </Link>
          ) : null}
          {workspace ? (
            <a
              href={`/${workspace.slug}`}
              target="_blank"
              rel="noreferrer"
              aria-label="Open academy in a new tab"
              title={`Open the public site of ${orgName}`}
              className="flex h-10 min-w-10 items-center justify-center gap-1.5 rounded-md px-2 text-xs font-semibold text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="hidden lg:inline">Open academy</span>
              <ExternalLink className="w-4 h-4 text-muted-foreground" aria-hidden />
            </a>
          ) : null}

          <button
            type="button"
            onClick={() => setCommandOpen(true)}
            aria-label="Search pages and actions"
            aria-haspopup="dialog"
            className="flex h-10 w-10 items-center justify-center gap-2 rounded-lg border border-border bg-muted/40 text-xs text-muted-foreground transition-colors hover:bg-muted/80 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:w-56 md:justify-between md:px-3"
          >
            <span className="flex items-center gap-2">
              <Search className="w-4 h-4" aria-hidden />
              <span className="hidden font-medium md:inline">Search pages...</span>
            </span>
            <span aria-hidden className="hidden items-center gap-1 md:flex">
              {[isMac ? "⌘" : "Ctrl", "K"].map((k) => (
                <kbd key={k} className="rounded border border-border bg-background px-1.5 py-0.5 font-sans text-[10px] font-medium">{k}</kbd>
              ))}
            </span>
          </button>

          {status === "authenticated" ? <NotificationsPopover /> : null}
        </div>
      </header>

      <CommandPalette isOpen={commandOpen} onOpenChange={setCommandOpen} />
    </>
  )
}
