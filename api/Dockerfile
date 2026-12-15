# Production image for the API (any container host). Build from the repo root:
#   docker build -f api/Dockerfile -t taskflow-api .
#   docker run -p 4000:4000 --env-file api/.env taskflow-api
FROM node:22-alpine
RUN apk add --no-cache openssl && corepack enable
WORKDIR /app

COPY pnpm-lock.yaml pnpm-workspace.yaml package.json tsconfig.base.json ./
COPY api/package.json api/
RUN pnpm install --frozen-lockfile --prod=false --filter api...

COPY api api
RUN pnpm --filter api build

ENV NODE_ENV=production PORT=4000
EXPOSE 4000
USER node
CMD ["pnpm", "--filter", "api", "start:prod"]
