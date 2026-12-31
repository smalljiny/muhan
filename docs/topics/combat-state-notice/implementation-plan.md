# Implementation Plan: combat-state-notice

## Overview

서버가 본인에게 싸움 상태(`combat:state`)를 알리고, 클라이언트의 전송 계층이 마지막 값을 스냅샷에 둔다. 와이어와 클라이언트, 진입 뷰, 명령 뒤의 검사, 1초 틱의 검사 순서로 네 Story에 나눈다. 앞 Story만 병합된 상태에서도 빌드와 테스트가 통과한다.

## Spec Reference

> Based on: `docs/topics/combat-state-notice/spec.md`

`docs/specs/`의 참조 문서와 버전 이력 문서는 이 계획에 넣지 않는다. `packages/shared/src/protocol/version.ts`의 주석은 Story 1에 넣는다.

## Design

### 보이는 몬스터의 규칙

- `packages/server/src/world/roomView.ts`에서 몬스터를 거르는 식(`isCreatureHidden`과 `hpcur > 0`)을 비공개 함수 `visibleCreaturesIn(room, seesInvisible)`로 뽑는다. `projectRoomBase`가 이 함수를 쓴다.
- 같은 파일에 `visibleCreatureIds(room, sources: RoomSightSources, observerId): ReadonlySet<string>`를 더해 내보낸다.
  1. `createRoomSightJudge(room, sources)`로 시야를 본다. `clear`가 아니면 빈 집합이다.
  2. `detectsInvisible(flagsOf(observerId))`를 `visibleCreaturesIn`에 넘긴다.
- 관찰자의 플래그는 `createLiveWorldWiring`이 한 번 만드는 `roomViewSources.resolveActorFlags`로 읽는다. `world:room`이 쓰는 것과 같은 참조다. 검사하는 순간의 묶음 시계(`bundle.now()`, 월드의 절대 틱)로 합성하며, 따로 저장해 두지 않는다. 어두운 방의 밤낮도 같은 `sources`가 정한다.

### 판정

새 모듈 `packages/server/src/world/combatState.ts`의 `combatStateOf(room, characterId, visibleCreatureIds)`가 `{ fighting, opponentIds }`를 만든다.

- `fighting`은 `isFightingInRoom`을 부른다.
- `visibleCreatureIds`는 집합을 돌려주는 함수로 받는다. `fighting`이 거짓이면 부르지 않는다.
- 상대는 `room.creatures`를 차례대로 걸러 만든다.

이 모듈은 `world/` 안의 것과 `shared`만 import한다. `combat/`과 `ws/`를 import하지 않는다.

### 통지기

`packages/server/src/ws/combatStateNotifier.ts`의 `createCombatStateNotifier(deps)`다. `createLiveWorldWiring`이 한 번 만든다. 던진 오류는 `ws/isolate.ts`로 `{ err, characterId }`와 함께 남기고 밖으로 내지 않는다.

| 메서드 | Story | 동작 |
|---|---|---|
| `enter(characterId)` | 2 | 지금 값의 이벤트를 돌려준다. 방이 해석되지 않거나 던지면 `undefined`다 |
| `sync(characterId)` | 3 | 마지막 값과 다르면 `sendToCharacter`로 본인에게 보낸다 |
| `forget(characterId)` | 3 | 기억을 지운다 |
| `syncAll()` | 4 | `liveRegistry.list()`의 전원에게 `sync`를 한 명씩 격리해 돌린다 |

### seam

- `LiveWorldBinding`에 필수 필드 `combatState`를 더한다. 타입은 Story 2에서 `Pick<CombatStateNotifier, 'enter'>`, Story 3에서 `Pick<CombatStateNotifier, 'enter' | 'sync'>`다.
- `SessionLiveWorld`에 `combatState(characterId): CombatStateEvent | undefined`를 더한다. `buildSessionLiveWorld`가 `binding.combatState.enter`에 잇는다. `emitEntryView`는 `character:stats` 다음에 부르고, 값이 있을 때만 보낸다.
- `gameFrame.ts`는 이미 받는 `liveWorld: LiveWorldBinding | undefined`를 쓴다. 새 의존을 더하지 않는다. 명령 분기의 끝은 다음과 같다.

```ts
for (const event of result.events) safeSend(socket, event)
const ended = endSessionOnFarewell(result.events, binding, resolveDisconnect)
if (!ended) effectiveLiveWorld?.combatState.sync(actor.characterId)
```

- 라이브 월드 없이 조립한 환경에서는 `effectiveLiveWorld`가 `undefined`라 아무 일도 하지 않는다.
- 거부된 명령(`rejected`) 뒤에도 검사한다. 일부만 적용하고 `internal`로 끝난 명령의 변화도 잡는다.
- `sync`가 스스로 격리하므로 바깥 `catch`의 `error{internal}`은 나가지 않는다.

### 마지막 값의 수명

기억은 `characterId`를 키로 하는 `Map` 하나다. Story 3에서 넣는다.

| 때 | 기억 |
|---|---|
| 새 진입(`session:entered`) | `enter`가 옛 기억을 먼저 지우고 계산한다. 값이 있으면 기억하고 돌려준다. 비교하지 않는다 |
| 유예 중 재접속(`session:resumed`) | 새 진입과 같다. 앞 연결에 보낸 값이 있어도 늘 다시 보낸다 |
| 같은 캐릭터의 재로그인 evict | 옛 세션의 종결이 `forget`을 부르고, 그다음 새 연결의 `enter`가 보낸다 |
| 방이 해석되지 않음 | `enter`는 지운 채로 두고 `undefined`를 돌려준다. `sync`는 보내지 않고 기억도 바꾸지 않는다 |
| 계산이 던짐 | 방이 해석되지 않은 때와 같다. 다음 검사가 다시 시도한다 |
| 연결이 끊긴 유예 중 | `sendToCharacter`가 `true`를 돌려주지 않으면 기억을 바꾸지 않는다(`memoNoticeWiring.ts`와 같은 판정) |
| 세션 종결(종료 명령, 유예 만료, 무입력, evict) | `liveWorldWiring.ts`의 수명 어댑터 `release`가 `forget`을 먼저 부르고 `entry.release`를 부른다. `entry.release`가 던져도 기억은 남지 않는다 |
| 서버 종료 | 일괄 종결이 세션마다 같은 `release`를 지난다. 따로 할 일이 없다 |

`sync`와 `syncAll`은 라이브 엔트리가 있는 캐릭터만 다루므로 종결 뒤에 기억이 다시 생기지 않는다.

### 틀린 구현을 잡는 테스트

| 틀린 구현 | 잡는 테스트 | Story |
|---|---|---|
| 숨은 몬스터의 id가 샌다 | 숨은 몬스터와 감지하지 못한 투명 몬스터가 적일 때 `fighting`은 참이고 `opponentIds`는 비었다. `visibleCreatureIds`가 `projectRoomView(...).creatures`의 id와 같은지 보는 property 테스트 | 2 |
| 적 목록만 보고 같은 방인지 보지 않는다 | 다른 방의 몬스터가 나를 적으로 두었을 때 거짓이다. 실제 소켓으로 도망한 뒤 앞 방 몬스터의 `enemies`에 내가 남은 채로 거짓을 받는다 | 2, 3 |
| 재접속한 뒤 받지 못한다 | 값이 바뀌지 않은 채 끊었다 이은 연결과 evict로 들어온 연결이 `combat:state`를 한 번씩 받는다 | 2, 3 |
| 남에게 나간다 | 같은 방 구경꾼의 소켓이 진입 때의 것 말고 `combat:state`를 받지 않는다 | 3, 4 |
| 바뀌지 않았는데 매초 보낸다 | 싸우는 채로 틱을 여러 번 돌려도 이벤트가 늘지 않는다 | 4 |
| 보내지 못한 값을 기억한다 | 전송이 `false`를 돌려준 다음 검사에서 다시 보낸다 | 3 |

### 새 이벤트로 바뀌는 기존 테스트

경로는 `packages/server/src/` 아래다. "확인"은 파일을 읽고 깨지는 자리를 본 것이고, "추정"은 전체 테스트로 확인해야 하는 것이다. 테스트를 실행해 보지는 않았다.

| 파일 | 고칠 것 | Story | 근거 |
|---|---|---|---|
| `ws/fsm/liveWorldEntry.test.ts` | 가짜 `SessionLiveWorld`에 `combatState`를 더한다. 차례 테스트의 끝에 `combat:state`를 더하고, 방이 해석되지 않은 경우에는 없음을 견준다 | 2 | 확인 |
| `ws/fsm/sessionFsm.test.ts` | 가짜 `liveWorld` 전부에 `combatState`를 더한다. 새 진입, 재연결, 만들기의 차례 기대값 끝에 `combat:state`를 더한다 | 2 | 확인 |
| `ws/fsm/sessionFsm.takeover.test.ts`, `ws/fsm/takeoverHarness.testutil.ts` | 손으로 만든 바인딩에 `combatState`를 더하고 `ENTRY_VIEW` 끝에 `combat:state`를 더한다 | 2 | 확인 |
| `ws/fsm/characterRequests.close.test.ts` | 가짜 `SessionLiveWorld`에 `combatState`를 더한다 | 2 | 확인 |
| `ws/liveWorldBinding.test.ts` | 바인딩에 `combatState`를 더하고 위임을 견준다 | 2 | 확인 |
| `ws/mongoSocketHarness.testutil.ts` | `enterWorld`가 `combat:state`까지 읽는다. 이 도우미를 쓰는 통합 테스트는 이것으로 맞는다 | 2 | 확인 |
| `ws/attackLiveWorld.e2e.test.ts`, `ws/liveWorld.e2e.test.ts`, `ws/studyLiveWorld.e2e.test.ts`, `ws/presenceLiveWorld.e2e.test.ts` | 파일 안의 진입 도우미가 `combat:state`까지 읽는다 | 2 | 확인 |
| `ws/goLiveWorld.integration.test.ts`, `ws/quitLiveWorld.integration.test.ts` | 파일 안의 진입 도우미가 `combat:state`까지 읽는다 | 2 | 확인 |
| `ws/entryReadLimit.integration.test.ts` | `entryOf` 목록의 끝에 `combat:state`를 더한다 | 2 | 확인 |
| `ws/multiAccountLiveWorld.testutil.ts` | `enterAs`가 `character:stats` 대신 `combat:state`를 기다린다. 그대로 두면 진입 프레임이 늦게 들어와, 이후 프레임만 견주는 테스트(`yellLiveWorld`, `turnCooldownSkillLiveWorld`)가 가끔 깨질 수 있다 | 2 | 확인 |
| `ws/wsTestClient.testutil.ts` | 진입 프레임을 적은 주석을 고친다 | 2 | 확인 |
| `ws/aliasLiveWorld.integration.test.ts`, `ws/createLiveWorld.integration.test.ts`, `ws/pluginTakeover.integration.test.ts` | 고칠 것이 없다. 종류로 기다리거나 앞 프레임만 읽는다 | 2 | 추정 |
| `ws/exploredRoomsLiveWorld`, `ws/familyLiveWorld`, `ws/classChangeLiveWorld`, `ws/mailLiveWorld`, `ws/pluginLiveWorld`, `ws/castSupportLiveWorld`, `ws/teleportUncurseLiveWorld`, `ws/statUpgradeLiveWorld`의 테스트 | 공용 도우미의 수정으로 맞을 것이다. 진입 프레임을 따로 견주면 끝에 `combat:state`를 더한다 | 2 | 추정 |
| `ws/attackLiveWorld.e2e.test.ts` | 살아남은 몬스터를 처음 때린 뒤 `combat:state{fighting:true, opponentIds:[CREATURE_ID]}`를 견준다(쿨다운 거부 테스트와 `bindCombatTick` 테스트). 한 번에 처치하는 테스트는 앞뒤가 모두 거짓이라 그대로다 | 3 | 확인 |
| `ws/castLiveWorld.save.integration.test.ts` | 첫 시전의 `character:stats` 다음에 참인 `combat:state`를 견준다 | 3 | 확인 |
| `ws/talkCast.integration.test.ts` | ⑤에서 A의 프레임이 셋이 된다. `덤벼` 응답 다음에 참인 `combat:state`를 더한다 | 3 | 확인 |
| `ws/talkLiveWorld.integration.test.ts` | ③의 응답 다음에 참인 `combat:state`를 견준다 | 3 | 확인 |
| `ws/castLiveWorld.e2e.test.ts`, `ws/weaponDropLiveWorld.save.integration.test.ts`, `ws/weaponProficiencyLiveWorld.save.integration.test.ts`, `ws/turnCooldownSkillLiveWorld.integration.test.ts`, `ws/peekStealSocket.integration.test.ts` | 고칠 것이 없다. 뒤의 프레임을 읽지 않거나 종류로 거르거나 한 번에 처치한다 | 3 | 확인 |
| `ws/questLiveWorld.integration.test.ts`, `ws/worldCreatureNameEvents.integration.test.ts` | 적대가 생기는 단계가 있으면 바뀐 상태를 기대값에 적는다 | 3 | 추정 |
| `world/registerWorldSlots.test.ts` | 두 차례 기대값의 끝에 새 슬롯을 더한다 | 4 | 확인 |

핸들러나 `dispatch`를 직접 부르는 테스트(`creatureTickLiveWorld.testutil.ts` 계열)는 `gameFrame`을 지나지 않아 바뀌지 않는다. 표에 없는 테스트가 깨지면 이벤트를 거르지 않고 바뀐 상태를 기대값에 적는다.

## Story List

### [x] Story 1: 와이어 이벤트와 클라이언트 스냅샷

- **Type**: tdd
- **Goal**: `combat:state`가 프로토콜 96으로 정의되고, 클라이언트가 받은 값을 스냅샷에 둔다. 로그에는 아무 줄도 더하지 않는다. 서버는 아직 보내지 않는다.
- **Tasks**:
  - [x] T1.1 — 이벤트 스키마의 통과와 거부 테스트를 쓴다
    - 새 파일 `packages/shared/src/protocol/combatStateEvents.test.ts`
    - 통과: 거짓과 빈 목록, 참과 여러 상대, 참과 빈 목록
    - 거부: 거짓인데 상대가 있음, 모르는 키, 빠진 필드
    - 판별 union(`serverEventSchema`)으로도 같은 거부를 견준다
  - [x] T1.2 — 이벤트 스키마를 만들고 서버 이벤트 union과 index에 더한다
    - 새 파일 `packages/shared/src/protocol/combatStateEvents.ts`, `z.strictObject(...).refine(...)`. `combatEvents.ts`에 같은 모양의 선례가 있다
    - `events.ts`, `index.ts`
  - [x] T1.3 — 프로토콜 버전을 96으로 올리고 이력 주석을 더한다
    - `version.ts`, `version.test.ts`, `index.test.ts`
  - [x] T1.4 — 클라이언트의 빠짐없는 표 네 곳과 견본에 새 이벤트를 적는다
    - `transport/errorLifetime.ts`, `components/combatLogFilter.ts`, `components/logCategory.ts`, `components/describeEvent.ts`. 값은 `character:spells`와 같게 한다
    - `test/serverEventSamples.world.testutil.ts`와 표를 견주는 테스트(`errorLifetime.test.ts`, `combatLogFilter.test.ts`, `streamChannel.test.ts`, `describeSystemEvent.test.ts`, `describeEvent.summary.test.ts`)
  - [x] T1.5 — 싸움 상태의 전이 함수를 테스트와 함께 만든다
    - 새 파일 `packages/client/src/transport/combatState.ts`, `combatState.test.ts`. `knownSpellsState.ts`의 모양을 따른다
    - 통째로 바꿈, 값이 같으면 앞 객체를 그대로 둠, 상대의 차례만 달라도 바꿈
    - `session:entered`와 다른 캐릭터의 `session:resumed`는 `null`, 무관한 이벤트는 그대로
  - [x] T1.6 — 스냅샷에 combat 필드를 더하고 끊김에서 비운다
    - `transport/wsClient.ts`의 초기값, `recordEvent`, `markDisconnected`와 그 테스트
- **Completion Criteria**:
  - [x] `pnpm --filter shared exec vitest run src/protocol/combatStateEvents.test.ts src/protocol/version.test.ts src/protocol/index.test.ts`가 통과한다
  - [x] `pnpm build` 뒤 `pnpm --filter client exec vitest run src/transport src/components`가 통과한다
  - [x] `combat:state`를 받으면 `describeEvent`가 `null`을 돌려주는 테스트가 있다
  - [x] 연결이 끊기면 스냅샷의 `combat`이 `null`이 되는 테스트가 있다
  - [x] `git diff --name-only HEAD -- packages/client/src | grep -E '(App|InputArea|ExitRow|GameScreen)'`이 출력 없이 종료 코드 1이다
  - [x] `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm knip`, `pnpm deps:check`가 모두 종료 코드 0이다
- **Done**: 00f2e1904f6a1b448664ede23e0260074411c089
- **Commit**: `feat(shared): 싸움 상태 이벤트를 더하고 클라이언트가 보관한다`

  ```
  본인이 싸우는 중인지와 보이는 상대의 식별자를 싣는 combat:state를 더한다.
  판별 union이 늘어 프로토콜 버전을 96으로 올린다.
  클라이언트는 마지막 값을 스냅샷에 두고 로그에는 보이지 않는다.
  ```

### [x] Story 2: 진입 뷰의 싸움 상태

- **Type**: tdd
- **Goal**: 새로 들어오거나 이어진 본인이 `character:stats` 다음에 `combat:state`를 늘 한 번 받는다. 보이지 않는 몬스터의 id는 나가지 않는다.
- **Tasks**:
  - [x] T2.1 — 보이는 몬스터 판정을 방 뷰와 함께 쓰도록 나눈다
    - `world/roomView.ts`의 `visibleCreaturesIn`과 `visibleCreatureIds`
    - `world/roomView.property.test.ts`에 `visibleCreatureIds`와 `projectRoomView(...).creatures`의 id가 같다는 성질을 더한다. 숨음, 투명, 감지, 죽음, 눈멂, 어두운 방을 섞는다
  - [x] T2.2 — 싸움 상태의 순수 판정을 테스트와 함께 만든다
    - 새 파일 `world/combatState.ts`, `world/combatState.test.ts`
    - 적이 없음, 있음, 여럿의 차례, 숨은 몬스터, 투명 몬스터와 감지, 눈멂과 어두운 방, 다른 방의 적
    - 싸우지 않으면 보이는 몬스터를 계산하지 않는다
  - [x] T2.3 — 판정이 도망과 이동의 거부와 같은지 property 테스트를 쓴다
    - 새 파일 `world/combatState.property.test.ts`. 방의 몬스터와 적 목록을 바꿔 가며 `fighting`을 `combatGate`의 거부, `world/flee.ts`의 `not-fighting`과 견준다
  - [x] T2.4 — 통지기의 진입 메서드를 테스트와 함께 만든다
    - 새 파일 `ws/combatStateNotifier.ts`, `ws/combatStateNotifier.test.ts`
    - 방이 해석되지 않으면 `undefined`, 던지면 `{ err, characterId }`를 남기고 `undefined`
  - [x] T2.5 — 통지기를 라이브 월드 바인딩과 진입 뷰의 끝에 잇는다
    - `ws/liveWorldBinding.ts`, `ws/liveWorldWiring.ts`, `ws/fsm/liveWorldEntry.ts`
    - 진입 뷰의 차례를 적은 주석(`liveWorldEntry.ts`, `fsm/worldEntry.ts`)도 고친다
  - [x] T2.6 — 진입 프레임을 읽는 기존 테스트와 도우미를 고친다
    - "새 이벤트로 바뀌는 기존 테스트" 표의 Story 2 행
  - [x] T2.7 — 실제 소켓으로 진입과 재접속의 싸움 상태를 견준다
    - 새 파일 `ws/combatStateLiveWorld.testutil.ts`, `ws/combatStateLiveWorld.integration.test.ts`
    - 하네스는 묶음을 직접 조립하고 시계를 밖에서 정한다. 뒤의 두 Story가 함께 쓴다
    - 적으로 둔 몬스터가 있는 방에 들어옴 → 참, 끊었다 이음 → 다시 참, 숨은 적만 있음 → 참과 빈 목록
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/world/roomView.test.ts src/world/roomView.property.test.ts src/world/combatState.test.ts src/world/combatState.property.test.ts`가 통과한다
  - [x] `pnpm --filter server exec vitest run src/ws/combatStateNotifier.test.ts src/ws/liveWorldBinding.test.ts src/ws/fsm src/ws/combatStateLiveWorld.integration.test.ts`가 통과한다
  - [x] 새 진입과 재접속에서 마지막 프레임이 `combat:state`이고, 방이 해석되지 않으면 `world:room`과 `combat:state`가 모두 없다
  - [x] 숨은 몬스터와 감지하지 못한 투명 몬스터의 id가 `opponentIds`에 없다는 테스트가 있다
  - [x] `grep -nE "from '\.\./(combat|ws)/" packages/server/src/world/combatState.ts`가 출력 없이 종료 코드 1이다
  - [x] `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm knip`, `pnpm deps:check`가 모두 종료 코드 0이다
- **Done**: 3c2aed9120ab0a1439f446f8fd85bb2f583ad0d9
- **Commit**: `feat(server): 게임에 들어올 때 싸움 상태를 본인에게 알린다`

  ```
  진입 뷰의 끝에 combat:state를 보낸다. 새로 들어올 때와 이어질 때 모두 보낸다.
  보이는 몬스터는 방 뷰와 같은 판정으로 정해 숨은 몬스터의 식별자가 나가지 않는다.
  ```

### [x] Story 3: 명령 뒤의 싸움 상태

- **Type**: tdd
- **Goal**: 본인의 명령으로 싸움 상태가 바뀌면 그 명령의 결과 바로 뒤에 `combat:state`를 받는다. 바뀌지 않으면 받지 않는다. 기억은 세션이 끝나면 지워진다.
- **Tasks**:
  - [x] T3.1 — 통지기에 마지막 값의 기억과 sync, forget을 테스트와 함께 더한다
    - 같은 값은 보내지 않음, 상대만 바뀌어도 보냄, 종결 뒤에는 보내지 않음
    - 전송이 `true`가 아니면 기억을 바꾸지 않고 다음에 다시 보냄
    - 같은 값이어도 `enter`는 늘 돌려줌, 방이 해석되지 않은 `enter`는 기억을 남기지 않음
    - 계산이나 전송이 던져도 밖으로 던지지 않음
  - [x] T3.2 — 명령의 결과를 보낸 뒤 싸움 상태를 검사한다
    - `ws/gameFrame.ts`의 명령 분기. `session:farewell`로 끝났으면 부르지 않는다
    - `ws/liveWorldBinding.ts`의 필드 타입에 `sync`를 더한다
  - [x] T3.3 — 세션 종결에서 기억을 지운다
    - `ws/liveWorldWiring.ts`의 수명 어댑터 `release`
  - [x] T3.4 — 명령의 결과를 견주는 기존 테스트에 바뀐 상태를 적는다
    - "새 이벤트로 바뀌는 기존 테스트" 표의 Story 3 행. 이벤트를 거르는 도우미는 만들지 않는다
  - [x] T3.5 — 실제 소켓으로 명령에 따른 변화를 견준다
    - `ws/combatStateLiveWorld.integration.test.ts`
    - 공격 → 결과 이벤트 바로 뒤에 참, 이어서 처치 → 거짓, 도망 → 거짓
    - 도망한 뒤 앞 방 몬스터의 `enemies`에 본인이 남아 있음을 함께 견준다
    - 싸우는 중에 끊었다 이음 → 다시 받음, 같은 캐릭터로 다시 로그인함 → 새 연결이 받음
    - 같은 방 구경꾼은 진입 때의 것 말고 받지 않음
    - 처치에 쓰는 굴림은 `scriptedCombatRng.testutil.ts`로 고정한다
  - [x] T3.6 — 검사가 던져도 명령의 결과와 연결이 이어짐을 견준다
    - 통지기의 의존이 던지게 한 뒤 `error{internal}`이 없고 다음 명령이 처리되는지 본다
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/ws/combatStateNotifier.test.ts src/ws/combatStateLiveWorld.integration.test.ts`가 통과한다
  - [x] `pnpm --filter server exec vitest run src/ws/attackLiveWorld.e2e.test.ts src/ws/castLiveWorld.save.integration.test.ts src/ws/talkCast.integration.test.ts src/ws/talkLiveWorld.integration.test.ts src/ws/quitLiveWorld.integration.test.ts`가 통과한다
  - [x] 종료 명령의 마지막 프레임이 `session:farewell`이라는 기존 테스트가 고치지 않은 채 통과한다
  - [x] 라이브 월드 없이 조립하는 `src/ws/plugin.test.ts`가 고치지 않은 채 통과한다
  - [x] 검사가 던져도 명령의 결과가 나가고 연결이 이어지는 테스트가 있다
  - [x] `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm knip`, `pnpm deps:check`가 모두 종료 코드 0이다
- **Done**: de938b83e71ca1742691eb2cfd598426697ea2c6
- **Commit**: `feat(server): 명령으로 싸움 상태가 바뀌면 바로 알린다`

  ```
  명령의 결과를 보낸 뒤 마지막에 보낸 값과 견주어 다를 때만 combat:state를 보낸다.
  적 목록을 바꾸는 자리마다 통지를 달지 않아 새 자리가 늘어도 빠지지 않는다.
  ```

### [ ] Story 4: 1초 틱 끝의 싸움 상태

- **Type**: tdd
- **Goal**: 몬스터의 선공이나 남의 명령처럼 본인의 명령이 아닌 일로 바뀐 싸움 상태를 늦어도 다음 1초 틱의 끝에 받는다.
- **Tasks**:
  - [ ] T4.1 — 통지기에 전원을 검사하는 syncAll을 테스트와 함께 더한다
    - 하나가 던지면 `{ err, characterId }`를 남기고 다음 플레이어를 검사함
    - 끊긴 플레이어에게는 보내지 않고 기억도 그대로 둠
  - [ ] T4.2 — 싸움 상태의 틱 슬롯을 만들고 월드 시계의 맨 뒤에 등록한다
    - 새 파일 `world/combatStateBinding.ts`, `world/combatStateBinding.test.ts`. `playTimeBinding.ts`의 모양을 따른다
    - `world/registerWorldSlots.ts`(순서 주석 포함), `world/registerWorldSlots.test.ts`
  - [ ] T4.3 — 묶음과 부팅에 틱 슬롯을 잇는다
    - `ws/liveWorldWiringBundle.ts`의 선택 필드 `bindCombatState?`, `ws/liveWorldWiring.ts`, `index.ts`
  - [ ] T4.4 — 실제 소켓과 월드 틱으로 남이 바꾼 상태를 견준다
    - `ws/combatStateLiveWorld.testutil.ts`가 `createWorldRuntime`, 새 슬롯, `registerWorldSlots`를 부팅처럼 잇는다
    - 선공하는 몬스터 → 틱 뒤 참, 동료가 상대를 처치 → 틱 뒤 거짓
    - 싸우는 채로 틱을 다섯 번 돌려도 늘지 않음, 구경꾼에게 나가지 않음
    - 유예 중에 상태가 바뀌고 이어짐 → 새 값을 한 번 받음
- **Completion Criteria**:
  - [ ] `pnpm --filter server exec vitest run src/world/combatStateBinding.test.ts src/world/registerWorldSlots.test.ts src/ws/combatStateNotifier.test.ts src/ws/combatStateLiveWorld.integration.test.ts`가 통과한다
  - [ ] `registerWorldSlots.test.ts`가 새 슬롯이 runtime 슬롯과 `healthPulse` 뒤, 맨 끝임을 견준다
  - [ ] 바뀌지 않은 채 틱을 다섯 번 돌려도 `combat:state`가 늘지 않는 테스트가 있다
  - [ ] `grep -n 'bindCombatState' packages/server/src/index.ts packages/server/src/ws/liveWorldWiring.ts packages/server/src/ws/liveWorldWiringBundle.ts`가 세 파일 모두에서 한 줄 이상 나온다
  - [ ] `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm knip`, `pnpm deps:check`가 모두 종료 코드 0이다
- **Commit**: `feat(server): 1초 틱 끝에 바뀐 싸움 상태를 알린다`

  ```
  선공이나 동료의 처치처럼 남이 바꾼 싸움 상태를 틱의 끝에 견주어 보낸다.
  몬스터 틱과 health-pulse 뒤에 돌고 플레이어마다 격리한다.
  ```

## Risks and Mitigations

- **진입 프레임을 하나씩 읽는 테스트가 많다**: 공용 도우미를 먼저 고치고 전체 서버 테스트로 남은 곳을 찾는다. 기대값에 새 이벤트를 적고 거르지 않는다.
- **시야만 바뀌는 때**: 눈멂이 풀리거나 밤이 되면 `opponentIds`는 다음 틱에 바뀌지만 `world:room`은 다시 가지 않는다. 화면이 가진 방 정보에 없는 id가 올 수 있다. 이 토픽은 화면을 바꾸지 않으므로 그대로 두고, 버튼을 만드는 뒤의 작업이 모르는 id를 견디게 한다.
- **다른 토픽과의 충돌**: 클라이언트 화면 파일은 고치지 않는다. `packages/client/src/components/`에서는 이벤트 표와 그 테스트만 고친다.
- **통합 테스트의 환경**: 일부는 MongoDB 테스트 환경을 쓴다. 고치기 전에 `pnpm test`가 통과하는지 먼저 본다.
