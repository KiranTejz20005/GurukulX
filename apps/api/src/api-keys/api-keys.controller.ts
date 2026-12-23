import { Body, Controller, Delete, Get, Param, Post } from '@nestjs/common';
import { CurrentUser, Roles, SessionOnly } from '../auth/decorators';
import type { AuthUser } from '../auth/auth.types';
import { ApiKeysService } from './api-keys.service';
import { CreateApiKeyDto } from './dto';

/** ADMIN only. API keys are capped to INSTRUCTOR by the auth guard, so a key can never reach these routes. */
@Controller('api-keys')
@Roles('ADMIN')
@SessionOnly()
export class ApiKeysController {
  constructor(private readonly apiKeys: ApiKeysService) {}

  @Get()
  findAll(@CurrentUser() user: AuthUser) {
    return this.apiKeys.findAll(user.workspaceId);
  }

  @Post()
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateApiKeyDto) {
    return this.apiKeys.create(user, dto);
  }

  @Delete(':id')
  remove(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.apiKeys.revoke(id, user);
  }
}
