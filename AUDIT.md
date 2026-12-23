# GurukulX Codebase Audit

**Date:** 2026-12-09 · **Branch:** `cms` @ `0bf3b92` · **Method:** static review of the repo (schema, API modules, web client, build/deploy config). The app was not run, and no load or penetration testing was done. `tsc --noEmit` on `apps/api` passes.

---

## 1. Summary

GurukulX is a multi-tenant LMS in a Turborepo monorepo: a NestJS 11 API, a Next.js 16 / React 19 dashboard, and Prisma on SQLite. The feature surface is broad (courses, builder, programs, tags, compliance, analytics, widgets, media, forums, notifications, API keys), and the code is consistently organised. It is **a working prototype and is not safe to deploy as a multi-tenant production system**.

The blocking problem is that the API has **no authentication or authorization**. The login "token" is a placeholder string and nothing validates it. The tenant and user identity are read from client-supplied headers. Security, tenancy and data-model gaps are detailed below; the README's "enterprise-grade" and "production self-deployment" claims are not currently true.

| Area | Rating | Note |
|---|---|---|
| Structure and modularity | Good | Clear per-feature Nest modules, shared packages |
| Type safety | Fair | API type-checks; about 63 `any` usages |
| Authentication | **Critical** | Not implemented (mock) |
| Authorization / tenant isolation | **Critical** | Guards exist but are never applied |
| Data model | Fair | Solid shape; missing password, indexes and cascades |
| Testing | Poor | One "Hello World" unit test and one e2e test |
| Deployment readiness | Poor | Docker and SQLite issues |
| Documentation | Fair | README is thorough but overstates maturity |

---

## 2. Architecture

```
apps/
  api/   NestJS 11, 18 feature modules plus prisma, ~3.2k LOC of services, port 3005
  web/   Next.js 16 App Router, Tailwind + Radix/shadcn, axios client, port 3000
packages/
  database/          Prisma schema + seed, SQLite (compiled .js/.d.ts committed)
  types/ ui/         shared types, shared React components (barely used)
  eslint-config/ typescript-config/
```

- **Web routes:** `(auth)` login/signup/onboarding; `(dashboard)` about 20 admin pages; `(public)/[orgSlug]` public landing, course and lesson pages; `courses/[courseId]` builder, people, settings and exercises.
- **API modules:** auth, workspaces, courses, modules, lessons, programs, tags, media, api-keys, audience, forums, notifications, stats, analytics, compliance, dash, widgets, prisma.
- **Data model:** 32 Prisma models. Everything hangs off `Workspace` (tenant) with `WorkspaceMember.role` as a free-form string.

---

## 3. Findings

Severity: **Critical** (must fix before any real use) · **High** · **Medium** · **Low**.

### 3.1 Security

**C1. No authentication (Critical).**
[auth.service.ts](apps/api/src/auth/auth.service.ts)
- `login` finds the user by email and returns a token. It never checks the password (the argument is optional and ignored). Anyone can log in as anyone by knowing their email.
- The `User` model has no password field at all, so `signup` validates the password and then discards it.
- `accessToken` is `mock-jwt-token-<userId>-<timestamp>`. It is not signed, and nothing in the API reads it. `JWT_SECRET` appears in `.env.example` but no JWT or passport dependency is installed.
- `forgotPassword` returns the reset token in the HTTP response, and `resetPassword` does nothing except validate the password. It also reveals whether an email is registered (404 vs 200).

**C2. Authorization is never enforced (Critical).**
[roles.guard.ts](apps/api/src/auth/roles.guard.ts) and [workspace.guard.ts](apps/api/src/auth/workspace.guard.ts) are defined but **not used by any controller** (no `@UseGuards`, no `@Roles`).
- Even if applied, `RolesGuard` falls back to the client-supplied `x-user-role` header, and `WorkspaceGuard` skips the membership check when no user ID is sent. Both are trivially bypassable.
- Every endpoint is public: creating or deleting workspaces, courses, API keys, members, role changes.
- `PATCH /audience/members/:userId/role` lets anyone promote themselves to `ADMIN`.

**C3. Tenant isolation is broken (Critical).**
- Tenancy comes from the `x-workspace-id` header. `PrismaService.resolveWorkspaceId` **silently falls back to the first workspace in the database**, or creates `dev-workspace-123` if none exists (96 references to the `resolveWorkspaceId` helper and the `dev-*` constants across the API).
- Many lookups are by bare `id` with no workspace filter, for example `courses.update`/`remove` (`where: { id }`) and `audience.revokeInvite` and `resetStudentProgress`. `api-keys.remove` and `media.findOne` explicitly **fall back to a lookup without workspace scope**, so one tenant can read or delete another's data by guessing an ID.
- `GET /workspaces`, `GET /workspaces/:id` and `DELETE /workspaces/:id` are unscoped.

**H1. API keys are stored and returned in plaintext (High).** [api-keys.service.ts](apps/api/src/api-keys/api-keys.service.ts) stores `key` raw, and `findAll` returns it to every caller. Keys should be shown once and stored hashed. No code authenticates requests with these keys, so they currently grant nothing. `lastUsedAt` is set to creation time.

**H2. Open CORS and unvalidated bodies (High).** `app.enableCors()` allows all origins. The auth, workspace, audience, media and api-keys controllers take inline-typed bodies instead of DTO classes, so the global `ValidationPipe` does nothing for them (for example, email format and role values are never checked; `role` is an unconstrained string). There is no rate limiting or `helmet`.

**H3. Unauthenticated, spoofable analytics ingestion (High).** `POST /analytics/track` is open, and the country is taken from a client-controllable header. Anyone can inflate or poison any tenant's stats.

**M1. Error filter leaks internals (Medium).** [http-exception.filter.ts](apps/api/src/common/filters/http-exception.filter.ts) returns the raw `Error.message` of any non-HTTP exception (Prisma errors included) to the client.

**M2. Signup logic (Medium).** A new signup joins the **first existing workspace** when no slug is given (as `STUDENT`), and the slug for a new workspace is derived from the email local part, which is not unique and will throw on collision. Emails are not normalised or format-validated.

**L1.** The web client hard-codes `x-workspace-id: dev-workspace-123` and `x-user-id: dev-user-123` ([lib/api.ts](apps/web/lib/api.ts)), so the UI cannot be multi-user as written. There is no auth state, middleware or route protection on the web side.

### 3.2 Data model and database

- **SQLite in production (High).** Fine for development, but the README and `docker-compose.yml` point production at `file:./dev.db`. The container has no volume, so **data is lost on every container recreation**. Also, `*.db` is git-ignored but the schema's `datasource` hard-codes `file:./dev.db` rather than `env("DATABASE_URL")`, so `DATABASE_URL` is effectively ignored by Prisma. This contradicts the README's Postgres option.
- **Enums as strings (Medium).** `role`, `type`, `status`, `eventType` are free strings. Invalid values are possible and nothing enforces them. Move to Prisma enums on Postgres.
- **Missing relations and indexes (Medium).** `Progress.userId`, `WorkspaceMember` lookups by workspace, `Enrollment.courseId`, `ForumPost.forumId`, `Notification(workspaceId, read, createdAt)` and similar have no indexes. `Progress.userId`, `AnalyticsCourseDaily.workspaceId` and others have no foreign key. Most relations lack `onDelete`, so deleting a course or workspace fails or leaves orphans (only analytics, tags, widgets and invites cascade).
- **Passwords:** no column (see C1). **Certificates, quiz questions, branding and widget config** are JSON-in-`String`; this is acceptable on SQLite, but use `Json` on Postgres.
- **Dev defaults baked into services:** `resolveUserId` creates `admin@gurukulx.dev` if no user exists. Remove from production paths.

### 3.3 Backend code quality

- **Duplicated logic.** `AnalyticsService` re-implements `resolveWorkspaceId`; the `parseInt(days)` clamp is copied five times in one controller. Compliance (467 LOC) and stats (486 LOC) services are large and mix querying with calculation; both are good candidates for splitting and unit tests.
- **N+1 and unbounded queries (Medium).** `findAll` endpoints (courses, members, media, notifications, audience) have no pagination. `getStorageStats` loads every media row to sum in JS instead of using `aggregate`.
- **Quiz and lesson endpoints trust the body.** `submitQuiz` takes `userId` from the request body and defaults it to `'demo-user'`. `LessonsController.create` forces `type: 'TEXT'`, overriding the DTO.
- **No migrations.** There is no `prisma/migrations` directory; the README uses `db push`. Production needs `migrate deploy`.
- **Generated artefacts committed.** `packages/database/**/*.js`, `*.d.ts` and `*.map` are tracked even though they are build outputs.
- Unused scaffolding: `AppController` ("Hello World!"), empty `CreateMediaDto`, and `@nestjs/mapped-types: "*"`.

### 3.4 Frontend

- Pages are mostly large client components. There is no data-fetching layer (React Query/SWR), so loading, error and caching behaviour is hand-rolled per page.
- The MCP page hard-codes `http://localhost:3001`, which does not match the API port (3005). Share URLs in the builder and course layout default to `http://localhost:3000/gurukulx/...`.
- `layout.tsx` injects an inline script (via `dangerouslySetInnerHTML`) to strip a browser-extension attribute. It is static, so there is no injection risk, but it is a hydration workaround that is better handled with `suppressHydrationWarning` on the affected element.
- `reticle-dev.tsx` and `@reticlehq/*` ship in the app. Confirm they are dev-only and excluded from production builds, and that `NEXT_PUBLIC_RETICLE_TOKEN` is never set in production (it would be exposed to the browser).
- No `middleware.ts`, no error boundaries (`error.tsx`) or `loading.tsx`, no accessibility pass beyond Radix defaults.
- `packages/ui` and `packages/types` are barely referenced; the web app has its own `components/ui`. Either consolidate or remove.

### 3.5 Testing and CI

- API tests: one placeholder unit test (`Hello World!`) and one e2e test that needs a live database. No tests for auth, tenancy, compliance, stats or any service.
- No web tests. No CI workflow (`.github/` is absent), so lint, types and build are never enforced.
- `apps/web` lint uses `--max-warnings 0`, which is good; the API lint script runs `--fix`, which mutates files in CI.

### 3.6 Build and deployment

- **Dockerfile:** the `deps` stage copies only selected `package.json` files and runs `npm ci` (fine), but the runtime images copy the entire `node_modules` and source (large images, dev dependencies included) and run as root. The API image never runs `prisma generate` or migrations. The Prisma client is generated into the root `node_modules`, which is copied, but the SQLite file path has no volume.
- `docker-compose.yml`: no database service, no volume, no healthchecks, no env file, obsolete `version` key. `NEXT_PUBLIC_API_URL` is a build-time value for Next.js but is not passed as a build arg, so the web image will call `localhost:3005`.
- `.env.example` (root) contains a developer's absolute Windows path in `DATABASE_URL`. `apps/api/.env.example` differs from the root file. Secrets listed (`R2_*`, `SMTP_*`, `NEXTAUTH_*`) are not read anywhere: there is **no R2 upload, no email sending and no NextAuth** in the code, although the README presents them as features.

### 3.7 Documentation accuracy

The README describes features as complete that are stubs or absent: JWT auth, Cloudflare R2 video upload (media records just store a URL), SMTP email (invites and password reset do not send mail), Postgres support, and "enterprise-grade" RBAC. Update it to describe the real state, or build the features.

---

## 4. What is working well

- Clean modular NestJS layout, consistent controller/service/module pattern, global `ValidationPipe` (`whitelist`, `transform`) and exception filter.
- DTOs exist for courses, lessons, modules, programs and workspaces.
- Sensible schema coverage for an LMS, with unique constraints on the right pairs (`userId+workspaceId`, `userId+courseId`) and indexed analytics.
- Secure random generation for API keys and invite tokens (`crypto.randomBytes`).
- Strict, shared TypeScript and ESLint configs; the API compiles cleanly.
- A good set of dashboard features and a coherent UI component base.

---

## 5. Recommended remediation plan

**Phase 0: before anyone else uses it (blockers)**
1. Add a `passwordHash` (argon2 or bcrypt) to `User`; verify it on login. Issue signed JWTs (`@nestjs/jwt`) with `sub`, `workspaceId` and `role`.
2. Add a global `AuthGuard` that validates the JWT (or hashed API key) and sets `request.user`. Make public routes explicit with a `@Public()` decorator. Apply `WorkspaceGuard` and `RolesGuard` globally; derive the workspace and role **only** from the token and membership lookup, never from headers or query strings.
3. Remove `resolveWorkspaceId`/`resolveUserId` fallbacks and every `dev-*` default. Missing tenant means 401/403.
4. Scope every query by `workspaceId` (`findFirst({ where: { id, workspaceId } })`), including update and delete, and delete the unscoped fallbacks. Remove or restrict `GET/DELETE /workspaces`.
5. Stop returning reset tokens; email them and store a hashed, expiring token. Return the same response whether or not the email exists.

**Phase 1: hardening**
6. DTO classes with `class-validator` for all bodies (email, role enum, URLs, sizes). Restrict CORS to configured origins. Add `helmet` and `@nestjs/throttler`.
7. Hash API keys (show once, store a hash and prefix), authenticate with them, and update `lastUsedAt` on use.
8. Sanitise error responses for 5xx errors. Authenticate or sign analytics ingestion and rate limit it.
9. Switch to PostgreSQL for production: `env("DATABASE_URL")` in the datasource, Prisma enums, indexes and `onDelete` rules, proper `prisma migrate` migrations committed.

**Phase 2: quality and delivery**
10. Add CI (install, lint, `check-types`, test, build). Make the API lint non-mutating.
11. Write tests for auth, tenant isolation (a cross-tenant ID must return 404), compliance status calculation and stats. Replace the placeholder tests.
12. Fix Docker: non-root user, `npm prune --omit=dev`, `prisma generate` and `migrate deploy`, a Postgres service with a volume, healthchecks, `NEXT_PUBLIC_API_URL` as a build arg.
13. Add pagination to list endpoints, use `aggregate` for sums, and de-duplicate shared helpers.
14. Web: real auth state and route protection (`middleware.ts`), remove hard-coded headers and localhost URLs, add `error.tsx` and `loading.tsx`, adopt a data-fetching library.
15. Implement or remove the advertised-but-missing features (R2 uploads, SMTP), prune committed build artefacts, and bring the README in line with reality.

---

## 6. Scope and limitations

This audit is based on reading the source and config only. Not covered: runtime behaviour, UI verification, dependency vulnerability scanning (`npm audit`), the full contents of every service and page (about 20 dashboard pages were checked by structure, not line by line), and the seed script. A follow-up pass should run the app with real auth in place and add automated cross-tenant tests.

---

## 8. Follow-up on `chore/production-hardening`

This section supersedes section 7 where they differ.

### 8.1 Verified by running (Docker, PostgreSQL, Mailpit, MinIO)

| Check | Result |
|---|---|
| API integration suites | 21 suites, 140 tests passed |
| API unit tests | 24 passed |
| Web tests (vitest) | 67 passed |
| Playwright | 17 passed |
| `docker compose up --build` | db, api and web healthy; signup sets the refresh cookie |
| Types, build, lint | pass; lint has 0 errors |

### 8.2 Fixed

- Media quota check is now atomic (a test with 8 concurrent uploads failed before the fix), and `Media.size` is `BigInt`; single presigned uploads are allowed up to 5 GiB.
- Browser refresh tokens are `httpOnly` cookies. The web app and API must be on the same site. Users signed in before this change must sign in again.
- `no-unsafe-*` and `no-explicit-any` are errors in API `src`; no `any` remains in web code.
- The inline script in `app/layout.tsx` and the upgrade prompt advertising non-existent pricing and features were removed.
- `minio/minio` could no longer be pulled; compose and CI use `cgr.dev/chainguard/minio`.
- The API image failed to start when built on Windows (CRLF entrypoint).
- Analytics ingestion already had its own limit (60 requests per minute per IP); no change needed.

### 8.3 Still open

- No email verification on signup (needs a decision: block sign-in until verified, or only remind).
- 1152 `no-unsafe-*` warnings remain in API integration tests.
- The single vitest failure seen earlier was never reproduced.
- Forum reply UI, free-preview checkbox, drag-and-drop and colour contrast are not browser-tested.
- The GitHub Actions workflow has not run.

---

## 9. Follow-up: reliability, features and interface (2026-12-23)

This section supersedes section 8.3. It describes the work on the branch `feat/production-readiness`, based on `3251695`.

### 9.1 Architecture

The API stays one NestJS application with PostgreSQL. The new parts:

| Part | Location | Purpose |
|---|---|---|
| Job queue | `apps/api/src/jobs` | Work stored in PostgreSQL, claimed with `FOR UPDATE SKIP LOCKED`. Six attempts over a little under three hours. Safe with several API instances. |
| Events | `apps/api/src/events` | A change and its event are saved in one transaction. The event then creates analytics, notifications, email and webhook deliveries. |
| Sessions | `apps/api/src/auth`, `account` | A session belongs to one workspace, can be listed and revoked, and rotates its refresh token under a lock. |
| Startup and health | `config/env.ts`, `health` | Wrong configuration stops the API at startup. `/health/live`, `/health/ready` and a request id in every error. |

The migrations `20261222090000_sessions_grading_jobs_webhooks` and `20261223090000_lesson_revision` only add to the schema; the first also fills course slugs.

### 9.2 Features added

Grading with feedback; printable certificates with public verification; library files in lessons; Markdown and YouTube/Vimeo lessons; learner notifications and queued email; account and sessions page; email verification; signed webhooks; learner programs; bulk invitations (CSV) and bulk enrollment.

### 9.3 Verified by running

| Check | Before this work | Now |
|---|---|---|
| API unit tests | 24 passed | 65 passed |
| API integration tests | 140 (17 skipped when run without mail and storage) | 197 passed, 0 skipped |
| Web tests | 67 passed | 448 passed |
| Playwright | 17 passed | 28 passed |
| Known vulnerabilities, production dependencies | not recorded | 0 |
| Known vulnerabilities, all dependencies | 42 (4 critical) | 18, all moderate, all in Jest |

Before section 9.6 was added, the integration suite also passed with a pool of one database connection, so no transaction waits for a second one.

### 9.4 Behavior changes to know about

- API key scopes are enforced. A key without scopes keeps full instructor access.
- API keys cannot manage API keys, webhooks, accounts or workspace switching.
- A revoked session keeps its current access token for up to 15 minutes.
- A refresh token that was just replaced still works for 30 seconds, so two tabs do not sign each other out.
- Webhook signing secrets depend on `JWT_SECRET`. Changing it changes them.
- Deleting a media file that a lesson uses is refused (409).
- When no database connection is free the API answers 503 with `Retry-After`.
- Email verification is a reminder. `REQUIRE_EMAIL_VERIFICATION=true` makes it mandatory.

### 9.5 Still open

- The changed GitHub Actions workflow has not run.
- The remaining advisories come from the file search library inside Jest. They need a Jest release; the only automatic fix is a downgrade.
- The custom domain is stored but not used. Serving it needs DNS and certificates. The settings page says so.
- About 1440 `no-unsafe-*` warnings remain in API integration tests; `src` has none.
- No load test and no external penetration test were done.

### 9.6 Second pass

- **Editing clashes:** a lesson has a `revision` that goes up with every content change. `PATCH /modules/:id/lessons/:id` accepts it and answers 409 without saving when the lesson has moved on. The builder then offers to save only the changed fields or to load the other version. Clients that send no revision work as before.
- **Search engines and link previews:** titles, descriptions and preview images of academy pages are made on the web server (`apps/web/lib/public-metadata.ts`), cached for 60 seconds. Lessons that are not a free preview are marked `noindex`. In Docker the web server reaches the API through `API_INTERNAL_URL`.
- **Branding:** the primary color now also colors buttons and progress bars, the secondary color tints the welcome banner, and the favicon is used. Text on brand colors is black or white, whichever has more contrast.
- **Job queue:** the start time of a new job came from a different clock than the one the worker compares it with, so a job could wait for the next poll. Both now use the same clock.
- **Local services:** Mailpit and MinIO listen on this machine only. `INTEGRATIONS_BIND` opens them in `docker-compose.yml`.
- **Demo data:** the certificate belongs to a finished course, and "Module 1:" is no longer shown twice. Running the seed again repairs old rows.
- **Development tools:** `@nestjs/cli` and `@nestjs/schematics` 12, `@reticlehq/*` 4.3.
