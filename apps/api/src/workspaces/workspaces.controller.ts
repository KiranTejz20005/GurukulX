import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Patch,
  Post,
} from '@nestjs/common';
import { CurrentUser, Roles } from '../auth/decorators';
import type { AuthUser } from '../auth/auth.types';
import { WorkspacesService } from './workspaces.service';
import {
  CreateWorkspaceDto,
  DeleteWorkspaceDto,
  UpdateWorkspaceDto,
} from './dto/create-workspace.dto';

/** No endpoint here accepts a workspace id: everything acts on the caller's own memberships / current workspace. */
@Controller('workspaces')
export class WorkspacesController {
  constructor(private readonly workspaces: WorkspacesService) {}

  @Post()
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateWorkspaceDto) {
    return this.workspaces.create(user, dto);
  }

  @Get()
  listMine(@CurrentUser() user: AuthUser) {
    return this.workspaces.listMine(user.id);
  }

  @Get('current')
  getCurrent(@CurrentUser() user: AuthUser) {
    return this.workspaces.getCurrent(user);
  }

  @Get('setup-progress')
  setupProgress(@CurrentUser() user: AuthUser) {
    return this.workspaces.getSetupProgress(user);
  }

  @Patch('current')
  @Roles('ADMIN')
  update(@CurrentUser() user: AuthUser, @Body() dto: UpdateWorkspaceDto) {
    return this.workspaces.updateCurrent(user, dto);
  }

  @Delete('current')
  @HttpCode(200)
  @Roles('ADMIN')
  remove(@CurrentUser() user: AuthUser, @Body() dto: DeleteWorkspaceDto) {
    return this.workspaces.removeCurrent(user, dto.confirmSlug);
  }
}
