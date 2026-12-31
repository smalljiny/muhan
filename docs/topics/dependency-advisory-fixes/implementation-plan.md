# Implementation Plan: dependency-advisory-fixes

## Overview

`pnpm audit`이 알리는 취약점 9건을 고친 버전으로 올려 없앤다. 카탈로그의 `ws`와 `@fastify/websocket` 하한을 올리고, 잠금 파일에서 취약한 간접 의존성 세 항목만 지워 다시 해석하고, 기준 문서의 취약점 기준선을 맞춘다. 바뀌는 파일은 `pnpm-workspace.yaml`, `pnpm-lock.yaml`, `docs/specs/monorepo.md` 세 개다. 카탈로그와 잠금 파일은 함께 바뀌어야 `--frozen-lockfile`이 통과하고, 기준 문서는 그 카탈로그 하한을 적는 것이므로 Story 하나, 커밋 하나로 묶는다.

## Spec Reference
> Based on: `docs/topics/dependency-advisory-fixes/spec.md`

## Story List

### [ ] Story 1: 취약한 의존성을 고친 버전으로 올린다
- **Type**: config
- **Goal**: 여섯 패키지만 올려 두 감사를 0건으로 만들고, 기준 문서에 두 하한과 근거를 적는다.
- **Tasks**:
  - [ ] T1.1 — 카탈로그의 ws 하한을 ^8.23.4로, @fastify/websocket 하한을 ^11.3.8로 올린다
    - `pnpm-workspace.yaml`의 `ws: ^8.21.0`과 `'@fastify/websocket': ^11.2.0`만 바꾼다. 뒤의 것은 구현 중 사용자 승인으로 더했다(스펙 §4). `package.json`에 `pnpm.overrides`를 두지 않는다.
  - [ ] T1.2 — 잠금 파일에서 취약한 세 항목을 지우고 다시 해석한다
    - `pnpm-lock.yaml`의 `packages`와 `snapshots` 두 절에서 아래 항목 블록을 하나씩, 모두 여섯 블록 지운다. 줄 번호가 아니라 항목 이름으로 찾는다.
      - `'@isaacs/nonrecursive-glob-match@1.1.0'`
      - `js-yaml@4.3.2`
      - `minimatch@11.0.12`
    - `minimatch@3.1.5`, `brace-expansion@1.1.22`, `brace-expansion@5.1.0`은 지우지 않는다. `brace-expansion` 5.x는 새 `minimatch`의 요구로 함께 오른다.
    - `pnpm install --lockfile-only`를 실행한다. `pnpm update`는 관계없는 패키지까지 올리므로 쓰지 않는다.
  - [ ] T1.3 — 잠금 파일의 변경 범위와 감사 결과를 확인한다
    - 아래 완료 기준의 G1·G2·G3 명령을 실행한다.
    - 스펙 §3.1 표보다 새 버전이 해석되면 그대로 두되 G1과 G3를 다시 확인하고, 실제 버전을 PR 본문에 적도록 보고한다.
    - 스펙을 쓴 뒤 나온 새 권고 때문에 0건이 되지 않으면 다른 패키지를 올리지 말고 멈춰 사용자에게 알린다. G1과 G3가 충돌하는 경우라 범위를 다시 정해야 한다.
  - [ ] T1.4 — monorepo.md의 취약점 기준선에 ws와 근거를 더한다
    - `docs/specs/monorepo.md`의 "의존성 취약점 기준" 절에서 catalog 하한을 나열한 문단에 `ws ^8.23.4`를 더한다.
    - 근거를 함께 적는다. 이 하한은 직접 선언한 범위(`packages/server`의 개발 의존성)에서 취약한 버전을 뺀다. 서버 실행에 쓰는 `ws`는 `@fastify/websocket`이 선언한 `^8.16.0`을 따르므로 하한만으로는 보장되지 않고, 버전은 `pnpm-lock.yaml`이 고정한다.
    - 같은 문단의 "lockfile을 다시 만들어도 그 권고에 걸리는 버전은 선택되지 않는다"는 문장이 서버 실행용 `ws`에도 성립하는 것처럼 읽히지 않게 쓴다.
    - `@fastify/websocket ^11.3.8`은 취약점이 아니라 호환 때문에 둔 하한이라는 점과 그 이유를 적는다.
    - 다른 절과 다른 하한은 고치지 않는다.
  - [ ] T1.5 — 잠금 파일대로 설치하고 정적 검사와 테스트를 실행한다
    - 실행 순서: `pnpm install --frozen-lockfile` → `pnpm deps:check` → `pnpm knip` → `pnpm build` → `pnpm type-check` → `pnpm lint` → `pnpm test`. `dist`가 있으면 `deps:check`가 일부 import를 보지 못하므로 CI처럼 빌드 전에 돌린다.
    - 새 테스트를 쓰지 않는다. `packages/server`의 소켓 테스트가 새 `ws`로 통과하는지로 확인한다.
    - 실패하면 테스트나 소스를 고쳐 넘기지 않고 원인을 먼저 찾아 보고한다.
  - [ ] T1.6 — 포트와 DB가 비었는지 확인하고 클라이언트 e2e를 실행한다
    - 아래 "e2e 실행 조건"을 따른다.
- **Completion Criteria**:
  - [ ] G1: `pnpm audit`과 `pnpm audit --prod`가 각각 종료 코드 0이고 `No known vulnerabilities found`를 출력한다
  - [ ] G2: `grep -nE '^  ws@' pnpm-lock.yaml`이 정확히 두 줄(`packages`와 `snapshots`)을 출력하고, 두 줄의 버전이 같으며 8.23.4 이상이다
  - [ ] G3: `git diff HEAD -U0 -- pnpm-lock.yaml | grep -E "^[+-]  '?[^ ]+@[0-9][^ ]*:"`에 나오는 패키지가 `ws`, `js-yaml`, `minimatch`, `@isaacs/nonrecursive-glob-match`, `brace-expansion`, `@fastify/websocket` 여섯뿐이고, 각각 옛 버전 삭제 두 줄과 새 버전 추가 두 줄이다(모두 24줄). 새 버전은 스펙 §3.1의 "바꿀 버전" 이상이고 메이저는 같다
  - [ ] G3: `git diff HEAD -- pnpm-lock.yaml`의 나머지 변경은 `ws`와 `@fastify/websocket`의 `specifier`와, 위 여섯 패키지의 버전 참조·`resolution`·`engines`·의존성 줄뿐이다
  - [ ] G3: `grep -cE '^  (minimatch@3\.1\.5|brace-expansion@1\.1\.22):' pnpm-lock.yaml`이 `4`를 출력한다(그대로 둔 두 항목이 두 절에 남아 있다)
  - [ ] G4: `pnpm install --frozen-lockfile`, `pnpm deps:check`, `pnpm knip`, `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`가 모두 종료 코드 0이다
  - [ ] G4: e2e 스택의 서버 컨테이너에서 확인한 `ws` 버전이 G2의 버전과 같다(명령은 "e2e 실행 조건" 3번)
  - [ ] G4: `pnpm --filter client e2e`가 종료 코드 0이고, 출력에 실제로 실행된 테스트의 `passed` 수가 1 이상이며 `failed`가 없다
  - [ ] G5: `grep -n 'ws ^8.23.4' docs/specs/monorepo.md`가 "의존성 취약점 기준" 절의 줄을 출력하고, 같은 절에 서버 실행용 `ws`는 `@fastify/websocket`의 범위를 따르며 잠금 파일이 고정한다는 설명과 `@fastify/websocket ^11.3.8`이 호환 때문에 둔 하한이라는 설명이 있다
  - [ ] `git diff --name-only HEAD`가 `docs/specs/monorepo.md`, `pnpm-lock.yaml`, `pnpm-workspace.yaml` 세 줄만 출력한다(범위를 넓히며 고친 토픽 문서 `docs/topics/dependency-advisory-fixes/`는 빼고 본다. 소스 코드, 테스트, `package.json`은 바뀌지 않는다)
- **Commit**: `fix(deps): 취약점이 알려진 의존성을 고친 버전으로 올린다`
  ```
  카탈로그의 ws 하한을 ^8.23.4로 올리고, 잠금 파일에서 js-yaml, minimatch,
  @isaacs/nonrecursive-glob-match를 다시 해석한다. 새 minimatch의 요구로
  brace-expansion 5.x도 함께 오른다. pnpm audit 9건과
  pnpm audit --prod 4건이 모두 0건이 된다.

  @fastify/websocket 하한도 ^11.3.8로 올린다. 11.3.7의 injectWS는 버전
  헤더를 숫자로 넣어 새 ws가 400으로 거절하고, 소켓 테스트가 실패한다.

  서버 실행에 쓰는 ws는 @fastify/websocket의 범위를 따르고 잠금 파일이
  고정한다는 점을 기준 문서에 적는다.
  ```

## e2e 실행 조건

근거 파일은 `packages/client/playwright.config.ts`, `packages/client/e2e/stackReset.ts`, `docker-compose.yml`, `Dockerfile.dev`다. 모든 명령은 이 토픽의 체크아웃 루트에서 실행한다.

| 자원 | 쓰는 쪽 | 조건 |
|---|---|---|
| 포트 5173 | Playwright가 띄우는 호스트 Vite(`strictPort`) | 로컬에서는 이미 떠 있는 Vite를 재사용한다. 다른 체크아웃의 Vite가 있으면 그 코드를 시험하게 되므로 비어 있어야 한다 |
| 포트 3000 | compose의 `server` | 비어 있어야 한다. Vite가 게임 소켓과 로그인을 이 포트로 넘긴다 |
| 포트 27017(127.0.0.1) | compose의 `mongo` | 비어 있어야 한다 |
| DB `muhan_db_dev` | compose의 `mongo` 컨테이너 | 스펙 파일 여섯 개(`attack`, `exploration`, `family`, `itemUse`, `suggestions`, `talkPartner`)가 스택과 mongo 익명 볼륨을 다시 만들어 DB를 비운다 |

1. **먼저 확인한다.** `lsof -nP -iTCP:5173 -iTCP:3000 -iTCP:27017 -sTCP:LISTEN`이 아무것도 출력하지 않고 종료 코드 1이어야 하고, `docker compose ls`에 이 저장소의 다른 체크아웃(`quiet-rule-rejections` worktree 등)이 띄운 스택이 없어야 한다. 하나라도 쓰이고 있으면 그 서버나 컨테이너를 끄지 말고, e2e를 실행하기 전에 사용자에게 확인한다.
2. **이미지를 새로 만들어 띄운다.** `docker compose up -d --build`를 실행하고, `curl -sf --max-time 2 http://localhost:3000/health`의 응답에 `"status":"ok"`가 있을 때까지 최대 60초 기다린다. 스펙이 스택을 다시 만들 때는 이미지를 새로 만들지 않으므로, `--build`를 빼면 옛 `ws`로 시험하게 된다.
3. **새 버전이 들어갔는지 확인한다.** `docker compose exec -T server pnpm --filter server exec node -p "require('ws/package.json').version"`의 출력이 잠금 파일의 `ws` 버전과 같아야 한다.
4. **실행한다.** `pnpm --filter client e2e`. 패키지 이름은 `client`다. `@muhan/client`로 쓰면 맞는 패키지가 없어 아무 테스트도 돌지 않으므로, 종료 코드와 함께 통과한 테스트 수를 확인한다.
5. **정리한다.** 2번에서 직접 띄운 스택만 `docker compose down`으로 내린다.

e2e를 실행하지 못하면 해당 완료 기준을 통과로 표시하지 않고 이유를 보고한다.

## Goal Coverage

| 스펙 목표 | 확인하는 곳 |
|---|---|
| G1 감사 0건 | Story 1, T1.3 |
| G2 `ws` 한 버전, 8.23.4 이상 | Story 1, T1.1·T1.3 |
| G3 여섯 패키지만 변경 | Story 1, T1.2·T1.3 |
| G4 설치·검사·테스트·e2e 통과 | Story 1, T1.5·T1.6 |
| G5 기준 문서의 기준선과 근거 | Story 1, T1.4 |

## Risks

- **새 `ws`에서 소켓 테스트가 실패한다**: 테스트를 고치지 않고 원인을 찾는다. 다른 버전이나 코드 변경이 필요하면 스펙 범위를 벗어나므로 사용자에게 알린다.
- **구현 시점에 새 버전이나 새 권고가 나온다**: T1.3의 처리 방법을 따른다.
- **떠 있는 서버는 옛 `ws`를 계속 쓴다**: 이 계획은 떠 있는 서버를 건드리지 않는다. 병합한 뒤 `pnpm install`을 하고 서버를 다시 시작해야 한다는 점을 PR 본문에 적는다.
