import { randomBytes } from 'crypto';
import type { PrismaService } from '../prisma/prisma.service';

/**
 * First path segments the web app uses itself. An academy lives at `/<slug>`, so a workspace with one of
 * these slugs would have an unreachable public site.
 */
export const RESERVED_SLUGS = new Set([
  'about', 'accept-invite', 'account', 'admin', 'api', 'api-settings', 'assets',
  'audience', 'certificates', 'community', 'courses', 'dashboard', 'embed',
  'favicon', 'forgot-password', 'grading', 'learn', 'login', 'logout', 'mcp',
  'media', 'new', 'onboarding', 'programs', 'public', 'reset-password', 'settings',
  'setup', 'signup', 'static', 'stats', 'tags', 'verify', 'verify-email',
  'webhooks', 'widgets', 'www', 'zapier',
]); // prettier-ignore

export function slugify(base: string): string {
  const s = base
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 36)
    .replace(/-+$/, '');
  return s.length >= 3 ? s : `workspace-${s}`.replace(/-$/, '');
}

/** A free slug derived from `base`; adds a short random suffix when the plain one is taken or reserved. */
export async function freeWorkspaceSlug(
  prisma: PrismaService,
  base: string,
): Promise<string> {
  const root = slugify(base);
  for (let i = 0; i < 6; i++) {
    const slug =
      i === 0 ? root : `${root.slice(0, 33)}-${randomBytes(2).toString('hex')}`;
    if (RESERVED_SLUGS.has(slug)) continue;
    if (!(await prisma.workspace.findUnique({ where: { slug } }))) return slug;
  }
  return `${root.slice(0, 27)}-${randomBytes(6).toString('hex')}`;
}
