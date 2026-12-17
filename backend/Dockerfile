FROM node:18-alpine

WORKDIR /usr/src/app

RUN npm install -g pnpm@10.10.0

COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile

COPY . .
RUN pnpm run build

CMD ["sh", "-c", "node dist/src/migrate && node dist/src/seeder seed:usage-test && exec node dist/src/main"]
