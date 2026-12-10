import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  Res,
  UseInterceptors,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { AuthService } from './auth.service';
import { CurrentUser, Public } from './decorators';
import type { AuthUser } from './auth.types';
import {
  AcceptInviteDto,
  ForgotPasswordDto,
  LoginDto,
  RefreshDto,
  ResetPasswordDto,
  SignupDto,
  SwitchWorkspaceDto,
} from './dto/auth.dto';
import type { Request, Response } from 'express';
import {
  clearRefreshCookie,
  presentedRefreshToken,
  RefreshCookieInterceptor,
} from './refresh-cookie';

const refreshLimit = () => ({
  default: { limit: process.env.NODE_ENV === 'test' ? 1000 : 60, ttl: 60_000 },
});
const strict = () => ({
  default: { limit: process.env.NODE_ENV === 'test' ? 1000 : 10, ttl: 60_000 },
});

@Controller('auth')
@UseInterceptors(RefreshCookieInterceptor)
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Throttle(strict())
  @Post('signup')
  signup(@Body() dto: SignupDto, @Headers('user-agent') ua?: string) {
    return this.auth.signup(dto, ua);
  }

  @Public()
  @Throttle(strict())
  @Post('login')
  @HttpCode(HttpStatus.OK)
  login(@Body() dto: LoginDto, @Headers('user-agent') ua?: string) {
    return this.auth.login(dto, ua);
  }

  @Public()
  @Throttle(refreshLimit())
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  refresh(
    @Body() dto: RefreshDto,
    @Req() req: Request,
    @Headers('user-agent') ua?: string,
  ) {
    return this.auth.refresh(presentedRefreshToken(req, dto.refreshToken), ua);
  }

  @Public()
  @Post('logout')
  @HttpCode(HttpStatus.OK)
  logout(
    @Body() dto: RefreshDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const token = presentedRefreshToken(req, dto.refreshToken);
    clearRefreshCookie(res);
    return this.auth.logout(token);
  }

  @Public()
  @Throttle(strict())
  @Post('forgot-password')
  @HttpCode(HttpStatus.OK)
  forgotPassword(@Body() dto: ForgotPasswordDto) {
    return this.auth.forgotPassword(dto.email);
  }

  @Public()
  @Throttle(strict())
  @Post('reset-password')
  @HttpCode(HttpStatus.OK)
  resetPassword(@Body() dto: ResetPasswordDto) {
    return this.auth.resetPassword(dto.token, dto.newPassword);
  }

  @Public()
  @Throttle(strict())
  @Post('accept-invite')
  @HttpCode(HttpStatus.OK)
  acceptInvite(
    @Body() dto: AcceptInviteDto,
    @Headers('user-agent') ua?: string,
  ) {
    return this.auth.acceptInvite(dto, ua);
  }

  @Post('switch-workspace')
  @HttpCode(HttpStatus.OK)
  switchWorkspace(
    @CurrentUser() user: AuthUser,
    @Body() dto: SwitchWorkspaceDto,
    @Headers('user-agent') ua?: string,
  ) {
    return this.auth.switchWorkspace(user.id, dto.workspaceId, ua);
  }

  @Get('me')
  me(@CurrentUser() user: AuthUser) {
    return this.auth.me(user.id, user.workspaceId);
  }
}
