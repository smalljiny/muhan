# Implementation Plan: board-post-permanent-delete

## Overview

글삭제가 지우기만 하게 하는 일(Story 1)과 번호를 다 쓴 게시판의 답(Story 2)이다. 기준 문서는 구현이 끝난 뒤 문서 단계에서 고친다.

## Spec Reference

> Based on: `docs/topics/board-post-permanent-delete/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #361

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/board-post-permanent-delete/`에 둔다.

```bash
git fetch origin
MB=$(git merge-base origin/develop HEAD)
S=packages/server/src
```

### P-B develop 병합

Story 경계마다 `git log --oneline HEAD..origin/develop`을 본다. 새 커밋이 있고 작업 트리가 깨끗할 때만 `git merge --no-commit origin/develop`으로 받아 충돌을 정리하고 커밋한다. 그 뒤 `MB`를 다시 재고 P-V를 다시 돌린다. rebase는 하지 않는다. 프로토콜 번호는 develop의 값에 1을 더한다. 병합 전에 develop이 번호를 올렸으면 다시 매긴다.

### P-L 줄 수 상한

`packages`의 파일에만 적용한다. 새 파일은 400줄 미만, 고친 파일은 800줄 이하다. 이미 800줄을 넘은 파일은 줄을 늘리지 않고 새 사례를 새 파일에 둔다.

### P-F 동결

의존성을 더하지 않는다. 아래 출력이 0줄이다(exit 0).

```bash
git diff --name-only HEAD -- data packages/port legacy pnpm-lock.yaml
```

### P-T 바꿀 파일

- `packages/server/src`: `board`의 `boardService.ts`, `boardStore.ts`, `repo/boardRepository.ts`와 그 테스트, `board/boardStore.memory.testutil.ts`, `repo/mailboxRepositories.timeout.test.ts`, `ws/boardLiveWorld.integration.test.ts`, `ws/handlers/board.test.ts`
- `packages/shared/src/protocol`: `boardCommands.ts`, `boardEvents.ts`, `version.ts`와 그 테스트, `boardWire.test.ts`, 버전이나 `board:deleted`를 단언하는 테스트
- `packages/client/src`: `components/describeBoardEvent.ts`와 그 테스트, `test/serverEventSamples.social.testutil.ts`, `board:deleted`를 쓰는 테스트

### P-X 계획 밖 변경

P-T 밖의 단언이 깨지거나, 이 계획에 없는 제품 코드를 고쳐야 하거나, P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`, `pnpm knip`이 모두 exit 0이다.

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

## Story List

### [x] Story 1: 지운 글을 글삭제로 되살리지 못하게 한다

- **Type**: tdd
- **Goal**: 스펙 §3.1과 §3.2를 넣는다(G1).
- **Tasks**:
  - [x] T1.1 — Write failing tests for deleting a post that is already deleted
  - [x] T1.2 — Replace the toggle with a delete that only matches live posts
  - [x] T1.3 — Drop the restored field and text and raise the protocol version
- **Completion Criteria**:
  - [x] P-V 여섯 명령이 모두 exit 0
  - [x] T1.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [x] 서비스: 올린이와 운영자가 각각 지운 글을 올린이와 운영자가 다시 지우면 모두 "삭제된 게시물입니다."이고 저장된 값이 그대로라는 단언이 있다
  - [x] 서비스: 권한이 없는 사람은 지운 글에도 권한 문구를 받는다는 단언이 있다
  - [x] 서비스: 조회와 갱신 사이에 다른 사람이 지웠으면 같은 문구로 답하고 값이 그대로라는 단언이 있다
  - [x] 저장소: 조회수 0은 −1, 5는 −5가 되고, 이미 지운 글과 없는 글은 바꾸지 않고 `null`이라는 단언이 있다
  - [x] 저장소: 같은 글을 동시에 두 번 지우면 하나만 성공하고 글이 지워진 채라는 단언이 있다
  - [x] 운영자가 지운 글을 목록과 읽기에서 보는 기존 단언이 그대로 통과한다
  - [x] `board:deleted`에 `restored`가 있으면 스키마가 거부하고, `BOARD_TEXT.restored`를 쓰는 곳이 없다
  - [x] `PROTOCOL_VERSION`이 develop의 값 + 1이고 `version.ts`의 이력 주석에 까닭이 있다
  - [x] 바꾼 기존 단언은 까닭과 함께 로컬 폴더의 `changed-assertions.md`에 적는다
  - [x] P-F·P-L·P-T 통과
- **Done**: 1e3a08f75f05a5973397744b5b7ae2007c6c09a8
- **Commit**: `feat(server): 지운 게시글을 되살리지 못하게 한다`
  ```
  올린이가 운영자가 지운 글을 되살릴 수 있던 것을 막는다.
  board:deleted에서 restored를 빼 프로토콜 번호를 올린다.

  Refs #361
  ```

### [ ] Story 2: 번호를 다 쓴 게시판에 까닭을 알린다

- **Type**: tdd
- **Goal**: 스펙 §3.3을 넣는다(G2).
- **Tasks**:
  - [ ] T2.1 — Write failing tests for a post number above the limit
  - [ ] T2.2 — Answer with a reason instead of an internal error
- **Completion Criteria**:
  - [ ] P-V 여섯 명령이 모두 exit 0
  - [ ] T2.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [ ] 번호 999999는 저장하고, 1000000은 저장하지 않고 스펙의 문구로 거부한다는 단언이 있다
  - [ ] 핸들러: 그 거부가 `error{rule_rejected}`이고 명령의 id를 싣는다는 단언이 있다
  - [ ] 저장소가 상한을 넘은 번호를 거부하는 기존 단언이 그대로 통과한다
  - [ ] P-F·P-L·P-T 통과
- **Commit**: `fix(server): 번호를 다 쓴 게시판에 글을 쓰면 까닭을 알린다`
  ```
  Refs #361
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 이미 지운 글의 저장된 값이 바뀐다 | 갱신 필터에 조건을 넣고 값이 그대로라는 단언을 둔다 |
| 두 토픽이 같은 프로토콜 번호를 쓴다 | 병행 토픽은 번호를 바꾸지 않는다. 병합 전에 develop의 값을 다시 본다 |

## Overall Acceptance Criteria

- [ ] G1: 지운 글은 누구도 `글삭제`로 되살리지 못한다
- [ ] G2: 번호를 다 쓴 게시판은 내부 오류 대신 까닭을 답한다
