import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { envelope, pageArgs } from '../common/lms/page';
import { isStaff } from '../common/lms/roles';
import type { AuthUser } from '../auth/auth.types';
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
  | 'GRADE'
  | 'CERTIFICATE'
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
   * Shares a notification with the workspace's staff (learner notifications come from EventsService). Failure to record a notification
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

  /** What this person may see: their own notifications plus, for staff, the shared ones. */
  private visible(user: AuthUser): Prisma.NotificationWhereInput {
    return {
      workspaceId: user.workspaceId,
      OR: [{ userId: user.id }, ...(isStaff(user) ? [{ userId: null }] : [])],
    };
  }

  /** `read` on the row is the old workspace-wide flag; it still counts as read for everybody. */
  private unread(user: AuthUser): Prisma.NotificationWhereInput {
    return {
      ...this.visible(user),
      read: false,
      receipts: { none: { userId: user.id } },
    };
  }

  async findAll(user: AuthUser, q: NotificationsQueryDto) {
    const { page, pageSize, skip, take } = pageArgs(q);
    const where = q.unread ? this.unread(user) : this.visible(user);
    const [total, rows, unreadCount] = await Promise.all([
      this.prisma.notification.count({ where }),
      this.prisma.notification.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        skip,
        take,
        include: { receipts: { where: { userId: user.id } } },
      }),
      this.prisma.notification.count({ where: this.unread(user) }),
    ]);
    const items = rows.map(({ receipts, ...n }) =>
      view({ ...n, read: n.read || receipts.length > 0 }),
    );
    return { ...envelope(items, total, page, pageSize), unreadCount };
  }

  async unreadCount(user: AuthUser) {
    return {
      count: await this.prisma.notification.count({ where: this.unread(user) }),
    };
  }

  async markOneRead(user: AuthUser, id: string) {
    const n = await this.prisma.notification.findFirst({
      where: { ...this.visible(user), id },
      select: { id: true },
    });
    if (!n) throw new NotFoundException('Notification not found');
    await this.prisma.notificationReceipt.createMany({
      data: [{ notificationId: id, userId: user.id }],
      skipDuplicates: true,
    });
    return { success: true };
  }

  async markAllRead(user: AuthUser) {
    const rows = await this.prisma.notification.findMany({
      where: this.unread(user),
      select: { id: true },
    });
    const { count } = await this.prisma.notificationReceipt.createMany({
      data: rows.map((n) => ({ notificationId: n.id, userId: user.id })),
      skipDuplicates: true,
    });
    return { updated: count };
  }

  /** Staff share one list, so deleting a shared notification removes it for all of them. */
  async deleteOne(user: AuthUser, id: string) {
    const { count } = await this.prisma.notification.deleteMany({
      where: { ...this.visible(user), id },
    });
    if (count === 0) throw new NotFoundException('Notification not found');
    return { success: true };
  }

  async clearAll(user: AuthUser) {
    const { count } = await this.prisma.notification.deleteMany({
      where: this.visible(user),
    });
    return { deleted: count };
  }
}
