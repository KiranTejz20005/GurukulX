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
  correctAnswer?: string;
  points?: number;
}

export interface Quiz {
  id?: string;
  questions: string | QuizQuestion[];
  passingScore: number;
}

export interface Lesson {
  id: string;
  moduleId: string;
  title: string;
  type: LessonType;
  content?: string | null;
  videoUrl?: string | null;
  order: number;
  isPublished?: boolean;
  isPreview?: boolean;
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
  courses?: Array<{ courseId: string; order?: number; course?: Course }>;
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
  content?: string;
  videoUrl?: string;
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
  enrollment?: { progress?: number } | null;
  modules?: OutlineModuleRow[];
  resume?: { nextLesson?: { id: string } | null } | null;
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
