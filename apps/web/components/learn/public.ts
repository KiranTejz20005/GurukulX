"use client"

import axios from "axios"
import { useQuery } from "@tanstack/react-query"
import { api, type OutlineModuleRow } from "@/lib/api"
import { useAuth } from "@/hooks/useAuth"

export function usePublicOrg(orgSlug: string) {
  return useQuery({ queryKey: ["public", "org", orgSlug], queryFn: () => api.public.getOrg(orgSlug), retry: false })
}

export function usePublicCourse(orgSlug: string, courseSlug: string) {
  return useQuery({ queryKey: ["public", "course", orgSlug, courseSlug], queryFn: () => api.public.getCourse(orgSlug, courseSlug), retry: false })
}

/** Where the signed-in user stands relative to a public academy. */
export function useMembership(orgSlug: string) {
  const { status, workspaces, workspaceId } = useAuth()
  const membership = workspaces.find((w) => w.slug === orgSlug) ?? null
  return {
    status,
    membership,
    isMember: membership !== null,
    isActiveWorkspace: membership !== null && membership.workspaceId === workspaceId,
  }
}

/** Modules and their lessons in course order. */
export function sortOutline(modules: OutlineModuleRow[] | undefined): OutlineModuleRow[] {
  return [...(modules ?? [])]
    .sort((a, b) => a.order - b.order)
    .map((m) => ({ ...m, lessons: [...m.lessons].sort((a, b) => a.order - b.order) }))
}

export const isNotFound = (e: unknown) => axios.isAxiosError(e) && e.response?.status === 404

/**
 * The signed-in person's enrollment in a course of this academy. The API answers 404 to someone who is not
 * enrolled; any other failure is reported, so a network problem is never shown as "not enrolled". Data that
 * is already on screen survives a failed background refresh.
 */
export function useMyCourse(orgSlug: string, courseId: string | undefined) {
  const { status, isActiveWorkspace } = useMembership(orgSlug)
  const q = useQuery({
    queryKey: ["learn", "course", courseId],
    queryFn: () => api.learner.myCourse(courseId!),
    enabled: Boolean(courseId) && isActiveWorkspace,
    retry: false,
  })
  const notEnrolled = isNotFound(q.error)
  const data = isActiveWorkspace && !notEnrolled ? q.data : undefined
  const enrollment = data?.enrollment
  const modules = sortOutline(data?.modules)
  return {
    enrolled: Boolean(enrollment),
    progress: enrollment?.progress ?? 0,
    completedAt: enrollment?.completedAt,
    modules,
    nextLessonId: modules.flatMap((m) => m.lessons).find((l) => !l.completed)?.id ?? null,
    isLoading: status === "loading" || q.isLoading,
    error: q.isError && !q.data && !notEnrolled ? q.error : null,
    refetch: q.refetch,
  }
}

export const lessonHref = (orgSlug: string, courseSlug: string, lessonId: string) => `/${orgSlug}/course/${courseSlug}/lesson/${lessonId}`
