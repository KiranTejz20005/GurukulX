"use client"

import * as React from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { ChevronLeft, Settings, Users, PenTool, ListChecks, Share2, ExternalLink } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { CopyButton, RoleGate } from "@/components/page/kit"
import { useCourse } from "@/components/builder/hooks"
import { useAuth } from "@/hooks/useAuth"
import { getWebOrigin } from "@/lib/config"

export default function CourseLayout({ children, params }: { children: React.ReactNode; params: Promise<{ courseId: string }> }) {
  const { courseId } = React.use(params)
  const pathname = usePathname()
  const { workspaces, workspaceId } = useAuth()
  const { data: course } = useCourse(courseId)
  const [shareOpen, setShareOpen] = React.useState(false)

  const orgSlug = workspaces.find((w) => w.workspaceId === workspaceId)?.slug
  const publicUrl = orgSlug ? `${getWebOrigin()}/${orgSlug}/course/${course?.slug ?? courseId}` : ""

  const tabs = [
    { name: "Builder", href: `/courses/${courseId}/builder`, icon: PenTool },
    { name: "Settings", href: `/courses/${courseId}/settings`, icon: Settings },
    { name: "People", href: `/courses/${courseId}/people`, icon: Users },
    { name: "Exercises", href: `/courses/${courseId}/exercises`, icon: ListChecks },
  ]

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <header className="z-20 flex h-16 shrink-0 items-center justify-between gap-3 border-b border-border bg-card px-4">
        <div className="flex min-w-0 items-center gap-4">
          <Link href="/courses" className="flex items-center gap-2 rounded-md p-2 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <ChevronLeft className="h-4 w-4" aria-hidden /> Courses
          </Link>
          <h1 className="truncate text-sm font-semibold">{course?.title ?? "Course"}</h1>
          {course ? (
            <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${course.published ? "bg-green-500/10 text-green-600" : "bg-amber-500/10 text-amber-600"}`}>
              {course.published ? "Published" : "Draft"}
            </span>
          ) : null}
        </div>
        <div className="flex items-center gap-3">
          <nav aria-label="Course sections" className="flex items-center gap-1">
            {tabs.map((tab) => {
              const active = pathname.startsWith(tab.href)
              return (
                <Link
                  key={tab.name}
                  href={tab.href}
                  aria-current={active ? "page" : undefined}
                  className={`flex items-center gap-2 rounded-md px-3 py-1.5 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${active ? "bg-primary/10 font-semibold text-primary" : "text-muted-foreground hover:bg-muted hover:text-foreground"}`}
                >
                  <tab.icon className="h-3.5 w-3.5" aria-hidden /> {tab.name}
                </Link>
              )
            })}
          </nav>
          <Button size="sm" onClick={() => setShareOpen(true)} disabled={!publicUrl}>
            <Share2 aria-hidden /> Share
          </Button>
        </div>
      </header>

      <Dialog open={shareOpen} onOpenChange={setShareOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Share course</DialogTitle>
            <DialogDescription>
              {course?.published ? "Anyone with this link can view the course page." : "This course is a draft, so learners will not see it until you publish it."}
            </DialogDescription>
          </DialogHeader>
          <div className="flex items-center gap-2">
            <label htmlFor="share-url" className="sr-only">Public course link</label>
            <input id="share-url" readOnly value={publicUrl} onFocus={(e) => e.currentTarget.select()} className="flex-1 rounded-lg border border-border bg-muted/30 px-3 py-2 font-mono text-xs" />
            <CopyButton text={publicUrl} label="Copy link" />
          </div>
          <a href={publicUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-xs font-medium text-primary hover:underline">
            <ExternalLink className="h-3.5 w-3.5" aria-hidden /> Open public page
          </a>
        </DialogContent>
      </Dialog>

      <main className="flex flex-1 flex-col overflow-hidden">
        <RoleGate roles={["ADMIN", "INSTRUCTOR"]} fallback="notice">{children}</RoleGate>
      </main>
    </div>
  )
}
