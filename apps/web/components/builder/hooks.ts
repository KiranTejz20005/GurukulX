"use client"

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { api, type Course } from "@/lib/api"

export const courseKey = (courseId: string) => ["course", courseId] as const

export function useCourse(courseId: string) {
  return useQuery({
    queryKey: courseKey(courseId),
    queryFn: () => api.courses.getOne(courseId),
    enabled: Boolean(courseId),
  })
}

/** Mutation that refetches the course afterwards (and on failure, to undo optimistic state). */
export function useCourseMutation<TVars, TResult>(
  courseId: string,
  fn: (vars: TVars) => Promise<TResult>,
  opts?: { onSuccess?: (res: TResult, vars: TVars) => void },
) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: fn,
    onSuccess: (res, vars) => opts?.onSuccess?.(res, vars),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: courseKey(courseId) })
      void qc.invalidateQueries({ queryKey: ["courses"] })
    },
  })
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
