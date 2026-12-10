# GurukulX

A multi-tenant learning management system (LMS) in a Turborepo monorepo: author courses, invite learners, track progress, and run communities, all scoped per workspace.

## Contents

- [Features](#features)
- [Repository layout](#repository-layout)
- [Quick start (Docker)](#quick-start-docker)
- [Local development](#local-development)
- [Configuration](#configuration)
- [Database](#database)
- [Testing and CI](#testing-and-ci)
- [Architecture and security](#architecture-and-security)
- [Integrations and known limits](#integrations-and-known-limits)
- [Production checklist](#production-checklist)

## Features

- **Workspaces and roles**: users join workspaces as `ADMIN`, `INSTRUCTOR` or `STUDENT`; membership is re-checked on every request.
- **Authoring**: courses, modules, lessons, quizzes, programs and tags, with a visual page builder.
- **Learning**: public catalog, enrollment, lesson player, quizzes, persisted progress, certificates.
- **Community**: forums with replies, notifications, embeddable widgets.
- **Audience**: email invitations, member management, password recovery by emailed link.
- **Insights**: analytics, dashboard stats, compliance tracking.
- **Platform**: hashed workspace API keys, S3-compatible media uploads with signed URLs and quotas.

## Repository layout

| Path | Stack / purpose |
|---|---|
| `apps/api` | NestJS 11, Prisma 5, PostgreSQL, JWT auth, nodemailer (SMTP), AWS SDK v3 (S3) |
| `apps/web` | Next.js 16 (App Router), React 19, Tailwind, TanStack Query |
| `packages/database` | Prisma schema, migrations, idempotent demo seed |
| `packages/ui`, `types`, `eslint-config`, `typescript-config` | shared packages |
| `e2e/` | Playwright scenarios against real services |
| `docker/`, `Dockerfile`, `docker-compose*.yml` | container images and stacks |

Requirements: Node 22, npm 11, Docker.

## Quick start (Docker)

```bash
cp .env.example .env
# set JWT_SECRET (>= 32 random chars, e.g. `openssl rand -base64 48`) and POSTGRES_PASSWORD
docker compose up -d --build
```

- Web: http://localhost:3000 (`WEB_PORT`), API: http://localhost:3005 (`API_PORT`), PostgreSQL: `127.0.0.1:5434` (`DB_PORT`).
- The API container runs `prisma migrate deploy` on start. Data lives in the `gurukulx_pgdata` volume; `docker compose down -v` deletes it.
- `NEXT_PUBLIC_API_URL` is baked into the web bundle at build time and must be the URL the browser uses to reach the API. Changing it needs `docker compose build web`.
- Images run as non-root with health checks (`GET /health` on the API, `GET /` on web).
- Optional MinIO (S3) and Mailpit (SMTP): `docker compose --profile integrations up -d`, then point `.env` at them.
- Signup is open (`POST /auth/signup` creates a user and workspace). For demo data run `DATABASE_URL=postgresql://gurukulx:<POSTGRES_PASSWORD>@localhost:5434/gurukulx npm run db:seed`.

## Local development

```bash
npm ci
docker compose -f docker-compose.dev.yml up -d   # PostgreSQL :5434, Mailpit :1025/:8025, MinIO :9000/:9001
cp .env.example .env                             # the API reads process.env; export these in your shell
export DATABASE_URL=postgresql://gurukulx:gurukulx@localhost:5434/gurukulx JWT_SECRET=$(openssl rand -base64 48)
npm run db:generate
npm run db:migrate:deploy
npm run db:seed          # optional
npm run dev              # web :3000, API :3005
```

Demo logins (password `SEED_ADMIN_PASSWORD`, default `Password123!` outside production): `admin@`, `instructor@`, `student@gurukulx.dev` in "GurukulX Academy" and the same roles at `globex.dev` in "Globex Learning". `student@gurukulx.dev` is also a Globex student, which exercises workspace switching.

## Configuration

`.env.example` is the single template. Main variables:

| Variable | Used by | Notes |
|---|---|---|
| `DATABASE_URL` | API, Prisma, seed | PostgreSQL URL (compose builds it from `POSTGRES_*`) |
| `JWT_SECRET` | API | required, >= 32 chars, must not start with `your_` |
| `PORT`, `WEB_URL`, `CORS_ORIGINS`, `TRUSTED_PROXY` | API | port (3005), link base for emails, CORS allow-list, `cloudflare` to trust `cf-ipcountry` |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_SECURE`, `SMTP_FROM_EMAIL`, `SMTP_FROM_NAME` | API | without `SMTP_HOST` sending fails and the API reports `emailSent:false` |
| `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_FORCE_PATH_STYLE` | API | `R2_*` aliases accepted; without storage, uploads return 503 |
| `MEDIA_MAX_BYTES`, `MEDIA_MAX_PRESIGNED_BYTES`, `MEDIA_WORKSPACE_LIMIT_BYTES` | API | upload limits |
| `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_WEB_URL`, `NEXT_DIST_DIR` | web | API URL (build time), share-link origin, build dir |
| `POSTGRES_*`, `WEB_PORT`, `API_PORT`, `DB_PORT` | compose | |
| `SEED_ADMIN_PASSWORD`, `SEED_DEMO`, `SEED_API_KEY` | seed | |
| `TEST_DATABASE_URL`, `E2E_*` | tests | see below |

## Database

PostgreSQL only. Schema in `packages/database/prisma/schema.prisma`, migrations in `packages/database/prisma/migrations`.

| Command (repo root) | Purpose |
|---|---|
| `npm run db:generate` | `prisma generate` |
| `npm run db:migrate:deploy` | apply pending migrations (Docker and CI) |
| `npm run db:migrate:dev` | create/apply a migration in development |
| `npm run db:seed` | idempotent demo seed |

The seed upserts on natural keys, so repeated runs do not duplicate rows, and never overwrites existing passwords. In production it refuses to run unless `SEED_DEMO=true` and `SEED_ADMIN_PASSWORD` is set.

## Testing and CI

```bash
npm run test -w api          # unit tests
npm run test:e2e -w api      # integration: real Nest app + real PostgreSQL
npm run test -w web          # vitest
npm run lint && npm run check-types && npm run build
npm run e2e:install && npm run e2e   # Playwright
```

API tests create uniquely named data and never truncate; use a disposable database (`TEST_DATABASE_URL`, falling back to `DATABASE_URL`).

**Playwright** (`e2e/`, `playwright.config.ts`) drives real Chromium against the real API, PostgreSQL, Mailpit and MinIO: signup, login, emailed recovery, invitations, roles, authoring, enrollment, quizzes, progress, analytics, media upload, API keys, tenant isolation, route protection and member management. Prerequisites and `E2E_*` overrides are documented in `playwright.config.ts`; `docker-compose.dev.yml` supplies the services. `E2E_SKIP_BUILD=1` and `E2E_REUSE_SERVER=1` speed up reruns.

**CI** (`.github/workflows/ci.yml`): lint, type check, API unit and integration tests, web tests, build, migrations (clean deploy, drift check, double seed), Docker builds, and Playwright E2E with report upload.

## Architecture and security

- The browser calls the API directly (CORS, bearer token); there is no server-side proxy.
- The API is one NestJS app of feature modules (auth, workspaces, audience, courses, modules, lessons, enrollments, programs, tags, forums, widgets, media, api-keys, analytics, compliance, stats, dash, notifications, public, mail, storage). State lives in PostgreSQL; media in S3.
- Identity comes only from a verified JWT (`Authorization: Bearer`, 15 min) or a workspace API key (`x-api-key: gk_live_...`, SHA-256 hash stored). Headers like `x-user-id` are ignored.
- Refresh tokens are opaque, hashed and rotated on use; reuse revokes the family. Browsers receive them only as an `httpOnly`, `SameSite=Lax` cookie (never in the response body), and cookie-based refresh requires an allowed `CORS_ORIGINS` origin. The web app and API must therefore be on the same site. Non-browser clients get the token in the body.
- Passwords use bcrypt (8-128 chars, one uppercase, one digit). Reset and invite tokens are random, hashed and single use.
- A global guard re-checks membership and role on every request; cross-tenant ids return 404; API keys never act as ADMIN.
- `helmet`, strict CORS, global validation (`whitelist`, `forbidNonWhitelisted`), sanitized errors, rate limiting (10/min per IP on auth routes).
- Uploads: type allow-list, size and per-workspace quota, short-lived signed download URLs.

## Integrations and known limits

- Mail: generic SMTP; failures are reported to the caller. No retry queue.
- Storage: any S3 API (AWS, R2, MinIO). The bucket must already exist and allow `PUT` from the web origin via CORS.
- The `mcp` and `zapier` dashboard pages are informational; no Zapier or MCP server ships here.
- No OAuth/social login, payments or video transcoding.
- Reticle (`@reticlehq/*`) is a dev-time verification tool, never loaded in production builds.

## Production checklist

1. Unique strong `JWT_SECRET` and `POSTGRES_PASSWORD`.
2. Terminate TLS in front of both services; set `WEB_URL`, `CORS_ORIGINS` and the `NEXT_PUBLIC_API_URL` build arg to public https URLs (the API trusts one proxy hop).
3. Do not expose PostgreSQL publicly.
4. Configure SMTP, or invites and resets cannot be delivered.
5. Use a private S3 bucket with CORS for your web origin.
6. Leave `SEED_DEMO` unset.
7. Back up the database; migrations run at API start (`SKIP_MIGRATIONS=true` disables this).
8. Run lint, type checks and all test suites in CI before deploying.
