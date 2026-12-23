"use client"

import * as React from "react"
import Link from "next/link"
import { Pencil, Plus, Tag as TagIcon, Trash2 } from "lucide-react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { api, type Tag, type TagGroup } from "@/lib/api"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { ConfirmDialog, EmptyState, Field, FormError, PageHeader, QueryState, SubmitButton, inputClass, useRole } from "@/components/page/kit"
import { Notice, linkClass } from "@/components/people/ui"

type Editing = { kind: "group"; item: TagGroup | null } | { kind: "tag"; item: Tag | null; groupId?: string }
type Deleting = { kind: "group"; item: TagGroup } | { kind: "tag"; item: Tag }

export default function TagsPage() {
  const qc = useQueryClient()
  const { isStaff } = useRole()
  const [editing, setEditing] = React.useState<Editing | null>(null)
  const [deleting, setDeleting] = React.useState<Deleting | null>(null)
  const groupsQ = useQuery({ queryKey: ["tag-groups"], queryFn: api.tags.getGroups })
  const tagsQ = useQuery({ queryKey: ["tags"], queryFn: () => api.tags.getTags() })
  const groups = groupsQ.data?.items ?? []
  const tags = tagsQ.data?.items ?? []
  const [notice, setNotice] = React.useState("")
  const refresh = () => { void qc.invalidateQueries({ queryKey: ["courses"] }); void qc.invalidateQueries({ queryKey: ["tag-groups"] }); void qc.invalidateQueries({ queryKey: ["tags"] }) }
  const del = useMutation({
    mutationFn: (d: Deleting) => (d.kind === "group" ? api.tags.deleteGroup(d.item.id) : api.tags.deleteTag(d.item.id)),
    onSuccess: (_, d) => { setDeleting(null); setNotice(`"${d.item.name}" was deleted.`); refresh() },
  })
  const edit = (e: Editing) => { setNotice(""); setEditing(e) }
  const askDelete = (d: Deleting) => { del.reset(); setNotice(""); setDeleting(d) }
  const ungrouped = tags.filter((t) => !t.groupId)
  const loading = { isLoading: groupsQ.isLoading || tagsQ.isLoading, isError: groupsQ.isError || tagsQ.isError, error: groupsQ.error ?? tagsQ.error, refetch: () => { void groupsQ.refetch(); void tagsQ.refetch() } }

  return (
    <div>
      <PageHeader title="Tags" description="Organise courses with tags and tag groups." actions={isStaff ? (<><Button variant="outline" onClick={() => edit({ kind: "group", item: null })}><Plus aria-hidden /> New group</Button><Button onClick={() => edit({ kind: "tag", item: null })}><Plus aria-hidden /> New tag</Button></>) : null} />
      {notice ? <Notice className="mb-4">{notice}</Notice> : null}
      <QueryState query={loading} isEmpty={groups.length === 0 && tags.length === 0} empty={<EmptyState icon={<TagIcon className="h-8 w-8" />} title="No tags yet" description={isStaff ? "Create a tag, or a group to organise related tags." : "No tags have been created yet."} />}>
        <div className="space-y-6">
          {groups.map((g) => {
            const gt = tags.filter((t) => t.groupId === g.id)
            return (
              <section key={g.id} aria-labelledby={`g-${g.id}`} className="rounded-xl border border-border bg-card p-5">
                <div className="mb-3 flex items-start justify-between gap-3">
                  <div className="min-w-0 break-words"><h2 id={`g-${g.id}`} className="font-semibold">{g.name}</h2><p className="text-xs text-muted-foreground">{g.selectionMode === "MULTI" ? "Courses can have several tags from this group" : "Courses can have one tag from this group"}{g.description ? ` - ${g.description}` : ""}</p></div>
                  {isStaff ? (<div className="flex gap-1">
                    <Button size="sm" variant="outline" onClick={() => edit({ kind: "tag", item: null, groupId: g.id })}><Plus aria-hidden /> Tag</Button>
                    <Button size="sm" variant="ghost" aria-label={`Edit group ${g.name}`} onClick={() => edit({ kind: "group", item: g })}><Pencil aria-hidden /></Button>
                    <Button size="sm" variant="ghost" aria-label={`Delete group ${g.name}`} onClick={() => askDelete({ kind: "group", item: g })}><Trash2 aria-hidden /></Button>
                  </div>) : null}
                </div>
                <TagList tags={gt} isStaff={isStaff} onEdit={(t) => edit({ kind: "tag", item: t })} onDelete={(t) => askDelete({ kind: "tag", item: t })} />
              </section>
            )
          })}
          {ungrouped.length ? (
            <section aria-labelledby="g-none" className="rounded-xl border border-border bg-card p-5">
              <h2 id="g-none" className="mb-3 font-semibold">Ungrouped</h2>
              <TagList tags={ungrouped} isStaff={isStaff} onEdit={(t) => edit({ kind: "tag", item: t })} onDelete={(t) => askDelete({ kind: "tag", item: t })} />
            </section>
          ) : null}
        </div>
      </QueryState>
      {isStaff ? <p className="mt-6 text-sm text-muted-foreground">Assign tags to a course from the <Link href="/courses" className={linkClass}>course list</Link>.</p> : null}

      <EditDialog editing={editing} groups={groups} onClose={() => setEditing(null)} onSaved={() => { setNotice("Saved."); refresh() }} />
      <ConfirmDialog open={deleting !== null} onOpenChange={(o) => !o && setDeleting(null)} title={`Delete ${deleting?.kind} "${deleting?.item.name ?? ""}"?`} description={deleting?.kind === "group" ? "Tags in the group are kept but become ungrouped." : "The tag is removed from every course."} pending={del.isPending} error={del.error} onConfirm={() => deleting && del.mutate(deleting)} />
    </div>
  )
}

function TagList({ tags, isStaff, onEdit, onDelete }: { tags: Tag[]; isStaff: boolean; onEdit: (t: Tag) => void; onDelete: (t: Tag) => void }) {
  if (tags.length === 0) return <p className="text-sm text-muted-foreground">No tags in this group.</p>
  return (
    <ul className="flex flex-wrap gap-2">
      {tags.map((t) => (
        <li key={t.id} className="flex max-w-full items-center gap-1 rounded-full border border-border py-1 pl-3 pr-1 text-sm">
          <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: t.color ?? "#64748b" }} aria-hidden /><span className="min-w-0 break-words">{t.name}</span>
          {isStaff ? (<>
            <button type="button" aria-label={`Edit tag ${t.name}`} onClick={() => onEdit(t)} className="rounded-full p-2 text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><Pencil className="h-3 w-3" aria-hidden /></button>
            <button type="button" aria-label={`Delete tag ${t.name}`} onClick={() => onDelete(t)} className="rounded-full p-2 text-muted-foreground hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><Trash2 className="h-3 w-3" aria-hidden /></button>
          </>) : <span className="pr-2" />}
        </li>
      ))}
    </ul>
  )
}

function EditDialog({ editing, groups, onClose, onSaved }: { editing: Editing | null; groups: TagGroup[]; onClose: () => void; onSaved: () => void }) {
  return (
    <Dialog open={editing !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>{editing?.kind === "group" ? (editing.item ? "Edit group" : "New group") : editing?.item ? "Edit tag" : "New tag"}</DialogTitle><DialogDescription>{editing?.kind === "group" ? "Groups decide whether a course can have one or several of their tags." : "Tags label courses so learners can find them."}</DialogDescription></DialogHeader>
        {editing ? (editing.kind === "group" ? <GroupForm key={editing.item?.id ?? "new"} item={editing.item} onDone={() => { onSaved(); onClose() }} /> : <TagForm key={editing.item?.id ?? "new"} item={editing.item} groups={groups} defaultGroupId={editing.kind === "tag" ? editing.groupId : undefined} onDone={() => { onSaved(); onClose() }} />) : null}
      </DialogContent>
    </Dialog>
  )
}

function GroupForm({ item, onDone }: { item: TagGroup | null; onDone: () => void }) {
  const [name, setName] = React.useState(item?.name ?? "")
  const [description, setDescription] = React.useState(item?.description ?? "")
  const [mode, setMode] = React.useState(item?.selectionMode ?? "SINGLE")
  const save = useMutation({ mutationFn: () => { const b = { name: name.trim(), description: description.trim() || (item ? "" : undefined), selectionMode: mode }; return item ? api.tags.updateGroup(item.id, b) : api.tags.createGroup(b) }, onSuccess: onDone })
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (name.trim() && !save.isPending) save.mutate() }}>
      <Field label="Group name" htmlFor="tg-name"><input id="tg-name" required autoFocus maxLength={100} className={inputClass} value={name} onChange={(e) => setName(e.target.value)} /></Field>
      <Field label="Description" htmlFor="tg-desc"><input id="tg-desc" maxLength={1000} className={inputClass} value={description} onChange={(e) => setDescription(e.target.value)} /></Field>
      <Field label="Selection" htmlFor="tg-mode"><select id="tg-mode" className={inputClass} value={mode} onChange={(e) => setMode(e.target.value)}><option value="SINGLE">One tag per course</option><option value="MULTI">Several tags per course</option></select></Field>
      <FormError error={save.error} />
      <SubmitButton pending={save.isPending} pendingLabel="Saving...">Save group</SubmitButton>
    </form>
  )
}

function TagForm({ item, groups, defaultGroupId, onDone }: { item: Tag | null; groups: TagGroup[]; defaultGroupId?: string; onDone: () => void }) {
  const [name, setName] = React.useState(item?.name ?? "")
  const [color, setColor] = React.useState(item?.color ?? "#3b82f6")
  const [groupId, setGroupId] = React.useState(item?.groupId ?? defaultGroupId ?? "")
  const save = useMutation({
    mutationFn: () => {
      if (item) return api.tags.updateTag(item.id, { name: name.trim(), color, groupId: groupId || null })
      return api.tags.createTag({ name: name.trim(), color, ...(groupId ? { groupId } : {}) })
    },
    onSuccess: onDone,
  })
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (name.trim() && !save.isPending) save.mutate() }}>
      <Field label="Tag name" htmlFor="t-name"><input id="t-name" required autoFocus maxLength={100} className={inputClass} value={name} onChange={(e) => setName(e.target.value)} /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Color" htmlFor="t-color"><input id="t-color" type="color" className="h-10 w-full rounded-lg border border-border bg-background p-1" value={color} onChange={(e) => setColor(e.target.value)} /></Field>
        <Field label="Group" htmlFor="t-group"><select id="t-group" className={inputClass} value={groupId} onChange={(e) => setGroupId(e.target.value)}><option value="">No group</option>{groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</select></Field>
      </div>
      <FormError error={save.error} />
      <SubmitButton pending={save.isPending} pendingLabel="Saving...">Save tag</SubmitButton>
    </form>
  )
}
