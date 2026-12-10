import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  CreateWidgetDto,
  ListWidgetsQueryDto,
  UpdateWidgetDto,
} from './dto/widgets.dto';
import { pageArgs } from '../common/lms/page';

type Tx = Prisma.TransactionClient;
const courseSummary = {
  id: true,
  title: true,
  description: true,
  thumbnail: true,
  type: true,
  published: true,
} as const;

@Injectable()
export class WidgetsService {
  constructor(private prisma: PrismaService) {}

  async findAll(workspaceId: string, q: ListWidgetsQueryDto) {
    const { skip, take } = pageArgs(q, 100);
    const where = { workspaceId };
    const [items, total] = await Promise.all([
      this.prisma.widget.findMany({
        where,
        skip,
        take,
        include: {
          courses: {
            include: { course: { select: courseSummary } },
            orderBy: { order: 'asc' },
          },
          _count: { select: { courses: true } },
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      }),
      this.prisma.widget.count({ where }),
    ]);
    return { items, total };
  }

  async findOne(id: string, workspaceId: string) {
    const widget = await this.prisma.widget.findFirst({
      where: { id, workspaceId },
      include: {
        courses: {
          include: { course: { select: courseSummary } },
          orderBy: { order: 'asc' },
        },
        versions: { orderBy: { version: 'desc' }, take: 5 },
      },
    });
    if (!widget) throw new NotFoundException('Widget not found');
    return widget;
  }

  async versions(id: string, workspaceId: string) {
    const w = await this.prisma.widget.findFirst({
      where: { id, workspaceId },
      select: { id: true },
    });
    if (!w) throw new NotFoundException('Widget not found');
    const rows = await this.prisma.widgetVersion.findMany({
      where: { widgetId: id },
      orderBy: { version: 'desc' },
      take: 100,
    });
    return rows.map((v) => ({ ...v, config: safeJson(v.config) }));
  }

  /** Every referenced course must live in the caller's workspace (else 404, nothing is written). */
  private async assertCourses(
    tx: Tx,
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

  private async snapshot(tx: Tx, widgetId: string) {
    const w = await tx.widget.findUniqueOrThrow({
      where: { id: widgetId },
      include: { courses: { orderBy: { order: 'asc' } } },
    });
    const last = await tx.widgetVersion.findFirst({
      where: { widgetId },
      orderBy: { version: 'desc' },
    });
    await tx.widgetVersion.create({
      data: {
        widgetId,
        version: (last?.version ?? 0) + 1,
        config: JSON.stringify({
          name: w.name,
          theme: w.theme,
          layout: w.layout,
          primaryColor: w.primaryColor,
          courses: w.courses.map((c) => c.courseId),
        }),
      },
    });
  }

  async create(workspaceId: string, dto: CreateWidgetDto) {
    const id = await this.prisma.$transaction(async (tx) => {
      await this.assertCourses(tx, workspaceId, dto.courseIds ?? []);
      const w = await tx.widget.create({
        data: {
          workspaceId,
          name: dto.name.trim(),
          theme: dto.theme,
          layout: dto.layout,
          primaryColor: dto.primaryColor,
        },
      });
      if (dto.courseIds?.length) {
        await tx.widgetCourse.createMany({
          data: dto.courseIds.map((courseId, order) => ({
            widgetId: w.id,
            courseId,
            order,
          })),
        });
      }
      await this.snapshot(tx, w.id);
      return w.id;
    });
    return this.findOne(id, workspaceId);
  }

  async update(id: string, workspaceId: string, dto: UpdateWidgetDto) {
    await this.prisma.$transaction(async (tx) => {
      const w = await tx.widget.findFirst({
        where: { id, workspaceId },
        select: { id: true },
      });
      if (!w) throw new NotFoundException('Widget not found');
      if (dto.courseIds)
        await this.assertCourses(tx, workspaceId, dto.courseIds);
      await tx.widget.updateMany({
        where: { id, workspaceId },
        data: {
          ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
          ...(dto.theme !== undefined ? { theme: dto.theme } : {}),
          ...(dto.layout !== undefined ? { layout: dto.layout } : {}),
          ...(dto.primaryColor !== undefined
            ? { primaryColor: dto.primaryColor }
            : {}),
        },
      });
      if (dto.courseIds) {
        await tx.widgetCourse.deleteMany({ where: { widgetId: id } });
        if (dto.courseIds.length) {
          await tx.widgetCourse.createMany({
            data: dto.courseIds.map((courseId, order) => ({
              widgetId: id,
              courseId,
              order,
            })),
          });
        }
      }
      await this.snapshot(tx, id);
    });
    return this.findOne(id, workspaceId);
  }

  async remove(id: string, workspaceId: string) {
    await this.findOne(id, workspaceId);
    await this.prisma.widget.deleteMany({ where: { id, workspaceId } });
    return { id, deleted: true };
  }

  async getPublicEmbed(id: string) {
    const widget = await this.prisma.widget.findUnique({
      where: { id },
      include: {
        workspace: { select: { name: true, slug: true } },
        courses: {
          where: { course: { published: true } },
          orderBy: { order: 'asc' },
          include: {
            course: {
              select: {
                id: true,
                title: true,
                description: true,
                thumbnail: true,
                type: true,
              },
            },
          },
        },
      },
    });
    if (!widget) throw new NotFoundException('Widget not found');
    return {
      id: widget.id,
      name: widget.name,
      theme: widget.theme,
      layout: widget.layout,
      primaryColor: widget.primaryColor,
      organization: widget.workspace.name,
      organizationSlug: widget.workspace.slug,
      courses: widget.courses.map((wc) => wc.course),
    };
  }
}

function safeJson(s: string): unknown {
  try {
    return JSON.parse(s) as unknown;
  } catch {
    return null;
  }
}
