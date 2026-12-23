"use client"

import * as React from "react"
import Link from "next/link"
import {
  Award,
  Bell,
  BookOpen,
  Check,
  CheckCheck,
  ClipboardCheck,
  FileCheck2,
  GraduationCap,
  Info,
  Key,
  Loader2,
  MessageSquare,
  RefreshCw,
  Trash2,
  Users,
  X,
} from "lucide-react"
import { cn } from "@/lib/utils"
import type { NotificationItem } from "@/lib/api"
import { Button } from "@/components/ui/button"
import { ConfirmDialog, ErrorState, FormError, formatDate, useRole } from "@/components/page/kit"
import { internalPath } from "@/components/layout/internal-link"
import { useNotifications, type NotificationFilter } from "@/hooks/useNotifications"

const ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  COURSE_CREATED: BookOpen,
  COURSE_PUBLISHED: BookOpen,
  ENROLLMENT: GraduationCap,
  QUIZ_ATTEMPT: FileCheck2,
  SUBMISSION: FileCheck2,
  GRADE: ClipboardCheck,
  CERTIFICATE: Award,
  FORUM_POST: MessageSquare,
  MEMBER_JOINED: Users,
  API_KEY: Key,
  SYSTEM: Info,
}

function timeAgo(iso: string): string {
  const seconds = Math.floor((Date.now() - new Date(iso).getTime()) / 1000)
  if (Number.isNaN(seconds)) return ""
  if (seconds < 60) return "just now"
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`
  if (seconds < 86_400) return `${Math.floor(seconds / 3600)}h ago`
  if (seconds < 7 * 86_400) return `${Math.floor(seconds / 86_400)}d ago`
  return formatDate(iso)
}

/** Where a notification leads, or null. The API links staff to `/courses/<id>`, which opens as the builder. */
function linkOf(n: NotificationItem): string | null {
  const path = internalPath(n.link)
  return path && /^\/courses\/[^/?#]+$/.test(path) ? `${path}/builder` : path
}

const iconButton =
  "flex h-10 w-10 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"

export function NotificationsPopover() {
  const [isOpen, setIsOpen] = React.useState(false)
  const [filter, setFilter] = React.useState<NotificationFilter>("all")
  const [confirm, setConfirm] = React.useState<NotificationItem | "all" | null>(null)
  const wrapperRef = React.useRef<HTMLDivElement>(null)
  const panelRef = React.useRef<HTMLDivElement>(null)
  const bellRef = React.useRef<HTMLButtonElement>(null)
  const panelId = React.useId()
  const { isAdmin } = useRole()

  const {
    notifications,
    unreadCount,
    loading,
    refreshing,
    error,
    actionError,
    refresh,
    hasMore,
    loadMore,
    loadingMore,
    loadMoreFailed,
    trim,
    markOneRead,
    markAllRead,
    deleteOne,
    clearAll,
  } = useNotifications(filter)

  const open = () => {
    setIsOpen(true)
    void refresh()
  }
  const close = React.useCallback(
    (returnFocus: boolean) => {
      setIsOpen(false)
      setFilter("all")
      trim()
      if (returnFocus) bellRef.current?.focus()
    },
    [trim],
  )

  React.useEffect(() => {
    if (isOpen) panelRef.current?.focus()
  }, [isOpen])

  // Close when the pointer or the keyboard focus goes elsewhere. The confirm dialog is not elsewhere.
  const confirming = confirm !== null
  React.useEffect(() => {
    if (!isOpen || confirming) return
    const onOutside = (e: Event) => {
      if (!wrapperRef.current?.contains(e.target as Node)) close(false)
    }
    document.addEventListener("mousedown", onOutside)
    document.addEventListener("focusin", onOutside)
    return () => {
      document.removeEventListener("mousedown", onOutside)
      document.removeEventListener("focusin", onOutside)
    }
  }, [isOpen, confirming, close])

  // The row that had focus is gone after a removal, so keep the keyboard inside the panel.
  const remove = (n: NotificationItem) => {
    if (n.userId === null) return setConfirm(n)
    deleteOne(n.id)
    panelRef.current?.focus()
  }
  const closeConfirm = () => {
    setConfirm(null)
    window.setTimeout(() => panelRef.current?.focus(), 0)
  }

  return (
    <div className="relative" ref={wrapperRef}>
      <button
        ref={bellRef}
        id="notifications-bell-btn"
        type="button"
        onClick={() => (isOpen ? close(false) : open())}
        aria-label={unreadCount > 0 ? `Notifications, ${unreadCount} unread` : "Notifications"}
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        aria-controls={isOpen ? panelId : undefined}
        className={cn(
          "relative flex h-10 w-10 items-center justify-center rounded-lg border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          isOpen
            ? "border-primary/40 bg-muted text-foreground"
            : "border-border bg-muted/30 text-muted-foreground hover:bg-muted/60 hover:text-foreground",
        )}
      >
        <Bell className="h-4 w-4" aria-hidden />
        {unreadCount > 0 ? (
          <span
            aria-hidden
            className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-bold text-primary-foreground ring-2 ring-background"
          >
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        ) : null}
      </button>

      {isOpen ? (
        <div
          ref={panelRef}
          id={panelId}
          role="dialog"
          aria-label="Notifications"
          tabIndex={-1}
          onKeyDown={(e) => {
            if (e.key === "Escape") close(true)
          }}
          className="fixed inset-x-2 top-14 z-50 flex max-h-[min(32rem,calc(100dvh-4.5rem))] flex-col overflow-hidden rounded-xl border border-border bg-popover text-popover-foreground shadow-2xl outline-none sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-96"
        >
          <div className="flex items-center justify-between gap-2 border-b border-border py-1 pl-4 pr-2">
            <h2 className="text-sm font-semibold">Notifications</h2>
            <div className="flex items-center">
              {unreadCount > 0 ? (
                <Button variant="ghost" className="px-2 text-xs" onClick={markAllRead}>
                  <CheckCheck aria-hidden /> Mark all read
                </Button>
              ) : null}
              <button type="button" onClick={() => void refresh()} disabled={refreshing} aria-label="Refresh notifications" className={iconButton}>
                <RefreshCw className="h-4 w-4" aria-hidden />
              </button>
              <button type="button" onClick={() => close(true)} aria-label="Close notifications" className={iconButton}>
                <X className="h-4 w-4" aria-hidden />
              </button>
            </div>
          </div>

          <div role="group" aria-label="Show" className="flex gap-1 border-b border-border px-3 py-1.5">
            {(["all", "unread"] as const).map((f) => (
              <button
                key={f}
                type="button"
                aria-pressed={filter === f}
                onClick={() => setFilter(f)}
                className={cn(
                  "h-9 rounded-md px-3 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  filter === f ? "bg-muted text-foreground" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {f === "all" ? "All" : `Unread (${unreadCount})`}
              </button>
            ))}
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto">
            {actionError ? <div className="p-3"><FormError error={actionError} /></div> : null}
            {loading ? (
              <p role="status" className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Loading notifications...
              </p>
            ) : notifications.length === 0 && error ? (
              <div className="p-3"><ErrorState error={error} onRetry={() => void refresh()} /></div>
            ) : notifications.length === 0 ? (
              <div className="px-4 py-10 text-center">
                <p className="text-sm font-medium">{filter === "unread" ? "No unread notifications" : "No notifications yet"}</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {filter === "unread" ? "You have read everything." : "Activity in your courses and discussions appears here."}
                </p>
              </div>
            ) : (
              <>
                {error && !loadMoreFailed ? (
                  <p role="status" className="border-b border-border px-4 py-2 text-xs text-muted-foreground">
                    Could not refresh. This list may be out of date.
                  </p>
                ) : null}
                <ul aria-label="Notifications" className="divide-y divide-border">
                  {notifications.map((n) => (
                    <Row
                      key={n.id}
                      item={n}
                      onOpen={() => {
                        if (!n.read) markOneRead(n.id)
                        close(false)
                      }}
                      onRead={() => {
                        markOneRead(n.id)
                        panelRef.current?.focus()
                      }}
                      onDelete={() => remove(n)}
                    />
                  ))}
                </ul>
                {hasMore ? (
                  <div className="p-2 text-center">
                    {loadMoreFailed ? <p role="alert" className="pb-1 text-xs">Could not load more.</p> : null}
                    <Button variant="ghost" className="w-full" onClick={loadMore} disabled={loadingMore} aria-busy={loadingMore}>
                      {loadingMore ? <Loader2 className="animate-spin" aria-hidden /> : null}
                      {loadingMore ? "Loading..." : "Show more"}
                    </Button>
                  </div>
                ) : null}
              </>
            )}
          </div>

          {isAdmin && filter === "all" && notifications.length > 0 ? (
            <div className="border-t border-border p-1 text-right">
              <Button variant="ghost" className="text-xs" onClick={() => setConfirm("all")}>
                <Trash2 aria-hidden /> Clear all
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}

      <ConfirmDialog
        open={confirming}
        onOpenChange={(o) => {
          if (!o) closeConfirm()
        }}
        title={confirm === "all" ? "Clear all notifications?" : "Delete this notification for all staff?"}
        description={
          confirm === "all"
            ? "This deletes your own notifications and the ones shared by all admins and instructors of this workspace. It cannot be undone."
            : "Admins and instructors share this notification. Deleting it removes it for all of them and cannot be undone."
        }
        confirmLabel={confirm === "all" ? "Clear all" : "Delete for all staff"}
        onConfirm={() => {
          if (confirm === "all") clearAll()
          else if (confirm) deleteOne(confirm.id)
          closeConfirm()
        }}
      />
    </div>
  )
}

function Row({
  item: n,
  onOpen,
  onRead,
  onDelete,
}: {
  item: NotificationItem
  onOpen: () => void
  onRead: () => void
  onDelete: () => void
}) {
  const href = linkOf(n)
  const Icon = ICONS[n.type] ?? Bell
  const body = (
    <>
      <Icon className={cn("mt-0.5 h-4 w-4 shrink-0", n.read ? "text-muted-foreground" : "text-foreground")} aria-hidden />
      <span className="min-w-0 flex-1">
        <span className={cn("block break-words text-sm", n.read ? "font-medium text-muted-foreground" : "font-semibold")}>
          {n.read ? null : <span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-primary" aria-hidden />}
          {n.title}
          {n.read ? null : <span className="sr-only"> (unread)</span>}
        </span>
        <span className="mt-0.5 line-clamp-3 break-words text-xs text-muted-foreground">{n.message}</span>
        <span className="mt-1 block break-words text-xs text-muted-foreground">
          {n.actorName ? `${n.actorName}, ` : null}
          <time dateTime={n.createdAt} title={new Date(n.createdAt).toLocaleString()}>{timeAgo(n.createdAt)}</time>
        </span>
      </span>
    </>
  )
  const bodyClass = "flex min-w-0 flex-1 items-start gap-3 py-3 pl-4 text-left"
  return (
    <li className={cn("flex items-start gap-1 pr-2", n.read ? null : "bg-primary/5")}>
      {href ? (
        <Link href={href} onClick={onOpen} className={cn(bodyClass, "rounded-md hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring")}>
          {body}
        </Link>
      ) : (
        <div className={bodyClass}>{body}</div>
      )}
      <div className="flex shrink-0 py-1">
        {n.read ? null : (
          <button type="button" onClick={onRead} aria-label={`Mark as read: ${n.title}`} title="Mark as read" className={iconButton}>
            <Check className="h-4 w-4" aria-hidden />
          </button>
        )}
        <button
          type="button"
          onClick={onDelete}
          aria-label={`Delete: ${n.title}`}
          title={n.userId === null ? "Delete for all staff" : "Delete"}
          className={iconButton}
        >
          <X className="h-4 w-4" aria-hidden />
        </button>
      </div>
    </li>
  )
}
