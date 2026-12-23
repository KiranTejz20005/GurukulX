/** What an API key may be limited to. `write` includes `read`. A key without scopes keeps full (instructor) access. */
export const SCOPE_RESOURCES = [
  'courses',
  'enrollments',
  'audience',
  'media',
  'community',
  'analytics',
  'widgets',
  'workspace',
] as const;
export type ScopeResource = (typeof SCOPE_RESOURCES)[number];

export const API_SCOPES: string[] = SCOPE_RESOURCES.flatMap((r) => [
  `${r}:read`,
  `${r}:write`,
]);

const BY_SEGMENT: Record<string, ScopeResource> = {
  courses: 'courses',
  modules: 'courses',
  programs: 'courses',
  tags: 'courses',
  enrollments: 'enrollments',
  audience: 'audience',
  media: 'media',
  forums: 'community',
  analytics: 'analytics',
  stats: 'analytics',
  dash: 'analytics',
  compliance: 'analytics',
  widgets: 'widgets',
  workspaces: 'workspace',
  notifications: 'workspace',
};

/** The scope a request needs, `null` when any valid key will do, `undefined` when no scope can grant it. */
export function requiredScope(
  method: string,
  path: string,
): string | null | undefined {
  const segments = path.split('/').filter(Boolean);
  if (segments[0] === 'auth' && segments[1] === 'me') return null;
  const enrolls =
    /^(courses|programs)$/.test(segments[0] ?? '') && segments[2] === 'enroll';
  const resource = enrolls ? 'enrollments' : BY_SEGMENT[segments[0] ?? ''];
  if (!resource) return undefined;
  const read = method === 'GET' || method === 'HEAD';
  return `${resource}:${read ? 'read' : 'write'}`;
}

export function scopesAllow(
  scopes: string[],
  method: string,
  path: string,
): boolean {
  if (scopes.length === 0) return true;
  const need = requiredScope(method, path);
  if (need === null) return true;
  if (need === undefined) return false;
  return (
    scopes.includes(need) || scopes.includes(need.replace(/:read$/, ':write'))
  );
}
