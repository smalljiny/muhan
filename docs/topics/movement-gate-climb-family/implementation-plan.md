# Implementation Plan: movement-gate-climb-family

## Overview

이동 게이트 표에 stub으로 남은 등반(13)과 패거리결혼(18~20)을 원본 `move()`(command2.c:443-465·526-549)대로 강제해 #199를 닫는다. 먼저 이동 게이트와 도망 후보 필터가 따로 가진 몸 조건 판정(무소지·성별·비행)을 공용 술어로 모으고(Story 1), 패거리결혼 거부 게이트와 `RoomNode.special`을 더한다(Story 2). 등반은 거부가 아니라 낙상 굴림·피해·사망을 일으키는 부수효과 단계다. 그래서 순수 판정 모듈(Story 3) → 와이어 이벤트·클라이언트 문구(Story 4) → 사망 통지 공용 헬퍼 추출(Story 5) → 낙상 피해 반영 헬퍼(Story 6) → 이동 의존 조립 경로(Story 7) → `tryMove` 등반 단계·결과 판별 유니온·핸들러 응답(Story 8) 순서로 쌓는다. Story마다 커밋 하나이며 따로 검증할 수 있다. 기준 문서 `docs/specs/movement-rooms.md`·`docs/specs/transport-protocol.md` 갱신(투명 필터의 의도된 차이 포함)은 이 계획의 Story 범위가 아니다. 구현이 끝난 뒤 참조 문서 단계에서 반영한다.

### 계획에서 확정한 조립·설계 결정

| # | 항목 | 결정 |
|---|------|------|
| P1 | `revival.presence` 바인딩 (스펙 조립 메모 1) | `createMoveDeps`가 `base.tryMoveDeps.broadcastLeave`·`base.tryMoveDeps.broadcastJoin` 두 참조로 `{ broadcastLeave, broadcastJoin }` 객체를 만들어 `fall.revival.presence`로 넘긴다. `AttackHandlerDeps.presence`(`broadcastVisibility`만 가짐)는 넓히지 않는다. 두 참조는 liveWorldWiring의 presence 방송기 인스턴스와 같다(liveWorldWiring.ts:583-584). |
| P2 | `climbRng`·`applyFall` 채우는 위치 (스펙 조립 메모 2) | `tryMove.ts`가 `TryMoveBaseDeps = Omit<TryMoveDeps, 'climbRng' \| 'applyFall'>`를, `move.ts`가 `MoveBaseDeps = Omit<MoveHandlerDeps, 'fall' \| 'tryMoveDeps'> & { readonly tryMoveDeps: TryMoveBaseDeps }`를 내보낸다. liveWorldWiring은 타입 주석만 base 타입으로 바꾼다(줄 수 불변). `ws/moveWiring.ts`의 `createMoveDeps(base, attackDeps)`가 `tryMoveDeps: { ...base.tryMoveDeps, climbRng: attackDeps.rng, applyFall: createApplyFall(...) }`와 `fall`을 채우고, `commandRegistryDeps.ts:60`이 이 함수를 부른다. 도망(`fleeWiring`)·아이템 사용(`assembleItemUseDeps`)·정보(`assembleInfoDeps`)는 base를 그대로 받도록 매개변수 타입을 `TryMoveBaseDeps`/`MoveBaseDeps`로 좁힌다. |
| P3 | 전투상태 없을 때 등반 출구 판정 | `tryMove.ts`의 출구 탐색 `resolveExit`를 `findMoveExit(sourceRoom, selector)`로 내보낸다. 핸들러는 `combatRegistry.get(id)`가 없을 때만 출발 방·출구를 미리 해석하고, 출구가 `isClimbRollRequired(exit, flags)`면 `error{internal}`을 반환한다. 그 밖에는 `TryMoveActor.hpCurrent`에 라이브 문서 `hpCurrent`를 싣는다. 이 값은 등반 단계가 발동하지 않는 출구에서는 읽히지 않는다. |
| P4 | `applyFall`의 actor 인자 | `{ characterId, currentRoomId, flags }`(`FallActor`)를 받는다. flags는 핸들러가 이동 시각으로 합성한 스냅샷이며, 관찰자 투명 필터(`isInvisibleTo`)가 이 값을 읽는다(hide.ts:58-88 선례). |
| P5 | 몸 조건 술어 형태 | 모두 boolean이다: `isNakedBlocked(exit, carriedWeight)`, `isFemaleOnlyBlocked(exit, gender)`, `isMaleOnlyBlocked(exit, gender)`, `isFlightBlocked(exit, flags)`. 성별은 게이트 문구가 두 갈래라 술어도 두 개로 둔다. 등반은 이동용 `isClimbRollRequired`(climb.ts, `XCLIMB ∨ XREPEL`)와 도망용 `isFleeClimbBlocked`(flee.ts, `XCLIMB ∨ XDCLIM`)로 이름을 나눈다(D6·D7). |
| P6 | 낙상 이벤트 스키마 위치 | `events.ts`가 700줄이라 `doorEvents.ts` 선례대로 `packages/shared/src/protocol/fallEvents.ts`에 두고 `events.ts` 유니온에는 두 줄만 더한다(병렬 토픽과 겹치는 부분을 줄인다). |
| P7 | `PROTOCOL_VERSION` | develop의 현재 값보다 하나 올린다. 계획 시점의 develop 값은 36이므로 37이다. 병렬 토픽이 먼저 병합되면 develop을 병합한 뒤 그 다음 값으로 올린다. |

## Spec Reference
> Based on: `docs/topics/movement-gate-climb-family/spec.md`

## Story List

### [x] Story 1: 이동·도망 몸 조건 판정을 공용 술어로 모은다
- **Type**: refactor
- **Goal**: 무소지·성별·비행 판정을 boolean 술어로 뽑아 이동 게이트와 도망 `isBodyBlocked`가 함께 쓰게 하고, 도망 등반 판정에 `isFleeClimbBlocked` 이름을 붙인다. 동작은 바뀌지 않는다(스펙 목표 3, D6·D7).
- **Tasks**:
  - [x] T1.1 — Extract body-condition predicates in moveGates.ts
    - `isNakedBlocked(exit, carriedWeight)`: `XNAKED ∧ carriedWeight > 0`
    - `isFemaleOnlyBlocked(exit, gender)`: `XFEMAL ∧ gender === MOVE_GATE_MALE`
    - `isMaleOnlyBlocked(exit, gender)`: `XMALES ∧ gender !== MOVE_GATE_MALE`
    - `isFlightBlocked(exit, flags)`: `XFLYSP ∧ ¬PFLYSP`
    - `isTimeBlocked` 옆에 두고 JSDoc에 "이동 게이트와 도망 후보 필터가 공유" 를 적는다
  - [x] T1.2 — Rewrite nakedGate, genderGate, flightGate on the predicates
    - 문구와 평가 순서(XFEMAL 먼저)는 그대로 둔다
  - [x] T1.3 — Rewrite flee isBodyBlocked on the predicates and add isFleeClimbBlocked
    - `world/flee.ts`에 `export function isFleeClimbBlocked(exit, flags)` = `(XCLIMB ∨ XDCLIM) ∧ ¬PLEVIT`(command7.c:42-43)
    - 순서는 원본대로 유지: 등반 → 무소지 → XFEMAL → XMALES → 비행
  - [x] T1.4 — Add unit tests for each predicate in moveGates.body.test.ts
    - 술어마다 참·거짓 경계(무게 0/1, gender 1/2/undefined, PFLYSP 유무, PLEVIT 유무, XDCLIM 단독)
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/world/moveGates.body.test.ts` 통과
  - [x] 기존 동작 보존: `pnpm --filter server exec vitest run src/world/moveGates.test.ts src/world/flee.test.ts src/ws/handlers/flee.test.ts`가 테스트 파일 수정 없이 통과한다(`git diff --name-only -- packages/server/src/world/moveGates.test.ts packages/server/src/world/flee.test.ts packages/server/src/ws/handlers/flee.test.ts` 출력 없음)
  - [x] `grep -n 'hasFlag(exit.flags, XNAKED)\|hasFlag(exit.flags, XFLYSP)' packages/server/src/world/flee.ts`가 출력 없이 exit 1로 끝난다(도망이 공용 술어만 쓴다)
  - [x] `pnpm --filter server type-check`·`pnpm --filter server lint` 통과
  - [x] `git diff --name-only -- legacy/muhan packages/port data/world` 출력 없음
  - [x] `wc -l < packages/server/src/ws/liveWorldWiring.ts` 출력이 797 이하
- **Done**: ce10913c2012d391d0a17672c2086a100b186570
- **Commit**: `refactor(server): 이동·도망 몸 조건 판정을 공용 술어로 모은다`

### [x] Story 2: 패거리·패거리 전용·결혼 이동 게이트를 강제한다
- **Type**: tdd
- **Goal**: 목적지 측 `패거리결혼` stub을 원본 순서·class 면제·문구대로 거부하는 세 게이트로 바꾸고, 방 노드에 `special`을 싣는다(스펙 목표 2, §3.2, D4·D5).
- **Tasks**:
  - [x] T2.1 — Add optional special field to RoomNode and load it in loadWorldGraph
    - `packages/shared/src/worldGraph.ts` `RoomNode`에 `special?: number`(JSDoc: 원본 `room.special`, 패거리 전용·결혼 게이트가 읽음, 소비자는 `?? 0`)
    - `packages/server/src/world/worldGraph.ts` `RawRoom`에 `special?: number`, `toRoomNode`에서 `special: raw.special ?? 0`(lolevel 선례)
    - `worldGraph.test.ts`에 `special` 있음/없음 적재 케이스 추가
  - [x] T2.2 — Add family/marriage constants and familyId to MoveGateActor
    - room flag `RFAMIL = 37`·`RONFML = 38`·`RONMAR = 40`(mtype.h:338·339·341), `MOVE_GATE_CLASS.DM = 12`(mtype.h:105)
    - `MoveGateActor.familyId: number`(= `family?.id ?? 0`, 원본 `daily[DL_EXPND].max`). `PFAMIL`은 합성 flags에서 읽는다
    - `MOVE_GATE_CLASS.DM`이 `combat/constants.ts`의 DM 값과 같음을 단언하는 테스트(기존 class 상수 단언 관례)
  - [x] T2.3 — Implement familyGate, familyOnlyGate, marriageGate in moveGates.ts
    - 18 패거리: `RFAMIL ∧ ¬PFAMIL` → "그곳에는 패거리 가입자만 갈 수 있습니다"(class 면제 없음)
    - 19 패거리 전용: `class < DM ∧ RONFML ∧ familyId ≠ (special ?? 0)` → "그곳은 당신이 갈수 없는 곳입니다"
    - 20 결혼: `class < DM ∧ RONMAR ∧ 0 ≠ (special ?? 0)` → "그곳은 사유지입니다"(결혼 번호 0·초대 목록 없음, D4)
    - targetRoom undefined는 통과(capacityGate 방어 관례)
    - `MOVE_DESTINATION_GATES`의 `패거리결혼` 항목을 `패거리`·`패거리전용`·`결혼` 세 항목으로 교체
  - [x] T2.4 — Pass familyId through TryMoveActor and the move handler
    - `TryMoveActor`의 `Pick<MoveGateActor, …>`에 `'familyId'` 추가, `tryMove`의 `gateInput.actor`에 실음
    - `ws/handlers/move.ts`가 `familyId: live.character.family?.id ?? 0`을 싣는다
    - `TryMoveActor`를 만드는 테스트 픽스처(`tryMove.test.ts`·`worldRuntime.test.ts`·`e2eAttackRoute.test.ts` 등)에 `familyId: 0` 추가
  - [x] T2.5 — Add gate unit tests in moveGates.family.test.ts
    - 패거리: PFAMIL 없음 거부, 있음 통과, class DM 이상도 거부(면제 없음)
    - 패거리 전용: DM 미만·`familyId ≠ special` 거부, `familyId = special = 0` 통과, DM 이상 통과
    - 결혼: `special = 0` 통과, `special ≠ 0` DM 미만 거부, DM 이상 통과
    - 정원 거부가 패거리보다 먼저인 순서, 세 게이트 사이 순서(18 → 19 → 20)
    - `MOVE_GATE_ORDER`·`MOVE_DESTINATION_GATE_ORDER` 순서 테스트를 `['레벨','정원','패거리','패거리전용','결혼']`로 갱신
  - [x] T2.6 — Add handler test that familyId reaches the gate
    - 핸들러 경로로 `family: { id: 3 }` 캐릭터가 `RONFML`·`special = 3` 방은 통과하고 `special = 4` 방은 `error{rule_rejected, "그곳은 당신이 갈수 없는 곳입니다"}`
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/world/moveGates.family.test.ts src/world/moveGates.test.ts src/world/worldGraph.test.ts src/world/tryMove.test.ts src/ws/handlers/move.test.ts` 통과
  - [x] `grep -n "'패거리결혼'" packages/server/src/world/moveGates.ts`가 출력 없이 exit 1로 끝난다
  - [x] `pnpm type-check`·`pnpm lint` 통과(shared·server 모두)
  - [x] `pnpm --filter server test`·`pnpm --filter shared test` 통과
  - [x] `git diff --name-only -- legacy/muhan packages/port data/world` 출력 없음
  - [x] `wc -l < packages/server/src/ws/liveWorldWiring.ts` 출력이 797 이하
- **Done**: 428d17418bdff71d821106c794796342a3f93edf
- **Commit**: `feat(server): 패거리·패거리 전용·결혼 이동 게이트를 강제한다`
  ```
  도착 방 RFAMIL·RONFML·RONMAR 플래그를 원본 순서와 DM 면제대로 거부한다.
  결혼 번호와 초대 목록은 포트에 없어 미혼 기본값(0)과 초대 파일 없음으로 판정한다.
  방 노드에 special을 싣는다.
  ```

### [x] Story 3: 등반 낙상 판정 순수 모듈을 추가한다
- **Type**: tdd
- **Goal**: 등반 발동 조건·낙상 저항·굴림·피해·사망 판정을 부수효과 없는 `world/climb.ts`로 옮긴다(스펙 §3.1 첫 항목, D8).
- **Tasks**:
  - [x] T3.1 — Add XREPEL and OCLIMB constants
    - `moveGates.ts`의 `XCLIMB`·`XDCLIM` 옆에 `export const XREPEL = 9`(mtype.h:538)
    - `world/hexFlags.ts` object flag 절의 `ONOTAK = 17` 앞에 `export const OCLIMB = 16`(mtype.h:492)
    - `XCLIMB`·`XDCLIM` JSDoc의 "#199 후속" 표현을 이동 등반 단계 사용으로 고친다
  - [x] T3.2 — Implement isClimbRollRequired and fallResistance in world/climb.ts
    - `isClimbRollRequired(exit, flags)` = `(XCLIMB ∨ XREPEL) ∧ ¬PLEVIT`(command2.c:443-444). XDCLIM 단독은 false(D8)
    - `fallResistance(dexterity, inventory)` = `bonusOf(dex) * 5 + Σ(item.equipped ∧ F_ISSET(item.flags, OCLIMB)) item.pdice * 3`(player.c:1270-1281)
    - inventory 인자는 `readonly { equipped; flags; pdice }[]` 최소 구조
  - [x] T3.3 — Implement resolveClimb returning ClimbOutcome
    - `export type ClimbRng = (min: number, max: number) => number`(CombatRng와 구조 동일, flee.ts `FleeRollRng` 선례)
    - `ClimbOutcome = {kind:'none'} | {kind:'hurt', damage, halts} | {kind:'died'}`, `FallOutcome = Exclude<ClimbOutcome, {kind:'none'}>`
    - 발동 안 하면 rng 0회·`none`. 발동하면 `fall = (XDCLIM ? 50 : 0) + 50 − fallResistance`, `rng(1,100) < fall`(strict) 1회. 낙상이면 `damage = rng(5, 15 + Math.trunc(fall / 10))` 1회. `hpCurrent ≤ damage`면 `died`, 아니면 `hurt{damage, halts: hasFlag(exit.flags, XCLIMB)}`. `fall ≤ 1`이어도 굴린다
  - [x] T3.4 — Add climb.test.ts with fast-check damage range property
    - 출구 조합별 발동(XCLIMB·XREPEL 발동, XDCLIM 단독 미발동, XDCLIM 가산 +50), PLEVIT 면제
    - `fallResistance`: dex 보너스, OCLIMB 착용품만 합산, 미착용 OCLIMB·착용 비-OCLIMB 제외
    - 굴림 경계 `rng = fall − 1` 낙상 / `rng = fall` 무사, rng 호출 횟수(0·1·2회)와 인자
    - 피해 범위 `[5, 15 + trunc(fall/10)]` fast-check property, `hpCurrent = damage` 사망 / `damage + 1` 부상 경계
    - `halts`: XCLIMB true, XREPEL만 false, XCLIMB+XREPEL true
    - `OCLIMB === 16`·`XREPEL === 9` 단언
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/world/climb.test.ts` 통과
  - [x] `grep -n "from '../ws\|from '../combat" packages/server/src/world/climb.ts`가 출력 없이 exit 1로 끝난다(world 계층 규약)
  - [x] `pnpm --filter server type-check`·`pnpm --filter server lint` 통과
  - [x] `pnpm --filter server test` 통과
  - [x] `git diff --name-only -- legacy/muhan packages/port data/world` 출력 없음
  - [x] `wc -l < packages/server/src/ws/liveWorldWiring.ts` 출력이 797 이하
- **Done**: f065466c69177ad91a68d9d4ff9b0c2d88fa627d
- **Commit**: `feat(server): 등반 낙상 판정 순수 모듈을 추가한다`

### [x] Story 4: 낙상 본인·관찰자 이벤트와 클라이언트 문구를 추가한다
- **Type**: tdd
- **Goal**: `world:fell`·`world:fellObserved` 와이어 이벤트와 `PROTOCOL_VERSION` 증가, 클라이언트 원본 문구 렌더링을 더한다(스펙 목표 4, §3.3, D9).
- **Tasks**:
  - [x] T4.1 — Add fallEvents.ts with world:fell and world:fellObserved schemas
    - `world:fell{ outcome: {kind:'hurt', damage: int ≥ 1} | {kind:'died'} }` — 본인에게만
    - `world:fellObserved{ actor: occupantRef, died: boolean }` — 출발 방의 본인 뺀 점유자에게, 투명 필터 적용(머리말에 수신 범위 기록)
    - 상태 이벤트라 correlationId 없음. `strictObject` 사용
  - [x] T4.2 — Register both schemas in the events.ts union and protocol index
    - `events.ts` 유니온에 두 줄과 주석 한 줄, 필요하면 `index.ts` 재수출
  - [x] T4.3 — Bump PROTOCOL_VERSION by one from the develop value
    - `version.ts`·`version.test.ts`·`index.test.ts`의 값을 develop 현재 값 + 1로(계획 시점 36 → 37)
  - [x] T4.4 — Add schema tests in events.fall.test.ts
    - 정상 형태 통과, damage 0·소수·음수 거부, 미정의 키 거부, correlationId 거부, died 누락 거부
  - [x] T4.5 — Render fall events in describeEvent.ts
    - 본인 hurt "당신은 구덩이에 떨어져서 {damage} 만큼의 상처를 입었습니다", died "당신은 죽음이 다가오는것같은 느낌이 듭니다."
    - 관찰자 "{name}이(가) 구덩이에 떨어졌습니다." / "{name}이(가) 구덩이에 떨어져서 죽었습니다."
  - [x] T4.6 — Classify both events in combatLogFilter and errorLifetime tables
    - `COMBAT_LOG_TYPES`: 둘 다 false(이벤트 로그)
    - `CLEARS_TRANSIENT_ERROR`: `world:fell` true(본인 이동 결과, `world:stealthFailed` 선례), `world:fellObserved` false(타인 통지, `world:hideObserved` 선례)
    - 각 표 테스트(`combatLogFilter.test.ts`·`errorLifetime.test.ts`)와 `describeEvent.test.ts`에 케이스 추가
- **Completion Criteria**:
  - [x] `pnpm --filter shared exec vitest run src/protocol/events.fall.test.ts src/protocol/version.test.ts src/protocol/index.test.ts` 통과
  - [x] `pnpm --filter client exec vitest run src/components/describeEvent.test.ts src/components/combatLogFilter.test.ts src/transport/errorLifetime.test.ts` 통과
  - [x] `packages/shared/src/protocol/version.ts`의 `PROTOCOL_VERSION`이 이 Story 커밋 시점 develop 값 + 1이다(`git show develop:packages/shared/src/protocol/version.ts`와 비교)
  - [x] `pnpm type-check`·`pnpm lint`·`pnpm test` 통과
  - [x] `git diff --name-only -- legacy/muhan packages/port data/world` 출력 없음
  - [x] `wc -l < packages/server/src/ws/liveWorldWiring.ts` 출력이 797 이하
- **Done**: 2e85bebf623c1ac46fd2a48765c2b7070600b38c
- **Commit**: `feat(shared): 낙상 본인·관찰자 이벤트와 클라이언트 문구를 추가한다`
  ```
  world:fell(본인)과 world:fellObserved(출발 방 관찰자)를 더하고 클라이언트가
  원본 문구로 그린다. 서버 이벤트 유니온이 늘어 PROTOCOL_VERSION을 올린다.
  ```

### [x] Story 5: 플레이어 사망 통지 순서를 공용 헬퍼로 뽑는다
- **Type**: refactor
- **Goal**: health-pulse의 `handleDeath`(healthPulseWiring.ts:160-194)를 `ws/playerDeathNotice.ts`로 옮겨 낙상 사망이 같은 사망 seam·통지 순서를 쓸 수 있게 한다. health-pulse 동작은 바뀌지 않는다(D2).
- **Tasks**:
  - [x] T5.1 — Create ws/playerDeathNotice.ts with notifyPlayerDeath helper
    - 의존: `liveRegistry`(`get`), `firePlayerDeath`, `resolveRoomById`, `sendToCharacter`, `sendToRoom`, `revival`(`resolveCharacterName`·`resolveActorFlags`·`presence`)
    - 인자: `{ characterId, state, room, now }`, `logError`, 로그 접두어 `label`
    - 순서: `firePlayerDeath(state, room, now)`(killer 없음) → 라이브 재조회(없으면 `${label}: 사망 처리 뒤 라이브 엔트리 없음` 로그 후 종료) → 부활 알림 → `inventory:snapshot{death}` → 사망한 방 `world:room` → 부활 문서 `character:stats`. 네 전송은 각각 격리하고 실패 로그는 `${label} 통지 실패(${step})`
  - [x] T5.2 — Replace handleDeath in healthPulseWiring.ts with the helper
    - `label = 'health-pulse'`로 불러 기존 로그 문구를 그대로 유지한다
  - [x] T5.3 — Add playerDeathNotice.test.ts for order, isolation, and missing entry
    - 송신 순서, 한 단계 throw 뒤 나머지 송신, 라이브 엔트리 없음 시 송신 0건과 로그
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/ws/playerDeathNotice.test.ts` 통과
  - [x] health-pulse 동작 보존: `pnpm --filter server exec vitest run src/ws/healthPulseWiring.test.ts src/ws/healthPulseLiveWorld.integration.test.ts src/ws/healthPulseLiveWorld.deathDrop.integration.test.ts`가 테스트 파일 수정 없이 통과한다(`git diff --name-only -- 'packages/server/src/ws/healthPulse*.test.ts'` 출력 없음)
  - [x] `grep -n 'function handleDeath' packages/server/src/ws/healthPulseWiring.ts`가 출력 없이 exit 1로 끝난다
  - [x] `pnpm --filter server type-check`·`pnpm --filter server lint`·`pnpm --filter server test` 통과
  - [x] `git diff --name-only -- legacy/muhan packages/port data/world` 출력 없음
  - [x] `wc -l < packages/server/src/ws/liveWorldWiring.ts` 출력이 797 이하
- **Done**: 1125ff7aa5324f609f5fc44ad52119ad6ec89b82
- **Commit**: `refactor(server): 플레이어 사망 통지 순서를 공용 헬퍼로 뽑는다`

### [x] Story 6: 낙상 피해 반영과 관찰자 통지 헬퍼를 추가한다
- **Type**: tdd
- **Goal**: `applyFall` 구현 `ws/climbFall.ts`를 만들어 낙상 피해를 전투상태·라이브 문서·영속 마킹에 동기화하고 관찰자에게 `world:fellObserved`를 보낸다(스펙 §3.1 `applyFall`, D11).
- **Tasks**:
  - [x] T6.1 — Implement createApplyFall in ws/climbFall.ts
    - 의존: `liveRegistry`(`get`·`register`), `combatRegistry`(`get`), `markCharacterDirty`, `resolveRoomById`, `resolveCharacterName`, `resolveActorFlags`, `sendToRoom`, `logger`
    - 반환 `(actor: FallActor, outcome: FallOutcome) => void`, `FallActor = { characterId; currentRoomId; flags }`(타입은 Story 3의 `world/climb.ts`에 두고 `ws/climbFall.ts`·`world/tryMove.ts`가 import한다. `world/`가 `ws/`에 의존하지 않는 계층 규약)
    - 부상: `state.hpCurrent -= damage` in-place(playerState carve-out) → 라이브 재조회 → `applyVitals(live.character, state)`로 등록·마킹 → 관찰자 `world:fellObserved{died:false}`
    - 사망: `state.hpCurrent = 0` → 관찰자 `world:fellObserved{died:true}`. 되쓰기·마킹 없음(사망 seam이 부활 문서를 마킹)
    - 전투상태·라이브 엔트리가 없으면 로그만 남기고 반환(throw 없음)
  - [x] T6.2 — Send fellObserved with the hideObserved recipient filter
    - 출발 방(`resolveRoomById(actor.currentRoomId)`) 점유자 중 본인 제외. actor flags에 PINVIS가 있으면 수신자별 `isInvisibleTo`로 거른다. 이름 미해석이면 생략. 송신 실패는 격리
  - [x] T6.3 — Add climbFall.test.ts covering hurt, died, and filters
    - 부상 뒤 전투상태 hpCurrent 감소, 라이브 문서 hpCurrent 일치, 마킹 1회, 관찰자 이벤트 형태
    - 사망 뒤 hpCurrent 0, 등록·마킹 0회, `died:true` 통지
    - 투명 행위자: PDINVI 관찰자만 수신. 본인 제외. 전투상태 없음 시 송신 0건·로그
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/ws/climbFall.test.ts` 통과
  - [x] `pnpm --filter server type-check`·`pnpm --filter server lint`·`pnpm --filter server test` 통과
  - [x] `git diff --name-only -- legacy/muhan packages/port data/world` 출력 없음
  - [x] `wc -l < packages/server/src/ws/liveWorldWiring.ts` 출력이 797 이하
- **Done**: db575c67aa886feb68b7460fe3f1eba933446ddd
- **Commit**: `feat(server): 낙상 피해 반영과 관찰자 통지 헬퍼를 추가한다`

### [x] Story 7: 이동 의존에 낙상 조립 경로를 더한다
- **Type**: tdd
- **Goal**: 결정 P1·P2대로 `TryMoveDeps`에 `climbRng`·`applyFall`을, `MoveHandlerDeps`에 `fall`을 더하고 `createMoveDeps`가 공격 의존의 같은 인스턴스로 채운다. liveWorldWiring은 타입 주석만 바뀌고 이동 동작은 바뀌지 않는다(D12).
- **Tasks**:
  - [x] T7.1 — Add climbRng, applyFall, and TryMoveBaseDeps to tryMove.ts
    - `TryMoveDeps.climbRng: ClimbRng`, `TryMoveDeps.applyFall: (actor: FallActor, outcome: FallOutcome) => void`
    - `export const noopApplyFall`(noopReleaseStealth 선례), `export type TryMoveBaseDeps = Omit<TryMoveDeps, 'climbRng' | 'applyFall'>`
    - 이 Story에서는 `tryMove` 본문이 두 필드를 부르지 않는다
  - [x] T7.2 — Add MoveFallDeps, fall field, and MoveBaseDeps to move.ts
    - `MoveFallDeps`: `liveRegistry`(`get`·`register`), `combatRegistry`(`get`), `firePlayerDeath`, `sendToCharacter`, `sendToRoom`, `revival`(`resolveCharacterName`·`resolveActorFlags`·`presence`·`resolveRoomById`), `logger`
    - `export type MoveBaseDeps = Omit<MoveHandlerDeps, 'fall' | 'tryMoveDeps'> & { readonly tryMoveDeps: TryMoveBaseDeps }`
  - [x] T7.3 — Create ws/moveWiring.ts with createMoveDeps(base, attackDeps)
    - `revival.presence = { broadcastLeave: base.tryMoveDeps.broadcastLeave, broadcastJoin: base.tryMoveDeps.broadcastJoin }`(P1)
    - `revival.resolveRoomById = base.tryMoveDeps.resolveRoom`, 이름·flags 리졸버는 base 참조
    - `fall`의 레지스트리·사망 seam·송신기·logger는 `attackDeps`의 같은 인스턴스
    - `tryMoveDeps = { ...base.tryMoveDeps, climbRng: attackDeps.rng, applyFall: createApplyFall({...}) }`(P2), `createApplyFall`의 마킹은 `base.markCharacterDirty`
  - [x] T7.4 — Switch wiring type annotations to the base types without adding lines
    - `liveWorldWiring.ts`: import 두 줄과 `readonly moveDeps`(:269)·`const tryMoveDeps`(:580)·`const moveDeps`(:592) 주석만 `TryMoveBaseDeps`/`MoveBaseDeps`로
    - `combatCommandDeps.ts:24`·`fleeWiring.ts:14` 매개변수 → `MoveBaseDeps`, `handlers/flee.ts:47` `FleeHandlerDeps.tryMoveDeps` → `TryMoveBaseDeps`, `itemUseDeps.ts:40` 매개변수 → `TryMoveBaseDeps`
    - `commandRegistryDeps.ts:60` → `move: createMoveDeps(wiring.moveDeps, wiring.attackDeps)`. itemUse·info는 `wiring.moveDeps`를 그대로 쓴다
  - [x] T7.5 — Update tests that build move handlers from wiring.moveDeps
    - `createMoveHandler(wiring.moveDeps)`·`{ move: wiring.moveDeps }` 사용처(`liveWorldWiring.test.ts`·`liveWorldWiring.visibility.test.ts`·`reconnectRevert.testutil.ts`·`fleeLiveWorld.integration.test.ts`)를 `createMoveDeps(wiring.moveDeps, wiring.attackDeps)`로
    - `commandRegistryDeps.test.ts`의 `toBe(wiring.moveDeps)` 단언(:54·:148)을 필드 참조 단언으로, `get.all.test.ts`의 가짜 wiring 보정
    - `TryMoveDeps`를 직접 만드는 테스트(`tryMove.test.ts`·`move.test.ts`·`router.test.ts`·`worldRuntime.test.ts`·`e2eAttackRoute.test.ts`)에 `climbRng`·`applyFall: noopApplyFall` 추가, `MoveHandlerDeps` 픽스처에 `fall` 추가
  - [x] T7.6 — Add moveWiring.test.ts asserting shared instances
    - `fall.firePlayerDeath`·`fall.combatRegistry`·`fall.sendToCharacter`·`fall.sendToRoom`이 `attackDeps`와 같은 참조
    - `fall.revival.presence.broadcastLeave/broadcastJoin`이 `base.tryMoveDeps`의 것과 같은 참조
    - `tryMoveDeps.climbRng === attackDeps.rng`, base의 나머지 tryMoveDeps 필드가 같은 참조
    - `createFleeDeps(base, attackDeps).tryMoveDeps === base.tryMoveDeps`(도망은 base 그대로)
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/ws/moveWiring.test.ts src/ws/commandRegistryDeps.test.ts src/ws/fleeWiring.test.ts` 통과
  - [x] 이동 동작 보존: `pnpm --filter server exec vitest run src/world/tryMove.test.ts src/ws/handlers/move.test.ts src/ws/liveWorldWiring.test.ts src/ws/liveWorldWiring.visibility.test.ts`가 픽스처 보정 외 단언 변경 없이 통과
  - [x] `wc -l < packages/server/src/ws/liveWorldWiring.ts` 출력이 797 이하
  - [x] `grep -n 'climbRng\|applyFall' packages/server/src/ws/liveWorldWiring.ts`가 출력 없이 exit 1로 끝난다(조립은 moveWiring만)
  - [x] `pnpm type-check`·`pnpm lint`·`pnpm --filter server test` 통과
  - [x] `git diff --name-only -- legacy/muhan packages/port data/world` 출력 없음
- **Done**: aa9c113438e65f6c2390d1ade4c3bab577be69c2
- **Commit**: `refactor(server): 이동 의존에 낙상 조립 경로를 더한다`
  ```
  이동 의존을 기본 묶음과 낙상 의존으로 나누고, 공격 의존의 사망 seam·굴림·
  레지스트리를 같은 인스턴스로 받아 채운다. 라이브 월드 조립은 타입 주석만 바뀐다.
  ```

### [ ] Story 8: 이동에 등반 낙상 단계를 연결한다
- **Type**: tdd
- **Goal**: `tryMove`가 출발 측 게이트 뒤·은신 단계 앞에서 낙상을 처리하고, 결과를 판별 유니온으로 돌려주며, 이동 핸들러가 원본 순서대로 응답·사망 통지를 보낸다(스펙 목표 1, §3.1, D1·D3·D10·D11).
- **Tasks**:
  - [ ] T8.1 — Move the 등반 step out of the departure gate array
    - `MOVE_DEPARTURE_GATES`의 `등반` stub과 남는 `passStub` 정의를 지운다
    - `MOVE_GATE_ORDER = [...출발 측, '등반', '은신', ...목적지 측]`. 순서 테스트 갱신
  - [ ] T8.2 — Add climb step and discriminated TryMoveResult to tryMove
    - `TryMoveActor`에 `hpCurrent`·`fallResistance` 추가
    - 순서: 출발 측 게이트 → `resolveClimb(..., deps.climbRng)` → `outcome.kind ≠ 'none'`이면 출발 방 점유 중 `deps.applyFall(actor, outcome)` 1회 → `died` 또는 `hurt{halts:true}`면 `{ok:false, kind:'fell', fall, stealth:'not-hidden'}`(은신 굴리지 않음) → 은신 단계 → 목적지 측 게이트
    - 결과: `{ok:true, arrivedRoom, stealth, fall}` / `{ok:false, kind:'rejected', reason, stealth, fall}` / `{ok:false, kind:'fell', …}`. `NO_EXIT`·출발 측 거부는 `fall: {kind:'none'}`. XREPEL 낙상 뒤 목적지 측 거부는 `rejected{fall: hurt}`
    - `resolveExit`를 `findMoveExit`로 내보낸다(P3)
  - [ ] T8.3 — Add tryMove.climb.test.ts for step order and result branches
    - 등반이 무소지 뒤·은신 앞(무소지 거부 시 climbRng 0회), XCLIMB 낙상 시 stealthRng 0회·재배치 없음
    - XREPEL 낙상 뒤 이동 성공 `ok:true{fall: hurt}`, 목적지 측 거부 `rejected{fall: hurt}`
    - `applyFall` 1회 호출 시점이 leave 방송 前이고 actor가 출발 방 점유자일 때, `none`이면 0회
    - 사망 `fell{died}`, XDCLIM 단독·PLEVIT은 등반 단계 미발동
  - [ ] T8.4 — Map tryMove results to responses in the move handler
    - 라이브 조회 직후 `deps.fall.combatRegistry.get(id)` → 있으면 `hpCurrent = state.hpCurrent`
    - 없으면 `findMoveExit`로 출구를 해석해 `isClimbRollRequired(exit, flags)`면 `error{internal}`, 아니면 라이브 문서 `hpCurrent`로 진행(P3). 상태를 새로 만들지 않는다
    - `fallResistance(live.character.stats[dexterity], live.inventory)`를 actor에 싣는다
    - 부상·중단 `[world:fell, character:stats]`, 부상·통과 `[world:fell, character:stats, (world:stealthFailed), world:room]`, 부상 뒤 거부 `[world:fell, character:stats, (world:stealthFailed), error]`. `character:stats`는 되쓰기 뒤 재조회한 라이브 문서로 만든다
    - 사망: `sendToCharacter(world:fell{died})` → `notifyPlayerDeath`(출발 방 = `tryMoveDeps.resolveRoom(live.character.currentRoom)`, `label = 'move-fall'`) → `undefined` 반환
    - 기존 거부는 `kind:'rejected'`로 좁혀 `result.reason`을 읽는다. `tryMove.test.ts`·`worldRuntime.test.ts`·`e2eAttackRoute.test.ts`의 `reason` 접근도 같이 좁힌다
  - [ ] T8.5 — Add move.climb.test.ts for the four response orders and guards
    - 응답 순서 4갈래와 error 없음(중단), 사망 시 push 순서 `world:fell{died}` → 부활 알림 → `inventory:snapshot{death}` → `world:room` → `character:stats`와 반환 `undefined`
    - 전투상태 없음: 등반 출구 `error{internal}`, 일반 출구 기존대로 이동
  - [ ] T8.6 — Add moveFallLiveWorld.integration.test.ts through production wiring
    - `createMoveDeps(wiring.moveDeps, wiring.attackDeps)`로 실제 조립 경로 관통(healthPulseLiveWorld 선례)
    - 부상 뒤 전투상태 hpCurrent·라이브 문서·마킹 일치, 이어진 health-pulse가 피해를 되돌리지 않음
    - 관찰자 `world:fellObserved` 수신 범위(본인 제외, 투명 행위자 필터)
    - 낙상 사망 송신 순서와 부활 방 이동
- **Completion Criteria**:
  - [ ] `pnpm --filter server exec vitest run src/world/tryMove.climb.test.ts src/ws/handlers/move.climb.test.ts src/ws/moveFallLiveWorld.integration.test.ts` 통과
  - [ ] `pnpm --filter server exec vitest run src/world/moveGates.test.ts src/world/tryMove.test.ts src/ws/handlers/move.test.ts src/world/flee.test.ts` 통과(도망 등반 단순 제외는 그대로, D6)
  - [ ] `grep -n 'passStub' packages/server/src/world/moveGates.ts`가 출력 없이 exit 1로 끝난다(이동 게이트 표에 stub 없음)
  - [ ] `wc -l < packages/server/src/ws/liveWorldWiring.ts` 출력이 797 이하
  - [ ] `pnpm build`·`pnpm type-check`·`pnpm lint`·`pnpm test` 통과
  - [ ] `git diff --name-only -- legacy/muhan packages/port data/world` 출력 없음
- **Commit**: `feat(server): 이동에 등반 낙상 단계를 연결한다`
  ```
  출발 측 게이트 뒤·은신 단계 앞에서 원본 판정대로 낙상을 굴린다. XCLIMB 낙상은
  이동을 멈추고 XREPEL 낙상은 피해만 남긴 채 이어 간다. 이동 결과를 판별 유니온으로
  바꿔 낙상 중단이 거부 문구를 내지 않게 하고, 낙상 사망은 health-pulse와 같은 사망
  처리·통지 순서를 쓴다.
  ```
