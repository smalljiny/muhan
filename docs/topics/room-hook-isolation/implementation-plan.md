# Implementation Plan: room-hook-isolation

## Overview

방에 들어가고 나올 때 부르는 월드 훅이 던져도 이동과 접속이 끝까지 되게 한다. Story는 둘이다. 훅 격리와 낡은 문구(1) → 기준 문서(2). 각 Story를 혼자 커밋해도 빌드와 전체 테스트가 통과한다.

## Spec Reference

> Based on: `docs/topics/room-hook-isolation/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #415. 이 토픽으로 세 항목이 모두 끝난다

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/room-hook-isolation/`에 둔다.

```bash
git fetch origin
MB=$(git merge-base origin/develop HEAD)
S=packages/server/src
```

### P-B develop 병합

Story 경계마다 `git log --oneline HEAD..origin/develop`을 본다. 새 커밋이 있고 작업 트리가 깨끗할 때만 `git merge --no-commit origin/develop`으로 받아 충돌을 정리하고 커밋한다. 그 뒤 `MB`를 다시 재고 P-V를 다시 돌린다. rebase는 하지 않는다. 프로토콜 번호는 바꾸지 않는다.

### P-L 줄 수 상한

새 코드·테스트 파일은 400줄 미만, 고친 파일은 800줄 이하다.

### P-F 동결

각 Story 커밋 전 아래가 exit 0이다.

```bash
git diff --exit-code "$MB" -- packages/shared packages/client data "$S/world" "$S/ops" "$S/family" "$S/ws/isolate.ts" "$S/ws/assembleDeathSeams.ts" "$S/ws/relocateByTeleport.ts" "$S/ws/handlers/recall.ts" "$S/ws/handlers/flee.ts" "$S/ws/handlers/move.ts" "$S/ws/handlers/itemUseSpecialPotion.ts"
```

### P-T 기존 테스트

기존 테스트의 단언은 고치거나 지우지 않는다. 예외는 `talk.ts`의 바뀐 로그 문구를 단언하는 줄이 있을 때 그 줄뿐이다.

### P-X 계획 밖 변경

기존 단언이 깨지거나, P-F 파일을 고쳐야 하거나, P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`가 모두 exit 0이다.

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

## Story List

### [x] Story 1: 방 훅이 던져도 이동과 접속을 끝낸다

- **Type**: tdd
- **Goal**: 훅의 오류가 점유, `currentRoom`, 저장 표시를 어긋나게 하지 않는다(G1~G5, 스펙 §3).
- **Tasks**:
  - [x] T1.1 — Write failing tests for the isolated room hooks
    - 새 파일 `$S/ws/isolatedRoomHooks.test.ts`: 던지지 않으면 같은 인자로 한 번 부르고 로그가 없다. 던지면 삼키고 훅 이름, 방 번호, 캐릭터 id가 든 오류 로그가 한 건이다. 로그가 던져도 던지지 않는다.
  - [x] T1.2 — Write failing tests for every kind of move with a throwing hook
    - 새 파일 `$S/ws/roomHookFailure.integration.test.ts`: 실제 라이브 월드 조립에 던지는 훅을 넣는다. 걷기, 들어가기, 도망, 귀환, 축지법, 초인의 돌마다 `onRoomLeft`가 던질 때와 `onRoomEntered`가 던질 때를 본다. 점유는 도착 방에만 있고, `currentRoom`과 저장 표시된 문서가 도착 방이며, 본인이 도착 방 `world:room`을 받고, 오류 로그가 한 건이다. 자동 도주와 대화 축지법은 같은 함수를 거치므로 한 사례씩 둔다.
    - 접속할 때 `onRoomEntered`가 던져도 접속되고, 나갈 때 `onRoomLeft`가 던져도 점유와 라이브 엔트리가 없다.
    - 훅이 던지지 않을 때 방송, 점유 변경, 훅의 순서가 전과 같다. 이 사례는 회귀 확인용이다.
  - [x] T1.3 — Wrap the hooks once in the live world wiring
    - 새 파일 `$S/ws/isolatedRoomHooks.ts`. `$S/ws/liveWorldWiring.ts`가 묶음의 두 훅을 한 번 감싸 `tryMoveDeps`와 접속 코어에 넣는다. 접속 코어를 만드는 `$S/ws/liveEntryWiring.ts`의 `assembleLiveEntry`는 지금 묶음에서 훅을 직접 읽으므로, 감싼 훅을 두 번째 인자(`parts`)로 받게 바꾼다. 사망 처리는 스스로 격리하므로 받은 훅을 그대로 넘긴다.
  - [x] T1.4 — Correct the outdated comments and log text
    - `$S/ws/castGates.ts`의 지원 주문 수와 같은 줄의 "남은 미연결" 목록(지금 연결되지 않은 주문을 코드에서 확인해 적는다), `$S/ws/handlers/talk.ts`의 `afterResponse` 설명과 주석과 송신 실패 로그 문구(스펙 §3.3).
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `pnpm --filter server exec vitest run src/ws/isolatedRoomHooks.test.ts src/ws/roomHookFailure.integration.test.ts` exit 0
  - [x] 새 테스트가 고치기 전 코드에서 실패한 기록이 로컬 폴더에 있다. 회귀 확인용 사례는 구분해 적었다
  - [x] `grep -n '회복·치유 8종)' packages/server/src/ws/castGates.ts` 출력 0줄(exit 1)
  - [x] `grep -n '대화 주문 처치 응답 송신 실패' packages/server/src/ws/handlers/talk.ts` 출력 0줄(exit 1)
  - [x] P-F·P-L 통과
- **Done**: ecc817533cab2729afe49b3f6e70ac7d72dec582
- **Commit**: `fix(server): 방 훅이 던져도 이동한 위치를 맞춘다`
  ```
  방 활성화나 리스폰이 던지면 점유는 옮겨졌는데 저장되는 위치는 출발 방에 남았다.
  접속과 해제에도 같은 훅을 넣는다. 지원 주문 수와 대화 응답 뒤 처리의 낡은 문구도
  고친다.

  Refs #415
  ```

### [ ] Story 2: 기준 문서

- **Type**: config
- **Goal**: 기준 문서가 훅의 격리와 남는 한계를 적는다.
- **Tasks**:
  - [ ] T2.1 — Update the reference documents
    - `docs/specs/movement-rooms.md`: 재배치 절에 훅 격리와, 던진 훅이 맡은 일이 다음 입장까지 빠질 수 있다는 한계를 적는다.
    - `docs/specs/live-world-foundation.md`: 접속과 해제에도 같은 훅을 쓴다고 적는다.
- **Completion Criteria**:
  - [ ] P-V 다섯 명령이 모두 exit 0
  - [ ] `git diff --name-only HEAD -- docs/specs` 출력에 위 두 파일이 있다(커밋 직전 기준)
  - [ ] `git diff --name-only HEAD -- packages data` 출력 0줄(exit 0)
- **Commit**: `docs(specs): 방 훅의 오류를 격리하는 규칙을 문서에 더한다`
  ```
  훅이 던져도 이동과 접속이 끝나는 것과 그때 빠질 수 있는 일을 적는다.

  Refs #415
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 훅의 오류가 로그에만 남아 눈에 띄지 않는다 | 오류 수준으로 남기고 방 번호와 캐릭터 id를 싣는다(G3) |
| 감싼 훅을 받지 않는 이동 경로가 남는다 | T1.2가 모든 이동을 실제 조립으로 돌린다 |
| 접속 실패로 처리되던 오류가 접속 성공으로 바뀐다 | 스펙 D3이 정한 동작이다. T1.2가 고정한다 |

## Overall Acceptance Criteria

- [ ] G1: 훅이 던져도 모든 이동이 도착 방으로 끝난다
- [ ] G2: 훅이 던져도 접속과 해제가 끝난다
- [ ] G3: 던진 훅마다 어디서 누구에게 났는지 로그가 남는다
- [ ] G4: 훅이 던지지 않으면 순서와 동작이 전과 같다
- [ ] G5: 낡은 주석과 로그 문구가 지금 코드와 맞는다
