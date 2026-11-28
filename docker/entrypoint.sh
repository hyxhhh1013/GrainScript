#!/bin/sh
set -e

mkdir -p /app/data/charts /app/data/attachments /app/papers

if [ -n "$DATABASE_URL" ]; then
  echo "[GrainScript] Syncing PostgreSQL schema with Prisma..."
  if [ -f /app/prisma/pre-push-clean.sql ]; then
    npx prisma db execute --file /app/prisma/pre-push-clean.sql --schema /app/prisma/schema.prisma || echo "[GrainScript] Warning: pre-push-clean.sql failed; continuing..."
  fi
  npx prisma db push --skip-generate || echo "[GrainScript] Warning: prisma db push failed; continuing startup."
  if [ "$SEED_DEMO" = "1" ] || [ "$SEED_DEMO" = "true" ]; then
    echo "[GrainScript] Seeding built-in demo dataset..."
    node /app/scripts/seed-demo.mjs || echo "[GrainScript] Warning: seed-demo failed; continuing startup."
  fi
fi

echo "[GrainScript] Starting server on port ${PORT:-3000}..."
exec node server.js
