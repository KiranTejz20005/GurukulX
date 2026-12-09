import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { pageArgs, paged } from '../common/admin-pagination';
import { NotificationsQueryDto } from './dto/notifications.dto';

/** Free-form string in the database; these are the types used by the app today. */
export type NotificationType =
  | 'ENROLLMENT'
  | 'COURSE_PUBLISHED'
  | 'COURSE_CREATED'
  | 'QUIZ_ATTEMPT'
  | 'SUBMISSION'
  | 'FORUM_POST'
  | 'API_KEY'
  | 'MEMBER_JOINED'
  | 'AI_COMPLETE'
  | 'SYSTEM'
  | (string & {});

export interface CreateNotificationDto {
  workspaceId: string;
  type: NotificationType;
  title: string;
  message: string;
  link?: string;
  actorName?: string;
  actorEmail?: string;
  metadata?: Record<string, unknown>;
}

const view = <T extends { metadata: string | null }>(n: T) => {
  let metadata: unknown = null;
  if (n.metadata) {
    try {
      metadata = JSON.parse(n.metadata);
    } catch {
      metadata = null;
    }
  }
  return { ...n, metadata };
};

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Used by other modules. The caller passes the workspace it is acting in. Failure to record a notification
   * must never break the business action that triggered it, so errors are logged and `null` is returned.
   */
  async create(dto: CreateNotificationDto) {
    try {
      return await this.prisma.notification.create({
        data: {
          workspaceId: dto.workspaceId,
          type: dto.type,
          title: dto.title.slice(0, 200),
          message: dto.message.slice(0, 2000),
          link: dto.link,
          actorName: dto.actorName,
          actorEmail: dto.actorEmail,
          metadata: dto.metadata ? JSON.stringify(dto.metadata) : null,
        },
      });
    } catch (e) {
      this.logger.error(
        `Could not create notification for workspace ${dto.workspaceId}: ${(e as Error).message}`,
      );
      return null;
    }
  }

  async findAll(workspaceId: string, q: NotificationsQueryDto) {
    const { page, pageSize, skip, take } = pageArgs(q);
    const where: Prisma.NotificationWhereInput = {
      workspaceId,
      ...(q.unread ? { read: false } : {}),
    };
    const [total, rows, unreadCount] = await Promise.all([
      this.prisma.notification.count({ where }),
      this.prisma.notification.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        skip,
        take,
      }),
      this.prisma.notification.count({ where: { workspaceId, read: false } }),
    ]);
    return { ...paged(rows.map(view), total, page, pageSize), unreadCount };
  }

  async unreadCount(workspaceId: string) {
    return {
      count: await this.prisma.notification.count({
        where: { workspaceId, read: false },
      }),
    };
  }

  async markOneRead(workspaceId: string, id: string) {
    const { count } = await this.prisma.notification.updateMany({
      where: { id, workspaceId },
      data: { read: true },
    });
    if (count === 0) throw new NotFoundException('Notification not found');
    return { success: true };
  }

  async markAllRead(workspaceId: string) {
    const { count } = await this.prisma.notification.updateMany({
      where: { workspaceId, read: false },
      data: { read: true },
    });
    return { updated: count };
  }

  async deleteOne(workspaceId: string, id: string) {
    const { count } = await this.prisma.notification.deleteMany({
      where: { id, workspaceId },
    });
    if (count === 0) throw new NotFoundException('Notification not found');
    return { success: true };
  }

  async clearAll(workspaceId: string) {
    const { count } = await this.prisma.notification.deleteMany({
      where: { workspaceId },
    });
    return { deleted: count };
  }
}
