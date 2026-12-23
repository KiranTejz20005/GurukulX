import { Injectable, OnModuleInit } from '@nestjs/common';
import { randomBytes } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { JobsService } from '../jobs/jobs.service';
import { webUrl } from '../config/env';
import { sha256 } from '../auth/jwt-auth.guard';
import { MailService } from './mail.service';
import {
  learnerUpdateTemplate,
  passwordResetTemplate,
  verifyEmailTemplate,
} from './templates';

const RESET_TTL_MS = 60 * 60 * 1000;
const VERIFY_TTL_MS = 24 * 60 * 60 * 1000;

/**
 * Queued email. Links that act as credentials are created here, when the message is sent, so the secret is
 * never stored in the job table.
 */
@Injectable()
export class MailJobs implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
    private readonly jobs: JobsService,
  ) {}

  onModuleInit() {
    this.jobs.register('mail.password_reset', {
      run: (p: { email: string }) => this.passwordReset(p.email),
    });
    this.jobs.register('mail.verify_email', {
      run: (p: { userId: string }) => this.verifyEmail(p.userId),
    });
    this.jobs.register('mail.learner', {
      run: (p: LearnerMail) => this.learner(p),
    });
  }

  private async passwordReset(email: string) {
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user) return;
    const token = randomBytes(32).toString('base64url');
    await this.prisma.passwordResetToken.create({
      data: {
        userId: user.id,
        tokenHash: sha256(token),
        expiresAt: new Date(Date.now() + RESET_TTL_MS),
      },
    });
    await this.mail.send({
      to: user.email,
      ...passwordResetTemplate({
        name: user.name ?? undefined,
        resetUrl: `${webUrl()}/reset-password?token=${token}`,
        expiresInMinutes: RESET_TTL_MS / 60_000,
      }),
    });
  }

  private async verifyEmail(userId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || user.emailVerifiedAt) return;
    const token = randomBytes(32).toString('base64url');
    await this.prisma.emailVerificationToken.create({
      data: {
        userId: user.id,
        email: user.email,
        tokenHash: sha256(token),
        expiresAt: new Date(Date.now() + VERIFY_TTL_MS),
      },
    });
    await this.mail.send({
      to: user.email,
      ...verifyEmailTemplate({
        name: user.name,
        verifyUrl: `${webUrl()}/verify-email?token=${token}`,
      }),
    });
  }

  private async learner(p: LearnerMail) {
    const user = await this.prisma.user.findUnique({ where: { id: p.userId } });
    if (!user?.emailNotifications) return; // removed, or opted out since
    await this.mail.send({
      to: user.email,
      ...learnerUpdateTemplate({
        name: user.name,
        workspaceName: p.workspaceName,
        title: p.title,
        message: p.message,
        url: `${webUrl()}${p.link}`,
        cta: p.cta,
        settingsUrl: `${webUrl()}/account`,
      }),
    });
  }
}

interface LearnerMail {
  userId: string;
  workspaceName: string;
  title: string;
  message: string;
  link: string;
  cta: string;
}
