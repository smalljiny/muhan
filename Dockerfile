# syntax=docker/dockerfile:1
# 운영용 이미지. compose.prod.yml이 server와 web 단계를 빌드한다. 개발용은 Dockerfile.dev다.
# pnpm이 만드는 링크는 상대 경로라 모든 단계의 작업 폴더가 /app으로 같아야 한다.

FROM node:24-slim AS base
ENV CI=true COREPACK_ENABLE_DOWNLOAD_PROMPT=0
WORKDIR /app
# 의존성 목록만 먼저 담아, 소스만 바뀌면 설치한 층을 다시 쓴다.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/client/package.json packages/client/
COPY packages/port/package.json packages/port/
COPY packages/server/package.json packages/server/
COPY packages/shared/package.json packages/shared/
# pnpm의 버전은 package.json의 packageManager를 따른다.
RUN corepack enable && corepack install

FROM base AS build
RUN pnpm install --frozen-lockfile
COPY tsconfig.base.json ./
COPY packages/ packages/
RUN pnpm --filter shared build && pnpm --filter server build && pnpm --filter client build

# server와 그것이 쓰는 shared의 운영 의존성만 설치한다.
FROM base AS prod-deps
RUN pnpm install --frozen-lockfile --prod --filter 'server...'

FROM node:24-slim AS server
ENV NODE_ENV=production
WORKDIR /app
# 파일의 주인은 root다. 서버가 자기 코드를 고치지 못한다.
COPY --from=prod-deps /app/node_modules node_modules
COPY --from=prod-deps /app/packages/server packages/server
COPY --from=prod-deps /app/packages/shared packages/shared
COPY --from=build /app/packages/server/dist packages/server/dist
COPY --from=build /app/packages/shared/dist packages/shared/dist
# 서버는 dist의 자리에서 거슬러 올라간 경로로 data를 읽는다.
COPY data/ data/
USER node
EXPOSE 3000
# 셸이나 pnpm을 거치지 않아 종료 신호가 서버에 바로 닿는다.
CMD ["node", "packages/server/dist/index.js"]

FROM caddy:2-alpine AS web
COPY deploy/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /app/packages/client/dist /srv
