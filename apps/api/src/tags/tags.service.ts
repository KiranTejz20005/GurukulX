import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import {
  CreateTagDto,
  CreateTagGroupDto,
  ListTagsQueryDto,
  UpdateTagDto,
  UpdateTagGroupDto,
} from './dto/tags.dto';
import { PageQueryDto, pageArgs } from '../common/lms/page';

const tagInclude = {
  group: true,
  _count: { select: { courses: true } },
} as const;

@Injectable()
export class TagsService {
  constructor(private prisma: PrismaService) {}

  async getGroups(workspaceId: string, q: PageQueryDto) {
    const { skip, take } = pageArgs(q, 100);
    const where = { workspaceId };
    const [items, total] = await Promise.all([
      this.prisma.tagGroup.findMany({
        where,
        skip,
        take,
        include: {
          tags: {
            include: { _count: { select: { courses: true } } },
            orderBy: { name: 'asc' },
          },
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      }),
      this.prisma.tagGroup.count({ where }),
    ]);
    return { items, total };
  }

  createGroup(workspaceId: string, dto: CreateTagGroupDto) {
    return this.prisma.tagGroup.create({
      data: {
        workspaceId,
        name: dto.name.trim(),
        description: dto.description,
        selectionMode: dto.selectionMode ?? 'SINGLE',
      },
      include: { tags: true },
    });
  }

  private async groupOr404(workspaceId: string, id: string) {
    const g = await this.prisma.tagGroup.findFirst({
      where: { id, workspaceId },
    });
    if (!g) throw new NotFoundException('Tag group not found');
    return g;
  }

  async updateGroup(id: string, workspaceId: string, dto: UpdateTagGroupDto) {
    await this.groupOr404(workspaceId, id);
    await this.prisma.tagGroup.updateMany({
      where: { id, workspaceId },
      data: { ...dto, ...(dto.name ? { name: dto.name.trim() } : {}) },
    });
    return this.prisma.tagGroup.findFirstOrThrow({
      where: { id, workspaceId },
      include: { tags: true },
    });
  }

  async deleteGroup(id: string, workspaceId: string) {
    await this.groupOr404(workspaceId, id);
    await this.prisma.tagGroup.deleteMany({ where: { id, workspaceId } }); // tags are detached (onDelete: SetNull)
    return { id, deleted: true };
  }

  async getTags(workspaceId: string, q: ListTagsQueryDto) {
    const { skip, take } = pageArgs(q, 100);
    const where = { workspaceId, ...(q.groupId ? { groupId: q.groupId } : {}) };
    const [items, total] = await Promise.all([
      this.prisma.tag.findMany({
        where,
        skip,
        take,
        include: tagInclude,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      }),
      this.prisma.tag.count({ where }),
    ]);
    return { items, total };
  }

  private async assertNameFree(
    workspaceId: string,
    name: string,
    exceptId?: string,
  ) {
    const dup = await this.prisma.tag.findFirst({
      where: {
        workspaceId,
        name: { equals: name.trim(), mode: 'insensitive' },
        ...(exceptId ? { id: { not: exceptId } } : {}),
      },
      select: { id: true },
    });
    if (dup) throw new ConflictException('A tag with this name already exists');
  }

  async createTag(workspaceId: string, dto: CreateTagDto) {
    if (dto.groupId) await this.groupOr404(workspaceId, dto.groupId);
    await this.assertNameFree(workspaceId, dto.name);
    return this.prisma.tag.create({
      data: {
        workspaceId,
        name: dto.name.trim(),
        color: dto.color ?? '#3b82f6',
        description: dto.description,
        groupId: dto.groupId,
      },
      include: tagInclude,
    });
  }

  async updateTag(id: string, workspaceId: string, dto: UpdateTagDto) {
    const tag = await this.prisma.tag.findFirst({ where: { id, workspaceId } });
    if (!tag) throw new NotFoundException('Tag not found');
    if (dto.groupId) await this.groupOr404(workspaceId, dto.groupId);
    if (dto.name) await this.assertNameFree(workspaceId, dto.name, id);
    await this.prisma.tag.updateMany({
      where: { id, workspaceId },
      data: { ...dto, ...(dto.name ? { name: dto.name.trim() } : {}) },
    });
    return this.prisma.tag.findFirstOrThrow({
      where: { id, workspaceId },
      include: tagInclude,
    });
  }

  async deleteTag(id: string, workspaceId: string) {
    const tag = await this.prisma.tag.findFirst({ where: { id, workspaceId } });
    if (!tag) throw new NotFoundException('Tag not found');
    await this.prisma.tag.deleteMany({ where: { id, workspaceId } }); // CourseTag rows cascade
    return { id, deleted: true };
  }

  /** Both the course and the tag must belong to the caller's workspace. SINGLE-mode groups keep one tag per course. */
  async assignTagToCourse(
    workspaceId: string,
    courseId: string,
    tagId: string,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const [course, tag] = await Promise.all([
        tx.course.findFirst({
          where: { id: courseId, workspaceId },
          select: { id: true },
        }),
        tx.tag.findFirst({
          where: { id: tagId, workspaceId },
          include: { group: true },
        }),
      ]);
      if (!course) throw new NotFoundException('Course not found');
      if (!tag) throw new NotFoundException('Tag not found');
      if (tag.group?.selectionMode === 'SINGLE') {
        await tx.courseTag.deleteMany({
          where: {
            courseId,
            tagId: { not: tagId },
            tag: { groupId: tag.groupId },
          },
        });
      }
      return tx.courseTag.upsert({
        where: { courseId_tagId: { courseId, tagId } },
        create: { courseId, tagId },
        update: {},
      });
    });
  }

  async removeTagFromCourse(
    workspaceId: string,
    courseId: string,
    tagId: string,
  ) {
    const [course, tag] = await Promise.all([
      this.prisma.course.findFirst({
        where: { id: courseId, workspaceId },
        select: { id: true },
      }),
      this.prisma.tag.findFirst({
        where: { id: tagId, workspaceId },
        select: { id: true },
      }),
    ]);
    if (!course) throw new NotFoundException('Course not found');
    if (!tag) throw new NotFoundException('Tag not found');
    await this.prisma.courseTag.deleteMany({ where: { courseId, tagId } });
    return { courseId, tagId, removed: true };
  }
}
