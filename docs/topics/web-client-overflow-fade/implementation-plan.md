# Implementation Plan: web-client-overflow-fade

## Overview

스크롤 칸의 넘친 쪽을 정하는 훅을 만들고, 추천 줄과 출구 줄이 그 결과로 끝을 흐리게 한다. 한 Story다. 기준 문서는 구현이 끝난 뒤 문서 단계에서 고친다.

## Spec Reference

> Based on: `docs/topics/web-client-overflow-fade/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #459 (partial)

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/web-client-overflow-fade/`에 둔다.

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

- 새 파일 `src/components/useOverflowFade.ts`와 `useOverflowFade.test.tsx`, `e2e/overflowFade.spec.ts`
- `src/components/SuggestionBar.tsx`, `SuggestionBar.module.css`, `ExitRow.tsx`, `ExitRow.module.css`

### P-X 계획 밖 변경

P-T 밖의 단언이 깨지거나, 이 계획에 없는 제품 코드를 고쳐야 하거나, P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`, `pnpm knip`이 모두 exit 0이다.

`pnpm test`는 브라우저 테스트를 돌리지 않는다. Story마다 커밋 전에 가짜 서버로 도는 파일도 따로 통과시킨다(exit 0). compose 스택이 필요한 나머지는 CI에서 확인한다.

```bash
pnpm --filter client exec playwright test logTables composeBox chatLine suggestionBar spellDrawer newLines overflowFade
```

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

## Story List

### [ ] Story 1: 옆으로 넘친 버튼 줄의 끝을 흐리게 한다

- **Type**: tdd
- **Goal**: 스펙 §3을 넣는다(G1).
- **Tasks**:
  - [ ] T1.1 — Write failing tests for which edges count as overflowing
  - [ ] T1.2 — Mark the overflowing edges on the scroll container
  - [ ] T1.3 — Fade the marked edges of the suggestion bar and the exit row
  - [ ] T1.4 — Add a browser test for the fade and keyboard focus
- **Completion Criteria**:
  - [ ] P-V 여섯 명령과 가짜 서버 브라우저 테스트가 모두 exit 0
  - [ ] T1.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [ ] 넘치지 않음, 처음, 가운데, 끝의 네 자리와 1px 경계의 값을 단언한다
  - [ ] 내용이 바뀐 때, 스크롤한 때, 칸의 폭이 바뀐 때, 글꼴을 다 읽은 때 다시 판정한다는 단언이 있다. `주문` 버튼만 생기거나 사라진 때도 내용이 바뀐 것이다
  - [ ] 출구가 없던 방에서 있는 방으로 옮겨 출구 줄이 새로 생겨도 판정이 붙는다는 단언이 있다
  - [ ] 스크롤해도 React가 다시 그리지 않는다는 단언이 있다
  - [ ] 브라우저 테스트가 폭 390px에서 두 줄 모두 넘친 쪽에만 마스크가 있고, 끝까지 밀면 그쪽이 사라지며, 줄의 자리와 높이가 넘치기 전과 같다고 단언한다
  - [ ] 브라우저 테스트가 Tab으로 옮겨 간 버튼이 모두 흐린 자리 밖에 있고, 처음 자리에서 `도망`이 흐려지지 않는다고 단언한다
  - [ ] P-F·P-L·P-T 통과
- **Commit**: `feat(client): 옆으로 넘친 버튼 줄의 끝을 흐리게 한다`
  ```
  Refs #459
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 추천이 바뀌며 스크롤이 처음으로 돌아간 뒤에도 앞의 판정이 남는다 | 스크롤을 되돌린 뒤에 판정하는 순서를 테스트한다 |
| 출구 줄은 출구가 있을 때만 DOM에 있다 | 칸이 붙고 떨어지는 때를 따라 듣는 것을 잇고 끊는다 |
| jsdom에는 `document.fonts`가 없을 수 있다 | 없으면 건너뛴다 |
| 마스크가 초점 테두리를 흐린다 | `scroll-padding-inline`으로 초점이 간 버튼을 흐린 자리 밖에 둔다 |

## Overall Acceptance Criteria

- [ ] G1: 가려진 버튼이 있는 쪽의 끝만 흐리다
