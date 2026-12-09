import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import type { AuthUser } from '../auth/auth.types';
import { CreateProgramDto } from './dto/create-program.dto';
import { UpdateProgramDto } from './dto/update-program.dto';
import { isStaff } from '../common/lms/roles';
import { PageQueryDto, pageArgs } from '../common/lms/page';

type Tx = Prisma.TransactionClient;
const courseSummary = {
  id: true,
  title: true,
  description: true,
  thumbnail: true,
  published: true,
  type: true,
} as const;

@Injectable()
export class ProgramsService {
  constructor(private prisma: PrismaService) {}

  private include(user: AuthUser) {
    return {
      courses: {
        where: isStaff(user) ? {} : { course: { published: true } },
        orderBy: { order: 'asc' as const },
        include: { course: { select: courseSummary } },
      },
    };
  }

  private async assertCourses(
    tx: Tx | PrismaService,
    workspaceId: string,
    courseIds: string[],
  ) {
    const unique = [...new Set(courseIds)];
    if (unique.length !== courseIds.length)
      throw new BadRequestException('courseIds must not contain duplicates');
    if (!unique.length) return;
    const found = await tx.course.count({
      where: { id: { in: unique }, workspaceId },
    });
    if (found !== unique.length)
      throw new NotFoundException('Course not found');
  }

  private async setOrder(tx: Tx, programId: string, courseIds: string[]) {
    await tx.programCourse.deleteMany({ where: { programId } });
    if (courseIds.length) {
      await tx.programCourse.createMany({
        data: courseIds.map((courseId, order) => ({
          programId,
          courseId,
          order,
        })),
      });
    }
  }

  async create(user: AuthUser, dto: CreateProgramDto) {
    const id = await this.prisma.$transaction(async (tx) => {
      await this.assertCourses(tx, user.workspaceId, dto.courseIds ?? []);
      const p = await tx.program.create({
        data: {
          workspaceId: user.workspaceId,
          title: dto.title.trim(),
          description: dto.description,
          published: dto.published ?? false,
        },
      });
      await this.setOrder(tx, p.id, dto.courseIds ?? []);
      return p.id;
    });
    return this.findOne(user, id);
  }

  async findAll(user: AuthUser, q: PageQueryDto) {
    const where: Prisma.ProgramWhereInput = {
      workspaceId: user.workspaceId,
      ...(isStaff(user) ? {} : { published: true }),
    };
    const { skip, take } = pageArgs(q, 100);
    const [items, total] = await Promise.all([
      this.prisma.program.findMany({
        where,
        skip,
        take,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        include: this.include(user),
      }),
      this.prisma.program.count({ where }),
    ]);
    return { items, total };
  }

  async findOne(user: AuthUser, id: string) {
    const p = await this.prisma.program.findFirst({
      where: {
        id,
        workspaceId: user.workspaceId,
        ...(isStaff(user) ? {} : { published: true }),
      },
      include: this.include(user),
    });
    if (!p) throw new NotFoundException('Program not found');
    return p;
  }

  private async owned(tx: Tx | PrismaService, user: AuthUser, id: string) {
    const p = await tx.program.findFirst({
      where: { id, workspaceId: user.workspaceId },
      select: { id: true },
    });
    if (!p) throw new NotFoundException('Program not found');
  }

  async update(user: AuthUser, id: string, dto: UpdateProgramDto) {
    await this.prisma.$transaction(async (tx) => {
      await this.owned(tx, user, id);
      if (dto.courseIds)
        await this.assertCourses(tx, user.workspaceId, dto.courseIds);
      await tx.program.updateMany({
        where: { id, workspaceId: user.workspaceId },
        data: {
          ...(dto.title !== undefined ? { title: dto.title.trim() } : {}),
          ...(dto.description !== undefined
            ? { description: dto.description }
            : {}),
          ...(dto.published !== undefined ? { published: dto.published } : {}),
        },
      });
      if (dto.courseIds) await this.setOrder(tx, id, dto.courseIds);
    });
    return this.findOne(user, id);
  }

  async setCourses(user: AuthUser, id: string, courseIds: string[]) {
    return this.update(user, id, { courseIds });
  }

  async addCourse(user: AuthUser, id: string, courseId: string) {
    await this.prisma.$transaction(async (tx) => {
      await this.owned(tx, user, id);
      await this.assertCourses(tx, user.workspaceId, [courseId]);
      const current = await tx.programCourse.findMany({
        where: { programId: id },
        orderBy: { order: 'asc' },
        select: { courseId: true },
      });
      if (current.some((c) => c.courseId === courseId)) return; // idempotent
      await tx.programCourse.create({
        data: { programId: id, courseId, order: current.length },
      });
    });
    return this.findOne(user, id);
  }

  async removeCourse(user: AuthUser, id: string, courseId: string) {
    await this.prisma.$transaction(async (tx) => {
      await this.owned(tx, user, id);
      const { count } = await tx.programCourse.deleteMany({
        where: { programId: id, courseId },
      });
      if (!count)
        throw new NotFoundException('Course is not part of this program');
      const rest = await tx.programCourse.findMany({
        where: { programId: id },
        orderBy: { order: 'asc' },
      });
      for (let i = 0; i < rest.length; i++)
        await tx.programCourse.update({
          where: { id: rest[i].id },
          data: { order: i },
        });
    });
    return this.findOne(user, id);
  }

  async remove(user: AuthUser, id: string) {
    await this.owned(this.prisma, user, id);
    await this.prisma.program.deleteMany({
      where: { id, workspaceId: user.workspaceId },
    });
    return { id, deleted: true };
  }
}
