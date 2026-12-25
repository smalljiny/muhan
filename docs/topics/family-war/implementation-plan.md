# Implementation Plan: family-war

## Overview

와이어와 표시(Story 1) → 전쟁 상태와 명령, 누구 목록(Story 2) → 공격과 죽음의 효과(Story 3) → 입력란(Story 4) 순서로 나눈다. 사용자가 전쟁을 걸 수 있는 것은 Story 4부터라, 효과가 없는 전쟁이 생기는 중간 상태가 없다. 기준 문서는 구현이 끝난 뒤 문서 단계에서 고친다.

## Spec Reference

> Based on: `docs/topics/family-war/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #37 (에픽의 일부라 닫지 않는다)

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/family-war/`에 둔다.

```bash
git fetch origin
MB=$(git merge-base origin/develop HEAD)
BASE_PV=$(git show "$MB:packages/shared/src/protocol/version.ts" | sed -nE 's/^export const PROTOCOL_VERSION = ([0-9]+)$/\1/p')
PV=$((BASE_PV + 1))
```

### P-B develop 병합

Story 경계마다 `git log --oneline HEAD..origin/develop`을 본다. 새 커밋이 있고 작업 트리가 깨끗할 때만 `git merge --no-commit origin/develop`으로 받아 충돌을 정리하고 커밋한다. 그 뒤 `MB`와 `PV`를 다시 재고 P-V를 다시 돌린다. 프로토콜 번호가 `PV`와 다르면 `version.ts`, `version.test.ts`, `index.test.ts`를 고친다. rebase는 하지 않는다.

### P-L 줄 수 상한

`packages`의 파일에만 적용한다. 새 파일은 400줄 미만, 고친 파일은 800줄 이하다. `packages/server/src/ws/assembleDeathSeams.ts`는 지금 794줄이다. 전쟁 판정은 새 파일의 함수로 두고 이 파일에는 부르는 줄만 더한다.

### P-F 동결

의존성을 더하지 않는다. 아래 출력이 0줄이다(exit 0).

```bash
git diff --name-only HEAD -- data packages/port legacy pnpm-lock.yaml packages/server/src/repo packages/server/src/ops packages/server/src/world/moveGates.ts packages/client/src/commandLine/oracleVerbTable.ts
```

`packages/server/src/combat/pvp.ts`는 주석만 고칠 수 있다. `checkWar`와 `checkPvpGate`의 코드는 바꾸지 않는다.

### P-T 기존 테스트에서 고쳐도 되는 곳

| 파일 | 고칠 것 | Story |
|---|---|---|
| `packages/shared/src/protocol/version.test.ts`, `index.test.ts` | 프로토콜 번호 | 1 |
| `packages/shared/src/protocol/familyText.test.ts` | `FIXED`, `FORMATTED`에 새 문구 | 1 |
| `packages/shared/src/protocol/familyCommands.test.ts`, `familyWire.test.ts` | 명령 목록에 `family:war`, 제목의 수 | 1 |
| `packages/server/src/ws/router.family.test.ts` | 명령 목록 끝에 `family:war` | 2 |
| `packages/client/src/App.unknownCommand.test.tsx`, `packages/client/src/commandLine/commandCorrections.test.ts`, `packages/client/src/components/describeSystemEvent.test.ts` | "아직 옮기지 않은 명령"의 예로 쓴 `선전포고`를 `*활성`으로 바꾼다. 같은 예가 이미 표에 있으면 그 행을 지운다 | 4 |

그 밖의 새 사례는 새 테스트 파일에 둔다.

### P-X 계획 밖 변경

P-T 밖의 단언이 깨지거나, P-F의 파일을 고쳐야 하거나, P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다. 컴파일만 깨지고 이 토픽의 새 필드 한 줄로 풀리는 테스트 도우미는 그 한 줄만 고치고 로컬 기록에 남긴다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`, `pnpm knip`이 모두 exit 0이다.

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

## Story List

### [x] Story 1: 선전포고의 와이어와 표시

- **Type**: tdd
- **Goal**: 스펙 §3.4의 명령, 공지 넷, 누구 목록의 `war`와 그 문구를 더한다.
- **Tasks**:
  - [x] T1.1 — Write failing tests for the war command, notices, and who field
    - 문구는 스펙 §3.2, §3.3, §3.4의 글과 글자 그대로 견준다.
  - [x] T1.2 — Add the war command, notices, who field, and texts
    - 서버의 `usesFamilyLane`은 명령 전수 분기라 `family:war`를 레인을 쓰지 않는 쪽에 더해야 컴파일된다.
  - [x] T1.3 — Show the four notices and the war line in the who list
  - [x] T1.4 — Raise the protocol version by one
- **Completion Criteria**:
  - [x] P-V 여섯 명령이 모두 exit 0
  - [x] T1.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [x] `family:war`가 빈 대상과 상한 길이의 대상을 받고 상한을 하나 넘거나 여분 키가 있으면 거부한다는 단언이 있다
  - [x] 공지 넷과 `war`가 금지 문자가 든 패거리 이름을 거부한다는 단언이 있다
  - [x] 공지 넷의 화면 글이 스펙의 문구와 같고, 패전 공지가 두 줄이라는 단언이 있다
  - [x] 누구 목록의 압축과 상세에서 `war`가 있으면 사람 수 다음 줄에 문구가 나오고 없으면 지금과 같다는 단언이 있다
  - [x] `PROTOCOL_VERSION`이 `PV`이고 `version.ts`에 이 토픽의 설명이 있다
  - [x] P-F·P-L·P-T 통과
- **Done**: 41cbdbb2c9e08a91baae9bc22934026e92419bbf
- **Commit**: `feat(shared): 선전포고 명령과 전쟁 공지의 와이어를 더한다`
  ```
  Refs #37
  ```

### [x] Story 2: 전쟁 상태와 선전포고 명령

- **Type**: tdd
- **Goal**: 스펙 §3.1과 §3.2의 상태와 명령을 넣고, 누구 목록에 전쟁 중인 두 패거리를 싣는다(G1, G5).
- **Tasks**:
  - [x] T2.1 — Write failing tests for the war state and the W1 to W11 decisions
  - [x] T2.2 — Add the in-memory war state to the family store
  - [x] T2.3 — Add the decision function and the command handler
    - 판정은 순수 함수로 두고, DB 읽기 뒤 두목의 접속 확인부터 상태 변경까지 `await`가 없게 한다.
  - [x] T2.4 — Put the war into the who result
- **Completion Criteria**:
  - [x] P-V 여섯 명령이 모두 exit 0
  - [x] T2.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [x] 스펙 §3.2 표의 W1~W11마다 단언이 있고, 앞 조건과 뒤 조건이 함께 맞을 때 앞의 결과가 나온다는 단언이 있다
  - [x] property 테스트: 임의의 선전포고 순서에서 상태와 결과가 원본의 `call_war`를 옮긴 참조 모형과 같다
  - [x] 한쪽 패거리가 해체되거나 같은 번호로 다시 만들어지면(`createdAt`이 다름) 선포와 전쟁이 모두 없음이 된다는 단언이 있다
  - [x] 영문 대문자가 든 패거리를 소문자로 대도 찾고, 정확히 같은 이름이 먼저라는 단언이 있다
  - [x] 선포는 잡담듣기를 끈 사람도 받고, 취소와 수락은 받지 않되 친 본인은 한 번 받는다는 단언이 있다
  - [x] DB를 읽는 사이 행위자가 나가면 상태도 공지도 바뀌지 않는다는 단언이 있다
  - [x] 누구 결과가 전쟁 중에만 `war`를 싣고, 받아들인 패거리가 `first`라는 단언이 있다
  - [x] P-F·P-L·P-T 통과
- **Done**: 86d0c24fdd7737bcfff3e80653f32631da57f954
- **Commit**: `feat(server): 두목이 선전포고를 걸고 거두고 받아들인다`
  ```
  Refs #37
  ```

### [x] Story 3: 전쟁 중의 공격, 죽음, 패전

- **Type**: tdd
- **Goal**: 스펙 §3.3의 세 효과를 넣는다(G2, G3, G4).
- **Tasks**:
  - [x] T3.1 — Write failing tests for attacks, deaths, and defeat during a war
  - [x] T3.2 — Pass the current war to the three attack checks
    - 근접 공격, 근접 기술, 주문의 PvP 판정이 같은 상태를 읽는다. 물건으로 쓰는 공격 주문은 주문 판정을 함께 쓴다.
  - [x] T3.3 — Skip proficiency and equipment loss between warring families
  - [x] T3.4 — End the war and announce defeat when a warring boss dies
    - `notifyPlayerDeath`와 전투 라운드 통지기가 새 파일의 같은 함수를 죽음 공지 바로 뒤에 격리해 부른다.
- **Completion Criteria**:
  - [x] P-V 여섯 명령이 모두 exit 0
  - [x] T3.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [x] 선한 두 패거리원이 전쟁 전에는 거부되고 전쟁 중에는 허용된다는 단언이 근접 공격, 근접 기술, 공격 주문, 물건으로 쓰는 공격 주문마다 있다
  - [x] 전쟁 중에도 안전지대와 주문의 레벨 보호가 그대로 거부하고, 선포만 있을 때와 제삼의 패거리에는 지금 규칙이 적용된다는 단언이 있다
  - [x] 전쟁 상대에게 죽으면 숙련과 장비가 그대로이고 경험치, 회복, 부활 방, 죽음 공지는 지금의 PvP 사망과 같다는 단언이 있다
  - [x] 전쟁 중이어도 몬스터나 독에 죽거나 제삼의 패거리원에게 죽으면 지금처럼 잃는다는 단언이 있다
  - [x] 두목이 사람, 몬스터(전투 라운드), 독, 대련장에서 죽는 네 경우에 전쟁이 끝나고, 죽음 공지가 있으면 그 바로 뒤에 패전 공지가 모두에게 간다는 단언이 있다
  - [x] 두목이 아닌 사람의 죽음과 선포만 있을 때 두목의 죽음은 상태를 바꾸지 않는다는 단언이 있다
  - [x] 패전 단계가 던져도 뒤의 통지가 나간다는 단언이 있다
  - [x] 실제 조립을 거친 통합 테스트 하나가 선포 → 수락 → 공격 → 두목 사망 → 종전 → 다시 선악 거부를 잇는다
  - [x] P-F·P-L·P-T 통과
- **Done**: df37bda917b3608ddc855f3b83b98f6e81d762c2
- **Commit**: `feat(server): 전쟁 중인 두 패거리의 공격과 죽음에 전쟁 규칙을 적용한다`
  ```
  Refs #37
  ```

### [ ] Story 4: 입력란에서 선전포고를 보낸다

- **Type**: tdd
- **Goal**: `<패거리> 선전포고`를 `family:war`로 푼다(G1).
- **Tasks**:
  - [ ] T4.1 — Write failing tests for the war verb
  - [ ] T4.2 — Interpret the war verb in the family module
  - [ ] T4.3 — Replace the unported example in existing tests
- **Completion Criteria**:
  - [ ] P-V 여섯 명령이 모두 exit 0
  - [ ] T4.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [ ] 인자가 없거나 둘 이상이면 빈 대상을, 하나면 그 낱말을 보낸다는 단언이 있다
  - [ ] 이름 상한을 넘는 대상은 보내지 않고 `그런 패거리는 없습니다.`로 답한다는 단언이 있다
  - [ ] P-T의 세 테스트 파일이 `*활성`을 예로 쓰거나 겹치는 행을 지웠고, 남은 단언은 그대로다
  - [ ] P-F·P-L·P-T 통과
- **Commit**: `feat(client): 입력란에서 선전포고를 보낸다`
  ```
  Refs #37
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 두목이 전쟁 상대에게 죽을 때 전쟁이 먼저 끝나 장비를 잃는다 | 장비와 숙련은 사망 seam에서, 종전은 그 뒤의 통지에서 한다. 이 순서를 Story 3의 통합 테스트가 본다 |
| 한 자리라도 전쟁을 넘기지 않아 공격의 종류마다 규칙이 다르다 | `checkWar(` 호출을 모두 찾아 인자 셋을 넘기는지 보고, 공격의 종류마다 단언을 둔다 |
| 조립에서 상태가 이어지지 않아 조용히 전쟁이 없는 것으로 본다 | 실제 조립을 거친 통합 테스트를 둔다 |

## Overall Acceptance Criteria

- [ ] G1: 두목이 전쟁을 걸고, 거두고, 받아들일 수 있다
- [ ] G2: 전쟁 중인 두 패거리원의 공격에 선악 검사가 없다
- [ ] G3: 전쟁 상대에게 죽으면 숙련과 장비를 잃지 않는다
- [ ] G4: 전쟁 중인 두목이 죽으면 전쟁이 끝나고 모두에게 알린다
- [ ] G5: 누구 목록에 전쟁 중인 두 패거리가 나온다
