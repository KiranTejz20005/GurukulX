export interface Page<T> {
  items: T[];
  total?: number;
  page?: number;
  pageSize?: number;
}

export type RoleName = 'ADMIN' | 'INSTRUCTOR' | 'STUDENT';
export type LessonType = 'TEXT' | 'VIDEO' | 'QUIZ' | 'ASSIGNMENT';

export interface QuizQuestion {
  id: string;
  text: string;
  options?: string[];
  /** an array means the learner must pick every listed option (multi-select) */
  correctAnswer?: string | string[];
  points?: number;
}

export interface Quiz {
  id?: string;
  questions: string | QuizQuestion[];
  passingScore: number;
}

/** A media library file attached to a lesson. `url` is a temporary link and only present for learners. */
export interface LessonMedia {
  id: string;
  filename: string;
  mimeType: string;
  size?: number;
  url?: string | null;
}

export interface Lesson {
  id: string;
  moduleId: string;
  title: string;
  type: LessonType;
  content?: string | null;
  videoUrl?: string | null;
  order: number;
  /** goes up with every content change; send it back when saving */
  revision?: number;
  isPublished?: boolean;
  isPreview?: boolean;
  mediaId?: string | null;
  media?: LessonMedia | null;
  quiz?: Quiz | null;
  assignment?: { id: string; prompt: string; dueDate?: string | null } | null;
  completed?: boolean;
}

export interface Module {
  id: string;
  courseId: string;
  title: string;
  order: number;
  lessons?: Lesson[];
}

export interface Course {
  id: string;
  slug?: string;
  title: string;
  description?: string | null;
  type?: 'SELF_PACED' | 'LIVE_CLASS' | 'COMPLIANCE';
  published: boolean;
  thumbnail?: string | null;
  createdAt?: string;
  modules?: Module[];
  tags?: Array<{ tag?: Tag; tagId?: string }>;
  _count?: Record<string, number>;
  enrolled?: boolean;
  progress?: number;
}

export interface ForumPost {
  id: string;
  content: string;
  createdAt: string;
  userId: string;
  parentId?: string | null;
  replies?: ForumPost[];
  user?: { id?: string; name?: string | null; email?: string };
}

export interface Forum {
  id: string;
  title: string;
  description?: string | null;
  posts?: ForumPost[];
  _count?: { posts?: number };
}

export interface Program {
  id: string;
  title: string;
  description?: string | null;
  published?: boolean;
  /** `enrolled`, `progress` and `completed` always describe the signed-in person. */
  courses?: Array<{
    courseId: string;
    order?: number;
    course?: Course;
    enrolled?: boolean;
    progress?: number;
    completed?: boolean;
  }>;
  enrolled?: boolean;
  enrolledAt?: string | null;
  progress?: number;
  completed?: boolean;
  learnerCount?: number;
}

export interface Tag {
  id: string;
  name: string;
  color?: string | null;
  description?: string | null;
  groupId?: string | null;
}

export interface TagGroup {
  id: string;
  name: string;
  description?: string | null;
  selectionMode?: string;
  tags?: Tag[];
}

export interface AudienceMember {
  id: string;
  role: RoleName;
  joinedAt?: string;
  user: { id: string; name?: string | null; email: string; createdAt?: string; courseCount?: number };
}

export interface Invite {
  id: string;
  email: string;
  role: RoleName;
  status: 'PENDING' | 'ACCEPTED' | 'REVOKED' | 'EXPIRED';
  expiresAt?: string;
  createdAt?: string;
}

export interface InviteResult {
  invite: Invite;
  /** false when the invite exists but the email could not be delivered. */
  emailSent: boolean;
  emailError?: string;
}

export interface MediaItem {
  id: string;
  filename: string;
  mimeType: string;
  size: number;
  url?: string | null;
  downloadUrl?: string | null;
  status?: string;
  createdAt?: string;
}

export interface Widget {
  id: string;
  name: string;
  theme: string;
  layout: string;
  primaryColor: string;
  courses?: Array<{ courseId: string; course?: Course }>;
  courseIds?: string[];
}

export interface ApiKeyRecord {
  id: string;
  name: string;
  keyPrefix: string;
  scopes?: string[];
  expiresAt?: string | null;
  createdAt: string;
  lastUsedAt?: string | null;
  revokedAt?: string | null;
}

export interface ApiKeyCreated extends ApiKeyRecord {
  /** Full secret; returned exactly once at creation. */
  key: string;
}

export interface Branding {
  displayName?: string;
  tagline?: string;
  primaryColor?: string;
  secondaryColor?: string;
  logoUrl?: string;
  faviconUrl?: string;
  fontFamily?: string;
}

export interface CurrentWorkspace {
  id?: string;
  name: string;
  slug: string;
  customDomain?: string | null;
  branding?: Branding | null;
}

export interface PublicOrg {
  name: string;
  slug: string;
  branding: Branding | null;
  courseCount: number;
}

export interface OutlineLessonRow {
  id: string;
  title: string;
  type: string;
  order: number;
  isPreview?: boolean;
  content?: string | null;
  videoUrl?: string | null;
  media?: LessonMedia | null;
  completed?: boolean;
}

export interface OutlineModuleRow {
  id: string;
  title: string;
  order: number;
  lessons: OutlineLessonRow[];
}

/** `GET /public/workspaces/:slug/courses/:idOrSlug` */
export interface PublicCourseDetail {
  id: string;
  slug?: string;
  title: string;
  description?: string | null;
  type?: string;
  thumbnail?: string | null;
  instructor?: { name?: string | null } | null;
  modules: OutlineModuleRow[];
}

/** `GET /enrollments/me/:courseId` */
export interface MyCourseDetail {
  enrollment?: { progress?: number; completedAt?: string | null } | null;
  modules?: OutlineModuleRow[];
  /** the first lesson that is not completed yet */
  resume?: { id: string; title: string; type: string; moduleId: string } | null;
}

export interface DashStats {
  numberOfCourses?: number;
  totalStudents?: number;
  certificatesIssued?: number;
  topCourses?: Array<{ id: string; title: string; enrollments: number }>;
}

export interface LoginActivityDay {
  day: string;
  count: number;
  percentage: number;
}

export interface RecentCertification {
  id: string;
  certificateNumber: string;
  issuedAt: string;
  user: { name?: string; email: string };
  course: { title: string };
}

export interface StorageStats {
  totalBytes?: number;
  limitBytes?: number;
}

export interface SetupProgress {
  steps?: Array<{ id: string; completed: boolean }>;
  completedCount?: number;
  totalCount?: number;
  percentage?: number;
}

export interface LandingStatsResponse {
  totals?: Record<string, number>;
  sparkline?: unknown[];
}

export interface CourseFunnelResponse {
  steps?: unknown[];
}

export interface StatsAnalytics {
  summary?: { totalLearners?: number };
}

export interface WidgetEmbed {
  name?: string;
  organization?: string;
  organizationSlug?: string;
  theme?: string;
  layout?: string;
  primaryColor?: string;
  courses?: Array<{ id: string; slug?: string; title: string; description?: string | null; thumbnail?: string | null }>;
}

export interface CoursePerson {
  id?: string;
  userId?: string;
  progress?: number;
  enrolledAt?: string;
  completedAt?: string | null;
  user?: { id?: string; name?: string | null; email?: string };
  name?: string | null;
  email?: string;
}

export interface Account {
  id: string;
  email: string;
  name: string | null;
  image?: string | null;
  emailVerified: boolean;
  emailNotifications: boolean;
  createdAt: string;
}

/** One signed-in browser or device. */
export interface AccountSession {
  id: string;
  userAgent: string | null;
  signedInAt: string;
  lastActiveAt: string;
  current: boolean;
}

export type SubmissionStatus = 'ungraded' | 'graded' | 'all';

/** Row of the staff grading queue. */
export interface SubmissionRow {
  id: string;
  content: string;
  grade: number | null;
  feedback: string | null;
  submittedAt: string;
  gradedAt: string | null;
  gradedBy: { id: string; name: string | null } | null;
  user: { id: string; name: string | null; email: string };
  late: boolean;
  assignment: { id: string; prompt: string; dueDate: string | null };
  lesson: { id: string; title: string };
  course: { id: string; title: string };
}

export type CertificateStatus = 'ACTIVE' | 'EXPIRED' | 'REVOKED' | (string & {});

export interface Certificate {
  id: string;
  certificateNumber: string;
  issuedAt: string;
  expiresAt: string | null;
  status: CertificateStatus;
  course: { id: string; title: string };
}

/** `GET /enrollments/certificates/:idOrNumber`: the owner's own, or any in the workspace for staff. */
export interface CertificateDetail extends Certificate {
  user: { id: string; name: string | null };
  organization: { name: string; branding: Branding | null };
}

/** Public verification result; never contains an email address. */
export interface CertificateCheck {
  valid: boolean;
  certificateNumber: string;
  status: CertificateStatus;
  recipientName: string | null;
  courseTitle: string;
  organization: string;
  issuedAt: string;
  expiresAt: string | null;
}

export interface MyEnrollment {
  id: string;
  courseId: string;
  progress: number;
  enrolledAt: string;
  completedAt: string | null;
  course: Course;
}

export interface BulkEnrollResult {
  enrolled: number;
  alreadyEnrolled: number;
  /** ids or emails that do not belong to this workspace */
  notMembers: string[];
}

export interface BulkInviteResult {
  queued: number;
  alreadyMembers: string[];
}

export interface NotificationItem {
  id: string;
  workspaceId: string;
  /** null for notifications shared by the workspace's staff */
  userId: string | null;
  type: string;
  title: string;
  message: string;
  read: boolean;
  link?: string | null;
  actorName?: string | null;
  actorEmail?: string | null;
  metadata?: Record<string, unknown> | null;
  createdAt: string;
}

export interface NotificationPage extends Page<NotificationItem> {
  unreadCount: number;
}

/** Mirrors WEBHOOK_EVENTS in the API. */
export const WEBHOOK_EVENTS = [
  { id: 'member.joined', label: 'A member joins the workspace' },
  { id: 'enrollment.created', label: 'A learner enrolls in a course' },
  { id: 'course.published', label: 'A course is published' },
  { id: 'course.completed', label: 'A learner completes a course' },
  { id: 'submission.created', label: 'An assignment is submitted' },
  { id: 'submission.graded', label: 'An assignment is graded' },
] as const;
export type WebhookEventId = (typeof WEBHOOK_EVENTS)[number]['id'];

export type DeliveryStatus = 'PENDING' | 'SUCCESS' | 'FAILED';

export interface WebhookRecord {
  id: string;
  url: string;
  description: string | null;
  events: WebhookEventId[];
  active: boolean;
  createdAt: string;
  updatedAt: string;
  lastDelivery?: { status: DeliveryStatus; createdAt: string } | null;
}

/** Creation and secret rotation are the only responses that contain the signing secret. */
export interface WebhookWithSecret extends WebhookRecord {
  secret: string;
}

export interface WebhookDelivery {
  id: string;
  eventId: string;
  eventType: string;
  payload: string;
  status: DeliveryStatus;
  attempts: number;
  responseStatus: number | null;
  error: string | null;
  createdAt: string;
  lastAttemptAt: string | null;
  deliveredAt: string | null;
}

/** Mirrors SCOPE_RESOURCES in the API: each gives `<id>:read` and `<id>:write`; write includes read. */
export const API_SCOPE_RESOURCES = [
  { id: 'courses', label: 'Courses, programs and tags' },
  { id: 'enrollments', label: 'Enrollments and grading' },
  { id: 'audience', label: 'Members and invitations' },
  { id: 'media', label: 'Media library' },
  { id: 'community', label: 'Community forums' },
  { id: 'analytics', label: 'Analytics and compliance' },
  { id: 'widgets', label: 'Widgets' },
  { id: 'workspace', label: 'Workspace and notifications' },
] as const;
