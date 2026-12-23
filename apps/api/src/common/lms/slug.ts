import { randomBytes } from 'crypto';
import type { Tx } from '../../jobs/jobs.service';
import type { PrismaService } from '../../prisma/prisma.service';

export function slugify(text: string): string {
  return (text || '')
    .toLowerCase()
    .trim()
    .replace(/[^\w\s-]/g, '')
    .replace(/[\s_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
    .replace(/-+$/, '');
}

/**
 * The link segment for a new course: the title's slug, or that plus a short suffix when another course of the
 * workspace already uses it. It is stored once, so renaming or deleting courses never changes existing links.
 */
export async function newCourseSlug(
  db: Tx | PrismaService,
  workspaceId: string,
  title: string,
): Promise<string> {
  const base = slugify(title) || 'course';
  const taken = await db.course.findUnique({
    where: { workspaceId_slug: { workspaceId, slug: base } },
    select: { id: true },
  });
  return taken ? `${base}-${randomBytes(3).toString('hex')}` : base;
}

/** Courses written by an older version of the API may not have a slug yet; their id works as one. */
export const courseSlug = (c: { id: string; slug: string | null }) =>
  c.slug ?? c.id;

/** Matches a course by id or slug. */
export const byIdOrSlug = (idOrSlug: string) => ({
  OR: [{ id: idOrSlug }, { slug: idOrSlug.toLowerCase() }],
});
