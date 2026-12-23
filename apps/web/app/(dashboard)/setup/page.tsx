"use client"

import Link from "next/link"
import { BadgeCheck, BookOpen, Check, FileText, Globe, Palette, UserPlus, Users } from "lucide-react"
import { useQuery } from "@tanstack/react-query"
import { api } from "@/lib/api"
import { useAuth } from "@/hooks/useAuth"
import { PageHeader, QueryState, RoleGate, useRole } from "@/components/page/kit"

const STEPS: Record<string, { title: string; desc: string; href: string; icon: typeof BookOpen; adminOnly?: boolean }> = {
  profile: { title: "Add your name", desc: "Other members see it, and it is printed on certificates.", href: "/account", icon: UserPlus },
  org: { title: "Brand your organization", desc: "Set the name, logo, color and font of your public academy.", href: "/settings/landingpage/edit", icon: Palette, adminOnly: true },
  course: { title: "Create a course", desc: "Draft your first course to start teaching.", href: "/courses", icon: BookOpen },
  lesson: { title: "Add a lesson", desc: "Add content or a video to your course.", href: "/courses", icon: FileText },
  exercise: { title: "Add a quiz", desc: "Add a quiz lesson to check what learners understood.", href: "/courses", icon: BadgeCheck },
  publish: { title: "Publish a course", desc: "Make a course visible to learners.", href: "/courses", icon: Globe },
  audience: { title: "Invite people", desc: "Invite learners or teammates to your workspace.", href: "/audience", icon: Users },
}

export default function SetupPage() {
  return (
    <RoleGate roles={["ADMIN", "INSTRUCTOR"]} fallback="notice">
      <Setup />
    </RoleGate>
  )
}

function Setup() {
  const { workspaceId } = useAuth()
  const { isAdmin } = useRole()
  // Same key as the top bar, and always fresh here, so both show the step that was just finished.
  const query = useQuery({ queryKey: ["setup-progress", workspaceId], queryFn: api.workspaces.getSetupProgress, refetchOnMount: "always" })
  const d = query.data
  const steps: Array<{ id: string; completed: boolean }> = d?.steps ?? []
  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title="Get started" description="Finish these steps to launch your academy." />
      <QueryState query={query}>
        <div className="mb-6">
          <div className="mb-2 flex justify-between text-sm"><span>{d?.completedCount ?? 0} of {d?.totalCount ?? 0} done</span><span>{d?.percentage ?? 0}%</span></div>
          <div className="h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label="Setup progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={d?.percentage ?? 0}><div className="h-full bg-primary" style={{ width: `${d?.percentage ?? 0}%` }} /></div>
        </div>
        <ol className="space-y-3">
          {steps.map((s) => {
            const meta = STEPS[s.id]
            if (!meta) return null
            const locked = meta.adminOnly === true && !isAdmin
            const row = (
              <>
                  <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${s.completed ? "bg-success/15 text-foreground" : "bg-muted text-muted-foreground"}`}>{s.completed ? <Check className="h-5 w-5" aria-hidden /> : <meta.icon className="h-5 w-5" aria-hidden />}</span>
                  <span className="min-w-0 flex-1"><span className="block font-medium">{meta.title}{s.completed ? <span className="sr-only"> (completed)</span> : null}</span><span className="text-sm text-muted-foreground">{meta.desc}{locked ? " Only an admin can do this." : ""}</span></span>
              </>
            )
            return (
              <li key={s.id}>
                {locked ? (
                  <div className="flex items-center gap-4 rounded-xl border border-border bg-card p-4">{row}</div>
                ) : (
                  <Link href={meta.href} className="flex items-center gap-4 rounded-xl border border-border bg-card p-4 hover:border-primary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{row}</Link>
                )}
              </li>
            )
          })}
        </ol>
      </QueryState>
    </div>
  )
}
