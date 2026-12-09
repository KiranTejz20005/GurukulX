# GurukulX Codebase Audit

> **Update 2026-12-09:** Sections 1 to 6 are the original audit of `cms` @ `0bf3b92` and are kept as the baseline. Section 7 records what was remediated on branch `chore/cms-platform-completion` and how each item was re-checked.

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

## 7. Remediation status and re-verification

Re-checked on branch `chore/cms-platform-completion`. "Static" means confirmed by reading or grepping the code; "ran" means the command was executed in this re-check.

### 7.1 Commands run in this re-check

| Check | Result |
|---|---|
| `npm run check-types` (api + web) | passed |
| `npm run build` (api + web) | passed |
| `npm run lint` | 0 errors, 1195 `no-unsafe-*` warnings (rules downgraded from error to warning) |
| `npm run test -w web` (vitest) | 15 files, 67 tests passed on 4 of 5 runs; the first run exited non-zero and I did not capture its output, so a flake is possible and unexplained |
| `npm run test -w api` (unit) | no unit tests exist; jest exits 0 with `--passWithNoTests` |
| API integration suites (`test:e2e -w api`) and Playwright E2E | **not run**: no PostgreSQL and no Docker daemon on this machine. They exist (24 API suites, 9 Playwright specs) but their results here are unverified |
| GitHub Actions workflow | never executed |

### 7.2 Findings

| ID | Finding | Status | Evidence |
|---|---|---|---|
| C1 | No authentication | Fixed (static) | bcrypt passwords, JWT, rotating refresh tokens; reset token no longer returned. Backed by `auth.e2e-spec.ts` (not run here) |
| C2 | Authorization never enforced | Fixed (static) | `JwtAuthGuard` and `RolesGuard` registered as `APP_GUARD` in `auth.module.ts`; `x-user-role` is no longer read; public routes opt in with `@Public()` |
| C3 | Tenant isolation | Fixed (static) | `resolveWorkspaceId`, `resolveUserId`, `dev-*` and `demo-user` are gone from the API and web; the only `where: { id }` queries left are guarded by a prior scoped lookup (`lessons.service.ts`) or are the intentionally public widget embed |
| H1 | Plaintext API keys | Fixed (static) | only `keyHash: sha256(key)` is stored |
| H2 | CORS, DTOs, rate limiting | Fixed (static) | `helmet`, allow-list CORS in `app.setup.ts`, global `ThrottlerGuard`, DTO files per module |
| H3 | Analytics ingestion | Partly fixed | ingestion is validated and the country header is only trusted when `TRUSTED_PROXY=cloudflare`; the endpoint is still public by design, so it can still be spammed within the rate limit |
| M1 | Error filter leaks | Fixed (static) | non-HTTP errors map to fixed messages; 5xx are logged, not returned |
| M2 | Signup logic | Fixed (static) | signup always creates a new workspace with the user as ADMIN |
| L1 | Hard-coded web identity | Fixed (static) | `AuthProvider`, `lib/session.ts`, `proxy.ts` route guard; no `x-*` identity headers sent |
| 3.2 | SQLite, enums, indexes, cascades, migrations | Fixed (static) | `provider = "postgresql"`, `env("DATABASE_URL")`, 4 enums, 16 `@@index`, 45 `onDelete`, 3 migrations, seed idempotent |
| 3.3 | Duplication, pagination, committed build output | Mostly fixed | compiled `.js/.d.ts/.map` removed from `packages/database`; list endpoints paginate per `IMPLEMENTATION.md`; not every list endpoint was re-read |
| 3.3 | Placeholder tests | Replaced | placeholders deleted; there are still **no API unit tests**, only integration tests |
| 3.4 | Frontend | Mostly fixed | React Query, `error.tsx`, `loading.tsx`, `not-found.tsx`, `proxy.ts` added; hard-coded `3001` and `/gurukulx` URLs removed. **Still open:** `app/layout.tsx` keeps the `dangerouslySetInnerHTML` script; `packages/ui` and `packages/types` not consolidated |
| 3.4 | `any` usage | Improved, not eliminated | 39 non-test occurrences in api + web, down from about 63 |
| 3.5 | CI | Added, unverified | `.github/workflows/ci.yml`; API `lint` no longer mutates files (`lint:fix` is separate) |
| 3.6 | Docker and env | Fixed (static) | `USER node`, health checks, Postgres service with a volume, `NEXT_PUBLIC_API_URL` passed as a build arg, Windows path removed from `.env.example`; not rebuilt in this re-check (no Docker) |
| 3.7 | README accuracy | Rewritten | README now states the real feature set and its limits |

### 7.3 Remaining gaps

- API integration and Playwright results are unconfirmed in this re-check; run them against a disposable PostgreSQL before relying on the "Fixed" statuses above.
- About 1195 lint warnings remain because the `no-unsafe-*` rules were downgraded.
- No email verification on signup; refresh token is kept in `localStorage`.
- Not exercised against real providers: Cloudflare R2, a production SMTP service.
- Media size is capped near 2 GB (Int32 column) and the quota check is not atomic.
- Not browser-tested: forum reply UI, free-preview checkbox, drag-and-drop.
