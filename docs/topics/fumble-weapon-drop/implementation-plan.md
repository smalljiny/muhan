# Implementation Plan: fumble-weapon-drop

## Overview

공격 실수로 무기를 떨어뜨리면 그 순간 착용을 풀고 맨손으로 싸우게 한다. 지금은 떨굼 판정 결과만 표시하고 무기는 그대로 든다. 먼저 명중 수치를 전투 상태에서 읽게 하고(Story 1), 새 알림을 프로토콜과 화면에 더한다(Story 2). 이어서 타격 판정이 떨굼 함수를 부르게 하고(Story 3), 실제 떨굼을 구현해 세 공격 경로에 연결한다(Story 4). 마지막으로 명령 공격(Story 5)과 자동 반격(Story 6)에서 본인에게 알린다.

모든 Story에 적용하는 규칙:

- 기존 파일 전체를 prettier로 다시 포맷하지 않는다. 바꾼 줄만 맞춘다.
- "전체 검사"는 저장소 루트에서 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm knip`, `pnpm deps:check`를 차례로 실행하는 것이다. 모두 종료 코드 0이어야 한다.
- 다른 파일이 가져다 쓰지 않는 값과 타입은 export하지 않는다.
- 떨굼 확률과 굴림 순서, 기존 요약 문구, 타격별 전송 형식(`toWireAttack`)은 바꾸지 않는다.

## Spec Reference
> Based on: `docs/topics/fumble-weapon-drop/spec.md`

## Story List

### [x] Story 1: 플레이어의 명중 수치를 전투 상태에서 읽는다
- **Type**: tdd
- **Goal**: 공격 도중 전투 상태의 명중 수치가 바뀌면 다음 타격의 명중 판정에 바로 쓰이게 한다(G2의 준비).
- **Tasks**:
  - [x] T1.1 — Add failing tests for reading thaco from the live combat state
    - 파일: `packages/server/src/combat/attackStats.test.ts`
    - `toCombatant(state)`로 공격자를 만든 뒤 `state.thaco`를 바꾸고 `hitThreshold`가 새 값을 쓰는지 본다.
    - 몬스터 공격자의 기존 결과가 그대로인지도 본다.
  - [x] T1.2 — Read player thaco from attacker.state in hitThreshold
    - 파일: `packages/server/src/combat/attackStats.ts`
    - 공격자가 플레이어면 `attacker.state.thaco`를, 몬스터면 지금처럼 `attacker.thaco`를 쓴다.
    - `toCombatant`가 만드는 `thaco` 필드는 그대로 둔다. `combatant.test.ts`가 이 값을 검사한다.
  - [x] T1.3 — Make PlayerCombatState.thaco mutable and update its comments
    - 파일: `packages/server/src/combat/playerState.ts`
    - `thaco`의 `readonly`를 빼고, 바뀔 수 있는 필드를 적은 주석에 `thaco`를 더한다.
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/combat/attackStats.test.ts src/combat/combatant.test.ts`가 통과한다.
  - [x] 새 테스트가 `toCombatant` 호출 뒤에 바꾼 `state.thaco`로 명중 기준이 달라짐을 검사한다.
  - [x] 몬스터 공격자의 명중 기준이 바뀌지 않음을 검사하는 테스트가 통과한다.
  - [x] 전체 검사가 통과한다.
- **Done**: 7ef03e3838b5624b8304ac8ed78b4ec7b42852da
- **Commit**: `refactor(server): 플레이어 명중 수치를 전투 상태에서 읽는다`
  ```
  공격 시작 때의 사본을 쓰면 공격 도중 바뀐 값이 다음 타격에 반영되지 않는다.
  ```

### [x] Story 2: 무기 떨굼 이벤트를 프로토콜과 화면에 더한다
- **Type**: tdd
- **Goal**: 새 이벤트 `combat:weaponDropped`를 받으면 전투 로그에 `당신은 무기를 떨어뜨렸습니다.`를 한 줄 보여 준다(G4).
- **Tasks**:
  - [x] T2.1 — Add failing schema and version tests for combat:weaponDropped
    - 폴더: `packages/shared/src/protocol/`
    - `events.combat.test.ts`: `{ type: 'combat:weaponDropped' }`는 통과하고, 다른 필드가 붙으면 거부되는지 본다.
    - `version.test.ts`, `index.test.ts`: 기대하는 버전을 91에서 92로 바꾼다.
  - [x] T2.2 — Add the event schema to the server event union and bump version to 92
    - `packages/shared/src/protocol/combatEvents.ts`: 내용 없는 `z.strictObject`를 만든다. `combatUpDmgExpiredEventSchema`와 같은 형태다. 본인에게만 보낸다고 주석에 적는다.
    - `packages/shared/src/protocol/events.ts`: import와 `serverEventSchema` 유니온에 더한다.
    - `packages/shared/src/protocol/version.ts`: 91을 92로 올리고 변경 이력 주석을 더한다.
  - [x] T2.3 — Add failing client tests for the new event
    - `packages/client/src/components/describeEvent.test.ts`: 문장을 검사한다.
    - 같은 폴더의 `combatLogFilter.test.ts`(전투 로그에 보임), `streamChannel.test.ts`(`game`), `logCategory.test.ts`(`공격` 분류).
    - `packages/client/src/transport/errorLifetime.test.ts`: `NON_CLEARING_TYPES`에 더한다.
  - [x] T2.4 — Handle the new event in the client text and classification tables
    - `packages/client/src/components/describeEvent.ts`: `describeCombatEvent`에 문장을 더하고 머리 주석을 맞춘다.
    - `packages/client/src/components/combatLogFilter.ts`: `COMBAT_LOG_TYPES`를 `true`로 둔다.
    - `packages/client/src/components/logCategory.ts`: `LOG_GROUP`을 다른 전투 이벤트처럼 `'combat'`으로 둔다. 화면 분류는 `공격`이 된다.
    - `packages/client/src/transport/errorLifetime.ts`: `CLEARS_TRANSIENT_ERROR`를 `false`로 둔다.
    - `packages/client/src/test/serverEventSamples.combat.testutil.ts`: 표본을 더한다.
- **Completion Criteria**:
  - [x] `pnpm --filter shared exec vitest run src/protocol`이 통과한다.
  - [x] `pnpm --filter client exec vitest run src/components src/transport`가 통과한다.
  - [x] 스키마 테스트가 추가 필드가 붙은 `combat:weaponDropped`를 거부함을 검사한다.
  - [x] 화면 테스트가 문장이 정확히 `당신은 무기를 떨어뜨렸습니다.`임을 검사한다.
  - [x] 분류 테스트가 전투 로그에 보이는 것과 떠 있는 오류 문구를 지우지 않는 것을 검사한다.
  - [x] 프로토콜 버전 테스트가 92를 기대하며 통과한다.
  - [x] 전체 검사가 통과한다.
- **Done**: 845666c64d9546343aad5d58d1caae02bcf6e3e2
- **Commit**: `feat(shared): 무기 떨굼 알림 이벤트를 더하고 프로토콜을 92로 올린다`
  ```
  본인에게만 보내는 내용 없는 이벤트다. 웹 클라이언트는 전투 로그에
  "당신은 무기를 떨어뜨렸습니다."를 보여 주고, 떠 있는 오류 문구는 지우지 않는다.
  ```

### [x] Story 3: 타격 판정이 무기 떨굼 함수를 부른다
- **Type**: tdd
- **Goal**: 떨굼 판정이 난 순간 주입받은 함수를 부르고, 떨어뜨린 무기 문서를 공격 결과에 싣는다(G2).
- **Tasks**:
  - [x] T3.1 — Add failing tests for the drop seam and bare-hand follow-up strikes
    - 파일: `packages/server/src/combat/resolveAttack.test.ts`
    - 가짜 함수는 넘겨받은 상태의 `weapon`을 `null`로, `thaco`를 다른 값으로 바꾸고 무기 문서를 돌려준다.
    - 다중공격은 PUPDMG가 켜져 있고 직업이 INVINCIBLE보다 높은 공격자로 만든다. 횟수 굴림 `rng(0,3)`, `rng(1,4)`가 타격보다 먼저 온다.
    - 떨굼 타격의 굴림은 명중, 무기 피해, 치명타, 떨굼 순서다. 내구도 굴림은 없다. 이어지는 맨손 타격은 명중, 맨손 피해, 치명타만 굴린다.
  - [x] T3.2 — Add dropWeapon to ResolveContext and call it right after a fumble
    - 파일: `packages/server/src/combat/resolveAttack.ts`
    - 형태: `readonly dropWeapon?: (state: PlayerCombatState) => ObjectInstance | undefined`
    - `performStrike`에서 `computeStrike` 바로 뒤, `strike.weaponDropped`이고 공격자가 플레이어일 때 `attacker.state`를 넘겨 부른다. 던지지 않는 함수라고 주석에 적는다.
    - `resolveCritFumble`은 상태를 바꾸지 않는 판정으로 둔다.
  - [x] T3.3 — Return the dropped weapon document in AttackOutcome
    - `AttackOutcome`에 `readonly droppedWeapon: ObjectInstance | null`을 더한다. 떨구지 않았거나 함수가 없거나 `undefined`를 돌려주면 `null`이다.
    - `AttackDescriptor`에는 넣지 않는다. `performStrike`가 타격 기록과 무기 문서를 함께 돌려주고 `resolveAttack`이 모은다.
    - `DEAD_DEFENDER_NOOP`에도 `null`을 넣는다.
    - 결과를 손으로 만드는 `packages/server/src/` 테스트에 `droppedWeapon: null`을 더한다: `combat/combatTick.test.ts`, `combat/resolveAttack.test.ts`, `ws/combatRoundNotifier.testutil.ts`, `ws/combatRoundProjection.test.ts`, `ws/statusGrant.test.ts`.
  - [x] T3.4 — Make PlayerCombatState.weapon mutable and correct outdated comments
    - `packages/server/src/combat/playerState.ts`: `weapon` 필드의 `readonly`를 빼고 바뀔 수 있는 필드 주석에 더한다.
    - `resolveAttack.ts` 머리 주석과 `resolveCritFumble` 안의 "낙하·compute_thaco는 범위 밖" 설명을 고친다. 치명타 때 무기 파괴는 계속 이식하지 않는다고 남긴다.
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/combat`이 통과한다.
  - [x] 떨굼 타격에서 함수가 공격자의 전투 상태 객체 그대로(`toBe`) 한 번 불리는 테스트가 있다.
  - [x] 다중공격 첫 타격에서 떨어뜨리면 다음 타격이 맨손 피해 주사위와 바뀐 명중 수치를 쓰고 떨굼·내구도 굴림을 하지 않는 테스트가 있다.
  - [x] 함수가 없거나 `undefined`를 돌려주면 `droppedWeapon`이 `null`이고 공격이 끝까지 진행되는 테스트가 있다.
  - [x] 떨어뜨리지 않은 공격과 OCURSE 무기 공격에서 함수가 불리지 않는 테스트가 있다.
  - [x] 타격별 전송 형식이 그대로다. `src/combat/attackDescriptorWire.test.ts`와 `src/ws/handlers/attack.execution.test.ts`를 고치지 않고 `pnpm --filter server exec vitest run attackDescriptorWire attack.execution`이 통과한다.
  - [x] 전체 검사가 통과한다.
- **Done**: f833e31ecb8c77aa2f05b547c000de02372dfc2f
- **Commit**: `feat(server): 타격 판정이 무기 떨굼 함수를 부르고 결과에 무기를 싣는다`
  ```
  떨어뜨린 순간 불러 다중공격의 남은 타격부터 맨손 값을 쓰게 한다.
  타격별 전송 형식은 바꾸지 않는다.
  ```

### [x] Story 4: 떨어뜨린 무기의 착용을 풀고 세 공격 경로에 연결한다
- **Type**: tdd
- **Goal**: 공격 명령, 자동 반격, 사람 공격에서 떨어뜨린 무기가 착용 해제된 채 소지품에 남고 저장된다(G1, G2, G3).
- **Tasks**:
  - [x] T4.1 — Add failing unit tests for the weapon drop function
    - 새 파일: `packages/server/src/ws/weaponDrop.test.ts`. 형식은 `weaponGrowth.test.ts`를 참고한다.
  - [x] T4.2 — Implement createWeaponDrop in ws/weaponDrop.ts
    - 새 파일: `packages/server/src/ws/weaponDrop.ts`. 의존: `liveRegistry`(`get`, `register`), `markObjectDirty`, `logger`.
    - 먼저 모두 계산한다. 라이브 문서를 읽고 `findWieldedPair(pairObjects(inventory))`로 든 무기를 찾는다. 같은 자리에 `equipped: false`, `slot: null`인 새 문서를 넣은 소지품을 만든다. `assemblePlayerCombatState({ ...live, inventory: 새 소지품 }, state.flags).thaco`로 명중 수치를 구한다. 이 조립 함수가 살기충전의 −3도 더한다.
    - 그다음 순서대로 반영한다: 라이브 등록 → 넘겨받은 `state`의 `weapon = null`과 `thaco` 대입 → `markObjectDirty(새 문서)`.
    - `armor`는 바꾸지 않는다. 다음 재조립 때 바뀐다. 전투 상태를 새 객체로 바꿔 등록하지도 않는다.
    - 라이브 문서나 무기가 없거나, 계산 또는 등록이 던지면 오류를 기록하고 `undefined`를 돌려준다. 이때 소지품과 전투 상태는 그대로다.
    - `markObjectDirty`가 던지면 오류만 기록하고 새 문서를 돌려준다. 이미 떨어뜨린 상태이기 때문이다.
    - 격리와 로그는 `ws/isolate.ts`의 `isolateCall`, `safeLogError`를 쓴다.
  - [x] T4.3 — Pass dropWeapon through the attack command and player attack
    - 폴더: `packages/server/src/`
    - `ws/handlers/combatHandlerDeps.ts`: `AttackHandlerDeps`에 선택 필드 `dropWeapon`을 더한다.
    - `ws/handlers/attack.ts`의 `executeAttack`, `ws/handlers/attackPlayer.ts`의 `strikeVictim`에서 문맥에 싣는다.
    - `ws/combatCommandDeps.ts`의 `assembleCombatCommands`: `parts.spellWorld.markObjectDirty`로 함수를 만들어 넘긴다.
  - [x] T4.4 — Pass dropWeapon through the combat tick
    - 폴더: `packages/server/src/`
    - `combat/combatTick.ts`: `CombatTickDeps`에 선택 필드를 더하고 `ResolveContext`에 싣는다.
    - `ws/tickHandlerWiring.ts`: `CombatTickParts`에 `markObjectDirty`를 더하고 함수를 만들어 넘긴다.
    - `ws/liveWorldWiring.ts`: 틱 조립에 `itemDeps.markObjectDirty`를 넘긴다.
  - [x] T4.5 — Add live world integration tests for all three attack paths
    - 새 파일: `packages/server/src/ws/weaponDropLiveWorld.integration.test.ts`
    - 하네스와 굴림은 `weaponProficiencyLiveWorld.integration.test.ts`, 사람 공격은 `pvpLiveWorld.integration.test.ts`, 같은 라운드 사망은 `creatureTickLiveWorld.deathDrop.integration.test.ts`를 참고한다.
  - [x] T4.6 — Add a reconnect persistence integration test
    - 새 파일: `packages/server/src/ws/weaponDropLiveWorld.save.integration.test.ts`
    - `weaponProficiencyLiveWorld.save.integration.test.ts`처럼 실제 소켓과 저장소로 다시 접속한다.
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run weaponDrop`이 통과한다.
  - [x] 단위 테스트: 무기가 소지품의 같은 위치에 `equipped: false`, `slot: null`로 남고 다른 물건은 그대로다. 저장 표시는 새 문서로 한 번 불린다.
  - [x] 단위 테스트: 넘긴 전투 상태 객체의 `weapon`이 `null`이고 `thaco`가 맨손으로 새로 조립한 값과 같다. `armor`는 그대로다.
  - [x] 단위 테스트: 살기충전(PSLAYE) 중이면 새 `thaco`가 살기충전이 없을 때보다 정확히 3 작다.
  - [x] 단위 테스트: 라이브 문서 없음, 든 무기 없음, 조립 예외, 등록 예외에서 각각 오류를 기록하고 `undefined`를 돌려준다. 소지품과 전투 상태는 그대로고 저장 표시는 없다.
  - [x] 단위 테스트: 저장 표시가 던져도 함수는 던지지 않고 오류를 기록하며 새 문서를 돌려준다.
  - [x] 통합 테스트: 공격 명령, 자동 반격, 사람 공격에서 각각 무기가 착용 해제되고, 다시 무장하지 않은 다음 공격이 맨손 굴림을 쓴다.
  - [x] 통합 테스트: 반격에서 무기를 떨어뜨리고 같은 라운드에 죽으면, 부활 뒤 무기가 소지품에 있고 죽은 방 바닥에는 없다.
  - [x] 저장 테스트: 다시 접속한 뒤 받은 `inventory:snapshot`에서 무기가 `equipped: false`, `slot: null`이다.
  - [x] 전체 검사가 통과한다.
- **Done**: e3f88e68f3e444835e6fbd7cad03f375e5004bbd
- **Commit**: `feat(server): 공격 실수로 떨어뜨린 무기의 착용을 푼다`
  ```
  무기는 소지품의 같은 자리에 남고 다음 타격부터 맨손으로 싸운다.
  공격 명령, 자동 반격, 사람 공격에 똑같이 적용한다.
  처리에 실패하면 오류를 기록하고 무기를 든 채 전투를 계속한다.
  ```

### [x] Story 5: 명령 공격에서 무기 떨굼을 본인에게 알린다
- **Type**: tdd
- **Goal**: 몬스터 공격과 사람 공격의 응답에 소지품 변경과 떨굼 알림을 정해진 순서로 넣는다(G3, G4).
- **Tasks**:
  - [x] T5.1 — Add failing order tests for monster and player attacks
    - 폴더: `packages/server/src/ws/handlers/`
    - 파일: `attack.execution.test.ts`, `attack.pvp.test.ts`, `attack.pvpDeath.test.ts`
    - `attack.testutil.ts`의 `SetupOptions`에 선택 필드 `dropWeapon`을 더해 주입한다. 이미 있는 단언은 고치지 않는다.
  - [x] T5.2 — Add weaponDropEvents to build the two notices from an outcome
    - 새 파일: `packages/server/src/ws/weaponDropNotice.ts`, `weaponDropNotice.test.ts`
    - `outcome.droppedWeapon`이 있으면 `[inventory:updated, combat:weaponDropped]`, 없으면 빈 배열을 돌려준다. 물건은 `toInventoryItemView`로 바꾼다.
  - [x] T5.3 — Insert the notices after the attack result in all command paths
    - `packages/server/src/ws/handlers/attack.ts`의 `finishAttack`: `combat:attacked`와 `character:stats` 사이.
    - `packages/server/src/ws/handlers/attackPlayer.ts`의 `finishSurvivedPvp`, `pushAttackerDeathEvents`: `combat:pvpAttacked`와 `character:stats` 사이. `outcome`을 인자로 넘긴다.
    - 공격자를 다시 읽지 못하는 갈래는 지금처럼 오류만 보낸다.
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/ws/handlers/attack src/ws/weaponDropNotice.test.ts`가 통과한다.
  - [x] 몬스터 공격 테스트가 순서 `combat:attacked` → `inventory:updated` → `combat:weaponDropped` → `character:stats`를 정확히 검사한다.
  - [x] 사람 공격 테스트가 `combat:pvpAttacked`로 시작하는 같은 순서를 상대가 산 경우와 죽은 경우 모두 검사한다.
  - [x] 상대가 죽은 경우 공격자가 이 알림들을 상대의 사망 알림보다 먼저 받는 테스트가 있다. 다중공격에서 먼저 떨어뜨리고 뒤의 타격으로 죽인다.
  - [x] 상대와 관찰자가 `inventory:updated`와 `combat:weaponDropped`를 받지 않는 테스트가 있다.
  - [x] 떨굼 함수가 `undefined`를 돌려주면 두 알림이 없고 공격 결과와 `character:stats`는 그대로 나가는 테스트가 있다.
  - [x] 전체 검사가 통과한다.
- **Done**: 1414ba2679b6760c3a9d9a71304cf5b7711c504d
- **Commit**: `feat(server): 공격 명령 응답에 무기 떨굼 알림을 넣는다`
  ```
  공격 결과 뒤에 소지품 변경과 떨굼 알림을 본인에게만 보낸다.
  ```

### [ ] Story 6: 자동 반격에서 무기 떨굼을 본인에게 알린다
- **Type**: tdd
- **Goal**: 자동 반격으로 무기를 떨어뜨린 사람에게 라운드 결과 바로 뒤에 알린다(G3, G4).
- **Tasks**:
  - [ ] T6.1 — Add failing notifier tests for counterattack drops
    - 파일: `packages/server/src/ws/combatRoundNotifier.test.ts`, `combatRoundNotifier.testutil.ts`
  - [ ] T6.2 — Send weaponDropEvents after each recipient's combat:round
    - 파일: `packages/server/src/ws/combatRoundNotifier.ts`의 `notifyRound`
    - `report.counters`에서 그 사람의 결과를 찾아, 그 사람의 `combat:round` 바로 뒤에 보낸다. `isolate`로 사람마다 격리하고 `combat:round` 전송과도 따로 격리한다.
    - `character:stats` 수신자 계산(`computeRoundAudience`)은 바꾸지 않는다.
    - 파일 머리의 전송 순서 주석에 이 단계를 더한다.
  - [ ] T6.3 — Extend the live world tests with counterattack notices
    - 파일: `packages/server/src/ws/weaponDropLiveWorld.integration.test.ts`
- **Completion Criteria**:
  - [ ] `pnpm --filter server exec vitest run combatRoundNotifier weaponDropLiveWorld`가 통과한다.
  - [ ] 체력이 바뀐 사람은 `combat:round` → `inventory:updated` → `combat:weaponDropped` → `character:stats` 순서로 받는 테스트가 있다.
  - [ ] 체력, 도력, 경험치가 바뀌지 않은 사람은 두 알림을 받고 `character:stats`는 받지 않는 테스트가 있다.
  - [ ] 같은 라운드에 죽으면 두 알림이 사망 공지, 부활 방 `world:room`, 사망 `inventory:snapshot`보다 먼저 오는 테스트가 있다.
  - [ ] 여러 명이 반격할 때 떨어뜨린 본인만 두 알림을 받고, 방의 다른 사람은 받지 않는 테스트가 있다.
  - [ ] 떨굼 처리에 실패한 반격은 두 알림 없이 `combat:round`를 보내고 라운드를 끝까지 진행하는 테스트가 있다.
  - [ ] 한 사람의 알림 전송이 던져도 다른 사람의 알림과 이후 단계가 진행되는 테스트가 있다.
  - [ ] 전체 검사가 통과한다.
- **Commit**: `feat(server): 자동 반격에서 무기를 떨어뜨리면 본인에게 알린다`
  ```
  라운드 결과 바로 뒤에 보내므로 같은 라운드에 죽어도 사망 알림보다 먼저 온다.
  ```
