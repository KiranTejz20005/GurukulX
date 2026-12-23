/** Things that happened, recorded in the same transaction as the change itself. */
export type DomainEvent =
  | {
      type: 'enrollment.created';
      workspaceId: string;
      userId: string;
      courseId: string;
      /** set when staff enrolled the learner, who should then be told about it */
      byUserId?: string;
    }
  | {
      type: 'course.completed';
      workspaceId: string;
      userId: string;
      courseId: string;
      certificateId: string;
    }
  | {
      type: 'submission.created' | 'submission.graded';
      workspaceId: string;
      userId: string;
      courseId: string;
      submissionId: string;
    }
  | { type: 'member.joined'; workspaceId: string; userId: string }
  | { type: 'course.published'; workspaceId: string; courseId: string }
  | {
      type: 'forum.replied';
      workspaceId: string;
      /** author of the post that was answered */
      userId: string;
      byUserId: string;
      forumId: string;
    };

export type DomainEventType = DomainEvent['type'];

/** Events a workspace can subscribe a webhook to. */
export const WEBHOOK_EVENTS = [
  'member.joined',
  'enrollment.created',
  'course.published',
  'course.completed',
  'submission.created',
  'submission.graded',
] as const satisfies readonly DomainEventType[];
export type WebhookEvent = (typeof WEBHOOK_EVENTS)[number];
