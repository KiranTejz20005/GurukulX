export function slugify(text: string): string {
  return (text || '')
    .toLowerCase()
    .trim()
    .replace(/[^\w\s-]/g, '')
    .replace(/[\s_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * Stable, collision-free slugs for a set of courses of ONE workspace: the first (oldest) course keeps
 * the plain slug, later ones with the same title get `-<last 6 of id>`.
 */
export function slugMap(
  courses: { id: string; title: string; createdAt: Date }[],
): Map<string, string> {
  const sorted = [...courses].sort(
    (a, b) =>
      a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id),
  );
  const seen = new Set<string>();
  const out = new Map<string, string>();
  for (const c of sorted) {
    let s = slugify(c.title) || c.id;
    if (seen.has(s)) s = `${s}-${c.id.slice(-6)}`;
    seen.add(s);
    out.set(c.id, s);
  }
  return out;
}
