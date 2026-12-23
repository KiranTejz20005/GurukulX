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
import { CurrentUser, Roles, WorkspaceId } from '../auth/decorators';
import type { AuthUser } from '../auth/auth.types';
import { PageQueryDto } from '../common/lms/page';
import { AudienceService } from './audience.service';
import {
  BulkInviteDto,
  InviteDto,
  MembersQueryDto,
  ResetProgressDto,
  UpdateRoleDto,
} from './dto/audience.dto';

@Controller('audience')
export class AudienceController {
  constructor(private readonly audience: AudienceService) {}

  @Get('members')
  @Roles('INSTRUCTOR')
  members(@WorkspaceId() ws: string, @Query() q: MembersQueryDto) {
    return this.audience.getMembers(ws, q);
  }

  @Post('invite')
  @Roles('INSTRUCTOR')
  invite(@CurrentUser() user: AuthUser, @Body() dto: InviteDto) {
    return this.audience.inviteMember(user, dto.email, dto.role);
  }

  @Post('invite/bulk')
  @HttpCode(202)
  @Roles('INSTRUCTOR')
  inviteMany(@CurrentUser() user: AuthUser, @Body() dto: BulkInviteDto) {
    return this.audience.inviteMany(user, dto.emails, dto.role, dto.courseIds);
  }

  @Get('invites')
  @Roles('INSTRUCTOR')
  invites(@WorkspaceId() ws: string, @Query() q: PageQueryDto) {
    return this.audience.getPendingInvites(ws, q);
  }

  @Post('invites/:id/resend')
  @HttpCode(200)
  @Roles('INSTRUCTOR')
  resend(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.audience.resendInvite(user, id);
  }

  @Delete('invites/:id')
  @Roles('INSTRUCTOR')
  revoke(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.audience.revokeInvite(user, id);
  }

  @Post('reset-progress')
  @HttpCode(200)
  @Roles('INSTRUCTOR')
  resetProgress(@WorkspaceId() ws: string, @Body() dto: ResetProgressDto) {
    return this.audience.resetStudentProgress(ws, dto.courseId, dto.userId);
  }

  @Patch('members/:userId/role')
  @Roles('ADMIN')
  updateRole(
    @CurrentUser() user: AuthUser,
    @Param('userId') userId: string,
    @Body() dto: UpdateRoleDto,
  ) {
    return this.audience.updateMemberRole(user, userId, dto.role);
  }

  @Delete('members/:userId')
  @Roles('ADMIN')
  remove(@CurrentUser() user: AuthUser, @Param('userId') userId: string) {
    return this.audience.removeMember(user, userId);
  }
}
