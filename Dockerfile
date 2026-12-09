# syntax=docker/dockerfile:1.7
# GurukulX multi-target Dockerfile.  Targets: `api` and `web`.
#   docker build --target api -t gurukulx-api .
#   docker build --target web --build-arg NEXT_PUBLIC_API_URL=https://api.example.com -t gurukulx-web .
ARG NODE_VERSION=22
ARG PRISMA_VERSION=5.22.0

FROM node:${NODE_VERSION}-alpine AS base
RUN apk add --no-cache libc6-compat openssl
WORKDIR /app

# ---- all dependencies (dev included) for building -------------------------
FROM base AS deps
COPY package.json package-lock.json .npmrc ./
COPY apps/web/package.json apps/web/package.json
COPY apps/api/package.json apps/api/package.json
COPY packages/database/package.json packages/database/package.json
COPY packages/ui/package.json packages/ui/package.json
COPY packages/types/package.json packages/types/package.json
COPY packages/eslint-config/package.json packages/eslint-config/package.json
COPY packages/typescript-config/package.json packages/typescript-config/package.json
RUN --mount=type=cache,target=/root/.npm npm ci

# ---- production-only dependencies for the API ------------------------------
FROM base AS api-deps
ARG PRISMA_VERSION
COPY package.json package-lock.json .npmrc ./
COPY apps/api/package.json apps/api/package.json
COPY packages/database/package.json packages/database/package.json
RUN --mount=type=cache,target=/root/.npm \
    npm ci --omit=dev --workspace=api --workspace=database --include-workspace-root \
 && mkdir -p /opt/prisma && cd /opt/prisma \
 && npm init -y >/dev/null && npm install --no-audit --no-fund prisma@${PRISMA_VERSION}
COPY packages/database/prisma packages/database/prisma
# Generate the Prisma client into the production node_modules (CLI lives in /opt/prisma only).
RUN /opt/prisma/node_modules/.bin/prisma generate --schema packages/database/prisma/schema.prisma

# ---- build API --------------------------------------------------------------
FROM deps AS build-api
COPY packages/database packages/database
COPY apps/api apps/api
RUN npx prisma generate --schema packages/database/prisma/schema.prisma
RUN npm run build --workspace=api

# ---- build web --------------------------------------------------------------
FROM deps AS build-web
ARG NEXT_PUBLIC_API_URL=http://localhost:3005
ENV NEXT_PUBLIC_API_URL=${NEXT_PUBLIC_API_URL} NEXT_TELEMETRY_DISABLED=1
COPY packages packages
COPY apps/web apps/web
RUN npm run build --workspace=web

# ---- API runtime -----------------------------------------------------------
FROM base AS api
ARG PRISMA_VERSION
ENV NODE_ENV=production PORT=3005 PRISMA_SCHEMA=/app/packages/database/prisma/schema.prisma
COPY --from=api-deps --chown=node:node /app/node_modules ./node_modules
COPY --from=api-deps --chown=node:node /app/apps/api/node_modules ./apps/api/node_modules
COPY --from=api-deps --chown=node:node /opt/prisma /opt/prisma
COPY --from=api-deps --chown=node:node /app/package.json ./package.json
COPY --from=build-api --chown=node:node /app/packages/database ./packages/database
COPY --from=build-api --chown=node:node /app/apps/api/package.json ./apps/api/package.json
COPY --from=build-api --chown=node:node /app/apps/api/dist ./apps/api/dist
COPY --chown=node:node docker/api-entrypoint.sh /usr/local/bin/api-entrypoint.sh
RUN chmod +x /usr/local/bin/api-entrypoint.sh
USER node
WORKDIR /app/apps/api
EXPOSE 3005
HEALTHCHECK --interval=15s --timeout=5s --start-period=40s --retries=5 \
  CMD wget -qO- "http://127.0.0.1:${PORT}/health" >/dev/null || exit 1
ENTRYPOINT ["api-entrypoint.sh"]
CMD ["node", "dist/main"]

# ---- Web runtime (Next.js standalone output) --------------------------------
FROM base AS web
ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0 NEXT_TELEMETRY_DISABLED=1
COPY --from=build-web --chown=node:node /app/apps/web/.next/standalone ./
COPY --from=build-web --chown=node:node /app/apps/web/.next/static ./apps/web/.next/static
COPY --from=build-web --chown=node:node /app/apps/web/public ./apps/web/public
USER node
WORKDIR /app/apps/web
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=5 \
  CMD wget -qO- "http://127.0.0.1:${PORT}/" >/dev/null || exit 1
CMD ["node", "server.js"]
