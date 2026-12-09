#!/bin/sh
set -e
# Apply pending migrations before the API starts (idempotent). Set SKIP_MIGRATIONS=true to disable.
if [ "${SKIP_MIGRATIONS:-false}" != "true" ]; then
  echo "[entrypoint] prisma migrate deploy"
  /opt/prisma/node_modules/.bin/prisma migrate deploy --schema "${PRISMA_SCHEMA:-/app/packages/database/prisma/schema.prisma}"
fi
exec "$@"
