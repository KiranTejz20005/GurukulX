import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomBytes } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import type { AuthUser } from '../auth/auth.types';
import {
  CreateWorkspaceDto,
  UpdateWorkspaceDto,
} from './dto/create-workspace.dto';

export function slugify(base: string): string {
  const s = base
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 36);
  return s.length >= 3 ? s : `workspace-${s}`.replace(/-$/, '');
}

function parseBranding(raw: string | null): Record<string, unknown> | null {
  if (!raw) return null;
  try {
    const v: unknown = JSON.parse(raw);
    return v && typeof v === 'object' ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

const isUniqueViolation = (e: unknown) =>
  e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002';

@Injectable()
export class WorkspacesService {
  constructor(private readonly prisma: PrismaService) {}

  private shape(
    w: {
      id: string;
      name: string;
      slug: string;
      customDomain: string | null;
      branding: string | null;
      createdAt: Date;
      updatedAt: Date;
    },
    role: string,
  ) {
    return {
      id: w.id,
      name: w.name,
      slug: w.slug,
      customDomain: w.customDomain,
      branding: parseBranding(w.branding),
      createdAt: w.createdAt,
      updatedAt: w.updatedAt,
      role,
    };
  }

  private async freeSlug(base: string): Promise<string> {
    const root = slugify(base);
    for (let i = 0; i < 6; i++) {
      const slug =
        i === 0
          ? root
          : `${root.slice(0, 33)}-${randomBytes(2).toString('hex')}`;
      if (!(await this.prisma.workspace.findUnique({ where: { slug } })))
        return slug;
    }
    return `${root.slice(0, 27)}-${randomBytes(6).toString('hex')}`;
  }

  /** Creates a NEW workspace owned by the caller (ADMIN). The client then calls POST /auth/switch-workspace. */
  async create(user: AuthUser, dto: CreateWorkspaceDto) {
    if (user.apiKeyId)
      throw new ForbiddenException('API keys cannot create workspaces');
    const slug = dto.slug ?? (await this.freeSlug(dto.name));
    try {
      const ws = await this.prisma.$transaction(async (tx) => {
        const w = await tx.workspace.create({ data: { name: dto.name, slug } });
        await tx.workspaceMember.create({
          data: { userId: user.id, workspaceId: w.id, role: 'ADMIN' },
        });
        return w;
      });
      return this.shape(ws, 'ADMIN');
    } catch (e) {
      if (isUniqueViolation(e))
        throw new ConflictException('That slug is already taken');
      throw e;
    }
  }

  /** Only workspaces the caller is a member of. */
  async listMine(userId: string) {
    const rows = await this.prisma.workspaceMember.findMany({
      where: { userId },
      orderBy: { createdAt: 'asc' },
      include: {
        workspace: {
          include: { _count: { select: { members: true, courses: true } } },
        },
      },
    });
    return rows.map((m) => ({
      ...this.shape(m.workspace, m.role),
      memberCount: m.workspace._count.members,
      courseCount: m.workspace._count.courses,
    }));
  }

  async getCurrent(user: AuthUser) {
    const w = await this.prisma.workspace.findUnique({
      where: { id: user.workspaceId },
      include: { _count: { select: { members: true, courses: true } } },
    });
    if (!w) throw new NotFoundException('Workspace not found');
    return {
      ...this.shape(w, user.role),
      memberCount: w._count.members,
      courseCount: w._count.courses,
    };
  }

  async updateCurrent(user: AuthUser, dto: UpdateWorkspaceDto) {
    const data: Prisma.WorkspaceUpdateInput = {};
    if (dto.name !== undefined) data.name = dto.name;
    if (dto.slug !== undefined) data.slug = dto.slug;
    if (dto.customDomain !== undefined) data.customDomain = dto.customDomain;
    if (dto.branding !== undefined) {
      const json = dto.branding === null ? null : JSON.stringify(dto.branding);
      if (json && json.length > 8000)
        throw new BadRequestException('branding is too large');
      data.branding = json;
    }
    if (Object.keys(data).length === 0)
      throw new BadRequestException('Nothing to update');
    try {
      const w = await this.prisma.workspace.update({
        where: { id: user.workspaceId },
        data,
      });
      return this.shape(w, user.role);
    } catch (e) {
      if (isUniqueViolation(e))
        throw new ConflictException(
          'That slug or custom domain is already in use',
        );
      throw e;
    }
  }

  async removeCurrent(user: AuthUser, confirmSlug: string) {
    const w = await this.prisma.workspace.findUnique({
      where: { id: user.workspaceId },
    });
    if (!w) throw new NotFoundException('Workspace not found');
    if (w.slug !== confirmSlug)
      throw new BadRequestException(
        'confirmSlug does not match the workspace slug',
      );
    await this.prisma.workspace.delete({ where: { id: w.id } });
    return { success: true };
  }

  /** Setup checklist computed from real data (counts only, no row loading). */
  async getSetupProgress(user: AuthUser) {
    const workspaceId = user.workspaceId;
    const courseScope = { module: { course: { workspaceId } } };
    const [
      workspace,
      profile,
      courseCount,
      lessonCount,
      quizCount,
      publishedCount,
      memberCount,
    ] = await Promise.all([
      this.prisma.workspace.findUnique({ where: { id: workspaceId } }),
      this.prisma.user.findUnique({
        where: { id: user.id },
        select: { name: true },
      }),
      this.prisma.course.count({ where: { workspaceId } }),
      this.prisma.lesson.count({ where: courseScope }),
      this.prisma.lesson.count({ where: { ...courseScope, type: 'QUIZ' } }),
      this.prisma.course.count({ where: { workspaceId, published: true } }),
      this.prisma.workspaceMember.count({ where: { workspaceId } }),
    ]);
    if (!workspace) throw new NotFoundException('Workspace not found');
    const steps = [
      { id: 'profile', completed: Boolean(profile?.name?.trim()) },
      {
        id: 'org',
        completed: Boolean(workspace.branding || workspace.customDomain),
      },
      { id: 'course', completed: courseCount > 0 },
      { id: 'lesson', completed: lessonCount > 0 },
      { id: 'exercise', completed: quizCount > 0 },
      { id: 'publish', completed: publishedCount > 0 },
      { id: 'audience', completed: memberCount > 1 },
    ];
    const completedCount = steps.filter((s) => s.completed).length;
    return {
      completedCount,
      totalCount: steps.length,
      percentage: Math.round((completedCount / steps.length) * 100),
      steps,
      workspace: {
        id: workspace.id,
        name: workspace.name,
        slug: workspace.slug,
        customDomain: workspace.customDomain,
      },
    };
  }
}
