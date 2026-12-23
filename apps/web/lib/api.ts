import { apiClient } from './http';
import type { Outcome, PlayerLesson } from '@/components/learn/LessonPlayer';
import type {
  ApiKeyCreated,
  ApiKeyRecord,
  AudienceMember,
  Course,
  Forum,
  Invite,
  InviteResult,
  Lesson,
  MediaItem,
  Module,
  Page,
  Program,
  Tag,
  TagGroup,
  Widget,
  CoursePerson,
  CourseFunnelResponse,
  CurrentWorkspace,
  DashStats,
  LandingStatsResponse,
  LoginActivityDay,
  MyCourseDetail,
  PublicCourseDetail,
  PublicOrg,
  RecentCertification,
  SetupProgress,
  StatsAnalytics,
  StorageStats,
  WidgetEmbed,
  Account,
  AccountSession,
  BulkEnrollResult,
  BulkInviteResult,
  Certificate,
  CertificateCheck,
  CertificateDetail,
  MyEnrollment,
  NotificationPage,
  SubmissionRow,
  SubmissionStatus,
  WebhookDelivery,
  WebhookEventId,
  WebhookRecord,
  WebhookWithSecret,
} from './api-types';

export { apiClient };
export { API_URL } from './config';
export * from './api-types';

type Json = Record<string, unknown>;
const data = <T = unknown>(p: Promise<{ data: T }>): Promise<T> => p.then((r) => r.data);

/** List endpoints may answer with a bare array or `{ items, total, page, pageSize }`. */
export function toItems<T>(res: T[] | Page<T> | null | undefined): T[] {
  if (!res) return [];
  return Array.isArray(res) ? res : (res.items ?? []);
}

const qs = (params: Record<string, string | number | boolean | undefined | null>) => {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') sp.set(k, String(v));
  }
  const s = sp.toString();
  return s ? `?${s}` : '';
};

const MAX_PAGES = 50;

/**
 * Every row of a list whose first page (100 rows) is the endpoint's default. For lists that fill pickers and are
 * searched in the browser, where a missing row would look like it does not exist. The total comes from the body or
 * the `X-Total-Count` header; when it is missing, one page is all there is to read.
 */
async function allPages<T>(path: string, params: Record<string, string | undefined> = {}): Promise<Page<T>> {
  const first = await apiClient.get<T[] | Page<T>>(`${path}${qs(params)}`);
  const items = [...toItems(first.data)];
  const header: unknown = first.headers?.['x-total-count'];
  const total = Array.isArray(first.data) ? Number(header ?? items.length) : (first.data?.total ?? items.length);
  const size = items.length;
  if (size === 0 || !(total > size)) return { items, total: items.length };
  const pages = Math.min(Math.ceil(total / size), MAX_PAGES);
  for (let page = 2; page <= pages; page++) {
    const next = toItems((await apiClient.get<T[] | Page<T>>(`${path}${qs({ ...params, page, pageSize: size })}`)).data);
    if (next.length === 0) break;
    items.push(...next);
  }
  // Rows move between pages when something is added meanwhile, so the same one can arrive twice.
  const byId = new Map(items.map((i) => [(i as { id: string }).id, i]));
  return { items: [...byId.values()], total };
}

export const api = {
  courses: {
    getAll: () => allPages<Course>('/courses'),
    getOne: (id: string) => data<Course>(apiClient.get(`/courses/${id}`)),
    create: (body: { title: string; description?: string; type?: string }) =>
      data<Course>(apiClient.post('/courses', body)),
    update: (id: string, body: Json) => data<Course>(apiClient.patch(`/courses/${id}`, body)),
    delete: (id: string) => data(apiClient.delete(`/courses/${id}`)),
    setPublished: (id: string, published: boolean) =>
      data<Course>(apiClient.post(`/courses/${id}/${published ? 'publish' : 'unpublish'}`)),
    /** Learner: enroll the signed-in user (idempotent). */
    enroll: (id: string) => data<unknown>(apiClient.post(`/courses/${id}/enroll`)),
    /** Staff: enrolled learners of a course with progress (`user{id,name,email}`). */
    getPeople: (id: string, page = 1) =>
      data<Page<CoursePerson>>(apiClient.get(`/enrollments/courses/${id}/roster${qs({ page, pageSize: 100 })}`)),
    /** Staff: enroll existing members by id or email. At most 200 of each per request. */
    enrollMany: (id: string, body: { userIds?: string[]; emails?: string[] }) =>
      data<BulkEnrollResult>(apiClient.post(`/enrollments/courses/${id}/bulk`, body)),
    unenroll: (id: string, userId: string) => data(apiClient.delete(`/enrollments/courses/${id}/roster/${userId}`)),
  },
  modules: {
    create: (courseId: string, body: { title: string }) =>
      data<Module>(apiClient.post(`/courses/${courseId}/modules`, body)),
    getAll: (courseId: string) => data<Module[]>(apiClient.get(`/courses/${courseId}/modules`)),
    update: (courseId: string, moduleId: string, body: Json) =>
      data<Module>(apiClient.patch(`/courses/${courseId}/modules/${moduleId}`, body)),
    reorder: (courseId: string, moduleId: string, order: number) =>
      data(apiClient.patch(`/courses/${courseId}/modules/${moduleId}/reorder`, { order })),
    /** Bulk reorder: every module id of the course, in the new order. */
    reorderAll: (courseId: string, moduleIds: string[]) =>
      data<Module[]>(apiClient.put(`/courses/${courseId}/modules/reorder`, { moduleIds })),
    delete: (courseId: string, moduleId: string) =>
      data(apiClient.delete(`/courses/${courseId}/modules/${moduleId}`)),
  },
  lessons: {
    create: (moduleId: string, body: { title: string; type?: string; content?: string; videoUrl?: string; mediaId?: string }) =>
      data<Lesson>(apiClient.post(`/modules/${moduleId}/lessons`, body)),
    getAll: (moduleId: string) => data<Lesson[]>(apiClient.get(`/modules/${moduleId}/lessons`)),
    getOne: (moduleId: string, lessonId: string) =>
      data<Lesson>(apiClient.get(`/modules/${moduleId}/lessons/${lessonId}`)),
    update: (moduleId: string, lessonId: string, body: Json) =>
      data<Lesson>(apiClient.patch(`/modules/${moduleId}/lessons/${lessonId}`, body)),
    /** Bulk reorder: every lesson id of the module in the new order. */
    reorderAll: (moduleId: string, lessonIds: string[]) =>
      data<Lesson[]>(apiClient.put(`/modules/${moduleId}/lessons/reorder`, { lessonIds })),
    delete: (moduleId: string, lessonId: string) =>
      data(apiClient.delete(`/modules/${moduleId}/lessons/${lessonId}`)),
    saveQuiz: (moduleId: string, lessonId: string, quiz: { questions: unknown[]; passingScore: number }) =>
      data<unknown>(apiClient.put(`/modules/${moduleId}/lessons/${lessonId}/quiz`, quiz)),
    /** Leaving `dueDate` out keeps the current one; `null` removes it. */
    saveAssignment: (moduleId: string, lessonId: string, body: { prompt: string; dueDate?: string | null }) =>
      data<unknown>(apiClient.put(`/modules/${moduleId}/lessons/${lessonId}/assignment`, body)),
  },
  forums: {
    getAll: () => allPages<Forum>('/forums'),
    getOne: (id: string, page = 1, pageSize = 50) =>
      data<Forum & { postsTotal?: number }>(apiClient.get(`/forums/${id}${qs({ page, pageSize })}`)),
    create: (body: { title: string; description?: string }) => data<Forum>(apiClient.post('/forums', body)),
    delete: (id: string) => data(apiClient.delete(`/forums/${id}`)),
    createPost: (forumId: string, content: string, parentId?: string) =>
      data(apiClient.post(`/forums/${forumId}/posts`, { content, ...(parentId ? { parentId } : {}) })),
    deletePost: (id: string) => data(apiClient.delete(`/forums/posts/${id}`)),
  },
  programs: {
    getAll: () => allPages<Program>('/programs'),
    getOne: (id: string) => data<Program>(apiClient.get(`/programs/${id}`)),
    create: (body: { title: string; description?: string; published?: boolean; courseIds?: string[] }) =>
      data<Program>(apiClient.post('/programs', body)),
    update: (id: string, body: Json) => data<Program>(apiClient.patch(`/programs/${id}`, body)),
    delete: (id: string) => data(apiClient.delete(`/programs/${id}`)),
    /** Joins the program and all its published courses. Idempotent; also picks up courses added later. */
    enroll: (id: string) => data<Program>(apiClient.post(`/programs/${id}/enroll`)),
    /** Leaves the program; course enrollments stay. */
    leave: (id: string) => data(apiClient.delete(`/programs/${id}/enroll`)),
  },
  analytics: {
    getLandingStats: (days = 30) => data<LandingStatsResponse>(apiClient.get(`/analytics/landing-stats${qs({ days })}`)),
    getCourseFunnel: (days = 30, courseId?: string) =>
      data<CourseFunnelResponse>(apiClient.get(`/analytics/course-funnel${qs({ days, courseId })}`)),
    getCountryBreakdown: (days = 30) => data<unknown>(apiClient.get(`/analytics/country-breakdown${qs({ days })}`)),
    getTopCourses: (days = 30) => data<unknown>(apiClient.get(`/analytics/top-courses${qs({ days })}`)),
    getPopularTypes: (days = 30) => data<unknown>(apiClient.get(`/analytics/popular-types${qs({ days })}`)),
    track: (workspaceSlug: string, events: Array<{ eventType: string; courseId?: string }>) =>
      data(apiClient.post('/analytics/track', { workspaceSlug, events })),
  },
  compliance: {
    getOverview: () => data<unknown>(apiClient.get('/compliance/overview')),
    getCourses: () => data<unknown>(apiClient.get('/compliance/courses')),
    getLearners: (courseId?: string) => data<unknown>(apiClient.get(`/compliance/learners${qs({ courseId })}`)),
    createCourse: (body: { title: string; description?: string; validityMonths?: number; gracePeriodDays?: number }) =>
      data<unknown>(apiClient.post('/compliance/create-course', body)),
    waive: (courseId: string, userId: string) => data(apiClient.post('/compliance/waive', { courseId, userId })),
    reset: (courseId: string, userId: string) => data(apiClient.post('/compliance/reset', { courseId, userId })),
  },
  dash: {
    getStats: () => data<DashStats>(apiClient.get('/dash/stats')),
    getRecentCertifications: () => data<RecentCertification[]>(apiClient.get('/dash/recent-certifications')),
    getLoginActivity: () => data<LoginActivityDay[]>(apiClient.get('/dash/login-activity')),
  },
  audience: {
    getMembers: (search?: string, role?: string, page = 1, pageSize = 100) =>
      data<Page<AudienceMember>>(apiClient.get(`/audience/members${qs({ search, role, page: page > 1 ? page : undefined, pageSize })}`)),
    inviteMember: (email: string, role: string) =>
      data<InviteResult>(apiClient.post('/audience/invite', { email, role })),
    /** Queues up to 200 invitations; `courseIds` are enrolled as soon as an invitation is accepted. */
    inviteMany: (body: { emails: string[]; role?: string; courseIds?: string[] }) =>
      data<BulkInviteResult>(apiClient.post('/audience/invite/bulk', body)),
    resendInvite: (id: string) => data<InviteResult>(apiClient.post(`/audience/invites/${id}/resend`)),
    getPendingInvites: (page = 1, pageSize = 100) =>
      data<Page<Invite>>(apiClient.get(`/audience/invites${qs({ page: page > 1 ? page : undefined, pageSize })}`)),
    revokeInvite: (id: string) => data(apiClient.delete(`/audience/invites/${id}`)),
    removeMember: (userId: string) => data(apiClient.delete(`/audience/members/${userId}`)),
    updateMemberRole: (userId: string, role: string) =>
      data(apiClient.patch(`/audience/members/${userId}/role`, { role })),
    resetStudentProgress: (courseId: string, userId: string) =>
      data(apiClient.post('/audience/reset-progress', { courseId, userId })),
  },
  tags: {
    getGroups: () => allPages<TagGroup>('/tags/groups'),
    createGroup: (body: { name: string; description?: string; selectionMode?: string }) =>
      data<TagGroup>(apiClient.post('/tags/groups', body)),
    updateGroup: (id: string, body: { name?: string; description?: string; selectionMode?: string }) =>
      data<TagGroup>(apiClient.put(`/tags/groups/${id}`, body)),
    deleteGroup: (id: string) => data(apiClient.delete(`/tags/groups/${id}`)),
    getTags: (groupId?: string) => allPages<Tag>('/tags', { groupId }),
    createTag: (body: { name: string; color?: string; description?: string; groupId?: string }) =>
      data<Tag>(apiClient.post('/tags', body)),
    updateTag: (id: string, body: { name?: string; color?: string; description?: string; groupId?: string | null }) =>
      data<Tag>(apiClient.put(`/tags/${id}`, body)),
    deleteTag: (id: string) => data(apiClient.delete(`/tags/${id}`)),
    assignTag: (courseId: string, tagId: string) => data(apiClient.post(`/tags/courses/${courseId}/tags/${tagId}`)),
    removeTag: (courseId: string, tagId: string) => data(apiClient.delete(`/tags/courses/${courseId}/tags/${tagId}`)),
  },
  media: {
    getStorage: () => data<StorageStats>(apiClient.get('/media/storage')),
    findAll: (type?: string, page = 1, pageSize = 24) =>
      data<Page<MediaItem>>(apiClient.get(`/media${qs({ type, page, pageSize })}`)),
    /** Multipart upload with progress (0-100). */
    upload: (file: File, onProgress?: (pct: number) => void) => {
      const form = new FormData();
      form.append('file', file);
      return data<MediaItem>(
        apiClient.post('/media/upload', form, {
          headers: { 'Content-Type': 'multipart/form-data' },
          onUploadProgress: (e) => {
            if (onProgress && e.total) onProgress(Math.round((e.loaded / e.total) * 100));
          },
        }),
      );
    },
    /** Fresh signed URL (`downloadUrl`, ~5 min) for preview/download. */
    getOne: (id: string) => data<MediaItem & { downloadUrl?: string }>(apiClient.get(`/media/${id}`)),
    delete: (id: string) => data(apiClient.delete(`/media/${id}`)),
  },
  widgets: {
    findAll: () => allPages<Widget>('/widgets'),
    findOne: (id: string) => data<Widget>(apiClient.get(`/widgets/${id}`)),
    create: (body: { name: string; theme?: string; layout?: string; primaryColor?: string; courseIds?: string[] }) =>
      data<Widget>(apiClient.post('/widgets', body)),
    update: (
      id: string,
      body: { name?: string; theme?: string; layout?: string; primaryColor?: string; courseIds?: string[] },
    ) => data<Widget>(apiClient.put(`/widgets/${id}`, body)),
    delete: (id: string) => data(apiClient.delete(`/widgets/${id}`)),
    getPublicEmbed: (id: string) => data<WidgetEmbed>(apiClient.get(`/widgets/embed/${id}`)),
  },
  stats: {
    getAnalytics: () => data<StatsAnalytics>(apiClient.get('/stats/analytics')),
    getCompliance: () => data<unknown>(apiClient.get('/stats/compliance')),
  },
  notifications: {
    getAll: (page = 1, pageSize = 20, unread?: boolean) =>
      data<NotificationPage>(apiClient.get(`/notifications${qs({ page, pageSize, unread: unread || undefined })}`)),
    markOneRead: (id: string) => data(apiClient.patch(`/notifications/${id}/read`)),
    markAllRead: () => data(apiClient.patch('/notifications/mark-all-read')),
    deleteOne: (id: string) => data(apiClient.delete(`/notifications/${id}`)),
    clearAll: () => data(apiClient.delete('/notifications/clear-all')),
  },
  workspaces: {
    /** Creates an additional workspace; the caller becomes its ADMIN. 409 when the slug is taken. */
    create: (body: { name: string; slug?: string }) =>
      data<{ id: string; name: string; slug: string; role: 'ADMIN' }>(apiClient.post('/workspaces', body)),
    getSetupProgress: () => data<SetupProgress>(apiClient.get('/workspaces/setup-progress')),
    getCurrent: () => data<CurrentWorkspace>(apiClient.get('/workspaces/current')),
    /** Back-compat alias: the id is ignored, the API always updates the caller's workspace. */
    update: (_id: string, body: Json) => data<unknown>(apiClient.patch('/workspaces/current', body)),
    updateCurrent: (body: Json) => data<unknown>(apiClient.patch('/workspaces/current', body)),
    deleteCurrent: (confirmSlug: string) => data(apiClient.delete('/workspaces/current', { data: { confirmSlug } })),
  },
  apiKeys: {
    getAll: () => data<ApiKeyRecord[] | Page<ApiKeyRecord>>(apiClient.get('/api-keys')),
    create: (body: { name: string; expiresInDays?: number; scopes?: string[] }) =>
      data<ApiKeyCreated>(apiClient.post('/api-keys', body)),
    delete: (id: string) => data(apiClient.delete(`/api-keys/${id}`)),
  },
  /** ADMIN only. */
  webhooks: {
    getAll: () => data<WebhookRecord[]>(apiClient.get('/webhooks')),
    create: (body: { url: string; description?: string; events: WebhookEventId[] }) =>
      data<WebhookWithSecret>(apiClient.post('/webhooks', body)),
    update: (id: string, body: { url?: string; description?: string; events?: WebhookEventId[]; active?: boolean }) =>
      data<WebhookRecord>(apiClient.patch(`/webhooks/${id}`, body)),
    delete: (id: string) => data(apiClient.delete(`/webhooks/${id}`)),
    rotateSecret: (id: string) => data<WebhookWithSecret>(apiClient.post(`/webhooks/${id}/rotate-secret`)),
    sendTest: (id: string) => data<WebhookDelivery>(apiClient.post(`/webhooks/${id}/test`)),
    getDeliveries: (id: string, page = 1, pageSize = 20) =>
      data<Page<WebhookDelivery>>(apiClient.get(`/webhooks/${id}/deliveries${qs({ page, pageSize })}`)),
    redeliver: (id: string, deliveryId: string) =>
      data<WebhookDelivery>(apiClient.post(`/webhooks/${id}/deliveries/${deliveryId}/redeliver`)),
  },
  /** The signed-in person's own account, across workspaces. */
  account: {
    get: () => data<Account>(apiClient.get('/account')),
    update: (body: { name?: string; emailNotifications?: boolean }) => data<Account>(apiClient.patch('/account', body)),
    /** Signs out every other session. */
    changePassword: (body: { currentPassword: string; newPassword: string }) =>
      data(apiClient.post('/account/password', body)),
    getSessions: () => data<AccountSession[]>(apiClient.get('/account/sessions')),
    revokeSession: (id: string) => data(apiClient.delete(`/account/sessions/${id}`)),
    revokeOtherSessions: () => data<{ revoked: number }>(apiClient.post('/account/sessions/revoke-others')),
    /** 429 when a mail was sent less than a minute ago. */
    resendVerification: () =>
      data<{ alreadyVerified: boolean; queued: boolean }>(apiClient.post('/account/verify-email/resend')),
    /** Works signed out: the emailed token is the proof. */
    verifyEmail: (token: string) => data(apiClient.post('/auth/verify-email', { token })),
  },
  /** Staff grading queue. */
  grading: {
    getSubmissions: (params: { status?: SubmissionStatus; courseId?: string; page?: number; pageSize?: number } = {}) =>
      data<Page<SubmissionRow>>(apiClient.get(`/enrollments/submissions${qs(params)}`)),
    grade: (submissionId: string, body: { grade: number; feedback?: string }) =>
      data(apiClient.patch(`/enrollments/submissions/${submissionId}/grade`, body)),
  },
  /** Learner-facing endpoints (any logged-in role). */
  learner: {
    catalog: (q?: string) => data<Page<unknown>>(apiClient.get(`/enrollments/catalog${qs({ q, pageSize: 100 })}`)),
    myEnrollments: () => data<Page<MyEnrollment>>(apiClient.get('/enrollments/me?pageSize=100')),
    myCourse: (courseId: string) => data<MyCourseDetail>(apiClient.get(`/enrollments/me/${courseId}`)),
    getLesson: (lessonId: string) => data<PlayerLesson>(apiClient.get(`/enrollments/lessons/${lessonId}`)),
    completeLesson: (lessonId: string, completed = true) =>
      data<Outcome>(apiClient.post(`/enrollments/lessons/${lessonId}/complete`, { completed })),
    submitQuiz: (lessonId: string, answers: Record<string, string | string[]>) =>
      data<Outcome>(apiClient.post(`/enrollments/lessons/${lessonId}/quiz/submit`, { answers })),
    submitAssignment: (lessonId: string, content: string) =>
      data<Outcome>(apiClient.post(`/enrollments/lessons/${lessonId}/assignment/submit`, { content })),
    myCertificates: () => data<Page<Certificate>>(apiClient.get('/enrollments/certificates/me?pageSize=100')),
    getCertificate: (idOrNumber: string) =>
      data<CertificateDetail>(apiClient.get(`/enrollments/certificates/${encodeURIComponent(idOrNumber)}`)),
    /** Issues (or returns) the certificate of a course that is 100% done. */
    claimCertificate: (courseId: string) =>
      data<Certificate>(apiClient.post(`/enrollments/courses/${courseId}/certificate`)),
  },
  /** Unauthenticated public academy endpoints. */
  public: {
    getOrg: (slug: string) => data<PublicOrg>(apiClient.get(`/public/workspaces/${slug}`)),
    getCourses: (slug: string, q?: string) =>
      data<Page<unknown>>(apiClient.get(`/public/workspaces/${slug}/courses${qs({ q, pageSize: 100 })}`)),
    getCourse: (slug: string, idOrSlug: string) =>
      data<PublicCourseDetail>(apiClient.get(`/public/workspaces/${slug}/courses/${idOrSlug}`)),
    verifyCertificate: (number: string) => 
      data<CertificateCheck>(apiClient.get(`/public/certificates/${encodeURIComponent(number)}`)),
  },
};
