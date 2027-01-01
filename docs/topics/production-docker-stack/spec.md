# 운영용 Docker 구성 Spec

**Status**: Draft
**Date**: 2027-01-01
**Author**: @smalljiny
**Issue**: #209 (partial)

> **Scope**: 서버 한 대에서 게임을 돌릴 Docker 이미지와 compose 구성, 백업과 복구 절차, 이 구성을 확인하는 검사를 만든다. 실제 배포는 하지 않는다. 서버와 클라이언트의 코드는 바꾸지 않는다.

## 1. Overview

### 1.1 Background

저장소에는 개발용 `Dockerfile.dev`와 `docker-compose.yml`만 있다. 개발용 서버는 소스를 `tsx watch`로 돌리고 개발용 로그인을 켠다. 클라이언트를 내보낼 곳도 없다.

배포 장소는 2027-01-01에 **서버 한 대에 Docker**로 정했다. 게임 상태가 프로세스 하나의 메모리에 있어 여러 대로 나눌 수 없다.

운영 구성이 지켜야 할 사실은 다음과 같다.

- 로그인 쿠키(`__Host-session`)는 HTTPS와 같은 호스트에서만 동작한다. 정적 파일과 게임 서버가 한 주소에 있어야 한다.
- 은행의 입출금과 보관은 MongoDB 트랜잭션을 쓴다(`bankTransactionService.ts`). 트랜잭션은 단독(standalone) 서버에서 되지 않으므로 한 대짜리 복제셋이어야 한다. 개발용 compose의 MongoDB는 단독 서버다.
- 서버는 `data/world`, `data/help`, `data/talk`를 모듈의 자리에서 거슬러 올라간 경로로 읽는다. 이미지에서도 `packages/`와 `data/`의 상대 위치가 같아야 한다.
- 빌드한 서버(`packages/server/dist/index.js`)는 `tsx` 없이 `node`로 뜬다(2027-01-01에 env 검증까지 도는 것을 확인했다).
- 서버는 끌 때 남은 저장을 모두 쓴 뒤 끝난다. 그 전에 강제로 끄면 저장이 사라진다.
- Firebase 설정이나 자격증명이 맞지 않으면 서버가 뜨지 않는다.

### 1.2 Purpose

주소와 비밀 값만 채우면 한 명령으로 게임이 뜨는 구성을 저장소에 둔다. 비밀 값 없이도 그 구성이 도는지 검사할 수 있게 한다.

## 2. Goals

- **G1**: `docker compose -f compose.prod.yml up -d --build`로 웹, 게임 서버, MongoDB가 뜨고, 한 HTTPS 주소에서 화면과 게임 소켓, 로그인 요청이 모두 된다.
- **G2**: 바깥에 여는 포트는 웹의 80과 443뿐이다. 운영 이미지에는 소스, 개발 의존성, 비밀 값이 없고 게임 서버는 root가 아닌 사용자로 돈다.
- **G3**: 컨테이너를 멈추거나 새 이미지로 바꿔도 DB의 내용이 남고, 서버가 남은 저장을 마친 뒤 끝난다.
- **G4**: 백업하고 복구하는 명령이 문서에 있고, 검사가 그 명령을 실제로 돌려 본다.
- **G5**: 비밀 값 없이 도는 검사 하나가 G1~G4를 확인하고 CI에서 돈다.

## 3. Architecture

### 3.1 전체 모양

```
브라우저 ── 443 ──▶ web (Caddy) ─┬─ 정적 파일 (packages/client/dist)
                                └─ /game, /auth/session ──▶ server (Node) ──▶ mongo (복제셋 rs0)
```

| 파일 | 일 |
|---|---|
| `Dockerfile` | 여러 단계 빌드. 마지막 단계는 `server`와 `web` 둘이다 |
| `compose.prod.yml` | 세 서비스, 볼륨, 네트워크, 비밀 |
| `deploy/Caddyfile` | HTTPS, 정적 파일, 넘기는 경로, 머리글, 시간 제한 |
| `deploy/env.example` | 채울 환경 변수의 이름과 설명. 실제 값은 없다 |
| `deploy/smoke.sh`, `deploy/smoke-client.mjs`, `deploy/compose.smoke.yml` | 검사, 소켓을 확인하는 보조 파일, 그때만 겹치는 설정 |
| `docs/deploy.md` | 준비, 기동, 갱신, 백업, 복구, 운영 명령 |

개발용 `Dockerfile.dev`와 `docker-compose.yml`은 바꾸지 않는다. e2e가 그것을 쓴다.

### 3.2 이미지 (G1, G2)

- **빌드 단계**: `node:24-slim`에서 lockfile대로 모든 의존성을 설치하고 `shared`, `server`, `client`를 빌드한다. pnpm의 버전은 `package.json`의 `packageManager`를 따른다.
- **`server`**: `node:24-slim`. `server`와 `shared`의 운영 의존성, 두 패키지의 `dist`, `data/`만 담는다. 폴더의 모양은 저장소와 같다. `NODE_ENV=production`이고 `node` 사용자로 `node packages/server/dist/index.js`를 바로 실행한다. pnpm이나 셸을 거치지 않아 종료 신호가 서버에 닿는다.
- **`web`**: `caddy:2-alpine`에 `packages/client/dist`와 `deploy/Caddyfile`을 담는다.
- 비밀 값은 이미지에 넣지 않는다. 지금의 `.dockerignore`가 `.env`와 `.secrets`를 이미 뺀다.

### 3.3 웹 (G1, G2)

- 주소는 `SITE_ADDRESS`(예: `game.example.com`)이다. 실제 도메인이면 Caddy가 인증서를 저절로 받고 80을 443으로 돌린다.
- `/game`과 `/auth/session`만 서버로 넘긴다. `Host`와 `Origin`은 그대로 둔다. `/health`와 `/dev/login`은 넘기지 않아 바깥에서는 404다.
- 나머지는 정적 파일이다. 없는 경로는 404이고 `index.html`로 돌리지 않는다. 클라이언트에 주소마다 다른 화면이 없다.
- 캐시: 이름에 해시가 든 `/assets/*`는 1년(`immutable`), `index.html`은 `no-cache`다.
- 머리글: `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`. Google 로그인 창과의 연결을 끊는 `Cross-Origin-Opener-Policy`는 두지 않는다.
- 시간 제한: 요청의 머리글은 10초, 본문까지 모두 읽는 시간도 10초다. 이어진 게임 소켓은 끊지 않는다. 서버에 직접 닿는 길이 없으므로 서버의 `requestTimeout`은 그대로 둔다.
- 글 파일은 압축해 보낸다.

### 3.4 compose (G1, G2, G3)

- **web**: 80과 443을 연다. 인증서는 이름 있는 볼륨에 둔다. 서버가 준비된 뒤에 뜬다.
- **server**: 포트를 바깥에 열지 않는다. `/health`가 `"status":"ok"`이면 준비된 것이다(`node`의 `fetch`로 본다. 이미지에 `curl`이 없다). `WS_ALLOWED_ORIGINS`는 `https://${SITE_ADDRESS}`로 정한다. `stop_grace_period`는 60초다.
- **mongo**: 개발용과 같은 `mongo:7`이고 `--replSet rs0`으로 띄운다. 복제셋은 준비 검사가 처음 한 번 만들고, 이미 있으면 그대로 둔다. 준비됐다는 것은 쓰기를 받는 상태(primary)다. 데이터는 이름 있는 볼륨에 둔다. 포트를 열지 않고 안쪽 네트워크에만 둔다.
- 세 서비스 모두 `restart: unless-stopped`이고, 로그 파일은 10MB씩 5개까지만 둔다.
- 비어 있으면 안 되는 값(`SITE_ADDRESS`, Firebase 세 값, 키 파일의 경로)이 없으면 compose가 어느 값인지 알리고 멈춘다.
- Firebase 서비스 계정 키는 파일로만 받아 compose의 비밀로 서버에 붙이고 `GOOGLE_APPLICATION_CREDENTIALS`로 가리킨다.
- DB 이름의 기본값은 `muhan`이다. 개발용 `muhan_db_dev`와 섞이지 않는다.

### 3.5 백업과 복구 (G4)

- 백업: `mongo` 컨테이너의 `mongodump --archive --gzip --oplog`를 파일로 받는다. 서버를 끄지 않아도 한 시점의 내용이 담긴다.
- 복구: 게임 서버를 먼저 멈추고 `mongorestore --archive --gzip --oplogReplay --drop`으로 되돌린 뒤 다시 띄운다. 서버의 메모리에 있는 상태가 되돌린 내용을 덮지 않게 한다.
- 주기적으로 돌리고 다른 곳에 옮겨 두는 것은 문서에 권고로 적고 자동화하지 않는다.

### 3.6 검사 (G5)

`deploy/smoke.sh`는 자기만의 compose 프로젝트 이름과 빈 포트로 스택을 띄우고, 끝나면 실패했을 때도 자기가 만든 컨테이너, 볼륨, 네트워크, 이미지만 지운다. Firebase 값이 없으므로 `deploy/compose.smoke.yml`이 개발용 로그인을 켜고 주소를 `localhost`로 바꾼다. 개발용 로그인은 `NODE_ENV`가 `development`나 `test`일 때만 켜지므로 `NODE_ENV`, 시드 값(`DEV_SEED_COOKIE`, `DEV_SEED_ACCOUNT_ID`), 빈 포트를 담은 `WS_ALLOWED_ORIGINS`를 함께 덮어쓴다. compose가 요구하는 Firebase 값과 키 파일에는 가짜 값을 준다. 인증서는 Caddy가 스스로 만든 것을 쓴다.

| 확인 | 목표 |
|---|---|
| `/`, `/assets/*`의 상태, 캐시, 머리글. 없는 경로, `/health`, `/dev/login`은 404 | G1, G2 |
| 웹을 거친 `GET /auth/session`이 서버의 답을 준다 | G1 |
| 웹을 거친 `/game`에 쿠키와 `Origin`을 실어 붙이면 `system:hello`가 온다. 다른 `Origin`은 거부된다. 15초 쉬어도 끊기지 않는다 | G1 |
| 여는 포트가 web의 것뿐이다. 서버의 사용자가 root가 아니다. 이미지에 `packages/*/src`, `tsx`, `vitest`, `.env`, `.secrets`가 없다 | G2 |
| MongoDB 트랜잭션이 커밋된다 | G1 |
| 서버를 멈추면 종료 코드가 0이고 60초 안에 끝난다. 스택을 내렸다 올려도 적어 둔 문서가 남는다 | G3 |
| 백업하고, 문서를 지우고, 복구하면 돌아온다 | G4 |
| 필수 값을 하나 비우면 compose가 그 이름을 대고 멈춘다 | G1 |

CI에는 `verify`, `e2e`와 나란한 job `deploy-smoke`로 넣는다. 다른 job을 기다리지 않는다.

### 3.7 문서

- `docs/deploy.md`를 새로 쓴다. 준비물(도메인, 열 포트, Docker, Firebase 키 파일의 권한), 채울 값, 기동, 갱신, 되돌리기, 백업과 복구, 로그 보기, 이미지 안에서 `ops:*` 명령을 돌리는 방법(이미지에 `tsx`가 없으므로 `node packages/server/dist/ops/<이름>Main.js`), Firebase의 승인된 도메인을 고치는 일, 아직 없는 것(요청 횟수 제한, 메트릭)을 적는다.
- `README.md`와 `docs/release.md`에서 이 문서로 잇는다.

## 4. Decisions

| 항목 | 결정 | 근거 |
|---|---|---|
| 배포 장소 | 서버 한 대, Docker compose | 2027-01-01의 제품 결정 |
| 정적 파일을 내보내는 곳 | 앞단 웹 서버. 게임 서버에 넣지 않는다 | 게임 서버의 코드와 의존성이 늘지 않고, HTTPS도 같은 곳에서 끝난다 |
| 웹 서버 | Caddy | 인증서를 받고 갱신하는 일을 스스로 한다 |
| MongoDB | 한 대짜리 복제셋 | 은행이 트랜잭션을 쓴다 |
| MongoDB의 비밀번호 | 두지 않고 안쪽 네트워크에만 둔다 | 포트를 열지 않는다. 복제셋에서 비밀번호를 쓰려면 키 파일도 관리해야 한다 |
| 이미지를 만드는 곳 | 그 서버에서 바로 빌드한다 | 이미지 저장소와 그 자격증명이 필요 없다 |
| 요청 시간 제한 | 웹 서버에서 | 바깥의 요청은 모두 그곳을 지난다 |
| 검사의 로그인 | 개발용 로그인을 겹쳐 켠다 | 비밀 값 없이 CI에서 돈다. 운영 파일에는 그 설정이 없다 |

## 5. Non-goals

- 실제 배포, 도메인과 서버 준비, 운영 Firebase 설정
- IP별 요청 횟수 제한(#474와 함께 따로 한다)
- 메트릭과 경보
- 배포 뒤 옛 스크립트를 찾는 열린 화면의 처리
- 무중단 배포, 여러 대로 나누기, 이미지 저장소에 올리기
- 개발용 compose와 e2e의 변경

## 6. Open Questions

없음. 알려진 한계는 `docs/deploy.md`에 적는다.

- 갱신하면 서버가 다시 떠서 접속이 모두 끊긴다. 클라이언트는 스스로 다시 붙는다.
- 실제 도메인의 인증서 발급과 Google 로그인은 이 검사로 확인하지 못한다. 첫 배포 때 확인한다.

## 7. Related Documents

- [`docs/specs/auth-session.md`](../../specs/auth-session.md) 로그인과 세션 쿠키
- [`docs/release.md`](../../release.md) 릴리스 절차
- [`README.md`](../../../README.md) 환경 변수와 개발용 스택
