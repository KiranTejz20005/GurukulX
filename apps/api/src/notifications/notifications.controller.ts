import { Controller, Delete, Get, Param, Patch, Query } from '@nestjs/common';
import { Roles, WorkspaceId } from '../auth/decorators';
import { NotificationsService } from './notifications.service';
import { NotificationsQueryDto } from './dto/notifications.dto';

@Controller('notifications')
@Roles('INSTRUCTOR')
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get() list(@WorkspaceId() ws: string, @Query() q: NotificationsQueryDto) {
    return this.notifications.findAll(ws, q);
  }

  @Get('unread-count') unread(@WorkspaceId() ws: string) {
    return this.notifications.unreadCount(ws);
  }

  @Patch('mark-all-read') markAll(@WorkspaceId() ws: string) {
    return this.notifications.markAllRead(ws);
  }

  @Patch(':id/read') markOne(
    @WorkspaceId() ws: string,
    @Param('id') id: string,
  ) {
    return this.notifications.markOneRead(ws, id);
  }

  @Delete('clear-all') @Roles('ADMIN') clearAll(@WorkspaceId() ws: string) {
    return this.notifications.clearAll(ws);
  }

  @Delete(':id') deleteOne(@WorkspaceId() ws: string, @Param('id') id: string) {
    return this.notifications.deleteOne(ws, id);
  }
}
