#!/bin/sh
set -e

mkdir -p /app/data/charts /app/data/attachments /app/papers

if [ -n "$DATABASE_URL" ]; then
  echo "[GrainScript] Syncing PostgreSQL schema with Prisma..."
  npx prisma db push --skip-generate || echo "[GrainScript] Warning: prisma db push failed; continuing startup."
fi

echo "[GrainScript] Starting server on port ${PORT:-3000}..."
exec node server.js
