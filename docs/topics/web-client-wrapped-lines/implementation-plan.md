# Implementation Plan: web-client-wrapped-lines

## Overview

브라우저 테스트의 가짜 서버 준비를 모으고(Story 1), 그것으로 모든 말 줄의 들여쓰기를 확인하며 고친다(Story 2). 글쓰기 칸은 따로 고친다(Story 3). 기준 문서는 구현이 끝난 뒤 문서 단계에서 고친다.

## Spec Reference

> Based on: `docs/topics/web-client-wrapped-lines/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #459 (partial)

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/web-client-wrapped-lines/`에 둔다.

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

모두 `packages/client` 아래다.

- Story 1: `e2e`의 새 파일 `fakeGameServer.ts`, `logTables.spec.ts`, `composeBox.spec.ts`, `chatLine.spec.ts`, `suggestionBar.spec.ts`
- Story 2: `src/components`의 `GameLog.module.css`, `GameLogRow.tsx`, `ChatSaidLine.tsx`, `ChatSaidLine.module.css`(지움), 이들의 테스트, `e2e/chatLine.spec.ts`
- Story 3: `src/components/ComposeBox.tsx`와 `ComposeBox.test.tsx`

### P-X 계획 밖 변경

P-T 밖의 단언이 깨지거나, 이 계획에 없는 제품 코드를 고쳐야 하거나, P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`, `pnpm knip`이 모두 exit 0이다.

`pnpm test`는 브라우저 테스트를 돌리지 않는다. Story 1과 2는 커밋 전에 가짜 서버로 도는 네 파일도 따로 통과시킨다(exit 0). compose 스택이 필요한 나머지는 CI에서 확인한다.

```bash
pnpm --filter client exec playwright test logTables composeBox chatLine suggestionBar
```

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

## Story List

### [x] Story 1: 브라우저 테스트의 가짜 서버를 한 파일에 둔다

- **Type**: refactor
- **Goal**: 네 스펙 파일이 같은 가짜 게임 서버를 쓴다(G4).
- **Tasks**:
  - [x] T1.1 — Add the shared fake game server helper
  - [x] T1.2 — Use the helper in the four spec files
- **Completion Criteria**:
  - [x] P-V 여섯 명령이 모두 exit 0
  - [x] `git grep -l "routeWebSocket(" -- packages/client/e2e`가 `fakeGameServer.ts` 한 줄이다
  - [x] 네 스펙 파일의 테스트 수와 단언이 그대로이고 모두 통과한다
  - [x] P-F·P-L·P-T 통과
- **Done**: a9e95c32b4951cd667335d3701d949eae891b595
- **Commit**: `test(client): 브라우저 테스트의 가짜 게임 서버를 한 파일에 둔다`
  ```
  Refs #459
  ```

### [x] Story 2: 줄이 바뀐 로그 문장을 모두 들인다

- **Type**: tdd
- **Goal**: 어느 말 줄도 이어진 줄이 새 줄처럼 보이지 않고(G1), 여러 줄 문장은 그대로다(G2).
- **Tasks**:
  - [x] T2.1 — Write failing browser tests for the other spoken lines
  - [x] T2.2 — Move the indent to the shared sentence style
  - [x] T2.3 — Keep multiline sentences without the indent
    - `white-space` 값이 아니라 `GameLogRow`의 클래스로 나눈다. `CommandRow`도 공백을 보존하지만 들여쓰기를 받는다.
  - [x] T2.4 — Drop the style of the chat line component
- **Completion Criteria**:
  - [x] P-V 여섯 명령이 모두 exit 0
  - [x] T2.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [x] 폭 390px에서 `chat:said`, `chat:told`, `chat:tellSent`, `chat:yellEchoed`, `group:said`, `family:said`, `marriage:said`마다 둘째 줄이 첫 줄보다 `2em` 안쪽이고 로그의 폭을 넘지 않는다는 단언이 있다
  - [x] 여러 줄 문장 하나에서 모든 줄이 같은 자리에서 시작한다는 단언이 있다
  - [x] 줄이 바뀐 내 명령 줄도 둘째 줄이 `2em` 안쪽이라는 단언이 있다
  - [x] 파일 `ChatSaidLine.module.css`가 없다
  - [x] 문장의 글자(`textContent`)를 보는 기존 단언을 바꾸지 않는다
  - [x] P-F·P-L·P-T 통과
- **Done**: edd813a4bf82fc2b7dac6ff16eda1d84c2a8259c
- **Commit**: `fix(client): 줄이 바뀐 로그 문장을 모두 안으로 들인다`
  ```
  Refs #459
  ```

### [ ] Story 3: 인용으로 붙여 넣은 줄바꿈으로 글을 끝내지 않는다

- **Type**: tdd
- **Goal**: 인용으로 붙여 넣기도 다른 붙여 넣기와 같다(G3).
- **Tasks**:
  - [ ] T3.1 — Write a failing test for a newline pasted as a quotation
  - [ ] T3.2 — Treat the quotation paste as untyped text
- **Completion Criteria**:
  - [ ] P-V 여섯 명령이 모두 exit 0
  - [ ] T3.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [ ] 편지의 `.`과 게시글의 `!!`를 인용으로 붙여 넣으면 글로 남는다는 단언이 있다
  - [ ] P-F·P-L·P-T 통과
- **Commit**: `fix(client): 인용으로 붙여 넣은 줄바꿈으로 글을 보내지 않는다`
  ```
  Refs #459
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 들여쓰기가 목록의 정렬을 깨뜨린다 | 여러 줄 문장은 빼고 브라우저 테스트로 지킨다 |
| 준비를 모으다 테스트가 보는 것이 달라진다 | 단언과 테스트 수를 바꾸지 않는다 |

## Overall Acceptance Criteria

- [ ] G1, G2: 한 줄짜리 문장은 모두 들이고 여러 줄 문장은 그대로다
- [ ] G3: 인용으로 붙여 넣은 줄바꿈이 글을 끝내지 않는다
- [ ] G4: 가짜 게임 서버의 준비가 한 파일에만 있다
