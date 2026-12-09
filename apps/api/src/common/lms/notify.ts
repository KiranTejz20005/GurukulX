import { Logger } from '@nestjs/common';
import type {
  NotificationsService,
  CreateNotificationDto,
} from '../../notifications/notifications.service';

const log = new Logger('LmsNotify');

/** Notifications are best-effort: a failure must never fail the user's request. */
export async function notifySafe(
  svc: NotificationsService | undefined,
  dto: CreateNotificationDto,
) {
  if (!svc) return;
  try {
    await svc.create(dto);
  } catch (e) {
    log.warn(`notification failed: ${(e as Error).message}`);
  }
}
