import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser, SessionOnly } from '../auth/decorators';
import type { AuthUser } from '../auth/auth.types';
import { AuthService } from '../auth/auth.service';
import { AccountService } from './account.service';
import { ChangePasswordDto, UpdateAccountDto } from './account.dto';

const strict = () => ({
  default: { limit: process.env.NODE_ENV === 'test' ? 1000 : 10, ttl: 60_000 },
});

/** The signed-in person's own account, independent of any workspace. */
@SessionOnly()
@Controller('account')
export class AccountController {
  constructor(
    private readonly account: AccountService,
    private readonly auth: AuthService,
  ) {}

  @Get()
  profile(@CurrentUser() user: AuthUser) {
    return this.account.profile(user.id);
  }

  @Patch()
  update(@CurrentUser() user: AuthUser, @Body() dto: UpdateAccountDto) {
    return this.account.update(user.id, dto);
  }

  @Post('password')
  @Throttle(strict())
  @HttpCode(200)
  changePassword(
    @CurrentUser() user: AuthUser,
    @Body() dto: ChangePasswordDto,
  ) {
    return this.auth.changePassword(
      user.id,
      user.sessionId,
      dto.currentPassword,
      dto.newPassword,
    );
  }

  @Get('sessions')
  sessions(@CurrentUser() user: AuthUser) {
    return this.account.sessions(user.id, user.sessionId);
  }

  @Post('sessions/revoke-others')
  @HttpCode(200)
  revokeOthers(@CurrentUser() user: AuthUser) {
    return this.account.revokeOtherSessions(user.id, user.sessionId);
  }

  @Delete('sessions/:id')
  revoke(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.account.revokeSession(user.id, id);
  }

  @Post('verify-email/resend')
  @Throttle(strict())
  @HttpCode(200)
  resend(@CurrentUser() user: AuthUser) {
    return this.account.resendVerification(user.id);
  }
}
