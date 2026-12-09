# Admin API contract (workspaces, audience, compliance, stats, dash, analytics, notifications)

All endpoints require `Authorization: Bearer <jwt>` (or `x-api-key`) except `POST /analytics/track`. The workspace is ALWAYS the
one in the token; no endpoint accepts a workspace id (headers `x-workspace-id` / query `workspaceId` are ignored). Another
tenant's resource id gives `404`. Role gates: ADMIN passes everything; "INSTRUCTOR" means INSTRUCTOR or ADMIN. API keys never act as ADMIN.
Errors: `{statusCode, message}`. Validation failures are `400` (unknown body fields are rejected). Lists: `?page=1&pageSize=20` (max 100) -> `{ items, total, page, pageSize }`.

## Workspaces (`/workspaces`)
| Method & path | Role | Notes |
|---|---|---|
| `POST /workspaces` `{name, slug?}` | any logged-in user (not API key) | Creates a NEW workspace; caller becomes ADMIN. `409` slug taken. Then call `POST /auth/switch-workspace {workspaceId}`. Returns `{id,name,slug,customDomain,branding,createdAt,updatedAt,role:'ADMIN'}` |
| `GET /workspaces` | any | ONLY workspaces the caller belongs to: array of workspace + `role`, `memberCount`, `courseCount` |
| `GET /workspaces/current` | any | current workspace + `role`, counts. `branding` is an object or null |
| `PATCH /workspaces/current` `{name?, slug?, customDomain?|null, branding?|null}` | ADMIN | `branding`: `{primaryColor?, secondaryColor? (hex), logoUrl?, faviconUrl? (http/https), displayName?, tagline?, fontFamily?}`. `409` slug/domain taken |
| `DELETE /workspaces/current` `{confirmSlug}` | ADMIN | `400` if slug differs. Deletes all workspace data |
| `GET /workspaces/setup-progress` | any | `{completedCount,totalCount,percentage,steps:[{id,completed}],workspace}`; step ids: profile, org (branding or domain set), course, lesson, exercise (quiz lesson), publish, audience (>1 member) |

`GET /workspaces/:id`, `PATCH /workspaces/:id`, `DELETE /workspaces/:id` NO LONGER EXIST.

## Audience (`/audience`)
| Method & path | Role | Notes |
|---|---|---|
| `GET /audience/members?search=&role=&page=&pageSize=` | INSTRUCTOR | `{items:[{id,role,joinedAt,user:{id,name,email,createdAt,courseCount}}],total,page,pageSize}` (PAGED now) |
| `POST /audience/invite` `{email, role?=STUDENT}` | INSTRUCTOR (instructors may only invite STUDENT -> else `403`; ADMIN any role) | `201 {invite:{id,email,role,status,expiresAt,createdAt}, emailSent:boolean, emailError?:string}`. When `emailSent:false` the invite exists but nothing was delivered: show `emailError` and offer resend. `409` already a member. Re-inviting a pending email rotates its token |
| `GET /audience/invites?page=&pageSize=` | INSTRUCTOR | pending, unexpired: `{items:[invite],total,page,pageSize}` (PAGED now) |
| `POST /audience/invites/:id/resend` | INSTRUCTOR | new token + 7 day expiry; same response as invite |
| `DELETE /audience/invites/:id` | INSTRUCTOR | revoke -> `{success:true}`; `404` if not a pending invite of this workspace |
| `PATCH /audience/members/:userId/role` `{role}` | ADMIN | `409` when demoting the last ADMIN; `404` if not a member of this workspace |
| `DELETE /audience/members/:userId` | ADMIN | `409` when removing the last ADMIN |
| `POST /audience/reset-progress` `{courseId,userId}` | INSTRUCTOR | `404` unless course is in this workspace and user is a member |
Invite email link: `${WEB_URL}/accept-invite?token=<raw>`; the page calls `POST /auth/accept-invite {token,name?,password}`.

## Compliance (`/compliance`, INSTRUCTOR)
Statuses are COMPUTED at read time (see `src/compliance/compliance.logic.ts`): waived (sticky) > not completed: in_progress|not_started > completed: compliant if now <= validUntil-30d, expiring_soon until validUntil, in_grace_period until validUntil+gracePeriodDays, then non_compliant. `validUntil = completedAt + validityMonths` (0/null = never expires).
- `GET /compliance/overview` -> `{compliant,expiring_soon,in_grace_period,non_compliant,in_progress,not_started,waived,no_record}` (no_record = STUDENT members with no compliance enrollment)
- `GET /compliance/courses` -> array: `{id,title,description,type,validityMonths,gracePeriodDays,published,thumbnail,totalLearners,compliantCount,expiringSoonCount,gracePeriodCount,nonCompliantCount,inProgressCount,notStartedCount,waivedCount,complianceRate}` (rate = (compliant+waived)/total)
- `GET /compliance/learners?courseId=&status=&page=&pageSize=` -> PAGED `{items:[{recordId|null,userId,learnerName,learnerEmail,learnerAvatar,courseId,courseTitle,status,completedAt,validUntil,cycleNumber}]}` (PAGED now)
- `POST /compliance/create-course` `{title,description?,validityMonths?(0-240, default 12),gracePeriodDays?(0-365, default 14)}` -> course (type COMPLIANCE, published, instructor = caller)
- `POST /compliance/waive` / `POST /compliance/reset` `{courseId,userId}` -> `{success,record}`; reset starts a new cycle and clears lesson progress. `404` unless course in workspace and user a member.
- Server-side hook for other modules: `ComplianceService.recordCompletion(courseId, userId, completedAt?)` stamps completion + validUntil (call when a learner finishes a COMPLIANCE course; also derived from `Enrollment.completedAt` when no record exists).

## Stats (`/stats`, INSTRUCTOR) and Dash (`/dash`, INSTRUCTOR)
Same shapes as before, but all numbers are real (no fabricated defaults); empty workspaces give zeros.
- `GET /stats/analytics` -> `{summary, coursesBreakdown, activityTimeline(7 days), recentActivity}`
- `GET /stats/compliance` -> `{summary, courses, learners}` computed from the compliance rules over COMPLIANCE courses (statuses uppercase, `learners` unpaged legacy shape; prefer `/compliance/learners`)
- `GET /dash/stats` -> `{certificatesIssued,numberOfCourses,totalStudents(STUDENT members),totalEnrollments,topCourses}`; `GET /dash/recent-certifications`; `GET /dash/login-activity` (tracking events per weekday, last 90 days)

## Analytics (`/analytics`)
- `POST /analytics/track` PUBLIC, throttled (60/min/IP), body `{workspaceSlug?, events:[{eventType, courseId?}]}` 1-50 events. `eventType` in landing_view | course_page_view | enrollment_completed | course_completed. Workspace is resolved from `workspaceSlug` and/or the events' `courseId`s (must all belong to one workspace); neither -> `400`. course_* events need `courseId`. `enrollment_completed`/`course_completed` are only recorded when a valid member token of that workspace is sent (otherwise counted in `ignored`). Fields `workspaceId`, `country`, `userAgent` are ignored/not accepted (country is only taken from `cf-ipcountry` when server env `TRUSTED_PROXY=cloudflare`, else `unknown`). Response `{success,processed,ignored}`.
- Reads (INSTRUCTOR), `?days=1..365 (default 30)`: `GET /analytics/landing-stats`, `/course-funnel?courseId=`, `/country-breakdown?limit=`, `/top-courses?limit=`, `/popular-types`. Arrays/objects as before (not paged; `limit` default 20 max 100). `uniqueVisitors` = per UTC day COUNT(DISTINCT visitorHash) over landing/course view events, where visitorHash = sha256(HMAC(JWT_SECRET, UTC date) + req.ip + User-Agent header). Only the hash is stored (never the raw IP), and it cannot be linked across days.

## Notifications (`/notifications`, INSTRUCTOR; workspace-wide, not per user)
- `GET /notifications?unread=true&page=&pageSize=` -> `{items,total,page,pageSize,unreadCount}` (PAGED now; no demo seeding)
- `GET /notifications/unread-count` -> `{count}`
- `PATCH /notifications/:id/read` (idempotent mark read, NOT toggle) -> `{success}`; `PATCH /notifications/mark-all-read` -> `{updated}`
- `DELETE /notifications/:id` -> `{success}`; `DELETE /notifications/clear-all` (ADMIN) -> `{deleted}`
- Server-side: `NotificationsService.create({workspaceId,type,title,message,link?,actorName?,actorEmail?,metadata?})` (global provider; never throws, returns null on failure).
