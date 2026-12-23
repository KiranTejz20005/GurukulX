import { HttpException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { JobsService } from '../jobs/jobs.service';
import { UpdateAccountDto } from './account.dto';

const RESEND_EVERY_MS = 60_000;

const select = {
  id: true,
  email: true,
  name: true,
  image: true,
  emailVerifiedAt: true,
  emailNotifications: true,
  createdAt: true,
} as const;

@Injectable()
export class AccountService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jobs: JobsService,
  ) {}

  async profile(userId: string) {
    const { emailVerifiedAt, ...u } = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select,
    });
    return { ...u, emailVerified: emailVerifiedAt !== null };
  }

  async update(userId: string, dto: UpdateAccountDto) {
    await this.prisma.user.update({
      where: { id: userId },
      data: { name: dto.name, emailNotifications: dto.emailNotifications },
    });
    return this.profile(userId);
  }

  /** One entry per signed-in device or browser. */
  async sessions(userId: string, currentId?: string) {
    const live = await this.prisma.refreshToken.findMany({
      where: { userId, revokedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: 'desc' },
      select: { familyId: true, userAgent: true, createdAt: true },
    });
    const started = await this.prisma.refreshToken.groupBy({
      by: ['familyId'],
      where: { familyId: { in: live.map((s) => s.familyId) } },
      _min: { createdAt: true },
    });
    const startedAt = new Map(
      started.map((s) => [s.familyId, s._min.createdAt]),
    );
    const seen = new Set<string>();
    return live
      .filter((s) => !seen.has(s.familyId) && seen.add(s.familyId))
      .map((s) => ({
        id: s.familyId,
        userAgent: s.userAgent,
        signedInAt: startedAt.get(s.familyId) ?? s.createdAt,
        lastActiveAt: s.createdAt,
        current: s.familyId === currentId,
      }));
  }

  async revokeSession(userId: string, id: string) {
    const { count } = await this.prisma.refreshToken.updateMany({
      where: { userId, familyId: id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (!count) throw new NotFoundException('Session not found');
    return { success: true };
  }

  async revokeOtherSessions(userId: string, currentId?: string) {
    const others = (await this.sessions(userId, currentId)).filter(
      (s) => !s.current,
    );
    await this.prisma.refreshToken.updateMany({
      where: {
        userId,
        revokedAt: null,
        familyId: { in: others.map((s) => s.id) },
      },
      data: { revokedAt: new Date() },
    });
    return { revoked: others.length };
  }

  async resendVerification(userId: string) {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { emailVerifiedAt: true },
    });
    if (user.emailVerifiedAt) return { alreadyVerified: true, queued: false };
    const recent = await this.prisma.emailVerificationToken.count({
      where: {
        userId,
        createdAt: { gt: new Date(Date.now() - RESEND_EVERY_MS) },
      },
    });
    if (recent)
      throw new HttpException(
        'A confirmation email was just sent. Please wait a minute before asking for another.',
        429,
      );
    await this.jobs.enqueue('mail.verify_email', { userId });
    return { alreadyVerified: false, queued: true };
  }
}
