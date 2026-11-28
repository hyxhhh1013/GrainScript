# ==============================================================================
# GrainScript — Multi-stage Production Dockerfile (Next.js Standalone + Python)
# ==============================================================================
FROM node:22-bookworm-slim AS deps
WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json ./
COPY prisma ./prisma
RUN npm ci --legacy-peer-deps

# ---- Build Stage ----
FROM node:22-bookworm-slim AS builder
WORKDIR /app

COPY --from=deps /app/node_modules ./node_modules
COPY . .

# Build-time public flags (enable full Agent workbench experience by default)
ARG NEXT_PUBLIC_AGENT_ENABLED=1
ARG NEXT_PUBLIC_AGENT_WRITE_ENABLED=1
ARG NEXT_PUBLIC_SITE_NAME=禾书耕文
ARG NEXT_PUBLIC_SITE_ENGLISH_NAME=GrainScript
ARG NEXT_PUBLIC_ORG_NAME=证据驱动科研写作工作台

ENV NEXT_PUBLIC_AGENT_ENABLED=$NEXT_PUBLIC_AGENT_ENABLED \
    NEXT_PUBLIC_AGENT_WRITE_ENABLED=$NEXT_PUBLIC_AGENT_WRITE_ENABLED \
    NEXT_PUBLIC_SITE_NAME=$NEXT_PUBLIC_SITE_NAME \
    NEXT_PUBLIC_SITE_ENGLISH_NAME=$NEXT_PUBLIC_SITE_ENGLISH_NAME \
    NEXT_PUBLIC_ORG_NAME=$NEXT_PUBLIC_ORG_NAME \
    NEXT_TELEMETRY_DISABLED=1

RUN npx prisma generate && npm run build

# ---- Runtime Stage ----
FROM node:22-bookworm-slim AS runner
WORKDIR /app

ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    PYTHON_CMD=python3 \
    GRAINSCRIPT_DATA_ROOT=/app

# Install Python scientific plotting runtime + OpenSSL for Prisma
RUN apt-get update && apt-get install -y --no-install-recommends \
      openssl ca-certificates python3 python3-pip \
      python3-matplotlib python3-numpy python3-pandas python3-scipy python3-openpyxl \
  && rm -rf /var/lib/apt/lists/*

# Optional: pass `--build-arg INSTALL_PLAYWRIGHT=true` to bundle Chromium for server-side PDF export
ARG INSTALL_PLAYWRIGHT=false
RUN if [ "$INSTALL_PLAYWRIGHT" = "true" ]; then \
      npx playwright install --with-deps chromium; \
    fi

# Standalone Next.js output
COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static
COPY --from=builder /app/public ./public

# Prisma schema & CLI (for automatic schema sync on container startup)
COPY --from=builder /app/prisma ./prisma
COPY --from=builder /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=builder /app/node_modules/prisma ./node_modules/prisma
COPY --from=builder /app/node_modules/@prisma ./node_modules/@prisma

# Python figure scripts, demo dataset, XRD reference data & startup entrypoint
COPY --from=builder /app/scripts ./scripts
COPY --from=builder /app/examples ./examples
COPY --from=builder /app/data/xrd ./data/xrd
COPY docker/entrypoint.sh /app/entrypoint.sh
RUN chmod +x /app/entrypoint.sh && sed -i 's/\r$//' /app/entrypoint.sh

EXPOSE 3000

ENTRYPOINT ["/app/entrypoint.sh"]
