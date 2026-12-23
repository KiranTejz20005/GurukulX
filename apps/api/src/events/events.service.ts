import { Injectable, OnModuleInit } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { JobsService, Tx } from '../jobs/jobs.service';
import { webUrl } from '../config/env';
import { DomainEvent, WEBHOOK_EVENTS } from './events.types';

const utcDay = (d = new Date()) => d.toISOString().slice(0, 10);

/**
 * Turns one business fact into its consequences: analytics counters, learner notifications, learner email
 * and webhook deliveries. Services only call `record` inside their transaction.
 */
@Injectable()
export class EventsService implements OnModuleInit {
  constructor(private readonly jobs: JobsService) {}

  onModuleInit() {
    this.jobs.register('event', {
      atomic: (tx, e: DomainEvent, job) =>
        this.handle(tx, e, job.id, job.createdAt),
    });
  }

  record(tx: Tx, event: DomainEvent) {
    return this.jobs.enqueue('event', { ...event }, { tx });
  }

  private async handle(tx: Tx, e: DomainEvent, eventId: string, at: Date) {
    const [workspace, course, user] = await Promise.all([
      tx.workspace.findUnique({
        where: { id: e.workspaceId },
        select: { id: true, name: true, slug: true },
      }),
      'courseId' in e
        ? tx.course.findUnique({
            where: { id: e.courseId },
            select: { id: true, title: true, slug: true },
          })
        : null,
      'userId' in e
        ? tx.user.findUnique({
            where: { id: e.userId },
            select: {
              id: true,
              name: true,
              email: true,
              emailNotifications: true,
            },
          })
        : null,
    ]);
    // The subject may have been deleted since; then there is nobody and nothing left to tell.
    if (!workspace || ('courseId' in e && !course) || ('userId' in e && !user))
      return;

    if (
      course &&
      (e.type === 'enrollment.created' || e.type === 'course.completed')
    )
      await this.count(tx, workspace.id, course.id, e, at);

    const courseUrl = course
      ? `/${workspace.slug}/course/${course.slug ?? course.id}`
      : '';
    const data: Record<string, unknown> = {
      ...(user
        ? { user: { id: user.id, name: user.name, email: user.email } }
        : {}),
      ...(course ? { course: { id: course.id, title: course.title } } : {}),
    };

    if (e.type === 'enrollment.created' && e.byUserId && course && user)
      await this.tell(tx, user, workspace, {
        type: 'ENROLLMENT',
        title: 'You have been enrolled in a course',
        message: `You now have access to "${course.title}" in ${workspace.name}.`,
        link: courseUrl,
        cta: 'Start learning',
      });

    if (e.type === 'course.completed' && course && user) {
      const cert = await tx.certificate.findUnique({
        where: { id: e.certificateId },
      });
      if (cert) {
        data.certificate = {
          number: cert.certificateNumber,
          issuedAt: cert.issuedAt,
          expiresAt: cert.expiresAt,
          verifyUrl: `${webUrl()}/verify/${cert.certificateNumber}`,
        };
        await this.tell(tx, user, workspace, {
          type: 'CERTIFICATE',
          title: 'Course completed',
          message: `Congratulations! You completed "${course.title}" and earned a certificate.`,
          link: `/certificates/${cert.certificateNumber}`,
          cta: 'View certificate',
        });
      }
    }

    if (e.type === 'submission.created' || e.type === 'submission.graded') {
      const s = await tx.submission.findUnique({
        where: { id: e.submissionId },
        include: {
          assignment: {
            include: { lesson: { select: { id: true, title: true } } },
          },
        },
      });
      if (!s) return;
      data.submission = {
        id: s.id,
        lessonTitle: s.assignment.lesson.title,
        submittedAt: s.submittedAt,
        grade: s.grade,
        feedback: s.feedback,
      };
      if (e.type === 'submission.graded' && course && user)
        await this.tell(tx, user, workspace, {
          type: 'GRADE',
          title: 'Your assignment was graded',
          message: `"${s.assignment.lesson.title}" in "${course.title}" was graded ${s.grade ?? '-'}/100.`,
          link: `${courseUrl}/lesson/${s.assignment.lesson.id}`,
          cta: 'See your grade',
        });
    }

    if (e.type === 'forum.replied' && user) {
      const author = await tx.user.findUnique({
        where: { id: e.byUserId },
        select: { name: true },
      });
      await this.notify(tx, user.id, workspace.id, {
        type: 'FORUM_POST',
        title: 'New reply to your post',
        message: `${author?.name ?? 'A member'} replied to your discussion.`,
        link: `/community/${e.forumId}`,
      });
    }

    await this.fanOut(tx, workspace, e, eventId, at, data);
  }

  private async count(
    tx: Tx,
    workspaceId: string,
    courseId: string,
    e: DomainEvent,
    at: Date,
  ) {
    const date = utcDay(at);
    const enrolled = e.type === 'enrollment.created' ? 1 : 0;
    const completed = 1 - enrolled;
    const add = {
      enrollments: { increment: enrolled },
      completions: { increment: completed },
    };
    const first = { enrollments: enrolled, completions: completed };
    await tx.analyticsPageEvent.create({
      data: {
        workspaceId,
        courseId,
        userId: 'userId' in e ? e.userId : undefined,
        eventType: enrolled ? 'enrollment_completed' : 'course_completed',
        createdAt: at,
      },
    });
    await tx.analyticsOrgDaily.upsert({
      where: { workspaceId_date: { workspaceId, date } },
      create: { workspaceId, date, ...first },
      update: add,
    });
    await tx.analyticsCourseDaily.upsert({
      where: { courseId_date: { courseId, date } },
      create: { workspaceId, courseId, date, ...first },
      update: add,
    });
  }

  private notify(
    tx: Tx,
    userId: string,
    workspaceId: string,
    n: { type: string; title: string; message: string; link: string },
  ) {
    return tx.notification.create({
      data: {
        userId,
        workspaceId,
        type: n.type,
        title: n.title,
        message: n.message.slice(0, 2000),
        link: n.link,
      },
    });
  }

  /** In-app notification plus, unless the person opted out, an email. */
  private async tell(
    tx: Tx,
    user: { id: string; name: string | null; emailNotifications: boolean },
    workspace: { id: string; name: string },
    n: {
      type: string;
      title: string;
      message: string;
      link: string;
      cta: string;
    },
  ) {
    await this.notify(tx, user.id, workspace.id, n);
    if (user.emailNotifications)
      await this.jobs.enqueue(
        'mail.learner',
        {
          userId: user.id,
          workspaceName: workspace.name,
          title: n.title,
          message: n.message,
          link: n.link,
          cta: n.cta,
        },
        { tx },
      );
  }

  private async fanOut(
    tx: Tx,
    workspace: { id: string; name: string; slug: string },
    e: DomainEvent,
    eventId: string,
    at: Date,
    data: Record<string, unknown>,
  ) {
    if (!(WEBHOOK_EVENTS as readonly string[]).includes(e.type)) return;
    const hooks = await tx.webhook.findMany({
      where: {
        workspaceId: workspace.id,
        active: true,
        events: { has: e.type },
      },
      select: { id: true },
    });
    const payload = JSON.stringify({
      id: eventId,
      type: e.type,
      createdAt: at,
      workspace,
      data,
    });
    for (const h of hooks) {
      const id = randomUUID();
      await tx.webhookDelivery.create({
        data: { id, webhookId: h.id, eventId, eventType: e.type, payload },
      });
      await this.jobs.enqueue('webhook.deliver', { deliveryId: id }, { tx });
    }
  }
}
