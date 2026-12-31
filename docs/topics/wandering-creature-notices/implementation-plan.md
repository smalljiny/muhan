# Implementation Plan: wandering-creature-notices

## Overview

배회 몬스터가 방에 나타나거나 떠날 때 그 방에 있는 사람의 로그에 한 줄로 알린다. 이벤트 `world:wandered`를 공유 프로토콜과 클라이언트에 먼저 더하고(Story 1), 월드 틱이 등장과 퇴장을 통지 슬롯으로 알리게 한 뒤(Story 2), 연결 계층이 그 통지를 방에 보낸다(Story 3).

- 클라이언트에는 이벤트 타입마다 값을 요구하는 `Record` 표가 있어 공유 스키마만 더하면 타입 검사가 깨진다. 그래서 스키마와 클라이언트는 한 커밋이다.
- Story 1과 2의 커밋에서는 서버가 아직 이벤트를 보내지 않는다. Story 3에서 처음 보낸다.

## Spec Reference
> Based on: `docs/topics/wandering-creature-notices/spec.md`

## Story List

### [x] Story 1: 이벤트 `world:wandered`와 로그 문장
- **Type**: tdd
- **Goal**: 공유 프로토콜이 배회 몬스터의 등장과 퇴장을 나타내고, 클라이언트가 그것을 `전체` 탭의 `이동` 줄로 보이며 일시 오류를 지우지 않는다 (G6, 스펙 §3.1, §3.3).
- **Tasks**:
  - [x] T1.1 — 공유 스키마와 버전의 테스트를 적는다
    - 파일: `packages/shared/src/protocol/events.world.test.ts`. `describe('world:presence')`와 같은 모양으로 `describe('world:wandered')`를 더하고 `serverEventSchema`로 본다
    - 받는 것: `{ change: 'arrived', count: 1 }`, `count`가 2 이상인 등장, `{ change: 'left' }`
    - 거부하는 것: `count`가 없는 등장, `count`가 0인 등장, `count`가 있는 퇴장, 빈 `name`
    - `packages/shared/src/protocol/version.test.ts`와 `packages/shared/src/protocol/index.test.ts`의 기대값을 93에서 94로 바꾼다
  - [x] T1.2 — 클라이언트의 문장, 분류, 오류 수명의 테스트를 적는다
    - `packages/client/src/test/serverEventSamples.world.testutil.ts`의 `WORLD_EVENT_SAMPLES`에 표본을 더한다
    - `packages/client/src/components/describeSystemEvent.test.ts`: `건달이 도착하였습니다.`, `(x3) 건달이 도착하였습니다.`, `건달이 주위를 방황하다 떠났습니다.`와 받침 없는 이름의 등장, 퇴장(조사 `가`)
    - `packages/client/src/components/logCategory.test.ts`의 `MOVE_TYPES`, `combatLogFilter.test.ts`의 `EXPECTED`(`false`), `streamChannel.test.ts`의 `EXPECTED`(`'game'`)에 더한다
    - `packages/client/src/components/GameLog.rows.test.tsx`에 `이동` 줄로 그려지는 사례를 더한다
    - `packages/client/src/transport/errorLifetime.test.ts`의 `NON_CLEARING_TYPES`와 `wsClient.lastError.test.ts`의 `NON_CLEARING_EVENTS`에 더한다. 뒤의 파일에 이벤트 수를 적은 주석이 있으면 맞춘다
  - [x] T1.3 — 고치기 전 코드에서 새 테스트가 실패하는지 확인한다
    - 구현 파일을 고치지 않은 상태로 Completion Criteria의 두 vitest 명령을 돌린다
    - 단정 실패여야 하는 것: 스키마가 받는 사례, 버전 94, 클라이언트의 세 문장, `이동` 분류, 전투 줄 여부, 오류 수명
    - 거부하는 스키마 사례는 모르는 타입이라 이때도 통과한다. 일시 오류 유지와 기본값이 `'game'`인 `streamChannel`도 이때 통과할 수 있다. 실패 확인으로 세지 않는다
    - vitest는 타입을 검사하지 않는다. `pnpm type-check`에서만 나는 타입 오류는 실패 확인으로 세지 않는다
    - 실패한 사례 이름과 이유를 Story 보고에 적는다
  - [x] T1.4 — 공유 스키마에 world:wandered를 더하고 버전을 올린다
    - `packages/shared/src/protocol/worldEvents.ts`: `worldWanderedEventSchema`. `roomId`는 0 이상의 정수, `name`은 빈 문자열 아님, `change`는 `change`로 판별하는 유니온이고 `count`는 1 이상의 정수다. 모든 객체가 `strictObject`다
    - `packages/shared/src/protocol/events.ts`: import와 `serverEventSchema` 유니온에 더한다
    - `packages/shared/src/protocol/version.ts`: `PROTOCOL_VERSION`을 94로 올리고 이유를 관례대로 주석에 적는다. 병합 직전 develop의 값이 93보다 크면 develop + 1로 다시 매기고 두 테스트의 기대값도 맞춘다
  - [x] T1.5 — 클라이언트의 이벤트 표에 world:wandered를 더한다
    - `packages/client/src/components/logCategory.ts`의 `LOG_GROUP`: `'move'`
    - `packages/client/src/components/combatLogFilter.ts`의 `COMBAT_LOG_TYPES`: `false`
    - `packages/client/src/transport/errorLifetime.ts`의 `CLEARS_TRANSIENT_ERROR`: `false`
    - 세 파일 모두 표에 한 줄씩만 더한다. `LogTab`과 `isRejection`의 주석은 `entry-rejection-tabs` 토픽이 고치므로 건드리지 않는다
  - [x] T1.6 — describeSystemEvent가 등장과 퇴장 문장을 만들게 한다
    - 파일: `packages/client/src/components/describeSystemEvent.ts`. 조사는 `shared/naming`의 `withJosa(name, '이/가')`로 고르고, `count`가 1보다 크면 앞에 `(xN) `을 붙인다
    - 이 파일 머리와 `packages/client/src/components/describeEvent.ts` 머리의 담당 범위 주석에 배회 몬스터의 등장과 퇴장을 더한다
    - 방 목록은 고치지 않는다. `transport/wsClient.ts`에는 분기를 더하지 않는다
  - [x] T1.7 — 관련 테스트와 패키지 검사를 돌린다
    - 고친 줄만 정리하고 기존 파일 전체에 포맷터를 돌리지 않는다
- **Completion Criteria**:
  - [x] 구현 전 실행에서 T1.3이 정한 사례가 단정 실패로 끝났고, 그 사례 이름과 이유가 Story 보고에 있다
  - [x] 다음 명령이 exit 0으로 끝난다: `pnpm --filter shared exec vitest run src/protocol/events.world.test.ts src/protocol/version.test.ts src/protocol/index.test.ts`
  - [x] 다음 명령이 exit 0으로 끝난다: `pnpm --filter client exec vitest run src/components/describeSystemEvent.test.ts src/components/logCategory.test.ts src/components/combatLogFilter.test.ts src/components/streamChannel.test.ts src/components/GameLog.rows.test.tsx src/transport/errorLifetime.test.ts src/transport/wsClient.lastError.test.ts`
  - [x] 등장(한 마리, 여러 마리)과 퇴장을 받고, `count`가 없거나 0인 등장, `count`가 있는 퇴장, 빈 이름을 거부하는 사례가 있다
  - [x] 스펙 §3.3의 세 문구와 받침 없는 이름의 조사를 확인하는 사례가 있다
  - [x] 분류가 `이동`이고 전투 줄이 아니며, 일시 오류가 떠 있을 때 이 이벤트를 받아도 오류가 남음을 확인한다 (G6)
  - [x] `describeSystemEvent.ts`와 `describeEvent.ts`의 머리 주석이 새 문장의 담당과 어긋나지 않는다
  - [x] 커밋하기 전에 저장소 루트에서 `git diff HEAD --name-only -- packages/client/src/components/gameLogRows.ts packages/client/src/transport/wsClient.ts packages/client/src/transport/wsClient.eventLog.test.ts packages/client/src/App.rejections.test.tsx`의 출력이 비어 있다
  - [x] `pnpm type-check`, `pnpm lint`, `pnpm --filter shared test`, `pnpm --filter client test`가 각각 exit 0으로 끝난다
- **Done**: beee17c9c912f6cc231cfbe57f4367a602294bfd
- **Commit**: `feat(shared): 배회 몬스터의 등장과 퇴장 이벤트를 더한다`
  ```
  배회 몬스터가 나타나거나 떠나도 로그에 아무 말이 없어, 이름 버튼을
  누른 몬스터가 왜 없어졌는지 알 수 없었다. world:wandered를 더하고
  클라이언트가 이동 줄로 보이게 한다. 등장 문구는 원본을 따르고, 퇴장
  문구는 떠났다는 것이 드러나게 고친다. 일시 오류는 지우지 않는다.

  프로토콜 버전을 94로 올린다. 서버는 아직 이 이벤트를 보내지 않는다.

  관련 이슈: #555
  ```

### [x] Story 2: 월드 틱의 배회 통지
- **Type**: tdd
- **Goal**: 배회 스폰과 wander-out이 방 표시 변화보다 먼저 통지 슬롯을 부르고, 리스폰과 침공은 부르지 않는다 (G1, G2, G4, G5의 월드 쪽).
- **Tasks**:
  - [x] T2.1 — 배회 통지 슬롯의 타입과 바인딩 테스트를 만든다
    - 새 파일: `packages/server/src/world/wanderNoticeBinding.ts`. 먼저 타입과, 아무것도 넘기지 않는 빈 `createCreatureWanderedBinding()`만 둔다. 모듈이 없어서 나는 오류가 아니라 단정 실패를 보기 위해서다
    - 타입: `OnCreatureWandered = (room: RoomNode, creature: CreatureInstance, change: WanderChange) => void`. `WanderChange`는 `{ change: 'arrived'; count: number }` 또는 `{ change: 'left' }`다. 다른 파일이 쓰지 않으면 export하지 않는다
    - 새 테스트: `packages/server/src/world/wanderNoticeBinding.test.ts`. `roomChangedBinding.test.ts`와 같은 여섯 가지(바인딩 전 no-op, 위임, 소급 없음, 두 번째 바인딩은 조립 오류, 참조 안정성, 인스턴스끼리 독립)를 본다
  - [x] T2.2 — randomSpawn의 등장 통지 테스트를 적는다
    - 파일: `packages/server/src/world/randomSpawn.test.ts`
    - 여러 마리가 나타나도 한 번 부르고, 처음 넣은 개체와 넣은 마릿수를 넘긴다
    - 그룹 가운데 일부가 만들어지지 않으면 굴린 크기가 아니라 실제로 넣은 수를 넘긴다. 템플릿 조회가 도중에 `undefined`를 주는 인덱스로 만든다
    - 나타난 몬스터가 없으면(traffic 실패, 빈 후보 슬롯) 부르지 않는다
    - 두 콜백이 같은 배열에 호출을 적게 해 `onRoomChanged`보다 먼저 불렸음을 본다 (G5)
  - [x] T2.3 — creatureTick의 퇴장 통지 테스트를 적는다
    - 파일: `packages/server/src/world/creatureTick.test.ts`
    - 한 방에서 두 마리가 떠나면 몬스터마다 한 번, 합해 두 번 부르고 `onRoomChanged`는 그 뒤에 한 번이다 (G2, G5). 부를 때 그 몬스터는 이미 방에 없다
    - scavenge만 있으면 부르지 않는다
    - 이미 방에서 빠진 몬스터의 wander-out은 부르지 않는다. 처치된 몬스터를 떠난 것으로 알리지 않는 근거다 (G4)
  - [x] T2.4 — worldRuntime의 배선과 무알림 테스트를 적는다
    - 파일: `packages/server/src/world/worldRuntime.test.ts`. `onRoomChanged 배선` 묶음과 같은 방식으로 등장과 퇴장이 주입한 콜백에 닿음을 본다
    - 침공 슬롯을 돌려 몬스터가 실제로 생겨도, `onRoomEntered`로 상주 몬스터가 리스폰돼도 콜백이 불리지 않는다 (G4). 두 사례 모두 몬스터가 생겼음을 함께 단정한다
  - [x] T2.5 — 고치기 전 동작에서 새 테스트가 실패하는지 확인한다
    - T2.1의 빈 슬롯만 있고 `randomSpawn.ts`, `creatureTick.ts`, `worldRuntime.ts`는 그대로인 상태로 Completion Criteria의 vitest 명령을 돌린다
    - 위임, 두 번째 바인딩, 등장, 퇴장, 배선의 사례는 콜백이 불리지 않았거나 던지지 않았다는 단정 실패여야 한다
    - 부르지 않음을 보는 사례(빈 스폰, scavenge, 처치, 리스폰, 침공)와 바인딩 전 no-op은 이때도 통과한다. 실패 확인으로 세지 않는다
    - 주입 필드가 없어서 나는 타입 오류와 모듈 없음 오류도 실패 확인으로 세지 않는다
    - 실패한 사례 이름과 이유를 Story 보고에 적는다
  - [x] T2.6 — createLateBinding으로 배회 통지 슬롯을 완성한다
    - 머리 주석에 무엇을 넘기는지, 슬롯이 예외를 막지 않아 꽂는 처리기가 던지지 않아야 한다는 것을 적는다
  - [x] T2.7 — randomSpawn과 creatureTick이 배회 통지를 부르게 한다
    - `packages/server/src/world/randomSpawn.ts`: 주입 필드 `onCreatureWandered`(선택, 기본 no-op). 처음 넣은 개체를 기억해 두었다가 `onRoomChanged(room)` 바로 앞에서 부른다. `insertCreature`는 이름 순서로 끼우므로 배열의 첫 원소를 처음 넣은 개체로 보지 않는다
    - `packages/server/src/world/creatureTick.ts`: 같은 선택 필드. `applyResult`의 wander-out 분기에서 실제로 뺀 뒤 `onCreatureRemoved` 다음에 부른다. 방 하나를 다 돈 뒤의 `onRoomChanged`보다 앞선다
    - 두 파일의 머리 주석을 새 동작에 맞춘다. `randomSpawn.ts`는 6단계와 점유자가 받는 계기의 설명, `creatureTick.ts`는 2단계와 `onRoomChanged` 단락이다. 예외를 삼키는 책임이 주입하는 쪽에 있다는 것도 적는다
  - [x] T2.8 — worldRuntime과 index가 배회 통지 슬롯을 잇게 한다
    - `packages/server/src/world/worldRuntime.ts`: 선택 필드를 더해 `createCreatureTick`과 `createRandomSpawn`에 같은 참조로 넘긴다. `createInvasion`과 상주 리스폰에는 넘기지 않는다. 머리 주석의 seam 목록에 더한다
    - `packages/server/src/index.ts`: 다른 슬롯과 나란히 슬롯을 만들어 `createWorldRuntime`에 넘긴다. 처리기는 Story 3에서 꽂으며, 그때까지 통지는 no-op이다
  - [x] T2.9 — 관련 테스트와 패키지 검사를 돌린다
    - 고친 줄만 정리하고 기존 파일 전체에 포맷터를 돌리지 않는다
- **Completion Criteria**:
  - [x] 구현 전 실행에서 T2.5가 정한 사례가 단정 실패로 끝났고, 그 사례 이름과 이유가 Story 보고에 있다
  - [x] 다음 명령이 exit 0으로 끝난다: `pnpm --filter server exec vitest run src/world/wanderNoticeBinding.test.ts src/world/randomSpawn.test.ts src/world/randomSpawn.carry.test.ts src/world/creatureTick.test.ts src/world/worldRuntime.test.ts src/world/worldRuntime.carry.test.ts`
  - [x] 여러 마리의 등장이 한 번의 통지이고 실제로 넣은 수를 실으며, 나타난 것이 없으면 통지가 없음을 확인한다 (G1)
  - [x] 떠난 몬스터마다 통지가 한 번이고, scavenge만 있으면 없음을 확인한다 (G2)
  - [x] 등장과 퇴장 모두 통지가 `onRoomChanged`보다 먼저임을 호출 순서로 확인한다 (G5)
  - [x] 이미 방에서 빠진 몬스터, 상주 리스폰, 침공이 통지를 부르지 않음을 확인한다 (G4)
  - [x] `randomSpawn.ts`, `creatureTick.ts`, `worldRuntime.ts`의 머리 주석이 새 통지와 어긋나지 않는다
  - [x] `pnpm type-check`, `pnpm lint`, `pnpm --filter server test`, `pnpm knip`이 각각 exit 0으로 끝난다
- **Done**: dacd930748cb83281070cc793b2945978414be73
- **Commit**: `feat(server): 배회 몬스터의 등장과 퇴장을 통지 슬롯으로 알린다`
  ```
  배회 스폰과 wander-out은 방이 바뀌었다는 것만 알려, 무엇이 왔고
  떠났는지 연결 계층이 알 수 없었다. 방, 몬스터, 변화를 넘기는 지연
  바인딩 슬롯을 더한다. 등장은 방마다 한 번 실제로 넣은 수와 함께,
  퇴장은 몬스터마다 한 번, 둘 다 방 표시 변화보다 먼저 부른다.

  상주 몬스터의 리스폰과 침공에는 잇지 않는다. 처리기는 아직 꽂지
  않아 플레이어에게 보이는 변화는 없다.

  관련 이슈: #555
  ```

### [ ] Story 3: 방에 알림 보내기
- **Type**: tdd
- **Goal**: 방에 있는 사람이 배회 몬스터의 등장과 퇴장을 `world:room`보다 먼저 받고, 투명 몬스터의 규칙과 예외 격리가 지켜진다 (G1~G5, G7).
- **Tasks**:
  - [ ] T3.1 — 통지기의 단위 테스트를 적는다
    - 새 파일: `packages/server/src/ws/wanderNoticeNotifier.ts`(먼저 아무것도 보내지 않는 빈 처리기만 둔다), `packages/server/src/ws/wanderNoticeNotifier.test.ts`
    - 등장: 보통 몬스터는 방 번호, 이름, 수를 실어 모두에게 보낸다. `MINVIS`와 `MPERMT`는 `PDINVI`가 있는 사람에게도 보내지 않는다 (G3, D10)
    - 퇴장: 보통 몬스터는 모두에게, `MINVIS`는 `PDINVI`가 있는 사람에게만 보낸다 (G3)
    - 은신(`MHIDDN`) 몬스터는 등장과 퇴장을 모두에게 알린다 (D5)
    - 방 송신기가 던지면 밖으로 새지 않고 로그 한 건을 남긴다. 로거가 던지거나 방 번호를 읽다 던져도 새지 않는다
    - 송신기가 늘 던지는 통지기를 `createRandomSpawn`과 `createCreatureTick`에 꽂고 방 둘을 돌려, 뒤의 방과 몬스터도 처리되고 `onRoomChanged`가 불림을 본다 (G7)
  - [ ] T3.2 — 연결 묶음의 테스트를 적는다
    - 새 파일: `packages/server/src/ws/liveWorldWiring.wanderNotice.test.ts`. `liveWorldWiring.roomChanged.test.ts`와 같은 방식으로 처리기를 한 번 꽂는지, 꽂는 함수를 넘기지 않아도 조립되는지, 꽂힌 처리기가 방의 사람에게 보내는지 본다
    - `packages/server/src/ws/liveWorldWiring.occupantHidden.test.ts`: 새 통지기도 노출된 deps와 같은 `resolveActorFlags` 참조를 받는지 더한다
  - [ ] T3.3 — 라이브 월드 통합 테스트를 적는다
    - `packages/server/src/ws/creatureTickLiveWorld.testutil.ts`의 `buildHarness`가 부팅과 같은 순서로 배회 슬롯을 만들고, 월드 런타임에 넘기고, 연결 묶음에서 꽂게 한다. 머리 주석의 조립 설명도 맞춘다
    - 새 파일: `packages/server/src/ws/creatureTickLiveWorld.wanderNotice.integration.test.ts`. 준비는 `creatureTickLiveWorld.roomRefresh.integration.test.ts`를 따른다
    - `ARENA`에 두 사람, `REVIVE`에 한 사람을 둔다. 여러 마리의 등장과 한 마리의 퇴장에서 `ARENA`의 두 사람이 받은 이벤트 타입이 각각 `world:wandered`, `world:room` 순서임을 본다. `REVIVE`의 사람은 둘 다 받지 않는다
    - `wiring.attackDeps.fireCreatureDeath`로 소환 몬스터(`MSUMMO`)를 처치한다. 처치된 몬스터가 빠지고 소환된 몬스터가 생겼는데도 누구에게도 `world:wandered`가 가지 않음을 본다 (G4). `liveWorldWiring.summonGold.test.ts`의 준비를 참고한다
  - [ ] T3.4 — 고치기 전 동작에서 새 테스트가 실패하는지 확인한다
    - 연결 묶음의 선택 필드와 테스트 하네스의 배선만 두고, 통지기는 비어 있고 `liveWorldWiring.ts`는 처리기를 꽂지 않는 상태로 Completion Criteria의 vitest 명령을 돌린다
    - 보내는 사례, 오류 로그, 한 번 꽂기, 리졸버 참조, 통합의 등장과 퇴장은 단정 실패여야 한다
    - 보내지 않음과 던지지 않음만 보는 사례(투명과 상주 몬스터의 등장, 처치와 소환)는 이때도 통과한다. 실패 확인으로 세지 않는다
    - 타입 오류와 모듈 없음 오류도 실패 확인으로 세지 않는다
    - 실패한 사례 이름과 이유를 Story 보고에 적는다
  - [ ] T3.5 — 통지기가 등장과 퇴장을 방에 보내게 한다
    - 파일: `packages/server/src/ws/wanderNoticeNotifier.ts`. 의존성은 `sendToRoom`, `resolveActorFlags`, `logger`다
    - 투명 몬스터의 퇴장만 수신자별 빌더를 쓰고, `world/occupantVisibility.ts`의 `detectsInvisible`이 거짓이면 `undefined`를 준다. 그 밖에는 같은 이벤트를 방 전체에 보낸다
    - 플래그와 방 번호 읽기, 이벤트 만들기, 보내기를 모두 `try` 안에 두고 `safeLogError`로 남긴다. 로그 필드의 모양은 `roomChangedNotifier.ts`를 따른다
    - 그 파일의 `readRoomId`가 필요하면 복사하지 말고 `ws/` 안의 작은 모듈로 옮겨 둘이 함께 쓴다. `roomChangedNotifier.ts`의 동작은 바꾸지 않는다
    - 머리 주석에 투명, 은신, 상주 몬스터의 규칙, 실명과 어둠을 보지 않는 까닭, 던지지 않는다는 계약을 적는다
  - [ ] T3.6 — 연결 묶음과 index가 통지기를 슬롯에 꽂게 한다
    - `packages/server/src/ws/liveWorldWiringBundle.ts`: `bindRoomChanged` 옆에 선택 필드 `bindCreatureWandered`
    - `packages/server/src/ws/liveWorldWiring.ts`: 공유 `sendToRoom`과 `resolveActorFlags`로 통지기를 만들어 꽂는다. 두 참조를 함께 쓰는 곳을 적은 머리 주석에 더한다
    - `packages/server/src/index.ts`: Story 2에서 만든 슬롯의 `bind`를 묶음에 넘긴다
  - [ ] T3.7 — 관련 테스트와 저장소 전체 검사를 돌린다
    - 고친 줄만 정리하고 기존 파일 전체에 포맷터를 돌리지 않는다
- **Completion Criteria**:
  - [ ] 구현 전 실행에서 T3.4가 정한 사례가 단정 실패로 끝났고, 그 사례 이름과 이유가 Story 보고에 있다
  - [ ] 다음 명령이 exit 0으로 끝난다: `pnpm --filter server exec vitest run src/ws/wanderNoticeNotifier.test.ts src/ws/liveWorldWiring.wanderNotice.test.ts src/ws/liveWorldWiring.occupantHidden.test.ts src/ws/roomChangedNotifier.test.ts src/ws/liveWorldWiring.roomChanged.test.ts src/ws/creatureTickLiveWorld.wanderNotice.integration.test.ts src/ws/creatureTickLiveWorld.roomRefresh.integration.test.ts src/ws/creatureTickLiveWorld.wanderOut.integration.test.ts`
  - [ ] 투명 몬스터의 등장은 누구에게도, 퇴장은 `PDINVI`가 없는 사람에게 가지 않고, 은신 몬스터는 등장과 퇴장이 모두에게 감을 확인한다 (G3, D5)
  - [ ] 상주(`MPERMT`) 몬스터의 등장을 보내지 않음을 확인한다 (D10)
  - [ ] 전송이 던져도 새지 않고, 같은 틱의 나머지 방과 몬스터가 처리됨을 확인한다 (G7)
  - [ ] 통합 테스트에서 같은 방의 두 사람이 등장과 퇴장을 `world:room`보다 먼저 받고, 다른 방의 사람은 받지 않는다 (G1, G2, G5)
  - [ ] 통합 테스트에서 처치와 소환이 `world:wandered`를 내지 않는다 (G4)
  - [ ] `roomChangedNotifier.test.ts`가 수정 없이 통과한다
  - [ ] `liveWorldWiring.ts`와 `creatureTickLiveWorld.testutil.ts`의 머리 주석이 새 배선과 어긋나지 않는다
  - [ ] 저장소 루트에서 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`, `pnpm knip`이 각각 exit 0으로 끝난다
- **Commit**: `feat(server): 배회 몬스터가 오고 떠날 때 방에 알린다`
  ```
  방에 머무는 사람은 배회 몬스터가 왔는지 떠났는지 로그에서 알 수
  없었다. 월드 틱의 배회 통지를 받아 world:wandered를 방에 보낸다.
  방 목록을 바꾸는 world:room보다 먼저 간다.

  투명 몬스터의 등장은 알리지 않고, 퇴장은 투명을 감지하는 사람에게만
  알린다. 전송에 실패해도 같은 틱의 나머지 처리는 이어진다.

  관련 이슈: #555
  ```

## Reference Document Handoff

기준 문서 갱신은 구현 뒤의 문서 단계가 맡는다. 이 계획의 Story에서는 `docs/specs/`를 고치지 않는다.

| 문서 | 갱신할 것 |
|---|---|
| `docs/specs/creature-spawn.md` | 파일 표의 새 파일, 방 표시 변화의 연결 경계에 배회 통지 슬롯과 순서, 원본과 다른 점(퇴장 문구, 투명 몬스터의 퇴장) |
| `docs/specs/protocol-events.md` | 새 이벤트 `world:wandered` |
| `docs/specs/world-view.md` | `creatures`는 스냅샷이고 변화분이 없다는 설명에, 배회 알림은 문장만 내고 목록을 고치지 않는다는 것 |
| `docs/specs/session-entry.md` | 일시 오류를 지우지 않는 이벤트. 목록을 적은 곳이 있을 때만 |
| `docs/specs/transport-protocol.md`, `docs/specs/protocol-history.md` | 프로토콜 버전 94와 이력. 스펙 §3.5에는 없지만 `transport-protocol.md`가 번호를 올릴 때 고치라고 정한다 |

scavenge 알림, 상주 몬스터가 리스폰했을 때 이미 있던 사람의 화면 갱신, 침공의 전역 알림, 스크린 리더가 읽는 로그의 양(#517), 떠난 몬스터를 지목했을 때의 거부 문구는 이 계획에 넣지 않는다.
