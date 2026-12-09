import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import type { AuthUser } from '../auth/auth.types';
import { CreateCourseDto } from './dto/create-course.dto';
import { UpdateCourseDto } from './dto/update-course.dto';
import { ListCoursesQueryDto } from './dto/list-courses.dto';
import { isStaff } from '../common/lms/roles';
import { pageArgs } from '../common/lms/page';
import { slugMap } from '../common/lms/slug';
import { notifySafe } from '../common/lms/notify';

/** Lesson fields safe to show in outlines (no body, no video, no quiz). */
const outlineLesson = {
  id: true,
  moduleId: true,
  title: true,
  type: true,
  order: true,
  isPublished: true,
} as const;

@Injectable()
export class CoursesService {
  constructor(
    private prisma: PrismaService,
    private notifications: NotificationsService,
  ) {}

  async create(user: AuthUser, dto: CreateCourseDto) {
    const course = await this.prisma.course.create({
      data: {
        workspaceId: user.workspaceId,
        instructorId: user.id,
        title: dto.title.trim(),
        description: dto.description ?? '',
        type: dto.type,
        thumbnail: dto.thumbnail,
        validityMonths: dto.validityMonths,
        gracePeriodDays: dto.gracePeriodDays,
        published: dto.published ?? false,
      },
      include: {
        instructor: { select: { id: true, name: true, email: true } },
      },
    });
    await notifySafe(this.notifications, {
      workspaceId: user.workspaceId,
      type: 'COURSE_CREATED',
      title: 'New Course Created',
      message: `Course "${course.title}" was created and is ready for editing.`,
      link: `/courses/${course.id}`,
      actorName: course.instructor.name ?? undefined,
      actorEmail: course.instructor.email,
    });
    return { ...course, slug: await this.slugFor(user.workspaceId, course.id) };
  }

  private async slugFor(workspaceId: string, courseId: string) {
    const all = await this.prisma.course.findMany({
      where: { workspaceId },
      select: { id: true, title: true, createdAt: true },
    });
    return slugMap(all).get(courseId) ?? courseId;
  }

  async findAll(user: AuthUser, q: ListCoursesQueryDto) {
    const staff = isStaff(user);
    const where: Prisma.CourseWhereInput = { workspaceId: user.workspaceId };
    if (!staff) where.published = true;
    else if (q.published) where.published = q.published === 'true';
    if (q.q) where.title = { contains: q.q, mode: 'insensitive' };
    if (q.tagId) where.tags = { some: { tagId: q.tagId } };

    const { skip, take } = pageArgs(q, 100);
    const [rows, total, slugSource] = await Promise.all([
      this.prisma.course.findMany({
        where,
        skip,
        take,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        include: {
          modules: {
            orderBy: { order: 'asc' },
            include: {
              lessons: {
                where: staff ? {} : { isPublished: true },
                orderBy: { order: 'asc' },
                select: outlineLesson,
              },
            },
          },
          tags: {
            include: { tag: { select: { id: true, name: true, color: true } } },
          },
          _count: { select: { enrollments: true } },
        },
      }),
      this.prisma.course.count({ where }),
      this.prisma.course.findMany({
        where: { workspaceId: user.workspaceId },
        select: { id: true, title: true, createdAt: true },
      }),
    ]);
    const slugs = slugMap(slugSource);
    return {
      total,
      items: rows.map((c) => ({ ...c, slug: slugs.get(c.id) ?? c.id })),
    };
  }

  /** Loads by id or slug inside the caller's workspace. Students only ever see published courses. */
  private async resolve(user: AuthUser, idOrSlug: string) {
    const staff = isStaff(user);
    const base: Prisma.CourseWhereInput = {
      workspaceId: user.workspaceId,
      ...(staff ? {} : { published: true }),
    };
    let course = await this.prisma.course.findFirst({
      where: { ...base, id: idOrSlug },
      select: { id: true },
    });
    if (!course) {
      const all = await this.prisma.course.findMany({
        where: base,
        select: { id: true, title: true, createdAt: true },
      });
      // slugs are computed over ALL workspace courses so they never shift when visibility differs
      const full = staff
        ? all
        : await this.prisma.course.findMany({
            where: { workspaceId: user.workspaceId },
            select: { id: true, title: true, createdAt: true },
          });
      const slugs = slugMap(full);
      const hit = all.find((c) => slugs.get(c.id) === idOrSlug.toLowerCase());
      course = hit ? { id: hit.id } : null;
    }
    if (!course) throw new NotFoundException('Course not found');
    return course.id;
  }

  async findOne(user: AuthUser, idOrSlug: string) {
    const id = await this.resolve(user, idOrSlug);
    const staff = isStaff(user);
    const course = await this.prisma.course.findFirstOrThrow({
      where: { id, workspaceId: user.workspaceId },
      include: {
        instructor: { select: { id: true, name: true, image: true } },
        tags: {
          include: { tag: { select: { id: true, name: true, color: true } } },
        },
        modules: {
          orderBy: { order: 'asc' },
          include: {
            lessons: staff
              ? {
                  orderBy: { order: 'asc' },
                  include: { quiz: true, assignment: true },
                }
              : {
                  where: { isPublished: true },
                  orderBy: { order: 'asc' },
                  select: outlineLesson,
                },
          },
        },
        _count: { select: { enrollments: true } },
      },
    });
    return { ...course, slug: await this.slugFor(user.workspaceId, course.id) };
  }

  private async ownedOrThrow(user: AuthUser, id: string) {
    const c = await this.prisma.course.findFirst({
      where: { id, workspaceId: user.workspaceId },
    });
    if (!c) throw new NotFoundException('Course not found');
    return c;
  }

  async update(user: AuthUser, id: string, dto: UpdateCourseDto) {
    const before = await this.ownedOrThrow(user, id);
    const { count } = await this.prisma.course.updateMany({
      where: { id, workspaceId: user.workspaceId },
      data: { ...dto, ...(dto.title ? { title: dto.title.trim() } : {}) },
    });
    if (!count) throw new NotFoundException('Course not found');
    const updated = await this.findOne(user, id);
    if (!before.published && updated.published)
      await this.announcePublished(user, updated.id, updated.title);
    return updated;
  }

  async setPublished(user: AuthUser, id: string, published: boolean) {
    const before = await this.ownedOrThrow(user, id);
    await this.prisma.course.updateMany({
      where: { id, workspaceId: user.workspaceId },
      data: { published },
    });
    if (published && !before.published)
      await this.announcePublished(user, id, before.title);
    return this.findOne(user, id);
  }

  private announcePublished(user: AuthUser, id: string, title: string) {
    return notifySafe(this.notifications, {
      workspaceId: user.workspaceId,
      type: 'COURSE_PUBLISHED',
      title: 'Course Published',
      message: `"${title}" is now live and visible to learners.`,
      link: `/courses/${id}`,
    });
  }

  async remove(user: AuthUser, id: string) {
    await this.ownedOrThrow(user, id);
    await this.prisma.course.deleteMany({
      where: { id, workspaceId: user.workspaceId },
    });
    return { id, deleted: true };
  }
}
