# Implementation Plan: web-client-cast-arrival-guard

## Overview

막 온 대상의 누름을 막는 일을 먼저 하고(Story 1), 같은 버튼 줄의 작은 지적 세 건을 고친다(Story 2). 기준 문서는 구현이 끝난 뒤 문서 단계에서 고친다.

## Spec Reference

> Based on: `docs/topics/web-client-cast-arrival-guard/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #459 (partial)

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/web-client-cast-arrival-guard/`에 둔다.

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

`packages/client/src/` 기준이다.

- Story 1: `components/SuggestionBar.tsx`와 그 테스트. `SuggestionBar.test.tsx`가 P-L을 넘게 되면 새 파일 `components/SuggestionBar.arrival.test.tsx`
- Story 2: `commandLine/commandCorrections.ts`, `components/InputArea.tsx`, `components/SuggestionBar.tsx`, `components/useOverflowFade.ts`와 저마다의 기존 테스트. `InputArea.tsx`의 연타는 `App.unknownCommand.test.tsx`가 시험한다

### P-X 계획 밖 변경

P-T 밖의 단언이 깨지거나, 이 계획에 없는 제품 코드를 고쳐야 하거나, P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`, `pnpm knip`이 모두 exit 0이다.

`pnpm test`는 브라우저 테스트를 돌리지 않는다. Story마다 커밋 전에 가짜 서버로 도는 파일도 따로 통과시킨다(exit 0). compose 스택이 필요한 나머지는 CI에서 확인한다.

```bash
pnpm --filter client exec playwright test logTables composeBox chatLine suggestionBar spellDrawer newLines unseenTells overflowFade
```

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

## Story List

### [x] Story 1: 막 온 대상에게 주문이 걸리지 않게 한다

- **Type**: tdd
- **Goal**: 스펙 §3.1을 넣는다(G1, G2).
- **Tasks**:
  - [x] T1.1 — Write failing tests for pressing a target that has just arrived
  - [x] T1.2 — Hold back casts on a target that arrived moments ago
- **Completion Criteria**:
  - [x] P-V 여섯 명령과 가짜 서버 브라우저 테스트가 모두 exit 0
  - [x] T1.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [x] 빈자리에 새 대상이 온 경우, 첫 누름 전에 대상이 바뀐 경우, 앞의 대상이 떠나 뒤의 대상이 당겨진 경우를 단언한다
  - [x] 온 때부터 699ms의 누름은 막고 700ms의 누름은 보낸다는 단언이 있다
  - [x] 막힌 뒤 쉬지 않고 두드리면 계속 막고, 700ms를 쉬고 누르면 보낸다는 단언이 있다
  - [x] 글을 바꿔 새로 나온 버튼, 자리를 지킨 대상, 번호만 바뀐 이름은 바로 보낸다는 단언이 있다
  - [x] 손가락과 키보드를 모두 단언한다
  - [x] 주문 버튼 앞에 다른 추천이 끼어 자리가 밀린 경우와, 마지막으로 건 대상이 자리를 옮긴 경우(바로 건다)를 단언한다
  - [x] `SuggestionBar.test.tsx`에서 고치는 단언은 스펙 D3으로 뜻이 바뀐 두 사례뿐이다: `연타 중이 아니면 줄이 바뀐 직후의 첫 누름도 건다`, `줄이 바뀐 뒤 누르던 대상에게 보내고 나면 다른 대상도 곧바로 건다`. `이름을 두 번 눌러 온 줄에서는 …`은 실제처럼 글도 함께 바뀌게 준비만 고친다. 그 밖의 단언을 고쳐야 하면 P-X를 따른다
  - [x] P-F·P-L·P-T 통과
- **Done**: e811ec19d6ddaa6dead5063e8ba583f90f8335cb
- **Commit**: `fix(client): 막 온 대상에게 주문이 걸리지 않게 한다`
  ```
  Refs #459
  ```

### [ ] Story 2: 버튼 줄의 작은 지적을 고친다

- **Type**: tdd
- **Goal**: 스펙 §3.2를 넣는다(G3).
- **Tasks**:
  - [ ] T2.1 — Write failing tests for the three small findings
  - [ ] T2.2 — Reorder commands typed in uppercase
  - [ ] T2.3 — Measure rapid taps after a correction by the event time
  - [ ] T2.4 — Skip scrolling into view when the row does not overflow
- **Completion Criteria**:
  - [ ] P-V 여섯 명령과 가짜 서버 브라우저 테스트가 모두 exit 0
  - [ ] T2.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [ ] `ZAP 늑대`에서 `늑대 zap`이 나오고, 대문자가 섞인 한글 줄의 기존 결과가 그대로라는 단언이 있다
  - [ ] 늦게 처리된 누름도 이벤트의 시각으로 연타인지 가른다는 단언이 있다
  - [ ] 넘치지 않은 줄과 줄 자체의 초점에는 `scrollIntoView`를 부르지 않고, 넘친 줄의 버튼에는 부른다는 단언이 있다
  - [ ] P-F·P-L·P-T 통과
- **Commit**: `fix(client): 대문자 명령의 순서와 버튼 줄의 연타 시각을 바로잡는다`
  ```
  넘치지 않은 줄에서 필요 없는 scrollIntoView도 부르지 않는다.

  Refs #459
  Refs #518
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 온 때를 적는 시계와 이벤트의 시각이 다르다 | 둘 다 `performance.timeOrigin` 기준의 시각을 쓴다. 지금 테스트는 `Date`만 가짜로 두므로, 온 때와 누른 때가 같은 가짜 시계를 따르게 준비를 맞춘다 |
| 방 정보가 올 때마다 막 온 것으로 보아 주문이 막힌다 | 객체가 아니라 자리와 대상으로 견준다. 자리를 지킨 대상의 단언을 둔다 |

## Overall Acceptance Criteria

- [ ] G1: 막 온 대상에게는 읽을 틈이 지나기 전의 누름으로 걸리지 않는다
- [ ] G2: 새로 고른 버튼과 자리를 지킨 대상은 바로 걸린다
- [ ] G3: 작은 지적 세 건이 고쳐졌다
