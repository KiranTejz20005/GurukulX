import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import {
  addMember,
  auth,
  createTestApp,
  signupTenant,
  TestTenant,
} from './helpers';
import { PrismaService } from '../src/prisma/prisma.service';

export const api = (app: INestApplication) => request(app.getHttpServer());

export interface Ctx {
  app: INestApplication;
  prisma: PrismaService;
  admin: TestTenant;
  instructor: Awaited<ReturnType<typeof addMember>>;
  student: Awaited<ReturnType<typeof addMember>>;
  other: TestTenant; // tenant B admin
}

export async function setupCtx(): Promise<Ctx> {
  const { app, prisma } = await createTestApp();
  const admin = await signupTenant(app, 'a');
  const instructor = await addMember(
    app,
    prisma,
    admin.workspaceId,
    'INSTRUCTOR',
    'ins',
  );
  const student = await addMember(
    app,
    prisma,
    admin.workspaceId,
    'STUDENT',
    'stu',
  );
  const other = await signupTenant(app, 'b');
  return { app, prisma, admin, instructor, student, other };
}

export const mkCourse = async (
  app: INestApplication,
  t: { accessToken: string },
  body: Record<string, unknown> = {},
) =>
  (
    await api(app)
      .post('/courses')
      .set(auth(t))
      .send({
        title: `Course ${Math.random().toString(36).slice(2, 8)}`,
        ...body,
      })
      .expect(201)
  ).body;

export const mkModule = async (
  app: INestApplication,
  t: { accessToken: string },
  courseId: string,
  title = 'Mod',
) =>
  (
    await api(app)
      .post(`/courses/${courseId}/modules`)
      .set(auth(t))
      .send({ title })
      .expect(201)
  ).body;

export const mkLesson = async (
  app: INestApplication,
  t: { accessToken: string },
  moduleId: string,
  body: Record<string, unknown> = {},
) =>
  (
    await api(app)
      .post(`/modules/${moduleId}/lessons`)
      .set(auth(t))
      .send({ title: 'Lesson', ...body })
      .expect(201)
  ).body;

export { auth };
