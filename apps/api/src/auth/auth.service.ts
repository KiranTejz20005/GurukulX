import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import { randomBytes } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { MailService } from '../mail/mail.service';
import { webUrl } from '../config/env';
import { sha256 } from './jwt-auth.guard';
import { PASSWORD_RE } from './dto/auth.dto';

const BCRYPT_COST = 12;
const REFRESH_TTL_MS = 30 * 24 * 3600 * 1000;
const RESET_TTL_MS = 60 * 60 * 1000;
// Compared against when the user does not exist, so login timing doesn't reveal account existence.
const DUMMY_HASH = bcrypt.hashSync('dummy-password-for-timing', BCRYPT_COST);

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  constructor(
    private prisma: PrismaService,
    private jwt: JwtService,
    private mail: MailService,
  ) {}

  // ---------- helpers ----------
  private async uniqueSlug(base: string): Promise<string> {
    const root =
      base
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 40) || 'workspace';
    for (let i = 0; i < 6; i++) {
      const slug = i === 0 ? root : `${root}-${randomBytes(2).toString('hex')}`;
      if (!(await this.prisma.workspace.findUnique({ where: { slug } })))
        return slug;
    }
    return `${root}-${randomBytes(6).toString('hex')}`;
  }

  private async memberships(userId: string) {
    const rows = await this.prisma.workspaceMember.findMany({
      where: { userId },
      include: { workspace: { select: { id: true, name: true, slug: true } } },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map((m) => ({
      workspaceId: m.workspaceId,
      name: m.workspace.name,
      slug: m.workspace.slug,
      role: m.role,
    }));
  }

  private async issueTokens(
    user: { id: string; email: string; name: string | null },
    workspaceId: string,
    familyId?: string,
    ua?: string,
  ) {
    const accessToken = await this.jwt.signAsync({
      sub: user.id,
      wid: workspaceId,
    });
    const refreshToken = randomBytes(48).toString('base64url');
    const fam = familyId ?? randomBytes(12).toString('hex');
    const row = await this.prisma.refreshToken.create({
      data: {
        userId: user.id,
        tokenHash: sha256(refreshToken),
        familyId: fam,
        expiresAt: new Date(Date.now() + REFRESH_TTL_MS),
        userAgent: ua?.slice(0, 255),
      },
    });
    const memberships = await this.memberships(user.id);
    const active = memberships.find((m) => m.workspaceId === workspaceId);
    const exp = this.jwt.decode<{ exp?: number } | null>(accessToken)?.exp;
    return {
      accessToken,
      refreshToken,
      expiresIn: exp ? exp - Math.floor(Date.now() / 1000) : 900,
      user: { id: user.id, email: user.email, name: user.name },
      workspaceId,
      role: active?.role,
      workspaces: memberships,
      _refreshId: row.id,
    };
  }
  private strip<T extends { _refreshId?: string }>(
    t: T,
  ): Omit<T, '_refreshId'> {
    const rest: Record<string, unknown> = { ...t };
    delete rest._refreshId;
    return rest as Omit<T, '_refreshId'>;
  }

  // ---------- signup / login ----------
  async signup(
    dto: {
      email: string;
      name: string;
      password: string;
      workspaceName?: string;
    },
    ua?: string,
  ) {
    if (await this.prisma.user.findUnique({ where: { email: dto.email } })) {
      throw new ConflictException('An account with this email already exists');
    }
    const passwordHash = await bcrypt.hash(dto.password, BCRYPT_COST);
    const slug = await this.uniqueSlug(
      dto.workspaceName || dto.email.split('@')[0],
    );
    const { user, workspace } = await this.prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: { email: dto.email, name: dto.name, passwordHash },
      });
      const workspace = await tx.workspace.create({
        data: { name: dto.workspaceName || `${dto.name}'s Academy`, slug },
      });
      await tx.workspaceMember.create({
        data: { userId: user.id, workspaceId: workspace.id, role: 'ADMIN' },
      });
      return { user, workspace };
    });
    return this.strip(
      await this.issueTokens(user, workspace.id, undefined, ua),
    );
  }

  async login(
    dto: { email: string; password: string; workspaceId?: string },
    ua?: string,
  ) {
    const user = await this.prisma.user.findUnique({
      where: { email: dto.email },
    });
    const ok = await bcrypt.compare(
      dto.password,
      user?.passwordHash ?? DUMMY_HASH,
    );
    if (!user || !user.passwordHash || !ok)
      throw new UnauthorizedException('Invalid email or password');
    const memberships = await this.memberships(user.id);
    if (memberships.length === 0)
      throw new UnauthorizedException('Account has no workspace access');
    const chosen = dto.workspaceId
      ? memberships.find((m) => m.workspaceId === dto.workspaceId)
      : memberships[0];
    if (!chosen)
      throw new UnauthorizedException('You are not a member of that workspace');
    return this.strip(
      await this.issueTokens(user, chosen.workspaceId, undefined, ua),
    );
  }

  // ---------- refresh / logout / switch ----------
  async refresh(refreshToken: string, ua?: string) {
    const row = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: sha256(refreshToken) },
      include: { user: true },
    });
    if (!row) throw new UnauthorizedException('Invalid refresh token');
    if (row.revokedAt) {
      // Reuse of a rotated token => assume theft, revoke the whole family.
      await this.prisma.refreshToken.updateMany({
        where: { familyId: row.familyId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      throw new UnauthorizedException('Refresh token reuse detected');
    }
    if (row.expiresAt < new Date())
      throw new UnauthorizedException('Refresh token expired');

    const memberships = await this.memberships(row.userId);
    // Keep the workspace the client last used if still valid: encoded by re-issuing for first membership otherwise.
    const wid = memberships[0]?.workspaceId;
    if (!wid)
      throw new UnauthorizedException('Account has no workspace access');
    const next = await this.issueTokens(row.user, wid, row.familyId, ua);
    await this.prisma.refreshToken.update({
      where: { id: row.id },
      data: { revokedAt: new Date(), replacedById: next._refreshId },
    });
    return this.strip(next);
  }

  async logout(refreshToken: string) {
    const row = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: sha256(refreshToken) },
    });
    if (row)
      await this.prisma.refreshToken.updateMany({
        where: { familyId: row.familyId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    return { success: true };
  }

  async switchWorkspace(userId: string, workspaceId: string, ua?: string) {
    const member = await this.prisma.workspaceMember.findUnique({
      where: { userId_workspaceId: { userId, workspaceId } },
    });
    if (!member)
      throw new UnauthorizedException('You are not a member of that workspace');
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
    });
    return this.strip(await this.issueTokens(user, workspaceId, undefined, ua));
  }

  async me(userId: string, workspaceId: string) {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { id: true, email: true, name: true, image: true },
    });
    const workspaces = await this.memberships(userId);
    return {
      user,
      workspaceId,
      role: workspaces.find((w) => w.workspaceId === workspaceId)?.role,
      workspaces,
    };
  }

  // ---------- password reset ----------
  async forgotPassword(email: string) {
    const generic = {
      message:
        'If an account exists for that email, a reset link has been sent.',
    };
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user) return generic;
    const token = randomBytes(32).toString('base64url');
    await this.prisma.passwordResetToken.create({
      data: {
        userId: user.id,
        tokenHash: sha256(token),
        expiresAt: new Date(Date.now() + RESET_TTL_MS),
      },
    });
    const link = `${webUrl()}/reset-password?token=${token}`;
    try {
      await this.mail.send({
        to: user.email,
        subject: 'Reset your GurukulX password',
        text: `Use this link to reset your password (valid for 1 hour): ${link}\n\nIf you did not request this, ignore this email.`,
        html: `<p>Use the link below to reset your password (valid for 1 hour).</p><p><a href="${link}">Reset password</a></p><p>If you did not request this, ignore this email.</p>`,
      });
    } catch (e) {
      // Do not reveal account existence or delivery state to the caller; log for operators.
      this.logger.error(
        `Password reset email to user ${user.id} failed: ${(e as Error).message}`,
      );
    }
    return generic;
  }

  async resetPassword(token: string, newPassword: string) {
    const row = await this.prisma.passwordResetToken.findUnique({
      where: { tokenHash: sha256(token) },
    });
    if (!row || row.usedAt || row.expiresAt < new Date())
      throw new BadRequestException('Reset link is invalid or has expired');
    const passwordHash = await bcrypt.hash(newPassword, BCRYPT_COST);
    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: row.userId },
        data: { passwordHash },
      }),
      this.prisma.passwordResetToken.update({
        where: { id: row.id },
        data: { usedAt: new Date() },
      }),
      this.prisma.refreshToken.updateMany({
        where: { userId: row.userId, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
    ]);
    return { message: 'Password reset successfully. You may now log in.' };
  }

  // ---------- invitations ----------
  /** Public: accept an emailed workspace invite. Creates the account (with the given password) or verifies the existing one. */
  async acceptInvite(
    dto: { token: string; name?: string; password: string },
    ua?: string,
  ) {
    const invite = await this.prisma.workspaceInvite.findUnique({
      where: { token: sha256(dto.token) },
    });
    if (
      !invite ||
      invite.status !== 'PENDING' ||
      invite.expiresAt < new Date()
    ) {
      throw new BadRequestException('Invitation is invalid or has expired');
    }
    let user = await this.prisma.user.findUnique({
      where: { email: invite.email.toLowerCase() },
    });
    if (user) {
      if (
        !user.passwordHash ||
        !(await bcrypt.compare(dto.password, user.passwordHash))
      ) {
        throw new UnauthorizedException(
          'Invalid password for the invited account',
        );
      }
    } else {
      if (!PASSWORD_RE.test(dto.password))
        throw new BadRequestException(
          'Password must be 8-128 characters with at least one uppercase letter and one number',
        );
      user = await this.prisma.user.create({
        data: {
          email: invite.email.toLowerCase(),
          name: dto.name || invite.email.split('@')[0],
          passwordHash: await bcrypt.hash(dto.password, BCRYPT_COST),
        },
      });
    }
    await this.prisma.$transaction([
      this.prisma.workspaceMember.upsert({
        where: {
          userId_workspaceId: {
            userId: user.id,
            workspaceId: invite.workspaceId,
          },
        },
        update: {},
        create: {
          userId: user.id,
          workspaceId: invite.workspaceId,
          role: invite.role,
        },
      }),
      this.prisma.workspaceInvite.update({
        where: { id: invite.id },
        data: { status: 'ACCEPTED' },
      }),
    ]);
    return this.strip(
      await this.issueTokens(user, invite.workspaceId, undefined, ua),
    );
  }
}
