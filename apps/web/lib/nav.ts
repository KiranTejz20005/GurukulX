import type { Role } from './auth-types'

const RANK: Record<Role, number> = { STUDENT: 0, INSTRUCTOR: 1, ADMIN: 2 }

/** True when `role` is at least `min`. A missing role (not signed in) sees nothing. */
export function hasRole(role: Role | null | undefined, min: Role): boolean {
  return !!role && RANK[role] >= RANK[min]
}

export function filterByRole<T extends { minRole?: Role; subItems?: { minRole?: Role }[] }>(
  items: T[],
  role: Role | null | undefined,
): T[] {
  return items
    .filter((i) => hasRole(role, i.minRole ?? 'STUDENT'))
    .map((i) =>
      i.subItems
        ? ({ ...i, subItems: i.subItems.filter((s) => hasRole(role, s.minRole ?? i.minRole ?? 'STUDENT')) } as T)
        : i,
    )
}
