# 운영용 Docker 구성

> 서버 한 대에서 웹, 게임 서버, MongoDB를 한 HTTPS 주소로 돌리는 이미지와 compose 구성, 그리고 비밀 값 없이 이를 확인하는 검사.

## Overview

`docker compose -f compose.prod.yml up -d --build` 한 번으로 세 서비스가 뜬다. 쓰는 차례(준비물, 값 채우기, 기동, 갱신, 백업, 복구, 운영 명령)는 [`docs/deploy.md`](../deploy.md)에 있다. 개발용 `Dockerfile.dev`와 `docker-compose.yml`은 이와 별개이며 [`transport-shell.md`](transport-shell.md)가 다룬다.

```
브라우저 ── 443 ──▶ web (Caddy) ─┬─ 정적 파일 (packages/client/dist)
                                └─ /game, /auth/session ──▶ server (Node) ──▶ mongo (복제셋 rs0)
```

## Structure / Schema

| 파일 | 일 |
|---|---|
| `Dockerfile` | 여러 단계 빌드. 내보내는 단계는 `server`와 `web`이다 |
| `compose.prod.yml` | 세 서비스, 볼륨, 네트워크, 비밀. 프로젝트 이름은 `muhan-prod`다 |
| `deploy/Caddyfile` | HTTPS, 정적 파일, 넘기는 경로, 머리글, 시간 제한 |
| `deploy/env.example` | 채울 환경 변수의 이름과 설명 |
| `deploy/smoke.sh` | 구성 전체의 검사 |
| `deploy/smoke-client.mjs` | 검사가 쓰는 소켓 클라이언트 |
| `deploy/compose.smoke.yml` | 검사 때만 겹치는 설정 |

### 이미지

- `server`는 `node:24-slim`에 `server`와 `shared`의 운영 의존성, 두 패키지의 `dist`, `data/`만 담는다. 서버가 `data/`를 `dist`에서 거슬러 올라간 경로로 읽으므로 폴더의 모양이 저장소와 같다.
- `NODE_ENV=production`이고 `node` 사용자로 돈다. 파일의 주인은 root라 서버가 자기 코드를 고치지 못한다. 셸이나 pnpm을 거치지 않고 `node`를 바로 실행하므로 종료 신호가 서버에 닿는다.
- `web`은 `caddy:2-alpine`에 `packages/client/dist`와 `Caddyfile`을 담는다.
- `.dockerignore`가 모든 깊이의 `.env`, `.env.*`, `.secrets`, `*firebase-adminsdk*.json`을 빌드 컨텍스트에서 뺀다.

### 서비스

| 서비스 | 포트 | 네트워크 | 볼륨 | 준비됐다는 것 |
|---|---|---|---|---|
| `web` | 80, 443 | `edge` | `caddy_data`(인증서), `caddy_config` | 검사 없음. `server`가 준비된 뒤 뜬다 |
| `server` | 없음 | `data`, `edge` | 없음 | `/health`의 `status`가 `ok` |
| `mongo` | 없음 | `data`(`internal`) | `mongo_data`, `mongo_config` | 쓰기를 받는 상태(primary) |

- 세 서비스 모두 `restart: unless-stopped`이고 로그 파일은 10MB씩 5개까지만 둔다. `server`와 `mongo`의 `stop_grace_period`는 60초다.
- `SITE_ADDRESS`, `FIREBASE_PROJECT_ID`, `FIREBASE_WEB_API_KEY`, `FIREBASE_AUTH_DOMAIN`, `FIREBASE_KEY_FILE` 가운데 하나라도 비면 compose가 그 이름을 알리고 멈춘다. `FIREBASE_AUTH_DOMAIN`은 `web`도 받아 「화면이 불러올 출처」의 정책에 쓴다.
- Firebase 서비스 계정 키는 compose의 비밀로 붙고 `GOOGLE_APPLICATION_CREDENTIALS`가 그 경로를 가리킨다.
- `WS_ALLOWED_ORIGINS`는 `https://${SITE_ADDRESS}` 하나다. DB 이름의 기본값은 `muhan`이다.
- `server`는 `TRUST_PROXY`가 `'true'`다. 포트를 열지 않아 바로 앞이 늘 `web`이기 때문이다. Caddy는 바깥에서 온 `X-Forwarded-For`를 버리고 자기에게 붙은 쪽의 주소로 바꿔 넘긴다.
- 세 서비스 모두 Linux 권한을 모두 빼고(`cap_drop: ALL`) 실행 중에 새로 얻지 못하게 한다(`no-new-privileges`). 되돌려 주는 권한은 없다. `server`는 `node`, `mongo`는 `mongodb`(UID 999), `web`은 권한 없는 root로 돈다.
- `mongo`의 준비 검사, 백업, 복구 명령도 `mongodb`로 돈다. `HOME`이 `/tmp`라 `mongosh`의 기록은 DB 볼륨에 쌓이지 않고 컨테이너와 함께 사라진다.
- IP별 요청 제한의 한도 `HTTP_RATE_CAPACITY`와 `HTTP_RATE_REFILL_PER_SEC`는 `.env`에서 받고, 비면 120과 2다. 제한의 규칙은 [`auth-session.md`](auth-session.md)의 「IP별 요청 제한」이 기준이다.

## Behavior

### 웹

- 실제 도메인이면 Caddy가 인증서를 스스로 받고 갱신하며, 80을 443으로 돌린다. HTTP/1.1과 HTTP/2만 쓴다.
- `/game`과 `/auth/session`만 서버로 넘긴다. `/health`와 `/dev/login`을 포함한 나머지는 정적 파일에서 찾고, 없으면 404다. `index.html`로 돌리지 않는다.
- `/assets/*`에 있는 파일은 1년(`immutable`), `/`와 `/index.html`은 `no-cache`다. 없는 파일의 404에는 캐시 머리글을 붙이지 않는다.
- `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`을 붙인다.
- 요청의 머리글과 본문을 읽는 시간은 각각 10초까지다. 이어진 게임 소켓은 끊지 않는다.

#### 화면이 불러올 출처

404와 서버로 넘긴 응답을 포함해 HTTPS로 보내는 모든 응답에 `Content-Security-Policy`를 붙인다. 끼워 넣은 스크립트가 돌지 못하게 하고, 요청과 소켓과 창틀이 정해진 곳에만 닿게 한다. `'unsafe-inline'`과 `'unsafe-eval'`은 쓰지 않는다.

| 지시 | 값 | 까닭 |
|---|---|---|
| `default-src` | `'none'` | 아래에 적지 않은 것은 모두 막는다 |
| `script-src` | `'self' https://apis.google.com` | 빌드한 스크립트와 로그인 SDK가 부르는 구글 스크립트 |
| `style-src` | `'self'` | 빌드한 CSS |
| `font-src` | `'self'` | 빌드에 든 글꼴 |
| `img-src` | `'self' data:` | 빌드가 CSS와 묶음에 넣는 작은 SVG |
| `connect-src` | `'self' wss://{$SITE_ADDRESS} https://identitytoolkit.googleapis.com https://securetoken.googleapis.com` | 세션 요청, 게임 소켓, 로그인 API |
| `frame-src` | `https://{$FIREBASE_AUTH_DOMAIN}` | 로그인 SDK의 창틀 |
| `base-uri` | `'none'` | 상대 주소의 기준을 바꾸지 못하게 한다 |
| `form-action` | `'none'` | 화면의 폼은 모두 스크립트가 처리하고 어디에도 직접 보내지 않는다 |
| `frame-ancestors` | `'none'` | `X-Frame-Options: DENY`와 같다 |

- `wss://`를 따로 적는 까닭은 옛 Safari가 `'self'`를 소켓에 적용하지 않기 때문이다.
- 로그인 팝업은 다른 사이트의 문서라 이 정책의 대상이 아니다.
- 위반을 모으는 주소(`report-uri`, `report-to`)는 없다. 막힌 것은 브라우저 콘솔에만 나온다.
- 클라이언트가 밖으로 보내는 주소나 로그인 SDK를 바꾸면 `deploy/Caddyfile`의 정책도 함께 고치고 `packages/client/e2e/contentSecurityPolicy.spec.ts`를 돌린다.

### 복제셋

`mongo`의 준비 검사가 처음 한 번 복제셋을 만들고, 이미 있으면 그대로 둔다. 구성원의 주소는 서비스 이름 `mongo:27017`이다.

### 종료

서버는 남은 저장을 모두 쓴 뒤 끝난다. DB에 닿지 못하면 30초 뒤 남은 저장을 로그에 남기고 버린 채 끝난다. DB가 연결은 받고 답하지 않으면 쓰기 하나를 10초 더 기다린 뒤 버리고, 60초 안에 스스로 끝난다([`runtime-foundation.md`](runtime-foundation.md)). 그래서 `mongo`보다 `server`를 먼저 멈춘다. 갱신처럼 `mongo`가 다시 만들어질 수 있는 일도 `server`를 멈춘 뒤에 한다. 컨테이너를 새로 만들어도 DB와 인증서는 볼륨에 남는다. 컨테이너의 로그는 남지 않는다.

### 백업과 복구

백업은 서버를 끄지 않고 `mongodump --archive --gzip --oplog`로, 복구는 게임 서버를 멈춘 뒤 `mongorestore --archive --gzip --oplogReplay --drop`으로 한다. 서버를 켠 채 복구하면 메모리의 상태가 되돌린 내용을 덮는다.

### 검사

`bash deploy/smoke.sh`는 자기만의 프로젝트 이름과 빈 포트로 스택을 띄워 확인하고, 실패해도 자기가 만든 컨테이너, 볼륨, 네트워크, 이미지만 지운다. Firebase 값이 없으므로 `deploy/compose.smoke.yml`을 겹쳐 개발용 로그인을 켠다.

확인하는 것은 다음과 같다.

- 필수 값이 비었을 때의 멈춤, 여는 포트, 서버의 사용자, 이미지의 내용
- 세 컨테이너의 첫 프로세스(`/proc/1/status`)에 Linux 권한이 없고 새로 얻지 못하는 것, `mongo`의 사용자, `mongosh`의 기록이 남는 곳
- 정적 파일의 상태, 캐시, 머리글, 압축과 HTTPS로 돌리기
- 출처 제한의 정책이 적지 않은 것을 막는지(`default-src 'none'`), 사이트 주소와 인증 도메인이 채워졌는지, `unsafe-inline`과 `unsafe-eval`이 없는지, 404와 세션 응답에도 같은 정책이 붙는지
- 웹을 거친 로그인 확인과 게임 소켓(다른 `Origin`의 거부, 15초 쉬어도 이어짐, 머리글 시간 제한)
- 서버가 로그에 남기는 상태 줄(`server.health`)과 그 값이 모두 수인지. 최대 75초 기다린다
- 트랜잭션, 서버의 종료 코드와 시간, 백업과 복구, 스택을 내렸다 올린 뒤의 문서, 복제셋, 인증서
- IP별 요청 제한: 한도를 넘으면 429, `X-Forwarded-For`를 지어내도 막힘, 정적 파일과 주소가 다른 쪽은 막히지 않음

정책이 게임 화면과 구글 로그인을 막지 않는지는 이 검사가 아니라 `packages/client/e2e/contentSecurityPolicy.spec.ts`가 본다. 빌드한 화면을 `deploy/Caddyfile`에서 읽은 정책과 함께 내보내고, 게임 서버와 구글은 가짜로 답한다.

CI의 `deploy-smoke` job이 `verify`, `e2e`와 나란히 이 검사를 돌린다. 저장소의 비밀을 읽지 않는다. 실패하면 검사의 출력과 컨테이너 로그를 artifact로 올린다.

## Constraints

- 게임 상태가 프로세스 하나의 메모리에 있어 `server`는 하나만 띄운다. 갱신하면 접속이 모두 끊기고, 클라이언트는 스스로 다시 붙지 않는다.
- `mongo`가 혼자 죽었다 다시 뜨면, 살아 있는 서버의 저장 큐(`asyncWriteQueue.ts`)는 기다렸다가 최신 내용을 쓴다. 그동안 서버가 꺼지거나 죽으면 쓰지 못한 저장이 사라진다.
- 운영 모드의 기동(실제 Firebase), 실제 도메인의 인증서 발급, 구글 로그인은 검사가 확인하지 못한다. 첫 배포 때 사람이 본다.
- 검사는 캐릭터를 만들지 않으므로 끌 때 남은 저장이 쓰이는 것은 드러나지 않는다. 백업하는 동안 쓰기가 들어오는 경우와 본문 시간 제한도 검사하지 않는다.
- Docker의 네트워크 구성에 따라 여러 접속자가 Docker 쪽 주소 하나로 보일 수 있다. 그러면 모두가 요청 한도 하나를 나눠 쓴다. 특히 IPv6가 그렇다. 첫 배포 때 사람이 로그의 주소를 본다.
- 출처 제한은 끼워 넣은 스크립트가 돈 뒤의 모든 길을 막지는 못한다. 다른 주소로 옮겨 가거나 새 창을 여는 것과, 허용한 구글 API로 데이터를 보내는 것은 남는다.
- 정적 파일까지 포함한 접근 로그, 메트릭을 모아 보는 화면과 경보, 무중단 배포, HSTS는 없다.

## Decisions

| Decision | Rationale |
|---|---|
| 배포 장소: 서버 한 대, Docker compose | 게임 상태가 프로세스 하나의 메모리에 있어 여러 대로 나눌 수 없다 |
| 정적 파일을 내보내는 곳: 앞단 웹 서버. 게임 서버에 넣지 않는다 | 게임 서버의 코드와 의존성이 늘지 않고, HTTPS도 같은 곳에서 끝난다 |
| 웹 서버: Caddy | 인증서를 받고 갱신하는 일을 스스로 한다 |
| MongoDB: 한 대짜리 복제셋 | 은행이 트랜잭션을 쓴다 |
| MongoDB의 비밀번호: 두지 않고 안쪽 네트워크에만 둔다 | 포트를 열지 않는다. 복제셋에서 비밀번호를 쓰려면 키 파일도 관리해야 한다 |
| 이미지를 만드는 곳: 그 서버에서 바로 빌드한다 | 이미지 저장소와 그 자격증명이 필요 없다 |
| 요청 시간 제한: 웹 서버에서 | 바깥의 요청은 모두 그곳을 지난다 |
| 요청 횟수 제한: 게임 서버에서 | 기본 Caddy 이미지에는 요청 횟수를 제한하는 모듈이 없다 |
| 검사의 로그인: 개발용 로그인을 겹쳐 켠다 | 비밀 값 없이 CI에서 돈다. 운영 파일에는 그 설정이 없다 |
| `Cross-Origin-Opener-Policy`: 두지 않는다 | Google 로그인 창과의 연결을 끊는다 |
| 뺄 권한: 모두 뺀다. 되돌려 주는 것은 없다 | 세 서비스 모두 권한 없이 돈다. Docker Engine은 20.10부터 1024보다 낮은 포트를 권한 없이 열게 하고, 이 구성은 25 이상을 요구한다 |
| `mongo`의 사용자: compose에서 `mongodb`로 정한다 | root로 뜨면 권한 없이 사용자를 바꾸지 못해 기동이 실패한다. `CHOWN`, `SETUID`, `SETGID`를 되돌려 주는 방법은 권한을 남긴다 |
| `mongosh`의 기록: `HOME`을 `/tmp`로 옮긴다 | DB 볼륨에 도구의 기록을 섞지 않는다. 컨테이너를 새로 만들면 사라져도 되는 기록이다 |
| `web`의 사용자: root 그대로 둔다 | 권한을 모두 빼면 root도 파일 권한을 넘지 못한다. 사용자를 바꾸려면 이미지를 고쳐 인증서 볼륨의 주인을 맞춰야 한다 |
| 권한을 확인하는 곳: 떠 있는 프로세스의 `/proc/1/status` | compose 파일의 글자만 보면 적용되지 않은 것을 놓친다 |
| 출처 제한을 붙이는 곳: Caddy | 다른 보안 머리글이 이미 그곳에 있고, 화면을 내보내는 것도 Caddy다 |
| 출처 제한의 방식: 처음부터 막는다. 알리기만 하는 꼴(`Report-Only`)은 거치지 않는다 | 사용자가 생기기 전에 빌드한 화면으로 시험해 걸리는 것을 찾았다. 알림을 모을 곳도 없다 |
| 허용하는 인증 도메인: `*.firebaseapp.com`이 아니라 설정한 도메인 하나 | 아무나 Firebase 프로젝트를 만들 수 있어 넓은 꼴은 막는 뜻이 없다 |
| 구글 스크립트: 출처 `https://apis.google.com`을 허용한다 | SDK가 주소를 정하고 내용이 바뀌므로 해시로 고정할 수 없다 |
| Zod의 떠보기: `jitless`로 끈다. `'unsafe-eval'`을 열지 않는다 | 해는 없지만 화면을 열 때마다 나는 위반이 진짜 위반을 가린다 |
| 출처 제한을 시험하는 정책: `deploy/Caddyfile`에서 읽는다 | 베껴 적으면 운영과 어긋난 정책을 시험하게 된다 |
