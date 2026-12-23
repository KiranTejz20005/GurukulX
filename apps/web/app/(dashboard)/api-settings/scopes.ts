import { API_SCOPE_RESOURCES } from "@/lib/api"

export type Level = "" | "read" | "write"
export type Access = Record<string, Level>

/** `write` includes `read`, so one scope per area is enough. */
export const toScopes = (access: Access): string[] =>
  API_SCOPE_RESOURCES.flatMap((r) => (access[r.id] ? [`${r.id}:${access[r.id]}`] : []))

/** One readable line per area. An empty list means the key is not limited. */
export function describeScopes(scopes: string[]): string[] {
  const lines: string[] = API_SCOPE_RESOURCES.flatMap((r) =>
    scopes.includes(`${r.id}:write`) ? [`${r.label}: read and write`] : scopes.includes(`${r.id}:read`) ? [`${r.label}: read`] : [],
  )
  const known = new Set<string>(API_SCOPE_RESOURCES.flatMap((r) => [`${r.id}:read`, `${r.id}:write`]))
  return [...lines, ...scopes.filter((s) => !known.has(s))]
}
