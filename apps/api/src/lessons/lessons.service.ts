import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import type { AuthUser } from '../auth/auth.types';
import {
  AssignmentDto,
  CreateLessonDto,
  QuizDto,
} from './dto/create-lesson.dto';
import { UpdateLessonDto } from './dto/update-lesson.dto';
import { isStaff } from '../common/lms/roles';
import { parseQuestions } from '../common/lms/quiz';
import { syncCourseProgress } from '../common/lms/progress';

const outlineLesson = {
  id: true,
  moduleId: true,
  title: true,
  type: true,
  order: true,
  isPublished: true,
} as const;
const staffInclude = {
  quiz: true,
  assignment: true,
  media: { select: { id: true, filename: true, mimeType: true } },
} as const;

type Tx = Prisma.TransactionClient;

@Injectable()
export class LessonsService {
  constructor(private prisma: PrismaService) {}

  /** Module reachable through the caller's workspace (students: published course only). */
  private async module(
    user: AuthUser,
    moduleId: string,
    tx: Tx | PrismaService = this.prisma,
  ) {
    const m = await tx.module.findFirst({
      where: {
        id: moduleId,
        course: {
          workspaceId: user.workspaceId,
          ...(isStaff(user) ? {} : { published: true }),
        },
      },
      select: { id: true, courseId: true },
    });
    if (!m) throw new NotFoundException('Module not found');
    return m;
  }

  /** A lesson can only show a finished upload of its own workspace. */
  private async assertMedia(
    tx: Tx,
    user: AuthUser,
    mediaId: string | null | undefined,
    type: string,
  ) {
    if (!mediaId) return;
    const m = await tx.media.findFirst({
      where: { id: mediaId, workspaceId: user.workspaceId, status: 'READY' },
      select: { mimeType: true },
    });
    if (!m) throw new NotFoundException('Media item not found');
    if (type === 'VIDEO' && !m.mimeType.startsWith('video/'))
      throw new BadRequestException('A video lesson needs a video file');
  }

  private buildQuiz(dto: QuizDto) {
    const questions = dto.questions.map((q) => {
      const ca = q.correctAnswer;
      const ok =
        typeof ca === 'string'
          ? ca.trim() !== ''
          : Array.isArray(ca) &&
            ca.length > 0 &&
            ca.every((x) => typeof x === 'string' && x.trim() !== '');
      if (!ok)
        throw new BadRequestException(
          `Question "${q.text}" needs a non-empty correctAnswer (string or string[])`,
        );
      if (q.options?.length) {
        const answers = Array.isArray(ca) ? ca : [ca];
        if (
          !answers.every((a) =>
            q.options!.some(
              (o) => o.trim().toLowerCase() === a.trim().toLowerCase(),
            ),
          )
        ) {
          throw new BadRequestException(
            `Question "${q.text}": correctAnswer must be one of its options`,
          );
        }
      }
      return {
        id: q.id ?? randomUUID(),
        text: q.text,
        options: q.options ?? [],
        correctAnswer: ca,
        points: q.points ?? 10,
      };
    });
    if (new Set(questions.map((q) => q.id)).size !== questions.length)
      throw new BadRequestException('Question ids must be unique');
    return {
      questions: JSON.stringify(questions),
      passingScore: dto.passingScore ?? 70,
    };
  }

  /** Staff view: lesson with the quiz parsed into an array (includes answers). */
  private staffView<T extends { quiz?: { questions: string } | null }>(l: T) {
    if (!l.quiz) return l;
    return {
      ...l,
      quiz: { ...l.quiz, questions: parseQuestions(l.quiz.questions) },
    };
  }

  private async writeOrder(tx: Tx, ids: string[]) {
    for (let i = 0; i < ids.length; i++)
      await tx.lesson.update({ where: { id: ids[i] }, data: { order: i } });
  }

  async create(user: AuthUser, moduleId: string, dto: CreateLessonDto) {
    const type = dto.type ?? 'TEXT';
    if (dto.quiz && type !== 'QUIZ')
      throw new BadRequestException('quiz is only allowed on QUIZ lessons');
    if (dto.assignment && type !== 'ASSIGNMENT')
      throw new BadRequestException(
        'assignment is only allowed on ASSIGNMENT lessons',
      );
    const quiz = dto.quiz ? this.buildQuiz(dto.quiz) : undefined;

    const id = await this.prisma.$transaction(async (tx) => {
      const { courseId } = await this.module(user, moduleId, tx);
      await this.assertMedia(tx, user, dto.mediaId, type);
      const count = await tx.lesson.count({ where: { moduleId } });
      const lesson = await tx.lesson.create({
        data: {
          moduleId,
          title: dto.title,
          type,
          content: dto.content,
          videoUrl: dto.videoUrl,
          mediaId: dto.mediaId,
          isPublished: dto.isPublished ?? false,
          isPreview: dto.isPreview ?? false,
          order: count,
          ...(quiz ? { quiz: { create: quiz } } : {}),
          ...(dto.assignment
            ? {
                assignment: {
                  create: {
                    prompt: dto.assignment.prompt,
                    dueDate: dto.assignment.dueDate
                      ? new Date(dto.assignment.dueDate)
                      : null,
                  },
                },
              }
            : {}),
        },
      });
      if (lesson.isPublished) await syncCourseProgress(tx, courseId);
      return lesson.id;
    });
    return this.findOne(user, moduleId, id);
  }

  async findAll(user: AuthUser, moduleId: string) {
    await this.module(user, moduleId);
    if (isStaff(user)) {
      const rows = await this.prisma.lesson.findMany({
        where: { moduleId },
        orderBy: { order: 'asc' },
        include: staffInclude,
      });
      return rows.map((l) => this.staffView(l));
    }
    return this.prisma.lesson.findMany({
      where: { moduleId, isPublished: true },
      orderBy: { order: 'asc' },
      select: outlineLesson,
    });
  }

  async findOne(user: AuthUser, moduleId: string, id: string) {
    await this.module(user, moduleId);
    if (isStaff(user)) {
      const l = await this.prisma.lesson.findFirst({
        where: { id, moduleId },
        include: staffInclude,
      });
      if (!l) throw new NotFoundException('Lesson not found');
      return this.staffView(l);
    }
    const l = await this.prisma.lesson.findFirst({
      where: { id, moduleId, isPublished: true },
      select: outlineLesson,
    });
    if (!l) throw new NotFoundException('Lesson not found');
    return l;
  }

  async update(
    user: AuthUser,
    moduleId: string,
    id: string,
    dto: UpdateLessonDto,
  ) {
    const { quiz, assignment, revision, ...fields } = dto;
    // Publishing does not touch the content, so it never clashes with someone who is editing.
    const changesContent =
      Boolean(quiz ?? assignment) ||
      Object.entries(fields).some(
        ([k, v]) => k !== 'isPublished' && v !== undefined,
      );
    await this.prisma.$transaction(async (tx) => {
      const { courseId } = await this.module(user, moduleId, tx);
      // Before reading: this locks the lesson, so of two simultaneous saves the second sees the first.
      const current =
        !changesContent ||
        (await this.nextRevision(tx, id, moduleId, revision));
      const existing = await tx.lesson.findFirst({ where: { id, moduleId } });
      if (!existing) throw new NotFoundException('Lesson not found');
      if (!current)
        throw new ConflictException(
          'Someone else changed this lesson after you opened it. Nothing was saved.',
        );
      const type = fields.type ?? existing.type;
      if (quiz && type !== 'QUIZ')
        throw new BadRequestException('quiz is only allowed on QUIZ lessons');
      if (assignment && type !== 'ASSIGNMENT')
        throw new BadRequestException(
          'assignment is only allowed on ASSIGNMENT lessons',
        );
      if (fields.mediaId !== undefined || fields.type !== undefined)
        await this.assertMedia(
          tx,
          user,
          fields.mediaId === undefined ? existing.mediaId : fields.mediaId,
          type,
        );
      const updated = await tx.lesson.update({ where: { id }, data: fields });
      if (updated.isPublished !== existing.isPublished)
        await syncCourseProgress(tx, courseId);
      if (quiz) {
        const q = this.buildQuiz(quiz);
        await tx.quiz.upsert({
          where: { lessonId: id },
          create: { lessonId: id, ...q },
          update: q,
        });
      }
      if (assignment) await this.upsertAssignment(tx, id, assignment);
    });
    return this.findOne(user, moduleId, id);
  }

  /** Counts a content change. False when the lesson is missing or no longer at the expected revision. */
  private async nextRevision(
    tx: Tx,
    id: string,
    moduleId: string,
    expected?: number,
  ) {
    const { count } = await tx.lesson.updateMany({
      where: { id, moduleId, revision: expected },
      data: { revision: { increment: 1 } },
    });
    return count > 0;
  }

  private upsertAssignment(tx: Tx, lessonId: string, a: AssignmentDto) {
    // An omitted due date leaves the current one alone; `null` removes it.
    const dueDate =
      a.dueDate === undefined ? undefined : a.dueDate && new Date(a.dueDate);
    const data = { prompt: a.prompt, dueDate };
    return tx.assignment.upsert({
      where: { lessonId },
      create: { lessonId, ...data },
      update: data,
    });
  }

  async setQuiz(user: AuthUser, moduleId: string, id: string, dto: QuizDto) {
    const q = this.buildQuiz(dto);
    await this.prisma.$transaction(async (tx) => {
      await this.module(user, moduleId, tx);
      const l = await tx.lesson.findFirst({ where: { id, moduleId } });
      if (!l) throw new NotFoundException('Lesson not found');
      if (l.type !== 'QUIZ')
        throw new BadRequestException('Lesson is not of type QUIZ');
      await this.nextRevision(tx, id, moduleId);
      await tx.quiz.upsert({
        where: { lessonId: id },
        create: { lessonId: id, ...q },
        update: q,
      });
    });
    return this.findOne(user, moduleId, id);
  }

  async setAssignment(
    user: AuthUser,
    moduleId: string,
    id: string,
    dto: AssignmentDto,
  ) {
    await this.prisma.$transaction(async (tx) => {
      await this.module(user, moduleId, tx);
      const l = await tx.lesson.findFirst({ where: { id, moduleId } });
      if (!l) throw new NotFoundException('Lesson not found');
      if (l.type !== 'ASSIGNMENT')
        throw new BadRequestException('Lesson is not of type ASSIGNMENT');
      await this.nextRevision(tx, id, moduleId);
      await this.upsertAssignment(tx, id, dto);
    });
    return this.findOne(user, moduleId, id);
  }

  async reorder(user: AuthUser, moduleId: string, id: string, order: number) {
    await this.prisma.$transaction(async (tx) => {
      await this.module(user, moduleId, tx);
      const ids = (
        await tx.lesson.findMany({
          where: { moduleId },
          orderBy: { order: 'asc' },
          select: { id: true },
        })
      ).map((l) => l.id);
      const from = ids.indexOf(id);
      if (from < 0) throw new NotFoundException('Lesson not found');
      ids.splice(from, 1);
      ids.splice(Math.min(order, ids.length), 0, id);
      await this.writeOrder(tx, ids);
    });
    return this.findAll(user, moduleId);
  }

  async reorderAll(user: AuthUser, moduleId: string, lessonIds: string[]) {
    await this.prisma.$transaction(async (tx) => {
      await this.module(user, moduleId, tx);
      const existing = (
        await tx.lesson.findMany({ where: { moduleId }, select: { id: true } })
      ).map((l) => l.id);
      if (
        new Set(lessonIds).size !== lessonIds.length ||
        lessonIds.length !== existing.length ||
        !lessonIds.every((i) => existing.includes(i))
      ) {
        throw new BadRequestException(
          'lessonIds must list every lesson of the module exactly once',
        );
      }
      await this.writeOrder(tx, lessonIds);
    });
    return this.findAll(user, moduleId);
  }

  async remove(user: AuthUser, moduleId: string, id: string) {
    await this.prisma.$transaction(async (tx) => {
      const { courseId } = await this.module(user, moduleId, tx);
      const { count } = await tx.lesson.deleteMany({ where: { id, moduleId } });
      if (!count) throw new NotFoundException('Lesson not found');
      const ids = (
        await tx.lesson.findMany({
          where: { moduleId },
          orderBy: { order: 'asc' },
          select: { id: true },
        })
      ).map((l) => l.id);
      await this.writeOrder(tx, ids);
      await syncCourseProgress(tx, courseId);
    });
    return { id, deleted: true };
  }
}
