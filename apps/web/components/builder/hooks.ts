"use client"

import * as React from "react"
import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query"
import { api, type Course, type Lesson } from "@/lib/api"

export const courseKey = (courseId: string) => ["course", courseId] as const

export function useCourse(courseId: string) {
  return useQuery({
    queryKey: courseKey(courseId),
    queryFn: () => api.courses.getOne(courseId),
    enabled: Boolean(courseId),
  })
}

/**
 * Mutation that refetches the course afterwards (and on failure, to undo optimistic state). Changes to one course
 * run one after another, and only the last one refetches, so quick reorders cannot overtake or overwrite each other.
 */
export function useCourseMutation<TVars, TResult>(
  courseId: string,
  fn: (vars: TVars) => Promise<TResult>,
  opts?: { onSuccess?: (res: TResult, vars: TVars) => void },
) {
  const qc = useQueryClient()
  return useMutation({
    mutationKey: courseKey(courseId),
    scope: { id: `course-${courseId}` },
    mutationFn: fn,
    onSuccess: (res, vars) => opts?.onSuccess?.(res, vars),
    onSettled: () => {
      if (qc.isMutating({ mutationKey: courseKey(courseId) }) > 1) return
      void qc.invalidateQueries({ queryKey: courseKey(courseId) })
      void qc.invalidateQueries({ queryKey: ["courses"] })
    },
  })
}

/** Changes the cached course at once. A refetch already on its way is dropped, because it carries the older state. */
export function updateCachedCourse(qc: QueryClient, courseId: string, change: (course: Course) => Course) {
  void qc.cancelQueries({ queryKey: courseKey(courseId) })
  qc.setQueryData<Course>(courseKey(courseId), (c) => (c ? change(c) : c))
}

export function cacheSavedLesson(qc: QueryClient, courseId: string, lessonId: string, saved: Partial<Lesson>) {
  updateCachedCourse(qc, courseId, (c) => ({
    ...c,
    modules: c.modules?.map((m) => ({ ...m, lessons: m.lessons?.map((l) => (l.id === lessonId ? { ...l, ...saved } : l)) })),
  }))
}

const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b)

/**
 * Form state that survives refetches. New server data replaces the draft only while there is nothing unsaved in it.
 * `source` must keep its identity between renders when the data is unchanged. `version` changes when the draft was
 * replaced from outside.
 */
export function useDraft<T>(source: T) {
  const [seen, setSeen] = React.useState<T>(source)
  const [server, setServer] = React.useState<T>(source)
  const [base, setBase] = React.useState<T>(source)
  const [draft, setDraft] = React.useState<T>(source)
  const [version, setVersion] = React.useState(0)
  const dirty = React.useMemo(() => !same(draft, base), [draft, base])

  if (source !== seen) {
    setSeen(source)
    setServer(source)
  } else if (!dirty && server !== base) {
    setBase(server)
    if (!same(server, base)) {
      setDraft(server)
      setVersion((v) => v + 1)
    }
  }

  /** `sent` is what the server accepted; anything typed since then stays unsaved. */
  const markSaved = (sent: T) => {
    setBase(sent)
    setServer(sent)
  }
  return { draft, setDraft, base, dirty, version, markSaved }
}

/** Returns a copy of `items` with the element at `from` moved to `to`. */
export function move<T>(items: T[], from: number, to: number): T[] {
  if (to < 0 || to >= items.length || from === to) return items
  const copy = items.slice()
  const [item] = copy.splice(from, 1)
  copy.splice(to, 0, item as T)
  return copy
}

export function sortedModules(course: Course | undefined) {
  return [...(course?.modules ?? [])].sort((a, b) => a.order - b.order)
}

export function sortedLessons<T extends { order: number }>(lessons: T[] | undefined) {
  return [...(lessons ?? [])].sort((a, b) => a.order - b.order)
}
