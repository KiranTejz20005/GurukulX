"use client"

import * as React from "react"
import Link from "next/link"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { api, type Course, type Tag } from "@/lib/api"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { FormError, QueryState } from "@/components/page/kit"
import { linkClass } from "@/components/people/ui"

/** Puts tags on a course. Each change is saved at once. */
export function CourseTagsDialog({ course, onClose }: { course: Course | null; onClose: () => void }) {
  return (
    <Dialog open={course !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Course tags</DialogTitle>
          <DialogDescription className="break-words">Choose the tags of {course?.title}. Changes are saved right away.</DialogDescription>
        </DialogHeader>
        {course ? <TagChoices course={course} /> : null}
        <DialogFooter><Button variant="outline" onClick={onClose}>Done</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function TagChoices({ course }: { course: Course }) {
  const qc = useQueryClient()
  const groupsQ = useQuery({ queryKey: ["tag-groups"], queryFn: api.tags.getGroups })
  const tagsQ = useQuery({ queryKey: ["tags"], queryFn: () => api.tags.getTags() })
  const query = { isLoading: groupsQ.isLoading || tagsQ.isLoading, isError: groupsQ.isError || tagsQ.isError, error: groupsQ.error ?? tagsQ.error, refetch: () => { void groupsQ.refetch(); void tagsQ.refetch() } }
  const assigned = new Set((course.tags ?? []).map((t) => t.tag?.id ?? t.tagId))
  const groups = (groupsQ.data?.items ?? []).filter((g) => g.tags?.length)
  const ungrouped = (tagsQ.data?.items ?? []).filter((t) => !t.groupId)

  const change = useMutation({
    mutationFn: (v: { tag: Tag; on: boolean }) => (v.on ? api.tags.assignTag(course.id, v.tag.id) : api.tags.removeTag(course.id, v.tag.id)),
    // Waiting for the reload keeps the boxes locked until they show what is stored.
    onSettled: () => qc.invalidateQueries({ queryKey: ["courses"] }),
  })
  const list = (id: string, title: string, note: string, tags: Tag[]) => (
    <fieldset key={id} disabled={change.isPending} className="min-w-0">
      <legend className="text-sm font-medium">{title}</legend>
      {note ? <p className="text-xs text-muted-foreground">{note}</p> : null}
      {tags.map((t) => (
        <label key={t.id} className="flex min-h-10 cursor-pointer items-center gap-3 text-sm">
          <input type="checkbox" className="h-4 w-4 shrink-0" checked={assigned.has(t.id)} onChange={(e) => change.mutate({ tag: t, on: e.target.checked })} />
          <span className="min-w-0 break-words">{t.name}</span>
        </label>
      ))}
    </fieldset>
  )
  return (
    <QueryState query={query} isEmpty={groups.length === 0 && ungrouped.length === 0} empty={<p className="text-sm">There are no tags yet. <Link href="/tags" className={linkClass}>Create tags</Link></p>}>
      <div className="min-w-0 space-y-4">
        <FormError error={change.error} />
        {groups.map((g) => list(g.id, g.name, g.selectionMode === "MULTI" ? "" : "One tag per course: choosing another replaces it.", g.tags ?? []))}
        {ungrouped.length ? list("none", "Ungrouped", "", ungrouped) : null}
      </div>
    </QueryState>
  )
}
