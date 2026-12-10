import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomBytes } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { ComplianceService } from '../compliance/compliance.service';
import type { AuthUser } from '../auth/auth.types';
import { CatalogQueryDto } from './dto/enrollments.dto';
import { PageQueryDto, envelope, pageArgs } from '../common/lms/page';
import { isStaff } from '../common/lms/roles';
import { slugMap } from '../common/lms/slug';
import { notifySafe } from '../common/lms/notify';
import { gradeQuiz, parseQuestions, studentQuestion } from '../common/lms/quiz';

type Tx = Prisma.TransactionClient;
const courseCard = {
  id: true,
  title: true,
  description: true,
  thumbnail: true,
  type: true,
} as const;

@Injectable()
export class EnrollmentsService {
  constructor(
    private prisma: PrismaService,
    private notifications: NotificationsService,
    private compliance: ComplianceService,
  ) {}

  // ---------------------------------------------------------------- helpers

  private async publishedCourse(user: AuthUser, courseId: string) {
    const c = await this.prisma.course.findFirst({
      where: { id: courseId, workspaceId: user.workspaceId, published: true },
    });
    if (!c) throw new NotFoundException('Course not found');
    return c;
  }

  private findEnrollment(user: AuthUser, courseId: string) {
    return this.prisma.enrollment.findUnique({
      where: { userId_courseId: { userId: user.id, courseId } },
    });
  }

  /**
   * Lesson reachable through the caller's workspace. Non-staff need a published course + lesson;
   * `requireEnrollment` additionally demands an enrollment (always for students).
   */
  private async lessonCtx(
    user: AuthUser,
    lessonId: string,
    opts: { requireEnrollment: boolean },
  ) {
    const staff = isStaff(user);
    const lesson = await this.prisma.lesson.findFirst({
      where: {
        id: lessonId,
        module: {
          course: {
            workspaceId: user.workspaceId,
            ...(staff && !opts.requireEnrollment ? {} : { published: true }),
          },
        },
        ...(staff && !opts.requireEnrollment ? {} : { isPublished: true }),
      },
      include: {
        module: { include: { course: true } },
        quiz: true,
        assignment: true,
      },
    });
    if (!lesson) throw new NotFoundException('Lesson not found');
    const courseId = lesson.module.courseId;
    const enrollment = await this.findEnrollment(user, courseId);
    if (!enrollment && (opts.requireEnrollment || !staff))
      throw new ForbiddenException('Enroll in this course first');
    return { lesson, courseId, course: lesson.module.course, enrollment };
  }

  private async publishedLessonIds(tx: Tx | PrismaService, courseId: string) {
    const rows = await tx.lesson.findMany({
      where: { isPublished: true, module: { courseId } },
      orderBy: [{ module: { order: 'asc' } }, { order: 'asc' }],
      select: {
        id: true,
        title: true,
        type: true,
        moduleId: true,
        order: true,
        module: { select: { order: true, title: true } },
      },
    });
    return rows;
  }

  /** Recomputes Enrollment.progress; on first reaching 100% sets completedAt and issues the certificate. */
  private async recalc(tx: Tx, userId: string, courseId: string) {
    const lessons = await this.publishedLessonIds(tx, courseId);
    const ids = lessons.map((l) => l.id);
    const done = ids.length
      ? await tx.progress.count({
          where: { userId, completed: true, lessonId: { in: ids } },
        })
      : 0;
    const progress = ids.length ? Math.round((done / ids.length) * 100) : 0;
    const enrollment = await tx.enrollment.update({
      where: { userId_courseId: { userId, courseId } },
      data: { progress },
    });
    let certificate: Awaited<
      ReturnType<EnrollmentsService['issueCertificate']>
    > | null = null;
    let justCompleted = false;
    if (progress === 100) {
      const { count } = await tx.enrollment.updateMany({
        where: { id: enrollment.id, completedAt: null },
        data: { completedAt: new Date() },
      });
      justCompleted = count === 1;
      certificate = await this.issueCertificate(tx, userId, courseId);
    }
    return {
      progress,
      completed: progress === 100 || enrollment.completedAt !== null,
      certificate,
      justCompleted,
    };
  }

  private async issueCertificate(tx: Tx, userId: string, courseId: string) {
    const existing = await tx.certificate.findFirst({
      where: { userId, courseId, status: 'ACTIVE' },
    });
    if (existing) return existing;
    const course = await tx.course.findUniqueOrThrow({
      where: { id: courseId },
    });
    const now = new Date();
    let expiresAt: Date | null = null;
    if (course.type === 'COMPLIANCE' && course.validityMonths) {
      expiresAt = new Date(now);
      expiresAt.setMonth(expiresAt.getMonth() + course.validityMonths);
    }
    return tx.certificate.create({
      data: {
        workspaceId: course.workspaceId,
        userId,
        courseId,
        certificateNumber: `GX-${now.getFullYear()}-${randomBytes(6).toString('hex').toUpperCase()}`,
        issuedAt: now,
        expiresAt,
      },
    });
  }

  private async setProgress(
    tx: Tx,
    userId: string,
    lessonId: string,
    completed: boolean,
  ) {
    const data = { completed, completedAt: completed ? new Date() : null };
    await tx.progress.upsert({
      where: { userId_lessonId: { userId, lessonId } },
      create: { userId, lessonId, ...data },
      update: data,
    });
  }

  private async afterCompletion(
    user: AuthUser,
    course: { id: string; title: string },
    r: { justCompleted: boolean },
  ) {
    if (r.justCompleted) {
      // Starts/renews the compliance validity window for COMPLIANCE-type courses (no-op otherwise).
      await this.compliance.recordCompletion(course.id, user.id);
      await notifySafe(this.notifications, {
        workspaceId: user.workspaceId,
        type: 'SYSTEM',
        title: 'Course completed',
        message: `A learner completed "${course.title}".`,
        link: `/courses`,
      });
    }
  }

  // ---------------------------------------------------------------- catalog & enrollment

  async catalog(user: AuthUser, q: CatalogQueryDto) {
    const where: Prisma.CourseWhereInput = {
      workspaceId: user.workspaceId,
      published: true,
      ...(q.q ? { title: { contains: q.q, mode: 'insensitive' } } : {}),
    };
    const { page, pageSize, skip, take } = pageArgs(q);
    const [rows, total, all] = await Promise.all([
      this.prisma.course.findMany({
        where,
        skip,
        take,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        select: {
          ...courseCard,
          instructor: { select: { id: true, name: true } },
          tags: {
            select: { tag: { select: { id: true, name: true, color: true } } },
          },
          enrollments: {
            where: { userId: user.id },
            select: { progress: true, completedAt: true },
          },
          _count: { select: { modules: true, enrollments: true } },
        },
      }),
      this.prisma.course.count({ where }),
      this.prisma.course.findMany({
        where: { workspaceId: user.workspaceId },
        select: { id: true, title: true, createdAt: true },
      }),
    ]);
    const slugs = slugMap(all);
    const items = rows.map(({ enrollments, tags, ...c }) => ({
      ...c,
      slug: slugs.get(c.id) ?? c.id,
      tags: tags.map((t) => t.tag),
      enrolled: enrollments.length > 0,
      progress: enrollments[0]?.progress ?? 0,
    }));
    return envelope(items, total, page, pageSize);
  }

  async enroll(user: AuthUser, courseId: string) {
    const course = await this.publishedCourse(user, courseId);
    const existing = await this.findEnrollment(user, courseId);
    if (existing) return { ...existing, created: false };
    try {
      const created = await this.prisma.enrollment.create({
        data: { userId: user.id, courseId },
      });
      const me = await this.prisma.user.findUnique({
        where: { id: user.id },
        select: { name: true, email: true },
      });
      await notifySafe(this.notifications, {
        workspaceId: user.workspaceId,
        type: 'ENROLLMENT',
        title: 'New Learner Enrolled',
        message: `${me?.name ?? 'A learner'} enrolled in "${course.title}".`,
        link: `/courses/${course.id}`,
        actorName: me?.name ?? undefined,
        actorEmail: me?.email,
      });
      return { ...created, created: true };
    } catch (e) {
      if ((e as { code?: string }).code === 'P2002') {
        const again = await this.findEnrollment(user, courseId); // lost a race: still idempotent
        if (again) return { ...again, created: false };
      }
      throw e;
    }
  }

  async mine(user: AuthUser, q: PageQueryDto) {
    const where: Prisma.EnrollmentWhereInput = {
      userId: user.id,
      course: {
        workspaceId: user.workspaceId,
        ...(isStaff(user) ? {} : { published: true }),
      },
    };
    const { page, pageSize, skip, take } = pageArgs(q);
    const [items, total] = await Promise.all([
      this.prisma.enrollment.findMany({
        where,
        skip,
        take,
        orderBy: [{ enrolledAt: 'desc' }, { id: 'asc' }],
        include: { course: { select: courseCard } },
      }),
      this.prisma.enrollment.count({ where }),
    ]);
    return envelope(items, total, page, pageSize);
  }

  /** My enrollment in one course, with the lesson outline and per-lesson completion. */
  async detail(user: AuthUser, courseId: string) {
    const course = isStaff(user)
      ? await this.prisma.course.findFirst({
          where: { id: courseId, workspaceId: user.workspaceId },
        })
      : await this.publishedCourse(user, courseId);
    if (!course) throw new NotFoundException('Course not found');
    const enrollment = await this.findEnrollment(user, courseId);
    if (!enrollment)
      throw new NotFoundException('You are not enrolled in this course');
    const lessons = await this.publishedLessonIds(this.prisma, courseId);
    const done = await this.prisma.progress.findMany({
      where: {
        userId: user.id,
        completed: true,
        lessonId: { in: lessons.map((l) => l.id) },
      },
      select: { lessonId: true },
    });
    const doneSet = new Set(done.map((d) => d.lessonId));
    const modules = await this.prisma.module.findMany({
      where: { courseId },
      orderBy: { order: 'asc' },
      select: { id: true, title: true, order: true },
    });
    return {
      enrollment,
      course: {
        id: course.id,
        title: course.title,
        description: course.description,
        thumbnail: course.thumbnail,
        type: course.type,
      },
      modules: modules.map((m) => ({
        ...m,
        lessons: lessons
          .filter((l) => l.moduleId === m.id)
          .map((l) => ({
            id: l.id,
            title: l.title,
            type: l.type,
            order: l.order,
            completed: doneSet.has(l.id),
          })),
      })),
      resume: this.pickResume(lessons, doneSet),
    };
  }

  private pickResume(
    lessons: { id: string; title: string; type: string; moduleId: string }[],
    doneSet: Set<string>,
  ) {
    const next = lessons.find((l) => !doneSet.has(l.id));
    return next
      ? {
          id: next.id,
          title: next.title,
          type: next.type,
          moduleId: next.moduleId,
        }
      : null;
  }

  async resume(user: AuthUser, courseId: string) {
    await this.publishedCourse(user, courseId);
    const enrollment = await this.findEnrollment(user, courseId);
    if (!enrollment)
      throw new NotFoundException('You are not enrolled in this course');
    const lessons = await this.publishedLessonIds(this.prisma, courseId);
    const progress = await this.prisma.progress.findMany({
      where: {
        userId: user.id,
        completed: true,
        lessonId: { in: lessons.map((l) => l.id) },
      },
      orderBy: { completedAt: 'desc' },
    });
    const doneSet = new Set(progress.map((p) => p.lessonId));
    const last = progress[0]
      ? lessons.find((l) => l.id === progress[0].lessonId)
      : undefined;
    return {
      courseId,
      progress: enrollment.progress,
      completed: enrollment.completedAt !== null,
      nextLesson: this.pickResume(lessons, doneSet),
      lastCompletedLesson: last
        ? {
            id: last.id,
            title: last.title,
            type: last.type,
            moduleId: last.moduleId,
          }
        : null,
    };
  }

  async roster(user: AuthUser, courseId: string, q: PageQueryDto) {
    const course = await this.prisma.course.findFirst({
      where: { id: courseId, workspaceId: user.workspaceId },
      select: { id: true },
    });
    if (!course) throw new NotFoundException('Course not found');
    const { page, pageSize, skip, take } = pageArgs(q);
    const [items, total] = await Promise.all([
      this.prisma.enrollment.findMany({
        where: { courseId },
        skip,
        take,
        orderBy: [{ enrolledAt: 'desc' }, { id: 'asc' }],
        include: { user: { select: { id: true, name: true, email: true } } },
      }),
      this.prisma.enrollment.count({ where: { courseId } }),
    ]);
    return envelope(items, total, page, pageSize);
  }

  // ---------------------------------------------------------------- lessons

  /** Lesson content for learning. Quiz questions never include correct answers for non-staff. */
  async lesson(user: AuthUser, lessonId: string) {
    const { lesson, courseId } = await this.lessonCtx(user, lessonId, {
      requireEnrollment: false,
    });
    const staff = isStaff(user);
    const [progress, attempts, submission] = await Promise.all([
      this.prisma.progress.findUnique({
        where: { userId_lessonId: { userId: user.id, lessonId } },
      }),
      lesson.quiz
        ? this.prisma.quizAttempt.findMany({
            where: { userId: user.id, quizId: lesson.quiz.id },
            orderBy: { createdAt: 'desc' },
            take: 5,
          })
        : Promise.resolve<Prisma.QuizAttemptGetPayload<object>[]>([]),
      lesson.assignment
        ? this.prisma.submission.findFirst({
            where: { userId: user.id, assignmentId: lesson.assignment.id },
            orderBy: { submittedAt: 'desc' },
          })
        : Promise.resolve(null),
    ]);
    const questions = lesson.quiz ? parseQuestions(lesson.quiz.questions) : [];
    return {
      id: lesson.id,
      moduleId: lesson.moduleId,
      courseId,
      title: lesson.title,
      type: lesson.type,
      order: lesson.order,
      isPublished: lesson.isPublished,
      content: lesson.content,
      videoUrl: lesson.videoUrl,
      completed: progress?.completed ?? false,
      quiz: lesson.quiz
        ? {
            id: lesson.quiz.id,
            passingScore: lesson.quiz.passingScore,
            questions: staff ? questions : questions.map(studentQuestion),
            attempts: attempts.map((a) => ({
              id: a.id,
              score: a.score,
              passed: a.passed,
              createdAt: a.createdAt,
            })),
          }
        : null,
      assignment: lesson.assignment
        ? {
            id: lesson.assignment.id,
            prompt: lesson.assignment.prompt,
            dueDate: lesson.assignment.dueDate,
            mySubmission: submission,
          }
        : null,
    };
  }

  async complete(user: AuthUser, lessonId: string, completed: boolean) {
    const { lesson, courseId, course } = await this.lessonCtx(user, lessonId, {
      requireEnrollment: true,
    });
    if (completed) {
      if (lesson.type === 'QUIZ' && lesson.quiz) {
        const passed = await this.prisma.quizAttempt.count({
          where: { userId: user.id, quizId: lesson.quiz.id, passed: true },
        });
        if (!passed)
          throw new BadRequestException(
            'Pass the quiz to complete this lesson',
          );
      }
      if (lesson.type === 'ASSIGNMENT' && lesson.assignment) {
        const sub = await this.prisma.submission.count({
          where: { userId: user.id, assignmentId: lesson.assignment.id },
        });
        if (!sub)
          throw new BadRequestException(
            'Submit the assignment to complete this lesson',
          );
      }
    }
    const result = await this.prisma.$transaction(async (tx) => {
      await this.setProgress(tx, user.id, lessonId, completed);
      return this.recalc(tx, user.id, courseId);
    });
    await this.afterCompletion(user, course, result);
    return {
      lessonId,
      completed,
      progress: result.progress,
      courseCompleted: result.completed,
      certificate: result.certificate,
    };
  }

  async submitQuiz(
    user: AuthUser,
    lessonId: string,
    answers: Record<string, string | string[]>,
  ) {
    const { lesson, courseId, course } = await this.lessonCtx(user, lessonId, {
      requireEnrollment: true,
    });
    if (lesson.type !== 'QUIZ' || !lesson.quiz)
      throw new NotFoundException('This lesson has no quiz');
    const quiz = lesson.quiz;
    const g = gradeQuiz(parseQuestions(quiz.questions), answers);
    const passed = g.percentage >= quiz.passingScore;

    const out = await this.prisma.$transaction(async (tx) => {
      const attempt = await tx.quizAttempt.create({
        data: { userId: user.id, quizId: quiz.id, score: g.percentage, passed },
      });
      let rec: Awaited<ReturnType<EnrollmentsService['recalc']>> | null = null;
      if (passed) {
        await this.setProgress(tx, user.id, lessonId, true);
        rec = await this.recalc(tx, user.id, courseId);
      }
      return { attempt, rec };
    });
    if (out.rec) await this.afterCompletion(user, course, out.rec);
    await notifySafe(this.notifications, {
      workspaceId: user.workspaceId,
      type: 'QUIZ_ATTEMPT',
      title: 'Quiz attempt',
      message: `A learner scored ${g.percentage}% on "${lesson.title}" (${passed ? 'passed' : 'not passed'}).`,
      link: `/courses/${courseId}`,
    });
    return {
      attemptId: out.attempt.id,
      score: g.score,
      totalPoints: g.totalPoints,
      percentage: g.percentage,
      passed,
      passingScore: quiz.passingScore,
      lessonCompleted: passed,
      progress: out.rec?.progress,
      courseCompleted: out.rec?.completed ?? false,
      certificate: out.rec?.certificate ?? null,
    };
  }

  async submitAssignment(user: AuthUser, lessonId: string, content: string) {
    const { lesson, courseId, course } = await this.lessonCtx(user, lessonId, {
      requireEnrollment: true,
    });
    if (lesson.type !== 'ASSIGNMENT' || !lesson.assignment)
      throw new NotFoundException('This lesson has no assignment');
    const assignmentId = lesson.assignment.id;
    const out = await this.prisma.$transaction(async (tx) => {
      const submission = await tx.submission.create({
        data: { userId: user.id, assignmentId, content },
      });
      await this.setProgress(tx, user.id, lessonId, true);
      const rec = await this.recalc(tx, user.id, courseId);
      return { submission, rec };
    });
    await this.afterCompletion(user, course, out.rec);
    await notifySafe(this.notifications, {
      workspaceId: user.workspaceId,
      type: 'SUBMISSION',
      title: 'Assignment submitted',
      message: `A learner submitted "${lesson.title}".`,
      link: `/courses/${courseId}`,
    });
    return {
      submission: out.submission,
      progress: out.rec.progress,
      courseCompleted: out.rec.completed,
      certificate: out.rec.certificate,
    };
  }

  async listSubmissions(user: AuthUser, assignmentId: string, q: PageQueryDto) {
    const where: Prisma.SubmissionWhereInput = {
      assignmentId,
      assignment: {
        lesson: { module: { course: { workspaceId: user.workspaceId } } },
      },
    };
    const exists = await this.prisma.assignment.findFirst({
      where: {
        id: assignmentId,
        lesson: { module: { course: { workspaceId: user.workspaceId } } },
      },
      select: { id: true },
    });
    if (!exists) throw new NotFoundException('Assignment not found');
    const { page, pageSize, skip, take } = pageArgs(q);
    const [items, total] = await Promise.all([
      this.prisma.submission.findMany({
        where,
        skip,
        take,
        orderBy: [{ submittedAt: 'desc' }, { id: 'asc' }],
        include: { user: { select: { id: true, name: true, email: true } } },
      }),
      this.prisma.submission.count({ where }),
    ]);
    return envelope(items, total, page, pageSize);
  }

  async grade(user: AuthUser, submissionId: string, grade: number) {
    const sub = await this.prisma.submission.findFirst({
      where: {
        id: submissionId,
        assignment: {
          lesson: { module: { course: { workspaceId: user.workspaceId } } },
        },
      },
      select: { id: true },
    });
    if (!sub) throw new NotFoundException('Submission not found');
    return this.prisma.submission.update({
      where: { id: submissionId },
      data: { grade },
    });
  }

  // ---------------------------------------------------------------- certificates

  async myCertificates(user: AuthUser, q: PageQueryDto) {
    const where = { workspaceId: user.workspaceId, userId: user.id };
    const { page, pageSize, skip, take } = pageArgs(q);
    const [items, total] = await Promise.all([
      this.prisma.certificate.findMany({
        where,
        skip,
        take,
        orderBy: [{ issuedAt: 'desc' }, { id: 'asc' }],
        include: { course: { select: { id: true, title: true } } },
      }),
      this.prisma.certificate.count({ where }),
    ]);
    return envelope(items, total, page, pageSize);
  }

  async certificate(user: AuthUser, idOrNumber: string) {
    const c = await this.prisma.certificate.findFirst({
      where: {
        workspaceId: user.workspaceId,
        OR: [{ id: idOrNumber }, { certificateNumber: idOrNumber }],
        ...(isStaff(user) ? {} : { userId: user.id }),
      },
      include: {
        course: { select: { id: true, title: true } },
        user: { select: { id: true, name: true } },
      },
    });
    if (!c) throw new NotFoundException('Certificate not found');
    return c;
  }

  async claimCertificate(user: AuthUser, courseId: string) {
    await this.publishedCourse(user, courseId);
    const enrollment = await this.findEnrollment(user, courseId);
    if (!enrollment)
      throw new NotFoundException('You are not enrolled in this course');
    if (!enrollment.completedAt)
      throw new BadRequestException('Complete the course first');
    return this.prisma.$transaction((tx) =>
      this.issueCertificate(tx, user.id, courseId),
    );
  }
}
