# Implementation Plan: web-client-spell-switch

## Overview

입력줄의 글이 바뀌면 연타의 기억을 비우고(Story 1), 힌트의 공백과 빠진 테스트를 고친다(Story 2). 기준 문서는 구현이 끝난 뒤 문서 단계에서 고친다.

## Spec Reference

> Based on: `docs/topics/web-client-spell-switch/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #459 (partial)

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/web-client-spell-switch/`에 둔다.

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

모두 `packages/client/src` 아래다. 테스트는 같은 이름의 `.test` 파일을 뜻한다.

- Story 1: `components/SuggestionBar.tsx`와 테스트, `components/InputArea.tsx`, `App.castSuggestions.test.tsx`, `App.spellDrawer.test.tsx`
- Story 2: `components/CommandInput.module.css`, `packages/client/e2e/composeBox.spec.ts`(힌트의 공백 확인. `src` 밖이다), `App.logTableRooms.test.tsx`

### P-X 계획 밖 변경

P-T 밖의 단언이 깨지거나, 이 계획에 없는 제품 코드를 고쳐야 하거나, P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`, `pnpm knip`이 모두 exit 0이다.

`pnpm test`는 브라우저 테스트를 돌리지 않는다. Story마다 커밋 전에 가짜 서버로 도는 파일도 따로 통과시킨다(exit 0). compose 스택이 필요한 나머지는 CI에서 확인한다.

```bash
pnpm --filter client exec playwright test logTables composeBox chatLine suggestionBar spellDrawer
```

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

## Story List

### [x] Story 1: 주문을 바꾼 직후의 누름을 받는다

- **Type**: tdd
- **Goal**: 스펙 §3.1대로 입력줄의 글이 바뀌면 연타의 기억을 비운다(G1).
- **Tasks**:
  - [x] T1.1 — Write failing tests for casting right after switching the spell
  - [x] T1.2 — Forget the last sent cast when the input text changes
- **Completion Criteria**:
  - [x] P-V 여섯 명령과 가짜 서버 브라우저 테스트가 모두 exit 0
  - [x] T1.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [x] 주문을 건 직후 서랍에서 다른 주문을 골라 같은 대상과 다른 대상을 눌렀을 때 모두 나간다는 단언이 있다
  - [x] 글이 그대로인데 대상이 떠나 줄이 바뀐 때에는 여전히 막힌다는 단언이 있다
  - [x] 글을 바꿔 하나를 보낸 뒤 줄이 다시 바뀌면 다시 막힌다는 단언이 있다
  - [x] 한 글에 여러 주문의 버튼이 함께 있을 때 방이 바뀌어 다른 주문의 버튼이 온 경우에는 막힌다는 단언이 있다
  - [x] PR #510이 더한 단언 가운데 주문을 바꾼 직후를 막는다는 것만 새 규칙에 맞게 바뀌고 나머지는 그대로다
  - [x] P-F·P-L·P-T 통과
- **Done**: 942850c005d9d7d1e5f725fffde4bac52540df9a
- **Commit**: `fix(client): 주문을 바꾼 직후의 누름을 버리지 않는다`
  ```
  Refs #459
  ```

### [ ] Story 2: 힌트의 공백을 보존하고 품목 줄의 키보드를 확인한다

- **Type**: tdd
- **Goal**: 스펙 §3.2와 §3.3을 넣는다(G2, G3).
- **Tasks**:
  - [ ] T2.1 — Write a failing browser test for spaces in the hint
  - [ ] T2.2 — Keep runs of spaces in the input hint
  - [ ] T2.3 — Test product rows of another room with Enter and Space
- **Completion Criteria**:
  - [ ] P-V 여섯 명령과 가짜 서버 브라우저 테스트가 모두 exit 0
  - [ ] T2.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [ ] 연속 공백이 든 힌트의 폭이 공백 하나일 때보다 넓다는 단언과, 390px에서 긴 힌트가 옆으로 넘치지 않는다는 단언이 브라우저 테스트에 있다
  - [ ] 다른 방의 품목 줄에서 Enter와 Space를 눌러도 입력줄, 초점, 고른 표시가 그대로라는 단언이 있다
  - [ ] P-F·P-L·P-T 통과
- **Commit**: `fix(client): 입력란 힌트의 연속 공백을 보존한다`
  ```
  다른 방의 품목 줄을 Enter와 Space로 누르는 테스트를 더한다

  Refs #459
  Refs #404
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 떠난 대상의 자리로 온 대상에게 주문이 걸리는 문제가 되살아난다 | 글이 그대로인 연타의 기존 단언을 유지한다 |

## Overall Acceptance Criteria

- [ ] G1: 주문을 바꾼 직후의 첫 누름이 나가고, 글이 그대로인 연타의 규칙은 같다
- [ ] G2: 힌트가 연속 공백을 보인다
- [ ] G3: 다른 방의 품목 줄의 Enter와 Space를 테스트가 지킨다
