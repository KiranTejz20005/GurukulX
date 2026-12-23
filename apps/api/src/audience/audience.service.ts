import {
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';
import { randomBytes } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { MailService } from '../mail/mail.service';
import { requireEmailVerification, webUrl } from '../config/env';
import { escapeHtml } from '../mail/templates';
import { JobsService } from '../jobs/jobs.service';
import { ComplianceService } from '../compliance/compliance.service';
import { sha256 } from '../auth/jwt-auth.guard';
import type { AuthUser } from '../auth/auth.types';
import { PageQueryDto, pageArgs, envelope } from '../common/lms/page';
import { MembersQueryDto } from './dto/audience.dto';

export const INVITE_TTL_MS = 7 * 24 * 3600 * 1000;
const MAIL_FAILED =
  'The invitation was saved but the email could not be delivered. Use resend to try again.';

const inviteView = (i: {
  id: string;
  email: string;
  role: Role;
  status: string;
  expiresAt: Date;
  createdAt: Date;
}) => ({
  id: i.id,
  email: i.email,
  role: i.role,
  status: i.status,
  expiresAt: i.expiresAt,
  createdAt: i.createdAt,
});

@Injectable()
export class AudienceService implements OnModuleInit {
  private readonly logger = new Logger(AudienceService.name);
  constructor(
    private prisma: PrismaService,
    private mail: MailService,
    private jobs: JobsService,
    private compliance: ComplianceService,
  ) {}

  onModuleInit() {
    this.jobs.register('mail.invite', {
      run: (p: { inviteId: string }) => this.deliverInvite(p.inviteId),
    });
  }

  async getMembers(workspaceId: string, q: MembersQueryDto) {
    const { page, pageSize, skip, take } = pageArgs(q);
    const where: Prisma.WorkspaceMemberWhereInput = {
      workspaceId,
      ...(q.role ? { role: q.role } : {}),
      ...(q.search
        ? {
            user: {
              OR: [
                { name: { contains: q.search, mode: 'insensitive' } },
                { email: { contains: q.search, mode: 'insensitive' } },
              ],
            },
          }
        : {}),
    };
    const [total, members] = await Promise.all([
      this.prisma.workspaceMember.count({ where }),
      this.prisma.workspaceMember.findMany({
        where,
        skip,
        take,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        include: {
          user: {
            select: { id: true, name: true, email: true, createdAt: true },
          },
        },
      }),
    ]);
    const counts = await this.prisma.enrollment.groupBy({
      by: ['userId'],
      where: {
        userId: { in: members.map((m) => m.userId) },
        course: { workspaceId },
      },
      _count: { _all: true },
    });
    const byUser = new Map(counts.map((c) => [c.userId, c._count._all]));
    const items = members.map((m) => ({
      id: m.id,
      role: m.role,
      joinedAt: m.createdAt,
      user: { ...m.user, courseCount: byUser.get(m.userId) ?? 0 },
    }));
    return envelope(items, total, page, pageSize);
  }

  /** ADMIN may invite any role; INSTRUCTOR may only invite STUDENT. */
  private assertCanGrant(actor: AuthUser, role: Role) {
    if (actor.role !== 'ADMIN' && role !== 'STUDENT')
      throw new ForbiddenException('Instructors can only invite students');
  }

  private async sendInvite(
    workspaceId: string,
    email: string,
    role: Role,
    rawToken: string,
  ): Promise<{ emailSent: boolean; emailError?: string }> {
    const ws = await this.prisma.workspace.findUnique({
      where: { id: workspaceId },
      select: { name: true },
    });
    const link = `${webUrl()}/accept-invite?token=${rawToken}`;
    const wsName = ws?.name ?? 'a GurukulX workspace';
    try {
      await this.mail.send({
        to: email,
        subject: `You have been invited to ${wsName} on GurukulX`,
        text: `You have been invited to join ${wsName} as ${role.toLowerCase()}.\n\nAccept the invitation (valid for 7 days): ${link}\n\nIf you were not expecting this, ignore this email.`,
        html: `<p>You have been invited to join <b>${escapeHtml(wsName)}</b> as ${role.toLowerCase()}.</p><p><a href="${link}">Accept the invitation</a> (valid for 7 days).</p><p>If you were not expecting this, ignore this email.</p>`,
      });
      return { emailSent: true };
    } catch (e) {
      this.logger.error(
        `Invite email for invite in workspace ${workspaceId} failed: ${(e as Error).message}`,
      );
      return { emailSent: false, emailError: MAIL_FAILED };
    }
  }

  /** Optional policy (REQUIRE_EMAIL_VERIFICATION): only confirmed addresses may cause email to other people. */
  private async assertMayInvite(actor: AuthUser) {
    if (!requireEmailVerification()) return;
    const u = await this.prisma.user.findUniqueOrThrow({
      where: { id: actor.id },
      select: { emailVerifiedAt: true },
    });
    if (!u.emailVerifiedAt)
      throw new ForbiddenException(
        'Confirm your email address before inviting other people',
      );
  }

  /**
   * Invites up to 200 people at once. People who already belong to the workspace are enrolled in the chosen
   * courses directly by the caller, so they are only reported here. Emails go out in the background.
   */
  async inviteMany(
    actor: AuthUser,
    emails: string[],
    role: Role = 'STUDENT',
    courseIds: string[] = [],
  ) {
    this.assertCanGrant(actor, role);
    await this.assertMayInvite(actor);
    const workspaceId = actor.workspaceId;
    const unique = [...new Set(courseIds)];
    const found = await this.prisma.course.count({
      where: { id: { in: unique }, workspaceId },
    });
    if (found !== unique.length)
      throw new NotFoundException('Course not found');
    const [members, pending] = await Promise.all([
      this.prisma.workspaceMember.findMany({
        where: { workspaceId, user: { email: { in: emails } } },
        select: { user: { select: { email: true } } },
      }),
      this.prisma.workspaceInvite.findMany({
        where: { workspaceId, email: { in: emails }, status: 'PENDING' },
      }),
    ]);
    for (const p of pending) this.assertCanGrant(actor, p.role);
    const alreadyMembers = members.map((m) => m.user.email);
    const skip = new Set(alreadyMembers);
    const open = new Map(pending.map((p) => [p.email, p]));
    const targets = emails.filter((e) => !skip.has(e));
    await this.prisma.$transaction(
      async (tx) => {
        for (const email of targets) {
          const data = {
            role,
            // Replaced when the email is sent; until then no valid link exists.
            token: sha256(randomBytes(32).toString('hex')),
            expiresAt: new Date(Date.now() + INVITE_TTL_MS),
            courseIds: unique,
          };
          const existing = open.get(email);
          const invite = existing
            ? await tx.workspaceInvite.update({
                where: { id: existing.id },
                data,
              })
            : await tx.workspaceInvite.create({
                data: { workspaceId, email, status: 'PENDING', ...data },
              });
          await this.jobs.enqueue(
            'mail.invite',
            { inviteId: invite.id },
            { tx },
          );
        }
      },
      { timeout: 30_000 },
    );
    return { queued: targets.length, alreadyMembers };
  }

  private async deliverInvite(inviteId: string) {
    const rawToken = randomBytes(32).toString('hex');
    const { count } = await this.prisma.workspaceInvite.updateMany({
      where: { id: inviteId, status: 'PENDING' },
      data: { token: sha256(rawToken) },
    });
    if (!count) return; // revoked or accepted in the meantime
    const invite = await this.prisma.workspaceInvite.findUniqueOrThrow({
      where: { id: inviteId },
    });
    const { emailSent } = await this.sendInvite(
      invite.workspaceId,
      invite.email,
      invite.role,
      rawToken,
    );
    if (!emailSent)
      throw new Error('The mail server did not accept the message');
  }

  async inviteMember(actor: AuthUser, email: string, role: Role = 'STUDENT') {
    this.assertCanGrant(actor, role);
    await this.assertMayInvite(actor);
    const workspaceId = actor.workspaceId;
    const existingMember = await this.prisma.workspaceMember.findFirst({
      where: { workspaceId, user: { email } },
    });
    if (existingMember)
      throw new ConflictException(
        'That person is already a member of this workspace',
      );

    const rawToken = randomBytes(32).toString('hex');
    const token = sha256(rawToken);
    const expiresAt = new Date(Date.now() + INVITE_TTL_MS);
    const pending = await this.prisma.workspaceInvite.findFirst({
      where: { workspaceId, email, status: 'PENDING' },
    });
    if (pending) this.assertCanGrant(actor, pending.role);
    const invite = pending
      ? await this.prisma.workspaceInvite.update({
          where: { id: pending.id },
          data: { token, expiresAt, role },
        })
      : await this.prisma.workspaceInvite.create({
          data: {
            workspaceId,
            email,
            role,
            token,
            expiresAt,
            status: 'PENDING',
          },
        });

    const delivery = await this.sendInvite(workspaceId, email, role, rawToken);
    return { invite: inviteView(invite), ...delivery };
  }

  async resendInvite(actor: AuthUser, inviteId: string) {
    const invite = await this.prisma.workspaceInvite.findFirst({
      where: {
        id: inviteId,
        workspaceId: actor.workspaceId,
        status: 'PENDING',
      },
    });
    if (!invite) throw new NotFoundException('Invite not found');
    this.assertCanGrant(actor, invite.role);
    const rawToken = randomBytes(32).toString('hex');
    const updated = await this.prisma.workspaceInvite.update({
      where: { id: invite.id },
      data: {
        token: sha256(rawToken),
        expiresAt: new Date(Date.now() + INVITE_TTL_MS),
      },
    });
    const delivery = await this.sendInvite(
      actor.workspaceId,
      invite.email,
      invite.role,
      rawToken,
    );
    return { invite: inviteView(updated), ...delivery };
  }

  async getPendingInvites(workspaceId: string, q: PageQueryDto) {
    const { page, pageSize, skip, take } = pageArgs(q);
    const where: Prisma.WorkspaceInviteWhereInput = {
      workspaceId,
      status: 'PENDING',
      expiresAt: { gte: new Date() },
    };
    const [total, rows] = await Promise.all([
      this.prisma.workspaceInvite.count({ where }),
      this.prisma.workspaceInvite.findMany({
        where,
        skip,
        take,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      }),
    ]);
    return envelope(rows.map(inviteView), total, page, pageSize);
  }

  async revokeInvite(actor: AuthUser, inviteId: string) {
    const invite = await this.prisma.workspaceInvite.findFirst({
      where: {
        id: inviteId,
        workspaceId: actor.workspaceId,
        status: 'PENDING',
      },
    });
    if (!invite) throw new NotFoundException('Invite not found');
    this.assertCanGrant(actor, invite.role);
    await this.prisma.workspaceInvite.updateMany({
      where: {
        id: invite.id,
        workspaceId: actor.workspaceId,
        status: 'PENDING',
      },
      data: { status: 'REVOKED' },
    });
    return { success: true };
  }

  /** Clears lesson progress and resets the enrollment of `userId` in `courseId`; both must belong to the caller's workspace. */
  async resetStudentProgress(
    workspaceId: string,
    courseId: string,
    userId: string,
  ) {
    const [course, member] = await Promise.all([
      this.prisma.course.findFirst({
        where: { id: courseId, workspaceId },
        select: { id: true, type: true },
      }),
      this.prisma.workspaceMember.findUnique({
        where: { userId_workspaceId: { userId, workspaceId } },
      }),
    ]);
    if (!course || !member)
      throw new NotFoundException('Course or member not found');
    if (course.type === 'COMPLIANCE') {
      // A compliance course is redone as a new cycle, otherwise finishing it again would not be recorded.
      await this.compliance.resetCompliance(workspaceId, courseId, userId);
      return { success: true, message: 'Student progress has been reset' };
    }
    await this.prisma.$transaction([
      this.prisma.progress.deleteMany({
        where: { userId, lesson: { module: { courseId } } },
      }),
      this.prisma.enrollment.updateMany({
        where: { courseId, userId },
        data: { progress: 0, completedAt: null },
      }),
    ]);
    return { success: true, message: 'Student progress has been reset' };
  }

  /** Runs `fn` in a serializable transaction so two concurrent demotions cannot leave a workspace without an ADMIN. */
  private async lastAdminSafe<T>(
    fn: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    try {
      return await this.prisma.$transaction(fn, {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      });
    } catch (e) {
      if (
        e instanceof Prisma.PrismaClientKnownRequestError &&
        e.code === 'P2034'
      )
        throw new ConflictException('Concurrent change, please retry');
      throw e;
    }
  }

  private async assertNotLastAdmin(
    tx: Prisma.TransactionClient,
    workspaceId: string,
    member: { userId: string; role: Role },
  ) {
    if (member.role !== 'ADMIN') return;
    const otherAdmins = await tx.workspaceMember.count({
      where: { workspaceId, role: 'ADMIN', userId: { not: member.userId } },
    });
    if (otherAdmins === 0)
      throw new ConflictException('A workspace must keep at least one admin');
  }

  async updateMemberRole(actor: AuthUser, userId: string, role: Role) {
    return this.lastAdminSafe(async (tx) => {
      const member = await tx.workspaceMember.findUnique({
        where: {
          userId_workspaceId: { userId, workspaceId: actor.workspaceId },
        },
      });
      if (!member) throw new NotFoundException('Member not found');
      if (member.role === role)
        return { id: member.id, userId, role: member.role };
      if (role !== 'ADMIN')
        await this.assertNotLastAdmin(tx, actor.workspaceId, member);
      const updated = await tx.workspaceMember.update({
        where: { id: member.id },
        data: { role },
      });
      return { id: updated.id, userId, role: updated.role };
    });
  }

  async removeMember(actor: AuthUser, userId: string) {
    return this.lastAdminSafe(async (tx) => {
      const member = await tx.workspaceMember.findUnique({
        where: {
          userId_workspaceId: { userId, workspaceId: actor.workspaceId },
        },
      });
      if (!member) throw new NotFoundException('Member not found');
      await this.assertNotLastAdmin(tx, actor.workspaceId, member);
      await tx.workspaceMember.delete({ where: { id: member.id } });
      return { success: true };
    });
  }
}
