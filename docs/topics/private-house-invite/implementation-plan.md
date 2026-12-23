# Implementation Plan: private-house-invite

## Overview

집 번호와 초대 명단을 저장하고, 사유지 게이트와 접속 배치가 그것을 보게 하고, `초대` 명령과 `ops:house`를 만든다. Story는 여덟이다. 저장과 표(1) → 게이트(2) → 접속 재배치(3) → 와이어와 화면 표시(4) → 서버 명령(5) → 입력란(6) → 운영 명령(7) → 기준 문서(8). 각 Story를 혼자 커밋해도 빌드와 전체 테스트가 통과한다.

## Spec Reference

> Based on: `docs/topics/private-house-invite/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #37

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/private-house-invite/`에 둔다.

```bash
git fetch origin
MB=$(git merge-base origin/develop HEAD)
S=packages/server/src
```

### P-B develop 병합

Story 경계마다 `git log --oneline HEAD..origin/develop`을 본다. 새 커밋이 있고 작업 트리가 깨끗할 때만 `git merge --no-commit origin/develop`으로 받아 충돌을 정리하고 커밋한다. 그 뒤 `MB`를 다시 재고 P-V를 다시 돌린다. rebase는 하지 않는다. develop의 `PROTOCOL_VERSION`이 이 브랜치의 값 이상이면 develop 값 + 1로 다시 매긴다.

### P-L 줄 수 상한

새 파일은 400줄 미만, 고친 파일은 800줄 이하다. `packages/shared/src/protocol/commands.ts`는 이미 791줄이므로 스키마는 새 파일에 두고 등록 줄만 더한다.

### P-F 동결

의존성을 더하지 않는다. 운영 DB에 접속하지 않는다. 아래 출력이 0줄이다.

```bash
git diff --name-only HEAD -- data packages/port legacy pnpm-lock.yaml
```

### P-T 기존 테스트

기존 테스트의 사례를 지우지 않는다. 바꿔도 되는 것은 다음뿐이다.

- 필수 필드가 늘어 컴파일되지 않는 테스트 입력에 `houseId: 0`과 아무도 초대하지 않는 `isInvitedTo`를 더하는 것
- `PROTOCOL_VERSION`의 기대값, 명령과 이벤트의 전체 목록이나 개수를 세는 기대값

바꾼 파일과 까닭을 로컬 폴더의 `changed-assertions.md`에 적는다.

### P-X 계획 밖 변경

P-T 밖의 단언이 깨지거나, 계획에 없는 제품 코드의 동작을 바꿔야 하거나, P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`가 모두 exit 0이다.

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

## Story List

### [x] Story 1: 집 번호와 명단을 저장하고 메모리에 둔다

- **Type**: tdd
- **Goal**: 두 컬렉션의 저장소와, 게이트가 동기로 읽을 표가 있다(스펙 §3.1, §3.2).
- **Tasks**:
  - [x] T1.1 — Write failing tests for the house repository and directory
    - 저장소 테스트는 `familyRepository.test.ts`처럼 `mongoTestDb.testutil.ts`를 쓴다. 표는 가짜 시계와 가짜 읽기로 본다.
  - [x] T1.2 — Implement the house repository
    - `packages/server/src/repo/houseRepository.ts`. 번호는 1~127 정수, 명단은 1~10명으로 검증한다. 빈 명단을 저장하면 문서를 지운다.
  - [x] T1.3 — Implement the house directory
    - `packages/server/src/house/houseDirectory.ts`. 스펙 §3.2의 첫 읽기, 60초 주기, 오래된 결과 버리기, 끝나지 않은 읽기 거르기(5분)를 만든다. `houseIdOf(characterId)`, `isInvited(houseId, name)`, `invitesOf(houseId)`, 명단 교체를 둔다. 명단은 주기 읽기에 넣지 않는다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] T1.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [x] 번호 0, 128과 열한 명짜리 명단을 저장소가 거부한다는 단언이 있다
  - [x] 빈 명단을 저장하면 문서가 없어진다는 단언이 있다
  - [x] 한 번호를 두 캐릭터가 가질 수 있고, 한 캐릭터에 다시 주면 번호가 바뀐다는 단언이 있다
  - [x] 첫 읽기가 실패하면 시작이 실패하고, 주기 읽기가 실패하면 앞의 표가 남고 오류를 알린다는 단언이 있다
  - [x] 먼저 시작한 읽기가 나중에 끝나도 표를 되돌리지 않는다는 단언이 있다
  - [x] 끝나지 않은 읽기가 있으면 다음 주기를 거르고, 5분이 지나면 다시 읽는다는 단언이 있다
  - [x] 주기 읽기가 명단을 다시 읽지 않는다는 단언과, 멈춘 뒤에는 읽지 않는다는 단언이 있다
  - [x] `isInvited`가 영문 대소문자를 무시한다는 단언이 있다
  - [x] P-F·P-L·P-T 통과
- **Done**: fbdc14e5d6b8d9a593aca90093c5068fadd4b798
- **Commit**: `feat(server): 집 번호와 초대 명단을 저장한다`
  ```
  Refs #37
  ```

### [x] Story 2: 사유지 게이트가 번호와 명단을 본다

- **Type**: tdd
- **Goal**: 방향 이동과 `가`가 스펙 §3.3의 조건으로 사유지를 막는다(G2).
- **Tasks**:
  - [x] T2.1 — Write failing tests for the private room gate
    - 계급, 번호, 명단, `special` 0의 조합을 본다. 기준 월드의 사유지 107개 방을 모두 도는 회귀 테스트를 둔다.
  - [x] T2.2 — Complete the gate condition
    - `packages/server/src/world/moveGates.ts`의 `marriageGate`와 `MoveGateActor`, `tryMove.ts`의 `TryMoveActor`를 고친다. 게이트의 순서와 문구는 그대로 둔다. 상수 `UNMARRIED_MARRIAGE_ID`와 틀린 주석을 정리한다.
  - [x] T2.3 — Feed the gate from the house directory
    - `buildMoveActor`가 표에서 번호와 초대 여부를 얻는다. 표는 `liveWorldWiringBundle.ts`의 필드로 넘긴다. 표가 없는 조립은 번호 0과 빈 명단으로 본다.
  - [x] T2.4 — Load the directory at boot and stop it at shutdown
    - `packages/server/src/index.ts`에서 다른 저장소의 `init` 뒤, 앱을 만들기 전에 첫 읽기를 기다린다. 종료 절차의 첫 단계(`stopIntake`)에서 주기를 멈춘다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] T2.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [x] 거주자와 명단이 비었을 때 사유지 107개 방의 게이트 결과가 고치기 전과 같다는 단언이 있다
  - [x] 방향 이동과 `가` 각각에서 집주인과 초대받은 사람이 들어가고, 다른 사람은 원래 문구로 막힌다는 단언이 있다
  - [x] 번호를 받은 사람이 `special`이 0인 사유지에서 막힌다는 단언이 있다
  - [x] `DM`은 번호와 명단 없이 들어간다는 단언이 있다
  - [x] 게이트 순서 테스트(`goGates.order.test.ts`, `moveGates.test.ts`)의 순서 단언이 바뀌지 않았다
  - [x] `git diff --name-only HEAD -- packages/server/src/world/flee.ts packages/server/src/ws/handlers/infoLook.ts` 출력 0줄(exit 0)
  - [x] `index.ts`에서 첫 읽기가 앱 조립보다 앞에 있고 멈추기가 `stopIntake` 안에 있음을 보고에 적었다
  - [x] P-F·P-L·P-T 통과
- **Done**: 2472f853be84d77db35cd5a1f15e26f229820712
- **Commit**: `feat(server): 사유지 출입에 집 번호와 초대 명단을 본다`
  ```
  Refs #37
  ```

### [x] Story 3: 남의 집에서 시작하지 않는다

- **Type**: tdd
- **Goal**: 번호가 다른 사유지에 저장된 캐릭터가 새로 접속하면 시작 방에 선다(G4, 스펙 §3.5).
- **Tasks**:
  - [x] T3.1 — Write failing tests for relocation at entry
    - `liveCharacterEntry.house.test.ts`. 손님, DM, 집주인, 번호 0인 사유지, 유예 안의 재접속을 본다.
  - [x] T3.2 — Relocate during hydrate
    - `packages/server/src/world/liveCharacterEntry.ts`의 없는 방 교정 다음에 둔다. 번호 조회는 주입받는다. 옮기면 서버 로그를 남긴다. `place`는 고치지 않는다.
  - [x] T3.3 — Wire the lookup into the live entry
    - `packages/server/src/ws/liveEntryWiring.ts`에서 Story 2의 표를 잇는다. 표가 없는 조립은 번호 0으로 본다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] T3.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [x] 초대받은 손님과 `DM`도 시작 방으로 옮긴다는 단언이 있다
  - [x] 집주인과 번호 없는 사람이 `special` 0인 사유지에 있던 경우는 그대로라는 단언이 있다
  - [x] 이미 등록된 캐릭터의 재접속은 방을 바꾸지 않는다는 단언이 있다
  - [x] 옮긴 때만 서버 로그가 남는다는 단언이 있다
  - [x] `git diff HEAD -- packages/server/src/world/liveCharacterEntry.ts`에 `place` 함수의 변경이 없다
  - [x] 저장 전에 남은 변경(pending)의 방으로 판정한다는 단언이 있다
  - [x] P-F·P-L·P-T 통과
- **Done**: ab4d6993411a14e207dc251aa03299183be44f40
- **Commit**: `feat(server): 남의 집에서 접속하면 시작 방에서 시작한다`
  ```
  Refs #37
  ```

### [x] Story 4: 와이어와 화면 표시

- **Type**: tdd
- **Goal**: `house:invite`와 두 이벤트의 계약이 있고, 화면이 원본 문구로 그린다(스펙 §3.4).
- **Tasks**:
  - [x] T4.1 — Write failing tests for the wire and the texts
    - 문구마다 원본의 줄 번호를 단 표로 견준다(`marriageText.test.ts` 선례).
  - [x] T4.2 — Add the schemas and the text table
    - `packages/shared/src/protocol/`의 `houseCommands.ts`, `houseEvents.ts`, `houseText.ts`. `PROTOCOL_VERSION`을 하나 올리고 이력을 적는다.
  - [x] T4.3 — Render the events in the client
    - `describeHouseEvent.ts`를 만들어 `describeEvent.ts`에 잇는다. 분류는 `안내`, 전투 탭에는 넣지 않는다. 이벤트 표(`errorLifetime.ts`, `combatLogFilter.ts`, `logCategory.ts`, `streamChannel.ts`)에 더한다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] T4.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [x] 스펙 §3.4 표의 문구 아홉 줄이 모두 문구 표에 있고, 원본에 있는 여덟 줄은 글자 그대로라는 단언이 있다
  - [x] 40자를 넘는 `target`과 금지 문자가 든 이벤트 이름을 스키마가 거부한다는 단언이 있다
  - [x] 명단이 제목 줄 다음에 한 줄에 한 명씩 나온다는 단언이 있다
  - [x] 추가와 삭제 문구에 이름이 들어가지 않는다는 단언이 있다
  - [x] 두 이벤트의 분류가 `안내`이고 전투 탭에서 빠진다는 단언이 있다
  - [x] `PROTOCOL_VERSION`이 `origin/develop`의 값 + 1이다
  - [x] P-F·P-L·P-T 통과
- **Done**: 38048e6ade92437c5b4f523ac00abaee1dde3ef3
- **Commit**: `feat(shared): 초대 명령과 이벤트의 와이어를 더한다`
  ```
  Refs #37
  ```

### [x] Story 5: 서버의 `초대`

- **Type**: tdd
- **Goal**: `house:invite`가 스펙 §3.4의 순서로 판정하고 명단을 고친다(G3).
- **Tasks**:
  - [x] T5.1 — Write failing tests for the invite rules and handler
    - 판정은 순수 함수로 두고 표의 아홉 행을 순서까지 본다.
  - [x] T5.2 — Implement the rules and the handler
    - `packages/server/src/house/houseRules.ts`와 `packages/server/src/ws/handlers/houseInvite.ts`. 이름 검사는 이름 와이어 스키마와 같은 규칙이다. 이름을 싣는 명령만 번호별 레인(`createBankLane`)을 거치고, 레인 안에서 처음부터 다시 판정한다. 저장에 성공한 뒤 표를 바꾼다.
  - [x] T5.3 — Register the handler
    - `houseDeps.ts`, `houseRegistration.ts`를 두고 `commandRegistryDeps.ts`와 `router.ts`에 잇는다(`marriageDeps.ts` 선례). 표나 저장소가 없으면 등록하지 않는다.
  - [x] T5.4 — Write an integration test for the whole flow
    - 실제 저장소와 조립으로 번호 주기 → 들어가기 → 초대 → 손님 들어가기 → 빼기 → 막히기를 본다. 손님이 안에서 접속을 끊고 새로 접속하는 경우를 더한다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] T5.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [x] 앞 행과 뒤 행의 조건이 함께 맞을 때 앞 행으로 답한다는 단언이 이웃한 행마다 있다
  - [x] 남의 집에서 고쳐도 자기 번호의 명단만 바뀐다는 단언이 있다
  - [x] 영문 이름을 넣을 수 있고, 대소문자만 다른 이름으로 뺄 수 있고, 명단에는 넣은 글자가 그대로 남는다는 단언이 있다
  - [x] 없는 캐릭터의 이름도 넣을 수 있다는 단언이 있다
  - [x] 저장이 실패하면 `error{internal}`이 나가고 명단이 그대로라는 단언이 있다
  - [x] 같은 번호의 두 사람이 동시에 넣어도 둘 다 남고 열 명을 넘지 않는다는 단언이 있다
  - [x] 레인이 가득 차면 `rule_rejected`와 스펙 §3.4의 포트 문구로 거부하고, 명단 보기는 레인을 기다리지 않는다는 단언이 있다
  - [x] 저장을 기다리는 사이 세션이 끝나면 응답을 보내지 않고 명단은 바뀐다는 단언이 있다
  - [x] 초대받은 사람에게 아무것도 보내지 않는다는 단언이 있다
  - [x] 표가 없는 조립에서 `unknown_type`이라는 단언이 있다
  - [x] T5.4의 통합 테스트가 통과한다
  - [x] P-F·P-L·P-T 통과
- **Done**: 7ba571117e02e87d544782854f895ba5d69ff401
- **Commit**: `feat(server): 집주인이 초대 명단을 고친다`
  ```
  Refs #37
  ```

### [x] Story 6: 입력란의 `초대`

- **Type**: tdd
- **Goal**: `<이름> 초대`와 `초대`가 `house:invite`로 나간다(G3).
- **Tasks**:
  - [x] T6.1 — Write failing tests for the verb
    - 인자 수 0, 1, 2 이상과 40자를 넘는 이름을 본다. 임의의 줄에 대한 property 테스트를 둔다(`interpretMarriageCommand.property.test.ts` 선례).
  - [x] T6.2 — Interpret the verb
    - `packages/client/src/commandLine/interpretHouseCommand.ts`를 만들어 `interpretCommandLine.ts`의 `invite`에 잇는다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] T6.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [x] 인자가 하나일 때만 이름을 싣고, 없거나 둘 이상이면 빈 `target`이라는 단언이 있다
  - [x] 40자를 넘는 이름은 보내지 않고 스펙 표 5번의 문구로 거부한다는 단언이 있다
  - [x] 해석한 명령이 언제나 와이어 스키마를 통과한다는 property 단언이 있다
  - [x] P-F·P-L·P-T 통과
- **Done**: fbcb029f4ea780f26c3c7374ca968c66666b807f
- **Commit**: `feat(client): 입력란에서 초대를 받는다`
  ```
  Refs #37
  ```

### [x] Story 7: 운영 명령 `ops:house`

- **Type**: tdd
- **Goal**: 운영자가 번호를 주고, 거두고, 본다(G1, 스펙 §3.6).
- **Tasks**:
  - [x] T7.1 — Write failing tests for the command
    - `familyCli.testutil.ts`처럼 출력과 연결을 주입한다.
  - [x] T7.2 — Implement the command
    - `packages/server/src/ops/`의 `houseArgs.ts`, `houseCli.ts`, `houseMain.ts`. 연결, 종료 코드, 숨은 문자, 접속 문자열 거부는 `opsConnection.ts`와 `opsOutput.ts`를 쓴다. 번호는 월드 파일의 사유지 번호와 견준다. 명단 컬렉션은 읽기만 한다.
  - [x] T7.3 — Add the script entry
    - `packages/server/package.json`에 `ops:house`를 더하고 `packages/server/vitest.config.ts`의 커버리지 제외에 `houseMain.ts`를 더한다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] T7.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [x] `assign`과 `release`가 `--yes` 없이는 쓰지 않고 1로 끝난다는 단언이 있다
  - [x] 월드에 없는 번호와 0을 거부하고, 그때 DB에 연결하지 않는다는 단언이 있다
  - [x] 이름의 대소문자만 다르면 비슷한 이름을 알려 주고 거부한다는 단언이 있다
  - [x] 접속 문자열을 이름 자리에 넣으면 값을 찍지 않고 거부하며, 이름의 숨은 문자가 드러난다는 단언이 있다
  - [x] `assign`의 미리 보기에 방, 지금 거주자, 남은 명단이 나오고, 다른 번호를 가진 사람이면 바뀌는 번호가 나온다는 단언이 있다
  - [x] `list`가 번호 순서이고 삭제된 캐릭터를 `(삭제됨)`과 id로 적는다는 단언이 있다
  - [x] `show`가 방 번호와 이름, 거주자, 명단을 적는다는 단언이 있다
  - [x] 적용한 뒤 서버에 60초 안에 반영된다고 적는다는 단언이 있다
  - [x] DB 오류의 종료 코드가 2라는 단언이 있다
  - [x] CLI의 저장소 타입에 명단을 쓰는 메서드가 없다
  - [x] P-F·P-L·P-T 통과
- **Done**: 67179e2cac47f021be7b3b0e7e69907e814ac889
- **Commit**: `feat(server): 집 번호를 주는 운영 명령을 더한다`
  ```
  Refs #37
  ```

### [ ] Story 8: 기준 문서

- **Type**: config
- **Goal**: 기준 문서가 구현과 맞는다.
- **Tasks**:
  - [ ] T8.1 — Write the house reference
    - `docs/specs/private-house.md`에 저장, 표, 게이트, 명령, 접속 재배치, 운영 명령, 스펙의 D1~D8, 원본과 다른 점, 알려진 한계를 적는다.
  - [ ] T8.2 — Correct the references that say the feature is missing
    - `movement-rooms.md`(게이트 20과 결정), `family-guild.md`와 `marriage.md`의 범위 밖, `command-line-verbs.md`의 미이식 목록, `live-world-foundation.md`의 접속 배치를 고친다.
  - [ ] T8.3 — Update the shared references
    - `transport-protocol.md`에 번호와 명령, 이벤트를 한 줄씩, `persistence.md`에 두 컬렉션, `docs/glossary.md`에 집 번호·사유지·초대 명단을 더한다.
- **Completion Criteria**:
  - [ ] P-V 다섯 명령이 모두 exit 0
  - [ ] `docs/specs/private-house.md`가 있고 D1~D8이 모두 들어 있다
  - [ ] `grep -rn 'private-house-invite' docs/specs/family-guild.md` 출력 0줄(exit 1)
  - [ ] `grep -n '집 번호·초대 체계 없음' docs/specs/movement-rooms.md` 출력 0줄(exit 1)
  - [ ] `grep -n '`invite`(초대) |' docs/specs/command-line-verbs.md` 출력 0줄(exit 1)
  - [ ] `marriage.md`와 `live-world-foundation.md`가 새 문서를 가리킨다
  - [ ] `transport-protocol.md`, `persistence.md`, `docs/glossary.md`에 T8.3의 항목이 있다
  - [ ] `git diff --name-only HEAD -- packages` 출력 0줄(exit 0)
  - [ ] P-F 통과
- **Commit**: `docs(specs): 개인 집과 초대의 기준 문서를 적는다`
  ```
  Refs #37
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 병합만으로 지금의 출입이 바뀐다 | 기준 월드의 사유지 107개 방을 모두 도는 회귀 테스트를 둔다 |
| 표를 읽기 전에 접속을 받아 집주인을 시작 방으로 옮긴다 | 첫 읽기를 앱 조립 전에 기다리고, 실패하면 시작을 멈춘다 |
| 다른 브랜치가 프로토콜 번호를 먼저 올린다 | P-B에서 develop 값 + 1로 다시 매긴다 |

## Overall Acceptance Criteria

- [ ] G1: 운영자가 집 번호를 주고, 거두고, 본다
- [ ] G2: 사유지 출입이 번호와 명단을 따른다
- [ ] G3: 집주인이 명단을 보고 고친다
- [ ] G4: 남의 집에 저장된 캐릭터가 시작 방에서 시작한다
