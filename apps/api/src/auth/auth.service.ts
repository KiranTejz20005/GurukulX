import {
  BadRequestException,
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import { randomBytes } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { JobsService, Tx } from '../jobs/jobs.service';
import { EventsService } from '../events/events.service';
import { freeWorkspaceSlug } from '../workspaces/workspace-slug';
import { sha256 } from './jwt-auth.guard';
import { PASSWORD_RE } from './dto/auth.dto';

const BCRYPT_COST = 12;
const REFRESH_TTL_MS = 30 * 24 * 3600 * 1000;
/**
 * Two tabs, or a retried request, can present the same token at nearly the same time. Within this window a
 * token that was just rotated still works while its session is alive; after it, reuse is treated as theft.
 */
export const REFRESH_GRACE_MS = 30_000;
// Compared against when the user does not exist, so login timing doesn't reveal account existence.
const DUMMY_HASH = bcrypt.hashSync('dummy-password-for-timing', BCRYPT_COST);

type TokenUser = {
  id: string;
  email: string;
  name: string | null;
  emailVerifiedAt: Date | null;
};

@Injectable()
export class AuthService {
  constructor(
    private prisma: PrismaService,
    private jwt: JwtService,
    private jobs: JobsService,
    private events: EventsService,
  ) {}

  // ---------- helpers ----------
  private async memberships(
    userId: string,
    db: Tx | PrismaService = this.prisma,
  ) {
    const rows = await db.workspaceMember.findMany({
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

  /**
   * Issues an access and refresh token. With `replaces`, the new refresh token takes over from those rows
   * within the same session.
   */
  private async issueTokens(
    db: Tx | PrismaService,
    user: TokenUser,
    workspaceId: string,
    opts: { sessionId?: string; ua?: string; replaces?: { id?: string } } = {},
  ) {
    const sessionId = opts.sessionId ?? randomBytes(12).toString('hex');
    const accessToken = await this.jwt.signAsync({
      sub: user.id,
      wid: workspaceId,
      sid: sessionId,
    });
    const refreshToken = randomBytes(48).toString('base64url');
    const row = await db.refreshToken.create({
      data: {
        userId: user.id,
        workspaceId,
        tokenHash: sha256(refreshToken),
        familyId: sessionId,
        expiresAt: new Date(Date.now() + REFRESH_TTL_MS),
        userAgent: opts.ua?.slice(0, 255),
      },
    });
    if (opts.replaces)
      await db.refreshToken.updateMany({
        where: {
          ...opts.replaces,
          familyId: sessionId,
          userId: user.id,
          id: opts.replaces.id ?? { not: row.id },
          revokedAt: null,
        },
        data: { revokedAt: new Date(), replacedById: row.id },
      });
    const memberships = await this.memberships(user.id, db);
    const active = memberships.find((m) => m.workspaceId === workspaceId);
    const exp = this.jwt.decode<{ exp?: number } | null>(accessToken)?.exp;
    return {
      accessToken,
      refreshToken,
      expiresIn: exp ? exp - Math.floor(Date.now() / 1000) : 900,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        emailVerified: user.emailVerifiedAt !== null,
      },
      workspaceId,
      role: active?.role,
      workspaces: memberships,
    };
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
    const slug = await freeWorkspaceSlug(
      this.prisma,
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
      await this.jobs.enqueue('mail.verify_email', { userId: user.id }, { tx });
      return { user, workspace };
    });
    return this.issueTokens(this.prisma, user, workspace.id, { ua });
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
    return this.issueTokens(this.prisma, user, chosen.workspaceId, { ua });
  }

  // ---------- refresh / logout / switch ----------
  async refresh(refreshToken: string, ua?: string) {
    const tokenHash = sha256(refreshToken);
    const result = await this.prisma.$transaction(async (tx) => {
      // Requests presenting the same token queue here, so exactly one of them rotates it.
      await tx.$queryRaw`SELECT "id" FROM "RefreshToken" WHERE "tokenHash" = ${tokenHash} FOR UPDATE`;
      const row = await tx.refreshToken.findUnique({
        where: { tokenHash },
        include: { user: true },
      });
      if (!row) return { error: 'Invalid refresh token' };
      if (row.revokedAt) {
        const justRotated =
          row.replacedById !== null &&
          row.revokedAt.getTime() > Date.now() - REFRESH_GRACE_MS;
        const alive =
          justRotated &&
          (await tx.refreshToken.count({
            where: { familyId: row.familyId, revokedAt: null },
          })) > 0;
        if (!alive) {
          // Reuse of a rotated token => assume theft, end the whole session.
          await tx.refreshToken.updateMany({
            where: { familyId: row.familyId, revokedAt: null },
            data: { revokedAt: new Date() },
          });
          return { error: 'Refresh token reuse detected' };
        }
      }
      if (row.expiresAt < new Date()) return { error: 'Refresh token expired' };

      const memberships = await this.memberships(row.userId, tx);
      const active =
        memberships.find((m) => m.workspaceId === row.workspaceId) ??
        memberships[0]; // access to the previous workspace was removed
      if (!active) return { error: 'Account has no workspace access' };
      return {
        tokens: await this.issueTokens(tx, row.user, active.workspaceId, {
          sessionId: row.familyId,
          ua,
          replaces: { id: row.id },
        }),
      };
    });
    // Thrown outside the transaction: revoking a stolen session must not be rolled back.
    if (!result.tokens) throw new UnauthorizedException(result.error);
    return result.tokens;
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

  async switchWorkspace(
    userId: string,
    workspaceId: string,
    sessionId?: string,
    ua?: string,
  ) {
    const member = await this.prisma.workspaceMember.findUnique({
      where: { userId_workspaceId: { userId, workspaceId } },
    });
    if (!member)
      throw new UnauthorizedException('You are not a member of that workspace');
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
    });
    return this.prisma.$transaction(async (tx) => {
      // Continue the current session if it is still alive; a signed-out one must not be revived.
      const alive =
        sessionId !== undefined &&
        (await tx.refreshToken.count({
          where: { familyId: sessionId, userId, revokedAt: null },
        })) > 0;
      if (sessionId !== undefined && !alive)
        throw new UnauthorizedException('This session has ended');
      return this.issueTokens(tx, user, workspaceId, {
        ua,
        ...(alive ? { sessionId, replaces: {} } : {}),
      });
    });
  }

  async me(userId: string, workspaceId: string) {
    const { emailVerifiedAt, ...user } =
      await this.prisma.user.findUniqueOrThrow({
        where: { id: userId },
        select: {
          id: true,
          email: true,
          name: true,
          image: true,
          emailVerifiedAt: true,
        },
      });
    const workspaces = await this.memberships(userId);
    return {
      user: { ...user, emailVerified: emailVerifiedAt !== null },
      workspaceId,
      role: workspaces.find((w) => w.workspaceId === workspaceId)?.role,
      workspaces,
    };
  }

  // ---------- password reset / change ----------
  /**
   * The lookup and the email happen in a background job, so neither the answer nor its timing tells the
   * caller whether the account exists.
   */
  async forgotPassword(email: string) {
    await this.jobs.enqueue('mail.password_reset', { email });
    return {
      message:
        'If an account exists for that email, a reset link has been sent.',
    };
  }

  async resetPassword(token: string, newPassword: string) {
    const invalid = () =>
      new BadRequestException('Reset link is invalid or has expired');
    const row = await this.prisma.passwordResetToken.findUnique({
      where: { tokenHash: sha256(token) },
    });
    if (!row || row.usedAt || row.expiresAt < new Date()) throw invalid();
    const passwordHash = await bcrypt.hash(newPassword, BCRYPT_COST);
    await this.prisma.$transaction(async (tx) => {
      const now = new Date();
      const { count } = await tx.passwordResetToken.updateMany({
        where: { id: row.id, usedAt: null },
        data: { usedAt: now },
      });
      if (!count) throw invalid(); // used by a concurrent request
      await tx.passwordResetToken.updateMany({
        where: { userId: row.userId, usedAt: null },
        data: { usedAt: now },
      });
      const user = await tx.user.update({
        where: { id: row.userId },
        data: { passwordHash },
      });
      // The link was received at this address, which is what verification proves.
      if (!user.emailVerifiedAt)
        await tx.user.update({
          where: { id: user.id },
          data: { emailVerifiedAt: now },
        });
      await tx.refreshToken.updateMany({
        where: { userId: row.userId, revokedAt: null },
        data: { revokedAt: now },
      });
    });
    return { message: 'Password reset successfully. You may now log in.' };
  }

  /** Changes the password of a signed-in user and ends their other sessions. */
  async changePassword(
    userId: string,
    sessionId: string | undefined,
    currentPassword: string,
    newPassword: string,
  ) {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
    });
    if (
      !user.passwordHash ||
      !(await bcrypt.compare(currentPassword, user.passwordHash))
    )
      throw new BadRequestException('Your current password is incorrect');
    if (currentPassword === newPassword)
      throw new BadRequestException('Choose a password you are not using now');
    const passwordHash = await bcrypt.hash(newPassword, BCRYPT_COST);
    const now = new Date();
    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: userId },
        data: { passwordHash },
      }),
      this.prisma.passwordResetToken.updateMany({
        where: { userId, usedAt: null },
        data: { usedAt: now },
      }),
      this.prisma.refreshToken.updateMany({
        where: {
          userId,
          revokedAt: null,
          ...(sessionId ? { familyId: { not: sessionId } } : {}),
        },
        data: { revokedAt: now },
      }),
    ]);
    return { success: true };
  }

  // ---------- email verification ----------
  async verifyEmail(token: string) {
    const row = await this.prisma.emailVerificationToken.findUnique({
      where: { tokenHash: sha256(token) },
      include: { user: { select: { email: true, emailVerifiedAt: true } } },
    });
    // Opening the same link twice is normal (mail scanners, double clicks) and not an error.
    if (row?.usedAt && row.user.emailVerifiedAt && row.user.email === row.email)
      return { verified: true };
    if (
      !row ||
      row.usedAt ||
      row.expiresAt < new Date() ||
      row.user.email !== row.email
    )
      throw new BadRequestException(
        'Verification link is invalid or has expired',
      );
    const now = new Date();
    await this.prisma.$transaction([
      this.prisma.emailVerificationToken.updateMany({
        where: { userId: row.userId, usedAt: null },
        data: { usedAt: now },
      }),
      this.prisma.user.updateMany({
        where: { id: row.userId, email: row.email, emailVerifiedAt: null },
        data: { emailVerifiedAt: now },
      }),
    ]);
    return { verified: true };
  }

  // ---------- invitations ----------
  /** Public: accept an emailed workspace invite. Creates the account (with the given password) or verifies the existing one. */
  async acceptInvite(
    dto: { token: string; name?: string; password: string },
    ua?: string,
  ) {
    const invalid = () =>
      new BadRequestException('Invitation is invalid or has expired');
    const invite = await this.prisma.workspaceInvite.findUnique({
      where: { token: sha256(dto.token) },
    });
    if (
      !invite ||
      invite.status !== 'PENDING' ||
      invite.expiresAt < new Date()
    ) {
      throw invalid();
    }
    const email = invite.email.toLowerCase();
    const existing = await this.prisma.user.findUnique({ where: { email } });
    let passwordHash = '';
    if (existing) {
      if (
        !existing.passwordHash ||
        !(await bcrypt.compare(dto.password, existing.passwordHash))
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
      passwordHash = await bcrypt.hash(dto.password, BCRYPT_COST);
    }
    const user = await this.prisma.$transaction(async (tx) => {
      // Claim the invitation first: a revoked or already used one must not create anything.
      const { count } = await tx.workspaceInvite.updateMany({
        where: { id: invite.id, status: 'PENDING', token: invite.token },
        data: { status: 'ACCEPTED' },
      });
      if (!count) throw invalid();
      const now = new Date();
      const user = existing
        ? await tx.user.update({
            where: { id: existing.id },
            data: { emailVerifiedAt: existing.emailVerifiedAt ?? now },
          })
        : await tx.user.create({
            data: {
              email,
              name: dto.name?.trim() || email.split('@')[0],
              passwordHash,
              emailVerifiedAt: now, // the invitation was delivered to this address
            },
          });
      const key = { userId: user.id, workspaceId: invite.workspaceId };
      const member = await tx.workspaceMember.findUnique({
        where: { userId_workspaceId: key },
      });
      if (!member) {
        await tx.workspaceMember.create({
          data: { ...key, role: invite.role },
        });
        await this.events.record(tx, { type: 'member.joined', ...key });
      }
      const courses = invite.courseIds.length
        ? await tx.course.findMany({
            where: {
              id: { in: invite.courseIds },
              workspaceId: invite.workspaceId,
              published: true,
              enrollments: { none: { userId: user.id } },
            },
            select: { id: true },
          })
        : [];
      for (const c of courses) {
        await tx.enrollment.create({
          data: { userId: user.id, courseId: c.id },
        });
        await this.events.record(tx, {
          type: 'enrollment.created',
          ...key,
          courseId: c.id,
        });
      }
      return user;
    });
    return this.issueTokens(this.prisma, user, invite.workspaceId, { ua });
  }
}
