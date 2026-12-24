# Implementation Plan: web-client-first-time-tips

## Overview

브라우저에서 경험치 표를 쓰는 길을 먼저 내고(Story 1), 그 위에 안내의 판정, 기억, 로그의 줄을 한 번에 넣는다(Story 2). 판정과 줄은 따로 병합하면 보이는 것이 없어 나누지 않는다. 기준 문서는 구현이 끝난 뒤 문서 단계에서 고친다.

## Spec Reference

> Based on: `docs/topics/web-client-first-time-tips/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #518 (partial)

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/web-client-first-time-tips/`에 둔다.

```bash
git fetch origin
MB=$(git merge-base origin/develop HEAD)
C=packages/client/src
```

### P-B develop 병합

Story 경계마다 `git log --oneline HEAD..origin/develop`을 본다. 새 커밋이 있고 작업 트리가 깨끗할 때만 `git merge --no-commit origin/develop`으로 받아 충돌을 정리하고 커밋한다. 그 뒤 `MB`를 다시 재고 P-V를 다시 돌린다. rebase는 하지 않는다. 프로토콜 번호는 바꾸지 않는다.

### P-L 줄 수 상한

`packages`의 파일에만 적용한다. 새 파일은 400줄 미만, 고친 파일은 800줄 이하다. `App.test.tsx`는 이미 800줄을 넘었으므로 줄을 늘리지 않고 새 사례는 새 파일에 둔다.

### P-F 동결

의존성을 더하지 않는다. 아래 출력이 0줄이다(exit 0). `packages/shared`는 P-T에 적은 파일만 바꾼다.

```bash
git diff --name-only HEAD -- data packages/port packages/server
```

### P-S 먼저 병합할 것

`web-client-first-steps`(PR #529)가 develop에 병합된 뒤에 시작한다. `packages/client/src/components/browserStorage.ts`와 `firstStepsStorage.ts`가 없으면 시작하지 않고 보고한다.

### P-T 바꿀 파일

- `packages/shared`: 새 `src/progression/index.ts`와 그 테스트, `package.json`의 `exports`
- 하위 경로를 소스로 푸는 설정: `packages/client/tsconfig.json`, `packages/client/vite.config.ts`. `shared/naming`이 적힌 다른 설정(vitest, knip, dependency-cruiser, eslint)이 있으면 그 곳도 같은 모양으로 더한다. `knip.json`의 `packages/shared` 진입점에 `src/progression/index.ts`를 넣는다
- `packages/client/src/components/`의 새 파일 `firstTimeTips.ts`, `firstTimeTipsStorage.ts`, `useFirstTimeTips.ts`, `TipRow.tsx`와 그 테스트, 새 `packages/client/src/App.firstTimeTips.test.tsx`
- `packages/client/src/`의 `App.tsx`, `transport/wsClient.ts`, `components/gameLogRows.ts`, `components/GameLog.tsx`, `components/GameLog.module.css`와 그 테스트
- 이미 본 상태로 시작하게 하는 `packages/client/playwright.config.ts`, `packages/client/src/test/appHarness.testutil.ts`. 기존 단언은 고치지 않는다
- 새 `packages/client/e2e/firstTimeTips.spec.ts`

### P-X 계획 밖 변경

P-T 밖의 단언이 깨지거나, 이 계획에 없는 제품 코드를 고쳐야 하거나, P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`, `pnpm knip`이 모두 exit 0이다.

`pnpm test`는 브라우저 테스트를 돌리지 않는다. Story마다 커밋 전에 가짜 서버로 도는 파일도 따로 통과시킨다(exit 0). `firstTimeTips`는 Story 2부터 넣는다. 시작 전에 `lsof -nP -iTCP:5173 -sTCP:LISTEN`으로 포트가 비었거나 이 worktree의 서버인지 본다. compose 스택이 필요한 나머지는 CI에서 확인한다.

```bash
pnpm --filter client exec playwright test logTables composeBox chatLine suggestionBar spellDrawer newLines unseenTells overflowFade textSize firstSteps firstTimeTips
```

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

## Story List

### [x] Story 1: 브라우저에서 경험치 표를 쓴다

- **Type**: tdd
- **Goal**: 스펙 §3.1의 `shared/progression` 하위 경로를 만든다(D7).
- **Tasks**:
  - [x] T1.1 — Write a failing test for the shared progression entry point
  - [x] T1.2 — Export neededExp through the shared progression subpath
- **Completion Criteria**:
  - [x] P-V 여섯 명령과 가짜 서버 브라우저 테스트가 모두 exit 0
  - [x] T1.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [x] 새 경로가 내보내는 것이 `neededExp` 하나이고 기본 경로의 것과 같은 함수라는 단언이 있다
  - [x] 새 경로에서 이어지는 모듈에 `node:`로 시작하는 import가 없다
  - [x] 기본 경로의 내보내기가 그대로다
  - [x] P-F·P-L·P-T 통과
- **Done**: 3dd4669ee602319111a656fcbba4aabda62892e4
- **Commit**: `feat(shared): 경험치 표를 브라우저에서 쓰는 경로로 내보낸다`
  ```
  Refs #518
  ```

### [ ] Story 2: 처음 생긴 일에 한 줄 안내를 보인다

- **Type**: tdd
- **Goal**: 스펙 §3.1부터 §3.4까지 넣는다(G1, G2, G3).
- **Tasks**:
  - [ ] T2.1 — Write failing tests for the tip rules and the tip rows
  - [ ] T2.2 — Decide which tip an event calls for
  - [ ] T2.3 — Remember in the browser which tips were shown
  - [ ] T2.4 — Record and draw the tip rows in the log
- **Completion Criteria**:
  - [ ] P-V 여섯 명령과 `firstTimeTips.spec.ts`를 넣은 가짜 서버 브라우저 테스트가 모두 exit 0
  - [ ] T2.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [ ] 스펙 §3.1 표의 다섯 종류마다 나오는 경우와 나오지 않는 경우(몬스터나 내가 죽음, 맞지 않은 라운드, 경험치가 1 모자람, 레벨 100)를 단언한다
  - [ ] 안내의 글에 적은 명령(`도망`, `대답`, `편지받기`, `소지품`, `입어`, `무장`, `수련`)이 모두 아는 명령으로 풀린다는 단언이 있다
  - [ ] 안내 줄이 그 일의 줄 뒤에 있고 `전체` 탭과 표에 적은 탭에만 보인다는 단언이 있다
  - [ ] 같은 종류가 거듭 오거나 한 번에 여러 이벤트가 와도 종류마다 한 줄이고, StrictMode에서도 한 줄이라는 단언이 있다
  - [ ] 새로 고치거나 재접속한 뒤에도 본 안내가 다시 나오지 않는다는 단언이 있다
  - [ ] 채널 표시에서 `이야기`를 끈 동안 온 이야기는 세지 않고, 켠 뒤에 온 이야기에서 안내가 나온다는 단언이 있다
  - [ ] 저장소의 깨진 값, 모르는 종류, 읽기와 쓰기가 던지는 경우, 저장소가 없는 경우를 단언한다
  - [ ] 안내 줄은 새 글의 수에 알림처럼 세고 채널 표시로 거르지 않는다는 단언이 있다
  - [ ] 분류 이름이 `도움`이고 스펙 §3.2의 두 색 변수를 쓴다
  - [ ] 폭 320px의 `더 크게`에서 다섯 안내가 가로로 넘치지 않는다는 브라우저 단언이 있다
  - [ ] 기존 테스트의 단언을 고치지 않고 통과한다
  - [ ] P-F·P-L·P-T 통과
- **Commit**: `feat(client): 처음 생긴 일에 다음 명령을 한 줄로 알린다`
  ```
  Refs #518
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 안내가 로그에 줄을 더해 기존 테스트가 넓게 깨진다 | 공용 준비에서 모두 본 상태로 시작하고, 안내의 테스트만 저장한 값을 지우고 시작한다 |
| 이벤트를 판정하며 로그에 적으면 스냅샷이 다시 바뀌어 판정이 되풀이된다 | 판정한 마지막 번호를 적어 두고 새로 온 이벤트만 한 번 본다 |
| 상한에 찬 로그에서 앞이 빠지면 판정한 자리를 잃는다 | 배열의 자리가 아니라 `seq`로 견준다 |

## Overall Acceptance Criteria

- [ ] G1: 다섯 가지 일이 처음 생기면 안내 한 줄이 나온다
- [ ] G2: 같은 안내는 다시 나오지 않는다
- [ ] G3: 게임의 글과 구분된다
