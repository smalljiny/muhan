# Implementation Plan: movement-command-extensions

## Overview

에픽 #206 "명령 어휘 이식"의 이동 확장 줄에 있는 세 명령 `귀환`(`귀`)·`경계`·`눌러`(`밀어`)를 라이브 세션에 연결한다. 먼저 경계 상태의 도메인(방 노드 `trap` 적재, 캐릭터 문서 `trapPrepare`, 순수 판정)과 와이어 계약(명령 3개·이벤트 4개, `PROTOCOL_VERSION` 올림, 클라이언트 표시 표)을 깔고, 이어서 서버 핸들러를 귀환 → 경계 → 이동·도망 도착 해제 → 눌러 순서로 붙인 뒤, 클라이언트 입력 해석과 기준 문서를 마무리한다. 함정 발동·조합 자물쇠·패거리 귀환·그룹 게이트는 만들지 않는다(스펙 §5).

### 계획 전체에 걸친 규칙

- **프로토콜 번호 재번호 규칙(D11)**: `PROTOCOL_VERSION`은 **구현 시점 develop의 현재값 + 1**이다. 계획 작성 시점 develop은 43이고 #310(PR #318)이 44로 병합될 예정이라 45를 예상한다. 이 토픽 worktree는 #310 병합 뒤에 만든다. Story 2에서 `packages/shared/src/protocol/version.ts`의 develop 값을 읽어 +1로 정하고, 이 값을 아래에서 `<V>`로 부른다(완료 기준의 `<V>`는 그 숫자로 바꿔 실행한다). PR 전에 develop이 또 올라가 있으면 develop을 병합한 뒤 `<V>`를 develop+1로 고친다 — 고칠 곳: `shared/src/protocol/version.ts`·`version.test.ts`·`index.test.ts`, 새 shared 스키마 테스트의 버전 단언, `docs/specs/transport-protocol.md` 버전 절.
- **바꾸지 않는 파일(D12, §3.8)**: `packages/server/src/ws/liveWorldWiring.ts`·`packages/server/src/ws/fsm/sessionFsm.ts`는 병렬 토픽 server-module-size-split이 나누므로 손대지 않는다. 그 밖에 `world/tryMove.ts`·`world/presence.ts`·`ws/presenceBroadcaster.ts`·`world/moveGates.ts`·`ws/hideCooldowns.ts`·`magic/instantEffects.ts`, `legacy/muhan`·`data/world`·`packages/port`도 바꾸지 않는다. 모든 Story 완료 기준에 diff 가드를 둔다. 스펙 §3.10의 `wc -l == 767` 가드는 #310·server-module-size-split 병합으로 기준 줄 수가 바뀔 수 있어, 기준점(merge-base) 대비 diff가 비어 있는지로 바꿔 검사한다.
- **포맷**: 기존 파일에 prettier를 파일 전체로 적용하지 않는다. 바꾼 줄만 포맷한다. 각 Story 완료 기준의 "공백만 바뀐 줄 없음" 검사가 이를 확인한다(새 파일은 전체 포맷해도 된다).
- **테스트 실행 형식**: 단일 파일은 `pnpm --filter <server|shared|client> exec vitest run <패키지 기준 경로>`로 실행한다. grep은 경로를 한정하고 `-E`를 쓴다.

## Spec Reference
> Based on: `docs/topics/movement-command-extensions/spec.md` (develop 9b3e9342)

## Story List

### [x] Story 1: 방 함정 번호 적재와 경계 상태 도메인
- **Type**: tdd
- **Goal**: 방 노드에 `trap`을 싣고, 캐릭터 문서에 영속 필드 `trapPrepare`를 더하며, 경계 판정·해제 규칙을 순수 함수로 만든다(G2 기반, D7·D8·D9·D16).
- **Tasks**:
  - [x] T1.1 — Add optional `trap` to shared `RoomNode` and load it from rooms.json
    - `packages/shared/src/worldGraph.ts` `RoomNode`에 `trap?: number`(JSDoc: 원본 `room.trap`, 로더가 항상 채움, 리터럴 픽스처 호환을 위한 선택 필드 — `lolevel` 선례).
    - `packages/server/src/world/worldGraph.ts` `RawRoom`에 `trap?: number`, `toRoomNode`에서 `trap: raw.trap ?? 0`.
    - `world/worldGraph.test.ts`에 실데이터 단언: 3601 → 49, 1001 → 0, `trap` 값이 0이 아닌 방이 32곳.
  - [x] T1.2 — Add `trapPrepare` optional nullable field to the character schema
    - `packages/shared/src/schema/character.ts`: `trapPrepare: z.strictObject({ active: z.boolean(), readyAt: z.int().min(0) }).nullable().optional()`(`upDmg` 근처, 주석에 "끄기는 `active: false` 대입, 키 부재·null = 꺼짐·대기 없음, hidden D2·D3 선례"). `schemaVersion`은 올리지 않는다.
    - shared 스키마 테스트에 수락(키 부재·null·정상 객체)과 거부(음수 `readyAt`·여분 키) 케이스를 더한다.
  - [x] T1.3 — Create pure prepare rules in `world/trapPrepare.ts`
    - `PREPARE_MESSAGES`(`already: '당신은 이미 함정들을 주의하고 있습니다.'`).
    - `judgePrepare(trapPrepare, now)` → `{ kind: 'ok' } | { kind: 'already' } | { kind: 'wait', seconds: readyAt - now }`. 순서는 이미 경계 → 대기. world 계층은 ws를 import하지 않으므로 대기 문구(`pleaseWaitMessage`)는 Story 4 핸들러가 만든다.
    - `prepareInterval(classId)` — DM 0, 그 밖 15(기존 직업 상수 사용).
    - `nextTrapPrepare({ now, classId, blind })` → `{ active: !blind, readyAt: now + prepareInterval(classId) }`.
    - `clearsPrepareOnArrival(trap)` — `trap === 0 || (trap >= 1 && trap <= 7)`.
  - [x] T1.4 — Create immutable helpers in `character/trapPrepare.ts`
    - `isPrepareActive(character)`, `setTrapPrepare(character, value)`, `clearPrepareOnArrival(character, room)` — `trapPrepare?.active`이고 `clearsPrepareOnArrival(room.trap ?? 0)`이면 `{ ...character, trapPrepare: { ...trapPrepare, active: false } }`, 아니면 **같은 참조**를 돌려준다(호출자가 참조 비교로 등록 여부를 정한다).
  - [x] T1.5 — Shift `trapPrepare.readyAt` in timerShift and copy it in markCharacterDirty
    - `character/timerShift.ts`: `upDmg` 블록 선례대로 `trapPrepare != null`일 때만 `readyAt`을 `shiftUntil`로 민다. 키 부재면 만들지 않고 null은 그대로 둔다.
    - `world/markCharacterDirty.ts`: `trapPrepare` 객체를 1단 복사(`upDmg` 선례)해 스냅샷이 라이브 객체와 별칭을 갖지 않게 한다.
  - [x] T1.6 — Add a property test for prepare state invariants
    - fast-check(`docs/specs/property-testing.md` 규약): 무작위 `trapPrepare`(부재·null·객체)·`now`·class·실명 여부·`trap`(0~60)에서 (a) `nextTrapPrepare` 결과는 `readyAt >= now`이고 실명이면 `active === false`, (b) `clearPrepareOnArrival`은 `readyAt`을 바꾸지 않고 `active`를 거짓→참으로 바꾸지 않는다.
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/world/trapPrepare.test.ts src/character/trapPrepare.test.ts src/character/timerShift.test.ts src/world/markCharacterDirty.test.ts src/world/worldGraph.test.ts` 통과. 다음 케이스를 포함한다: 이미 경계면 대기 중이어도 `already`가 먼저, `now == readyAt`이면 `ok`, `now < readyAt`이면 `wait`(남은 1초 케이스 포함), DM 간격 0·그 밖 15, `clearsPrepareOnArrival` 0·1·5·7 참, 8·49 거짓, 키 부재·`null` 보존, `readyAt` 이동, 스냅샷과 라이브 `trapPrepare` 객체가 서로 다른 참조, 3601 trap 49·1001 trap 0·비0 방 32곳.
  - [x] property 테스트 `pnpm --filter server exec vitest run src/character/trapPrepare.property.test.ts`가 위 (a)(b)를 단언하고 통과한다.
  - [x] `pnpm --filter shared test`·`pnpm --filter server test`·`pnpm -r type-check`·`pnpm -r lint` 통과(기존 테스트 회귀 없음).
  - [x] `grep -nE 'PPREPA' packages/server/src/character/flags.ts packages/server/src/character/personalityFlags.ts`가 출력 없이 exit 1(D9 — 합성에 넣지 않음).
  - [x] `git diff --name-only "$(git merge-base origin/develop HEAD)" -- packages/server/src/ws/liveWorldWiring.ts packages/server/src/ws/fsm/sessionFsm.ts` 출력이 비어 있다.
  - [x] `git diff --name-only "$(git merge-base origin/develop HEAD)" -- legacy/muhan data/world packages/port packages/server/src/world/tryMove.ts packages/server/src/world/presence.ts packages/server/src/world/moveGates.ts packages/server/src/ws/presenceBroadcaster.ts packages/server/src/ws/hideCooldowns.ts packages/server/src/magic/instantEffects.ts` 출력이 비어 있다.
  - [x] 공백만 바뀐 줄 없음: 커밋 전 `git diff --stat | tail -1`과 `git diff -w --stat | tail -1`의 출력이 같다.
- **Done**: 54c8a414aa6866de134f2ef21870fd393fa37529
- **Commit**: `feat(server): 방 함정 번호와 경계 상태 영속 필드를 더한다`
  ```
  shared RoomNode에 trap, 캐릭터 문서에 trapPrepare(active·readyAt)를 더하고
  경계 판정·도착 해제 규칙(함정 0·1~7이면 해제)을 순수 함수로 둔다.
  timerShift가 readyAt을 오프라인 시간만큼 밀고 저장 스냅샷이 객체를 복사한다.
  ```

### [x] Story 2: 이동 확장 와이어 계약과 클라이언트 표시
- **Type**: tdd
- **Goal**: 명령 3개·이벤트 4개를 shared 프로토콜에 더하고 `PROTOCOL_VERSION`을 `<V>`로 올리며, 클라이언트가 새 이벤트를 원문으로 표시하고 분류한다(G4, D10·D11, OQ2).
- **Tasks**:
  - [x] T2.1 — Create `protocol/movementCommands.ts` with recall, prepare, push variants
    - `bankCommands.ts` 선례. `world:recall{id?}`·`world:prepare{id?}` strict, `world:push{target?: 1..COMMAND_TARGET_MAX, ordinal?: 1..99, id?}` — `ordinal`만 있고 `target`이 없으면 거부(refine).
    - `protocol/commands.ts` union에 한 줄 등록.
  - [x] T2.2 — Create `protocol/movementEvents.ts` with four event schemas
    - `doorEvents.ts` 선례. `world:recalled{mpDrained: boolean}`, `world:recallObserved{actor: OccupantRef, phase: 'vanished'|'appeared'}`, `world:prepared{}`, `world:prepareObserved{actor: OccupantRef}`. correlationId 없음.
    - `protocol/events.ts` union에 한 줄, `protocol/index.ts`·`shared/src/index.ts`에서 export.
  - [x] T2.3 — Bump PROTOCOL_VERSION to develop value plus one
    - 계획 머리의 재번호 규칙대로 `<V>`를 정해 `version.ts`·`version.test.ts`·`index.test.ts`를 고친다.
  - [x] T2.4 — Create `describeMovementEvent.ts` and delegate from `describeEvent.ts`
    - OQ2 결정: `world:recalled`는 **로그 한 행**으로 그린다(`world:hid` 선례). `mpDrained`면 "당신이 귀환하려하자 흑암의 세력이 당신의 도력을 뺏습니다." + 공백 하나 + "당신이 \"귀환!\"이라고 외치자 이상한 힘에 의해 어딘가로 빨려들어갑니다.", 아니면 뒤 문장만.
    - `world:recallObserved` — vanished "<이름>님이 갑자기 사라집니다!", appeared "<이름>님이 갑자기 자욱한 연기와 함께 나타났습니다!". `world:prepared` — "당신은 이제부터 함정이 있나 살펴보며 갑니다.". `world:prepareObserved` — "<이름>님이 함정을 조심하며 갑니다.".
    - `describeEvent.ts`(712줄)에는 위임 한 줄과 import만 더한다.
  - [x] T2.5 — Classify the four events in errorLifetime and combatLogFilter
    - `transport/errorLifetime.ts` `CLEARS_TRANSIENT_ERROR`: `world:recalled`·`world:prepared` true, `world:recallObserved`·`world:prepareObserved` false. `components/combatLogFilter.ts`: 네 개 모두 false. 두 파일의 테스트 기대표도 갱신한다.
- **Completion Criteria**:
  - [x] `pnpm --filter shared exec vitest run src/protocol/commands.movement.test.ts src/protocol/events.movement.test.ts src/protocol/version.test.ts src/protocol/index.test.ts` 통과. 다음을 포함한다: `world:push`의 `ordinal`만 있는 입력 거부, `target` 길이 상한 초과 거부, `ordinal` 0·100 거부, `world:recall`·`world:prepare`의 여분 키 거부, 이벤트 네 개 수락과 필드 누락·잘못된 `phase` 거부, `PROTOCOL_VERSION === <V>`.
  - [x] `pnpm --filter client exec vitest run src/components/describeMovementEvent.test.ts src/transport/errorLifetime.test.ts src/components/combatLogFilter.test.ts` 통과. `describeMovementEvent.test.ts`는 다섯 문구를 따옴표·느낌표·마침표까지 원문과 정확히 비교하고 `mpDrained` 참·거짓 두 경우를 단언한다.
  - [x] `grep -nE "'world:(recall|prepare|push)'" packages/shared/src/protocol/commands.ts`가 출력 없이 exit 1(variant 리터럴은 `movementCommands.ts`에만 있다).
  - [x] `pnpm -r test`·`pnpm -r type-check`·`pnpm -r lint` 통과.
  - [x] `git diff --name-only "$(git merge-base origin/develop HEAD)" -- packages/server/src/ws/liveWorldWiring.ts packages/server/src/ws/fsm/sessionFsm.ts` 출력이 비어 있다.
  - [x] `git diff --name-only "$(git merge-base origin/develop HEAD)" -- legacy/muhan data/world packages/port` 출력이 비어 있다.
  - [x] 공백만 바뀐 줄 없음: 커밋 전 `git diff --stat | tail -1`과 `git diff -w --stat | tail -1`의 출력이 같다.
- **Done**: 235ba6730db5535390ffba296017fde873968197
- **Commit**: `feat(shared): 귀환·경계·눌러 와이어 계약과 이벤트 표시를 더한다`
  ```
  world:recall·world:prepare·world:push 명령과 귀환·경계 본인·관찰자 이벤트
  네 개를 별도 파일에 두고 프로토콜 버전을 올린다. 클라이언트는 원문 문구로
  표시하고 오류 해제·전투 로그 분류표에 항목을 더한다.
  ```

### [x] Story 3: 귀환 명령
- **Type**: tdd
- **Goal**: `world:recall`이 원본 판정 1·2·4·5~10을 따라 전투·광장 거부, 레벨 21 이상 비무적의 도력 박탈, 출구 없는 1001 재배치와 관찰자 통지를 수행한다(G1, D2~D6·D15).
- **Tasks**:
  - [x] T3.1 — Create `world/recall.ts` with RECALL_ROOM_ID and pure judgeRecall
    - `RECALL_ROOM_ID = 1001`, `RECALL_MESSAGES`(`fighting: '당신은 싸우고 있는 중입니다!!'`, `atPlaza: '당신은 이미 광장에 와 있습니다!'`).
    - `judgeRecall({ fighting, roomId, level, classId })` → 거부(전투 → 광장 순서) 또는 `{ ok: true, drainMp: level > 20 && classId < INVINCIBLE }`.
    - 주석에 원본 3단계(그룹 게이트, `command1.c:787-796`)를 두지 않는 이유(D3)와 PFRTUN 분기 미이식(D2)을 적는다.
  - [x] T3.2 — Create `ws/handlers/movementObservers.ts` with recall observer notice
    - `notifyRecallObserved(deps, room, actorId, actorFlags, phase)` — 행위자 flags에 PDMINV면 보내지 않고, 아니면 `actorObservedForFlags`(`ws/observerBroadcast.ts`)로 투명 행위자를 비감지 관찰자에게서 생략해 `sendToRoom`(행위자 제외)으로 보낸다. 은신(PHIDDN)은 억제하지 않는다(D5).
  - [x] T3.3 — Create `ws/movementCommandDeps.ts` with RecallHandlerDeps and assembleRecallDeps
    - `RecallHandlerDeps extends RoomViewSources`: `liveRegistry`(get·register), `combatRegistry`(get·register), `tryMoveDeps`, `markCharacterDirty`, `sendToRoom`, `now`, `logger`.
    - `assembleRecallDeps(moveDeps, attackDeps)` — `CommandDepsWiring`의 기존 인스턴스를 참조 그대로 싣는다(새 원재료 없음, D12): `attackDeps.liveRegistry`·`combatRegistry`·`sendToRoom`·`logger`, `moveDeps.tryMoveDeps`·`markCharacterDirty`·`now`·RoomViewSources 필드.
  - [x] T3.4 — Create `ws/handlers/recall.ts` implementing createRecallHandler
    - 스펙 §3.3 1~9단계 순서: `now` 1회 → 라이브 엔트리·출발 방(없으면 `error{internal}`) → `judgeRecall`(`isFightingInRoom`) 거부는 `error{rule_rejected, 원문, id}` → `resolveRoom(1001)` 없으면 상태 변화 전 `error{internal}`(D15) → 박탈이면 재조회 엔트리에 `applyVitals`로 전투상태 hp·mp를 얹고 `mpCurrent: 0`인 문서를 `commitRefreshedCharacter`로 확정(D6) → 출발 방 `recallObserved{vanished}` → `relocateOccupant(tryMoveDeps, source, plaza, actor, { exitless: true })` → 도착 방 `recallObserved{appeared}`.
    - **재조회 방어(§3.9 구현 메모)**: 재배치 뒤 `liveRegistry.get`을 다시 호출하고, 결과가 `undefined`이면 `flee.ts` `persistChange`처럼 `error{internal}`로 막는다(점유 이동·방송은 되돌리지 않는다 — 도망과 같은 알려진 한계를 주석으로 남긴다). 정상이면 `{ ...relive.character, currentRoom: 1001 }` 새 문서를 register하고 `markCharacterDirty`를 1회 호출한다.
    - 반환 `[world:recalled{mpDrained}, (박탈이면) character:stats, world:room(projectRoomView(plaza, deps, id))]`. 은신·투명·`trapPrepare`는 건드리지 않는다.
  - [x] T3.5 — Register recall in router and commandRegistryDeps
    - `ws/router.ts` `GameCommandDeps`에 `recall?: RecallHandlerDeps`, `deps?.recall !== undefined`이면 `registry.set('world:recall', createRecallHandler(deps.recall))`.
    - `ws/commandRegistryDeps.ts` `buildGameCommandDeps` 반환에 `recall: assembleRecallDeps(wiring.moveDeps, wiring.attackDeps)` 한 줄.
  - [x] T3.6 — Add recall live-world integration tests on real data
    - 실제 `data/world`로 라이브 월드 묶음을 만든다(`ws/doorLiveWorld.integration.test.ts` 선례).
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/world/recall.test.ts` 통과: 전투이면서 1001이면 전투 문구, 1001이면 광장 문구, 레벨 20 박탈 없음·21 박탈, class 8 박탈·9 이상 박탈 없음.
  - [x] `pnpm --filter server exec vitest run src/ws/handlers/recall.test.ts` 통과. 포함 케이스: 응답 순서 `world:recalled` → `character:stats`(박탈 시) → `world:room`(roomId 1001); 관찰자 이벤트 순서 출발 방 vanished → presence exited → 도착 방 presence entered → appeared; PDMINV 행위자는 두 관찰 이벤트 없음·presence는 있음; 투명 행위자는 비감지 관찰자에게 관찰 이벤트 없음·PDINVI 관찰자에게 있음; 은신 행위자는 관찰 이벤트 있음; 거부 경로(전투·광장)에서 점유·라이브 문서·마킹 호출 불변; 1001 미해석이면 `error{internal}`이고 점유·문서·마킹 불변; 재배치 뒤 재조회가 `undefined`면 `error{internal}`; 박탈 시 전투상태 `mpCurrent === 0`과 문서 `mpCurrent === 0` 일치; `hidden`·`trapPrepare` 값 불변.
  - [x] `pnpm --filter server exec vitest run src/ws/recallLiveWorld.integration.test.ts` 통과: A가 다른 방에서 귀환하면 출발 방 B가 vanished·presence exited를, 1001의 C가 presence entered·appeared를 받고, A의 다음 `world:room.roomId === 1001`, 저장 대기열 문서 `currentRoom === 1001`; 레벨 21 캐릭터 귀환 → `character:stats.mpCurrent === 0`이고 재접속 hydrate 뒤에도 0; 몬스터와 전투 중 귀환 → `rule_rejected` "당신은 싸우고 있는 중입니다!!", 방 불변.
  - [x] `pnpm --filter server test`·`pnpm -r type-check`·`pnpm -r lint` 통과.
  - [x] `git diff --name-only "$(git merge-base origin/develop HEAD)" -- packages/server/src/ws/liveWorldWiring.ts packages/server/src/ws/fsm/sessionFsm.ts` 출력이 비어 있다.
  - [x] `git diff --name-only "$(git merge-base origin/develop HEAD)" -- legacy/muhan data/world packages/port packages/server/src/world/tryMove.ts packages/server/src/world/presence.ts packages/server/src/world/moveGates.ts packages/server/src/ws/presenceBroadcaster.ts packages/server/src/magic/instantEffects.ts` 출력이 비어 있다.
  - [x] 공백만 바뀐 줄 없음: 커밋 전 `git diff --stat | tail -1`과 `git diff -w --stat | tail -1`의 출력이 같다.
- **Done**: b085a4dc3e115f1a530b51888ec8cdb89205def5
- **Commit**: `feat(server): 귀환 명령으로 광장 재배치와 도력 박탈을 연결한다`
  ```
  전투 중·이미 광장이면 원문으로 거부하고, 레벨 21 이상 비무적은 도력을 0으로
  확정한 뒤 출구 없는 재배치로 1001에 옮긴다. 출발·도착 방 관찰자에게 사라짐·
  나타남 통지를 원본 순서로 보내고 PDMINV면 억제한다.
  ```

### [x] Story 4: 경계 명령
- **Type**: tdd
- **Goal**: `world:prepare`가 원본 판정 1~5를 따라 경계 상태와 다음 시도 가능 시각을 영속하고, 실명이면 대기·문구만 남기며, 관찰자에게 통지한다(G2, D5·D7·D16).
- **Tasks**:
  - [x] T4.1 — Add prepare observer notice to `movementObservers.ts`
    - `notifyPrepareObserved(deps, room, actorId, actorFlags)` — PDMINV 억제 없음(원본 :465), 투명 행위자는 `actorObservedForFlags`로 비감지 관찰자 생략.
  - [x] T4.2 — Add PrepareHandlerDeps and assemblePrepareDeps
    - `ws/movementCommandDeps.ts`: `liveRegistry`(get·register), `tryMoveDeps.resolveRoom`, `markCharacterDirty`, `sendToRoom`, `resolveActorFlags`, `now`. 조립은 `moveDeps`·`attackDeps` 참조만 쓴다.
  - [x] T4.3 — Create `ws/handlers/prepare.ts` implementing createPrepareHandler
    - 스펙 §3.4 1~5단계: `now` 1회 → 라이브 엔트리·방(없으면 `error{internal}`, 대기 소모 없음) → `judgePrepare` 결과 `already`는 `PREPARE_MESSAGES.already`, `wait`는 `pleaseWaitMessage(seconds)`(`ws/castGates.ts` import만)로 `error{rule_rejected}` → `composeCharacterFlags` 1회 → `setTrapPrepare(character, nextTrapPrepare({ now, classId, blind: PBLIND }))` 새 문서를 register·마킹 → `notifyPrepareObserved` → `[world:prepared]`.
  - [x] T4.4 — Register prepare in router and commandRegistryDeps
    - `GameCommandDeps.prepare?`, `registry.set('world:prepare', …)`, `buildGameCommandDeps`에 `prepare: assemblePrepareDeps(…)` 한 줄.
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/ws/handlers/prepare.test.ts` 통과. 포함 케이스: 성공 시 문서 `trapPrepare.active === true`·`readyAt === now + 15`, DM이면 `readyAt === now`; 실명(PBLIND)이면 `active === false`인데 `readyAt` 갱신·`world:prepared`·관찰 이벤트 모두 있음; 이미 경계면 "당신은 이미 함정들을 주의하고 있습니다." 거부; 대기 중이면 `pleaseWaitMessage` 문구 거부; 거부 시 라이브 문서·마킹 호출 불변; 투명 행위자는 비감지 관찰자에게 `world:prepareObserved` 없음; PDMINV 행위자도 관찰 이벤트 있음; 라이브 미등록이면 `error{internal}`.
  - [x] `pnpm --filter server test`·`pnpm -r type-check`·`pnpm -r lint` 통과.
  - [x] `git diff --name-only "$(git merge-base origin/develop HEAD)" -- packages/server/src/ws/liveWorldWiring.ts packages/server/src/ws/fsm/sessionFsm.ts` 출력이 비어 있다.
  - [x] `git diff --name-only "$(git merge-base origin/develop HEAD)" -- packages/server/src/ws/hideCooldowns.ts packages/server/src/ws/castGates.ts` 출력이 비어 있다(비영속 대기 저장소를 쓰지 않고 `pleaseWaitMessage`는 import만).
  - [x] 공백만 바뀐 줄 없음: 커밋 전 `git diff --stat | tail -1`과 `git diff -w --stat | tail -1`의 출력이 같다.
- **Done**: bf917a116c0c00d02d0101b39b62e3774790b404
- **Commit**: `feat(server): 경계 명령으로 함정 경계 상태와 대기시간을 연결한다`
  ```
  이미 경계 중이거나 대기시간 안이면 원문으로 거부하고, 성공하면 trapPrepare에
  경계 상태와 다음 시도 시각(DM 0초, 그 밖 15초)을 저장한다. 실명이면 대기와
  문구만 남기고 상태를 켜지 않는다.
  ```

### [x] Story 5: 이동·도망 도착 때 경계 해제
- **Type**: tdd
- **Goal**: 이동 성공과 도망 통과의 도착 문서에 `clearPrepareOnArrival` 한 단계를 더해, 도착 방 `trap`이 0 또는 1~7이면 경계를 끈다(G2, D8).
- **Tasks**:
  - [x] T5.1 — Widen MoveHandlerDeps liveRegistry to include register
    - §3.9 구현 메모: `packages/server/src/ws/handlers/move.ts` `MoveHandlerDeps['liveRegistry']`를 `Pick<LiveCharacterRegistry, 'get' | 'register'>`로 넓힌다. `liveWorldWiring.ts:394`가 이미 전체 `bundle.liveRegistry`를 넘기므로 그 파일은 바뀌지 않는다. `get`만 주던 테스트 픽스처는 `register`를 더한다.
  - [x] T5.2 — Apply clearPrepareOnArrival on the move success path
    - `moveResponse` (6): 기존 in-place `current.character.currentRoom = …` 대입(라이브 carve-out)은 그대로 두고, `next = clearPrepareOnArrival(current.character, result.arrivedRoom)`가 다른 참조면 `deps.liveRegistry.register({ ...current, character: next })`. 마킹은 `next`로 **1회**만 한다. 거부·등반 부상(`fell`) 경로는 부르지 않는다.
  - [x] T5.3 — Apply clearPrepareOnArrival in flee persistChange for fled routes
    - `packages/server/src/ws/handlers/flee.ts`: `FleeChange`에 `arrivedRoom?: RoomNode`를 더하고 `respondFled`가 `targetRoom`을 넘긴다. `persistChange`는 `currentRoom` 반영과 같은 문서에서 `arrivedRoom`이 있을 때만 `clearPrepareOnArrival`을 적용한다. 되돌아옴(`respondBounced`)은 넘기지 않는다. register·마킹 횟수는 그대로다.
  - [x] T5.4 — Add arrival-clearing live-world integration tests
    - 실제 `data/world`: 경계 → 함정 0인 인접 방으로 이동 → 대기시간이 지난 뒤(시계 seam) 다시 경계가 성공; 3601(trap 49)로 이동하면 다시 경계가 "이미" 거부.
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/ws/handlers/move.test.ts src/ws/handlers/move.climb.test.ts src/ws/handlers/move.sight.test.ts` 통과. 추가 케이스: 경계 중 trap 0 방 도착이면 문서 `trapPrepare.active === false`이고 `readyAt` 불변; trap 49 방 도착이면 유지; 거부·등반 부상이면 유지; 성공 경로 `markCharacterDirty` 호출 1회(해제 여부와 무관); 경계 없는 캐릭터는 `register` 호출 0회.
  - [x] `pnpm --filter server exec vitest run src/ws/handlers/flee.runFlee.test.ts src/ws/handlers/flee.test.ts` 통과. 추가 케이스: 도망 통과로 trap 0 방 도착이면 해제, trap 49면 유지, 되돌아옴이면 유지, register·마킹 횟수 불변.
  - [x] `pnpm --filter server exec vitest run src/ws/prepareLiveWorld.integration.test.ts` 통과(T5.4 두 시나리오).
  - [x] `pnpm --filter server test`·`pnpm -r type-check`·`pnpm -r lint` 통과(기존 이동·도망 테스트 전부가 회귀 가드).
  - [x] `git diff --name-only "$(git merge-base origin/develop HEAD)" -- packages/server/src/ws/liveWorldWiring.ts packages/server/src/ws/fsm/sessionFsm.ts` 출력이 비어 있다.
  - [x] `git diff --name-only "$(git merge-base origin/develop HEAD)" -- packages/server/src/world/tryMove.ts packages/server/src/world/presence.ts packages/server/src/world/moveGates.ts packages/server/src/ws/presenceBroadcaster.ts` 출력이 비어 있다.
  - [x] 공백만 바뀐 줄 없음: 커밋 전 `git diff --stat | tail -1`과 `git diff -w --stat | tail -1`의 출력이 같다.
- **Done**: 2f4e52dead06ad780b30a25875770ec7806995ec
- **Commit**: `feat(server): 이동·도망 도착 방의 함정 번호에 따라 경계를 해제한다`
  ```
  원본 check_traps의 PPREPA 해제 규칙만 옮긴다. 이동 성공과 도망 통과의 도착
  방 trap이 0 또는 1~7이면 경계를 끄고, 정의 없는 값(49)과 거부·되돌아옴은
  유지한다. 이벤트 순서와 저장 마킹 횟수는 바꾸지 않는다.
  ```

### [x] Story 6: 눌러 명령
- **Type**: tdd
- **Goal**: `world:push`가 원본 판정 1~4를 원문으로 거부하고, SP_COMBO 물건 지목은 `error{internal}`과 로그로 격리하며, 실데이터에 SP_COMBO 인스턴스가 없음을 고정한다(G3, D1·D14).
- **Tasks**:
  - [x] T6.1 — Add PushHandlerDeps and assemblePushDeps
    - `ws/movementCommandDeps.ts`: `liveRegistry`(get), 방 리졸버, `now`, `logger`. `itemDeps`·`moveDeps` 참조만 쓴다.
  - [x] T6.2 — Create `ws/handlers/push.ts` implementing createPushHandler
    - `PUSH_MESSAGES`(`noTarget: '무얼 누릅니까?'`, `notFound: '그같은 물건이 없습니다.'`, `notCombo: '무얼 하려고 하는데요?.'`, 끝 `\n` 없음). `SP_COMBO = 2` 상수.
    - 순서: `target` 없음 → noTarget → 라이브 엔트리·방(없으면 `error{internal}`) → flags 합성 → `resolveCarriedObject(inventory, target, flags, ordinal)` → 없으면 `resolveRoomItem(room, target, flags, ordinal)` → 없음 notFound → `special !== SP_COMBO` notCombo → SP_COMBO는 `logger.error({ characterId, name, objnum }, …)` + `error{internal}`.
    - 은신·투명 해제와 관찰자 통지는 없다.
  - [x] T6.3 — Register push in router and commandRegistryDeps
    - `GameCommandDeps.push?`, `registry.set('world:push', …)`, `buildGameCommandDeps`에 `push: assemblePushDeps(…)` 한 줄.
  - [x] T6.4 — Pin zero SP_COMBO instances in real world data
    - 실데이터 테스트(초인의 돌 pdice 6 고정 선례): `objects.json`의 `special === 2` 템플릿이 30종, `rooms.json` 바닥 아이템(중첩 포함)과 `creatures.json` `carry`에서 그 30종의 인스턴스 0개. 실패 메시지에 "0이 아니면 D1을 다시 연다"를 적는다.
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/ws/handlers/push.test.ts` 통과. 포함 케이스: `target` 없음 → "무얼 누릅니까?"; 미해석 → "그같은 물건이 없습니다."; 비 SP_COMBO(SP_MAPSC 물건 포함) → "무얼 하려고 하는데요?."; SP_COMBO → `error{internal}`과 logger.error 1회(`characterId`·`objnum` 포함); 소지품이 바닥보다 먼저 지목됨; 착용품은 미착용에서 못 찾을 때 지목됨; OINVIS 바닥 물건은 PDINVI 없으면 미해석; 거부 이벤트가 명령 `id`를 반향.
  - [x] `pnpm --filter server exec vitest run src/world/spCombo.realData.test.ts` 통과(템플릿 30종, 인스턴스 0개).
  - [x] `pnpm --filter server test`·`pnpm -r type-check`·`pnpm -r lint` 통과.
  - [x] `git diff --name-only "$(git merge-base origin/develop HEAD)" -- packages/server/src/ws/liveWorldWiring.ts packages/server/src/ws/fsm/sessionFsm.ts` 출력이 비어 있다.
  - [x] `git diff --name-only "$(git merge-base origin/develop HEAD)" -- data/world packages/port` 출력이 비어 있다.
  - [x] 공백만 바뀐 줄 없음: 커밋 전 `git diff --stat | tail -1`과 `git diff -w --stat | tail -1`의 출력이 같다.
- **Done**: 810f635450f3a01d73d22be360cc6ffef4b2a434
- **Commit**: `feat(server): 눌러 명령의 물건 지목과 거부 문구를 연결한다`
  ```
  인자 없음·물건 없음·조합 자물쇠가 아닌 물건을 원문으로 거부한다. 조합 자물쇠
  물건은 실데이터에 인스턴스가 없어 이식하지 않고 internal 오류와 로그로 격리하며,
  인스턴스 0개를 실데이터 테스트로 고정한다.
  ```

### [x] Story 7: 클라이언트 입력 해석
- **Type**: tdd
- **Goal**: 명령 입력란의 `귀환`·`귀`·`경계`·`눌러`·`밀어`를 새 명령으로 해석해 송신한다(G4, D13·D14).
- **Tasks**:
  - [x] T7.1 — Create `commandLine/interpretMovementCommand.ts`
    - `return_square` → `{ type: 'world:recall' }`, `prepare` → `{ type: 'world:prepare' }`(인자 무시), `special` → 첫 인자 없으면 `{ type: 'world:push' }`, 있으면 `toArgNameForm`으로 `target`·`ordinal`. 서수가 1..99 밖이면 "그같은 물건이 없습니다."로 로컬 거부(문 명령 선례). 셋째 이후 인자는 버린다.
  - [x] T7.2 — Register three handlers in interpretCommandLine HANDLERS
    - `packages/client/src/commandLine/interpretCommandLine.ts`에 `['return_square', …]`, `['prepare', …]`, `['special', …]` 세 줄.
- **Completion Criteria**:
  - [x] `pnpm --filter client exec vitest run src/commandLine/interpretMovementCommand.test.ts src/commandLine/interpretCommandLine.test.ts` 통과. 포함 케이스: `귀`·`귀환`·`귀환 아무거나` → 인자 없는 `world:recall`; `경계`·`경계 뭐` → `world:prepare`; `눌러` → `{ type: 'world:push' }`(target 없음); `눌러 단추 2` → target·ordinal 2; `밀어 단추 0`·`밀어 단추 100` → 로컬 거부 "그같은 물건이 없습니다."; `interpretCommandLine`을 거친 결합에서 다섯 동사가 passthrough가 아님.
  - [x] `pnpm --filter client test`·`pnpm -r type-check`·`pnpm -r lint` 통과.
  - [x] `git diff --name-only "$(git merge-base origin/develop HEAD)" -- packages/client/src/commandLine/oracleVerbTable.ts` 출력이 비어 있다(동사 표는 이미 있다).
  - [x] `git diff --name-only "$(git merge-base origin/develop HEAD)" -- packages/server/src/ws/liveWorldWiring.ts packages/server/src/ws/fsm/sessionFsm.ts` 출력이 비어 있다.
  - [x] 공백만 바뀐 줄 없음: 커밋 전 `git diff --stat | tail -1`과 `git diff -w --stat | tail -1`의 출력이 같다.
- **Done**: 359a6f957be929f26df984f2f81d7880a262f1e0
- **Commit**: `feat(client): 귀환·경계·눌러 입력을 명령으로 해석한다`

### [ ] Story 8: 기준 문서 갱신
- **Type**: config
- **Goal**: 기준 문서(`docs/specs/`)에 세 명령, 경계 영속 필드, 방 `trap`, 프로토콜 `<V>`를 반영한다(G5).
- **Tasks**:
  - [ ] T8.1 — Document recall, prepare arrival clearing, and push in movement-rooms.md
    - 귀환(판정 순서, 출구 없는 재배치, 관찰 문구·PDMINV 억제, 그룹·PFRTUN 미이식), 경계 해제 지점(이동 성공·도망 통과, trap 0·1~7, 49 유지), 눌러 거부와 SP_COMBO 격리. `:339` 부근 "도망 후 함정 미이식" 문단에 PPREPA 해제만 이식했음을 덧붙인다. 방 노드 `trap` 필드를 적는다.
  - [ ] T8.2 — Add trapPrepare row to character-flags.md
    - 영속 필드 표에 `trapPrepare: {active, readyAt} | null`(키 부재 = 꺼짐, 끄기는 `active: false`, timerShift 대상, PPREPA를 `composeCharacterFlags`에 합성하지 않음 D9).
  - [ ] T8.3 — Add protocol version section and new wire entries to transport-protocol.md
    - 버전 이력에 `<V>` 절(명령 3개·이벤트 4개), 명령·이벤트 표 항목. `GameCommandDeps` 코드 블록은 server-module-size-split이 develop에 병합돼 20필드 블록이 있으면 `recall`·`prepare`·`push`를 더하고, 아니면 손대지 않는다.
  - [ ] T8.4 — List recall as a room view producer in world-view.md
    - `docs/specs/world-view.md:126`의 방 뷰 생산자 나열에 귀환을 더한다.
- **Completion Criteria**:
  - [ ] `grep -nE 'trapPrepare' docs/specs/character-flags.md` 1건 이상.
  - [ ] `grep -nE 'world:recall\b' docs/specs/transport-protocol.md`, `grep -nE 'world:prepare\b' docs/specs/transport-protocol.md`, `grep -nE 'world:push' docs/specs/transport-protocol.md`, `grep -nE 'world:recallObserved|world:prepareObserved' docs/specs/transport-protocol.md`가 각각 1건 이상.
  - [ ] `grep -nE '\b<V>\b' docs/specs/transport-protocol.md`(`<V>`는 `packages/shared/src/protocol/version.ts`의 값) 1건 이상이고, 그 줄이 버전 이력 절에 있다.
  - [ ] `grep -nE '귀환' docs/specs/movement-rooms.md docs/specs/world-view.md`가 두 파일 모두에서 1건 이상, `grep -nE 'PPREPA|경계' docs/specs/movement-rooms.md` 1건 이상.
  - [ ] `git diff --name-only "$(git merge-base origin/develop HEAD)" -- packages/server/src/ws/liveWorldWiring.ts packages/server/src/ws/fsm/sessionFsm.ts` 출력이 비어 있다.
  - [ ] 이 Story 커밋의 변경 파일이 문서뿐이다: 커밋 뒤 `git diff --name-only HEAD~1 HEAD | grep -vE '^docs/(specs|topics)/'`가 출력 없이 exit 1.
- **Commit**: `docs(specs): 귀환·경계·눌러와 경계 영속 필드, 프로토콜 버전을 반영한다`
