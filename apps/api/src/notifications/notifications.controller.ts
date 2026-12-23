import { Controller, Delete, Get, Param, Patch, Query } from '@nestjs/common';
import { CurrentUser, Roles } from '../auth/decorators';
import type { AuthUser } from '../auth/auth.types';
import { NotificationsService } from './notifications.service';
import { NotificationsQueryDto } from './dto/notifications.dto';

/** Everyone sees their own notifications; staff also see the ones shared with the workspace's staff. */
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get()
  list(@CurrentUser() user: AuthUser, @Query() q: NotificationsQueryDto) {
    return this.notifications.findAll(user, q);
  }

  @Get('unread-count')
  unread(@CurrentUser() user: AuthUser) {
    return this.notifications.unreadCount(user);
  }

  @Patch('mark-all-read')
  markAll(@CurrentUser() user: AuthUser) {
    return this.notifications.markAllRead(user);
  }

  @Patch(':id/read')
  markOne(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.notifications.markOneRead(user, id);
  }

  @Delete('clear-all')
  @Roles('ADMIN')
  clearAll(@CurrentUser() user: AuthUser) {
    return this.notifications.clearAll(user);
  }

  @Delete(':id')
  deleteOne(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.notifications.deleteOne(user, id);
  }
}
