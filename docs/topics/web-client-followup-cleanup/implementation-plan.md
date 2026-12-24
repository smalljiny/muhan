# Implementation Plan: web-client-followup-cleanup

## Overview

추천 줄과 안내의 자리를 고치는 일(Story 1)과 `shared`의 문구와 주석을 바로잡는 일(Story 2)이다. 패키지와 성격이 달라 나눈다. 기준 문서는 구현이 끝난 뒤 문서 단계에서 고친다.

## Spec Reference

> Based on: `docs/topics/web-client-followup-cleanup/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #459 (partial)

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/web-client-followup-cleanup/`에 둔다.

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

`web-client-first-time-tips`(PR #530)가 develop에 병합된 뒤에 시작한다. 두 토픽이 `GameLog.tsx`를 고친다.

### P-T 바꿀 파일

- `packages/client/src/components/`의 `SuggestionBar.tsx`, `InputArea.tsx`, `GameLog.tsx`와 그 테스트
- `packages/client/src/`의 추천 줄을 `App`에서 보는 테스트(`App.castSuggestions.test.tsx`나 새 파일)
- `packages/shared/src/protocol/`의 `boardCommands.ts`, `boardCommands.test.ts`, `chatEvents.ts`

### P-X 계획 밖 변경

P-T 밖의 단언이 깨지거나, 이 계획에 없는 제품 코드를 고쳐야 하거나, P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`, `pnpm knip`이 모두 exit 0이다.

`pnpm test`는 브라우저 테스트를 돌리지 않는다. Story마다 커밋 전에 가짜 서버로 도는 파일도 따로 통과시킨다(exit 0). `tightScreens`는 develop에 있을 때만 넣는다. 시작 전에 `lsof -nP -iTCP:5173 -sTCP:LISTEN`으로 포트가 비었거나 이 worktree의 서버인지 본다. compose 스택이 필요한 나머지는 CI에서 확인한다.

```bash
pnpm --filter client exec playwright test logTables composeBox chatLine suggestionBar spellDrawer newLines unseenTells overflowFade textSize firstSteps firstTimeTips tightScreens
```

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

## Story List

### [x] Story 1: 보내지 않은 주문과 닫은 안내를 바로잡는다

- **Type**: tdd
- **Goal**: 스펙 §3.1, §3.2, §3.4를 넣는다(G1, G2, G3).
- **Tasks**:
  - [x] T1.1 — Write failing tests for a blocked cast and for dismissed first steps
  - [x] T1.2 — Forget a cast that the input area blocked
  - [x] T1.3 — Skip the first steps position while the steps are hidden
  - [x] T1.4 — Add tests for the reopened suggestion bar and for StrictMode
- **Completion Criteria**:
  - [x] P-V 여섯 명령과 가짜 서버 브라우저 테스트가 모두 exit 0
  - [x] T1.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [x] 고쳐 쓴 글의 연타로 막힌 주문의 대상이 자리를 옮기면 막 온 대상으로 막히고, 실제로 건 대상은 지금처럼 예외라는 단언이 있다
  - [x] 막은 누름도 누른 시각으로 세어 연타가 이어진다는 단언이 있다
  - [x] 안내를 닫았으면 첫 방이 와도 로그를 한 번 더 그리지 않는다는 단언이 있다
  - [x] 글쓰기 칸을 닫아 다시 나온 주문 버튼은 700ms 안의 첫 누름을 보내지 않고 그 뒤의 누름은 보낸다는 `App` 단언이 있다
  - [x] StrictMode에서 안내가 처음 본 방의 바로 뒤에 하나만 있고 다른 방이 와도 그대로라는 단언이 있다
  - [x] T1.4의 두 시험은 지키는 코드를 잠시 바꿔 실패하는 것을 확인한 기록이 로컬 폴더에 있다
  - [x] 기존 테스트의 단언을 고치지 않고 통과한다. `onCast`의 반환값을 주려고 가짜 함수를 고치는 것은 된다
  - [x] P-F·P-L·P-T 통과
- **Done**: b7db9069be4b2f2006a6a0d02a4626b9b69f266c
- **Commit**: `fix(client): 보내지 않은 주문의 대상을 마지막으로 건 대상으로 보지 않는다`
  ```
  안내를 닫은 뒤에는 로그에서 안내의 자리도 찾지 않는다.

  Refs #459
  Refs #518
  ```

### [ ] Story 2: 쓰지 않는 문구와 틀린 주석을 바로잡는다

- **Type**: refactor
- **Goal**: 스펙 §3.3을 넣는다(G4).
- **Tasks**:
  - [ ] T2.1 — Remove the unused board list header text
  - [ ] T2.2 — Correct the comment on the character name schema
- **Completion Criteria**:
  - [ ] P-V 여섯 명령과 가짜 서버 브라우저 테스트가 모두 exit 0
  - [ ] `BOARD_TEXT.listHeader`를 쓰는 곳이 없고, 문구의 표와 개수를 세는 단언에서만 뺐다
  - [ ] 주석이 생성 이름의 규칙(`sessionDeciders.ts`의 `createNameSchema`)과 다른 점과 까닭을 적고, 검사 코드는 바뀌지 않았다
  - [ ] P-F·P-L·P-T 통과
- **Commit**: `refactor(shared): 쓰지 않는 게시판 문구를 지우고 이름 검사의 주석을 바로잡는다`
  ```
  Refs #459
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 막힌 주문에서 상태를 되돌리다가 연타의 시각까지 되돌린다 | 시각은 되돌리지 않는다는 단언을 둔다 |
| 안내가 숨은 동안 자리를 정하지 않아, 다시 보일 때 자리가 달라진다 | 닫은 안내는 다시 열리지 않는다. 다른 탭에서 시작한 경우는 기존 시험이 본다 |

## Overall Acceptance Criteria

- [ ] G1: 보내지 않은 주문은 예외를 만들지 않는다
- [ ] G2: 안내를 닫으면 자리를 찾지 않는다
- [ ] G3: 두 시험이 지금 동작을 지킨다
- [ ] G4: 쓰지 않는 문구가 없고 주석이 규칙과 맞는다
