"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { Award, BookOpen, Compass, GraduationCap, ShieldCheck, Users } from "lucide-react"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { api } from "@/lib/api"
import { FormError, ListSkeleton, SubmitButton, inputClass, useRole } from "@/components/page/kit"

const TEMPLATES = [
  { id: "product-101", title: "Product 101", description: "Teach customers the basics of your product.", icon: GraduationCap, type: "SELF_PACED", modules: ["Getting started", "Core features", "Next steps"] },
  { id: "onboarding", title: "Employee onboarding", description: "Get new hires productive in their first week.", icon: Users, type: "SELF_PACED", modules: ["Welcome", "Tools and access", "First week plan"] },
  { id: "expert", title: "Deep-dive course", description: "Turn learners into experts on a niche.", icon: Award, type: "SELF_PACED", modules: ["Foundations", "Advanced techniques", "Capstone"] },
  { id: "compliance", title: "Compliance training", description: "Recurring training with expiry and tracking.", icon: ShieldCheck, type: "COMPLIANCE", modules: ["Policy overview", "Assessment"] },
  { id: "hobby", title: "Skill masterclass", description: "Teach a practical skill step by step.", icon: Compass, type: "SELF_PACED", modules: ["Equipment", "Basics", "Practice"] },
  { id: "blank", title: "Blank course", description: "Start from scratch.", icon: BookOpen, type: "SELF_PACED", modules: [] as string[] },
]

export default function DashboardHome() {
  const router = useRouter()
  const qc = useQueryClient()
  const { role, isStaff } = useRole()
  const [templateId, setTemplateId] = React.useState("blank")
  const [title, setTitle] = React.useState("")
  const [description, setDescription] = React.useState("")

  const [started, setStarted] = React.useState<{ id: string; modules: number } | null>(null)

  React.useEffect(() => {
    if (role === "STUDENT") router.replace("/learn")
  }, [role, router])

  const create = useMutation({
    mutationFn: async () => {
      const t = TEMPLATES.find((x) => x.id === templateId) ?? TEMPLATES[TEMPLATES.length - 1]!
      const details = { title: title.trim(), description: description.trim() }
      let id = started?.id
      if (id) await api.courses.update(id, details)
      else id = (await api.courses.create({ title: details.title, description: details.description || undefined, type: t.type })).id
      // Remembered so that trying again after a failure continues with this course instead of making a second one.
      let done = started?.modules ?? 0
      setStarted({ id, modules: done })
      for (const m of t.modules.slice(done)) {
        await api.modules.create(id, { title: m })
        setStarted({ id, modules: ++done })
      }
      return { id }
    },
    onSuccess: (c) => { void qc.invalidateQueries({ queryKey: ["courses"] }); router.push(`/courses/${c.id}/builder`) },
  })

  if (!isStaff) return <ListSkeleton />

  return (
    <div className="mx-auto max-w-4xl space-y-8 py-4">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Create a course</h1>
        <p className="mt-2 text-muted-foreground">Pick a starting outline, name your course, and continue in the builder.</p>
      </div>
      <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); if (title.trim() && !create.isPending) create.mutate() }}>
        <fieldset disabled={started !== null}>
          <legend className="mb-3 text-sm font-semibold">Starting outline</legend>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {TEMPLATES.map((t) => (
              <label key={t.id} className={`flex cursor-pointer flex-col gap-2 rounded-xl border p-4 focus-within:ring-2 focus-within:ring-ring ${templateId === t.id ? "border-primary bg-primary/5" : "border-border bg-card hover:border-primary/50"}`}>
                <input type="radio" name="template" className="sr-only" value={t.id} checked={templateId === t.id} onChange={() => setTemplateId(t.id)} />
                <t.icon className="h-6 w-6 text-primary" aria-hidden />
                <span className="text-sm font-semibold">{t.title}</span>
                <span className="text-xs text-muted-foreground">{t.description}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <div className="space-y-1.5">
          <label htmlFor="home-title" className="text-sm font-medium">Course title</label>
          <input id="home-title" className={inputClass} value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} required />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="home-desc" className="text-sm font-medium">Description (optional)</label>
          <textarea id="home-desc" rows={3} className={inputClass} value={description} onChange={(e) => setDescription(e.target.value)} />
        </div>
        <FormError error={create.error} />
        <SubmitButton pending={create.isPending} pendingLabel="Creating..." disabled={!title.trim()}>Create and open builder</SubmitButton>
      </form>
    </div>
  )
}
