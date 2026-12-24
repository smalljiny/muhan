# Implementation Plan: web-client-first-steps

## Overview

안내를 그리는 일, 닫은 것을 기억하는 일, 로그에 놓는 일이 함께 있어야 뜻이 있어 한 Story로 만든다. 기준 문서는 구현이 끝난 뒤 문서 단계에서 고친다.

## Spec Reference

> Based on: `docs/topics/web-client-first-steps/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #518 (partial)

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/web-client-first-steps/`에 둔다.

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

의존성을 더하지 않는다. 아래 출력이 0줄이다(exit 0).

```bash
git diff --name-only HEAD -- data packages/port packages/shared packages/server
```

### P-T 바꿀 파일

`packages/client/` 기준이다.

- 새 파일 `src/components/FirstSteps.tsx`, `FirstSteps.module.css`, `useFirstSteps.ts`, `firstStepsStorage.ts`와 그 테스트, `src/App.firstSteps.test.tsx`, `e2e/firstSteps.spec.ts`
- `src/App.tsx`, `src/components/GameScreen.tsx`, `src/components/GameLog.tsx`
- 닫은 뒤의 스크롤 자리를 맞추는 `src/components/GameLogScroller.tsx`
- `src/components/browserStorage.ts`. develop에 없으면 `useChannelFilter.ts`의 함수를 떼어 만들고 그 파일도 고친다
- 안내가 기존 테스트의 줄 수와 스크롤을 바꾸지 않게, 테스트의 공용 준비에서 닫은 상태로 시작하게 한다: `src/test/setup.ts`나 `src/test/*.testutil.*`, `playwright.config.ts`나 `e2e/fakeGameServer.ts`와 compose로 도는 e2e의 공용 준비. 기존 단언은 고치지 않는다

### P-X 계획 밖 변경

P-T 밖의 단언이 깨지거나, 이 계획에 없는 제품 코드를 고쳐야 하거나, P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`, `pnpm knip`이 모두 exit 0이다.

`pnpm test`는 브라우저 테스트를 돌리지 않는다. Story마다 커밋 전에 가짜 서버로 도는 파일도 따로 통과시킨다(exit 0). `textSize`는 develop에 있을 때만 넣는다. compose 스택이 필요한 나머지는 CI에서 확인한다.

```bash
pnpm --filter client exec playwright test logTables composeBox chatLine suggestionBar spellDrawer newLines unseenTells overflowFade textSize firstSteps
```

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

## Story List

### [ ] Story 1: 처음 들어온 사람에게 기본 명령을 보인다

- **Type**: tdd
- **Goal**: 스펙 §3을 넣는다(G1, G2, G3).
- **Tasks**:
  - [ ] T1.1 — Write failing tests for showing and dismissing the first steps
  - [ ] T1.2 — Remember in the browser that the first steps were dismissed
  - [ ] T1.3 — Show the first steps as the first item of the log
- **Completion Criteria**:
  - [ ] P-V 여섯 명령과 `firstSteps.spec.ts`를 넣은 가짜 서버 브라우저 테스트가 모두 exit 0
  - [ ] T1.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [ ] 스펙 §3.1의 다섯 글을 명령 해석기에 넣으면 모두 아는 명령으로 풀린다는 단언이 있다
  - [ ] 닫으면 바로 사라지고, 새로 고치거나 재접속한 뒤에도 나오지 않는다는 단언이 있다
  - [ ] 깨진 값, 읽기와 쓰기가 던지는 저장소, 저장소가 없는 브라우저를 단언한다
  - [ ] `전체` 탭에만 첫 항목으로 있고, 기록이 상한을 넘어도 남으며, 새 글의 수에 들지 않는다는 단언이 있다
  - [ ] 버튼을 누르면 초점이 로그의 스크롤 칸에 있고, 미연결이거나 글을 쓰는 중에도 닫힌다는 단언이 있다
  - [ ] 바닥을 따라가던 로그는 닫아도 바닥에 남고, 맨 위로 올려 안내가 일부만 보일 때 닫으면 로그의 첫 줄이 맨 위에 온다는 브라우저 단언이 있다
  - [ ] 폭 320px에서 안내가 가로로 넘치지 않고 입력줄을 가리지 않는다는 브라우저 단언이 있다
  - [ ] 기존 테스트의 단언을 고치지 않고 통과한다
  - [ ] P-F·P-L·P-T 통과
- **Commit**: `feat(client): 처음 들어온 사람에게 기본 명령을 보인다`
  ```
  Refs #518
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 안내가 로그에 한 줄을 더해 기존 테스트가 넓게 깨진다 | 공용 준비에서 닫은 상태로 시작하고, 안내의 테스트만 저장한 값을 지우고 시작한다 |
| 브라우저의 스크롤 보정이 꺼져 있어(`overflow-anchor: none`) 안내가 사라진 뒤 첫 줄들이 위로 가려진다 | 스크롤 칸이 자리를 직접 맞추고 브라우저 테스트로 잰다 |

## Overall Acceptance Criteria

- [ ] G1: 닫은 적이 없으면 기본 명령 다섯 줄이 보인다
- [ ] G2: 닫으면 사라지고 다시 나오지 않는다
- [ ] G3: 게임의 글과 구분되고 로그와 입력을 막지 않는다
