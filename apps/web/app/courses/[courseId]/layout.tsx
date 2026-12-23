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
    <div className="flex h-dvh flex-col bg-background">
      <header className="z-20 shrink-0 border-b border-border bg-card md:flex md:h-16 md:items-center md:gap-3 md:px-4">
        <div className="flex h-14 min-w-0 items-center gap-2 px-2 md:h-auto md:flex-1 md:px-0">
          <Link href="/courses" aria-label="Back to courses" className="flex h-10 shrink-0 items-center gap-2 rounded-md px-2 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <ChevronLeft className="h-4 w-4" aria-hidden /> <span className="hidden sm:inline">Courses</span>
          </Link>
          <h1 className="min-w-0 truncate text-sm font-semibold" title={course?.title}>{course?.title ?? "Course"}</h1>
          {course ? (
            <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ${course.published ? "bg-success/15" : "bg-warning/15"}`}>
              {course.published ? "Published" : "Draft"}
            </span>
          ) : null}
          <Button className="ml-auto shrink-0" variant="outline" onClick={() => setShareOpen(true)} disabled={!publicUrl}>
            <Share2 aria-hidden /> Share
          </Button>
        </div>
        <nav aria-label="Course sections" className="flex overflow-x-auto px-1 pb-1 md:gap-1 md:p-0">
          {tabs.map((tab) => {
            const active = pathname.startsWith(tab.href)
            return (
              <Link
                key={tab.name}
                href={tab.href}
                aria-current={active ? "page" : undefined}
                className={`flex min-h-10 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-md px-1.5 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring md:flex-none md:px-3 ${active ? "bg-primary/10 font-semibold text-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground"}`}
              >
                <tab.icon className="h-3.5 w-3.5 shrink-0" aria-hidden /> {tab.name}
              </Link>
            )
          })}
        </nav>
      </header>

      <Dialog open={shareOpen} onOpenChange={setShareOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Share course</DialogTitle>
            <DialogDescription>
              {course?.published ? "Anyone with this link can view the course page." : "This course is a draft, so the link only works after you publish it."}
            </DialogDescription>
          </DialogHeader>
          <div className="flex items-center gap-2">
            <label htmlFor="share-url" className="sr-only">Public course link</label>
            <input id="share-url" readOnly value={publicUrl} onFocus={(e) => e.currentTarget.select()} className="min-w-0 flex-1 rounded-lg border border-border bg-muted/30 px-3 py-2 font-mono text-xs" />
            <CopyButton text={publicUrl} label="Copy link" />
          </div>
          <a href={publicUrl} target="_blank" rel="noreferrer" className="inline-flex items-center min-h-10 gap-1.5 text-sm font-medium underline underline-offset-4 hover:no-underline">
            <ExternalLink className="h-3.5 w-3.5" aria-hidden /> Open public page
          </a>
        </DialogContent>
      </Dialog>

      <main className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        <RoleGate roles={["ADMIN", "INSTRUCTOR"]} fallback="notice">{children}</RoleGate>
      </main>
    </div>
  )
}
