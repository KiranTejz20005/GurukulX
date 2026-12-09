import { Injectable, NotFoundException } from '@nestjs/common';
import { randomBytes } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { sha256 } from '../auth/jwt-auth.guard';
import type { AuthUser } from '../auth/auth.types';

const PUBLIC_SELECT = {
  id: true,
  name: true,
  keyPrefix: true,
  scopes: true,
  createdAt: true,
  lastUsedAt: true,
  expiresAt: true,
  revokedAt: true,
  createdById: true,
} as const;

@Injectable()
export class ApiKeysService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  findAll(workspaceId: string) {
    return this.prisma.apiKey.findMany({
      where: { workspaceId },
      orderBy: { createdAt: 'desc' },
      select: PUBLIC_SELECT,
    });
  }

  async create(
    user: AuthUser,
    dto: { name: string; scopes?: string[]; expiresInDays?: number },
  ) {
    const key = `gk_live_${randomBytes(32).toString('base64url')}`;
    const expiresAt = dto.expiresInDays
      ? new Date(Date.now() + dto.expiresInDays * 86_400_000)
      : null;
    const created = await this.prisma.apiKey.create({
      data: {
        workspaceId: user.workspaceId,
        name: dto.name,
        keyPrefix: key.slice(0, 16), // "gk_live_" + 8 random chars: non-secret identifier
        keyHash: sha256(key),
        scopes: dto.scopes ?? [],
        expiresAt,
        createdById: user.id,
      },
      select: PUBLIC_SELECT,
    });
    await this.safeNotify(
      user.workspaceId,
      'New API Key Created',
      `API key "${created.name}" was created. Keep it secret.`,
    );
    return { ...created, key }; // the only time the full key is ever returned
  }

  async revoke(id: string, user: AuthUser) {
    const existing = await this.prisma.apiKey.findFirst({
      where: { id, workspaceId: user.workspaceId },
    });
    if (!existing) throw new NotFoundException('API key not found');
    if (!existing.revokedAt) {
      await this.prisma.apiKey.updateMany({
        where: { id, workspaceId: user.workspaceId },
        data: { revokedAt: new Date() },
      });
      await this.safeNotify(
        user.workspaceId,
        'API Key Revoked',
        `API key "${existing.name}" was revoked and can no longer be used.`,
      );
    }
    return this.prisma.apiKey.findFirst({
      where: { id, workspaceId: user.workspaceId },
      select: PUBLIC_SELECT,
    });
  }

  private async safeNotify(
    workspaceId: string,
    title: string,
    message: string,
  ) {
    try {
      await this.notifications.create({
        workspaceId,
        type: 'API_KEY',
        title,
        message,
        link: '/api-settings',
      });
    } catch {
      /* notification failure must not fail the key operation */
    }
  }
}
