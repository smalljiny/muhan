# Implementation Plan: web-client-unseen-tells

## Overview

안 보는 사이에 온 이야기를 가리는 순수 함수와 훅을 만들고, 그 결과로 `대화` 탭의 점과 문서 제목을 그린다. 한 Story다. 기준 문서는 구현이 끝난 뒤 문서 단계에서 고친다.

## Spec Reference

> Based on: `docs/topics/web-client-unseen-tells/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #516 (partial)

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/web-client-unseen-tells/`에 둔다.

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

- 새 파일 `src/components/unseenTells.ts`와 `unseenTells.test.ts`, `src/components/useUnseenTells.ts`, `src/components/GameLog.unseenTells.test.tsx`, `e2e/unseenTells.spec.ts`
- `src/components/GameLog.tsx`, `src/components/GameLog.module.css`. 탭의 묶음을 새 파일 `src/components/LogTabs.tsx`로 나눠도 된다
- `src/components/GameLogScroller.tsx`와 `NewLinesButton.tsx`는 바꾸지 않는다

### P-X 계획 밖 변경

P-T 밖의 단언이 깨지거나, 이 계획에 없는 제품 코드를 고쳐야 하거나, P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`, `pnpm knip`이 모두 exit 0이다.

`pnpm test`는 브라우저 테스트를 돌리지 않는다. Story마다 커밋 전에 가짜 서버로 도는 파일도 따로 통과시킨다(exit 0). compose 스택이 필요한 나머지는 CI에서 확인한다.

```bash
pnpm --filter client exec playwright test logTables composeBox chatLine suggestionBar spellDrawer newLines unseenTells
```

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

## Story List

### [ ] Story 1: 안 본 이야기를 탭과 문서 제목에 알린다

- **Type**: tdd
- **Goal**: 스펙 §3을 넣는다(G1, G2).
- **Tasks**:
  - [ ] T1.1 — Write failing tests for which tells count as unseen
  - [ ] T1.2 — Track unseen tells while the log is not being watched
  - [ ] T1.3 — Write failing tests for the tab dot and the document title
  - [ ] T1.4 — Show the dot on the chat tab and the count in the title
  - [ ] T1.5 — Add a browser test for the tab layout with the dot
- **Completion Criteria**:
  - [ ] P-V 여섯 명령과 가짜 서버 브라우저 테스트가 모두 exit 0.
  - [ ] T1.1과 T1.3의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [ ] `전투` 탭, 올려 읽는 동안, 문서가 가려진 동안의 세 경우에 온 이야기는 세고, 보는 중에 온 것은 나중에 자리를 떠나도 세지 않는다는 단언이 있다
  - [ ] 내가 보낸 이야기, 다른 채널, 상한으로 빠진 이야기를 세지 않는다는 단언이 있다
  - [ ] 이야기 채널을 끈 동안에는 점과 제목에 나타나지 않고 `대화` 탭의 바닥에 있어도 지워지지 않으며, `전체` 탭에서 다시 켜면 그동안 온 것까지 나타나고, `대화` 탭의 바닥에서 다시 켜면 바로 본 것이 된다는 단언이 있다
  - [ ] `대화` 탭의 바닥에서 보면 지워지고, `전체` 탭으로 돌아온 것으로는 지워지지 않는다는 단언이 있다
  - [ ] 탭의 접근성 이름이 수를 담고, 라이브 영역이 아니라는 단언이 있다
  - [ ] 문서 제목이 가려진 뒤에 온 수를 보이고(99와 100의 경계 포함), 다시 보이거나 로그가 사라지면 원래 제목이 된다는 단언이 있다
  - [ ] 로그가 새로 만들어질 때 이미 있던 이야기는 세지 않는다는 단언이 있다
  - [ ] 폭 320px, 390px, 1440px에서 점이 생기기 전후로 탭과 탭 줄의 자리와 크기가 같고, 320px에서 점과 `99+` 새 글 버튼이 함께 있어도 넘치지 않는다는 단언이 있다
  - [ ] P-F·P-L·P-T 통과
- **Commit**: `feat(client): 안 보는 사이에 온 이야기를 탭과 문서 제목에 알린다`
  ```
  Refs #516
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 이야기가 온 커밋과 보는 중인지가 바뀌는 커밋이 겹쳐 잘못 센다 | 로그에 들어온 때의 상태로 한 번만 정하고, 겹치는 경우를 테스트한다 |
| 줄이 올 때마다 로그를 다시 그린다 | 안 본 것이 바뀔 때만 상태를 바꾼다 |

## Overall Acceptance Criteria

- [ ] G1: `대화` 탭에 점이 보이고 보면 사라진다
- [ ] G2: 문서 제목에 수가 보이고 돌아오면 사라진다
