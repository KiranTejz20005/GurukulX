# GurukulX implementation contract and checklist

Lead integrator owns this file. Workstream agents must treat the "Shared contract" as fixed.

## Shared contract (already implemented, tested: `apps/api/test/auth.e2e-spec.ts`)

**Identity.** Only a verified JWT (`Authorization: Bearer <jwt>`) or workspace API key (`x-api-key: gk_live_...`, hash looked up in `ApiKey.keyHash`) establishes identity. `x-user-id`, `x-user-role`, `x-workspace-id` are NEVER trusted and must not be read anywhere. A global `JwtAuthGuard` (APP_GUARD) sets `request.user: AuthUser = { id, workspaceId, role: 'ADMIN'|'INSTRUCTOR'|'STUDENT', apiKeyId?, scopes? }` after re-checking `WorkspaceMember` in the DB on every request. A global `RolesGuard` enforces `@Roles(...)` (ADMIN always passes). `ThrottlerGuard` is global.

**In controllers** import from `src/auth/decorators`: `@Public()`, `@Roles('ADMIN','INSTRUCTOR')`, `@CurrentUser() user: AuthUser`, `@WorkspaceId() workspaceId: string`. Import the type with `import type { AuthUser } from '../auth/auth.types'` (required by isolatedModules + decorator metadata). A route with no decorator requires login (any role). Use `@Roles()` for anything that mutates tenant content (typically `'INSTRUCTOR'`; ADMIN-only for member/role/workspace/API-key administration).

**Tenancy rules (mandatory).** Every query on tenant-owned data must be scoped by `workspaceId` taken from `@WorkspaceId()` / `@CurrentUser()`, including `update`/`delete` (use `updateMany/deleteMany` with the scope or `findFirst({where:{id,workspaceId}})` first and throw `NotFoundException` — return 404, never 403, for another tenant's id so existence is not leaked). Resources owned indirectly (Module/Lesson/Quiz/Progress...) are scoped through their parent chain (`course: { workspaceId }`). NEVER add fallbacks that pick "the first workspace/user", `dev-workspace-123`, `dev-user-123`, `demo-user`. `PrismaService` has no `resolveWorkspaceId/resolveUserId` anymore.

**Bodies** are DTO classes with class-validator (`ValidationPipe` is `whitelist + forbidNonWhitelisted + transform`). Roles/types use the Prisma enums (`Role`, `InviteStatus`, `CourseType`, `LessonType`) via `@IsEnum`. List endpoints accept `?page=&pageSize=` (default 1/20, max 100) and return `{ items, total, page, pageSize }` unless the web client needs the legacy array shape — then keep a plain array and document it.

**Mail.** Inject `MailService` (global, `src/mail/mail.service.ts`): `send({to,subject,text,html}): Promise<void>` rejects when the provider rejects. Tests replace it with `CapturingMail` from `test/helpers.ts`. Web URL base: `webUrl()` from `src/config/env.ts` (`WEB_URL`).

**Auth endpoints** (public unless noted): `POST /auth/signup {email,name,password,workspaceName?}` (creates user + new workspace, user = ADMIN), `POST /auth/login {email,password,workspaceId?}`, `POST /auth/refresh {refreshToken}` (rotating, reuse revokes family), `POST /auth/logout {refreshToken}`, `POST /auth/forgot-password`, `POST /auth/reset-password {token,newPassword}`, `POST /auth/accept-invite {token,name?,password}` (token is the RAW emailed token; invites store `sha256(token)` in `WorkspaceInvite.token`), `POST /auth/switch-workspace {workspaceId}` (auth), `GET /auth/me` (auth). Token responses: `{ accessToken (15m JWT), refreshToken (opaque, 30d), expiresIn, user, workspaceId, role, workspaces:[{workspaceId,name,slug,role}] }`.

**Database.** PostgreSQL, `DATABASE_URL` env. Dev/test DB: `postgresql://gurukulx:gurukulx@localhost:5433/gurukulx` (docker container `gurukulx-pg`; the container on 5432 belongs to another project — do not touch it). Schema + the single `init` migration live in `packages/database/prisma`. **Do not edit `schema.prisma` or create migrations** — the lead does that. If you believe a schema change is essential, implement everything else, and describe the exact change in your final report. Never reset/truncate/drop the shared DB; tests must create their own uniquely-named data (see `test/helpers.ts`: `createTestApp`, `signupTenant`, `addMember`, `auth`). Never run `prisma generate`/`migrate`.

**API tests.** `cd apps/api && npx jest --config test/jest-e2e.json test/<yourfile>` runs real Nest + real Postgres through HTTP (supertest). Tests named `test/<module>.e2e-spec.ts`. Cross-tenant tests for each module are mandatory: tenant A's token against tenant B's resource ids must give 404 (or 403 for role-gated actions) and must not change B's data.

**Dependencies.** Already installed (don't `npm install` unless essential; if you must, run it once from the repo root with `-w <workspace>`, retry on lock errors, and report it): api: `@nestjs/jwt@11`, `@nestjs/throttler`, `helmet`, `bcryptjs`, `nodemailer`, `@aws-sdk/client-s3`, `@aws-sdk/s3-request-presigner`; web: `@tanstack/react-query`, `vitest`, `jsdom`, `@testing-library/*`; root: `@playwright/test`.

**Ports for manual runs:** web 3000, API 3005 (frontend/E2E agents); other agents rely on in-process supertest and should not bind fixed ports.

**Git.** Do not commit, push, stash, reset or checkout. Other agents are editing other files concurrently; only touch files you own. If you need a change in someone else's file, make the smallest possible `Edit` and mention it in your report.

## Workstreams and file ownership

| Agent | Owns |
|---|---|
| BA backend-lms | `apps/api/src/{courses,modules,lessons,programs,tags,forums,widgets}/**`, new `apps/api/src/{enrollments,public}/**`, their tests |
| BB backend-admin | `apps/api/src/{workspaces,audience,compliance,stats,dash,analytics,notifications}/**`, their tests |
| INT integrations | `apps/api/src/{mail,storage,media,api-keys}/**`, `test/{mail,media,api-keys}*.ts`, `.env` docs for these |
| F1 frontend-core | `apps/web/{lib,hooks,providers}/**` (except endpoint methods in `lib/api.ts`), `apps/web/app/{(auth),layout.tsx,globals.css}`, `apps/web/components/layout/**`, `middleware.ts`/`proxy.ts`, loading/error boundaries, vitest setup |
| F2 frontend-pages | `apps/web/app/{(dashboard),(public),courses}/**`, `apps/web/components/builder/**`, endpoint methods in `apps/web/lib/api.ts` |
| E infra+e2e | `Dockerfile`, `docker-compose*.yml`, `.github/**`, `.env.example`, `e2e/**`, `playwright.config.ts`, `packages/database/prisma/seed.ts`, root scripts, `README.md` (last) |

## Implementation matrix (final state, evidence from the last full verification run)

Levels: **Impl** = implemented, **API-e2e** = HTTP tests against real Postgres (`apps/api/test`), **Browser-e2e** = Playwright in Chromium against real API/DB/Mailpit/MinIO (`e2e/`), **Docker** = verified in the compose stack.

| Feature | Previous state | Implementation | Tests | Final state |
|---|---|---|---|---|
| Authentication | Mock token, no password | bcrypt hashes, 15m JWT, rotating refresh tokens with reuse detection, logout | auth.e2e (9), Playwright 1-4 | Verified (API-e2e, Browser-e2e, Docker signup/login) |
| Password reset | Token returned in response | hashed single-use token, emailed, sessions revoked | auth.e2e, Playwright 4 (Mailpit) | Verified |
| RBAC | Guards unused, header-trusting | global JwtAuthGuard + RolesGuard; roles from DB membership; last-admin protection | every module suite; audience-invites | Verified |
| Tenant isolation | Header fallback, unscoped queries | all queries scoped; 404 across tenants | cross-tenant tests in every suite; Playwright 20 | Verified |
| Database | SQLite, strings | PostgreSQL, enums, indexes, cascades, 3 migrations, idempotent seed | clean-db deploy, drift check = none, seed x3 | Verified |
| Courses/modules/lessons | CRUD, unscoped | scoped, DTOs, publish, transactional reorder, preview lessons | courses, modules-lessons suites; Playwright 9-12 | Verified |
| Student flow | Body-supplied userId | enrollments, server-graded quizzes, progress, certificates | enrollments suite; Playwright 13-16 | Verified |
| Programs, tags, widgets | Unscoped | scoped, cross-tenant attach blocked | suites each | Verified (API-e2e) |
| Forums | No access control | roles, author/staff delete, one-level replies | forums suite | Verified (API-e2e); reply UI not browser-tested |
| Compliance | Fake seeding | rules computed at read time; completion hook from enrollments | compliance (12), compliance-completion | Verified (API-e2e) |
| Stats/Dash/Analytics | Fake data, open ingestion | DB aggregates; validated public ingestion; no first-workspace fallback | stats-dash, analytics suites; Playwright 17 | Verified; unique visitors: see status log |
| Media | URL records only | S3/R2 upload + presigned flow, MIME/size/quota, signed downloads | media, media-storage (MinIO); Playwright 18 | Verified against MinIO; not against Cloudflare R2 |
| Email | Missing | SMTP via nodemailer, rejects on failure | mail suite (Mailpit); Playwright 4, 6-7 | Verified against Mailpit; not against a production SMTP provider |
| API keys | Plaintext | hash + prefix, shown once, scopes/expiry/revoke, authenticate | api-keys suite; Playwright 19 | Verified |
| Frontend | Hardcoded identity, mock pages | AuthProvider, refresh, proxy.ts route guard, React Query, all pages wired | 63 vitest; Playwright | Verified (see gaps) |
| Deployment | Broken | multi-stage non-root Dockerfile, compose with Postgres volume + healthchecks, migrate on start | fresh `compose up`: health ok, signup/login, restart persistence | Verified locally |
| CI | None | `.github/workflows/ci.yml` | not run on GitHub | Implemented, unverified |

## Known gaps
- Email verification on signup is not implemented (not required by any current flow).
- Refresh token is stored in localStorage (XSS-readable); access token in memory.
- CI workflow has not executed on GitHub; Cloudflare R2 and a production SMTP provider were not exercised (MinIO/Mailpit were).
- Media size is limited to ~2 GB (Int32 column); quota check is not atomic.
- `npm run lint -w api` leaves ~1200 `no-unsafe-*` warnings (rules downgraded from error to warning).
- Not verified in a browser: forum reply UI, builder free-preview checkbox, drag-and-drop gestures.

## Status log (lead)
- All six initial workstreams finished and integrated. Follow-ups in progress: analytics unique visitors, create-workspace dialog.
