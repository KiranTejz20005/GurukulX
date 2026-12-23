import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { randomBytes } from 'crypto';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { JobsService } from '../src/jobs/jobs.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { MailService, MailMessage } from '../src/mail/mail.service';

/** Captures outgoing mail in memory so tests can read reset/invite links. Real SMTP is covered by its own integration test. */
export class CapturingMail {
  sent: MailMessage[] = [];
  send(m: MailMessage) {
    this.sent.push(m);
    return Promise.resolve();
  }
  last(to: string) {
    return [...this.sent].reverse().find((m) => m.to === to);
  }
}

export async function createTestApp(): Promise<{
  app: INestApplication;
  prisma: PrismaService;
  mail: CapturingMail;
}> {
  const mail = new CapturingMail();
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(MailService)
    .useValue(mail)
    .compile();
  const app = moduleRef.createNestApplication();
  configureApp(app);
  await app.init();
  return { app, prisma: app.get(PrismaService), mail };
}

export interface TestTenant {
  email: string;
  password: string;
  userId: string;
  workspaceId: string;
  accessToken: string;
  refreshToken: string;
}

/** Signs up a brand-new user through the real HTTP API; they become ADMIN of their own fresh workspace. */
export async function signupTenant(
  app: INestApplication,
  label = 't',
): Promise<TestTenant> {
  const email = `${label}-${randomBytes(4).toString('hex')}@example.com`;
  const password = 'Passw0rdTest';
  const res = await request(app.getHttpServer())
    .post('/auth/signup')
    .send({
      email,
      name: `User ${label}`,
      password,
      workspaceName: `WS ${label} ${randomBytes(3).toString('hex')}`,
    })
    .expect(201);
  return {
    email,
    password,
    userId: res.body.user.id,
    workspaceId: res.body.workspaceId,
    accessToken: res.body.accessToken,
    refreshToken: res.body.refreshToken,
  };
}

/** Adds an existing user into a workspace with a role directly via the DB, then returns a token scoped to that workspace. */
export async function addMember(
  app: INestApplication,
  prisma: PrismaService,
  workspaceId: string,
  role: 'ADMIN' | 'INSTRUCTOR' | 'STUDENT',
  label = 'm',
) {
  const t = await signupTenant(app, label);
  await prisma.workspaceMember.create({
    data: { userId: t.userId, workspaceId, role },
  });
  const res = await request(app.getHttpServer())
    .post('/auth/switch-workspace')
    .set('Authorization', `Bearer ${t.accessToken}`)
    .send({ workspaceId })
    .expect(200);
  return {
    ...t,
    workspaceId,
    accessToken: res.body.accessToken as string,
    role,
  };
}

/** Runs queued background work (email, event fan-out, webhooks) to completion. */
export const drain = (app: INestApplication) => app.get(JobsService).drain();

export const auth = (t: { accessToken: string }) => ({
  Authorization: `Bearer ${t.accessToken}`,
});
