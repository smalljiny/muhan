# Implementation Plan: lane-handler-shared-steps

## Overview

레인에 넣는 단계를 모으고(Story 1), 저장소 단계를 마치는 단계를 모은다(Story 2). 문구 두 줄은 Story 1에서 고친다. 그 밖의 기준 문서는 구현이 끝난 뒤 문서 단계에서 고친다.

## Spec Reference

> Based on: `docs/topics/lane-handler-shared-steps/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #404 (partial)

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/lane-handler-shared-steps/`에 둔다.

```bash
git fetch origin
MB=$(git merge-base origin/develop HEAD)
```

### P-B develop 병합

Story 경계마다 `git log --oneline HEAD..origin/develop`을 본다. 새 커밋이 있고 작업 트리가 깨끗할 때만 `git merge --no-commit origin/develop`으로 받아 충돌을 정리하고 커밋한다. 그 뒤 `MB`를 다시 재고 P-V를 다시 돌린다. rebase는 하지 않는다.

### P-L 줄 수 상한

새 파일은 400줄 미만, 고친 파일은 800줄 이하다. `packages`의 파일에만 적용한다.

### P-F 동결

`packages/shared`, `packages/client`, 의존성을 바꾸지 않는다. 아래 출력이 0줄이다(파이프 끝의 `grep`이 exit 1).

```bash
git diff --name-only "$MB" | grep -E '^packages/(shared|client|port)/|package\.json$|pnpm-lock\.yaml$'
```

### P-T 바꿀 파일

`handlers`는 `packages/server/src/ws/handlers`다.

- Story 1: 새 파일 `handlers/laneSteps.ts`와 `handlers/laneSteps.test.ts`, `handlers`의 `mail.ts`, `board.ts`, `bankCommand.ts`, `vote.ts`, `finger.ts`, `memo.ts`, `houseInvite.ts`, `marriageDivorce.ts`, `familyCommand.ts`, 그리고 `packages/server/src/ws/liveWorldWiringBundle.ts`(주석만), `docs/specs/combat.md`
- Story 2: `handlers/laneSteps.ts`와 `handlers/laneSteps.test.ts`, `handlers`의 `mail.ts`, `board.ts`, `vote.ts`, `finger.ts`, `memo.ts`, `familyCommand.ts`

기존 테스트 파일은 바꾸지 않는다.

### P-X 계획 밖 변경

P-T 밖의 단언이 깨지거나, 계획에 없는 제품 코드의 동작을 바꿔야 하거나, P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`, `pnpm knip`이 모두 exit 0이다.

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

## Story List

### [x] Story 1: 레인에 넣는 단계를 모은다

- **Type**: tdd
- **Goal**: 스펙 §3.1의 `submitOrReject`를 만들어 아홉 핸들러가 쓰게 하고(G1, G2), §3.3의 문구를 고친다(G3).
- **Tasks**:
  - [x] T1.1 — Write failing tests for submitting to a lane or rejecting when it is full
  - [x] T1.2 — Add the shared submit step
  - [x] T1.3 — Use the shared submit step in the nine handlers
  - [x] T1.4 — Correct the two texts about binding and health pulse wiring
- **Completion Criteria**:
  - [x] P-V 여섯 명령이 모두 exit 0
  - [x] T1.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [x] 빈 레인에서 `undefined`를 돌려주고 작업이 도는 것, 가득 찼을 때만 `busy`를 한 번 불러 그 이벤트를 돌려주는 것, 다른 오류를 그대로 던지는 것, 캐릭터 id가 아닌 키의 단언이 `laneSteps.test.ts`에 있다
  - [x] `grep -rl 'instanceof BankLaneFullError' packages/server/src/ws --include='*.ts' --exclude='*.test.ts'`의 출력이 `laneSteps.ts`와 `familyCommand.ts` 둘이다(exit 0). `familyCommand.ts`에는 패거리 레인의 처리 하나만 남는다
  - [x] 아홉 핸들러가 가득 찼을 때 답하는 이벤트와, 넣었을 때 돌려주는 값(`undefined` 또는 빈 배열)이 고치기 전과 같다는 대조표가 로컬 폴더에 있다
  - [x] `liveWorldWiringBundle.ts`의 diff는 주석뿐이고, 한 번만 바인딩하는 계약의 위치가 `world/lateBinding.ts`다
  - [x] `docs/specs/combat.md`의 health-pulse 라이브 연결이 `ws/tickHandlerWiring.ts`와 `world/registerWorldSlots.ts`를 적는다
  - [x] `git diff --name-only "$MB" -- 'packages/server/src/*.test.ts' 'packages/server/src/*.testutil.ts'`의 출력이 `laneSteps.test.ts` 하나다
  - [x] P-F·P-L·P-T 통과
- **Done**: 68bd0136702461a1f1c76c68a5866dca71a56d71
- **Commit**: `refactor(server): 레인에 넣고 바쁘면 거절하는 단계를 모은다`
  ```
  지연 바인딩의 계약과 health-pulse 조립의 위치를 적은 문구를 함께 바로잡는다

  Refs #404
  ```

### [ ] Story 2: 저장소 단계를 마치는 단계를 모은다

- **Type**: tdd
- **Goal**: 스펙 §3.1의 `settleToSelf`를 만들어 여섯 핸들러가 쓰게 한다(G1, G2).
- **Tasks**:
  - [ ] T2.1 — Write failing tests for settling a store step to the actor
  - [ ] T2.2 — Add the shared settle step
  - [ ] T2.3 — Use the shared settle step in the six handlers
- **Completion Criteria**:
  - [ ] P-V 여섯 명령이 모두 exit 0
  - [ ] T2.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [ ] `laneSteps.test.ts`에 결과를 보내는 것, `undefined`면 보내지 않는 것, `run`의 동기 예외와 거부를 각각 한 번 기록하고 오류 이벤트를 보내는 것, 로거가 던져도 오류 이벤트가 나가는 것, 보내기가 던진 것이 그대로 나가고 저장소 오류로 기록되지 않는 것의 단언이 있다
  - [ ] 기록하는 필드가 `err`, `characterId`, `type`뿐이라는 단언이 있다
  - [ ] 여섯 핸들러의 로그 문구와 오류 이벤트가 고치기 전과 글자까지 같다는 대조표가 로컬 폴더에 있다
  - [ ] 여섯 핸들러에서 라이브를 확인하는 자리와 차례가 온 뒤 다시 판정하는 순서가 그대로다
  - [ ] `git diff --name-only "$MB" -- 'packages/server/src/*.test.ts' 'packages/server/src/*.testutil.ts'`의 출력이 `laneSteps.test.ts` 하나다
  - [ ] P-F·P-L·P-T 통과
- **Commit**: `refactor(server): 저장소 단계의 결과와 오류를 답하는 단계를 모은다`
  ```
  Refs #404
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 보내기의 오류까지 저장소 오류로 잡아 답이 두 번 나간다 | 보내기를 잡는 범위 밖에 두고 단언으로 지킨다 |
| 기록에 명령의 내용이 들어간다 | 명령 전체를 받지 않고, 기록하는 필드를 단언한다 |

## Overall Acceptance Criteria

- [ ] G1: 아홉 핸들러가 넣기를, 여섯 핸들러가 마치기를 공통 함수로 한다
- [ ] G2: 기존 테스트를 고치지 않고 모든 검증이 통과한다
- [ ] G3: 두 문구가 코드와 맞는다
