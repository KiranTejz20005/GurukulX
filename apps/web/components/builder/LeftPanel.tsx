"use client"

import * as React from "react"
import Link from "next/link"
import { useQueryClient } from "@tanstack/react-query"
import { DragDropContext, Draggable, Droppable, type DropResult } from "@hello-pangea/dnd"
import { ArrowDown, ArrowUp, ChevronDown, FileText, GripVertical, Home, Loader2, Plus, Trash2 } from "lucide-react"
import { api, type Course, type Module } from "@/lib/api"
import { ConfirmDialog, FormError } from "@/components/page/kit"
import { courseKey, move, sortedLessons, sortedModules, useCourseMutation } from "./hooks"

interface Props {
  course: Course
  activeModuleId: string | null
  activeLessonId: string | null
  onSelect: (moduleId: string | null, lessonId: string | null) => void
  canEdit?: boolean
}

type PendingDelete = { kind: "module"; module: Module } | { kind: "lesson"; module: Module; lessonId: string; title: string }

export function LeftPanel({ course, activeModuleId, activeLessonId, onSelect, canEdit = true }: Props) {
  const qc = useQueryClient()
  const modules = sortedModules(course)
  const [expanded, setExpanded] = React.useState<Record<string, boolean>>({})
  const [newTitle, setNewTitle] = React.useState("")
  const [pendingDelete, setPendingDelete] = React.useState<PendingDelete | null>(null)

  const isOpen = (id: string) => expanded[id] ?? id === activeModuleId
  const toggle = (id: string) => setExpanded((e) => ({ ...e, [id]: !isOpen(id) }))

  const addModule = useCourseMutation(course.id, (title: string) => api.modules.create(course.id, { title }), {
    onSuccess: (created) => {
      setNewTitle("")
      if (created?.id) {
        setExpanded((e) => ({ ...e, [created.id]: true }))
        onSelect(created.id, null)
      }
    },
  })

  const addLesson = useCourseMutation(
    course.id,
    (moduleId: string) => api.lessons.create(moduleId, { title: "Untitled lesson", type: "TEXT" }),
    {
      onSuccess: (created, moduleId) => {
        setExpanded((e) => ({ ...e, [moduleId]: true }))
        if (created?.id) onSelect(moduleId, created.id)
      },
    },
  )

  const reorderModules = useCourseMutation(course.id, (ids: string[]) => api.modules.reorderAll(course.id, ids))
  const reorderLessons = useCourseMutation(course.id, (v: { moduleId: string; lessonIds: string[] }) =>
    api.lessons.reorderAll(v.moduleId, v.lessonIds),
  )

  const del = useCourseMutation(
    course.id,
    async (target: PendingDelete) =>
      target.kind === "module"
        ? api.modules.delete(course.id, target.module.id)
        : api.lessons.delete(target.module.id, target.lessonId),
    {
      onSuccess: (_r, target) => {
        if (target.kind === "module" && activeModuleId === target.module.id) onSelect(null, null)
        if (target.kind === "lesson" && activeLessonId === target.lessonId) onSelect(target.module.id, null)
        setPendingDelete(null)
      },
    },
  )

  /** Optimistically show the new module order before the server confirms. */
  const applyModuleOrder = (ids: string[]) => {
    qc.setQueryData<Course>(courseKey(course.id), (c) =>
      c ? { ...c, modules: ids.map((id, i) => ({ ...(modules.find((m) => m.id === id) as Module), order: i })) } : c,
    )
    reorderModules.mutate(ids)
  }

  const moveModule = (index: number, to: number) => {
    const current = modules.map((m) => m.id)
    const ids = move(current, index, to)
    if (ids !== current) applyModuleOrder(ids)
  }

  const moveLesson = (mod: Module, index: number, to: number) => {
    const current = sortedLessons(mod.lessons).map((l) => l.id)
    const lessonIds = move(current, index, to)
    if (lessonIds === current) return
    qc.setQueryData<Course>(courseKey(course.id), (c) =>
      c
        ? {
            ...c,
            modules: c.modules?.map((m) =>
              m.id === mod.id ? { ...m, lessons: lessonIds.map((id, i) => ({ ...(m.lessons?.find((l) => l.id === id) as NonNullable<Module["lessons"]>[number]), order: i })) } : m,
            ),
          }
        : c,
    )
    reorderLessons.mutate({ moduleId: mod.id, lessonIds })
  }

  const onDragEnd = (r: DropResult) => {
    const { destination, source, type } = r
    if (!destination || destination.index === source.index && destination.droppableId === source.droppableId) return
    if (type === "module") {
      applyModuleOrder(move(modules.map((m) => m.id), source.index, destination.index))
    } else if (source.droppableId === destination.droppableId) {
      const mod = modules.find((m) => `lessons-${m.id}` === source.droppableId)
      if (mod) moveLesson(mod, source.index, destination.index)
    }
  }

  const reorderError = reorderModules.error ?? reorderLessons.error ?? addLesson.error ?? del.error

  return (
    <aside aria-label="Course curriculum" className="flex h-full w-72 shrink-0 flex-col border-r border-border bg-card">
      <div className="flex h-14 shrink-0 items-center border-b border-border px-4">
        <Link href="/courses" className="flex items-center gap-2 rounded text-sm font-medium text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <Home className="h-4 w-4" aria-hidden /> Exit builder
        </Link>
      </div>
      <div className="flex items-center justify-between px-4 py-2">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Modules ({modules.length})</h2>
      </div>

      <div className="flex-1 space-y-2 overflow-y-auto px-3 pb-3">
        {reorderError ? <FormError error={reorderError} /> : null}
        {modules.length === 0 ? (
          <p className="rounded-lg border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
            No modules yet. Add your first module below.
          </p>
        ) : null}
        <DragDropContext onDragEnd={onDragEnd}>
          <Droppable droppableId="modules" type="module" isDropDisabled={!canEdit}>
            {(prov) => (
              <ul ref={prov.innerRef} {...prov.droppableProps} className="space-y-2">
                {modules.map((mod, index) => {
                  const open = isOpen(mod.id)
                  const lessons = sortedLessons(mod.lessons)
                  const active = activeModuleId === mod.id && !activeLessonId
                  return (
                    <Draggable key={mod.id} draggableId={mod.id} index={index} isDragDisabled={!canEdit}>
                      {(p, snap) => (
                        <li
                          ref={p.innerRef}
                          {...p.draggableProps}
                          style={p.draggableProps.style as React.CSSProperties}
                          className={`overflow-hidden rounded-xl border bg-background ${snap.isDragging ? "ring-2 ring-primary" : "border-border"}`}
                        >
                          <div className={`flex items-center gap-1 px-1.5 py-1.5 ${active ? "bg-primary/10" : ""}`}>
                            {canEdit ? (
                              <span {...p.dragHandleProps} aria-label={`Drag to reorder module ${mod.title}`} className="cursor-grab rounded p-1 text-muted-foreground">
                                <GripVertical className="h-3.5 w-3.5" aria-hidden />
                              </span>
                            ) : null}
                            <button
                              type="button"
                              aria-current={active ? "true" : undefined}
                              className="min-w-0 flex-1 truncate rounded px-1 py-1 text-left text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                              onClick={() => {
                                onSelect(mod.id, null)
                                setExpanded((e) => ({ ...e, [mod.id]: true }))
                              }}
                            >
                              {mod.title}
                            </button>
                            {canEdit ? (
                              <>
                                <IconBtn label={`Move module ${mod.title} up`} disabled={index === 0} onClick={() => moveModule(index, index - 1)}>
                                  <ArrowUp className="h-3.5 w-3.5" aria-hidden />
                                </IconBtn>
                                <IconBtn label={`Move module ${mod.title} down`} disabled={index === modules.length - 1} onClick={() => moveModule(index, index + 1)}>
                                  <ArrowDown className="h-3.5 w-3.5" aria-hidden />
                                </IconBtn>
                                <IconBtn label={`Delete module ${mod.title}`} onClick={() => setPendingDelete({ kind: "module", module: mod })}>
                                  <Trash2 className="h-3.5 w-3.5" aria-hidden />
                                </IconBtn>
                              </>
                            ) : null}
                            <IconBtn label={`${open ? "Collapse" : "Expand"} module ${mod.title}`} onClick={() => toggle(mod.id)}>
                              <ChevronDown className={`h-3.5 w-3.5 transition-transform ${open ? "" : "-rotate-90"}`} aria-hidden />
                            </IconBtn>
                          </div>

                          {open ? (
                            <div className="space-y-1 border-t border-border bg-muted/15 p-2">
                              {lessons.length === 0 ? <p className="py-1 pl-4 text-xs italic text-muted-foreground">No lessons yet.</p> : null}
                              <Droppable droppableId={`lessons-${mod.id}`} type="lesson" isDropDisabled={!canEdit}>
                                {(lp) => (
                                  <ul ref={lp.innerRef} {...lp.droppableProps} className="space-y-1">
                                    {lessons.map((lesson, li) => (
                                      <Draggable key={lesson.id} draggableId={lesson.id} index={li} isDragDisabled={!canEdit}>
                                        {(dp) => (
                                          <li
                                            ref={dp.innerRef}
                                            {...dp.draggableProps}
                                            style={dp.draggableProps.style as React.CSSProperties}
                                            {...dp.dragHandleProps}
                                            className={`group flex items-center gap-1 rounded-lg pl-3 pr-1 text-xs ${activeLessonId === lesson.id ? "bg-primary/15 font-medium text-primary" : "text-muted-foreground hover:bg-accent hover:text-foreground"}`}
                                          >
                                            <button
                                              type="button"
                                              aria-current={activeLessonId === lesson.id ? "true" : undefined}
                                              onClick={() => onSelect(mod.id, lesson.id)}
                                              className="flex min-w-0 flex-1 items-center gap-2 rounded py-1.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                            >
                                              <FileText className="h-3.5 w-3.5 shrink-0" aria-hidden />
                                              <span className="truncate">{lesson.title}</span>
                                              {lesson.isPublished === false ? <span className="rounded bg-muted px-1 text-[10px]">draft</span> : null}
                                            </button>
                                            {canEdit ? (
                                              <>
                                                <IconBtn label={`Move lesson ${lesson.title} up`} disabled={li === 0} onClick={() => moveLesson(mod, li, li - 1)}>
                                                  <ArrowUp className="h-3 w-3" aria-hidden />
                                                </IconBtn>
                                                <IconBtn label={`Move lesson ${lesson.title} down`} disabled={li === lessons.length - 1} onClick={() => moveLesson(mod, li, li + 1)}>
                                                  <ArrowDown className="h-3 w-3" aria-hidden />
                                                </IconBtn>
                                                <IconBtn label={`Delete lesson ${lesson.title}`} onClick={() => setPendingDelete({ kind: "lesson", module: mod, lessonId: lesson.id, title: lesson.title })}>
                                                  <Trash2 className="h-3 w-3" aria-hidden />
                                                </IconBtn>
                                              </>
                                            ) : null}
                                          </li>
                                        )}
                                      </Draggable>
                                    ))}
                                    {lp.placeholder}
                                  </ul>
                                )}
                              </Droppable>
                              {canEdit ? (
                                <button
                                  type="button"
                                  disabled={addLesson.isPending}
                                  onClick={() => addLesson.mutate(mod.id)}
                                  className="flex w-full items-center gap-2 rounded-lg py-1.5 pl-3 text-xs font-medium text-primary hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                                >
                                  <Plus className="h-3.5 w-3.5" aria-hidden /> Add lesson
                                  <span className="sr-only"> to {mod.title}</span>
                                </button>
                              ) : null}
                            </div>
                          ) : null}
                        </li>
                      )}
                    </Draggable>
                  )
                })}
                {prov.placeholder}
              </ul>
            )}
          </Droppable>
        </DragDropContext>

        {canEdit ? (
          <form
            className="space-y-2 pt-2"
            onSubmit={(e) => {
              e.preventDefault()
              const title = newTitle.trim()
              if (title && !addModule.isPending) addModule.mutate(title)
            }}
          >
            <label htmlFor="new-module-title" className="sr-only">New module title</label>
            <input
              id="new-module-title"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="New module title"
              maxLength={200}
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
            <FormError error={addModule.error} />
            <button
              type="submit"
              disabled={addModule.isPending || !newTitle.trim()}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-primary px-3 py-2 text-xs font-medium text-primary-foreground hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
            >
              {addModule.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Plus className="h-3.5 w-3.5" aria-hidden />}
              Add module
            </button>
          </form>
        ) : null}
      </div>

      <ConfirmDialog
        open={pendingDelete !== null}
        onOpenChange={(o) => !o && setPendingDelete(null)}
        title={pendingDelete?.kind === "module" ? `Delete module "${pendingDelete.module.title}"?` : `Delete lesson "${pendingDelete?.kind === "lesson" ? pendingDelete.title : ""}"?`}
        description={pendingDelete?.kind === "module" ? "The module and all its lessons will be permanently removed." : "The lesson will be permanently removed."}
        pending={del.isPending}
        error={del.error}
        onConfirm={() => pendingDelete && del.mutate(pendingDelete)}
      />
    </aside>
  )
}

function IconBtn({ label, children, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      {...props}
      className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-30"
    >
      {children}
    </button>
  )
}
