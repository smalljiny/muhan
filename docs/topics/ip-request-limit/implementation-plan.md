# Implementation Plan: ip-request-limit

## Overview

게임 서버가 받는 HTTP 요청과 게임 소켓의 업그레이드 요청을 접속한 쪽의 IP마다 토큰 버킷으로 세어, 한도를 넘으면 쿠키, Origin, 본문을 보기 전에 429로 끝낸다. 먼저 프록시 뒤에서 접속한 쪽의 주소를 읽게 하고(Story 1), 그 주소로 제한을 걸고(Story 2), 운영 구성에서 확인한 뒤(Story 3), 문서를 맞춘다(Story 4).

## Spec Reference
> Based on: `docs/topics/ip-request-limit/spec.md`

### 목표와 Story

| 목표 | Story |
|---|---|
| G1 접속한 쪽의 주소를 안다 | 1, 3(운영 구성에서 확인) |
| G2 IP마다 세어 막는다 | 2 |
| G3 운영 구성에서 확인한다 | 3 |
| 스펙 3.5의 문서 | 4 |

차례는 1 → 2 → 3 → 4다. `TRUST_PROXY: 'true'`는 Story 1에서 `compose.prod.yml`에 함께 넣는다. Story 2가 먼저 들어가면 운영에서 모두가 Caddy의 주소 하나로 묶인다.

### 모든 Story의 공통 규칙

- **전체 검사**: 저장소 루트에서 `pnpm build && pnpm type-check && pnpm lint && pnpm test && pnpm deps:check && pnpm knip`이 exit 0이다.
- 새 모듈과 그 모듈을 쓰는 코드를 같은 커밋에 넣는다. knip이 쓰지 않는 export를 잡는다. 다른 파일이 쓰지 않는 타입과 상수는 export하지 않는다.
- 패키지를 더하지 않는다.
- **고치지 않는 파일**: `packages/server/src/ws/` 아래 전부, `packages/server/src/auth/` 아래 전부, `packages/shared/`, `packages/client/`, `deploy/Caddyfile`, `deploy/compose.smoke.yml`, `deploy/smoke-client.mjs`, `docker-compose.yml`, `README.md`, `docs/topics/ip-request-limit/spec.md`. `PROTOCOL_VERSION`도 그대로다.
- `packages/server/src/index.ts`와 `docs/deploy.md`는 함께 진행하는 토픽도 고친다. 아래에 적은 줄만 더하거나 바꾸고 둘레를 정리하지 않는다.

## Story List

### [x] Story 1: 프록시 뒤에서 접속한 쪽의 주소를 읽는다
- **Type**: tdd
- **Goal**: `TRUST_PROXY`가 참일 때만 바로 앞의 연결 하나를 믿어 `request.ip`가 접속한 쪽의 주소가 되게 한다.
- **Tasks**:
  - [x] T1.1 — Write failing tests for TRUST_PROXY parsing and request.ip
    - 새 파일 `packages/server/src/config/envHttp.test.ts`. `envFirebase.test.ts`처럼 `EnvSchema`를 바로 부른다.
      - 없으면 `false`, `'true'`면 `true`, `'false'`면 `false`다.
      - `'yes'`, `'1'`, 빈 글자는 거부한다.
    - 새 파일 `packages/server/src/app.trustProxy.test.ts`. `buildApp()` 뒤에 `request.ip`를 돌려주는 시험용 라우트를 붙이고, `app.inject`의 `remoteAddress`를 `10.0.0.5`로 준다.

      | `trustProxy` | `X-Forwarded-For` | `request.ip` |
      |---|---|---|
      | `true` | `9.9.9.9, 1.1.1.1` | `1.1.1.1` |
      | `true` | 없음 | `10.0.0.5` |
      | `false` | `9.9.9.9` | `10.0.0.5` |
      | 주지 않음 | `9.9.9.9` | `10.0.0.5` |
    - `packages/server/src/app.test.ts`의 `buildApp` deps 키 타입 시험에 `'trustProxy'`를 더한다.
    - 구현하기 전에 돌려 실패하는 것을 확인한다.
  - [x] T1.2 — Add TRUST_PROXY to the env schema
    - `packages/server/src/config/env.ts`. `DEV_LOGIN_ENABLED`와 같이 `z.enum(['true', 'false']).default('false').transform(...)`를 쓴다.
    - 프록시 없이 켜면 지어낸 주소로 제한을 피할 수 있다고 주석에 적는다.
  - [x] T1.3 — Pass the one-hop trust function from buildApp to Fastify
    - `packages/server/src/app.ts`의 deps에 `trustProxy?: boolean`을 더한다.
    - 참이면 `(_address, hop) => hop === 0`, 아니면 `false`를 http와 https 두 갈래에 모두 준다.
    - 숫자를 쓰지 않는 까닭(Fastify 5.12.8이 머리글을 믿지 않는다)을 주석에 적는다.
  - [x] T1.4 — Wire TRUST_PROXY in index.ts and compose.prod.yml
    - `packages/server/src/index.ts`의 `buildApp` 호출에 `trustProxy: config.TRUST_PROXY` 한 줄을 더한다.
    - `compose.prod.yml`의 `server.environment`에 `TRUST_PROXY: 'true'`를 더하고, 포트를 열지 않아 바로 앞이 늘 `web`이라는 까닭을 한 줄 주석으로 적는다.
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/config/envHttp.test.ts src/app.trustProxy.test.ts src/app.test.ts`가 exit 0이고 `Test Files  3 passed (3)`을 찍는다.
  - [x] T1.1의 시험이 구현하기 전에 실패한 출력을 Story 보고에 남겼다.
  - [x] `grep -n 'trustProxy: config.TRUST_PROXY' packages/server/src/index.ts`가 한 줄을 찍는다.
  - [x] `grep -n "TRUST_PROXY: 'true'" compose.prod.yml`이 한 줄을 찍는다.
  - [x] 전체 검사가 exit 0이다.
- **Done**: fd027a1dfe78900a08f149b20283ce705d495da5
- **Commit**: `feat(server): 프록시 뒤에서 접속한 쪽의 주소를 읽는다`
  ```
  TRUST_PROXY가 true일 때만 바로 앞의 연결 하나를 믿는다. 기본은 믿지 않는다.
  운영 구성에서는 바로 앞이 늘 Caddy이므로 켠다.
  ```

### [x] Story 2: IP마다 요청 횟수를 제한한다
- **Type**: tdd
- **Goal**: 한도를 넘은 요청과 게임 소켓의 업그레이드를 쿠키, Origin, 본문을 보기 전에 429로 끝낸다.
- **Tasks**:
  - [x] T2.1 — Write failing tests for the client key
    - 새 파일 `packages/server/src/http/clientKey.test.ts`

      | 입력 | 확인할 것 |
      |---|---|
      | `1.2.3.4` | 그대로 |
      | `::ffff:1.2.3.4`, `::ffff:102:304`, `0:0:0:0:0:FFFF:1.2.3.4` | 모두 `1.2.3.4` |
      | `2001:db8::1`, `2001:0DB8:0:0:ffff::9`, `2001:db8:0:0:1:2:3:4` | 셋이 같은 열쇠 |
      | `2001:db8:0:1::1` | 위의 셋과 다른 열쇠 |
      | `::1` | 오류 없이 열쇠가 나오고 IPv4의 열쇠와 다르다 |
      | `fe80::1%en0` | `fe80::1`과 같은 열쇠 |
      | `undefined`, 빈 글자, `unknown`, `1.2.3.4:5678` | 모두 같은 열쇠 하나이고, 위의 어느 열쇠와도 다르다 |
  - [x] T2.2 — Write failing tests for the token bucket limiter
    - 새 파일 `packages/server/src/http/requestRateLimiter.test.ts`. 시각은 바꿔 넣은 시계로만 움직인다.
      - 한도만큼 받고 그다음을 막는다. 열쇠가 다르면 서로 영향이 없다.
      - 시간이 지난 만큼 차고, 오래 쉬어도 한도를 넘게 차지 않는다.
      - 막힌 요청은 토큰을 쓰지 않는다. 막힌 뒤 여러 번 더 시도해도 처음에 토큰이 찰 시각에 하나를 받는다.
      - 기다릴 초는 올림하고 1 이상이다. 1초에 2개면 1이다. 시험용 값 여럿(예: 1초에 1개에서 방금 다 씀, 반쯤 참)으로 경계를 본다.
      - 가득 찰 만큼 쉰 버킷은 다음 요청 때 지워진다(`bucketCount()`로 본다).
      - 상한(시험에서는 2)을 넘으면 가장 오래 쓰지 않은 것이 지워진다. 막힌 요청도 쓴 것으로 쳐서, 방금 막힌 열쇠가 먼저 지워지지 않는다.
  - [x] T2.3 — Write failing tests for the hook and the rejected upgrade
    - 새 파일 `packages/server/src/http/rateLimitHook.test.ts`. `buildApp`에 작은 한도와 멈춘 시계를 주고 `app.inject`로 본다.
      - 넘으면 상태 429, 본문 `{"error":"too_many_requests"}`, `Retry-After`, `Cache-Control: no-store`다. 시계를 움직이면 다시 받는다.
      - `/health`와 `/health?x=1`은 세지도 막지도 않는다. 한도를 다 쓴 뒤에도 200이고, 여러 번 불러도 다른 요청의 토큰이 줄지 않는다.
      - 없는 경로도 세고 막는다.
      - `registerSessionRoutes`를 붙인 앱에서 Origin이 없고 본문도 16KiB를 넘는 `POST /auth/session`이 한도 안에서는 403, 한도를 넘으면 429다. `sessionRoutes.testutil.ts`를 쓴다.
      - 쿠키가 있는 `GET /auth/session`이 막히면 `validateSessionCookie`를 부르지 않는다.
      - `trustProxy`가 참이면 마지막 `X-Forwarded-For`가 다른 두 접속자를 따로 센다. 앞쪽에 지어낸 주소를 바꿔 넣어도 같은 버킷이다.
      - `trustProxy`가 거짓이면 `X-Forwarded-For`를 바꿔도 같은 버킷이다.
      - 한도를 주지 않은 `buildApp`은 요청 200개를 보내도 429가 없다.
    - 새 파일 `packages/server/src/http/upgradeRateLimit.test.ts`. 실제 서버(`startTestServer`)와 실제 `ws` 클라이언트를 쓴다. `ws/wsTestClient.testutil.ts`의 도우미를 고치지 않고 불러 쓰고, 환경 변수의 준비와 되돌리기는 `ws/upgradeError.gate.test.ts`를 따른다.
      - 한도 1에서 유효한 첫 업그레이드는 열린다. 둘째는 `readRejectedUpgrade`로 읽어 429, 본문, `retry-after`를 본다.
      - 첫 연결만 남아 `app.wsConnections.size`가 1이고, 둘째의 쿠키는 검증하지 않는다.
  - [x] T2.4 — Write failing tests for the limit env values
    - `envHttp.test.ts`에 더한다. 기본은 120과 2다. 둘 다 `'0'`, `'-1'`, `'1.5'`, `'abc'`, 빈 글자를 거부한다.
    - `app.test.ts`의 deps 키 타입 시험에 `'httpRateLimit'`을 더한다.
    - T2.1~T2.4를 구현하기 전에 돌려 실패하는 것을 확인한다.
  - [x] T2.5 — Implement the client key and the limiter
    - `packages/server/src/http/clientKey.ts`: `clientKey(ip: string | undefined): string`
      - `node:net`의 `isIPv4`, `isIPv6`로 가른다. IPv6는 `%` 뒤를 떼고 `new URL('http://[…]/').hostname`으로 꼴을 맞춘 뒤 여덟 묶음으로 펼친다.
      - IPv4를 담은 것이면 마지막 두 묶음에서 IPv4를 만들고, 아니면 앞 네 묶음을 쓴다.
    - `packages/server/src/http/requestRateLimiter.ts`: `createRequestRateLimiter({ capacity, refillPerSec, now, maxBuckets })`
      - `ws/connectionQuota.ts`처럼 상태를 클로저에 둔다. `maxBuckets`의 기본은 10,000이다.
      - `check(key)`는 `{ allowed: true }`나 `{ allowed: false, retryAfterSec }`를 돌려준다. `bucketCount()`는 시험용이다.
      - 버킷은 남은 토큰과 마지막으로 쓴 시각이다. 쓸 때마다(막힐 때도) `Map`에서 지우고 새 객체를 다시 넣어 앞쪽이 가장 오래 쓰지 않은 것이 되게 한다.
      - 앞에서부터, 쉰 시간이 `capacity / refillPerSec`초 이상인 버킷을 지우고 아닌 것을 만나면 멈춘다. 그만큼 쉬면 토큰이 얼마였든 가득 차므로 차례가 맞고, 모두 훑지 않아도 빠뜨리지 않는다. 그 뒤 상한을 넘는 만큼 앞에서 지운다.
  - [x] T2.6 — Register the limit hook in buildApp and pass the limits at boot
    - `packages/server/src/http/rateLimitHook.ts`: `registerRateLimit(app, limits)`가 앱 루트에 `onRequest` 훅을 건다.
      - `request.routeOptions.url`이 `/health`이면 세지 않는다. 주소의 글자를 견주지 않아 물음표 뒤가 붙어도 같다.
      - `limits`는 `{ capacity, refillPerSec, now? }`이고 `now`의 기본은 `performance.now()`다.
    - `app.ts`의 deps에 `httpRateLimit?`를 더하고, 준 때만 `/health`보다 앞에서 `registerRateLimit`을 부른다.
    - `env.ts`에 `HTTP_RATE_CAPACITY`(기본 120)와 `HTTP_RATE_REFILL_PER_SEC`(기본 2)를 `z.coerce.number().int().min(1).default(...)`로 더한다.
    - `index.ts`의 `buildApp` 호출에 `httpRateLimit`을 늘 준다.
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/http/clientKey.test.ts src/http/requestRateLimiter.test.ts src/http/rateLimitHook.test.ts src/http/upgradeRateLimit.test.ts src/config/envHttp.test.ts src/app.test.ts`가 exit 0이고 `Test Files  6 passed (6)`을 찍는다.
  - [x] T2.1~T2.4의 시험이 구현하기 전에 실패한 출력을 Story 보고에 남겼다.
  - [x] `grep -nE 'HTTP_RATE_(CAPACITY|REFILL_PER_SEC)' packages/server/src/index.ts`가 두 이름을 모두 찍는다.
  - [x] `git diff --stat HEAD -- packages/server/src/ws packages/server/src/auth packages/shared packages/client`가 커밋하기 전에 아무것도 찍지 않는다.
  - [x] 전체 검사가 exit 0이다.
- **Done**: 55af990ee4087322f89f1bbb810cc7efb3bb9e80
- **Commit**: `feat(server): IP마다 HTTP 요청 횟수를 제한한다`
  ```
  한 주소에서 한꺼번에 120개, 그 뒤로 1초에 2개까지 받는다. 넘으면 쿠키, Origin,
  본문을 보기 전에 429로 끝낸다. 게임 소켓의 업그레이드도 같고 /health는 세지 않는다.
  IPv6는 앞 64비트로 묶는다.
  ```

### [x] Story 3: 운영 구성에서 한도를 바꾸고 확인한다
- **Type**: infra
- **Goal**: `.env`로 한도를 바꿀 수 있게 하고, Caddy를 거친 요청이 접속한 쪽마다 막히는지 스모크로 확인한다.
- **Tasks**:
  - [x] T3.1 — Add the limit check to deploy/smoke.sh
    - 앞머리의 `unset` 목록에 `HTTP_RATE_CAPACITY`와 `HTTP_RATE_REFILL_PER_SEC`를 더한다.
    - `check_rate_limit`을 만들어 `check_persistence` 뒤, `COMPLETED=1` 앞에서 부른다. bash 3.2에서 돌아야 한다.
    - 확인은 아래 차례로 한다.

      | 차례 | 보내는 것 | 기대 |
      |---|---|---|
      | 1 | `/auth/session?n=[1-300]`을 `curl -Z --parallel-max 50`으로 한꺼번에. 상태를 한 줄에 하나씩 받는다 | 200과 429뿐이고 합이 300. 200이 100개 이상, 429가 1개 이상 |
      | 2 | `request /auth/session`을 429가 나올 때까지 10번까지 잇달아 | 429, `Retry-After` 1, `Cache-Control` `no-store`, 본문에 `too_many_requests` |
      | 3 | 2와 같되 `-H 'X-Forwarded-For: 203.0.113.7'` | 429. 지어낸 주소를 믿으면 새 버킷이라 10번 모두 200이다 |
      | 4 | `request /` | 200 |
      | 5 | `server` 컨테이너에서 `web`으로 `/auth/session`을 한꺼번에 30번 | 모두 200. 주소가 달라 버킷이 따로다 |
    - 2와 3에서 한 번만 보내지 않는 까닭: 0.5초마다 토큰이 하나 차서, 한도를 다 쓴 직후에도 한 번은 200일 수 있다.
    - 5가 필요한 까닭: `TRUST_PROXY`가 빠져 모두가 Caddy의 주소로 묶여도 1~4는 통과한다. 30번을 보내는 것은 컨테이너에서 명령이 뜨는 동안 찬 토큰 몇 개로 헛되이 통과하지 않게 하려는 것이다.
    - 5는 `dc exec -T server node -e`로 `node:https`를 쓴다. `host: 'web'`, `servername: 'localhost'`, `Host: localhost`를 주고 `$WORK/ca.crt`는 표준 입력으로 넘긴다. 인증서 검증을 끄지 않는다.
  - [x] T3.2 — Run the smoke check before the compose change and record the result
    - 1~5가 통과해야 한다. 기본 한도와 `TRUST_PROXY`는 앞의 Story에 있다.
    - `compose.prod.yml`의 `TRUST_PROXY`를 잠시 `'false'`로 바꿔 돌려 5가 실패하는 것을 본 뒤 되돌린다.
  - [x] T3.3 — Read both limits from .env in compose.prod.yml
    - `server.environment`에 `HTTP_RATE_CAPACITY: ${HTTP_RATE_CAPACITY:-120}`과 `HTTP_RATE_REFILL_PER_SEC: ${HTTP_RATE_REFILL_PER_SEC:-2}`를 더한다.
    - `deploy/env.example`의 "비워 두면 기본값을 쓴다" 아래에 두 값을 뜻과 함께 주석으로 적는다.
- **Completion Criteria**:
  - [x] `bash -n deploy/smoke.sh`가 exit 0이다.
  - [x] `bash deploy/smoke.sh`가 exit 0이고 마지막 줄이 `모두 통과했다.`다. 출력에 T3.1의 다섯 확인이 모두 `ok - `로 나온다.
  - [x] `TRUST_PROXY`를 `'false'`로 바꾸면 T3.1의 5가 `not ok - `로 끝난다. 확인한 뒤 되돌려 `grep -n "TRUST_PROXY: 'true'" compose.prod.yml`이 한 줄을 찍는다.
  - [x] 아래 명령이 `HTTP_RATE_CAPACITY: "120"`과 `HTTP_RATE_REFILL_PER_SEC: "2"`를 찍는다(비어 있으면 기본값).
    ```bash
    SITE_ADDRESS=x FIREBASE_PROJECT_ID=x FIREBASE_WEB_API_KEY=x FIREBASE_AUTH_DOMAIN=x FIREBASE_KEY_FILE=/dev/null HTTP_RATE_CAPACITY= HTTP_RATE_REFILL_PER_SEC= docker compose --env-file /dev/null -f compose.prod.yml config | grep 'HTTP_RATE_'
    ```
  - [x] 위의 명령에서 두 값을 `7`과 `3`으로 바꾸면 `"7"`과 `"3"`을 찍는다.
  - [x] `grep -cE '^# HTTP_RATE_(CAPACITY=120|REFILL_PER_SEC=2)$' deploy/env.example`이 `2`를 찍는다.
  - [x] 전체 검사가 exit 0이다.
- **Done**: 01fddd55987c022ae78e4530ab87946a6dd427e3
- **Commit**: `feat(build): 운영 구성에서 요청 한도를 바꾸고 확인한다`
  ```
  두 한도를 .env에서 받고 비어 있으면 기본값을 쓴다. 스모크는 Caddy를 거쳐 429가
  나는지, 주소를 지어내도 막히는지, 주소가 다른 쪽은 막히지 않는지를 본다.
  ```

### [ ] Story 4: 문서를 지금의 동작에 맞춘다
- **Type**: config
- **Goal**: 한도를 바꾸는 방법, 로그에 남는 주소, 첫 배포에서 볼 것을 적고 "제한이 없다"는 설명을 고친다.
- **Tasks**:
  - [ ] T4.1 — Update docs/deploy.md
    - 「값 채우기」의 표에 `HTTP_RATE_CAPACITY`와 `HTTP_RATE_REFILL_PER_SEC`를 더한다. 여럿이 주소 하나를 쓰는 곳에서 막히면 늘리고, `.env`를 고친 뒤 게임 서버를 다시 띄워야 하며 그때 접속이 끊긴다고 적는다.
    - 「준비물」의 도메인 항목에, 로그의 주소를 확인하기 전에는 IPv6 주소(AAAA 레코드)를 등록하지 않는다고 적는다.
    - 「기동」의 첫 배포 확인에 한 항목을 더한다. 서로 다른 곳에서 접속해 `server` 로그의 `remoteAddress`가 실제 접속한 쪽의 주소인지 본다. 모두 Docker 쪽 주소 하나로 보이면 모두가 한도 하나를 나눠 쓴다.
    - 「로그」에 `server`의 요청 로그에 접속한 쪽의 IP가 남고 막힌 요청도 남는다고 적는다.
    - 「아직 없는 것」에서 `IP별 요청 횟수 제한`을 뺀다. `바깥 요청의 IP를 남기는 접근 로그`는 `정적 파일까지 포함한 바깥 요청의 접근 로그`로 고친다. 게임 서버로 온 요청의 IP는 이제 남는다.
  - [ ] T4.2 — Update docs/specs/auth-session.md
    - 「인증 게이트」와 「upgrade 인증 흐름」: 세 검사보다 먼저 IP별 제한이 429 `too_many_requests`로 끝낼 수 있다. 계정별 정원의 429 `too_many_connections`와 다르다.
    - 오류 로그의 설명: 접속한 쪽의 주소는 `TRUST_PROXY`가 참이면 프록시에 붙은 쪽의 주소다.
    - 「로그인과 로그아웃」: 세 라우트가 모두 IP별 제한을 받는다고 적고, `POST`의 표 맨 위에 `IP별 한도를 넘었다 | 429 too_many_requests` 행을 더한다.
    - 「Env config」: `TRUST_PROXY`, `HTTP_RATE_CAPACITY`, `HTTP_RATE_REFILL_PER_SEC`의 기본값과 뜻을 더한다. 필드 수를 적은 글도 맞춘다.
    - 세는 단위(IPv4, IPv6의 앞 64비트, IP가 아닌 값), 버킷의 상한, `/health` 예외를 적은 짧은 절 「IP별 요청 제한」을 더한다. 이 문서가 이 제한의 기준이다.
    - 「제약사항」의 `IP별 요청 제한은 없다`를 고친다. 계정별 발급 제한과 IP별 제한 모두 서버의 메모리에만 있고, 여러 주소를 쓰는 공격은 막지 않는다.
    - 「Decisions」에 스펙 4절의 결정 가운데 서버에 두는 까닭, 바로 앞 하나만 믿는 까닭, 막힌 요청을 세지 않는 까닭을 옮긴다.
  - [ ] T4.3 — Update docs/specs/production-stack.md
    - 「서비스」: `server`는 `TRUST_PROXY`가 `'true'`이고 한도 둘을 `.env`에서 받는다. Caddy는 바깥에서 온 `X-Forwarded-For`를 버리고 붙은 쪽의 주소로 바꾼다.
    - 「검사」의 목록에 IP별 요청 제한의 확인을 더한다.
    - 「Constraints」의 `IP별 요청 제한, 접근 로그, …는 없다`에서 첫 항목을 빼고, Docker의 네트워크 구성에 따라 여러 접속자가 주소 하나로 보일 수 있다고 적는다.
    - 「Decisions」에 `요청 횟수 제한: 게임 서버에서`와 까닭(기본 Caddy 이미지에 모듈이 없다)을 더한다.
  - [ ] T4.4 — Update docs/specs/transport-protocol.md
    - 「앱 연결」에 `buildApp`의 `trustProxy`와 `httpRateLimit`을 한두 문장으로 더하고 기준 문서로 `auth-session.md`를 잇는다.
  - [ ] T4.5 — Check the other documents for the same claim
    - 미리 찾아본 것 가운데 고치지 않는 것: `transport-protocol.md`의 `gameAuthPreValidation.ts` 행과 `ws-resource-guard.md`의 게이트 순서는 그 파일 안의 차례라 그대로 맞다. `ws-rate-limit.md`는 이어진 소켓의 프레임을, `architecture.md`는 그때의 결정을 다룬다.
    - `grep -rnE 'IP별|IP마다|trustProxy|TRUST_PROXY' docs README.md --include='*.md'`의 결과를 모두 읽어 남은 옛 설명이 없는지 본다.
- **Completion Criteria**:
  - [ ] `grep -nE 'IP별 요청 제한은 없다|IP별 제한은 #209에 남아' docs/specs/auth-session.md`가 exit 1이고 아무것도 찍지 않는다.
  - [ ] `grep -n 'IP별 요청 제한, 접근 로그' docs/specs/production-stack.md`가 exit 1이고 아무것도 찍지 않는다.
  - [ ] `grep -nE '^- (IP별 요청 횟수 제한|바깥 요청의 IP를 남기는 접근 로그)$' docs/deploy.md`가 exit 1이고 아무것도 찍지 않는다.
  - [ ] `grep -lE 'HTTP_RATE_CAPACITY' docs/deploy.md docs/specs/auth-session.md docs/specs/production-stack.md`가 세 파일을 모두 찍는다.
  - [ ] `grep -nE 'AAAA|remoteAddress' docs/deploy.md`가 두 낱말을 모두 찍는다.
  - [ ] `grep -n 'httpRateLimit' docs/specs/transport-protocol.md`가 한 줄 이상 찍는다.
  - [ ] T4.5의 `grep` 결과에 제한이 없다고 적은 줄이 없다(`docs/topics/`는 뺀다).
  - [ ] 전체 검사가 exit 0이다.
- **Commit**: `docs(specs): IP별 요청 제한과 로그에 남는 주소를 설명한다`
  ```
  한도를 바꾸는 방법과 첫 배포에서 볼 것을 적는다. 로그의 주소를 확인하기
  전에는 도메인에 IPv6 주소를 등록하지 않는다.
  ```

## Risks

| 위험 | 대응 |
|---|---|
| compose로 도는 e2e는 모든 요청이 한 주소에서 와서 버킷 하나를 나눠 쓴다 | 차례로 하나씩 돌고(`workers: 1`) 서버로 가는 요청은 시험마다 몇 개이며, 스택을 다시 만들면 버킷도 비워진다. PR의 CI `e2e` job이 통과하는지 본다. 429가 나면 시험을 고치지 말고 요청 수부터 센다 |
| 스모크를 도는 컴퓨터가 느려 토큰이 차는 속도를 따라잡지 못한다 | 300개를 보내므로 90초 안에만 끝나면 반드시 막힌다. 잇달아 보내는 확인은 429가 나올 때까지 되풀이한다 |
| 함께 진행하는 토픽과 `index.ts`, `docs/deploy.md`가 겹친다 | 적은 줄만 더한다. 합친 뒤 `buildApp` 호출에 `trustProxy`와 `httpRateLimit`이 남았는지 본다 |
