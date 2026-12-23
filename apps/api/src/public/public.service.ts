import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CatalogQueryDto } from '../enrollments/dto/enrollments.dto';
import { parseBranding } from '../common/lms/branding';
import { envelope, pageArgs } from '../common/lms/page';
import { byIdOrSlug, courseSlug } from '../common/lms/slug';
import { lessonMedia, mediaSelect } from '../common/lms/lesson-media';
import { StorageService } from '../storage/storage.service';

@Injectable()
export class PublicService {
  constructor(
    private prisma: PrismaService,
    private storage: StorageService,
  ) {}

  private async ws(slug: string) {
    const ws = await this.prisma.workspace.findFirst({
      where: { slug: { equals: slug, mode: 'insensitive' } },
      select: { id: true, name: true, slug: true, branding: true },
    });
    if (!ws) throw new NotFoundException('Organization not found');
    return ws;
  }

  async workspace(slug: string) {
    const ws = await this.ws(slug);
    const courseCount = await this.prisma.course.count({
      where: { workspaceId: ws.id, published: true },
    });
    return {
      name: ws.name,
      slug: ws.slug,
      branding: parseBranding(ws.branding),
      courseCount,
    };
  }

  async courses(slug: string, q: CatalogQueryDto) {
    const ws = await this.ws(slug);
    const where = {
      workspaceId: ws.id,
      published: true,
      ...(q.q
        ? { title: { contains: q.q, mode: 'insensitive' as const } }
        : {}),
    };
    const { page, pageSize, skip, take } = pageArgs(q);
    const [rows, total] = await Promise.all([
      this.prisma.course.findMany({
        where,
        skip,
        take,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        select: {
          id: true,
          slug: true,
          title: true,
          description: true,
          thumbnail: true,
          type: true,
          instructor: { select: { name: true } },
          tags: {
            select: { tag: { select: { id: true, name: true, color: true } } },
          },
          modules: {
            select: {
              _count: { select: { lessons: { where: { isPublished: true } } } },
            },
          },
        },
      }),
      this.prisma.course.count({ where }),
    ]);
    const items = rows.map(({ modules, tags, instructor, ...c }) => ({
      ...c,
      slug: courseSlug(c),
      instructorName: instructor.name,
      tags: tags.map((t) => t.tag),
      moduleCount: modules.length,
      lessonCount: modules.reduce((n, m) => n + m._count.lessons, 0),
    }));
    return envelope(items, total, page, pageSize);
  }

  /**
   * Course outline of published lessons. The body/video is exposed only for the free-preview lesson
   * (lessons flagged `isPreview`); every other lesson is outline-only until the learner enrolls.
   */
  async course(slug: string, idOrSlug: string) {
    const ws = await this.ws(slug);
    const course = await this.prisma.course.findFirst({
      where: {
        workspaceId: ws.id,
        published: true,
        ...byIdOrSlug(idOrSlug),
      },
      select: {
        id: true,
        slug: true,
        title: true,
        description: true,
        thumbnail: true,
        type: true,
        instructor: { select: { name: true, image: true } },
        tags: {
          select: { tag: { select: { id: true, name: true, color: true } } },
        },
        modules: {
          orderBy: { order: 'asc' },
          select: {
            id: true,
            title: true,
            order: true,
            lessons: {
              where: { isPublished: true },
              orderBy: { order: 'asc' },
              select: {
                id: true,
                title: true,
                type: true,
                order: true,
                isPreview: true,
                content: true,
                videoUrl: true,
                media: mediaSelect,
              },
            },
          },
        },
      },
    });

    if (!course) throw new NotFoundException('Course not found');
    return {
      id: course.id,
      slug: courseSlug(course),
      title: course.title,
      description: course.description,
      thumbnail: course.thumbnail,
      type: course.type,
      published: true,
      instructor: course.instructor,
      tags: course.tags.map((t) => t.tag),
      organization: { name: ws.name, slug: ws.slug },
      modules: await Promise.all(
        course.modules.map(async (m) => ({
          id: m.id,
          title: m.title,
          order: m.order,
          lessons: await Promise.all(
            m.lessons.map(async (l) => {
              const isPreview = l.isPreview;
              return {
                id: l.id,
                title: l.title,
                type: l.type,
                order: l.order,
                isPreview,
                ...(isPreview
                  ? {
                      content: l.content,
                      videoUrl: l.videoUrl,
                      media: await lessonMedia(this.storage, l.media),
                    }
                  : {}),
              };
            }),
          ),
        })),
      ),
    };
  }

  async certificate(number: string) {
    const c = await this.prisma.certificate.findUnique({
      where: { certificateNumber: number.trim().toUpperCase() },
      select: {
        certificateNumber: true,
        issuedAt: true,
        expiresAt: true,
        status: true,
        user: { select: { name: true } },
        course: { select: { title: true } },
        workspace: { select: { name: true } },
      },
    });
    if (!c) throw new NotFoundException('Certificate not found');
    const expired = c.expiresAt !== null && c.expiresAt < new Date();
    return {
      valid: c.status === 'ACTIVE' && !expired,
      certificateNumber: c.certificateNumber,
      status: expired && c.status === 'ACTIVE' ? 'EXPIRED' : c.status,
      recipientName: c.user.name,
      courseTitle: c.course.title,
      organization: c.workspace.name,
      issuedAt: c.issuedAt,
      expiresAt: c.expiresAt,
    };
  }
}
