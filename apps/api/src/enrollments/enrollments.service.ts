import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Certificate, Prisma } from '@prisma/client';
import { randomBytes } from 'crypto';
import { computeValidUntil } from '../compliance/compliance.logic';
import { EventsService } from '../events/events.service';
import { StorageService } from '../storage/storage.service';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { ComplianceService } from '../compliance/compliance.service';
import type { AuthUser } from '../auth/auth.types';
import {
  BulkEnrollDto,
  CatalogQueryDto,
  GradeSubmissionDto,
  SubmissionsQueryDto,
} from './dto/enrollments.dto';
import { PageQueryDto, envelope, pageArgs } from '../common/lms/page';
import { isStaff } from '../common/lms/roles';
import { courseSlug } from '../common/lms/slug';
import { lessonMedia, mediaSelect } from '../common/lms/lesson-media';
import { lockEnrollment, percent } from '../common/lms/progress';
import { notifySafe } from '../common/lms/notify';
import { parseBranding } from '../common/lms/branding';
import { gradeQuiz, parseQuestions, studentQuestion } from '../common/lms/quiz';

type Tx = Prisma.TransactionClient;
const courseCard = {
  id: true,
  slug: true,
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
    private events: EventsService,
    private storage: StorageService,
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
        media: mediaSelect,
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

  /**
   * Recomputes Enrollment.progress. Reaching 100% for the first time completes the course: completion date,
   * certificate, compliance record and the event are written in the caller's transaction, all or nothing.
   * The caller must hold the enrollment lock (`lockEnrollment`).
   */
  private async recalc(tx: Tx, userId: string, courseId: string) {
    const lessons = await this.publishedLessonIds(tx, courseId);
    const ids = lessons.map((l) => l.id);
    const done = ids.length
      ? await tx.progress.count({
          where: { userId, completed: true, lessonId: { in: ids } },
        })
      : 0;
    const progress = percent(done, ids.length);
    const before = await tx.enrollment.findUniqueOrThrow({
      where: { userId_courseId: { userId, courseId } },
    });
    const justCompleted = progress === 100 && before.completedAt === null;
    const now = new Date();
    await tx.enrollment.update({
      where: { id: before.id },
      data: { progress, ...(justCompleted ? { completedAt: now } : {}) },
    });
    let certificate: Certificate | null = null;
    if (progress === 100)
      certificate = await this.issueCertificate(
        tx,
        userId,
        courseId,
        justCompleted,
        now,
      );
    if (justCompleted && certificate) {
      // Starts or renews the validity window of COMPLIANCE courses (no-op otherwise).
      await this.compliance.recordCompletion(courseId, userId, now, tx);
      await this.events.record(tx, {
        type: 'course.completed',
        workspaceId: certificate.workspaceId,
        userId,
        courseId,
        certificateId: certificate.id,
      });
    }
    return {
      progress,
      completed: progress === 100 || before.completedAt !== null,
      certificate,
      justCompleted,
    };
  }

  /**
   * The learner's current certificate, created when missing. Completing a COMPLIANCE course again is a
   * recertification: it gets a new certificate and retires the previous one.
   */
  private async issueCertificate(
    tx: Tx,
    userId: string,
    courseId: string,
    justCompleted: boolean,
    now = new Date(),
  ): Promise<Certificate> {
    const course = await tx.course.findUniqueOrThrow({
      where: { id: courseId },
    });
    const current = { userId, courseId, status: 'ACTIVE' };
    if (justCompleted && course.type === 'COMPLIANCE') {
      await tx.certificate.updateMany({
        where: current,
        data: { status: 'EXPIRED' },
      });
    } else {
      const existing = await tx.certificate.findFirst({
        where: current,
        orderBy: { issuedAt: 'desc' },
      });
      if (existing) return existing;
    }
    return tx.certificate.create({
      data: {
        workspaceId: course.workspaceId,
        userId,
        courseId,
        certificateNumber: `GX-${now.getFullYear()}-${randomBytes(6).toString('hex').toUpperCase()}`,
        issuedAt: now,
        expiresAt:
          course.type === 'COMPLIANCE'
            ? computeValidUntil(now, course.validityMonths)
            : null,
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
      await notifySafe(this.notifications, {
        workspaceId: user.workspaceId,
        type: 'SYSTEM',
        title: 'Course completed',
        message: `A learner completed "${course.title}".`,
        link: `/courses/${course.id}/people`,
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
    const [rows, total] = await Promise.all([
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
    ]);
    const items = rows.map(({ enrollments, tags, ...c }) => ({
      ...c,
      slug: courseSlug(c),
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
      const created = await this.prisma.$transaction(async (tx) => {
        const row = await tx.enrollment.create({
          data: { userId: user.id, courseId },
        });
        await this.events.record(tx, {
          type: 'enrollment.created',
          workspaceId: user.workspaceId,
          userId: user.id,
          courseId,
        });
        return row;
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

  /**
   * Staff enroll workspace members, addressed by id or email. Addresses without an account in this workspace
   * are reported back instead of failing the whole request.
   */
  async enrollMany(user: AuthUser, courseId: string, dto: BulkEnrollDto) {
    const course = await this.publishedCourse(user, courseId);
    const ids = dto.userIds ?? [];
    const emails = dto.emails ?? [];
    if (!ids.length && !emails.length)
      throw new BadRequestException('Choose at least one person to enroll');
    const members = await this.prisma.workspaceMember.findMany({
      where: {
        workspaceId: user.workspaceId,
        OR: [{ userId: { in: ids } }, { user: { email: { in: emails } } }],
      },
      select: { userId: true, user: { select: { email: true } } },
    });
    const knownIds = new Set(members.map((m) => m.userId));
    const knownEmails = new Set(members.map((m) => m.user.email));
    const created = await this.prisma.$transaction(async (tx) => {
      const rows = await tx.enrollment.createManyAndReturn({
        data: [...knownIds].map((userId) => ({ userId, courseId: course.id })),
        skipDuplicates: true,
        select: { userId: true },
      });
      for (const { userId } of rows)
        await this.events.record(tx, {
          type: 'enrollment.created',
          workspaceId: user.workspaceId,
          userId,
          courseId: course.id,
          ...(userId === user.id ? {} : { byUserId: user.id }),
        });
      return rows;
    });
    return {
      enrolled: created.length,
      alreadyEnrolled: knownIds.size - created.length,
      notMembers: [
        ...ids.filter((i) => !knownIds.has(i)),
        ...emails.filter((e) => !knownEmails.has(e)),
      ],
    };
  }

  /** Removes access to the course. Lesson progress and certificates are kept, so enrolling again resumes. */
  async unenroll(user: AuthUser, courseId: string, userId: string) {
    const { count } = await this.prisma.enrollment.deleteMany({
      where: { courseId, userId, course: { workspaceId: user.workspaceId } },
    });
    if (!count) throw new NotFoundException('Enrollment not found');
    return { success: true };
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
    return envelope(
      items.map((e) => ({
        ...e,
        course: { ...e.course, slug: courseSlug(e.course) },
      })),
      total,
      page,
      pageSize,
    );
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
        slug: courseSlug(course),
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
      media: await lessonMedia(this.storage, lesson.media),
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
      await lockEnrollment(tx, user.id, courseId);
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
      await lockEnrollment(tx, user.id, courseId);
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
      await lockEnrollment(tx, user.id, courseId);
      // Until it is graded a new submission replaces the previous one, so there is one thing to grade.
      const open = await tx.submission.findFirst({
        where: { userId: user.id, assignmentId, grade: null },
        orderBy: { submittedAt: 'desc' },
        select: { id: true },
      });
      const submission = open
        ? await tx.submission.update({
            where: { id: open.id },
            data: { content, submittedAt: new Date() },
          })
        : await tx.submission.create({
            data: { userId: user.id, assignmentId, content },
          });
      await this.events.record(tx, {
        type: 'submission.created',
        workspaceId: user.workspaceId,
        userId: user.id,
        courseId,
        submissionId: submission.id,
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
      link: `/grading?courseId=${courseId}`,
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

  /** Submissions across the workspace, oldest ungraded work first. */
  async submissions(user: AuthUser, q: SubmissionsQueryDto) {
    const where: Prisma.SubmissionWhereInput = {
      assignment: {
        lesson: {
          module: {
            course: {
              workspaceId: user.workspaceId,
              ...(q.courseId ? { id: q.courseId } : {}),
            },
          },
        },
      },
      ...(q.status === 'ungraded' ? { grade: null } : {}),
      ...(q.status === 'graded' ? { grade: { not: null } } : {}),
    };
    const { page, pageSize, skip, take } = pageArgs(q);
    const [rows, total] = await Promise.all([
      this.prisma.submission.findMany({
        where,
        skip,
        take,
        orderBy: [
          { submittedAt: q.status === 'ungraded' ? 'asc' : 'desc' },
          { id: 'asc' },
        ],
        include: {
          user: { select: { id: true, name: true, email: true } },
          gradedBy: { select: { id: true, name: true } },
          assignment: {
            select: {
              id: true,
              prompt: true,
              dueDate: true,
              lesson: {
                select: {
                  id: true,
                  title: true,
                  module: {
                    select: { course: { select: { id: true, title: true } } },
                  },
                },
              },
            },
          },
        },
      }),
      this.prisma.submission.count({ where }),
    ]);
    const items = rows.map(({ assignment, ...s }) => ({
      ...s,
      gradedById: undefined, // internal id, left out of the JSON
      late: assignment.dueDate !== null && s.submittedAt > assignment.dueDate,
      assignment: {
        id: assignment.id,
        prompt: assignment.prompt,
        dueDate: assignment.dueDate,
      },
      lesson: { id: assignment.lesson.id, title: assignment.lesson.title },
      course: assignment.lesson.module.course,
    }));
    return envelope(items, total, page, pageSize);
  }

  async grade(user: AuthUser, submissionId: string, dto: GradeSubmissionDto) {
    const sub = await this.prisma.submission.findFirst({
      where: {
        id: submissionId,
        assignment: {
          lesson: { module: { course: { workspaceId: user.workspaceId } } },
        },
      },
      select: {
        id: true,
        userId: true,
        assignment: {
          select: {
            lesson: { select: { module: { select: { courseId: true } } } },
          },
        },
      },
    });
    if (!sub) throw new NotFoundException('Submission not found');
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.submission.update({
        where: { id: submissionId },
        data: {
          grade: dto.grade,
          feedback:
            dto.feedback === undefined ? undefined : dto.feedback || null,
          gradedAt: new Date(),
          gradedById: user.id,
        },
      });
      await this.events.record(tx, {
        type: 'submission.graded',
        workspaceId: user.workspaceId,
        userId: sub.userId,
        courseId: sub.assignment.lesson.module.courseId,
        submissionId,
      });
      return updated;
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
        workspace: { select: { name: true, branding: true } },
      },
    });
    if (!c) throw new NotFoundException('Certificate not found');
    const { workspace, ...certificate } = c;
    return {
      ...certificate,
      organization: {
        name: workspace.name,
        branding: parseBranding(workspace.branding),
      },
    };
  }

  /**
   * Finishes a course whose lessons are all done but which is not completed yet (the last open lesson was
   * removed by its author), and returns the certificate. Idempotent.
   */
  async claimCertificate(user: AuthUser, courseId: string) {
    const course = await this.publishedCourse(user, courseId);
    if (!(await this.findEnrollment(user, courseId)))
      throw new NotFoundException('You are not enrolled in this course');
    const result = await this.prisma.$transaction(async (tx) => {
      await lockEnrollment(tx, user.id, courseId);
      const enrollment = await tx.enrollment.findUniqueOrThrow({
        where: { userId_courseId: { userId: user.id, courseId } },
      });
      if (enrollment.completedAt)
        return {
          justCompleted: false,
          certificate: await this.issueCertificate(
            tx,
            user.id,
            courseId,
            false,
          ),
        };
      return this.recalc(tx, user.id, courseId);
    });
    if (!result.certificate)
      throw new BadRequestException('Complete the course first');
    await this.afterCompletion(user, course, result);
    return result.certificate;
  }
}
