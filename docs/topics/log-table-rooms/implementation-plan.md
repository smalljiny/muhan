# Implementation Plan: log-table-rooms

## Overview

표마다 받은 방을 정해 다른 방의 표를 듣지 않게 하고(Story 1), 부를 수 없는 이름과 대비, e2e의 높이 비교를 고친다(Story 2). 기준 문서(스펙 §3.7)는 구현이 끝난 뒤 문서 단계에서 고친다.

## Spec Reference

> Based on: `docs/topics/log-table-rooms/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #459 (partial)

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/log-table-rooms/`에 둔다.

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

모두 `packages/client` 아래다. 기존 단언은 새 규칙 때문에 깨지는 것만 바꾸고, 파일과 까닭을 로컬 폴더의 `changed-assertions.md`에 적는다.

- Story 1: `src/components`의 `gameLogRows.ts`, `logTable.ts`, `LogTableView.tsx`, `LogTableView.module.css`, `GameLog.tsx`, `GameScreen.tsx`와 그 테스트, `src/App.logTables.test.tsx`, `src/App.shopTable.test.tsx`
- Story 2: `src/commandLine/commandText.ts`와 그 테스트, `src/commandLine/suggestions.test.ts`, `src/components/LogTableView.module.css`, `e2e/suggestions.spec.ts`, `e2e/logTables.spec.ts`

### P-X 계획 밖 변경

P-T 밖의 단언이 깨지거나, 이 계획에 없는 제품 코드를 고쳐야 하거나, P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`가 모두 exit 0이다.

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

## Story List

### [x] Story 1: 다른 방에서 받은 표는 듣지 않는다

- **Type**: tdd
- **Goal**: 다른 방의 표는 보내거나 채우지 않고 돌아오면 다시 들으며(G1), 다음 글은 같은 방의 목록에서만 찾는다(G2).
- **Tasks**:
  - [x] T1.1 — Write failing tests for the room of each table
    - 스펙 §3.1의 세 규칙, 되돌아온 방, 가려진 방, 탭과 채널 표시를 순수 함수로 본다.
  - [x] T1.2 — Write failing tests for pressing tables from another room
    - 화면에서 방을 옮기고 줄, `써`, 다음 글 버튼을 누른다.
  - [x] T1.3 — Derive the room and stop buttons of other rooms
    - 스펙 §3.2의 표대로 `aria-disabled`를 쓴다. 이미 있는 `disabled`의 규칙은 바꾸지 않는다.
  - [x] T1.4 — Look up the next article only in a listing of the same room
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] T1.1과 T1.2의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다. 구현 전에도 통과하는 사례는 회귀 확인용이라고 구분해 적는다
  - [x] 방을 정하는 세 규칙과 가려진 방마다 단언이 있고, 같은 이벤트에서 탭이나 채널 표시를 바꿔도 결과가 같다는 단언이 있다
  - [x] 다른 방에서 품목의 줄, 글 목록의 줄, `써`, `게시판`, 다음 글 버튼을 눌러도 프레임이 나가지 않고 입력줄이 바뀌지 않는다는 단언이 있다
  - [x] 버튼에 초점을 둔 채 방이 바뀌어도 초점이 그 버튼에 남고, 다른 방의 표에는 Tab으로 가지 않는다는 단언이 있다
  - [x] 받은 방으로 돌아오면 같은 버튼이 다시 보낸다는 단언이 있다
  - [x] 다른 방에서 같은 종류의 표를 받고 돌아오면, 이 방에서 받은 가장 최근 표에만 Tab으로 간다는 단언이 있다
  - [x] 다른 방의 목록만 있는 글에는 다음 글 버튼이 없다는 단언이 있다
  - [x] 미연결과 글쓰기 중에는 전과 같이 `disabled`이고, 다른 방의 표는 `disabled`가 아니라 `aria-disabled`라는 단언이 있다
  - [x] 입력줄에 글자를 칠 때 표를 다시 그리지 않는다는 기존 단언이 그대로 통과한다
  - [x] P-F·P-L·P-T 통과
- **Done**: 07ba62fd7a810795a506910592321088cb191501
- **Commit**: `fix(client): 다른 방에서 받은 표의 버튼이 지금 방에 작용하지 않게 한다`
  ```
  Refs #459
  ```

### [ ] Story 2: 나뉠 수 있는 이름과 흐린 글자를 고친다

- **Type**: tdd
- **Goal**: 첫 단어에 `;`가 있는 이름으로 명령을 만들지 않고(G3), 고른 상품의 글자 대비가 4.5:1 이상이며(G4), e2e의 높이 비교가 1px의 오차를 허용한다(G5).
- **Tasks**:
  - [ ] T2.1 — Write failing tests for names with a semicolon
  - [ ] T2.2 — Refuse to build commands from such names
  - [ ] T2.3 — Raise the contrast of a picked product that costs too much
  - [ ] T2.4 — Allow one pixel when comparing button heights in the e2e spec
- **Completion Criteria**:
  - [ ] P-V 다섯 명령이 모두 exit 0
  - [ ] T2.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [ ] 대상, 출구, 상품 각각 첫 단어에 `;`가 있으면 null이고, 둘째 단어에만 있으면 부를 수 있다는 단언이 있다
  - [ ] 고른 줄의 글자색과 바탕색으로 잰 대비를 로컬 폴더에 적고 4.5:1 이상이다. 돈이 모자란 줄과 모자라지 않은 줄을 모두 잰다
  - [ ] `e2e/logTables.spec.ts`와 고친 `e2e/suggestions.spec.ts`의 문법이 `pnpm type-check`와 `pnpm lint`를 통과하고, 가짜 소켓을 쓰는 `logTables` e2e가 로컬에서 통과한다
  - [ ] P-F·P-L·P-T 통과
- **Commit**: `fix(client): 이름의 ;로 명령이 나뉘지 않게 하고 고른 상품의 대비를 높인다`
  ```
  추천 버튼의 높이를 보는 e2e는 1px의 오차를 허용한다.

  Refs #459
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 로그 상한으로 방이 빠져 지금 방의 표가 막힌다 | 스펙 §3.1의 둘째와 셋째 규칙을 단언으로 고정한다 |
| 방이 바뀔 때마다 모든 표를 다시 그린다 | 표마다 듣는지만 참과 거짓으로 넘긴다. 바뀌지 않은 표는 메모가 지킨다 |

## Overall Acceptance Criteria

- [ ] G1: 다른 방의 표는 듣지 않고 돌아오면 다시 듣는다
- [ ] G2: 다음 글은 같은 방의 목록에서만 찾는다
- [ ] G3: 첫 단어에 `;`가 있는 이름으로 명령을 만들지 않는다
- [ ] G4: 고른 상품의 대비가 4.5:1 이상이다
- [ ] G5: 추천 버튼의 높이 비교가 1px의 오차를 허용한다
