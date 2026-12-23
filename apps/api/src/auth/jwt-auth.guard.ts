import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { createHash } from 'crypto';
import type { Request } from 'express';
import { PrismaService } from '../prisma/prisma.service';
import { IS_PUBLIC_KEY, SESSION_ONLY_KEY } from './decorators';
import { scopesAllow } from './scopes';
import { AuthUser, JwtPayload } from './auth.types';

export const sha256 = (v: string) =>
  createHash('sha256').update(v).digest('hex');

/**
 * Global guard. Identity comes ONLY from a verified JWT (Authorization: Bearer <jwt>) or a workspace
 * API key (x-api-key: gk_live_...). Workspace membership is re-checked against the database on every request.
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private reflector: Reflector,
    private jwt: JwtService,
    private prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    const req = context
      .switchToHttp()
      .getRequest<Request & { user?: AuthUser }>();
    const header: string | undefined = req.headers['authorization'];
    const bearer = header?.startsWith('Bearer ')
      ? header.slice(7).trim()
      : undefined;
    const apiKey: string | undefined =
      (req.headers['x-api-key'] as string | undefined) ??
      (bearer?.startsWith('gk_') ? bearer : undefined);

    if (isPublic && !bearer && !apiKey) return true;

    try {
      if (apiKey) req.user = await this.fromApiKey(apiKey);
      else if (bearer) req.user = await this.fromJwt(bearer);
      else throw new UnauthorizedException('Authentication required');
    } catch (e) {
      if (isPublic) return true; // bad credentials on a public route are ignored, not fatal
      // Anything else (e.g. the database is down) is a server problem. Reporting it as bad credentials
      // would sign everybody out.
      throw e;
    }
    if (isPublic || !req.user?.apiKeyId) return true;

    const sessionOnly = this.reflector.getAllAndOverride<boolean>(
      SESSION_ONLY_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (sessionOnly)
      throw new ForbiddenException('API keys cannot be used for this action');
    if (!scopesAllow(req.user.scopes ?? [], req.method, req.path))
      throw new ForbiddenException(
        'This API key does not have the scope for this request',
      );
    return true;
  }

  private async fromJwt(token: string): Promise<AuthUser> {
    let payload: JwtPayload;
    try {
      payload = await this.jwt.verifyAsync<JwtPayload>(token);
    } catch {
      throw new UnauthorizedException('Invalid or expired token');
    }
    const member = await this.prisma.workspaceMember.findUnique({
      where: {
        userId_workspaceId: { userId: payload.sub, workspaceId: payload.wid },
      },
    });
    if (!member)
      throw new UnauthorizedException('Workspace membership no longer valid');
    return {
      id: payload.sub,
      workspaceId: payload.wid,
      role: member.role,
      sessionId: payload.sid,
    };
  }

  private async fromApiKey(key: string): Promise<AuthUser> {
    const record = await this.prisma.apiKey.findUnique({
      where: { keyHash: sha256(key) },
    });
    if (
      !record ||
      record.revokedAt ||
      (record.expiresAt && record.expiresAt < new Date()) ||
      !record.createdById
    ) {
      throw new UnauthorizedException('Invalid API key');
    }
    const member = await this.prisma.workspaceMember.findUnique({
      where: {
        userId_workspaceId: {
          userId: record.createdById,
          workspaceId: record.workspaceId,
        },
      },
    });
    if (!member)
      throw new UnauthorizedException(
        'API key owner is no longer a workspace member',
      );
    // Minute precision is enough, and avoids a write on every request.
    const minuteAgo = new Date(Date.now() - 60_000);
    if (!record.lastUsedAt || record.lastUsedAt < minuteAgo)
      await this.prisma.apiKey.updateMany({
        where: { id: record.id },
        data: { lastUsedAt: new Date() },
      });
    // An API key never exceeds its creator's role, and never exceeds INSTRUCTOR (no admin actions via key).
    const role = member.role === 'ADMIN' ? 'INSTRUCTOR' : member.role;
    return {
      id: record.createdById,
      workspaceId: record.workspaceId,
      role,
      apiKeyId: record.id,
      scopes: record.scopes,
    };
  }
}
