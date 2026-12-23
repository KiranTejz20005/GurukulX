import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { EventsService } from '../events/events.service';
import type { AuthUser } from '../auth/auth.types';
import { CreateForumDto, UpdateForumDto } from './dto/forums.dto';
import { PageQueryDto, envelope, pageArgs } from '../common/lms/page';
import { isStaff } from '../common/lms/roles';
import { notifySafe } from '../common/lms/notify';

/** Public author fields only: never email or password hash. */
const author = { select: { id: true, name: true, image: true } } as const;

@Injectable()
export class ForumsService {
  constructor(
    private prisma: PrismaService,
    private notifications: NotificationsService,
    private events: EventsService,
  ) {}

  async findAll(workspaceId: string, q: PageQueryDto) {
    const { skip, take } = pageArgs(q, 100);
    const where = { workspaceId };
    const [items, total] = await Promise.all([
      this.prisma.forum.findMany({
        where,
        skip,
        take,
        include: {
          posts: {
            orderBy: { createdAt: 'desc' },
            take: 5,
            include: { user: author },
          },
          _count: { select: { posts: true } },
        },
        orderBy: [{ id: 'desc' }],
      }),
      this.prisma.forum.count({ where }),
    ]);
    return { items, total };
  }

  createForum(workspaceId: string, dto: CreateForumDto) {
    return this.prisma.forum.create({
      data: {
        workspaceId,
        title: dto.title,
        description: dto.description,
      },
      include: { _count: { select: { posts: true } } },
    });
  }

  private async forumOr404(workspaceId: string, id: string) {
    const f = await this.prisma.forum.findFirst({ where: { id, workspaceId } });
    if (!f) throw new NotFoundException('Forum not found');
    return f;
  }

  async findOne(workspaceId: string, id: string, q: PageQueryDto) {
    const forum = await this.forumOr404(workspaceId, id);
    const posts = await this.listPosts(workspaceId, id, q);
    return {
      ...forum,
      posts: posts.items,
      postsTotal: posts.total,
      page: posts.page,
      pageSize: posts.pageSize,
    };
  }

  async listPosts(workspaceId: string, forumId: string, q: PageQueryDto) {
    await this.forumOr404(workspaceId, forumId);
    const { page, pageSize, skip, take } = pageArgs(q, 20);
    const [items, total] = await Promise.all([
      this.prisma.forumPost.findMany({
        where: { forumId, parentId: null },
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        skip,
        take,
        include: {
          user: author,
          replies: { orderBy: { createdAt: 'asc' }, include: { user: author } },
        },
      }),
      this.prisma.forumPost.count({ where: { forumId, parentId: null } }),
    ]);
    return envelope(items, total, page, pageSize);
  }

  async updateForum(workspaceId: string, id: string, dto: UpdateForumDto) {
    await this.forumOr404(workspaceId, id);
    await this.prisma.forum.updateMany({
      where: { id, workspaceId },
      data: dto,
    });
    return this.forumOr404(workspaceId, id);
  }

  async deleteForum(workspaceId: string, id: string) {
    await this.forumOr404(workspaceId, id);
    await this.prisma.forum.deleteMany({ where: { id, workspaceId } });
    return { id, deleted: true };
  }

  async createPost(
    user: AuthUser,
    forumId: string,
    content: string,
    parentId?: string,
  ) {
    const forum = await this.forumOr404(user.workspaceId, forumId);
    let answered: string | null = null;
    if (parentId) {
      const parent = await this.prisma.forumPost.findFirst({
        where: { id: parentId, forumId },
      });
      if (!parent) throw new NotFoundException('Parent post not found');
      if (parent.parentId)
        throw new BadRequestException('Replies can only be one level deep');
      if (parent.userId !== user.id) answered = parent.userId;
    }
    const post = await this.prisma.$transaction(async (tx) => {
      const created = await tx.forumPost.create({
        data: {
          forumId,
          userId: user.id,
          content,
          parentId: parentId ?? null,
        },
        include: { user: author },
      });
      if (answered)
        await this.events.record(tx, {
          type: 'forum.replied',
          workspaceId: user.workspaceId,
          userId: answered,
          byUserId: user.id,
          forumId,
        });
      return created;
    });
    await notifySafe(this.notifications, {
      workspaceId: user.workspaceId,
      type: 'FORUM_POST',
      title: 'New Community Discussion Post',
      message: `${post.user.name ?? 'A member'} posted in "${forum.title}": "${post.content.slice(0, 60)}${post.content.length > 60 ? '…' : ''}"`,
      link: `/community/${forumId}`,
      actorName: post.user.name ?? undefined,
    });
    return post;
  }

  async deletePost(user: AuthUser, id: string) {
    const post = await this.prisma.forumPost.findFirst({
      where: { id, forum: { workspaceId: user.workspaceId } },
    });
    if (!post) throw new NotFoundException('Post not found');
    if (post.userId !== user.id && !isStaff(user))
      throw new ForbiddenException(
        'Only the author or a moderator can delete this post',
      );
    await this.prisma.forumPost.deleteMany({
      where: { id, forum: { workspaceId: user.workspaceId } },
    });
    return { id, deleted: true };
  }
}
