# Implementation Plan: web-client-history-prefix

## Overview

위쪽과 아래쪽 방향키가 치던 글로 시작하는 이전 명령만 오가게 한다. 순수 함수 두 개와 키 처리 한 곳을 고치는 한 Story다. 기준 문서는 구현이 끝난 뒤 문서 단계에서 고친다.

## Spec Reference

> Based on: `docs/topics/web-client-history-prefix/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #459 (partial)

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/web-client-history-prefix/`에 둔다.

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

- `src/commandLine/commandHistory.ts`와 `commandHistory.test.ts`
- `src/components/CommandInput.tsx`와 `CommandInput.history.test.tsx`
- 글을 친 채 위쪽 방향키를 눌러 깨지는 기존 테스트(`src/App.commandHistory.test.tsx`, `src/App.suggestions.test.tsx`, `src/App.commandQueueFull.test.tsx`, `e2e/commandLog.spec.ts`)는 그 단언만 고치고 보고에 적는다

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

### [ ] Story 1: 치던 글로 시작하는 이전 명령만 부른다

- **Type**: tdd
- **Goal**: 스펙 §3.1과 §3.2를 넣는다(G1, G2, G3).
- **Tasks**:
  - [ ] T1.1 — Write failing tests for recalling commands that start with the draft
  - [ ] T1.2 — Filter older and newer recall by the draft text
  - [ ] T1.3 — Keep the caret in place when no command matches
- **Completion Criteria**:
  - [ ] P-V 여섯 명령과 가짜 서버 브라우저 테스트가 모두 exit 0
  - [ ] T1.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [ ] 친 글로 시작하는 명령만 최근 것부터 나오고, 계속 눌러도 찾는 글이 바뀌지 않는다는 단언이 있다
  - [ ] 빈 줄과 공백뿐인 줄에서는 모든 명령이 지금과 같은 순서로 나온다는 단언이 있다
  - [ ] 조건이 있으면 지금 보이는 글과 같은 명령을 건너뛰고, 조건이 없으면 건너뛰지 않는다는 단언이 있다
  - [ ] 아래쪽으로 돌아오면 쓰던 줄이 받은 객체 그대로라는 단언이 있다
  - [ ] 맞는 것이 없으면 글과 커서가 그대로이고 기본 동작이 막히며, 기억한 명령이 없으면 막지 않는다는 단언이 있다
  - [ ] 끝에 공백이 있는 채운 글로도 찾고, 돌아온 뒤에는 그 줄이 지금처럼 Enter로 나가지 않는다는 단언이 있다
  - [ ] P-F·P-L·P-T 통과
- **Commit**: `feat(client): 치던 글로 시작하는 이전 명령만 부른다`
  ```
  Refs #459
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 글을 치다 가장 최근 명령을 부르던 습관이 어긋난다 | 빈 줄에서는 그대로 두고, Esc로 비우면 모두 부를 수 있다. 문서에 적는다 |

## Overall Acceptance Criteria

- [ ] G1: 친 글로 시작하는 명령만 나온다
- [ ] G2: 빈 입력줄은 그대로다
- [ ] G3: 치던 글이 돌아온다
