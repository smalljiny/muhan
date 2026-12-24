# Implementation Plan: web-client-cast-tap-guard

## Overview

연타 중에 바뀐 대상의 주문을 막고(Story 1), 사람의 버튼을 늘 구분하고(Story 2), 작은 결함과 테스트를 고친다(Story 3). 기준 문서는 구현이 끝난 뒤 문서 단계에서 고친다.

## Spec Reference

> Based on: `docs/topics/web-client-cast-tap-guard/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #459 (partial)

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/web-client-cast-tap-guard/`에 둔다.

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

모두 `packages/client` 아래다. 테스트는 같은 이름의 `.test` 파일을 뜻한다.

- Story 1: `src/components/SuggestionBar.tsx`와 테스트, `src/components`의 새 훅 파일 하나와 테스트(나눌 때만), `src/App.castSuggestions.test.tsx`
- Story 2: `src/commandLine/suggestionTargets.ts`, `src/commandLine/suggestions.spells.test.ts`, 사람의 대상 버튼 이름을 적은 `src/App`의 테스트와 `e2e/spellDrawer.spec.ts`
- Story 3: `src/components/ComposeBox.tsx`와 테스트, `e2e/chatLine.spec.ts`, `src/App.spellDrawer.test.tsx`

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

### [x] Story 1: 연타 중에 바뀐 대상에게 주문을 보내지 않는다

- **Type**: tdd
- **Goal**: 스펙 §3.1의 규칙대로 거른다(G1).
- **Tasks**:
  - [x] T1.1 — Write failing tests for presses right after the targets change
  - [x] T1.2 — Drop a cast press that lands on a newly moved target
- **Completion Criteria**:
  - [x] P-V 여섯 명령이 모두 exit 0
  - [x] T1.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [x] 가짜 시계로 다음마다 단언이 있다: 누르던 몬스터가 떠난 직후 그 자리로 온 사람을 `detail` 1로 누름(안 나감), 막힌 채 700ms보다 짧은 간격으로 계속 두드려 줄이 바뀐 지 700ms가 지남(안 나감), 700ms를 쉬고 누름(나감), 700ms의 경계 양쪽
  - [x] 앞의 다른 몬스터가 떠나 줄이 당겨져도 누르던 대상을 다시 누르면 나간다는 단언이 있다
  - [x] 줄이 바뀌지 않았으면 다른 대상을 곧바로 눌러도 나간다는 단언, 줄이 바뀐 뒤 누르던 대상에게 보내고 나면 다른 대상도 곧바로 나간다는 단언과, 연타 중이 아니면 줄이 바뀐 직후의 첫 누름도 나간다는 단언이 있다
  - [x] 키보드로 누른 때에도 같은 규칙이 든다는 단언이 있다
  - [x] 이어 누른 클릭(`detail` 2 이상)과 Enter 유지로 막은 누름도 마지막 누름의 시각을 새로 고친다는 단언이 있다
  - [x] 이름표만 바뀐 것은 줄이 바뀐 것으로 세지 않는다는 단언이 있다
  - [x] P-F·P-L·P-T 통과
- **Done**: f5e4448b2082022b958f883fa5338dedf9bfd7ec
- **Commit**: `fix(client): 연타 중에 바뀐 대상에게 주문을 보내지 않는다`
  ```
  Refs #459
  ```

### [x] Story 2: 사람에게 거는 주문의 버튼을 늘 구분한다

- **Type**: tdd
- **Goal**: 스펙 §3.2대로 이름을 적는다(G2).
- **Tasks**:
  - [x] T2.1 — Write failing tests for the person mark
  - [x] T2.2 — Mark every person when the spell can also hit a creature
- **Completion Criteria**:
  - [x] P-V 여섯 명령이 모두 exit 0
  - [x] T2.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [x] 몬스터가 없는 방, `고블린`이 한 마리일 때의 `고블린 2`, 이름이 겹치지 않는 사람에게 `(사람)`이 붙는다는 단언이 있다
  - [x] 몬스터에게 걸 수 없는 주문에서는 이름이 `나`로 보이는 사람에게만 붙는다는 단언이 있다
  - [x] 이름의 앞부분을 이어 쓰면 몬스터와 사람이 함께 남는다는 단언이 있다
  - [x] P-F·P-L·P-T 통과
- **Done**: 5f2d2e70f7f4093d0e847a913fe19340ebfde9c3
- **Commit**: `fix(client): 사람에게 거는 주문의 버튼을 늘 구분한다`
  ```
  Refs #459
  ```

### [ ] Story 3: 되붙인 줄바꿈과 약한 테스트를 바로잡는다

- **Type**: tdd
- **Goal**: 스펙 §3.3의 세 항목을 고친다(G3).
- **Tasks**:
  - [ ] T3.1 — Write a failing test for a yanked line break
  - [ ] T3.2 — Treat a yanked change as untyped
  - [ ] T3.3 — Widen the gap in the own command line browser test
  - [ ] T3.4 — Test picking a spell while a product is picked
- **Completion Criteria**:
  - [ ] P-V 여섯 명령이 모두 exit 0
  - [ ] T3.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [ ] `e2e/chatLine.spec.ts`의 그 테스트가 넓은 공백을 하나 더 쓰고, 들여쓰기 규칙을 잠시 빼면 실패하는 것을 확인한 기록이 로컬 폴더에 있다
  - [ ] 상품을 고른 채 서랍에서 주문을 고르면 상품이 풀리고 주문의 대상 버튼이 보인다는 단언이 있다
  - [ ] P-F·P-L·P-T 통과
- **Commit**: `fix(client): 되붙인 줄바꿈으로 글을 보내지 않는다`
  ```
  넓은 공백 테스트의 여유를 늘리고, 상품을 고른 채 주문을 고르는 테스트를 더한다

  Refs #459
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 정상적인 누름이 막힌다 | 줄이 바뀐 직후이면서 연타 중일 때만 막고, 그 밖의 경우마다 나간다는 단언을 둔다 |
| 이름이 길어져 좁은 화면에서 버튼이 넘친다 | 추천 줄은 옆으로 스크롤한다. 브라우저 테스트로 `도망`과 첫 버튼이 보이는지 본다 |

## Overall Acceptance Criteria

- [ ] G1: 연타 중에 대상이 바뀌어도 다른 대상에게 걸리지 않는다
- [ ] G2: 몬스터에게 걸 수 있는 주문에서 사람의 버튼에 늘 `(사람)`이 붙는다
- [ ] G3: 되붙인 줄바꿈이 글을 보내지 않고, 두 테스트가 보강됐다
