import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import type { AuthUser } from '../auth/auth.types';
import { CreateModuleDto } from './dto/create-module.dto';
import { UpdateModuleDto } from './dto/update-module.dto';
import { isStaff } from '../common/lms/roles';
import { syncCourseProgress } from '../common/lms/progress';

const outlineLesson = {
  id: true,
  moduleId: true,
  title: true,
  type: true,
  order: true,
  isPublished: true,
} as const;

@Injectable()
export class ModulesService {
  constructor(private prisma: PrismaService) {}

  /** The course must be in the caller's workspace; students additionally need it published. */
  private async course(
    user: AuthUser,
    courseId: string,
    tx: Prisma.TransactionClient | PrismaService = this.prisma,
  ) {
    const c = await tx.course.findFirst({
      where: {
        id: courseId,
        workspaceId: user.workspaceId,
        ...(isStaff(user) ? {} : { published: true }),
      },
      select: { id: true },
    });
    if (!c) throw new NotFoundException('Course not found');
    return c;
  }

  private view(user: AuthUser) {
    return {
      lessons: isStaff(user)
        ? {
            orderBy: { order: 'asc' as const },
            include: {
              quiz: true,
              assignment: true,
              media: { select: { id: true, filename: true, mimeType: true } },
            },
          }
        : {
            where: { isPublished: true },
            orderBy: { order: 'asc' as const },
            select: outlineLesson,
          },
    };
  }

  async create(user: AuthUser, courseId: string, dto: CreateModuleDto) {
    return this.prisma.$transaction(async (tx) => {
      await this.course(user, courseId, tx);
      const siblings = await tx.module.findMany({
        where: { courseId },
        orderBy: { order: 'asc' },
        select: { id: true },
      });
      const created = await tx.module.create({
        data: { courseId, title: dto.title, order: siblings.length },
      });
      const ids = siblings.map((s) => s.id);
      const at = Math.min(dto.order ?? ids.length, ids.length);
      ids.splice(at, 0, created.id);
      await this.writeOrder(tx, ids);
      return tx.module.findUniqueOrThrow({
        where: { id: created.id },
        include: this.view(user),
      });
    });
  }

  private async writeOrder(tx: Prisma.TransactionClient, ids: string[]) {
    for (let i = 0; i < ids.length; i++)
      await tx.module.update({ where: { id: ids[i] }, data: { order: i } });
  }

  async findAll(user: AuthUser, courseId: string) {
    await this.course(user, courseId);
    return this.prisma.module.findMany({
      where: { courseId },
      orderBy: { order: 'asc' },
      include: this.view(user),
    });
  }

  async findOne(user: AuthUser, courseId: string, id: string) {
    await this.course(user, courseId);
    const m = await this.prisma.module.findFirst({
      where: { id, courseId },
      include: this.view(user),
    });
    if (!m) throw new NotFoundException('Module not found');
    return m;
  }

  async update(
    user: AuthUser,
    courseId: string,
    id: string,
    dto: UpdateModuleDto,
  ) {
    await this.course(user, courseId);
    const { count } = await this.prisma.module.updateMany({
      where: { id, courseId },
      data: { title: dto.title },
    });
    if (!count) throw new NotFoundException('Module not found');
    return this.findOne(user, courseId, id);
  }

  async reorder(user: AuthUser, courseId: string, id: string, order: number) {
    await this.prisma.$transaction(async (tx) => {
      await this.course(user, courseId, tx);
      const ids = (
        await tx.module.findMany({
          where: { courseId },
          orderBy: { order: 'asc' },
          select: { id: true },
        })
      ).map((m) => m.id);
      const from = ids.indexOf(id);
      if (from < 0) throw new NotFoundException('Module not found');
      ids.splice(from, 1);
      ids.splice(Math.min(order, ids.length), 0, id);
      await this.writeOrder(tx, ids);
    });
    return this.findAll(user, courseId);
  }

  async reorderAll(user: AuthUser, courseId: string, moduleIds: string[]) {
    await this.prisma.$transaction(async (tx) => {
      await this.course(user, courseId, tx);
      const existing = (
        await tx.module.findMany({ where: { courseId }, select: { id: true } })
      ).map((m) => m.id);
      if (
        new Set(moduleIds).size !== moduleIds.length ||
        moduleIds.length !== existing.length ||
        !moduleIds.every((i) => existing.includes(i))
      ) {
        throw new BadRequestException(
          'moduleIds must list every module of the course exactly once',
        );
      }
      await this.writeOrder(tx, moduleIds);
    });
    return this.findAll(user, courseId);
  }

  async remove(user: AuthUser, courseId: string, id: string) {
    await this.prisma.$transaction(async (tx) => {
      await this.course(user, courseId, tx);
      const { count } = await tx.module.deleteMany({ where: { id, courseId } });
      if (!count) throw new NotFoundException('Module not found');
      const ids = (
        await tx.module.findMany({
          where: { courseId },
          orderBy: { order: 'asc' },
          select: { id: true },
        })
      ).map((m) => m.id);
      await this.writeOrder(tx, ids);
      await syncCourseProgress(tx, courseId);
    });
    return { id, deleted: true };
  }
}
