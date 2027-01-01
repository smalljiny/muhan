# Implementation Plan: production-docker-stack

## Overview

서버 한 대에서 게임을 돌릴 운영용 Docker 구성(`Dockerfile`, `compose.prod.yml`, `deploy/`), 그 구성을 비밀 값 없이 확인하는 검사(`deploy/smoke.sh`), CI job `deploy-smoke`, 운영 문서(`docs/deploy.md`)를 만든다. MongoDB, 게임 서버, 웹의 차례로 한 겹씩 쌓는다. 겹마다 검사를 먼저 더해 실패하는 것을 본 뒤 구성을 만든다. `packages/`의 코드, 의존성, 개발용 `Dockerfile.dev`와 `docker-compose.yml`은 바꾸지 않는다.

## Spec Reference

> Based on: `docs/topics/production-docker-stack/spec.md`

| 목표 | Story |
|---|---|
| G1 한 명령으로 뜨고 한 HTTPS 주소에서 모두 된다 | 1(트랜잭션), 2(서버, 필수 값), 3(웹) |
| G2 여는 포트, 이미지 내용, 사용자 | 1, 2, 3 |
| G3 DB가 남고 저장을 마친 뒤 끝난다 | 1, 2 |
| G4 백업과 복구 | 4, 6 |
| G5 비밀 값 없는 검사와 CI | 1~5 |

### 모든 Story에 적용하는 것

**P1. 저장소 검사.** 커밋 전에 아래가 차례로 모두 종료 코드 0이다. 아래에서 "P1 통과"로 적는다. `deps:check`와 `knip`은 CI와 같이 빌드보다 먼저 돌린다.

```bash
pnpm deps:check && pnpm knip && pnpm build && pnpm type-check && pnpm lint && pnpm test
```

**P2. 바꾸지 않는 파일.** `git diff --stat develop -- packages data package.json pnpm-lock.yaml eslint.config.js Dockerfile.dev docker-compose.yml`의 출력이 비어 있다.

**P3. 남의 것을 건드리지 않는다.**

- `compose.prod.yml`의 맨 위에 `name: muhan-prod`를 둔다. 없으면 프로젝트 이름이 폴더 이름(`muhan`)이 되어 개발용 compose의 컨테이너를 바꿔 버린다.
- 검사의 프로젝트 이름은 `muhan-smoke-$$`이고 `-p`로 준다. 모든 compose 호출은 이 이름을 붙이는 함수 하나(`dc`)를 거친다.
- 정리는 `dc down -v --rmi local`이다. `--rmi local`은 이 프로젝트가 빌드한 이미지만 지운다. 이를 위해 `compose.prod.yml`의 빌드하는 서비스에 `image:`를 두지 않는다. 두면 검사가 운영 이미지를 덮어쓴다.
- `docker system prune`, `docker volume prune`, `docker image prune`과 이름을 직접 적은 `docker rm`은 쓰지 않는다.

**P4. 셸 구문.** macOS의 `/bin/bash` 3.2와 Ubuntu에서 모두 돈다.

- 쓰지 않는 것: `declare -A`, `mapfile`, `${v,,}`, `wait -n`, `timeout`, `grep -P`, `sed -i`, `date +%N`, `readlink -f`.
- `$( … )` 안에 heredoc을 넣지 않는다. bash 3.2가 따옴표를 잘못 읽는다.
- `set -euo pipefail`에서 빈 배열을 펼치지 않는다. `set -x`는 쓰지 않는다.
- 기다리는 반복문은 `SECONDS`로 기한을 두고, `curl`에는 `--max-time`과 `--noproxy '*'`를 준다.

**P5. 비밀 값.** 커밋하는 파일, 검사의 출력, CI의 로그에 실제 도메인, 비밀 값, 로컬 경로를 넣지 않는다.

## Story List

### [x] Story 1: 복제셋 MongoDB와 검사의 뼈대

- **Type**: infra
- **Goal**: 트랜잭션이 되는 한 대짜리 복제셋을 `compose.prod.yml`에 두고, 자기 것만 만들고 지우는 검사 스크립트로 확인한다.
- **Tasks**:
  - [x] T1.1 — deploy/smoke.sh의 뼈대를 쓴다
    - 첫머리: `#!/usr/bin/env bash`, `set -euo pipefail`. 저장소 루트는 `cd "$(dirname "$0")/.." && pwd`로 구한다.
    - 시작할 때 `docker compose version`과 `node`가 되는지 보고, 안 되면 필요한 것을 알리고 멈춘다.
    - 셸에 있는 값은 `--env-file`보다 우선하므로 먼저 지운다: `SITE_ADDRESS`, `FIREBASE_PROJECT_ID`, `FIREBASE_WEB_API_KEY`, `FIREBASE_AUTH_DOMAIN`, `FIREBASE_KEY_FILE`, `MONGODB_DB_NAME`, `LOG_LEVEL`, `COMPOSE_FILE`, `COMPOSE_PROFILES`, `COMPOSE_PROJECT_NAME`, `COMPOSE_ENV_FILES`.
    - `WORK="$(mktemp -d)"`에 `smoke.env`를 쓴다. `dc`는 `docker compose --env-file "$WORK/smoke.env" -p "$PROJECT" -f "$ROOT/compose.prod.yml" "$@"`이다. 이렇게 하면 루트의 `.env`(운영 값)를 읽지 않는다.
    - 확인 함수는 `ok - <이름>`이나 `not ok - <이름>: <기대와 실제>`를 찍고, 어긋나면 바로 끝낸다.
    - `trap cleanup EXIT`와 `trap 'exit 130' INT`, `trap 'exit 143' TERM`을 둔다. `cleanup`은 종료 코드를 먼저 담고, 실패했으면 로그를 남기고, `dc down -v --rmi local` 뒤 `$WORK`를 지우고, 담아 둔 코드로 끝낸다. 정리에 실패하면 프로젝트 이름을 찍고 0이 아닌 코드로 끝낸다.
    - 실패 로그는 `dc ps -a`와 `dc logs --no-color --timestamps`다. `SMOKE_LOG_DIR`이 있으면 그 폴더의 `compose.log`에, 없으면 서비스마다 마지막 50줄을 표준 오류에 쓴다. `docker inspect` 전체와 `compose config` 전체는 환경 변수가 들어 있으므로 찍지 않는다.
  - [x] T1.2 — MongoDB 확인을 smoke.sh에 쓰고 실패하는 것을 본다
    - `dc up -d --build --wait --wait-timeout 300`이 성공한다.
    - 트랜잭션: `mongo` 컨테이너의 `mongosh 'mongodb://mongo:27017/?replicaSet=rs0'`로 `muhan.smoke_check`에 `{ _id: 'kept' }`를 트랜잭션 안에서 넣고 커밋한 뒤, 세션 밖에서 읽는다. 게임 서버와 같은 URI라 구성원 주소도 함께 확인한다.
    - 포트: `mongo` 컨테이너의 `.HostConfig.PortBindings`가 비어 있다.
    - 지속: `rs.conf().settings.replicaSetId`를 적어 두고 `dc stop`, `dc down`, `dc up`을 한다. 멈춘 `mongo`의 종료 코드가 0이고(137이면 강제 종료다), 문서가 남아 있고, `replicaSetId`가 같다.
    - 이 시점에는 `compose.prod.yml`이 없으므로 `bash deploy/smoke.sh`가 실패한다. 실패 출력을 Story 보고에 적는다.
  - [x] T1.3 — compose.prod.yml에 mongo 서비스를 쓴다
    - `image: mongo:7`, `command: ['mongod', '--replSet', 'rs0', '--bind_ip_all']`, `restart: unless-stopped`, `ports` 없음.
    - 볼륨: `mongo_data:/data/db`, `mongo_config:/data/configdb`. 이미지가 둘을 모두 볼륨으로 선언하므로 이름을 주지 않으면 만들 때마다 이름 없는 볼륨이 쌓인다.
    - 네트워크: `data`(`internal: true`)에만 둔다.
    - `stop_grace_period: 60s`. 복제셋의 primary는 종료 신호를 받은 뒤 물러나기를 기다려 Docker의 기본 10초를 넘길 수 있다.
    - 로그는 확장 필드 `x-logging`(`json-file`, `max-size: '10m'`, `max-file: '5'`)을 앵커로 나눠 쓴다.
    - 준비 검사. 처음이면 복제셋을 만들고, 이미 있으면 그대로 두며, 쓰기를 받을 때만 성공한다. 처음 만든 번의 검사는 실패해도 되고 다음 번에 성공한다.

      ```yaml
      healthcheck:
        test:
          - CMD
          - mongosh
          - --quiet
          - --eval
          - |
            try {
              rs.status()
            } catch (error) {
              if (error.codeName !== 'NotYetInitialized') throw error
              rs.initiate({ _id: 'rs0', members: [{ _id: 0, host: 'mongo:27017' }] })
            }
            if (!db.hello().isWritablePrimary) quit(1)
        interval: 30s
        timeout: 10s
        retries: 3
        start_period: 60s
        start_interval: 2s
      ```

    - 구성원 주소를 `localhost`로 두면 드라이버가 복제셋을 찾은 뒤 자기 컨테이너로 붙어 실패한다. 서비스 이름 `mongo`를 쓴다.
  - [x] T1.4 — 검사가 통과하고 자기 것만 지우는 것을 확인한다
- **Completion Criteria**:
  - [x] `/bin/bash -n deploy/smoke.sh`가 macOS에서 종료 코드 0이다
  - [x] T1.2의 시점에 `bash deploy/smoke.sh`가 0이 아닌 코드로 끝난 출력이 Story 보고에 있다
  - [x] T1.3 뒤 `bash deploy/smoke.sh`가 종료 코드 0이고, 트랜잭션, 포트, 지속, `mongo`의 종료 코드 0, 같은 `replicaSetId`의 `ok` 줄이 나온다
  - [x] `docker compose -f compose.prod.yml config --format json`에서 `name`이 `muhan-prod`이고 `services.mongo`에 `ports`가 없다
  - [x] 검사를 돌리기 전과 후의 `docker ps -a --format '{{.Names}}' | sort`, `docker volume ls -q | sort`가 같다
  - [x] `SMOKE_LOG_DIR`을 주고 트랜잭션 확인의 기대 값을 잠깐 틀리게 바꿔 돌리면 0이 아닌 코드로 끝나고, `compose.log`가 생기고, `docker ps -aq --filter name=muhan-smoke-`와 `docker volume ls -q --filter name=muhan-smoke-`의 출력이 비어 있다. 바꾼 값은 되돌린다
  - [x] P1 통과, P2의 출력이 비어 있다
- **Done**: 119a4d0143d24981df5d403ea7e78d2b7ccab9e7
- **Commit**: `feat(build): 운영용 MongoDB 복제셋과 그 검사를 더한다`
  ```
  은행이 트랜잭션을 쓰므로 한 대짜리 복제셋으로 띄운다.
  검사는 자기 프로젝트 이름으로 띄우고 자기가 만든 것만 지운다.
  ```

### [x] Story 2: 게임 서버 이미지와 서비스

- **Type**: infra
- **Goal**: 소스와 개발 의존성 없이 root가 아닌 사용자로 도는 게임 서버를 운영 구성에 더한다.
- **Tasks**:
  - [x] T2.1 — 검사용으로 겹치는 deploy/compose.smoke.yml을 쓴다
    - `server.environment`만 덮는다: `NODE_ENV: test`, `DEV_LOGIN_ENABLED: 'true'`, `DEV_SEED_COOKIE: dev-seed-session-cookie`, `DEV_SEED_ACCOUNT_ID: dev-account-1`, `WS_ALLOWED_ORIGINS: https://localhost:${SMOKE_HTTPS_PORT:?}`. 시드 값은 개발용 compose와 같으며 비밀이 아니다.
    - `smoke.sh`의 `dc`에 `-f "$ROOT/deploy/compose.smoke.yml"`을 더한다.
    - `smoke.env`에 `SITE_ADDRESS=localhost`, 가짜 Firebase 세 값, `FIREBASE_KEY_FILE=$WORK/firebase-key.json`(내용 `{}`, 권한 644), `SMOKE_HTTP_PORT`, `SMOKE_HTTPS_PORT`를 더한다.
    - 빈 포트 둘은 `node -e`로 `127.0.0.1`의 0번 포트 둘을 동시에 열어 번호를 받은 뒤 닫아 얻는다.
  - [x] T2.2 — 서버 확인을 smoke.sh에 더하고 실패하는 것을 본다
    - 필수 값: `SITE_ADDRESS`, `FIREBASE_PROJECT_ID`, `FIREBASE_WEB_API_KEY`, `FIREBASE_AUTH_DOMAIN`, `FIREBASE_KEY_FILE`을 하나씩 비운 env 파일로 `docker compose --env-file <파일> -f compose.prod.yml config -q`를 돌린다. 다섯 번 모두 0이 아닌 코드이고 표준 오류에 그 이름이 있다. 스택을 띄우기 전에 한다.
    - 준비: `up --wait`가 끝나면 `server`의 상태가 `healthy`다.
    - 포트: `server`의 `.HostConfig.PortBindings`가 비어 있다.
    - 사용자: `dc exec -T server id -u`가 `1000`이다.
    - 이미지: 컨테이너에서 `/app/packages/*/src`가 없다. `/app/node_modules/.pnpm`에 `tsx@*`, `vitest@*`, `typescript@*`, `vite@*`가 없다. `node_modules`를 뺀 `/app`에 `.env`, `.env.*`, `.secrets`가 없다. 이미지의 `.Config.Env`에 `FIREBASE`와 `GOOGLE`로 시작하는 이름이 없다.
    - 운영 명령: `dc exec -T server node packages/server/dist/ops/nameCheckMain.js check`가 종료 코드 0이다.
    - 종료: `dc stop server`에 걸린 시간이 60초보다 짧고 컨테이너의 `.State.ExitCode`가 0이다. 다시 띄우면 `healthy`가 된다.
  - [x] T2.3 — Dockerfile의 build, prod-deps, server 단계를 쓴다
    - 공통: `node:24-slim`, `WORKDIR /app`, `ENV CI=true COREPACK_ENABLE_DOWNLOAD_PROMPT=0`. 루트 `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, 네 패키지의 `package.json`을 먼저 복사하고 `corepack enable && corepack install`을 돌린다. pnpm의 버전은 `packageManager`에서 읽고 Dockerfile에 적지 않는다.
    - `build`: `pnpm install --frozen-lockfile` 뒤 소스를 복사하고 `shared`, `server`를 차례로 빌드한다. `client`는 Story 3에서 더한다.
    - `prod-deps`: `pnpm install --frozen-lockfile --prod --filter 'server...'`. `server...`는 `server`와 그것이 쓰는 `shared`다.
    - `server`: `ENV NODE_ENV=production`. `prod-deps`에서 `node_modules`, `packages/server/node_modules`, `packages/shared/node_modules`, 두 패키지의 `package.json`을 같은 경로로 가져온다. `build`에서 두 `dist`를, 컨텍스트에서 `data/`를 가져온다. 파일의 주인은 root로 두어 서버가 자기 코드를 고치지 못하게 한다.
    - `USER node`, `EXPOSE 3000`, `CMD ["node", "packages/server/dist/index.js"]`. 셸을 거치지 않는 배열 꼴이다.
    - pnpm의 링크는 상대 경로라 단계마다 `/app`이 같아야 한다.
  - [x] T2.4 — compose.prod.yml에 server 서비스와 비밀을 더한다
    - `build: { context: ., target: server }`, `depends_on.mongo.condition: service_healthy`, `restart: unless-stopped`, `stop_grace_period: 60s`, `ports` 없음, 로그는 `x-logging`.
    - 네트워크: `data`와 `edge`. Firebase에 나가야 하므로 `edge`는 `internal`이 아니다.
    - 환경 변수: `MONGODB_URI: mongodb://mongo:27017/?replicaSet=rs0`, `MONGODB_DB_NAME: ${MONGODB_DB_NAME:-muhan}`, `PORT: '3000'`, `LOG_LEVEL: ${LOG_LEVEL:-info}`, `WS_ALLOWED_ORIGINS: https://${SITE_ADDRESS:?…}`, Firebase 세 값(`${…:?…}`), `GOOGLE_APPLICATION_CREDENTIALS: /run/secrets/firebase_key`. `DEV_*`는 적지 않는다.
    - `:?`를 쓴다. `?`만 쓰면 빈 값이 통과한다.
    - 비밀: 맨 위 `secrets.firebase_key.file: ${FIREBASE_KEY_FILE:?…}`이고 `server`에 붙인다.
    - 준비 검사: `['CMD', 'node', '-e', …]`로 `http://127.0.0.1:3000/health`를 `fetch`해 `status`가 `ok`이면 0, 그 밖과 오류는 1. `interval: 30s`, `timeout: 5s`, `retries: 3`, `start_period: 60s`, `start_interval: 2s`.
  - [x] T2.5 — deploy/env.example을 쓴다
    - 필수 다섯(`SITE_ADDRESS`, Firebase 셋, `FIREBASE_KEY_FILE`)과 선택 둘(`MONGODB_DB_NAME`, `LOG_LEVEL`)의 이름과 설명. 필수 값은 비워 두고 선택 값은 주석으로 둔다.
    - 저장소 루트의 `.env`로 복사한다고 적는다. compose가 읽는 자리이고 `.gitignore`와 `.dockerignore`가 뺀다. `SITE_ADDRESS`에는 `https://`와 포트를 적지 않는다. `FIREBASE_KEY_FILE`은 저장소 밖의 절대 경로다.
- **Completion Criteria**:
  - [x] T2.2의 시점에 `bash deploy/smoke.sh`가 실패한 출력이 Story 보고에 있다
  - [x] T2.5 뒤 `bash deploy/smoke.sh`가 종료 코드 0이고 T2.2의 항목마다 `ok` 줄이 나온다
  - [x] `grep -rn 'DEV_' compose.prod.yml Dockerfile deploy/env.example`이 출력 없이 종료 코드 1이다
  - [x] `grep -n 'pnpm@' Dockerfile`이 출력 없이 종료 코드 1이다
  - [x] `git check-ignore .env`가 `.env`를 찍고, `git check-ignore deploy/env.example`은 출력 없이 종료 코드 1이다
  - [x] 이 Story의 검사를 돌린 전과 후의 컨테이너와 볼륨 목록이 같다
  - [x] P1 통과, P2의 출력이 비어 있다
- **Done**: d11c7eb8abe5eed75c5e43b3f602efcc08b2bf91
- **Commit**: `feat(build): 운영용 게임 서버 이미지와 서비스를 더한다`
  ```
  빌드한 서버와 운영 의존성만 담고 node 사용자로 돌린다.
  필수 값이 비면 compose가 그 이름을 알리고 멈춘다.
  ```

### [x] Story 3: 웹 이미지와 HTTPS

- **Type**: infra
- **Goal**: 한 HTTPS 주소에서 정적 파일, 게임 소켓, 로그인 요청이 모두 되게 한다.
- **Tasks**:
  - [x] T3.1 — 소켓과 느린 요청을 확인하는 deploy/smoke-client.mjs를 쓴다
    - 웹소켓에는 `packages/server`의 개발 의존성 `ws`를 쓴다. `createRequire`로 `packages/server/package.json`을 기준 삼아 부른다. Node의 내장 `WebSocket`은 `headers` 선택 인자로 `Cookie`와 `Origin`을 싣고 `NODE_EXTRA_CA_CERTS`로 인증서도 받을 수 있지만, 거부된 업그레이드의 상태 코드를 알려 주지 않는다. 403과 다른 실패를 가르지 못하므로 쓰지 않는다.
    - 인자는 하위 명령, 포트, CA 파일이다. 인증서 검증을 끄지 않는다.
    - `hold`: 쿠키 `__session=dev-seed-session-cookie`와 `Origin: https://localhost:<포트>`로 `wss://localhost:<포트>/game`에 붙는다. 10초 안에 `type`이 `system:hello`인 글을 받고, 아무것도 보내지 않고 15초를 둔 뒤에도 열려 있으며, `ping`을 보내면 5초 안에 `pong`이 온다. 서버의 첫 ping은 25초 뒤라 이 15초 동안 오가는 것이 없다.
    - `forbidden`: 같은 쿠키에 `Origin: https://other.example`을 실으면 `unexpected-response`의 상태 코드가 403이다. 쿠키가 맞아야 Origin 때문에 거부된 것을 확인할 수 있다.
    - `slow-header`: `node:tls`로 붙어 머리글을 끝내지 않고 둔다. 8초에서 15초 사이에 연결이 닫힌다. 읽기 시간 제한이 실제로 걸려 있어야 `hold`의 15초가 뜻이 있다.
    - 전역 대신 `node:process`와 `node:timers`에서 들여온다. 지금 ESLint 설정은 `deploy/`에 Node 전역을 주지 않고, 설정은 바꾸지 않는다.
  - [x] T3.2 — 웹 확인을 smoke.sh에 더하고 실패하는 것을 본다
    - 시작할 때 `ws`를 찾지 못하면 `pnpm install`이 필요하다고 알리고 멈춘다.
    - `dc cp web:/data/caddy/pki/authorities/local/root.crt "$WORK/ca.crt"`를 60초 기한으로 되풀이하고, 이후 `curl --cacert "$WORK/ca.crt"`로 `https://localhost:$SMOKE_HTTPS_PORT`에 붙는다. `-k`는 쓰지 않는다.
    - 머리글의 이름은 대소문자를 가리지 않고 견주며 줄 끝의 CR을 지운다.

    | 요청 | 기대 |
    |---|---|
    | `GET /` | 200, `cache-control: no-cache`, 보안 머리글 셋, `cross-origin-opener-policy` 없음, `alt-svc` 없음 |
    | `index.html`에서 찾은 `/assets/*.js` | 200, `cache-control: public, max-age=31536000, immutable` |
    | 같은 파일, `Accept-Encoding: gzip` | `content-encoding: gzip` |
    | `/no-such-page`, `/health`, `/dev/login` | 404이고 본문에 `<div id="app">`이 없다 |
    | `/assets/no-such-file.js` | 404이고 `immutable`이 없다 |
    | `GET /auth/session`, 시드 쿠키 | 200, `"authenticated":true`, `cache-control: no-store` |
    | `http://localhost:$SMOKE_HTTP_PORT/` | 308, `location`이 `https://localhost/`로 시작한다 |

    - `smoke-client.mjs`의 세 하위 명령이 종료 코드 0이다.
    - 포트: 세 컨테이너의 `.HostConfig.PortBindings`에서 `web`만 `80/tcp`와 `443/tcp`를 연다. 검사가 `ports`를 덮으므로, `docker compose --env-file … -f compose.prod.yml config --format json`(겹치지 않은 운영 파일)에서도 `ports`가 있는 서비스는 `web`뿐이고 80과 443 둘인 것을 따로 본다.
    - `web` 이미지의 `/srv`에는 `index.html`과 `assets`만 있다.
  - [x] T3.3 — deploy/Caddyfile을 쓴다

    ```caddyfile
    {
    	servers {
    		protocols h1 h2
    		timeouts {
    			read_header 10s
    			read_body 10s
    		}
    	}
    }

    {$SITE_ADDRESS} {
    	header {
    		X-Content-Type-Options nosniff
    		X-Frame-Options DENY
    		Referrer-Policy strict-origin-when-cross-origin
    	}

    	@server path /game /auth/session
    	handle @server {
    		reverse_proxy server:3000
    	}

    	handle {
    		root * /srv
    		encode zstd gzip

    		@index path / /index.html
    		header @index Cache-Control no-cache

    		@asset {
    			path /assets/*.*
    			file
    		}
    		header @asset Cache-Control "public, max-age=31536000, immutable"

    		file_server
    	}
    }
    ```

    - 시간 제한: `write`와 `idle`은 적지 않는다. 읽기 시간 제한은 HTTP/1.1 업그레이드 뒤에는 걸리지 않아야 하며 `hold`가 확인한다.
    - `protocols h1 h2`: HTTP/3은 UDP 443이 필요하다. TCP 80과 443만 열므로 끄지 않으면 쓸 수 없는 길을 브라우저에 알린다.
    - 넘기는 경로는 둘만 정확히 적는다. `Host`와 `Origin`은 `reverse_proxy`의 기본이 그대로 넘기므로 `header_up`을 적지 않는다.
    - 압축은 정적 파일에만 건다. 게임 소켓의 길에 끼지 않게 한다.
    - `@asset`의 `file`: 없는 파일의 404에 1년 캐시가 붙지 않게 한다.
    - 없는 경로: `try_files`를 쓰지 않아 `file_server`가 404를 준다.
    - 로컬 인증서: `SITE_ADDRESS=localhost`이면 Caddy가 스스로 만든 인증서를 쓴다. `tls internal`이나 검사용 Caddyfile을 두지 않아 운영과 같은 파일을 검사한다.
  - [x] T3.4 — Dockerfile의 web 단계와 compose의 web 서비스를 더한다
    - `build` 단계에 `client` 빌드를 더한다. `web`은 `caddy:2-alpine`에 `packages/client/dist`를 `/srv`로, `deploy/Caddyfile`을 `/etc/caddy/Caddyfile`로 담는다.
    - `web`: `build.target: web`, `ports: ['80:80', '443:443']`, `SITE_ADDRESS`, `depends_on.server.condition: service_healthy`, 네트워크 `edge`, 볼륨 `caddy_data:/data`와 `caddy_config:/config`, `restart: unless-stopped`, `x-logging`.
    - `deploy/compose.smoke.yml`: `web.ports: !override ['127.0.0.1:${SMOKE_HTTP_PORT:?}:80', '127.0.0.1:${SMOKE_HTTPS_PORT:?}:443']`. `!override`가 없으면 목록이 합쳐져 80과 443도 연다. Compose 2.24.4부터 된다.
- **Completion Criteria**:
  - [x] T3.2의 시점에 `bash deploy/smoke.sh`가 실패한 출력이 Story 보고에 있다
  - [x] T3.4 뒤 `bash deploy/smoke.sh`가 종료 코드 0이고 T3.2의 표와 항목마다 `ok` 줄이 나온다
  - [x] `hold`는 15초 쉰 뒤 통과하고 `slow-header`는 같은 실행에서 8~15초 사이에 닫힌다
  - [x] T3.4 뒤 `docker run --rm -e SITE_ADDRESS=localhost -v "$PWD/deploy/Caddyfile:/etc/caddy/Caddyfile:ro" caddy:2-alpine caddy adapt --config /etc/caddy/Caddyfile`의 출력에 `"read_timeout":10000000000`과 `"read_header_timeout":10000000000`이 있다
  - [x] `pnpm exec eslint deploy`와 `pnpm exec prettier --check compose.prod.yml deploy/compose.smoke.yml deploy/smoke-client.mjs`가 종료 코드 0이다
  - [x] `grep -niE 'opener-policy|try_files|/health|/dev/login' deploy/Caddyfile`이 출력 없이 종료 코드 1이다
  - [x] 이 Story의 검사를 돌린 전과 후의 컨테이너와 볼륨 목록이 같다
  - [x] P1 통과, P2의 출력이 비어 있다
- **Done**: 33cc2d7a4148ace4f5bbda9a14d431801256932f
- **Commit**: `feat(build): 정적 파일과 게임 소켓을 한 HTTPS 주소로 내보낸다`
  ```
  Caddy가 인증서를 맡고 /game과 /auth/session만 서버로 넘긴다.
  머리글과 본문을 읽는 시간은 제한하고 이어진 소켓은 끊지 않는다.
  ```

### [x] Story 4: 백업과 복구의 검사

- **Type**: infra
- **Goal**: 문서에 적을 백업과 복구 명령을 검사가 실제로 돌려 내용이 돌아오는 것을 확인한다.
- **Tasks**:
  - [x] T4.1 — 백업 뒤 문서를 지우고 돌아왔는지 보는 확인을 더해 실패를 본다
    - 백업은 서버가 떠 있는 채로 한다: `dc exec -T mongo mongodump --archive --gzip --oplog > "$WORK/backup.archive.gz"`. 종료 코드 0이고 파일이 비어 있지 않다.
    - `muhan.smoke_check`의 `kept`를 지우고, 백업에 없는 `after_backup`을 넣는다.
    - 기대: `kept`가 있고 `after_backup`이 없다. 아직 복구가 없으므로 실패한다.
  - [x] T4.2 — 서버를 멈추고 복구한 뒤 다시 띄우는 단계를 더한다
    - `dc stop server` → `dc exec -T mongo mongorestore --archive --gzip --oplogReplay --drop < "$WORK/backup.archive.gz"` → `dc up -d --wait --wait-timeout 300`.
    - 복구가 도는 동안 `server`가 멈춰 있는 것을 확인한다.
    - 복구 뒤 `server`가 `healthy`이고 웹을 거친 `GET /auth/session`이 200이다.
    - `exec`에 `-T`를 붙인다. 없으면 터미널 처리가 이진 내용을 망가뜨린다.
    - `mongorestore`가 시스템 컬렉션에서 오류를 내면 선택 인자를 더하거나 오류를 삼키지 않는다. 스펙 §3.5가 명령을 정했으므로 멈추고 보고한다.
- **Completion Criteria**:
  - [x] T4.1의 시점에 `bash deploy/smoke.sh`가 `kept` 확인에서 실패한 출력이 Story 보고에 있다
  - [x] T4.2 뒤 `bash deploy/smoke.sh`가 종료 코드 0이고, 백업, 복구, `kept`가 있음, `after_backup`이 없음, 복구 뒤 서버 준비의 `ok` 줄이 나온다
  - [x] T4.2 뒤 검사가 트랜잭션, 소켓, 종료 코드, 지속을 포함한 Story 1~3의 `ok` 줄도 모두 낸다
  - [x] `/bin/bash -n deploy/smoke.sh`가 macOS에서 종료 코드 0이다
  - [x] P1 통과, P2의 출력이 비어 있다
- **Done**: 0ab489eb45ac12b63a5e0bfd593e3e49ba0e6610
- **Commit**: `test(build): 운영 DB의 백업과 복구를 검사한다`

### [x] Story 5: CI job deploy-smoke

- **Type**: infra
- **Goal**: 운영 구성의 검사를 CI에서 `verify`, `e2e`와 나란히 돌린다.
- **Tasks**:
  - [x] T5.1 — ci.yml에 job deploy-smoke를 더한다
    - `needs`를 두지 않는다. `verify`와 `e2e`는 바꾸지 않는다.
    - 단계와 시간 제한. job의 제한은 45분으로, 단계의 합 39분에 여유 6분을 더한 값이다.

    | 단계 | 제한(분) |
    |---|---|
    | Checkout | 3 |
    | Setup pnpm | 3 |
    | Setup Node(24, pnpm 캐시) | 5 |
    | Install dependencies(`pnpm install --frozen-lockfile`, `ws`에 필요) | 5 |
    | Run deploy smoke(`bash deploy/smoke.sh`) | 20 |
    | Upload diagnostics(`if: failure()`) | 3 |

    - `SMOKE_LOG_DIR`은 `${{ runner.temp }}/deploy-smoke-logs`다. 작업 폴더에 두면 빌드 컨텍스트에 로그가 섞인다.
    - 검사의 표준 출력은 `set -o pipefail` 뒤 `tee "$SMOKE_LOG_DIR/smoke.log"`로 남긴다.
    - artifact: 이름 `deploy-smoke-diagnostics-${{ github.run_attempt }}`, 보관 7일, `if-no-files-found: warn`.
    - 남기는 것은 `smoke.log`와 `compose.log`(`ps -a`, 세 서비스의 로그)뿐이다. job은 저장소 비밀을 읽지 않고 검사의 값은 모두 가짜다.
    - 정리는 `smoke.sh`가 하므로 따로 단계를 두지 않는다.
  - [ ] T5.2 — PR에서 job이 도는 것을 확인한다
- **Completion Criteria**:
  - [x] `git diff develop -- .github/workflows/ci.yml`에 지운 줄이 없다
  - [x] `grep -nE 'secrets\.' .github/workflows/ci.yml`이 출력 없이 종료 코드 1이다
  - [x] `SMOKE_LOG_DIR="$(mktemp -d)" bash deploy/smoke.sh`가 로컬에서 종료 코드 0이다
  - [x] P1 통과(`knip`이 워크플로 파일도 읽는다), P2의 출력이 비어 있다
  - [ ] push한 뒤 확인: PR의 `deploy-smoke`가 성공하고 `verify`, `e2e`와 동시에 시작한다. 커밋 전에는 확인할 수 없으므로 PR을 병합하기 전에 본다
- **Done**: b470c6e5e6cdb54ba75b1342c924525a3dcbf6f3
- **Commit**: `ci(build): 운영 구성의 검사를 job으로 돌린다`

### [ ] Story 6: 배포 문서

- **Type**: config
- **Goal**: 주소와 비밀 값을 채우고 띄우고 갱신하고 백업하고 되돌리는 방법을 문서에 적는다.
- **Tasks**:
  - [ ] T6.1 — docs/deploy.md를 쓴다
    - 구성: 세 서비스와 여는 포트, 볼륨 넷의 쓰임. `mongo_data`와 `caddy_data`는 지우면 안 된다. `down -v`는 DB를 지운다.
    - 준비물: 서버를 가리키는 도메인, 열 포트 TCP 80과 443, Docker Engine 25 이상(준비 검사의 `start_interval`)과 Compose 플러그인 2.24.4 이상, Firebase 키 파일. 콘솔의 설정은 README의 구글 로그인 절로 잇는다.
    - 키 파일의 권한: compose의 파일 비밀은 호스트의 주인과 권한을 그대로 쓴다. 컨테이너의 `node`(UID 1000)가 읽도록 `chown 1000:1000`과 `chmod 400`을 한다. 저장소 밖에 둔다.
    - 채울 값: `cp deploy/env.example .env`와 `chmod 600 .env`. 변수마다 뜻과 꼴의 표. 예시는 `game.example.com`과 `<프로젝트 ID>` 꼴만 쓴다.
    - Firebase의 승인된 도메인에 `SITE_ADDRESS`를 더하고 운영 프로젝트에서 `localhost`를 지운다.
    - 기동: `docker compose -f compose.prod.yml up -d --build`, `ps`로 `healthy` 확인, 첫 배포 때 사람이 볼 것(인증서, 구글 로그인, 게임 접속).
    - 갱신: 백업 → 새 태그로 옮김 → 같은 명령. 서버가 다시 떠서 접속이 모두 끊기고 클라이언트가 스스로 다시 붙는다.
    - 되돌리기: 앞 태그로 옮겨 같은 명령을 돌린다. DB는 함께 되돌아가지 않으므로 필요하면 갱신 전의 백업을 복구한다.
    - 백업: Story 4와 같은 명령에 `-f compose.prod.yml`을 붙여 적는다. 계정 정보가 들어 있으므로 `umask 077`로 만들고, 주기적으로 돌려 다른 곳에 옮기기를 권한다. 자동화하지 않는다.
    - 복구: 서버를 멈춤 → `mongorestore` → `up -d`. 서버를 먼저 멈추는 까닭(메모리의 상태가 되돌린 내용을 덮는다)과 `--drop`의 뜻을 적는다.
    - 로그: `logs -f <서비스>`, 서비스마다 10MB 다섯 개까지 남는다.
    - 운영 명령: `exec server node packages/server/dist/ops/<이름>Main.js`. `voteAgenda`, `family`, `house`, `nameCheck`와 `ops:*`의 짝을 표로 적는다. 투표 안건 파일은 `compose cp`로 컨테이너의 `/tmp`에 넣고 그 경로를 준다. 파일은 `node` 사용자가 읽을 수 있어야 한다.
    - 구성의 검사: `pnpm install` 뒤 `bash deploy/smoke.sh`. 실제 인증서와 구글 로그인은 확인하지 못한다.
    - 아직 없는 것: 요청 횟수 제한, 메트릭과 경보, 무중단 배포, 배포 뒤 옛 스크립트를 찾는 열린 화면의 처리.
  - [ ] T6.2 — README.md에서 잇는다
    - 시작하기에 운영용 구성 한 문단과 `docs/deploy.md`로 가는 링크를 더한다.
    - 저장소 구조에 `deploy/`를 더한다.
    - 문서 안내의 아키텍처·인프라 표에 `deploy.md`를 더한다.
    - 현재 상태의 운영 행에서 배포는 구성과 검사가 있고 실제 배포가 남았다고 고친다. 다른 행과 로그인 서술은 고치지 않는다.
  - [ ] T6.3 — docs/release.md에서 잇는다
    - 정기 릴리스 절차의 끝에, 운영 서버에 올리는 방법은 `docs/deploy.md`의 갱신 절을 따른다고 한 줄을 더한다. 릴리스가 배포를 저절로 하지 않는다고 밝힌다.
  - [ ] T6.4 — 문서의 명령을 구성, 검사와 대조한다
- **Completion Criteria**:
  - [ ] `grep -c -- '--archive --gzip --oplog >' docs/deploy.md deploy/smoke.sh`와 `grep -c -- '--archive --gzip --oplogReplay --drop <' docs/deploy.md deploy/smoke.sh`가 두 파일 모두 1 이상이다
  - [ ] `deploy/env.example`의 변수 일곱이 모두 `docs/deploy.md`에 있다: `grep -oE '^#? ?[A-Z_]+=' deploy/env.example | tr -d '#= ' | while read -r n; do grep -q "$n" docs/deploy.md || echo "$n"; done`의 출력이 비어 있다
  - [ ] `for n in voteAgenda family house nameCheck; do test -f "packages/server/dist/ops/${n}Main.js" && grep -q "$n" docs/deploy.md || echo "$n"; done`의 출력이 비어 있다(`pnpm build` 뒤)
  - [ ] `grep -n 'deploy.md' README.md docs/release.md`가 두 파일 모두에서 나오고, 더한 상대 링크의 대상 파일이 있다
  - [ ] `git diff -- README.md`에 T6.2가 적은 네 곳 밖의 변경이 없고 로그인 서술이 그대로다
  - [ ] `grep -nE '/Users/|/home/[a-z]|BEGIN [A-Z ]*PRIVATE KEY|AIza' docs/deploy.md deploy/env.example deploy/smoke.sh compose.prod.yml`이 출력 없이 종료 코드 1이고, 문서의 도메인은 `example.com`과 공식 문서의 주소뿐이다
  - [ ] `bash deploy/smoke.sh`가 종료 코드 0이다
  - [ ] P1 통과, P2의 출력이 비어 있다
- **Commit**: `docs(docs): 서버 한 대에 배포하고 백업하는 방법을 적는다`

## Risks

2027-01-01에 임시 컨테이너로 먼저 확인한 것: 준비 검사가 세 번째에 primary를 확인함, 트랜잭션, `mongodump --oplog`와 `mongorestore --oplogReplay --drop`(종료 코드 0, 지운 문서가 돌아옴), 내용이 거의 없는 `mongod`의 종료 코드 0, T3.3의 Caddyfile이 `caddy adapt`를 통과하고 두 읽기 시간 제한이 10초로 나옴. 아래는 구현할 때 검사로 확인한다.

| 위험 | 확인과 대응 |
|---|---|
| 복제셋의 `mongod`가 종료 신호 뒤 기본 10초보다 오래 걸린다 | Story 1이 종료 코드 0을 확인한다. `stop_grace_period` 60초를 둔다 |
| `mongorestore --oplogReplay --drop`이 시스템 컬렉션에서 실패한다 | Story 4가 확인한다. 선택 인자를 바꿔야 하면 스펙을 고칠 일이므로 멈추고 보고한다 |
| 읽기 시간 제한이 게임 소켓을 끊는다 | Story 3의 `hold`와 `slow-header`가 같은 실행에서 함께 통과해야 한다 |
| pnpm의 `--prod --filter` 설치가 링크를 빠뜨린다 | Story 2에서 서버가 `healthy`가 되고 운영 명령이 도는 것으로 확인한다 |
| 빈 포트를 고른 뒤 다른 프로그램이 먼저 쓴다 | 검사가 포트 오류로 실패하고 정리한다. 다시 돌린다 |
