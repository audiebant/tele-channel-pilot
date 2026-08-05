# syntax=docker/dockerfile:1

# Base image is overridable for registries that mirror docker.io (build arg
# NODE_IMAGE); see docker-compose.prod.yml IMAGE_REGISTRY.
ARG NODE_IMAGE=node:22-alpine

# ---- deps: install + generate Prisma client ----
FROM ${NODE_IMAGE} AS deps
WORKDIR /app
COPY package*.json ./
# schema must be present before `npm install`, whose postinstall runs
# `prisma generate`.
COPY prisma ./prisma
# `npm install` (not `ci`) so the image reconciles any minor lockfile drift
# across npm patch versions; the lockfile still pins versions.
RUN npm install --no-audit --no-fund
RUN npx prisma generate

# ---- builder: compile the Next.js standalone bundle ----
FROM ${NODE_IMAGE} AS builder
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
# NEXT_PUBLIC_* are inlined into the client bundle at build time, so they must
# be supplied as build args (one image per deployment domain).
ARG NEXT_PUBLIC_TELEGRAM_BOT_USERNAME=""
ARG NEXT_PUBLIC_APP_URL=""
ENV NEXT_PUBLIC_TELEGRAM_BOT_USERNAME=$NEXT_PUBLIC_TELEGRAM_BOT_USERNAME
ENV NEXT_PUBLIC_APP_URL=$NEXT_PUBLIC_APP_URL
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npx prisma generate && npm run build

# ---- runner: minimal standalone image ----
FROM ${NODE_IMAGE} AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3000
ENV HOSTNAME=0.0.0.0
# Prisma's query engine on Alpine needs openssl + libc6-compat
RUN apk add --no-cache openssl libc6-compat

# Standalone server (entry) + its traced node_modules
COPY --from=builder /app/.next/standalone ./
# Static assets + public not included by standalone tracing
COPY --from=builder /app/.next/static ./.next/static
COPY --from=builder /app/public ./public
# Prisma generated engine (the binary under node_modules/.prisma isn't traced)
COPY --from=builder /app/node_modules/.prisma ./node_modules/.prisma

EXPOSE 3000
CMD ["node", "server.js"]
