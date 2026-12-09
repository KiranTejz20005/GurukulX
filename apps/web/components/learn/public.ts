"use client"

import { useQuery } from "@tanstack/react-query"
import { api } from "@/lib/api"
import { useAuth } from "@/hooks/useAuth"

export interface Branding { displayName?: string; tagline?: string; primaryColor?: string; secondaryColor?: string; logoUrl?: string; fontFamily?: string }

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

export const lessonHref = (orgSlug: string, courseSlug: string, lessonId: string) => `/${orgSlug}/course/${courseSlug}/lesson/${lessonId}`
