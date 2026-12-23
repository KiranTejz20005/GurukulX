"use client"

import * as React from "react"
import Link from "next/link"
import { useQueryClient } from "@tanstack/react-query"
import { DragDropContext, Draggable, Droppable, type DropResult } from "@hello-pangea/dnd"
import { ArrowDown, ArrowUp, ChevronDown, FileText, GripVertical, Home, Loader2, Plus, Trash2 } from "lucide-react"
import { api, type Course, type Module } from "@/lib/api"
import { cn } from "@/lib/utils"
import { ConfirmDialog, FormError } from "@/components/page/kit"
import { move, sortedLessons, sortedModules, updateCachedCourse, useCourseMutation } from "./hooks"

interface Props {
  course: Course
  activeModuleId: string | null
  activeLessonId: string | null
  onSelect: (moduleId: string | null, lessonId: string | null) => void
  canEdit?: boolean
  /** the open module or lesson has edits that are not saved yet */
  dirty?: boolean
  className?: string
}

type PendingDelete = { kind: "module"; module: Module } | { kind: "lesson"; module: Module; lessonId: string; title: string }

export function LeftPanel({ course, activeModuleId, activeLessonId, onSelect, canEdit = true, dirty = false, className }: Props) {
  const qc = useQueryClient()
  const modules = sortedModules(course)
  const [expanded, setExpanded] = React.useState<Record<string, boolean>>({})
  const [newTitle, setNewTitle] = React.useState("")
  const [pendingDelete, setPendingDelete] = React.useState<PendingDelete | null>(null)
  const [moved, setMoved] = React.useState("")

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
        // Taking it out of the cache also closes its editor, so nothing can be typed into something that is gone.
        updateCachedCourse(qc, course.id, (c) => ({
          ...c,
          modules:
            target.kind === "module"
              ? c.modules?.filter((m) => m.id !== target.module.id)
              : c.modules?.map((m) => (m.id === target.module.id ? { ...m, lessons: m.lessons?.filter((l) => l.id !== target.lessonId) } : m)),
        }))
        setPendingDelete(null)
      },
    },
  )

  const askDelete = (target: PendingDelete) => {
    del.reset()
    setPendingDelete(target)
  }

  const announceMove = (title: string, to: number, total: number) => setMoved(`${title} moved to position ${to + 1} of ${total}.`)

  /** Optimistically show the new module order before the server confirms. */
  const applyModuleOrder = (ids: string[]) => {
    updateCachedCourse(qc, course.id, (c) => ({ ...c, modules: c.modules?.map((m) => ({ ...m, order: ids.indexOf(m.id) })) }))
    reorderModules.mutate(ids)
  }

  const moveModule = (index: number, to: number) => {
    const current = modules.map((m) => m.id)
    const ids = move(current, index, to)
    if (ids === current) return
    applyModuleOrder(ids)
    announceMove(modules[index]!.title, to, ids.length)
  }

  const moveLesson = (mod: Module, index: number, to: number) => {
    const lessons = sortedLessons(mod.lessons)
    const current = lessons.map((l) => l.id)
    const lessonIds = move(current, index, to)
    if (lessonIds === current) return
    updateCachedCourse(qc, course.id, (c) => ({
      ...c,
      modules: c.modules?.map((m) => (m.id === mod.id ? { ...m, lessons: m.lessons?.map((l) => ({ ...l, order: lessonIds.indexOf(l.id) })) } : m)),
    }))
    announceMove(lessons[index]!.title, to, lessons.length)
    reorderLessons.mutate({ moduleId: mod.id, lessonIds })
  }

  const onDragEnd = (r: DropResult) => {
    const { destination, source, type } = r
    if (!destination || destination.index === source.index) return
    if (type === "module") return moveModule(source.index, destination.index)
    const mod = modules.find((m) => `lessons-${m.id}` === source.droppableId)
    if (mod) moveLesson(mod, source.index, destination.index)
  }

  const listError = reorderModules.error ?? reorderLessons.error ?? addLesson.error

  return (
    <aside aria-label="Course curriculum" className={cn("flex-col bg-card", className ?? "flex")}>
      <div className="hidden h-14 shrink-0 items-center border-b border-border px-4 lg:flex">
        <Link href="/courses" className="flex min-h-10 items-center gap-2 rounded text-sm font-medium text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <Home className="h-4 w-4" aria-hidden /> Exit builder
        </Link>
      </div>
      <div className="flex items-center justify-between px-4 py-2">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Modules ({modules.length})</h2>
      </div>

      <p role="status" className="sr-only">{moved}</p>
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-3 pb-3">
        <FormError error={listError} />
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
                              <span {...p.dragHandleProps} aria-label={`Drag to reorder module ${mod.title}`} className={handleClass}>
                                <GripVertical className="h-3.5 w-3.5" aria-hidden />
                              </span>
                            ) : null}
                            <button
                              type="button"
                              aria-current={active ? "true" : undefined}
                              className="min-h-10 min-w-0 flex-1 truncate rounded px-1 text-left text-sm font-medium lg:min-h-7 lg:text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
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
                                <IconBtn label={`Delete module ${mod.title}`} onClick={() => askDelete({ kind: "module", module: mod })}>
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
                              {/* its own type: a lesson can only be sorted inside its module */}
                              <Droppable droppableId={`lessons-${mod.id}`} type={`lesson-${mod.id}`} isDropDisabled={!canEdit}>
                                {(lp) => (
                                  <ul ref={lp.innerRef} {...lp.droppableProps} className="space-y-1">
                                    {lessons.map((lesson, li) => (
                                      <Draggable key={lesson.id} draggableId={lesson.id} index={li} isDragDisabled={!canEdit}>
                                        {(dp) => (
                                          <li
                                            ref={dp.innerRef}
                                            {...dp.draggableProps}
                                            style={dp.draggableProps.style as React.CSSProperties}
                                            className={`flex items-center gap-1 rounded-lg px-1 text-sm lg:text-xs ${activeLessonId === lesson.id ? "bg-primary/15 font-medium text-foreground" : "text-muted-foreground hover:bg-accent hover:text-foreground"}`}
                                          >
                                            {canEdit ? (
                                              <span {...dp.dragHandleProps} aria-label={`Drag to reorder lesson ${lesson.title}`} className={handleClass}>
                                                <GripVertical className="h-3.5 w-3.5" aria-hidden />
                                              </span>
                                            ) : null}
                                            <button
                                              type="button"
                                              aria-current={activeLessonId === lesson.id ? "true" : undefined}
                                              onClick={() => onSelect(mod.id, lesson.id)}
                                              className="flex min-h-10 min-w-0 flex-1 items-center gap-2 rounded text-left lg:min-h-7 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                            >
                                              <FileText className="h-3.5 w-3.5 shrink-0" aria-hidden />
                                              <span className="truncate">{lesson.title}</span>
                                              {dirty && activeLessonId === lesson.id ? <span role="img" aria-label="Unsaved changes" className="h-2 w-2 shrink-0 rounded-full bg-warning" /> : null}
                                              {lesson.isPublished === false ? <span className="rounded bg-muted px-1 text-xs text-foreground">draft</span> : null}
                                            </button>
                                            {canEdit ? (
                                              <>
                                                <IconBtn label={`Move lesson ${lesson.title} up`} disabled={li === 0} onClick={() => moveLesson(mod, li, li - 1)}>
                                                  <ArrowUp className="h-3 w-3" aria-hidden />
                                                </IconBtn>
                                                <IconBtn label={`Move lesson ${lesson.title} down`} disabled={li === lessons.length - 1} onClick={() => moveLesson(mod, li, li + 1)}>
                                                  <ArrowDown className="h-3 w-3" aria-hidden />
                                                </IconBtn>
                                                <IconBtn label={`Delete lesson ${lesson.title}`} onClick={() => askDelete({ kind: "lesson", module: mod, lessonId: lesson.id, title: lesson.title })}>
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
                                  className="flex w-full items-center gap-2 min-h-10 rounded-lg pl-3 text-sm font-medium hover:bg-accent lg:min-h-8 lg:text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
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
              className="min-h-10 w-full rounded-lg border border-border bg-background px-3 text-sm lg:text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
            <FormError error={addModule.error} />
            <button
              type="submit"
              disabled={addModule.isPending || !newTitle.trim()}
              className="flex w-full items-center justify-center min-h-10 gap-2 rounded-lg bg-primary px-3 text-sm font-medium lg:text-xs text-primary-foreground hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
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

const handleClass = "flex h-10 w-7 shrink-0 cursor-grab items-center justify-center rounded text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:h-7 lg:w-5"

function IconBtn({ label, children, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      {...props}
      className="flex h-10 w-9 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-accent lg:h-7 lg:w-6 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-30"
    >
      {children}
    </button>
  )
}
