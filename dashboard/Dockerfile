# Build context: the folder holding pnpm-workspace.yaml (see docker-compose.yml).
FROM node:22-alpine AS build
RUN corepack enable
WORKDIR /app
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY core/package.json core/
COPY backend/package.json backend/
COPY dashboard/package.json dashboard/
COPY vitest/package.json vitest/
COPY playwright/package.json playwright/
RUN pnpm install --frozen-lockfile --filter @eg/meter-dashboard
COPY core core
COPY dashboard dashboard
# The landing's canonical and link-preview tags point here.
ARG SITE_URL
ENV SITE_URL=$SITE_URL
RUN pnpm --filter @eg/meter-dashboard build

FROM nginx:1.27-alpine
COPY dashboard/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dashboard/dist /usr/share/nginx/html
EXPOSE 80
