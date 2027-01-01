# Implementation Plan: content-security-policy

## Overview

운영 웹 서버(Caddy)가 모든 응답에 `Content-Security-Policy`를 붙여, 화면이 스크립트와 데이터와 창틀을 정해진 곳에서만 받게 한다. 정책이 켜진 채 게임 화면과 구글 로그인이 도는지는 빌드한 화면을 쓰는 e2e가, 실제 응답에 값이 채워졌는지는 `deploy/smoke.sh`가 확인한다.

Story는 셋이다. 차례와 나눈 까닭은 다음과 같다.

- **1. 정책, 환경 변수, Zod 설정, e2e**: e2e는 `deploy/Caddyfile`의 정책을 읽으므로 정책보다 먼저 커밋하면 CI가 실패한다. Zod 설정이 없으면 위반이 남아 e2e가 실패한다. `web`에 `FIREBASE_AUTH_DOMAIN`을 넘기지 않고 정책만 커밋하면 그 커밋으로 띄운 곳의 로그인이 막힌다. 그래서 넷을 한 커밋에 넣는다. 제품 쪽의 변경은 몇 줄이고 대부분이 시험이라 더 나누지 않는다.
- **2. 스모크 확인**: 1의 정책과 환경 변수가 있어야 통과한다.
- **3. 문서**: 1과 2의 결과를 적는다.

## Spec Reference

> Based on: `docs/topics/content-security-policy/spec.md`

## 시작 조건

`container-least-privilege`(그 앞의 `server-health-log` 포함)가 develop에 병합된 뒤 그 develop에서 토픽 브랜치를 만든다. 시작하기 전에 다음을 본다.

- `grep -c 'check_health_log' deploy/smoke.sh`와 `grep -c 'check_privileges' deploy/smoke.sh`가 모두 2 이상을 찍는다.
- `grep -n '권한 축소' docs/deploy.md docs/specs/production-stack.md`가 exit 1이고 아무것도 찍지 않는다.
- `git status --short`에 이 토픽과 관계없는 변경이 없다.

## 공통 규칙

- 명령은 모두 저장소 루트에서 돌린다. 고칠 곳은 줄 번호가 아니라 함수, 서비스, 절의 이름으로 찾는다.
- 서버 코드, 프로토콜(`packages/shared`), `PROTOCOL_VERSION`, `.github`, `Dockerfile`, `deploy/compose.smoke.yml`은 고치지 않는다.
- e2e는 `pnpm --filter client exec playwright test e2e/<파일>`로 적은 파일만 돌린다. `resetStack`을 쓰는 스펙과 전체 e2e는 로컬에서 돌리지 않는다. 개발 DB가 초기화된다.
- `deploy/smoke.sh`는 한 번에 하나만 돌린다. 이 컴퓨터의 다른 컨테이너를 멈추거나 지우지 않고 `docker system prune` 같은 전체 정리 명령을 쓰지 않는다. 남은 것이 있으면 이름이 `muhan-smoke-`로 시작하는 것만 지운다.
- 파일을 잠시 고쳐 실패를 볼 때는 고치기 전의 완성본을 `mktemp`로 만든 파일에 복사해 두고, 되돌린 뒤 `cmp`가 exit 0인지 본다.

## Story List

### [x] Story 1: 화면이 불러올 출처를 제한하고 빌드한 화면으로 확인한다

- **Type**: tdd
- **Goal**: Caddy가 스펙 §3.1의 정책을 붙이고, 빌드한 화면이 그 정책 아래에서 위반 없이 게임과 구글 로그인까지 간다.
- **Tasks**:
  - [x] T1.1 — 정책을 읽고 빌드한 화면을 내보내는 도우미를 만든다
    - 새 파일: `packages/client/e2e/servedClient.ts`. 둘만 내보낸다.
    - `readPolicy(caddyfile: string, values: Readonly<Record<string, string>>): string`. 규칙은 이것뿐이다.
      1. 줄의 앞 공백을 떼었을 때 `Content-Security-Policy "`로 시작하는 줄이 정확히 하나여야 한다. 없거나 둘 이상이면 그 수를 적어 던진다.
      2. 그 뒤부터 같은 줄의 다음 큰따옴표까지가 값이다. 닫는 큰따옴표가 없으면 던진다.
      3. `values`의 이름마다 `{$이름}`을 모두 값으로 바꾼다. 그래도 `{$`가 남아 있으면 던진다.
    - `serveClient(outDir, policy)`: `node:http` 서버를 `127.0.0.1`의 빈 포트(0)에 열고 `{ origin, close }`를 준다.
      - 모든 응답(404 포함)에 정책을 붙인다.
      - 시작할 때 `outDir`의 파일 목록을 만들어 그 안에 있는 경로만 내보내고, `/`는 `index.html`이다. 글꼴은 이진 파일이므로 `buildClient`가 준 글이 아니라 디스크의 `Buffer`를 보낸다.
      - `Content-Type`은 확장자로 정한다(`.html`, `.js`, `.css`, `.svg`, `.woff2`, `.txt`. 나머지는 `application/octet-stream`).
  - [x] T1.2 — contentSecurityPolicy.spec.ts에 시험을 쓴다
    - 새 파일: `packages/client/e2e/contentSecurityPolicy.spec.ts`. 가짜 서버만 쓴다.
    - **준비**: `beforeAll`에서 `mkdtemp`로 만든 폴더에 `buildClient`로 한 번 빌드하고 `serveClient`로 연다. `afterAll`에서 서버를 닫고 폴더를 지운다. 정책은 `deploy/Caddyfile`을 `readPolicy`로 읽고 `SITE_ADDRESS`는 `game.example.test`, `FIREBASE_AUTH_DOMAIN`은 `login.example.test`로 바꾼다.
    - **주소**: `page.goto`에는 `serveClient`가 준 절대 주소를 쓴다. 설정의 `storageState`는 5173 출처에만 걸리므로 `FIRST_STEPS_DISMISSED`와 `FIRST_TIME_TIPS_SEEN`을 `addInitScript`로 넣는다.
    - **위반 모으기**: `goto` 전에 `addInitScript`로 `document`의 `securitypolicyviolation`을 듣고 `effectiveDirective`와 `blockedURI`를 배열에 쌓는다. 읽을 때는 `page.evaluate`와 `expect.poll`을 쓴다. `waitForFunction`은 페이지 안에서 `eval`에 걸릴 수 있어 쓰지 않는다.
    - **밖으로 가는 요청**: `context.route`로 `hostname`이 `127.0.0.1`이 아닌 것을 모두 받아 가짜로 답하고 주소를 모은다. `page.route`는 팝업에 걸리지 않는다. 정책에 막힌 요청도 `page.on('request')`에는 나올 수 있으므로 처리 함수에 닿은 것만 센다.

      | 시험 | 하는 일 | 기대 |
      |---|---|---|
      | `게임 화면은 위반 없이 돈다` | `serveGame`으로 들어가 1440×900에서 `안녕 말`을 보내고, `지도`를 눌러 가짜 지도를 받는다 | `chat:message` 프레임이 하나 나가고 지도가 보인다. 위반은 `[]` |
      | `구글 로그인은 위반 없이 팝업까지 간다` | `kind: 'google'`로 답하고 `구글로 로그인`을 누른다(T1.3) | 세 곳의 요청이 처리 함수에 닿고 팝업의 주소가 `https://login.example.test/__/auth/handler`로 시작한다. 위반은 `[]` |
      | `정해진 소켓은 막지 않고, 끼워 넣은 스크립트와 다른 출처는 막는다` | 개발용 로그인 화면에서 아래의 차례로 본다 | 아래 |
      | `실패한다: 정책을 읽을 수 없다` | `readPolicy`에 글을 바로 준다 | 줄이 없음, 둘, 닫는 큰따옴표가 없음, 모르는 `{$…}`가 남음의 네 경우가 저마다 까닭을 적고 던진다 |
    - 첫째 시험은 `regionMapScreen.ts`의 `input`, `pressMap`, `answerMap`, `mapFrame`을 쓴다. `serveGame`의 `keep`은 `chat:message`와 `map:view`만 담게 한다. `answerMap`은 담은 프레임을 모두 세므로 `count`에 2를 준다.
    - 셋째 시험의 차례는 다음과 같다.
      1. 화면이 열린 뒤 위반이 `[]`다.
      2. `ws://<서버 주소>/game`과 `wss://game.example.test/game`에 진짜 `WebSocket`을 열고 닫힐 때까지 기다린다. 연결은 실패하지만 위반은 여전히 `[]`다. `serveGame`은 `WebSocket`을 가짜로 바꿔 소켓의 정책을 보지 못하므로 여기서만 따로 본다.
      3. 글이 든 `<script>`를 붙인다. 스크립트가 세운 표시가 없고 `script-src-elem`, `inline` 위반이 잡힌다.
      4. `https://elsewhere.example.test/`로 `fetch`, `wss://elsewhere.example.test/`로 소켓, 같은 곳의 `<iframe>`을 연다. `connect-src` 위반 둘과 `frame-src` 위반 하나가 잡히고, 밖으로 가는 요청의 처리 함수에는 아무것도 닿지 않는다.
  - [x] T1.3 — 구글 로그인 시험에 작은 gapi 대역을 둔다
    - 기본 경로는 실제 SDK가 대역을 거쳐 창틀을 여는 것이다. SDK 소스(`@firebase/auth` 1.13.13의 `loadGapi`, `_openIframe`, `PopupOperation.onExecution`)의 차례는 다음과 같다.

      | 차례 | SDK가 하는 일 | 가짜 응답 |
      |---|---|---|
      | 1 | `https://apis.google.com/js/api.js?onload=<콜백>`을 `<script>`로 부른다 | 아래 대역 |
      | 2 | `gapi.load('gapi.iframes', { callback })`, `getContext().open({ where, url }, 준비)`로 인증 도메인의 창틀을 연다 | 빈 HTML |
      | 3 | 창틀이 `ping`에 답하면 `window.open`으로 `/__/auth/handler`를 연다 | 빈 HTML |
      | 4 | `https://identitytoolkit.googleapis.com/v1/projects`를 부른다. `authorizedDomains`에 지금 호스트가 없으면 팝업을 닫고 실패한다 | `{ projectId, authorizedDomains: ['127.0.0.1'] }`과 `access-control-allow-origin: *` |
    - 4가 팝업 **뒤**에 온다. 그래서 대역의 `ping`은 꼭 답해야 하고, 시험은 팝업을 본 뒤에 세 요청을 `expect.poll`로 기다린다. 차례 자체는 단언하지 않는다.
    - 대역은 다음 꼴이면 충분하다. 창틀의 `load`를 기다려 실제로 불러온 뒤에 넘어간다. 이름이 전역에 남지 않게 함수로 감싼다.

      ```js
      ;(() => {
        const ready = new URL(document.currentScript.src).searchParams.get('onload')
        const frame = { restyle: async () => {}, ping: async () => {}, register() {}, send() {} }
        const open = async ({ where, url }, prepare) => {
          const element = document.createElement('iframe')
          const loaded = new Promise((resolve) => element.addEventListener('load', resolve))
          element.src = url
          where.append(element)
          await loaded
          return prepare(frame)
        }
        window.gapi = {
          load: (_name, { callback }) => callback(),
          iframes: { CROSS_ORIGIN_IFRAMES_FILTER: null, getContext: () => ({ open }) },
        }
        window[ready]()
      })()
      ```
    - 이 대역으로 SDK가 창틀을 열지 못할 때만 직접 요청으로 바꾼다. 그때는 로그인 화면에서 `<script src>`, `<iframe>`, `fetch`로 세 출처를 직접 열어 모두 처리 함수에 닿고 위반이 없는지 보고, 시험의 이름에서 팝업을 뺀다. 어느 쪽을 썼는지와, 바꿨다면 SDK가 멈춘 곳을 Story 보고에 적는다.
  - [x] T1.4 — 정책이 없을 때 새 시험이 실패하는 것을 본다
    - `Caddyfile`을 고치기 전에 새 스펙을 돌린다. 정책을 읽는 `beforeAll`이 줄이 0개라는 까닭으로 실패한다.
  - [x] T1.5 — Caddyfile에 정책을, compose에 환경 변수를 더한다
    - `deploy/Caddyfile`의 사이트 블록 `header`에 스펙 §3.1의 열 지시를 표의 차례대로 한 줄로 더한다. 꼴은 `Content-Security-Policy "default-src 'none'; …; frame-ancestors 'none'"`이다. 나머지 머리글은 그대로 둔다.
    - 위에 주석 두 줄을 둔다: 화면의 밖으로 나가는 주소나 로그인 SDK를 바꾸면 여기도 고친다는 것, `e2e/contentSecurityPolicy.spec.ts`가 이 줄을 읽으므로 한 줄로 둔다는 것.
    - `compose.prod.yml`의 `web`의 `environment`에 `FIREBASE_AUTH_DOMAIN`을 `server`와 똑같은 `${FIREBASE_AUTH_DOMAIN:?…}`로 더한다.
    - 새 스펙을 다시 돌린다. 화면을 여는 세 시험이 `script-src`, `eval` 위반으로 실패한다. 다른 위반이 있으면 그 까닭부터 찾는다. 정책을 넓혀 넘기지 않는다.
  - [x] T1.6 — Zod의 떠보기를 끄고 첫 import로 둔다
    - `packages/client/package.json`의 `dependencies`에 `"zod": "catalog:"`를 더하고 `pnpm install`을 돌린다. `pnpm-lock.yaml`에는 `packages/client`의 `zod` 항목만 늘어야 한다.
    - 새 파일 `packages/client/src/zodConfig.ts`: `import { z } from 'zod'`와 `z.config({ jitless: true })`. 까닭을 주석으로 적는다(정책이 막는 `new Function`을 떠보지 않게 한다. 객체 스키마는 만들어질 때 이 값을 읽는다).
    - `packages/client/src/main.tsx`의 첫 import를 `import './zodConfig'`로 한다. react보다도 앞이며, `shared`의 스키마보다 먼저 불려야 한다는 주석을 단다.
    - 새 스펙이 모두 통과하는지 본다.
  - [x] T1.7 — 셋을 하나씩 빼어 어느 시험이 실패하는지 적는다
    - 하나만 빼고, 돌리고, 완성본으로 되돌린 뒤 다음으로 간다. 세 실행에서 실패한 시험의 이름과 위반을 Story 보고에 적는다. 표와 다르면 까닭을 밝힌다.

      | 잠시 빼는 것 | 실패할 시험 | 나올 것 |
      |---|---|---|
      | `script-src`의 `https://apis.google.com` | 구글 로그인 | `script-src-elem`, `https://apis.google.com/js/api.js…` 위반. 스크립트가 막혀 세 요청이 하나도 닿지 않는다 |
      | `img-src`의 `data:` | 화면을 여는 세 시험 | `img-src`, `data` 위반(묶음에 든 `logo.svg`) |
      | `main.tsx`의 `import './zodConfig'` | 화면을 여는 세 시험 | `script-src`, `eval` 위반 |
- **Completion Criteria**:
  - [x] T1.4와 T1.5의 실행이 적은 까닭으로 실패했고, T1.7의 세 실행이 저마다 exit 1이며 실패한 시험과 위반을 보고에 적었다.
  - [x] `pnpm --filter client exec playwright test e2e/contentSecurityPolicy.spec.ts`가 exit 0이고 실패와 건너뛴 시험이 없다.
  - [x] `pnpm --filter client exec playwright test e2e/googleLogin.spec.ts e2e/regionMap.spec.ts e2e/sayLabel.spec.ts e2e/sessionGate.spec.ts`가 exit 0이다.
  - [x] `pnpm install --frozen-lockfile`, `pnpm deps:check`, `pnpm knip`, `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm --filter client test`가 모두 exit 0이다.
  - [x] `git diff --numstat "$(git merge-base develop HEAD)" -- pnpm-lock.yaml`이 더한 줄 3, 지운 줄 0을 찍는다.
  - [x] `grep -m 1 '^import' packages/client/src/main.tsx`가 `import './zodConfig'`를 찍는다.
  - [x] `grep -c 'Content-Security-Policy "' deploy/Caddyfile`이 1을 찍고, `grep -n 'unsafe-' deploy/Caddyfile`이 exit 1이고 아무것도 찍지 않는다.
  - [x] `grep -c 'FIREBASE_AUTH_DOMAIN: ' compose.prod.yml`이 2를 찍는다.
  - [x] `bash deploy/smoke.sh`가 exit 0이고 `모두 통과했다.`를 찍는다(새 확인을 더하기 전의 스모크로 Caddy가 이 설정을 읽는지 본다).
  - [x] `docker ps -a --filter 'name=muhan-smoke-' -q`가 exit 0이고 아무것도 찍지 않는다.
  - [x] `git diff --quiet "$(git merge-base develop HEAD)" -- packages/server packages/shared packages/port .github Dockerfile deploy/compose.smoke.yml`이 exit 0이다. `PROTOCOL_VERSION`은 `packages/shared`에 있다.
- **Done**: 42f731f49a8b12fe6ab925ae7b2ea70bc0ee5d1b
- **Commit**: `feat(build): 화면이 스크립트와 데이터를 받을 출처를 제한한다`
  ```
  다른 사람이 쓴 글을 그리는 화면이라, 끼워 넣은 스크립트가 돌거나
  다른 곳으로 데이터를 보내지 못하게 Caddy가 정책을 붙인다.
  Zod가 eval을 떠보다 늘 내는 위반은 진짜 위반을 가리므로 끈다.
  빌드한 화면을 Caddyfile의 정책과 함께 내보내는 e2e가 게임 화면과
  구글 로그인이 막히지 않는지 확인한다.
  ```

### [x] Story 2: 운영 구성 검사가 실제 응답의 정책을 확인한다

- **Type**: infra
- **Goal**: 실제 이미지가 보낸 정책에 사이트 주소와 인증 도메인이 채워지지 않으면 `deploy/smoke.sh`가 실패한다.
- **Tasks**:
  - [x] T2.1 — check_static_files에 정책의 확인을 더한다
    - 파일: `deploy/smoke.sh`. 「보고」 절에 `expect_contains <이름> <들어 있어야 할 글> <실제>`를 더한다. `case`로 견주고, 없으면 실제 값을 찍으며 실패한다. 정책에는 비밀이 없다.
    - `check_static_files`의 `GET /` 머리글 확인들 뒤에서 `content-security-policy`를 지역 변수 `policy`에 담고 차례로 본다.

      | 확인의 이름 | 기대 |
      |---|---|
      | `GET /의 정책은 적지 않은 것을 막는다` | `default-src 'none';`이 있다 |
      | `GET /의 정책에 게임 소켓의 주소가 있다` | `connect-src 'self' wss://localhost `가 있다(끝의 빈칸까지) |
      | `GET /의 정책에 인증 도메인이 있다` | `frame-src https://smoke-project.example.com;`이 있다 |
      | `GET /의 정책에 unsafe-inline과 unsafe-eval이 없다` | 두 글자가 모두 없다 |
    - 이어서 `/no-such-page`와 `/auth/session`의 정책이 `$policy`와 같은지 `expect_equal`로 본다. 스펙 목표 1의 "모든 응답"을 404와 서버로 넘긴 응답에서 확인한다. `request`가 머리글과 본문을 덮어쓰므로 `GET /`의 본문 확인과 `asset` 찾기보다 뒤에 둔다.
    - bash 3.2에서 도는 문법만 쓰고 `fail`을 `$( … )` 안에서 부르지 않는다.
  - [x] T2.2 — compose의 환경 변수를 빼어 새 확인이 실패하는 것을 본다
    - `compose.prod.yml`에서 `web`의 `FIREBASE_AUTH_DOMAIN` 줄만 잠시 빼고 돌린다. `not ok - GET /의 정책에 인증 도메인이 있다`로 끝나고 실제 값에 `frame-src https://;`가 보인다. 그 줄을 Story 보고에 그대로 적는다.
    - 되돌린 뒤 `git diff --quiet HEAD -- compose.prod.yml`이 exit 0인지 본다.
  - [x] T2.3 — 되돌린 구성으로 전체 검사를 돌린다
- **Completion Criteria**:
  - [x] `bash -n deploy/smoke.sh`가 exit 0이다.
  - [x] T2.2의 실행이 적은 문구로 실패하고 exit 1이다.
  - [x] `bash deploy/smoke.sh`가 exit 0이고 `모두 통과했다.`와 표의 네 이름이 든 `ok - ` 줄을 찍는다.
  - [x] `docker ps -a --filter 'name=muhan-smoke-' -q`가 exit 0이고 아무것도 찍지 않는다.
  - [x] 첫 실행 전과 마지막 실행 뒤의 `docker ps -a --format '{{.Names}} {{.ID}}' | sort`가 같다. 달라졌으면 이 작업이 한 일인지 확인해 보고에 적는다.
  - [x] `git diff --name-only -- . ':!docs/topics'`가 `deploy/smoke.sh`만 찍는다.
  - [x] Docker를 쓸 수 없으면 이 Story를 끝낸 것으로 치지 않고 멈춰 알린다.
- **Done**: 45dd481f72b5912dbe0fbf22057270c83fed1dfe
- **Commit**: `test(build): 운영 구성 검사가 화면의 출처 제한을 확인한다`
  ```
  환경 변수가 웹 컨테이너에 닿지 않아도 Caddy는 빈 값으로 뜬다.
  그러면 로그인만 막히므로, 실제 응답에 게임의 주소와 인증 도메인이
  채워졌는지 본다. 없는 페이지와 세션 응답에도 같은 정책이 붙는지 본다.
  ```

### [ ] Story 3: 출처 제한을 기준 문서와 배포 안내에 적는다

- **Type**: config
- **Goal**: 기준 문서가 정책과 고치는 법을 적고, 두 문서의 남은 일에서 CSP가 빠진다.
- **Tasks**:
  - [ ] T3.1 — production-stack.md에 정책, 검사, 결정을 적는다
    - 「서비스」: `web`도 `FIREBASE_AUTH_DOMAIN`을 받아 정책에 쓴다는 한 구절을 더한다.
    - 「웹」: 스펙 §3.1의 표(지시, 값, 까닭)와, `wss://`를 따로 적는 까닭, 팝업은 대상이 아니라는 것, 위반을 모으는 주소가 없다는 것을 적는다. 이어서 클라이언트의 밖으로 나가는 주소나 로그인 SDK를 바꾸면 `deploy/Caddyfile`의 정책도 함께 고치고 e2e를 돌린다고 적는다.
    - 「검사」: 스모크가 보는 것에 정책의 값과 404, 세션 응답의 정책을 더한다. 게임 화면과 구글 로그인이 막히지 않는지는 `contentSecurityPolicy.spec.ts`가 가짜 응답으로 본다고 적는다.
    - 「Constraints」: 없는 것을 늘어놓은 문장에서 CSP만 뺀다. 구글 로그인은 첫 배포 때 사람이 본다는 문장은 그대로 둔다.
    - 「Decisions」: 스펙 §4의 여섯 결정을 한 행씩 더한다.
  - [ ] T3.2 — deploy.md의 남은 일과 첫 배포의 확인을 고친다
    - 「아직 없는 것」에서 CSP 한 줄을 지운다.
    - 「기동」의 `2. 구글로 로그인된다.`에 같은 줄로 이어 적는다: 안 되면 브라우저 콘솔에서 `Content Security Policy` 오류를 본다. 막힌 주소가 나오면 `deploy/Caddyfile`의 정책에 더하고 `web`을 다시 빌드한다.
  - [ ] T3.3 — 클라이언트의 구성과 의존성을 적은 문서를 맞춘다
    - `docs/specs/transport-shell.md`: `src/main.tsx` 항목에 첫 import를, 그 옆에 `src/zodConfig.ts`를, e2e 목록의 `googleLogin.spec.ts` 가까이에 `contentSecurityPolicy.spec.ts`와 `servedClient.ts`를 적는다.
    - `docs/specs/monorepo.md`: `zod`를 쓰는 패키지를 적은 문장에 `client`(떠보기를 끄는 설정)를 더한다.
    - `docs/specs/auth-session.md`: 「실제 구글 로그인은 자동으로 검증하지 않는다」에, 실제 SDK가 가짜 구글 응답으로 팝업을 여는 데까지는 e2e가 본다는 것을 더한다. T1.3에서 직접 요청으로 바꿨으면 본 데까지만 적는다.
  - [ ] T3.4 — CSP와 보안 머리글을 적은 다른 기준 문서를 찾는다
    - `grep -rnEi 'CSP|Content.Security.Policy|보안 머리글|출처를 제한|X-Frame-Options|unsafe-(eval|inline)' README.md AGENTS.md DESIGN.md docs --include='*.md' --exclude-dir=topics --exclude-dir=_local --exclude-dir=notes --exclude-dir=research`
    - 계획을 쓸 때 CSP를 적은 곳은 `docs/deploy.md`와 `docs/specs/production-stack.md`뿐이었다. 더 나오면 읽고 맞지 않게 된 문장만 고쳐 Story 보고에 적는다.
- **Completion Criteria**:
  - [ ] `grep -n 'CSP' docs/deploy.md`가 exit 1이고 아무것도 찍지 않는다(고치기 전에는 한 줄을 찍는다).
  - [ ] `grep -n 'HSTS, CSP' docs/specs/production-stack.md`가 exit 1이고 아무것도 찍지 않는다(고치기 전에는 한 줄을 찍는다).
  - [ ] `git diff --numstat "$(git merge-base develop HEAD)" -- docs/deploy.md`가 더한 줄 1, 지운 줄 2를 찍는다.
  - [ ] `for word in default-src script-src style-src font-src img-src connect-src frame-src base-uri form-action frame-ancestors; do grep -qF -- "$word" docs/specs/production-stack.md || echo "$word"; done`이 아무것도 찍지 않는다. 표의 값은 `deploy/Caddyfile`의 줄과 같다.
  - [ ] production-stack.md의 「Decisions」에 스펙 §4의 여섯 결정이 모두 있고, 「Constraints」에 접근 로그, 무중단 배포, HSTS가 남아 있다.
  - [ ] `grep -l 'zodConfig' docs/specs/transport-shell.md`와 `grep -l 'contentSecurityPolicy.spec.ts' docs/specs/transport-shell.md docs/specs/production-stack.md`가 적은 파일을 모두 찍는다.
  - [ ] T3.4의 grep을 다시 돌려, 나온 줄이 모두 지금 구성과 맞는다.
  - [ ] `git diff --name-only -- . ':!docs/topics'`가 T3.1~T3.4에서 고친 문서만 찍는다.
- **Commit**: `docs(specs): 화면이 불러올 출처의 제한과 고치는 법을 적는다`
  ```
  정책의 값과 까닭, 검사가 보는 것을 기준 문서에 둔다. 배포 안내에는
  로그인이 막혔을 때 볼 곳을 적고 남은 일에서 이 항목을 뺀다.
  ```

## 스펙 목표와 Story

| 스펙의 목표 | Story와 확인 |
|---|---|
| 1. 모든 응답에 정책, `unsafe-*` 없음 | 1. Caddyfile. 2. `GET /`, 404, 세션 응답 |
| 2. 게임 화면이 위반 없이 돈다 | 1. 첫째 시험과 셋째 시험의 소켓, `zodConfig.ts` |
| 3. 구글 로그인이 막히지 않는다 | 1. 둘째 시험 |
| 4. Caddyfile의 정책으로 도는 e2e | 1. `readPolicy`. CI의 `e2e` job이 함께 돌린다 |
| 5. 스모크가 채워진 값을 본다 | 2. T2.1, T2.2 |

## Risks and Mitigations

- **대역이 실제 `gapi`와 다르다**: 시험은 세 출처와 팝업까지만 지킨다. 구글의 스크립트가 다른 주소를 더 부르면 시험이 알지 못한다. 첫 배포에서 사람이 로그인하고 콘솔을 본다(스펙 §6).
- **Firebase SDK를 올리면 대역이 깨진다**: 로그인 시험이 실패로 알린다. 먼저 SDK의 차례가 바뀌었는지 보고, 정책이 막은 것이면 정책을, 대역이 모자란 것이면 대역을 고친다.
- **전체 e2e가 길어진다**: 빌드 한 번과 시험 넷이 는다. CI의 상한(18분)은 고치지 않는다. PR의 `e2e` job이 걸린 시간을 보고에 적는다.
- **Chromium만 본다**: 옛 Safari의 소켓은 `wss://{$SITE_ADDRESS}`를 적은 것으로 대비하며 시험하지 않는다.
- **정책을 잠시 고친 채 커밋한다**: `cmp`와 Story 1의 마지막 e2e, Story 2의 `git diff --quiet`가 잡는다.
