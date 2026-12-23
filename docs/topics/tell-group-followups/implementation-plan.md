# Implementation Plan: tell-group-followups

## Overview

이야기의 비용과 송신 격리, 동행 이동과 그룹 목록의 구조, 투명 표시의 용어를 고친다. Story는 넷이다. 이야기(1) → 그룹과 동행(2) → 용어(3) → 기준 문서(4). 각 Story를 혼자 커밋해도 빌드와 전체 테스트가 통과한다.

## Spec Reference

> Based on: `docs/topics/tell-group-followups/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #332, #403

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/tell-group-followups/`에 둔다.

```bash
git fetch origin
MB=$(git merge-base origin/develop HEAD)
S=packages/server/src
```

### P-B develop 병합

Story 경계마다 `git log --oneline HEAD..origin/develop`을 본다. 새 커밋이 있고 작업 트리가 깨끗할 때만 `git merge --no-commit origin/develop`으로 받아 충돌을 정리하고 커밋한다. 그 뒤 `MB`를 다시 재고 P-V를 다시 돌린다. rebase는 하지 않는다. 프로토콜 번호는 바꾸지 않는다.

### P-L 줄 수 상한

새 파일은 400줄 미만, 고친 파일은 800줄 이하다. `packages`의 파일에만 적용한다. 이미 800줄을 넘은 기준 문서는 나누지 않고 필요한 줄만 고친다.

### P-F 동결

의존성을 더하지 않는다. 아래 출력이 0줄이다.

```bash
git diff --name-only HEAD -- data packages/port legacy pnpm-lock.yaml packages/shared/src/protocol/version.ts
```

### P-T 기존 테스트

기존 테스트의 사례와 단언을 지우거나 바꾸지 않는다. 바꿔도 되는 것은 `tellTarget.test.ts`의 후보 정보를 함수로 넘기는 것, 옮긴 모듈의 import 경로, Story 3의 사례 이름 하나뿐이다.

### P-X 계획 밖 변경

P-T 밖의 단언이 깨지거나, 계획에 없는 제품 코드의 동작을 바꿔야 하거나, P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`가 모두 exit 0이다.

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

## Story List

### [x] Story 1: 이야기의 비용을 줄이고 송신을 격리한다

- **Type**: tdd
- **Goal**: 이름이 맞는 후보의 상태만 읽고, 송신 실패가 발신자에게 오류로 돌아가지 않는다(G1, G2, G3의 후보 함수).
- **Tasks**:
  - [x] T1.1 — Write failing tests for lazy flags and send isolation
    - 이름이 맞지 않는 접속자의 `resolveActorFlags` 호출이 없음을 본다. 송신이 던지는 경우는 이야기와 대답을 따로 본다.
  - [x] T1.2 — Evaluate the invisibility flag after the name match
    - `packages/server/src/chat/tellTarget.ts`의 `dmInvisible`을 함수로 바꾸고 `ws/handlers/tell.ts`를 맞춘다. 고르는 결과는 그대로다.
  - [x] T1.3 — Isolate the delivery
    - `tell.ts`의 `deliver`에서 상대에게 보내기와 `replyTo` 바꾸기만 `isolateCall`로 감싼다. 판정은 감싸지 않는다.
  - [x] T1.4 — Move the candidate helper to its own module
    - `ws/handlers/chatCandidates.ts`로 옮기고 `tell.ts`와 `ignore.ts`가 거기서 가져온다. 동작은 바꾸지 않는다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] T1.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [x] 이름이 맞지 않는 접속자와, 발신자가 `DM` 이상일 때의 후보에 대해 상태를 읽지 않는다는 단언이 있다
  - [x] 옛 구현을 테스트 안에 두고 임의의 후보, 질의, 계급에서 같은 대상을 고른다는 property 단언이 있다
  - [x] 이야기와 대답 각각에서 송신이 던지면 `chat:tellSent`가 돌아오고, 상대의 `replyTo`가 그대로이고, 로그가 한 번 남는다는 단언이 있다
  - [x] 그 로그에 이름과 본문이 없고 두 캐릭터 id가 있다는 단언이 있다
  - [x] 판정에서 난 예외는 그대로 던져진다는 단언이 있다
  - [x] `grep -n "from './tell.js'" packages/server/src/ws/handlers/ignore.ts` 출력 0줄(exit 1)
  - [x] `tell.test.ts`와 `ignore.test.ts`의 기존 단언이 바뀌지 않았다
  - [x] P-F·P-L·P-T 통과
- **Done**: 001d62a9ca6787cf92c8012b51bc47cab5372cb7
- **Commit**: `fix(server): 이야기의 상태 조회를 줄이고 송신 실패를 격리한다`
  ```
  Refs #332
  ```

### [x] Story 2: 그룹 목록과 동행 이동을 정리한다

- **Type**: tdd
- **Goal**: 함께 움직일 사람이 없으면 대장의 결과를 그대로 돌려주고, 그룹 목록은 한 번만 훑는다(G3).
- **Tasks**:
  - [x] T2.1 — Write failing tests for moves without companions
    - 따르는 사람이 모두 다른 방에 있는 경우, 모두 연결이 없는 경우, 이미 처리한 경우를 본다.
  - [x] T2.2 — Return the leader result when nobody can follow
    - `packages/server/src/ws/followMovement.ts`. 한 명이라도 있으면 지금 순서를 지키고, 차례가 온 사람마다 다시 확인하는 것도 그대로 둔다.
  - [x] T2.3 — Filter the group list with a set
    - `packages/server/src/ws/handlers/groupTalk.ts`의 `createGroupListHandler`. 순서는 `members`의 순서다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] T2.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [x] 함께 움직일 사람이 없는 세 경우마다 `sendToCharacter`를 부르지 않고 대장의 결과를 같은 참조로 돌려준다는 단언이 있다
  - [x] 함께 움직일 사람이 있을 때 대장의 이벤트가 먼저 나간다는 기존 단언이 그대로 통과한다
  - [x] 앞사람을 옮기는 사이 방이 바뀐 사람을 건너뛴다는 단언이 있다(없으면 회귀 확인용으로 더한다)
  - [x] 그룹 목록의 순서가 `members`의 순서라는 단언이 있다(없으면 회귀 확인용으로 더한다)
  - [x] `grep -n 'memberIds.includes' packages/server/src/ws/handlers/groupTalk.ts` 출력 0줄(exit 1)
  - [x] `followMovement.test.ts`, `followMovement.property.test.ts`, `groupTalk.list.test.ts`의 기존 단언이 바뀌지 않았다
  - [x] P-F·P-L·P-T 통과
- **Done**: 1b7fb5b3c9d4dd2f4d2b8b06a4a2086ea645c1c5
- **Commit**: `refactor(server): 함께 움직일 사람이 없으면 이동 응답을 그대로 돌려준다`
  ```
  Refs #403
  ```

### [x] Story 3: 투명 표시를 용어집대로 적는다

- **Type**: refactor
- **Goal**: `(*)`를 투명 표시로 부른다(G4).
- **Tasks**:
  - [x] T3.1 — Rename the mark in comments and the test title
    - `packages/shared/src/protocol/groupEvents.ts`, `packages/client/src/components/describeGroupEvent.ts`, `describeGroupEvent.test.ts`. 주석과 사례 이름만 바꾼다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `grep -rn '은신 표시' packages/shared/src packages/client/src packages/server/src` 출력 0줄(exit 1)
  - [x] `git diff HEAD`의 바뀐 줄이 주석과 사례 이름뿐이다
  - [x] P-F·P-L·P-T 통과
- **Done**: d1018edaca5b2f37847acaebbe7143f56cdbf12f
- **Commit**: `refactor(shared): 그룹 목록의 투명 표시를 용어집대로 적는다`
  ```
  Refs #403
  ```

### [ ] Story 4: 기준 문서

- **Type**: config
- **Goal**: 기준 문서가 구현과 맞는다.
- **Tasks**:
  - [ ] T4.1 — Update the chat references
    - `docs/specs/name-matching.md`의 이야기 대상 찾기에 상태를 이름 다음에 읽는다는 것을, `docs/specs/transport-protocol.md`의 `chat:tell`과 `chat:reply`에 송신 실패의 처리를 적는다. 스펙의 D1, D2를 옮긴다.
  - [ ] T4.2 — Update the group movement reference
    - `docs/specs/follow-group.md`의 「따르는 사람 이동」 2단계에 함께 움직일 사람이 없는 경우를 적는다.
- **Completion Criteria**:
  - [ ] P-V 다섯 명령이 모두 exit 0
  - [ ] `name-matching.md`에 상태를 읽는 때가, `transport-protocol.md`에 송신 실패 때의 응답과 `replyTo`의 처리가 있다
  - [ ] `follow-group.md`의 2단계가 다른 방에 있거나 연결이 없는 경우를 적는다
  - [ ] `git diff --name-only HEAD -- packages` 출력 0줄(exit 0)
  - [ ] P-F 통과
- **Commit**: `docs(specs): 이야기의 송신 실패와 동행 이동의 조건을 적는다`
  ```
  Refs #332
  Refs #403
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 상태를 늦게 읽다가 고르는 대상이 달라진다 | 옛 구현과 견주는 property 테스트를 둔다 |
| 격리가 판정 오류까지 숨긴다 | 보내기와 `replyTo`만 감싸고, 판정의 예외가 던져진다는 단언을 둔다 |
| 동행 이동의 이벤트 순서가 바뀐다 | 함께 움직일 사람이 있는 경로는 고치지 않고 기존 테스트를 그대로 둔다 |

## Overall Acceptance Criteria

- [ ] G1: 이름이 맞는 후보의 상태만 읽는다
- [ ] G2: 송신 실패가 발신자에게 오류로 돌아가지 않는다
- [ ] G3: 구조를 정리했고 받는 이벤트와 순서가 그대로다
- [ ] G4: 투명 표시를 용어집대로 적는다
