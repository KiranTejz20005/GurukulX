"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import * as DialogPrimitive from "@radix-ui/react-dialog"
import { BookPlus, ExternalLink, FolderPlus, MessageSquarePlus, Search, Upload, UserPlus, UserRound, X } from "lucide-react"
import { cn } from "@/lib/utils"
import { useAuth } from "@/providers/AuthProvider"
import { filterByRole } from "@/lib/nav"
import type { Role } from "@/lib/auth-types"
import { NAV_GROUPS } from "@/components/layout/Sidebar"

interface Command {
  /** Path to open. A "#" part only tells apart actions that share a page. Also the key in the recent list. */
  id: string
  title: string
  description?: string
  icon: React.ComponentType<{ className?: string }>
  keywords?: string
  minRole?: Role
}
interface Group {
  title: string
  items: Command[]
}

const ACTIONS: Command[] = [
  { id: "/#create-course", title: "Create a course", description: "Pick an outline and a title", icon: BookPlus, keywords: "new add", minRole: "INSTRUCTOR" },
  { id: "/programs/new", title: "Create a program", description: "Group courses into one path", icon: FolderPlus, keywords: "new add track", minRole: "INSTRUCTOR" },
  { id: "/media#upload", title: "Upload media", description: "Add images, videos and documents", icon: Upload, keywords: "file video image pdf", minRole: "INSTRUCTOR" },
  { id: "/audience#invite", title: "Invite people", description: "Add learners and teammates", icon: UserPlus, keywords: "member student add", minRole: "INSTRUCTOR" },
  { id: "/community/new", title: "Create a forum", description: "Start a discussion space", icon: MessageSquarePlus, keywords: "new add discussion", minRole: "INSTRUCTOR" },
]
const ACADEMY = "academy"

/** What a page is for, and other words people may search for. Pages and roles come from the sidebar. */
const PAGE_INFO: Record<string, { description: string; keywords?: string }> = {
  "/": { description: "Start page" },
  "/dashboard": { description: "Key numbers of your academy", keywords: "overview" },
  "/stats/analytics": { description: "Visits and course activity", keywords: "stats reports" },
  "/stats/compliance": { description: "Status of required training", keywords: "stats reports expiry" },
  "/setup": { description: "Checklist to get your academy ready", keywords: "start" },
  "/learn": { description: "Courses you are enrolled in and your progress", keywords: "enrolled" },
  "/courses": { description: "Courses in this workspace", keywords: "lessons modules catalog" },
  "/programs": { description: "Courses grouped into paths", keywords: "tracks" },
  "/certificates": { description: "Certificates you have earned", keywords: "completed" },
  "/grading": { description: "Submitted assignments", keywords: "grade assignments submissions" },
  "/media": { description: "Images, videos and documents", keywords: "files storage" },
  "/tags": { description: "Labels for courses", keywords: "categories" },
  "/widgets": { description: "Course lists for other websites", keywords: "embed" },
  "/community": { description: "Discussion forums", keywords: "posts" },
  "/audience": { description: "Members and invitations", keywords: "people learners students users" },
  "/mcp": { description: "Using AI tools with the API", keywords: "assistant" },
  "/api-settings": { description: "Keys for the REST API", keywords: "api keys developer" },
  "/webhooks": { description: "Send events to your own systems", keywords: "events integration" },
  "/zapier": { description: "Automate with HTTP requests", keywords: "automation integration" },
  "/settings": { description: "Name, address and branding of the workspace", keywords: "workspace domain" },
}

const ACCOUNT: Command = {
  id: "/account", title: "Your account", description: "Name, email, password and sessions", icon: UserRound, keywords: "profile security devices",
}

const RECENT_KEY = "gurukulx_recent_commands"
const MAX_RECENT = 5

function readRecent(): string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]")
    return Array.isArray(saved) ? saved.filter((v): v is string => typeof v === "string") : []
  } catch {
    return []
  }
}
function writeRecent(ids: string[]) {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(ids))
  } catch {
    /* storage unavailable */
  }
}

function pages(role: Role | null): Command[] {
  const list = NAV_GROUPS.flatMap((g) => filterByRole(g.items, role)).flatMap((item): Command[] =>
    (item.subItems ?? [item]).map((page) => ({
      id: page.href,
      title: page.label,
      icon: item.icon as Command["icon"],
      ...PAGE_INFO[page.href],
    })),
  )
  return role ? [...list, ACCOUNT] : list
}

interface CommandPaletteProps {
  isOpen: boolean
  onOpenChange: (open: boolean) => void
}

export function CommandPalette({ isOpen, onOpenChange }: CommandPaletteProps) {
  const inputRef = React.useRef<HTMLInputElement>(null)
  return (
    <DialogPrimitive.Root open={isOpen} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/75" />
        <DialogPrimitive.Content
          onOpenAutoFocus={(e) => {
            e.preventDefault()
            inputRef.current?.focus()
          }}
          className="fixed left-1/2 top-4 z-50 flex max-h-[calc(100dvh-2rem)] w-[calc(100vw-1rem)] max-w-xl -translate-x-1/2 flex-col overflow-hidden rounded-xl border border-border bg-background shadow-2xl sm:top-[15%] sm:max-h-[70dvh]"
        >
          <DialogPrimitive.Title className="sr-only">Search pages and actions</DialogPrimitive.Title>
          <DialogPrimitive.Description className="sr-only">
            Type to filter, use the arrow keys to choose and Enter to open.
          </DialogPrimitive.Description>
          {/* Mounted only while open, so every opening starts fresh. */}
          <Palette inputRef={inputRef} close={() => onOpenChange(false)} />
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}

function Palette({ inputRef, close }: { inputRef: React.RefObject<HTMLInputElement | null>; close: () => void }) {
  const router = useRouter()
  const { role, workspaces, workspaceId } = useAuth()
  const slug = workspaces.find((w) => w.workspaceId === workspaceId)?.slug
  const baseId = React.useId()
  const [query, setQuery] = React.useState("")
  const [selected, setSelected] = React.useState(0)
  const [recent, setRecent] = React.useState(readRecent)
  const listRef = React.useRef<HTMLDivElement>(null)

  const groups = React.useMemo((): Group[] => {
    const actions = filterByRole(ACTIONS, role)
    if (slug) actions.push({ id: ACADEMY, title: "Open public academy", description: "Opens in a new tab", icon: ExternalLink, keywords: "site preview catalog" })
    const all: Group[] = [{ title: "Pages", items: pages(role) }, { title: "Actions", items: actions }]
    const terms = query.toLowerCase().split(/\s+/).filter(Boolean)
    if (terms.length === 0) {
      const known = new Map(all.flatMap((g) => g.items).map((c) => [c.id, c]))
      const items = recent.flatMap((id) => known.get(id) ?? [])
      const rest = all.map((g) => ({ ...g, items: g.items.filter((c) => !items.includes(c)) }))
      return [{ title: "Recent", items }, ...rest].filter((g) => g.items.length > 0)
    }
    const matches = (c: Command) => {
      const text = `${c.title} ${c.description ?? ""} ${c.keywords ?? ""}`.toLowerCase()
      return terms.every((t) => text.includes(t))
    }
    return all.map((g) => ({ ...g, items: g.items.filter(matches) })).filter((g) => g.items.length > 0)
  }, [role, slug, query, recent])
  const flat = groups.flatMap((g) => g.items)
  const optionId = (index: number) => `${baseId}-option-${index}`

  const run = (c: Command) => {
    writeRecent([c.id, ...recent.filter((id) => id !== c.id)].slice(0, MAX_RECENT))
    close()
    if (c.id === ACADEMY) window.open(`/${slug}`, "_blank", "noopener,noreferrer")
    else router.push(c.id.split("#")[0] ?? "/")
  }

  // On the field only: buttons next to it keep their own Enter key.
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.nativeEvent.isComposing || flat.length === 0) return
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault()
      setSelected((i) => (i + (e.key === "ArrowDown" ? 1 : flat.length - 1)) % flat.length)
    } else if (e.key === "Enter") {
      e.preventDefault()
      const c = flat[selected]
      if (c) run(c)
    }
  }

  React.useEffect(() => {
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: "nearest" })
  }, [selected, query])

  let index = -1
  return (
    <>
      <div className="flex items-center gap-2 border-b border-border pl-4 pr-2">
        <Search className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          aria-label="Search pages and actions"
          aria-expanded={flat.length > 0}
          aria-controls={`${baseId}-list`}
          aria-autocomplete="list"
          aria-activedescendant={flat.length > 0 ? optionId(selected) : undefined}
          autoComplete="off"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            setSelected(0)
          }}
          onKeyDown={onKeyDown}
          placeholder="Search pages and actions"
          className="h-12 min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground sm:text-sm"
        />
        <DialogPrimitive.Close
          aria-label="Close search"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X className="h-4 w-4" aria-hidden />
        </DialogPrimitive.Close>
      </div>

      <p role="status" className={flat.length === 0 ? "px-4 py-10 text-center text-sm text-muted-foreground" : "sr-only"}>
        {flat.length === 0 ? `No page or action matches "${query}".` : query ? `${flat.length} results` : ""}
      </p>

      <div ref={listRef} id={`${baseId}-list`} role="listbox" aria-label="Pages and actions" className="min-h-0 flex-1 overflow-y-auto p-2">
        {groups.map((g) => (
          <div key={g.title} role="group" aria-labelledby={`${baseId}-${g.title}`} className="mb-2 last:mb-0">
            <div id={`${baseId}-${g.title}`} className="px-3 py-1.5 text-xs font-semibold text-muted-foreground">{g.title}</div>
            {g.items.map((c) => {
              index += 1
              const i = index
              const active = i === selected
              return (
                <div
                  key={c.id}
                  id={optionId(i)}
                  role="option"
                  aria-selected={active}
                  onClick={() => run(c)}
                  onMouseMove={() => { if (!active) setSelected(i) }}
                  className={cn(
                    "flex cursor-pointer select-none items-center gap-3 rounded-lg px-3 py-2 text-sm",
                    active ? "bg-primary text-primary-foreground" : "text-foreground",
                  )}
                >
                  <c.icon className="h-4 w-4 shrink-0" />
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{c.title}</span>
                    {c.description ? (
                      <span className={cn("block truncate text-xs", active ? "text-primary-foreground" : "text-muted-foreground")}>{c.description}</span>
                    ) : null}
                  </span>
                </div>
              )
            })}
          </div>
        ))}
      </div>

      {recent.length > 0 && !query ? (
        <div className="border-t border-border p-1 text-right">
          <button
            type="button"
            onClick={() => {
              setRecent([])
              setSelected(0)
              writeRecent([])
              inputRef.current?.focus()
            }}
            className="h-9 rounded-md px-3 text-xs text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Clear recent
          </button>
        </div>
      ) : null}
    </>
  )
}
