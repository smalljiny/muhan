# Implementation Plan: board-vote-atomic-updates

## Overview

지운 글을 읽지 못한 사람이 조회수를 바꾸지 않게 하고(Story 1), 투표의 마감과 재개가 다시 읽지 않고 끝나게 한다(Story 2). 기준 문서는 구현이 끝난 뒤 문서 단계에서 고친다.

## Spec Reference

> Based on: `docs/topics/board-vote-atomic-updates/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #361 (partial)

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/board-vote-atomic-updates/`에 둔다.

```bash
git fetch origin
MB=$(git merge-base origin/develop HEAD)
S=packages/server/src
```

### P-B develop 병합

Story 경계마다 `git log --oneline HEAD..origin/develop`을 본다. 새 커밋이 있고 작업 트리가 깨끗할 때만 `git merge --no-commit origin/develop`으로 받아 충돌을 정리하고 커밋한다. 그 뒤 `MB`를 다시 재고 P-V를 다시 돌린다. rebase는 하지 않는다. 프로토콜 번호는 바꾸지 않는다.

### P-L 줄 수 상한

새 파일은 400줄 미만, 고친 파일은 800줄 이하다. `packages`의 파일에만 적용한다.

### P-F 동결

의존성을 더하지 않는다. 아래 출력이 0줄이다.

```bash
git diff --name-only HEAD -- data packages/port legacy pnpm-lock.yaml packages/shared packages/client
```

### P-T 바꿀 파일

모두 `packages/server/src` 아래다.

- Story 1 제품 코드: `board`의 `boardService.ts`, `boardStore.ts`, `repo/boardRepository.ts`
- Story 1 테스트: `board`의 `boardService.test.ts`, `boardStore.memory.testutil.ts`, `repo/boardRepository.test.ts`, `repo/mailboxRepositories.timeout.test.ts`. 시그니처를 맞추는 데 필요하면 `readAndCount`를 쓰는 다른 테스트 파일
- Story 2 제품 코드: `ops/voteAgendaCli.ts`, `repo/voteRepository.ts`
- Story 2 테스트: `ops`의 `voteAgendaCli.test.ts`, `voteAgendaCli.order.test.ts`, `repo/voteRepository.test.ts`, `repo/mailboxRepositories.timeout.test.ts`. 시그니처를 맞추는 데 필요하면 `setAgendaOpen`을 쓰는 다른 테스트 파일

### P-X 계획 밖 변경

P-T 밖의 단언이 깨지거나, 계획에 없는 제품 코드의 동작을 바꿔야 하거나, P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`가 모두 exit 0이다.

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

## Story List

### [x] Story 1: 거부된 읽기가 조회수를 바꾸지 않는다

- **Type**: tdd
- **Goal**: 지운 글을 읽지 못한 사람은 그 글의 조회수를 바꾸지 않는다(G1).
- **Tasks**:
  - [x] T1.1 — Write failing tests for a post deleted between the lookup and the count
    - 저장소는 실제 Mongo로, 서비스는 메모리 저장소로 본다.
  - [x] T1.2 — Put the deleted condition into the count update
    - 스펙 §3.1의 표를 따른다. 인자는 반드시 넘기게 한다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] T1.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [x] 저장소: 지운 글을 빼고 세면 `null`을 받고 `readnum`이 그대로이며, 포함해 세면 1 작아진다는 단언이 있다
  - [x] 서비스: 스펙 §3.1 표의 네 행마다 답과 조회수의 단언이 있다
  - [x] 올린이가 제 글을 읽을 때 세지 않는 것과 통지가 먼저 나가는 것의 기존 단언이 그대로 통과한다
  - [x] 바꾼 기존 단언은 까닭과 함께 로컬 폴더의 `changed-assertions.md`에 적는다
  - [x] P-F·P-L·P-T 통과
- **Done**: b1706b0aeaf65d93784b3db8114e163dbf85f93a
- **Commit**: `fix(server): 지운 글을 읽지 못하면 조회수를 바꾸지 않는다`
  ```
  Refs #361
  ```

### [ ] Story 2: 투표를 마감하거나 재개한 뒤 다시 읽지 않는다

- **Type**: tdd
- **Goal**: `ops:vote open`과 `close`는 열림 값을 바꾼 뒤 DB를 다시 읽지 않는다(G2).
- **Tasks**:
  - [ ] T2.1 — Write failing tests for closing and reopening without a second read
  - [ ] T2.2 — Return the updated agenda from the update itself
- **Completion Criteria**:
  - [ ] P-V 다섯 명령이 모두 exit 0
  - [ ] T2.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [ ] 저장소: 바뀐 안건을 받고, 안건이 없으면 `null`을 받으며 문서가 생기지 않는다는 단언이 있다
  - [ ] 명령: `open`과 `close`가 `setAgendaOpen`만 부르고, 찍는 글과 종료 코드가 그대로라는 단언이 있다
  - [ ] 투표가 그대로 남는다는 기존 단언이 통과한다
  - [ ] 바꾼 기존 단언은 까닭과 함께 `changed-assertions.md`에 적는다
  - [ ] P-F·P-L·P-T 통과
- **Commit**: `fix(server): 투표를 마감한 뒤 안건을 다시 읽지 않는다`
  ```
  Refs #411
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 운영자까지 지운 글을 세지 못한다 | 운영자가 지운 글을 읽는 행을 저장소와 서비스에서 모두 단언한다 |
| 시그니처를 바꾸며 부르는 곳을 빠뜨린다 | 인자를 선택으로 두지 않아 타입 검사가 잡는다 |

## Overall Acceptance Criteria

- [ ] G1: 지운 글을 읽지 못한 사람은 조회수를 바꾸지 않는다
- [ ] G2: 투표의 마감과 재개가 바꾼 뒤 다시 읽지 않는다
