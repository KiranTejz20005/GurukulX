"use client"

import * as React from "react"
import { useParams } from "next/navigation"
import { useQuery } from "@tanstack/react-query"
import { api } from "@/lib/api"
import { longHex, readableOn } from "@/lib/brand"
import { getWebOrigin } from "@/lib/config"
import { ErrorState, ListSkeleton } from "@/components/page/kit"

interface EmbedCourse { id: string; slug?: string; title: string; description?: string | null; thumbnail?: string | null }

const DARK_QUERY = "(prefers-color-scheme: dark)"

/** The visitor's own colour scheme, for widgets whose theme is "system". */
function usePrefersDark(): boolean {
  return React.useSyncExternalStore(
    (onChange) => {
      const mq = window.matchMedia(DARK_QUERY)
      mq.addEventListener("change", onChange)
      return () => mq.removeEventListener("change", onChange)
    },
    () => window.matchMedia(DARK_QUERY).matches,
    () => true,
  )
}

/** Public iframe target for embeddable widgets (rendered from GET /widgets/embed/:id). */
export default function WidgetEmbedPage() {
  const { id } = useParams<{ id: string }>()
  const prefersDark = usePrefersDark()
  const q = useQuery({ queryKey: ["embed", id], queryFn: () => api.widgets.getPublicEmbed(id) })
  if (q.isLoading) return <div className="p-4"><ListSkeleton rows={3} label="Loading courses" /></div>
  if (q.isError) return <div className="p-4"><ErrorState error={q.error} onRetry={() => void q.refetch()} /></div>
  const w = q.data
  const courses: EmbedCourse[] = w?.courses ?? []
  const dark = w?.theme === "system" ? prefersDark : w?.theme !== "light"
  const button = longHex(w?.primaryColor) ?? "#4f46e5"
  const base = `${getWebOrigin()}/${w?.organizationSlug}/course`
  const layoutCls = w?.layout === "list" ? "flex flex-col gap-3" : w?.layout === "carousel" ? "flex gap-4 overflow-x-auto pb-2" : "grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
  return (
    <div className={`min-h-screen p-4 ${dark ? "bg-zinc-950 text-zinc-100" : "bg-white text-zinc-900"}`}>
      <h1 className="mb-4 text-lg font-semibold">{w?.organization ?? w?.name}</h1>
      {courses.length === 0 ? <p className="text-sm opacity-70">No courses to show yet.</p> : (
        <ul className={layoutCls}>
          {courses.map((c) => (
            <li key={c.id} className={`min-w-[220px] rounded-xl border p-4 ${dark ? "border-white/10 bg-white/5" : "border-zinc-200 bg-zinc-50"}`}>
              <h2 className="font-medium">{c.title}</h2>
              {c.description ? <p className="mt-1 line-clamp-2 text-sm opacity-70">{c.description}</p> : null}
              <a href={`${base}/${c.slug ?? c.id}`} target="_top" className="mt-3 inline-block rounded-lg px-3 py-1.5 text-sm font-medium" style={{ background: button, color: readableOn(button) }}>View course</a>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
