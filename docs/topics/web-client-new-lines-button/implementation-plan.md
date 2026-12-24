# Implementation Plan: web-client-new-lines-button

## Overview

올려 읽는 동안 온 줄을 세고, 보기 탭과 같은 줄에 맨 아래로 가는 버튼을 둔다(Story 1). 기준 문서는 구현이 끝난 뒤 문서 단계에서 고친다.

## Spec Reference

> Based on: `docs/topics/web-client-new-lines-button/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #516 (partial)

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/web-client-new-lines-button/`에 둔다.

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

- Story 1: `packages/client/src/components/gameLogRows.ts`, `GameLog.tsx`, `GameLog.module.css`. 새 파일 `packages/client/src/components/GameLog.newLines.test.tsx`와 `packages/client/e2e/newLines.spec.ts`. 세는 함수의 테스트는 새 파일 `packages/client/src/components/gameLogRows.newLines.test.ts`에 둔다. 스크롤 칸이나 버튼을 `GameLog.tsx`에서 나누면 `packages/client/src/components/`의 새 파일에 둔다

### P-X 계획 밖 변경

P-T 밖의 단언이 깨지거나, 이 계획에 없는 제품 코드를 고쳐야 하거나, P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`, `pnpm knip`이 모두 exit 0이다.

`pnpm test`는 브라우저 테스트를 돌리지 않는다. Story마다 커밋 전에 가짜 서버로 도는 파일도 따로 통과시킨다(exit 0). `newLines.spec.ts`는 이 토픽이 만든다. compose 스택이 필요한 나머지는 CI에서 확인한다.

```bash
pnpm --filter client exec playwright test newLines logTables composeBox chatLine suggestionBar spellDrawer
```

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

## Story List

### [ ] Story 1: 올려 읽는 동안 온 줄의 수와 맨 아래로 가는 버튼을 보인다

- **Type**: tdd
- **Goal**: 스펙 §3 전체를 넣는다(G1, G2, G3).
- **Tasks**:
  - [ ] T1.1 — Write failing tests for counting visible items after a given item
  - [ ] T1.2 — Count visible items that arrived after the reader left the bottom
  - [ ] T1.3 — Write failing component tests for the new lines button
  - [ ] T1.4 — Show the button in the tab row and return to the bottom on press
  - [ ] T1.5 — Write browser tests for layout and scrolling with the fake server
- **Completion Criteria**:
  - [ ] P-V 여섯 명령과 가짜 서버 브라우저 테스트가 모두 exit 0
  - [ ] T1.1과 T1.3의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [ ] 줄, 방 띠, 표, 알림은 세고, 그리지 않는 이벤트와 내 명령 줄은 세지 않는다는 단언이 있다
  - [ ] 상한으로 빠진 줄과 채널 표시로 숨긴 줄이 개수에서 빠지고, 다시 켜면 돌아온다는 단언이 있다
  - [ ] 99개까지는 그 수를, 100개부터는 `99+`를 적는다는 단언이 있다
  - [ ] 바닥에서 40px 이내에서 온 줄에는 버튼이 없고, 버튼을 누르거나 바닥까지 내리거나 탭을 바꾸면 버튼이 사라진다는 단언이 있다
  - [ ] 표의 버튼과 `설정` 버튼(`showLatest`)으로 바닥에 내려가도 버튼이 사라진다는 단언이 있다
  - [ ] 버튼이 스크롤 칸과 라이브 영역 밖에 있고, 키보드로 누르면 초점이 스크롤 칸으로 간다는 단언이 있다
  - [ ] 실제 브라우저에서 올려 읽는 중에 줄이 와도 읽던 자리가 그대로이고, 버튼을 누르면 마지막 줄이 보이며 그 뒤의 줄을 따라간다는 단언이 있다
  - [ ] 실제 브라우저의 폭 1440px, 390px, 320px에서 버튼이 탭과 겹치거나 넘치지 않고, 생기기 전후로 탭 줄의 높이와 스크롤 칸의 자리와 높이가 같으며(320px에서 `99+`가 두 줄이 되는 때를 포함한다), 폭 1080px 이하에서 높이가 44px 이상이라는 단언이 있다
  - [ ] 기존 `GameLog` 테스트를 고치지 않고 통과한다
  - [ ] P-F·P-L·P-T 통과
- **Commit**: `feat(client): 올려 읽는 동안 온 새 글을 알리고 맨 아래로 가는 버튼을 둔다`
  ```
  Refs #516
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 스크롤할 때마다 로그 전체를 다시 그린다 | 바닥을 따라가는지가 바뀔 때만 상태를 바꾼다. 표와 줄의 메모를 확인하는 기존 테스트를 그대로 통과시킨다 |
| 스크립트로 내린 스크롤과 사람이 올린 스크롤을 혼동한다 | 자동 스크롤과 같은 판정 하나를 쓴다 |

## Overall Acceptance Criteria

- [ ] G1: 올려 읽는 동안 새 줄의 수가 버튼에 보인다
- [ ] G2: 버튼이나 스크롤로 바닥에 가면 버튼이 사라지고 새 줄을 따라간다
- [ ] G3: 버튼이 글을 가리지 않고 따로 읽히지 않는다
