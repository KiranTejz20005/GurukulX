import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  CurrentUser,
  Roles,
  SessionOnly,
  WorkspaceId,
} from '../auth/decorators';
import type { AuthUser } from '../auth/auth.types';
import { PageQueryDto } from '../common/lms/page';
import { WebhooksService } from './webhooks.service';
import { CreateWebhookDto, UpdateWebhookDto } from './webhooks.dto';

@Roles('ADMIN')
@SessionOnly()
@Controller('webhooks')
export class WebhooksController {
  constructor(private readonly webhooks: WebhooksService) {}

  @Get()
  list(@WorkspaceId() ws: string) {
    return this.webhooks.list(ws);
  }

  @Post()
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateWebhookDto) {
    return this.webhooks.create(user, dto);
  }

  @Patch(':id')
  update(
    @WorkspaceId() ws: string,
    @Param('id') id: string,
    @Body() dto: UpdateWebhookDto,
  ) {
    return this.webhooks.update(ws, id, dto);
  }

  @Delete(':id')
  remove(@WorkspaceId() ws: string, @Param('id') id: string) {
    return this.webhooks.remove(ws, id);
  }

  @Post(':id/rotate-secret')
  @HttpCode(200)
  rotate(@WorkspaceId() ws: string, @Param('id') id: string) {
    return this.webhooks.rotateSecret(ws, id);
  }

  @Post(':id/test')
  test(@WorkspaceId() ws: string, @Param('id') id: string) {
    return this.webhooks.sendTest(ws, id);
  }

  @Get(':id/deliveries')
  deliveries(
    @WorkspaceId() ws: string,
    @Param('id') id: string,
    @Query() q: PageQueryDto,
  ) {
    return this.webhooks.deliveries(ws, id, q);
  }

  @Post(':id/deliveries/:deliveryId/redeliver')
  redeliver(
    @WorkspaceId() ws: string,
    @Param('id') id: string,
    @Param('deliveryId') deliveryId: string,
  ) {
    return this.webhooks.redeliver(ws, id, deliveryId);
  }
}
