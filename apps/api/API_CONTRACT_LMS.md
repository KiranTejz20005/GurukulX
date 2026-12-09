# LMS API contract (workstream BA)

All routes need `Authorization: Bearer <jwt>` (or `x-api-key`) unless marked **public**. Identity/workspace come ONLY from the token; never send `x-workspace-id` / `x-user-id`.
Roles: `ANY` = ADMIN/INSTRUCTOR/STUDENT, `STAFF` = INSTRUCTOR or ADMIN. Another tenant's id => **404**. Validation failure => 400 (unknown body fields are rejected). Wrong role => 403, no token => 401.
Lists marked **[array]** return a plain JSON array (legacy shape) with total in the `X-Total-Count` header; they accept optional `?page=&pageSize=` (pageSize max 100, default 100). Lists marked **[page]** return `{ items, total, page, pageSize }` (default pageSize 20).
Students (role STUDENT) only ever see published courses/lessons/programs, and outline fields only (no lesson `content`/`videoUrl`, no quiz). Lesson bodies for learners come from `GET /enrollments/lessons/:lessonId`.

## BREAKING CHANGES for web (read first)
- REMOVED `POST /modules/:m/lessons/:id/quiz/submit` and `POST /modules/:m/lessons/:id/progress` (they took `userId` in the body). Use `POST /enrollments/lessons/:lessonId/quiz/submit` `{answers}` and `POST /enrollments/lessons/:lessonId/complete`; learner lesson bodies come from `GET /enrollments/lessons/:lessonId` after `POST /courses/:id/enroll`.
- `x-workspace-id`/`x-user-id` headers are ignored; send `Authorization: Bearer`. Public pages should use `/public/workspaces/:slug/...` instead of `/courses`.
- Courses and programs default to unpublished. `GET /widgets*` is STAFF only. `QuizAttempt.score` is a percentage. Lesson quiz in staff responses is a parsed array. Forum post authors have no email.

## Courses
| Route | Role | Notes |
|---|---|---|
| `POST /courses` | STAFF | `{title, description?, type? (SELF_PACED/LIVE_CLASS/COMPLIANCE), thumbnail?, validityMonths?, gracePeriodDays?, published?}` -> course (+`slug`). Default unpublished. instructor = caller |
| `GET /courses?q=&published=true\|false&tagId=` | ANY | **[array]** courses with `modules[].lessons[]` (outline only), `tags[].tag`, `slug`, `_count.enrollments`. Students: published only |
| `GET /courses/:idOrSlug` | ANY | Course + modules + lessons. STAFF: full lessons incl. `content`, `videoUrl`, `quiz` (with answers), `assignment`. Student: outline only (published lessons) |
| `PATCH /courses/:id` | STAFF | same fields as create (all optional) |
| `POST /courses/:id/publish` / `unpublish` | STAFF | -> course |
| `DELETE /courses/:id` | STAFF | `{id, deleted:true}` |

## Modules (`/courses/:courseId/modules`)
`POST` STAFF `{title, order?}` (0-based insert position) · `GET` ANY (modules with lessons) · `GET /:id` ANY · `PATCH /:id` STAFF `{title}` · `PATCH /:id/reorder` STAFF `{order}` -> all modules · `PUT /reorder` STAFF `{moduleIds:[...all ids in new order]}` · `DELETE /:id` STAFF. Orders are always contiguous 0..n-1 (transactional).

## Lessons (`/modules/:moduleId/lessons`)
`POST` STAFF `{title, type? (TEXT/VIDEO/QUIZ/ASSIGNMENT, default TEXT), content?, videoUrl?, isPublished? (default false), isPreview? (default false; free public preview), quiz?:{questions:[{id?,text,options?[],correctAnswer: string|string[],points?}],passingScore?}, assignment?:{prompt,dueDate?}}` (quiz only for QUIZ, assignment only for ASSIGNMENT) · `GET` ANY · `GET /:id` ANY · `PATCH /:id` STAFF (same fields, partial) · `PATCH /:id/reorder` STAFF `{order}` · `PUT /reorder` STAFF `{lessonIds}` · `PUT /:id/quiz` STAFF `QuizDto` · `PUT /:id/assignment` STAFF `{prompt,dueDate?}` · `DELETE /:id` STAFF. STAFF responses return `quiz.questions` as a parsed array (with answers).
The old `POST /modules/:m/lessons/:id/quiz/submit` and `/progress` (userId in body) were REMOVED; use the enrollments routes below.

## Enrollments / learner experience
| Route | Role | Notes |
|---|---|---|
| `GET /enrollments/catalog?q=` | ANY | **[page]** published courses `{id,title,description,thumbnail,type,slug,instructor{id,name},tags[],enrolled,progress,_count}` |
| `POST /courses/:courseId/enroll` | ANY | idempotent, 200 `{...enrollment, created:boolean}`; 404 if not published |
| `GET /enrollments/me` | ANY | **[page]** my enrollments `{id,courseId,progress,enrolledAt,completedAt,course{...}}` |
| `GET /enrollments/me/:courseId` | ANY | `{enrollment, course, modules[{id,title,order,lessons[{id,title,type,order,completed}]}], resume}` |
| `GET /enrollments/courses/:courseId/resume` | ANY (enrolled) | `{courseId, progress, completed, nextLesson|null, lastCompletedLesson|null}` |
| `GET /enrollments/courses/:courseId/roster` | STAFF | **[page]** enrollments with `user{id,name,email}` |
| `GET /enrollments/lessons/:lessonId` | ANY | lesson with body. Student: published course+lesson AND enrolled (else 403/404). STAFF: any lesson of workspace. Quiz questions `{id,text,options,points,multiple}` — **no correct answers** for students. Includes `completed`, `quiz.attempts`, `assignment.mySubmission` |
| `POST /enrollments/lessons/:lessonId/complete` | ANY (enrolled) | `{completed?: boolean=true}` -> `{lessonId, completed, progress, courseCompleted, certificate|null}`. QUIZ lessons need a passed attempt, ASSIGNMENT lessons need a submission (else 400) |
| `POST /enrollments/lessons/:lessonId/quiz/submit` | ANY (enrolled) | `{answers:{[questionId]: string|string[]}}` graded server-side -> `{attemptId, score(points), totalPoints, percentage, passed, passingScore, lessonCompleted, progress, courseCompleted, certificate}`; QuizAttempt.score stores the percentage |
| `POST /enrollments/lessons/:lessonId/assignment/submit` | ANY (enrolled) | `{content}` -> 201 `{submission, progress, courseCompleted, certificate}`; marks lesson complete |
| `GET /enrollments/assignments/:assignmentId/submissions` | STAFF | **[page]** with `user{id,name,email}` |
| `PATCH /enrollments/submissions/:id/grade` | STAFF | `{grade: 0..100}` -> submission |
| `GET /enrollments/certificates/me` | ANY | **[page]** my certificates (+`course{id,title}`) |
| `GET /enrollments/certificates/:idOrNumber` | ANY | mine (STAFF: any in workspace); includes `course`, `user{id,name}` |
| `POST /enrollments/courses/:courseId/certificate` | ANY (completed) | idempotent claim; certificates are also issued automatically at 100% (`certificateNumber` = `GX-<year>-<12 hex>`; COMPLIANCE courses get `expiresAt = issuedAt + validityMonths`) |

Progress % = completed published lessons / published lessons (rounded); `completedAt` is set once at 100%.

## Programs
`POST /programs` STAFF `{title, description?, published? (default false), courseIds?[] (ordered)}` · `GET /programs` ANY **[array]** (students: published programs, published courses) · `GET /programs/:id` ANY · `PATCH /programs/:id` STAFF (`courseIds` replaces the ordered list) · `PUT /programs/:id/courses` STAFF `{courseIds}` · `POST /programs/:id/courses` STAFF `{courseId}` (append, idempotent) · `DELETE /programs/:id/courses/:courseId` STAFF · `DELETE /programs/:id` STAFF. A course from another workspace => 404.

## Tags
`GET /tags/groups` ANY **[array]** (groups with tags+counts) · `POST /tags/groups` STAFF `{name, description?, selectionMode? SINGLE|MULTI}` · `PUT /tags/groups/:id` STAFF · `DELETE /tags/groups/:id` STAFF (tags are detached) · `GET /tags?groupId=` ANY **[array]** · `POST /tags` STAFF `{name, color? (#hex), description?, groupId?}` (409 on duplicate name) · `PUT /tags/:id` STAFF (`groupId: null` detaches) · `DELETE /tags/:id` STAFF · `POST /tags/courses/:courseId/tags/:tagId` STAFF (course AND tag must be in the caller's workspace; for a SINGLE group other tags of that group are removed from the course) · `DELETE /tags/courses/:courseId/tags/:tagId` STAFF.

## Forums
`GET /forums` ANY **[array]** (each with `_count.posts` + 5 newest posts) · `POST /forums` STAFF `{title, description?}` · `PATCH /forums/:id` STAFF · `DELETE /forums/:id` STAFF · `GET /forums/:id?page=&pageSize=` ANY -> `{...forum, posts[], postsTotal, page, pageSize}` · `GET /forums/:id/posts` ANY **[page]** · `POST /forums/:id/posts` ANY `{content, parentId?}` (author = token user; `parentId` must be a top-level post of the same forum, one level of nesting only, else 404/400). `GET` post lists/`GET /forums/:id` return TOP-LEVEL posts (paginated, `postsTotal`/`total` count top-level) each with `replies[]` (oldest first, same author shape) and `parentId`; `_count.posts` on the forum list counts all posts. Deleting a post also deletes its replies · `DELETE /forums/posts/:id` author or STAFF. Post authors are `{id,name,image}` (never email).

## Widgets
All STAFF except embed. `GET /widgets` **[array]** · `GET /widgets/:id` · `GET /widgets/:id/versions` · `POST /widgets` `{name, theme? dark|light|system, layout? grid|list|carousel, primaryColor? #hex, courseIds?[]}` · `PUT /widgets/:id` (partial, snapshots a new version with the full config) · `DELETE /widgets/:id`. Every course id must be in the caller's workspace (404 otherwise).
**public** `GET /widgets/embed/:id` -> `{id,name,theme,layout,primaryColor,organization,organizationSlug,courses[published only]}`.

## Public (no auth; `@Public()`)
- `GET /public/workspaces/:slug` -> `{name, slug, branding (parsed JSON|null), courseCount}`
- `GET /public/workspaces/:slug/courses?q=&page=&pageSize=` -> **[page]** `{id,slug,title,description,thumbnail,type,instructorName,tags[],moduleCount,lessonCount}` (published only)
- `GET /public/workspaces/:slug/courses/:idOrSlug` -> `{id,slug,title,description,thumbnail,type,published:true,instructor{name,image},tags,organization{name,slug},modules:[{id,title,order,lessons:[{id,title,type,order,isPreview, content?,videoUrl? (only when isPreview)}]}]}`. Only published lessons are listed. `content`/`videoUrl` are returned only for lessons with `isPreview=true` (set by STAFF via lesson create/patch `isPreview`).
- `GET /public/certificates/:number` -> `{valid,certificateNumber,status,recipientName,courseTitle,organization,issuedAt,expiresAt}`
Unknown/other-tenant slug or draft course => 404.
