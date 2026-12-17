# Build context: the folder holding pnpm-workspace.yaml (see docker-compose.yml).
FROM node:22-alpine
RUN corepack enable
WORKDIR /app
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY core/package.json core/
COPY backend/package.json backend/
COPY dashboard/package.json dashboard/
COPY vitest/package.json vitest/
COPY playwright/package.json playwright/
RUN pnpm install --frozen-lockfile --filter @eg/meter-core --filter @eg/meter-backend
COPY core core
COPY backend backend
RUN pnpm --filter @eg/meter-core build && pnpm --filter @eg/meter-backend build
WORKDIR /app/backend
# Migrate, seed (plans always; demo data unless SEED_DEMO=false), then serve.
CMD ["sh", "-c", "node dist/src/migrate && node dist/src/seeder seed:demo && exec node dist/src/main"]
