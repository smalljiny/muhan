# 이동·방 (월드 그래프·tryMove·문 상태머신·방 채널)

> 무한의 첫 게임플레이 경로 — 인메모리 방 그래프 위에서 단일 `tryMove` 이동, 문 개폐/잠금 상태머신, 방=채널 방송, 방 입장 시 출구 자동 재잠금, 게임시각 월드클럭 슬롯을 제공한다.

## 개요

E4-1a 런타임 뼈대(1Hz `WorldClock`·타이머 주입 확장 지점(seam)·graceful shutdown) 위에 무한 월드의 이동·방 서브시스템을 얹는다. 콘텐츠 출처는 `docs/notes/game-analysis-20260625/a4-movement-rooms.md`(A4)이며, 무한 월드가 **좌표 없는 방향성 그래프**, 이동이 **순차 게이트 검사 → 점유자 리스트 재배치**, 문이 별도 엔티티가 아니라 **출구 플래그 상태머신**, 방이 곧 **메시지 채널**이라는 오라클 분석을 충실히 이식한다. 구현 방식(원본 4중 이동 코드 복제·`load_rom` LRU 캐시·연결 리스트·`F_ISSET` 비트 배열)은 신규 스택으로 재설계한다.

진영·인벤토리 게이트는 범위 밖이며 seam으로 남긴다. 지도와 가 본 방의 기록은 [`region-map.md`](region-map.md)가 맡는다. A4 §1 20단 게이트 순서는 콘텐츠로 보존한다. 거부 게이트는 모두 실 거부하고(침묵·전투·비행·경비·성별·무소지·레벨·정원·패거리·패거리 전용·결혼 포함), 등반(13)은 거부가 아니라 낙상 굴림·피해·사망을 일으키는 부수효과라 은신 유지(14)와 같이 게이트 배열 밖 `tryMove` 단계가 맡는다.

## 구조 / 스키마

### 컴포넌트 배치

| 컴포넌트 | 위치 | 책임 |
|---|---|---|
| `RoomNode`·`ExitEdge`·`getDirectionHints` | `packages/shared/src/worldGraph.ts` | 인메모리 그래프 타입 + 방향 힌트 파생 순수 함수 |
| `loadWorldGraph` | `packages/server/src/world/worldGraph.ts` | `data/world/rooms.json` → `Map<roomId, RoomNode>` 로드 |
| `createGameTime` | `packages/server/src/world/gameTime.ts` | 게임시각 진행 월드클럭 슬롯 + `currentHour()` seam |
| `tryMove`·`relocateOccupant` | `packages/server/src/world/tryMove.ts` | 통합 이동 경로 + 이동·도망이 공유하는 점유자 재배치 |
| `isClimbRollRequired`·`fallResistance`·`resolveClimb` | `packages/server/src/world/climb.ts` | 이동 등반 낙상 발동 술어·낙상 저항·굴림/피해/사망 판정(순수) |
| `selectFleeExit`·`checkFleeArrival`·`isFleeClimbBlocked` | `packages/server/src/world/flee.ts` | 도망 출구 선택(후보 필터·비전투 판정·순차 굴림)과 도착 판정(순수). 도망 등반 후보 술어 |
| `createApplyFall` | `packages/server/src/ws/climbFall.ts` | 낙상 피해 반영(전투상태 hp 감소·라이브 되쓰기·마킹)과 관찰자 `world:fellObserved` 통지 |
| `notifyPlayerDeath` | `packages/server/src/ws/playerDeathNotice.ts` | 플레이어 사망 통지 공용 헬퍼(health-pulse와 낙상 사망이 공유, [`combat.md`](combat.md)) |
| `createMoveDeps` | `packages/server/src/ws/moveWiring.ts` | `world:move` 의존 조립 — 기본 이동 묶음에 낙상 의존(`fall`·`climbRng`·`applyFall`)을 더한다 |
| `runFlee`·`createFleeHandler` | `packages/server/src/ws/handlers/flee.ts` | 도망 실행 코어(명령과 자동 도주가 공유)와 `combat:flee` 핸들러(조립은 `ws/fleeWiring.ts`) |
| `evaluateDepartureGates`·`evaluateDestinationGates` + 게이트 predicate | `packages/server/src/world/moveGates.ts` | A4 §1 게이트 검사(출발 측 1b~12, 목적지 측 15~20. 등반 13·은신 14는 배열 밖 `tryMove` 단계). 몸 조건 공용 술어 `isNakedBlocked`·`isFemaleOnlyBlocked`·`isMaleOnlyBlocked`·`isFlightBlocked`를 이동 게이트와 도망 후보 필터가 공유한다 |
| `resolveMoveStealth`·`hideChance`·`hideItemChance` 등 | `packages/server/src/world/stealth.ts` | 숨어·물건 숨기기 성공률, 대기 간격과 이동 은신 유지 굴림(순수) |
| `createHideItemHandler` | `packages/server/src/ws/handlers/hideItem.ts` | 방 바닥 물건 숨기기 핸들러(조립은 `ws/hideWiring.ts`) |
| door 전이 함수·`keyMatch`·플래그 헬퍼 | `packages/server/src/world/door.ts` | open/close/lock/unlock/picklock 상태머신 + 열쇠 매칭 + 따기 클래스·확률 |
| `findExit` | `packages/server/src/world/findExit.ts` | 문 명령·`go`의 출구 이름 접두·서수 해석(오라클 `find_ext`) |
| `evaluateGoDepartureGates`·`evaluateGoDestinationGates`·`createGoMoveProfile`·`GO_TEXT` | `packages/server/src/world/goGates.ts` | `go` 게이트(원 게이트 함수가 판정하고 거부 문구만 `go` 원문) + `go` 이동 프로필 |
| `createGoHandler` | `packages/server/src/ws/handlers/go.ts` | `world:go` 핸들러(사전 단계·출구 해석·`moveThroughExit` 호출, 응답은 `move.ts`와 공유) |
| `checkRoomExits` | `packages/server/src/world/checkExits.ts` | 방 입장 시 그 방 출구의 자동 재잠금/재닫힘(순수 함수) |
| `createRoomChannelAdapter` | `packages/server/src/ws/roomChannelAdapter.ts` | `ChannelPort` 실 구현 — 방 멤버 동기 fan-out |
| `judgeRecall`·`RECALL_ROOM_ID` | `packages/server/src/world/recall.ts` | 귀환 순수 판정(전투 → 광장 → 그룹 → 도력 박탈 여부)과 목적지 `recallDestination`(패거리귀환이면 3300 + 패거리 번호, 아니면 1001) |
| `judgePrepare`·`prepareInterval`·`clearsPrepareOnArrival` | `packages/server/src/world/trapPrepare.ts` | 경계 판정(이미 경계 → 대기)·대기 간격·도착 해제 함정 번호 규칙(순수) |
| `clearPrepareOnArrival`·`setTrapPrepare` | `packages/server/src/character/trapPrepare.ts` | 캐릭터 문서 `trapPrepare`의 불변 갱신 |
| `createRecallHandler`·`createPrepareHandler`·`createPushHandler` | `packages/server/src/ws/handlers/recall.ts`·`prepare.ts`·`push.ts` | `world:recall`·`world:prepare`·`world:push` 핸들러(조립은 `ws/movementCommandDeps.ts`) |
| `teleportCandidates`·`pickTeleportRoom`·`isTeleportResisted` | `packages/server/src/world/teleport.ts` | 축지법의 목적지 후보·추첨·저항 판정(순수) |
| `relocateByTeleport` | `packages/server/src/ws/relocateByTeleport.ts` | 축지법 재배치 → 위치 저장 → 도착 방 화면 |
| `notifyRecallObserved`·`notifyPrepareObserved` | `packages/server/src/ws/handlers/movementObservers.ts` | 귀환·경계 관찰자 통지(PDMINV·투명 판정) |

### 그래프 타입 (`shared/worldGraph.ts`)

```ts
export type ExitEdge = {
  name: string
  targetRoomId: number   // raw exit의 room(대상 방 번호) 매핑
  flags: number[]        // 32비트 출구 플래그(바이트당 1원소). 라이브 가변(문 상태)
  key: number            // 열쇠 ID(keyMatch가 obj.ndice와 대조)
  ltime: number          // 마지막 상태 변경 실초(기본 0). 라이브 가변
  interval: number       // 재잠금/재닫힘 지연 초(로드 시 0)
}

export type RoomNode = {
  roomId: number
  name: string
  shortDesc: string
  longDesc: string
  exits: ExitEdge[]
  items: ItemInstance[]
  flags: number[]         // 64비트 raw 방 flags(8바이트). 불변(콘텐츠)
  occupants: Set<string>  // 방에 있는 characterId 집합. 라이브 가변
  lolevel?: number        // 방 레벨 하한(원본 room.lolevel). 0은 제한 없음. 불변
  hilevel?: number        // 방 레벨 상한(원본 room.hilevel). 0은 제한 없음. 불변
  special?: number        // 방 special 번호(원본 room.special). 패거리 전용·결혼 게이트가 대조. 불변
  trap?: number           // 방 함정 번호(원본 room.trap). 0은 함정 없음. 경계 도착 해제가 대조. 불변
}

export type DirectionHints = { cardinal: ExitEdge[]; other: ExitEdge[] }
export function getDirectionHints(room: RoomNode): DirectionHints
```

**가변성 경계** (프로젝트 CRITICAL immutability 규칙의 의도된 carve-out): 라이브 가변은 `RoomNode.occupants`(점유자 Set)와 `ExitEdge.flags`·`ExitEdge.ltime`(문 상태머신)뿐이다. 정적 로드 필드 전부와 `RoomNode.flags`(64비트 방 flags)는 불변이다. 방 flags(불변)와 출구 flags(가변 문 상태)를 혼동하지 않는다.

`lolevel`·`hilevel`·`special`은 타입상 선택 필드지만 `loadWorldGraph`가 항상 채운다(`rooms.json`의 값, 없으면 0). 소비자(`levelGate`·`checkFleeArrival`·`familyOnlyGate`·`marriageGate`)는 `?? 0`으로 읽어 필드가 없는 손수 만든 노드도 "제한 없음"으로 다룬다. 기준 데이터에서 `lolevel > 0`인 방은 37곳, `hilevel > 0`인 방은 2곳이다.

`trap`도 같은 규칙이다 — `loadWorldGraph`가 `rooms.json`의 `trap`(없으면 0)을 채우고 소비자(`clearPrepareOnArrival`)는 `?? 0`으로 읽는다. 기준 데이터의 함정 방은 32곳이다(1(구덩이) 17, 2 4, 3 5, 5 1, 7 4, 49 1 — 49는 `3601 혼돈의 땅 입구`의 정의 없는 값). 지금 읽는 곳은 경계 도착 해제(아래 §경계와 도착 해제)뿐이고, 함정 발동은 이식하지 않았다(§제약사항).

`getDirectionHints`는 노드 필드로 인스턴스를 생성하지 않는 on-demand 파생 조회다. 출구를 기본 6방향(`동/서/남/북/위/밑`)과 그 외(명명·대각·밖)로 분류한다. 무한 월드에는 좌표(x/y/z)가 없어 좌표를 합성하지 않는다.

### 로드 (`server/worldGraph.ts`)

`loadWorldGraph(worldRoot?)`가 `rooms.json` 배열을 읽어 `room.id`를 키로 하는 Map을 구성한다. 출구는 `ltime=0`·`interval=DEFAULT_EXIT_INTERVAL_SEC(0)`으로 초기화하고, `occupants`는 빈 Set으로 시작한다(이동 시 채워짐). raw flags·items는 복사(deep-copy)해 폐기될 raw 번들과 배열을 공유하지 않는다. objmon 템플릿·리스폰·몬스터 로딩은 하지 않는다(후속 에픽). 순수 함수 — 전역·부수효과 없이 Map만 반환한다.

## 동작

### tryMove 통합 이동 경로

원본 A4 §8의 4중 복제 이동 코드(`move`/`go`/`flee`/`sneak`)를 단일 `tryMove(deps, actor, selector, mode)`로 통합한다. `tryMove`가 받는 mode는 `TryMoveMode = Exclude<MoveMode, 'flee'>`, 곧 `directional | named | sneak`다(`sneak` 값은 타입에만 남고 이 값으로 부르는 명령은 없다 — §은신 유지 단계). 셋은 **출구 선택 방식만** 갈리고 게이트 검사 본체·통과 후 부수효과를 공유한다. `flee`는 `MoveMode`에는 남아 있지만 `tryMove`가 받지 않는다. 도망은 자체 출구 선택·도착 판정(아래 §도망 경로)을 쓰고 공용 게이트 검사를 타지 않으며, 재배치만 `relocateOccupant`로 공유한다. `flee` mode 값은 presence 문맥과 `relocateOccupant` ctx에만 쓰인다.

이동자는 `TryMoveActor = MoveActor & { level, class, flags, gender, carriedWeight, familyId, dexterity, hpCurrent, fallResistance }`다. 침묵·전투·비행·경비·성별·무소지·레벨·패거리 전용 게이트와 은신 유지 굴림(`dexterity` → 보너스), 등반 낙상 단계(`hpCurrent`·`fallResistance`)가 읽는 값이며, `familyId`는 `family?.id ?? 0`(원본 `daily[DL_EXPND].max`), `hpCurrent`는 이동 시각 전투상태 hp, `fallResistance`는 `() => number` 지연 함수다. `flags`는 호출부(move 핸들러)가 `composeCharacterFlags(character, now)`로 1회 합성하고, `gender`는 라이브 문서 값, `carriedWeight`는 그 flags로 계산한 `carryState(live, flags).weightCarried`다. 그래서 `MoveHandlerDeps`가 `now: () => number`(번들 시계와 같은 인스턴스)를 주입받는다. 방송·훅 seam이 받는 `MoveActor`는 넓히지 않는다(presence 방송·사망 재배치·부활 통지는 게이트를 타지 않는다).

의존성은 인자 주입 seam(`TryMoveDeps`: `resolveRoom`·`currentHour`·`broadcastLeave`·`broadcastJoin`·`onRoomEntered`·`onRoomLeft`·`stealthRng`·`releaseStealth`·`climbRng`·`applyFall`)으로 받는다(전역 금지). `TryMoveBaseDeps`는 `climbRng`·`applyFall`을 뺀 기본 묶음으로, 도망·아이템 사용·정보 조립처럼 등반 단계를 타지 않는 경로가 그대로 받고 이동 명령만 `createMoveDeps`가 두 필드를 채운다. 순서:

1. 출발 방 = `resolveRoom(actor.currentRoomId)`. 없으면 거부.
2. 출구 해석 — `selector`와 이름이 일치하고 `XNOSEE` 아닌 출구를 선형 탐색. 못 찾으면 거부.
3. 도착 방 = `resolveRoom(exit.targetRoomId)`. 미해석(dangling)이면 undefined를 그대로 게이트 검사에 넘긴다.
4. 출발 측 게이트 검사 `evaluateDepartureGates({ exit, sourceRoom, targetRoom, actor: { characterId, level, class, flags, gender, carriedWeight, familyId }, currentHour })` 실행. 거부면 이동 취소(재배치·방송 없음)이고 굴리지 않는다.
4b. 등반 낙상 단계(13) — 아래 §등반 낙상 단계. 사망 또는 `XCLIMB` 부상이면 은신을 굴리지 않고 `fell`로 멈춘다.
5. 은신 유지 단계(14) — 아래 §은신 유지 단계.
6. 목적지 측 게이트 검사 `evaluateDestinationGates(같은 입력)` 실행. 거부면 이동 취소이며 4b의 피해와 5단계의 해제는 남는다.
7. 통과 시 `relocateOccupant(deps, sourceRoom, targetRoom, actor, { mode, exit })`.

결과는 판별 유니온 `TryMoveResult`다.

| 갈래 | 조건 | 싣는 값 |
|---|---|---|
| `ok: true` | 통과 | `arrivedRoom`, `stealth`, `fall`(`none` 또는 `XREPEL` 부상 `hurt{halts:false}`) |
| `ok: false, kind: 'rejected'` | 출구 없음·게이트 거부 | `reason`, `stealth`, `fall`. 출구 없음·출발 측 거부는 굴리지 않았으므로 `stealth: 'not-hidden'`·`fall: none`이고, 목적지 측 거부는 이미 실행한 결과(`XREPEL` 부상 피해·은신 해제)를 싣는다 |
| `ok: false, kind: 'fell'` | `XCLIMB` 부상(`hurt{halts:true}`) 또는 사망 | `fall`, `stealth: 'not-hidden'`. 거부 문구가 없다(원본은 낙상 문구 뒤 아무 문구 없이 끝난다) |

`stealth`는 은신 단계 결과(`not-hidden | kept | lost-roll | lost-ineligible`)다.

**`relocateOccupant`** — 이동과 도망이 공유하는 재배치다. 게이트 검사는 호출부 책임이고 이 함수는 검사 없이 재배치만 한다. 순서: `broadcastLeave`(actor가 아직 출발 방 점유자, ctx `{ change: 'moved-out', mode, exit }`) → 출발 방 `occupants.delete` → `onRoomLeft`(delete 후여야 빈 방 deactivate가 성립) → 도착 방 `occupants.add` → `broadcastJoin`(actor가 이미 도착 방 점유자, ctx `{ change: 'moved-in', mode, exit }`) → `onRoomEntered`. 이 훅이 월드 훅 뒤에 가 본 방도 기록한다([`region-map.md`](region-map.md) §기록).

**방 훅 격리** — `currentRoom`은 `relocateOccupant`가 돌아온 뒤에 호출자가 바꾸고 저장 표시한다. 두 훅은 방 활성화·리스폰·출구 재설정을 하므로 던질 수 있어, 라이브 월드 조립(`ws/liveWorldWiring.ts`)이 `isolateRoomHooks`(`ws/isolatedRoomHooks.ts`)로 한 번 감싼 훅을 `tryMoveDeps`에 넣는다. 훅이 던지면 훅 이름·방 번호·캐릭터 id를 오류 로그로 남기고 이동을 끝까지 마친다. 그래서 점유·`currentRoom`·저장 표시가 모두 도착 방을 가리킨다. `tryMoveDeps`를 쓰는 걷기·들어가기·도망(자동 도주 포함)·귀환·축지법(시전·아이템·대화)·초인의 돌에 모두 적용된다. 사망 부활은 사망 seam이 스스로 격리한다([`combat.md`](combat.md)).

방송 seam 시그니처는 `broadcastLeave(room, actor, ctx)`·`broadcastJoin(room, actor, ctx)`다. `ctx`는 변화 문맥이다 — 이동 퇴장은 `{ change: 'moved-out', mode, exit }`, 이동 도착은 `{ change: 'moved-in', mode, exit }`로 사용한 mode와 출구를 싣는다(`world/presence.ts`의 `PresenceLeaveContext`·`PresenceJoinContext`). 같은 seam을 세션 진입(`entered`)·종료(`exited`)도 쓰며 이때 ctx는 `change`만 갖는다. 종료의 `exited`는 `release`가 **실제로 점유를 해제했을 때만** 방송한다. 프로덕션 연결은 `ws/presenceBroadcaster.ts`가 이를 `world:presence`로 바꿔 방 송신기(`ws/roomBroadcast.ts`)로 이동자를 제외한 방 점유자에게 보낸다([`live-world-foundation.md`](live-world-foundation.md)). 전송이 연결되지 않은 호출자의 기본값은 no-op이다.

`directional/named/sneak`는 출구 선택 단계에서 의도적으로 동일한 이름 탐색이다 — 은신 유지 판정은 mode와 무관하게 은신 유지 단계가 맡아 선택 단계에서 갈리지 않는다. 방송 ctx의 `mode`는 `world:presence` `moved-out`의 `fled`(`mode === 'flee'`)를 가르는 데만 쓰인다.

### 도망 경로 (`world/flee.ts`·`ws/handlers/flee.ts`)

오라클 command7.c `flee()`를 순수 계층과 실행 코어로 나눠 옮긴다. 실행 코어 `runFlee(deps, characterId, now)`(`ws/handlers/flee.ts`)는 도망 명령 핸들러와 자동 도주(`ws/autoFleeWiring.ts`, [`combat.md`](combat.md) §자동 도주)가 공유한다. 이전의 `flee` mode·`FleeRng`·`defaultFleeRng`·`chooseFleeExit`은 없다. 도망은 공용 게이트 검사(특히 전투 게이트)를 타지 않는다. 전투 게이트에 막히면 도망이 성립하지 않기 때문이다.

**`selectFleeExit(input, rng)`** — 입력 `{ sourceRoom, actor: { characterId, class, flags, gender, carriedWeight, dexterity }, currentHour }`, 굴림 seam은 `(min,max)=>number`(`CombatRng`와 구조가 같다. world/는 combat/을 import하지 않는다). 순서:

1. 출구를 앞에서부터 후보 필터에 걸러 후보 목록을 만든다. 제외 조건은 오라클 순서대로 `XCLOSD`, 등반(`isFleeClimbBlocked` — `XCLIMB`·`XDCLIM` 출구 + 이동자에게 `PLEVIT` 없음), 무소지(`isNakedBlocked`), 성별(`isFemaleOnlyBlocked`·`isMaleOnlyBlocked`), 비행(`isFlightBlocked`), `XINVIS`(이동자에게 `PDINVI`가 없을 때), `XSECRT`, `XNOSEE`, 시간(`isTimeBlocked` — 이동 시간 게이트와 같은 경계), 경비(`XPGUAR` 출구 + 출발 방 `MPGUAR` 몬스터, 이동자 `PINVIS` 없음 + class < CARETAKER. 오라클 flee는 이동과 달리 MDINVI 분기·SUB_DM 임계가 없다)다. 무소지·성별·비행은 이동 게이트와 같은 공용 술어(`moveGates.ts`)를 쓰고(남성은 `gender === MOVE_GATE_MALE`만), 등반은 이동 등반 단계(`XCLIMB`·`XREPEL`에서 낙상 굴림·피해, §등반 낙상 단계)와 판정식이 달라 별도 술어를 쓰며 낙상 없이 후보에서 빼기만 한다. 이동의 `XREPEL`·낙상을 도망에 넣지 않는다.
2. 후보가 0개면 `failed`다(굴림·비전투 검사 없음).
3. 첫 후보에서 한 번 `isFightingInRoom(sourceRoom, characterId)`를 본다. 거짓이면 `not-fighting`이다. 후보가 있는 한 비전투 판정은 출구와 무관하다.
4. 후보마다 `rng(1,100) < 65 + bonusOf(dex)*5`를 굴려 처음 성공한 후보를 `chosen`으로 정한다. 앞쪽 출구일수록 잘 뽑히는 편향은 오라클 그대로이며 균등 무작위가 아니다. 전부 실패하면 `failed`다.

결과는 `{ kind: 'not-fighting' } | { kind: 'failed' } | { kind: 'chosen', exit }`다. 순수 함수이며 입력을 변형하지 않는다.

**`checkFleeArrival(targetRoom, level)`** — 도착 판정이며 판정 순서는 dangling → 레벨 → 정원이다. 실패하면 `{ ok: false, reason }`이고 `reason`이 `combat:flee` `bounced`의 표시 문구다. 이동 게이트와 달리 class 면제가 없다.

| 판정 | 조건 | reason |
|---|---|---|
| dangling | `targetRoom === undefined` | `그쪽으로 지도가 없습니다`(이동 dangling 게이트 문구 재사용) |
| 레벨 | `lolevel > level` 또는 `hilevel !== 0 && level > hilevel` | `어떤 힘에 의해 다시 되돌아 왔습니다.`(command7.c:117 원문, 마침표 유지) |
| 정원 | `isRoomFull`(이동 정원 게이트와 같은 근사) | `도망갈려는 방의 정원이 가득 찼습니다!`(command7.c:125) |

**실행 순서** (`runFlee`가 1~5단계를 맡는다. 결과는 판별 유니언 `not-fighting` | `events` | `internal`이며 `error` 이벤트와 상관 id는 만들지 않는다):

1. 라이브 캐릭터와 출발 방(라이브 문서 `currentRoom`)을 해석하고 `composeCharacterFlags(character, now)`를 1회 합성한다. 못 찾으면 `internal`이다. `selectFleeExit`의 actor에는 `gender`(라이브 문서)와 `carriedWeight`(같은 flags로 계산한 `carryState(live, flags).weightCarried`, 착용품 포함)를 이동 핸들러와 같은 출처로 싣는다.
2. `selectFleeExit`를 호출한다. `not-fighting`이면 `not-fighting`으로 끝난다. `failed`면 outcome `failed`(`expLost: 0`)로 끝난다.
3. 출구가 정해지면 `releaseStealth`로 은신을 풀고 팔라딘 경험치 손실 `paladinFleePenalty(class, level, exp)`를 먼저 매긴 뒤(오라클 순서) 도착을 판정한다.
4. 도착 판정이 실패하면 outcome `bounced{reason}`이다. 재배치·방송은 없고, 경험치를 잃었을 때만 영속화(`markCharacterDirty`)하고 `character:stats`를 보낸다.
5. 통과하면 `relocateOccupant(..., { mode: 'flee', exit })`로 재배치한다(leave 방송이 `world:presence` `moved-out`에 `fled: true`를 싣는다). 이어 라이브 엔트리를 **다시 읽어** `min(expLost, exp)`를 뺀 경험치와 새 `currentRoom`, 등록된 전투상태의 hp·mp를 얹은 새 문서를 `register`·`markCharacterDirty`한다(훅이 엔트리를 교체했을 수 있다). 실제로 뺀 경험치만큼 무기 숙련과 마법 영역도 줄고, 되돌아옴의 영속화도 같다([`combat.md`](combat.md) §무기 숙련의 하향). 재조회에 실패하면 `internal`이며 점유 이동·방송은 되돌리지 않는다(조립 오류 한정).
6. 이벤트 순서는 `fled`가 `combat:flee` → (잃었으면) `character:stats` → 도착 방 `world:room`, `failed`·`bounced`가 `combat:flee` → (잃었으면) `character:stats`다.

호출자는 결과를 각자 옮긴다.

- **명령 핸들러**(`createFleeHandler(deps)`가 만드는 `combat:flee` 핸들러): `not-fighting` → `error{rule_rejected, "누구에게서 도망가시려구요?"}`(`id`를 `correlationId`로 반향), `internal` → `error{internal}`, `events` → 그대로 반환한다.
- **자동 도주**(`createAutoFlee`의 `execute`): 도망 명령과 같은 `fleeDeps` 인스턴스로 `runFlee`를 부른다. `events`는 같은 순서로 본인에게 `sendToCharacter`로 보내고(건별 격리), `not-fighting`은 아무것도 하지 않고, `internal`과 예외는 로그만 남긴다. 실행은 creatureTick 슬롯 안에서 일어나며, 같은 틱의 두 상황은 사망 seam의 부활 이동과 같은 경로이고 새 장치를 두지 않는다.
  - 출발 방 비활성화: 도망자가 출발 방의 유일한 점유자였으면 `relocateOccupant`의 `onRoomLeft`가 방을 비활성화하고, creatureTick은 그 방의 남은 몬스터를 `isActive` 검사에서 멈춘다. 오라클도 도망 뒤 재순회에서 플레이어 없는 방의 몬스터를 `del_active`한다(`update.c:254-257`).
  - 도착 방 몬스터의 같은 틱 행동: 도착 방이 이미 활성이고 `activeRooms()` 스냅샷에서 뒤 순번이면 같은 틱에 그 방 몬스터가 도망자에게 행동할 수 있다. 새로 활성화된 도착 방은 스냅샷 밖이라 다음 틱부터 돈다. 오라클은 도망 뒤 `cp = first_active`로 목록을 처음부터 다시 돌아 새 활성 방 몬스터도 같은 패스에 행동할 수 있다. 이 차이는 바꾸지 않는다(아래 §제약사항).

출발 방 몬스터의 `enemies`는 지우지 않는다(오라클 그대로). 같은 방으로 돌아오면 다시 전투 중이 된다. 프로토콜 계약은 [`protocol-commands.md`](protocol-commands.md)·[`protocol-events.md`](protocol-events.md), 경험치 손실 계산은 [`combat.md`](combat.md) §도망 명령이 기준이다.

### 게이트 검사 (`moveGates.ts`)

A4 §1 순서(1b~20)를 두 배열 순서로 인코딩한다. 출발 측(1b~12)은 `evaluateDepartureGates`, 목적지 측(15~20)은 `evaluateDestinationGates`가 순차 평가하며 각각 첫 거부에서 즉시 정지한다. 게이트 13(등반)과 14(은신)는 거부가 아니라 부수효과라 두 배열 밖에서 `tryMove`가 실행한다. `MOVE_GATE_ORDER`는 출발 측·`등반`·`은신`·목적지 측을 이은 전체 순서를 노출한다. 순수 함수 — 입력을 변형하지 않는다.

| 순서 | 게이트 | 처리 | 대기 에픽 |
|---|---|---|---|
| 1b | dangling(`targetRoom===undefined`) | **강제** | — |
| 2 | 침묵 `PSILNC` | **강제** | — |
| 3 | 전투 중 | **강제** | — |
| 4 | 잠김 `XLOCKD` | **강제** | — |
| 5 | 닫힘 `XCLOSD` | **강제** | — |
| 6 | 비행 `XFLYSP` | **강제** | — |
| 7·8 | 야간/주간 `XNGHTO`/`XDAYON` | **강제** | — |
| 9 | 경비 `XPGUAR`+`MPGUAR` | **강제** | — |
| 10·11 | 성별 `XFEMAL`/`XMALES` | **강제** | — |
| 12 | 무소지 `XNAKED` | **강제** | — |
| 13 | 등반 `XCLIMB`/`XREPEL` | 게이트 배열 밖 — `tryMove`의 등반 낙상 단계(아래) | — |
| 14 | 은신 유지 | 게이트 배열 밖 — `tryMove`의 은신 유지 단계(아래) | — |
| 15·16 | 레벨 `lolevel`/`hilevel` | **강제** | — |
| 17 | 정원 `RONEPL`/`RTWOPL`/`RTHREE` | **강제(근사)** | 가시성 필터 E5 |
| 18 | 패거리 `RFAMIL`(37) | **강제**(class 면제 없음) | — |
| 19 | 패거리 전용 `RONFML`(38) | **강제**(class < DM만) | — |
| 20 | 결혼 `RONMAR`(40) | **강제**(class < DM만, 집 번호·초대 명단) | — |

침묵·비행·성별·무소지 게이트의 입력 출처: 침묵·비행은 합성 flags의 `PSILNC`·`PFLYSP`를 읽는다. 성별은 라이브 문서 `gender`이며 `=== 1`만 남성이고 미설정은 남성이 아니다(원본 PMALES 미세팅과 같다). 소지 무게는 `carryState`의 `weightCarried`(착용품 포함, 오라클 `weight_ply`)다. 게이트 모듈은 `items/`를 import하지 않으므로 남성 값은 로컬 상수 `MOVE_GATE_MALE`로 두고 테스트가 `items/flags.ts`의 `MALE`과 같음을 단언한다.

gate 1(출구 존재)과 `XNOSEE` 이름 탐색 제외는 `tryMove`가 담당한다(게이트 검사 밖). `MOVE_GATE_ORDER`는 단계 이름을 순서대로 노출해 순서 검증 테스트에 쓴다.

#### 등반 낙상 단계 (게이트 13, `command2.c:443-465`)

원본 `move()`의 등반 단계다. 거부가 아니라 피해·사망을 일으키는 부수효과라 게이트 배열 밖에서 출발 측 게이트 통과 직후, 은신 유지 단계 앞에 `tryMove`가 실행한다. 판정·굴림은 순수 계층 `world/climb.ts`가 맡고, 피해 반영은 `applyFall` seam이 맡는다.

- **발동**: `isClimbRollRequired(exit, flags)` — `(XCLIMB ∨ XREPEL) ∧ ¬PLEVIT`일 때만 굴린다. `XDCLIM`은 낙상 확률에 50을 더할 뿐이라 단독 출구는 굴리지 않는다(이동 자유).
- **낙상 확률**: `fall = (XDCLIM ? 50 : 0) + 50 − fallResistance`, 굴림 `mrand(1,100) < fall`(strict)이면 낙상이다. `fall ≤ 1`이어도 원본처럼 굴림은 소비한다. 발동하지 않으면 굴리지 않는다.
- **낙상 저항**: `fallResistance(dexterity, inventory)` = `bonusOf(dex)*5 + Σ(착용 중이며 OCLIMB인 아이템) pdice*3`. 착용하지 않은 아이템은 세지 않는다. `TryMoveActor.fallResistance`는 지연 함수라 발동하는 출구에서만 계산한다.
- **피해·결과**: 피해 `mrand(5, 15 + trunc(fall/10))`. `hpCurrent ≤ 피해`면 `died`, 아니면 `hurt{damage, halts}`다. `halts`는 출구가 `XCLIMB`일 때만 참이다.
- **이동 중단**: `died`와 `XCLIMB` 부상은 `kind:'fell'`로 멈추고 은신을 굴리지 않는다. `XREPEL` 부상은 피해만 남기고 이동을 이어 가며, 목적지 측 게이트가 거부해도 피해는 남는다.
- **`applyFall`**: 낙상이면(`outcome.kind ≠ 'none'`) 출발 방 점유 중(leave 방송 전) 1회 부른다. 실 구현 `createApplyFall`(`ws/climbFall.ts`)은 다음과 같다.
  - 부상: 전투상태 `hpCurrent -= damage`(in-place) → 라이브 엔트리 재조회 → `applyVitals`로 되써 `register`·`markCharacterDirty` 1회 → 관찰자 `died:false`.
  - 사망: 전투상태 `hpCurrent = 0` → 관찰자 `died:true`. 되쓰기·마킹은 하지 않는다 — 뒤이어 부르는 사망 seam이 부활 문서를 등록·마킹한다.
  - 전투상태(부상이면 라이브 엔트리도)가 없으면 아무것도 바꾸지 않고 로그만 남긴다. 던지지 않는다.
- **관찰자 통지 `world:fellObserved`**: 출발 방의 본인을 뺀 점유자에게 보낸다. 수신자 필터는 `world:hideObserved`와 같은 투명 필터(`actorObservedForFlags` — 행위자 투명(PINVIS)이고 수신자에게 PDINVI가 없으면 건너뜀)다. 투명 판정은 이동 시각에 합성한 flags 스냅샷을 읽고, 이름을 해석하지 못하면 생략하며, 실패는 격리해 로그만 남긴다.

**이동 핸들러 응답** (`ws/handlers/move.ts`): hp 출처는 전투상태 `hpCurrent`이고 없으면 라이브 문서 hp다. 전투상태가 없을 때는 등반 판정이 걸리는 출구(`isClimbRollRequired`, `findMoveExit`로 tryMove와 같은 탐색)로 가는 이동만 `error{internal}`로 격리하고 그 밖의 이동은 그대로 진행한다. 상태를 새로 만들지 않는다.

| 결과 | 응답 |
|---|---|
| 부상 뒤 통과 | `[world:fell{hurt}, character:stats, (world:stealthFailed), world:room]` |
| `XCLIMB` 부상 | `[world:fell{hurt}, character:stats]`(error 없음) |
| 부상 뒤 목적지 측 거부 | `[world:fell{hurt}, character:stats, (world:stealthFailed), error]` |
| 사망 | `world:fell{died}`를 `sendToCharacter`로 먼저 push → `notifyPlayerDeath`(사망 seam → 부활 알림 → death 스냅샷 → 사망한 방 `world:room` → stats, health-pulse와 공유) → 반환 없음 |

`character:stats`는 `applyFall`이 되쓴 뒤 재조회한 문서로 만든다. 사망의 출발 방은 이동 전 방이다(tryMove가 멈춰 재배치하지 않았다). 반환 이벤트는 핸들러가 끝난 뒤에야 송신되어 핸들러 안에서 push한 사망 통지보다 늦으므로, 사망은 `world:fell{died}`를 반환하지 않고 먼저 push한다. 의존은 `ws/moveWiring.ts` `createMoveDeps(base, attackDeps)`가 조립한다 — 레지스트리·사망 seam·송신기·logger·굴림은 `attackDeps`의 같은 인스턴스이고, `liveWorldWiring`은 `MoveBaseDeps` 타입만 쓴다. 프로토콜 계약은 [`protocol-events.md`](protocol-events.md) `world:fell`·`world:fellObserved`다.

#### 은신 유지 단계 (게이트 14, `command2.c:467-492`)

원본은 경비·성별·맨몸·등반 검사 뒤, 목적지 방 레벨·정원·패거리·결혼 검사 앞에서 은신을 굴린다. 포트는 그 자리, 곧 등반 낙상 단계 직후 목적지 측 게이트 앞에 `resolveMoveStealth`를 둔다(D9). 결과는 다음과 같다.

| 결과 | 조건 | 효과 |
|---|---|---|
| `not-hidden` | 이동자에게 PHIDDN 없음 | 굴림 없음 |
| `lost-ineligible` | 숨었으나 자격 없음(도둑·자객·class > INVINCIBLE이 아님. INVINCIBLE·RANGER 포함) | 굴림 없이 해제. 본인 문구 없음 |
| `kept` | 자격 있음 + 굴림 `mrand(1,100) <= chance` | 은신 유지한 채 이동 |
| `lost-roll` | 자격 있음 + 굴림 `> chance` | 해제 + 본인에게 `world:stealthFailed`, 이동은 계속 |

- 확률은 `chance = MIN(85, 5 + 6*floor((level+3)/4) + 3*bonus[dex])`다. 실명(PBLIND)이면 그 뒤에 `MIN(chance, 20)`을 적용한다. 자격이 있을 때만 굴림을 정확히 1회 부른다(`StealthRng`, 월드 난수 seam).
- 해제(`lost-roll`·`lost-ineligible`)는 출발 방 점유 중에 `releaseStealth`를 1회 부르고, leave 방송 앞에서 일어난다. 라이브 `hidden`이 먼저 바뀌어야 presence 방송이 다시 합성하는 flags가 해제를 읽는다. 같은 방 관찰자에게는 `revealed`가 간다.
- 출발 측 게이트가 거부하거나 등반 낙상이 이동을 멈추면(`fell`) 굴리지 않아 은신이 그대로다. 목적지 측 게이트(레벨·정원·패거리·패거리 전용·결혼)가 거부해도 이미 굴린 결과(해제 포함)는 남는다.
- `world:stealthFailed`는 `lost-roll`일 때만 이동 결과(`world:room`)나 거부 응답보다 먼저 나간다. `lost-ineligible`은 원본에 문구가 없어 보내지 않는다.
- 출발 방송(`moved-out`)은 PHIDDN과 무관하게 나가고 도착 방송(`moved-in`)은 숨은 채 도착한 주체에게는 보내지 않는다.
- sneak(은신술) 명령과 그 안의 MBLOCK 루프는 원본에서 도달할 수 없어 옮기지 않는다([character-flags.md](character-flags.md) §은신 라이브 작성자와 해제 지점). `MoveMode`의 `sneak` 값은 타입에만 남고 이 값으로 `tryMove`를 부르는 명령은 없다.

`MoveGateInput`은 `{ exit, sourceRoom, targetRoom, actor: { characterId, level, class, flags, gender, carriedWeight, familyId }, currentHour }`다. 이동자·출발 방을 읽는 강제 게이트의 판정은 다음과 같다. 거부 문구는 기존 게이트처럼 마침표를 붙이지 않는다.

| 게이트 | 거부 조건 | 문구 |
|---|---|---|
| 침묵(2) | 이동자 flags에 `PSILNC`가 있다(command2.c:362) | `당신은 움직일수 없습니다` |
| 전투(3) | 출발 방 `creatures` 중 `enemies`에 이동자 `characterId`가 있는 개체가 하나라도 있다(`isFightingInRoom`, 오라클 `ply_is_attacking`). 도망 판정과 같은 술어다 | `싸우는 중에는 이동할 수 없습니다` |
| 비행(6) | 출구에 `XFLYSP`가 있고 이동자 flags에 `PFLYSP`가 없다(command2.c:395) | `그 쪽으로는 날아서 가야 될것 같군요` |
| 경비(9) | 출구에 `XPGUAR`가 있고 이동자 class < `SUB_DM`이며 출발 방에 `MPGUAR` 몬스터가 있는데, 이동자에게 `PINVIS`가 없거나 그 몬스터에게 `MDINVI`가 있다. 걸린 첫 몬스터 이름을 쓴다 | `<몬스터 이름>이/가 당신의 길을 막습니다`([조사 규칙](transport-shell.md#이름-뒤-조사)) |
| 성별(10) | 출구에 `XFEMAL`이 있고 이동자가 남성이다(command2.c:428) | `여성만 들어갈수 있습니다. 여탕인가~~`(원문이 마침표로 끝나지 않아 그대로) |
| 성별(11) | 출구에 `XMALES`가 있고 이동자가 남성이 아니다(command2.c:433) | `남성만 들어갈수 있습니다` |
| 무소지(12) | 출구에 `XNAKED`가 있고 소지 무게 > 0이다(command2.c:438) | `뭘 가지고는 들어갈수 없습니다` |
| 레벨(15) | `lolevel > level`이고 class < `INVINCIBLE` | `레벨 N 이상이어야 그 곳으로 갈 수 있습니다` |
| 레벨(16) | `hilevel !== 0`이고 `level > hilevel`이며 class < `CARETAKER` | `그곳으로 갈려면 레벨 N이하여야만 합니다` |
| 패거리(18) | 도착 방에 `RFAMIL`(37)이 있고 이동자 flags에 `PFAMIL`이 없다. class 면제 없음(command2.c:526) | `그곳에는 패거리 가입자만 갈 수 있습니다`(원문 끝의 마침표·공백을 뺀다) |
| 패거리 전용(19) | class < `DM`이고 도착 방에 `RONFML`(38)이 있으며 `actor.familyId`가 방 `special ?? 0`과 다르다(command2.c:530). 패거리 번호는 `family?.id ?? 0`이라 패거리 없음은 0이다 | `그곳은 당신이 갈수 없는 곳입니다` |
| 결혼(20) | class < `DM`이고 도착 방에 `RONMAR`(40)이 있으며 방 `special ?? 0`이 집 번호(없으면 0)와 다르고 그 번호의 초대 명단에도 이름이 없다(command2.c:534-549). 기혼 여부는 보지 않는다. 초대받은 번호의 방 말고는, 번호가 없는 사람은 `special = 0`인 방에만, 번호를 받은 사람은 자기 번호의 방에만 들어간다([`private-house.md`](private-house.md)) | `그곳은 사유지입니다` |

`PINVIS`는 읽기만 한다(라이브 writer는 은둔법 시전 #229이고 이동·도망 게이트는 합성된 P-flag를 읽는다). 레벨 게이트의 class 면제는 이동에만 있다. 도망 도착 판정에는 면제가 없다. 오라클 `move()`와 `flee()`의 차이를 그대로 옮겼다. 이동 대기(`LT_MOVED`·`LT_ATTCK`·`LT_SPELL`, command2.c:306~325)는 오라클에서 주석으로 꺼져 있어 이식하지 않는다.

**시간 게이트**는 게임시각(`currentHour`, 0~23)으로 strict 비교한다 — `XNGHTO`(야간 전용)는 `6<t<20`에 거부(t=6·20 통과), `XDAYON`(주간 전용)은 `t<6 || t>20`에 거부. **정원 게이트**는 알려진 근사다 — 원본은 가시 플레이어 수(`PINVIS` 제외)로 판정하나 여기서는 `occupants.size` 전 카운트로 근사한다(E5 가시성 필터 도입 후 정정).

### 귀환 (`world/recall.ts`·`ws/handlers/recall.ts`)

`world:recall`(`귀환`·`귀`)은 오라클 `return_square`(`command1.c:766-818`)를 옮긴다. 이동 게이트·`check_traps`를 타지 않고 대기시간·비용이 없다. `createRecallHandler` 순서:

1. `now`를 1회 읽고 라이브 엔트리·출발 방을 해석한다. 없으면 `error{internal}`.
2. `judgeRecall({ fighting: isFightingInRoom(source, id), roomId, level, classId, inGroup })` — 원본 순서대로 전투 중이면 `당신은 싸우고 있는 중입니다!!`, 이미 1001이면 `당신은 이미 광장에 와 있습니다!`, 대장이 있거나 따르는 사람이 있으면(원본 3단계 그룹 게이트 `command1.c:787-796`) `먼저 그룹에서 나오세요.`를 `error{rule_rejected}`로 거부한다. 그룹 여부는 [`follow-group.md`](follow-group.md)의 추종 저장소가 답한다.
3. 목적지 `resolveRoom(recallDestination(character))`. 해석하지 못하면(예: 패거리 16 → 3316은 데이터에 없다) 어떤 상태도 바꾸기 전에 `error{internal}`이다(원본은 로드 실패를 검사하지 않는다).
4. `level > 20 && class < INVINCIBLE`이면 도력을 빼앗는다. 라이브 엔트리를 다시 읽어 전투상태 hp·mp를 얹고 `mpCurrent: 0`으로 바꾼 문서를 `commitRefreshedCharacter`로 확정한다. 세션 중 mp의 기준 상태는 전투상태라 문서만 바꾸면 다음 flush가 옛 mp로 덮는다.
5. 출발 방 관찰자에게 `world:recallObserved{vanished}`("님이 갑자기 사라집니다!").
6. `relocateOccupant(tryMoveDeps, source, destination, actor, { exitless: true })` — 출구 없는 재배치(초인의 돌 선례). 출발 방 `exited`, 도착 방 `entered`(announce는 PDMINV·PHIDDN 억제), 활성화·상주 리스폰·문 재닫힘 훅이 돈다. `entered`의 "님이 도착하였습니다."가 원본 8단계(`add_ply_rom`)다.
7. 도착 방 관찰자에게 `world:recallObserved{appeared}`("님이 갑자기 자욱한 연기와 함께 나타났습니다!").
8. 라이브 엔트리를 **다시 읽어** `currentRoom = 목적지 방 번호` 새 문서를 register·마킹한다(재배치 훅이 엔트리를 교체했을 수 있다 — 도망 선례). 재조회가 실패하면 `error{internal}`이고 점유 이동·방송은 되돌리지 않는다(조립 오류 한정).
9. 반환은 `world:recalled{mpDrained}` → (박탈이면) `character:stats` → `world:room`(목적지 방, 시야 게이트 포함)이다.

관찰 통지(5·7)는 행위자 flags에 PDMINV가 있으면 보내지 않는다(원본 `command1.c:808,816`). 투명(PINVIS) 행위자는 PDINVI가 없는 관찰자에게 보내지 않고(원본 "누군가" 마스킹 대신 노출만 막는다), 은신(PHIDDN) 행위자는 원본대로 보낸다 — 숨은 사람도 이름이 알려진다. 행위자 flags는 1단계 시각으로 1회 합성한 값을 두 통지가 함께 쓴다. 귀환은 은신·투명을 풀지 않고 `trapPrepare`도 건드리지 않는다(원본 귀환은 `check_traps`를 부르지 않는다).

목적지는 `recallDestination`이 정한다(원본 `command1.c:811-814`). 문서 `familyRecall`(PFRTUN)이 켜져 있으면 `3300 + (family?.id ?? 0)`, 아니면 광장 1001이다(`FAMILY_RECALL_BASE_ROOM = 3300`). `familyRecall`은 `설정·해제 패거리귀환`이 켜고 끈다([character-flags.md](character-flags.md)). 단계 2의 "이미 광장" 판정은 목적지 계산보다 먼저이고 현재 방이 1001인지만 본다 — 1001에서 패거리귀환이 켜져 있어도 거부한다. 이미 자기 패거리 방(예: 3301의 패거리 1)에 있어도 특례가 없어 `relocateOccupant`가 같은 방에 다시 들어가고, 사라짐·나타남 통지와 presence `exited`·`entered`, `onRoomLeft`→`onRoomEntered`가 각 1회 난다(원본 `del_ply_rom`→`add_ply_rom`과 같다). 경험치 감소는 원본에서 주석 처리돼 있어 없다.

### 경계와 도착 해제 (`world/trapPrepare.ts`·`ws/handlers/prepare.ts`)

`world:prepare`(`경계`)는 오라클 `prepare()`(`command9.c:439-472`)를 옮긴다. 원본 PPREPA(24)와 대기시간 `LT_PREPA`는 캐릭터 문서 `trapPrepare: { active, readyAt } | null` 하나에 담는다([character-flags.md](character-flags.md) §경계 영속 필드 `trapPrepare`). `createPrepareHandler` 순서:

1. `now` 1회 → 라이브 엔트리·방 해석. 없으면 `error{internal}`이고 대기를 소모하지 않는다.
2. `judgePrepare(trapPrepare, now)` — `active`면 `당신은 이미 함정들을 주의하고 있습니다.`, `now < readyAt`이면 `pleaseWaitMessage(readyAt - now)`를 `error{rule_rejected}`로 거부한다. 이미 경계 중이면 대기 중이어도 경계 문구가 먼저다. `now == readyAt`은 통과다.
3. flags를 1회 합성하고 `trapPrepare = { active: !PBLIND, readyAt: now + prepareInterval(class) }`(DM 0초, 그 밖 15초)를 register·마킹한다. 실명이면 대기를 쓰고 두 문구를 내되 `active`를 켜지 않는다(원본 :467-469).
4. 관찰자에게 `world:prepareObserved`("님이 함정을 조심하며 갑니다."). 투명 행위자는 PDINVI 없는 관찰자에게 보내지 않는다. PDMINV는 보지 않는다(원본 :465).
5. 반환 `world:prepared`.

**도착 해제** — 원본 `check_traps`(`room.c:772-`)의 PPREPA 해제 규칙만 옮겼다. `clearPrepareOnArrival(character, arrivedRoom)`은 경계 중이고 `clearsPrepareOnArrival(room.trap ?? 0)`이 참이면(`trap`이 0 또는 1~7) `active: false`로 바꾼 새 문서를, 아니면 같은 참조를 돌려준다. 그 밖의 함정 번호(기준 데이터의 49)는 원본 `default: return`처럼 끄지 않는다. `readyAt`은 해제와 무관하게 남는다. 호출 지점은 원본 `check_traps` 호출 지점 중 포트에 있는 둘이다.

- **이동 성공** — `ws/handlers/move.ts` 성공 경로가 `currentRoom`을 갱신한 문서에 적용한다. 바뀌면 새 문서를 register하고, 마킹은 어느 쪽이든 1회다. 거부·등반 부상(`fell`)으로 멈춘 경우는 도착이 아니라 부르지 않는다.
- **도망 통과** — `ws/handlers/flee.ts` `persistChange`가 `currentRoom`을 반영한 같은 문서에 적용한다. 되돌아옴(`bounced`)은 부르지 않는다.

귀환·초인의 돌·사망 부활 재배치는 원본처럼 끄지 않는다. 함정 발동 굴림은 없다(§제약사항). PPREPA는 `composeCharacterFlags`에 합성하지 않는다 — 읽는 소비자가 없다.

### 공간이동 목적지 (`world/teleport.ts`·`ws/relocateByTeleport.ts`)

축지법(`magic4.c:262-386`)이 고르는 방이다. 시전 순서와 통지는 [`magic.md`](magic.md) §저주해소·축지법이 갖는다. 다음을 모두 만족하는 방에서 균등하게 한 번 뽑는다(`:306-317`).

- 번호가 1~8999이고 월드에 있다.
- `RNOTEL`(12, `world/roomFlags.ts`)이 없다.
- `lolevel` ≤ 시전자 레벨이고, `hilevel`이 0이거나 시전자 레벨 ≤ `hilevel`이다.

다른 사람을 옮길 때도 레벨은 **시전자** 것이고, 몬스터가 대화로 걸면 몬스터 레벨이다. 출발 방의 플래그, 정원, 대련장, 출구 유무는 보지 않으며 출발 방이 다시 뽑힐 수 있다. 패거리·기혼 전용 방은 기준 데이터에서 모두 `RNOTEL`이라 후보에 없다. 후보가 없으면 상태를 바꾸기 전에 `error{internal}`이다.

**저항** — 다른 사람을 옮길 때 대상이 보마진(PRMAGI)이고, 시전자 레벨이 128 미만이며, `(⌊(시전자 레벨+3)/4⌋ − ⌊(대상 레벨+3)/4⌋) × 10 < 50`이면 옮기지 못한다(`:341`).

재배치는 귀환과 같은 `relocateOccupant`의 출구 없는 문맥이다. 이동 게이트를 타지 않고, 라이브 엔트리를 다시 읽어 `currentRoom`만 바꾼 새 문서를 저장 표시한다. 경계(`trapPrepare`)는 끄지 않는다.

### 가·들어가 (`world:go`)

원본 `go`(`command6.c:76-356`, `가`·`들어가`)다. 출구를 이름 **접두**와 **서수**로 지목하고 `tryMove`와 같은 이동 경로를 `go` 프로필로 탄다. 입력란은 첫 인자만 `exit`·`exitOrdinal`로 싣는다([`command-line-verbs.md`](command-line-verbs.md)).

**사전 단계**(`ws/handlers/go.ts`, 거부되면 상태가 바뀌지 않는다): 라이브 엔트리 없음 → `error{internal}` → `exit` 없음 "어디로 가고 싶으세요?" → 이동 시각 `now`로 flags 1회 합성 → `findExit`로 출구 해석, 없으면 "그런 출구는 없습니다." → 전투상태 없이 등반 판정 출구면 `error{internal}`.

**출구 해석**은 `findExit`(`find_ext`)다. 접두 일치이고 방 출구 목록 순서에서 먼저 나온 것이 이긴다(`승` → `승강기`, 목록에 `남서`가 `남`보다 앞이면 `남` → `남서`). `XNOSEE`는 제외하고, `PDINVI`가 없으면 `XINVIS`도 제외하며, `XSECRT`는 허용한다. 서수는 접두 일치 출구 중 N번째다. 침묵 등 게이트보다 앞이다.

**프로필 분리** — `tryMove`의 출구 확정 뒤 단계를 `moveThroughExit(deps, actor, sourceRoom, exit, profile)`로 떼었다. `MoveProfile`은 출발 측·목적지 측 게이트 평가, 출구 없음 문구, presence `mode`, 선택 `attackWait`를 싣는다. `tryMove`는 `MOVE_PROFILE_GATES`로 위임하고 시그니처·결과가 그대로다. `go` 프로필은 `createGoMoveProfile`이 만든다(`mode: 'named'`).

`go` 판정 순서와 원문(끝 마침표 보존, `%M%j`는 [이름의 받침으로 고른다](transport-shell.md#이름-뒤-조사)):

| 단계 | 판정 | 문구 |
|---|---|---|
| 출발 측 | dangling(1b) → 침묵 → 전투 → `XLOCKD` → `XCLOSD` → 비행 | 그 방향의 지도가 없습니다. / 당신은 움직일 수가 없습니다. / 싸우는 중에는 이동할 수 없습니다. / 그 출구는 잠겨 있습니다. / 그 출구는 닫혀 있습니다. / 그곳에는 날아서만 갈 수 있습니다. |
| 출발 측 | 시간 → 경비 → 무소지 → 성별 | 그 출구는 밤에만 갈 수 있습니다. / 그 출구로는 낮에만 갈 수 있습니다. / `<이름>이/가 당신의 길을 막습니다.` / 뭘 가지고는 들어갈 수 없습니다. / 여성만 들어갈 수 있습니다. 여탕인가~~ / 남성만 들어갈 수 있습니다. |
| 등반(13) | 통합 경로의 등반 낙상 단계 그대로 | `world:fell` 재사용 |
| 공격 대기(13b) | `now < nextAttackAt`이면 거부(등반 피해는 남고 은신은 굴리지 않는다) | `pleaseWaitMessage(ceil(nextAttackAt − now))`, 전투상태가 없으면 0 |
| 은신(14) | 통합 경로의 은신 유지 단계 그대로 | — |
| 목적지 측 | 레벨 → 정원 → 패거리 → 패거리 전용 → 결혼(이동과 같은 순서) | 레벨 N 이상이어야 그 곳으로 갈 수 있습니다. / 그곳으로 갈려면 레벨 `hilevel + 1`이하여야만 합니다. / 그 방에 있는 사용자가 너무 많습니다. / 그곳에는 패거리 가입자만 갈 수 있습니다. / 그곳은 당신이 갈 수 없는 곳입니다. / 그곳은 사유지입니다. |

**`move`와의 차이** — 출발 측에서 무소지가 성별보다 앞이다. 거부 문구는 마침표를 보존한다. 레벨 상한 문구는 `hilevel + 1`을 표시한다(판정은 `hilevel` 그대로). 등반 뒤에 공격 대기 단계가 있다(방향 이동은 원본에서 이 검사가 주석 처리돼 있다). 경비 문구의 몬스터 이름은 `guardGate`가 거부한 뒤 같은 탐색식으로 찾는다. 판정은 `moveGates.ts`의 원 게이트 함수 하나이고 `goGates.ts`는 문구만 바꾼다. 게이트와 고정 문구의 짝은 게이트마다 그것만 거부하는 입력으로 `goGates.order.test.ts`가 확인하고, 공격 대기가 은신 굴림보다 앞이라는 순서는 숨은 도둑으로 `tryMove.go.test.ts`가 확인한다.

**응답·presence** — 새 이벤트가 없다. 성공·거부·낙상·은신 실패는 `world:move`와 같은 이벤트이고(`ws/handlers/move.ts`의 `buildMoveActor`·`moveResponse`·`notifyFallDeath` 공유), presence는 `mode: 'named'`로 같은 `moved-out`·`moved-in`이다.

**와이어** — `{ type: 'world:go', exit?, exitOrdinal?, id? }`(`packages/shared/src/protocol/movementCommands.ts`의 `goCommandSchema`, 라우터 `ws/router.ts`가 `createGoHandler`를 등록). `exitOrdinal`은 1..99이며 `exit`가 있을 때만 받는다. `PROTOCOL_VERSION`은 55다(병합 기준 develop 값 + 1). 재번호 규칙: 병합 직전 develop이 앞서 있으면 develop을 병합한 뒤 develop 값 + 1로 다시 매기고 `version.ts`·`version.test.ts`·`index.test.ts`·[`transport-protocol.md`](transport-protocol.md)·이 문서를 고친다.

### 눌러 (`ws/handlers/push.ts`)

`world:push`(`눌러`·`밀어`)는 원본 `special_cmd(ply, SP_COMBO, cmnd)`(`special1.c:91-117`) → `special_obj`(`special1.c:24-84`)를 옮긴다. `createPushHandler` 순서:

1. `target`이 없으면 `무얼 누릅니까?`(라이브 해석보다 먼저 — 원본 `cmnd->num < 2`).
2. 라이브 엔트리·현재 방 해석(없으면 `error{internal}`), flags 1회 합성.
3. 지목 — `resolveCarriedObject`(미착용 → 착용 2단) → 없으면 `resolveRoomItem`(OINVIS는 PDINVI 없으면 미해석). 못 찾으면 `그같은 물건이 없습니다.`.
4. `special !== SP_COMBO(2)`이면 `무얼 하려고 하는데요?.`.
5. SP_COMBO면 조합 자물쇠(`combo_box`)를 이식하지 않고 `logger.error` + `error{internal}`로 격리한다.

거부는 모두 `error{rule_rejected, 원문}`이고 성공 이벤트가 없다. 문서를 바꾸지 않고 은신·투명 해제와 관찰자 통지가 없다. **SP_COMBO 격리** — SP_COMBO 물건(`objects.json` 30종)은 템플릿에만 있고 `rooms.json` 바닥·`creatures.json` carry에 인스턴스가 0개라 5단계는 도달하지 않는다. `world/spCombo.realData.test.ts`가 이 사실을 고정하고, 인스턴스가 생기면 테스트가 깨지고 로그로 드러난다. 조합 자물쇠는 상주 아이템(`perm_obj`) 로드나 DM 생성으로 인스턴스가 생길 때 이식한다.

### 물건 숨기기 (`world:hideItem`)

`world:hideItem`(`<물건>[ 서수] 숨겨`·`숨어`)은 원본 `hide`의 물건 갈래(`command5.c:753-763`·`:798-834`)를 옮긴다(#206). 인자 없는 자기 은신 `world:hide`는 [`character-flags.md`](character-flags.md)가 기준이다. `createHideItemHandler`(`ws/handlers/hideItem.ts`) 순서:

1. 라이브 캐릭터·방 해석(없으면 `error{internal}`). 여기서 끝나면 대기를 쓰지 않는다.
2. 숨기 대기가 남았으면 `N초동안 기다리세요.`(1초면 `1초만 기다리세요.`).
3. 대기를 쓴다(도둑·자객·포졸 5초, 그 밖 15초). 뒤에서 거부되거나 실패해도 돌려주지 않는다.
4. 방 바닥에서 물건을 찾는다. `OINVIS`는 PDINVI가 있을 때만, 이미 숨긴 물건은 이름으로만 찾는다(id로는 없는 물건과 같다). 없으면 `그런것은 여기 없어요.`
5. `ONOTAK`이면 `당신은 그것을 숨길 수 없습니다.` 장면물(`OSCENE`)은 막지 않는다.
6. `mrand(1,100) <= 확률`이면 `OHIDDN`을 켜고 아니면 끈다. 이미 숨긴 물건에 실패하면 드러난다.

| 직업 | 확률 (`L = floor((level+3)/4)`, `B` = 유효 민첩 보너스) |
|---|---|
| 도둑·자객 | `min(90, 10 + 5L + 5B)` |
| 포졸(`RANGER`) | `5 + 9L + 3B`(상한 없음) |
| 그 밖(초인 이상 포함) | `min(90, 5 + 3L + 3B)` |

확률은 `world/stealth.ts`의 순수 함수(`hideItemChance`·`hideItemSucceeds`)다. 실명 상한이 없고 침묵·전투를 보지 않으며 자신의 은신을 풀지 않는다. 대기 저장소와 굴림은 `hideWiring.ts`가 자기 은신과 같은 인스턴스를 넘긴다.

- **표시**: 바뀌는 것은 방에 있는 그 물건의 `flags` 하나다. 순서·`instanceId`·내용물·원형 자료는 그대로다. 저장하지 않으므로 서버를 다시 시작하면 사라진다.
- **관찰자**: `world:itemHideObserved` 다음에, `OHIDDN`이 실제로 바뀐 때만 각자 기준의 `world:room`을 보낸다. 투명한 행위자를 감지하지 못하는 관찰자는 통지에서 빠지고 방 목록은 받는다. 통지와 방 목록은 따로 격리해 하나가 실패해도 본인 응답은 간다.
- **본인**: `world:itemHid`, (바뀌었으면) `world:room` 순서다. 숨긴 사람의 목록에서도 물건이 빠진다.
- **찾기와 풀기**: 숨긴 물건은 검색이 찾아내고([`thief-search-skills.md`](thief-search-skills.md)), 이름을 알면 주울 수 있으며 주우면 풀린다([`items-equipment.md`](items-equipment.md)).
- **드러나는 정보**: 통지는 원본처럼 투명한 물건의 이름도 싣는다. `instanceId` 지목은 줍기처럼 숨긴 물건을 거르므로, 추측한 id로는 숨긴 물건의 이름을 알 수 없다([`name-matching.md`](name-matching.md) §id 지목).

### 문 상태머신 (`door.ts`)

문은 별도 엔티티가 아니라 출구 플래그 조합이다. 상태 2비트(`XCLOSD=3`·`XLOCKD=2`)와 능력 3비트(`XCLOSS=5`·`XLOCKS=4`·`XUNPCK=6`)로 상태머신을 이룬다. `hasFlag`/`setFlag`/`clearFlag`가 원본 `F_ISSET`(`flags[f/8] & (1<<(f%8))`)를 이식한다.

| 전이 | 전제 | 효과 |
|---|---|---|
| `openexit(exit, now)` | `XLOCKD` 아님 | `XCLOSD` 해제 + `ltime=now`(타이머 리셋) |
| `closeexit(exit)` | `XCLOSS` 능력 | `XCLOSD` 설정 |
| `lock(exit, key)` | `XLOCKS` + `XCLOSD` + `keyMatch` | `XLOCKD` 설정 |
| `unlock(exit, key, now)` | `XLOCKD` + `keyMatch` | `XLOCKD` 해제 + `ltime=now` |
| `picklock(exit)` | `XLOCKD` | `XLOCKD` 해제(ltime 유지) |

거부 경로는 부수효과 없이 `false`만 반환한다. `keyMatch(obj, exit)`는 이름이 아니라 숫자 매칭이다 — `obj.type === KEY(11) && obj.ndice === exit.key`. 전이 함수는 열쇠를 바꾸지 않는다 — 라이브 아이템은 불변 문서라 풀기의 열쇠 소모는 핸들러가 맡는다. `canPickLock(cls)`(THIEF 또는 INVINCIBLE 이상)와 `picklockChance`는 따기 핸들러가 쓰는 순수 판정이다. 판정 순서·문구·명령 연결은 [`door-commands.md`](door-commands.md)가 기준이다.

### 방 표시 가시성 필터 (`roomView.ts`)

`projectRoomView(room, sources, observerId)`(`sources`는 `RoomViewSources` 입력 묶음)는 `RoomNode`를 클라이언트 표시용 뷰로 거르는 순수 함수다. 오라클 `legacy/muhan/src/room.c` 방 표시 루틴 + `object.c:174 list_obj` 이식으로, 원작에서 안 보이던 것이 보이지 않게 한다.

| 대상 | 제외 조건 | flags 표현 |
|---|---|---|
| 출구 | `XSECRT`(0) · `XNOSEE`(19)는 늘, `XINVIS`(1)는 관찰자에게 `PDINVI`가 없을 때 | 바이트당 한 원소인 `number[]` → `door.hasFlag` |
| 바닥 아이템 | `OHIDDN`(1) · `OSCENE`(18)은 늘, `OINVIS`(2)는 관찰자에게 `PDINVI`가 없을 때 | 16자 hex string → `hexFlags.F_ISSET` |
| 몬스터 | `MHIDDN`(1)은 늘, `MINVIS`(2)는 관찰자에게 `PDINVI`가 없을 때. 또는 `hpcur ≤ 0` | 위와 동일 |
| 점유자 | 이름 해석 실패(라이브 엔트리 없음·빈 문자열), 또는 관찰자 본인이 아닌 `isHiddenFrom` 점유자(은신 PHIDDN, 또는 투명 PINVIS이고 관찰자에게 `PDINVI` 없음) | — |

`door.ts`의 `XSECRT`·`XINVIS` 상수는 이 필터 전용이다 — 문 상태머신 전이 함수는 읽지 않는다. `hexFlags.ts`의 `MHIDDN=1`·`MINVIS=2`는 같은 비트값의 `PHIDDN`·`PINVIS`와 공존한다(원작이 플레이어·몬스터·아이템을 같은 `char flags[8]`로 다루므로 네임스페이스별 동일 비트 공존은 이 파일의 기존 관례다 — `MPERMT`/`PBLESS`/`OPERMT`가 전부 0인 것과 같다).

`name`·`longDesc`는 빈 문자열도 그대로 옮긴다(표시 fallback은 클라이언트 담당). `contains`(컨테이너 중첩 아이템)로 재귀하지 않는다 — 오라클 방 표시는 바닥 아이템만 나열한다. 점유자는 **본인을 제외하지 않는다**(제외는 클라이언트 책임). 숨거나 투명한 본인도 자기 목록에는 남는다.

**표시 필터 ≠ 통행 게이트 (의도된 비대칭)**: `world:room.exits`는 `XSECRT`·`XINVIS`·`XNOSEE`를 제외하지만, `tryMove`의 출구 해석(위 §게이트 검사 — `XNOSEE`만 제외)은 그대로다. 비밀 출구는 버튼 목록에서 사라지되 방향 문자열을 직접 보내면 통행 가능하다 — 오라클과 일치하는 동작이다. `tryMove`를 "일관성 정정" 목적으로 고치면 이동 동작이 조용히 바뀐다. 이름·방향 이동의 출구 탐색(`tryMove.ts` `isNotNoSee`)은 오라클(command2.c:347-355)과 일치한다. 도망 후보는 이 필터와 무관하게 `world/flee.ts`가 따로 거른다(XSECRT·XINVIS·XNOSEE·XCLOSD 등, 위 §도망 경로). 그래서 비밀 출구는 직접 방향을 보내면 걸어서는 통행되지만 도망 후보에서는 빠진다(오라클 command7.c:49-52와 일치).

**관찰자 의존 (PHIDDN·PINVIS·PDINVI)**: `projectRoomView`는 관찰자 `visibility`(`observerId`·`resolveActorFlags`)를 필수 인자로 받는다. 점유자 판정은 `world/occupantVisibility.ts`의 두 함수로 나뉜다(#229, 오라클 room.c:637·creature.c:44-46). 모두 점유자와 관찰자의 합성 P-flag hex로 판정하고 본인은 항상 보인다.

| 판정 | 정의 | 쓰는 곳 |
|------|------|--------|
| `isInvisibleTo(점유자, 관찰자)` | 점유자 `PINVIS`이고 관찰자에게 `PDINVI`가 없음. 은신은 보지 않는다 | 플레이어 지목 리졸버, 관찰자 이벤트(`broadcastToObservers` 2a), 대상 통지의 `actor` 가리기, `world:hideObserved` 수신자 필터, presence `moved-out`·audience 판정 |
| `isHiddenFrom(점유자, 관찰자)` | 점유자 `PHIDDN`이거나 `isInvisibleTo` | 방 점유자 변환, presence `moved-in`·`entered`·`exited` |

- **방 표시 점유자**: `isHiddenFrom`인 점유자를 빼고 이름도 해석하지 않는다. 관찰자 `PDINVI`가 있으면 위 표의 `XINVIS` 출구·`OINVIS` 아이템·`MINVIS` 몬스터도 싣는다.
- **플레이어 대상 리졸버**(`createRoomPlayerResolver`·`createRoomPlayerByIdResolver`): 관찰자 flags를 받아 `isInvisibleTo` 점유자를 매칭 **전에** 거른다. 서수 슬롯을 쓰지 않고 `PHIDDN`은 거르지 않는다(원본 `find_crt`에 은신 게이트가 없다). 호출처는 공격·공격 주문·지원·디버프·버프다. 본인은 투명이어도 자기 이름·id로 지목된다(원본에는 본인 예외가 없는 의도적 차이).
- **관찰자 이벤트**: 행위자 또는 플레이어 대상이 그 관찰자에게 `isInvisibleTo`면 그 관찰자는 2a 통지(`combat:observed`·`magic:observed`·`magic:debuffObserved`·`magic:buffObserved`)를 받지 않는다. 사망 방 뷰(2b `world:room`)는 이 필터 없이 관찰자별 방 뷰 변환을 받는다. 숨어 관찰자 통지(`world:hideObserved`)도 행위자가 투명이면 감지 없는 수신자를 건너뛴다.
- **`world:presence` 수신자별 전달**(PD7): 전달 여부를 수신자마다 판정한다. 문장 억제(`announce`)는 이동자 플래그만 본다.

  | change | 그 수신자에게 보내지 않는 조건 |
  |--------|----------------------------|
  | `moved-in`·`entered`·`exited` | `isHiddenFrom(주체, 수신자)` |
  | `moved-out` | `isInvisibleTo(주체, 수신자)` — 은신 주체의 출발은 원본대로 보낸다 |
  | `concealed` | audience `all`: `isInvisibleTo`. `invisibleTo`: 수신자 `PDINVI` |
  | `revealed` | audience `all`: `isInvisibleTo`. `invisibleTo`: 수신자 `PDINVI` 또는 주체 `PHIDDN` |

  audience `all`은 숨어 성공·은신 해제, `invisibleTo`는 은둔법 적용·투명 해제다. `revealed`(`all`)는 `isHiddenFrom`이 아니라 `isInvisibleTo` 기준이다. 은신 해제 헬퍼가 **`PHIDDN`을 먼저 지운 뒤** `revealed`를 보내므로 실제 상태에서 결과가 같고, 이 순서(은신 해제 → `revealed` 송신)가 송신자의 계약이다. `concealed`(`all`)가 `!isInvisibleTo`인 이유는 투명이면서 숨는 주체(PHIDDN+PINVIS)의 이름이 감지 없는 수신자에게 새지 않게 하기 위해서다. `invisibleTo`의 `revealed`는 주체가 아직 `PHIDDN`이면 보내지 않는 방어가 한 겹 더 있다.
- **투명 이동자의 도착·출발(D13)**: 오라클은 감지 없는 관찰자에게 "누군가 도착하였습니다."·출발 문장을 낸다. 포트는 `moved-in`·`moved-out` 이벤트 자체를 보내지 않는다(이름을 가리지 않고 노출만 막는다).
- **은둔감지·투명 변화의 반영**: 오라클은 매 표시마다 판정하므로 은둔감지술을 받으면 즉시 투명 점유자가 보이지만, 포트는 다음 `world:room` 스냅샷에서 반영한다. 은둔감지·투명 만료도 같다.

**광원·실명**은 구현됐다(#129). 관찰자가 `PBLIND`이거나 빛 없는 어두운 방(`RDARKR`, 밤의 `RDARKN`)이면 방 뷰 변환기가 내용 전체를 비운 가려진 뷰(`obscured`)를 낸다. 은신·투명 필터보다 먼저 판정하고, 가려지면 점유자의 은신·투명 판정과 이름 해석을 하지 않는다. 판정 순서·빛의 출처·가려진 뷰 모양은 [world-view.md](world-view.md) §광원·실명 게이트가 기준이다.

아직 구현하지 않은 것은 **DM 투명(`PDMINV`)**뿐이다. 오라클은 `PDMINV` 플레이어도 방 표시에서 뺀다. `PDMINV`는 `dmInvisible` 필드에서 파생되나 그 필드를 켜는 명령이 없다. DM 투명 명령을 여는 토픽(#533 트랙)이 writer와 방 목록·presence·지목·누구의 PDMINV 판정을 함께 넣는다.

`world:room`은 방 단위 fan-out 캐시가 아니라 수신자별 페이로드다. 방 단위 전송은 `createRoomViewProjector`로 변환한다([world-view.md](world-view.md)).

### 출구 자동 재잠금 (`checkExits.ts`)

`checkRoomExits(room, now)`는 방 하나의 출구를 순회하며 만료(`ltime + interval < now`, strict less-than)를 판정한다. 오라클 `check_exits`는 플레이어가 방에 들어올 때(`add_ply_rom`, room.c:20-50) 그 방에만 불리고 틱 스윕이 없다. 포트도 `worldRuntime.onRoomEntered` 훅이 활성화·perm 리스폰 뒤에 같은 `now`로 부른다. 이동·도망·세션 진입·사망 부활 등 모든 입장 경로가 이 훅을 거친다. 두 능력 비트는 원본 `room.c:469`대로 `if / else if`로 배타 평가한다:

- 만료 `XLOCKS` → `XLOCKD`·`XCLOSD`를 **둘 다** 재설정(잠금은 닫힘을 포함). 이 분기가 잡히면 `XCLOSS`는 별도 평가하지 않는다.
- 만료 `XCLOSS`(단, `XLOCKS` 아님) → `XCLOSD`만 재설정.

원본 방 파일의 닫거나 잠글 수 있는 출구는 모두 `interval`이 0이므로(디스크 집계 111/111) 상수 `DEFAULT_EXIT_INTERVAL_SEC = 0`을 쓰고 변환기에는 싣지 않는다. 즉 연 문은 그 초가 지난 뒤 누군가 그 방에 들어오는 순간 다시 닫히고 잠긴다. 연 그 초에 들어오면(`ltime == now`) 아직 열린 채다. 출구 `ltime`은 부팅 때 0이므로 재잠금·재닫힘 능력이 있는 출구는 첫 입장에 바로 재설정된다(오라클과 같은 방향). `ltime`은 재설정하지 않는다(재설정은 open/unlock만 담당). 라이브 문 상태를 in-place 변경하는 carve-out이며 그 외 입력은 변형하지 않는다.

### 게임시각 소스 (`gameTime.ts`)

`createGameTime(options?)`는 게임시각 진행 슬롯과 `currentHour()` 조회 seam을 반환한다. 원본 `update.c:717` `update_time` 케이던스 미러 — `intervalSec=150`(150 실초마다 실행), 실행당 `Time += 1`, 초기 `Time`은 주입 가능(기본 0). `currentHour()`는 `((Time % 24) + 24) % 24`로 0~23 계약을 입력과 무관하게 고정한다. 게임시각 상태는 전역 변수가 아니라 팩토리 클로저에 캡슐화한 라이브 가변이며, `currentHour`는 스냅샷이 아니라 라이브 클로저를 읽어 실행 후 변화를 반영한다.

### 방 채널 어댑터 (`roomChannelAdapter.ts`)

`createRoomChannelAdapter(deps)`는 `ChannelPort` 실 구현을 반환한다(생성자 주입 — `resolveRoom`·`sendTo`). `deliver(ctx)`는 발화자의 현재 방을 조회해 `occupants` 전 멤버에게 동기 fan-out한다. 방 미해석 시 조용히 no-op한다(미배치 actor 방어). `occupants`는 읽기만 한다. 가시성 필터(어둠·투명)와 발화자 자신 제외는 송신 시점 seam(`sendTo`)이 담당하며, 어댑터는 방 멤버십에 따른 fan-out 대상 집합만 결정한다. `deliver`는 동기(`void`) 시그니처를 유지한다(`channelPort.ts` 계약).

### 월드클럭 연결

`gameTime`은 WS 명령 연결 없이 `WorldClock`만으로 동작하는 자족 슬롯이다. `index.ts` boot가 `registerWorldSlots`로 `WorldClock.register`한 뒤 `start`한다. 슬롯 실패 격리 logger는 `app.log.error`에 위임한다. 출구 재설정은 슬롯이 아니라 입장 훅이다(위 §출구 자동 재잠금). 문 전이의 `ltime`과 입장 판정은 같은 시계(`worldClock.currentTick()`)를 쓴다.

## 제약사항

- **거부 게이트는 모두 강제** — 출구 존재+`XNOSEE`·dangling·침묵(2)·전투(3)·`XLOCKD`·`XCLOSD`·비행(6)·시간·경비(9)·성별(10·11)·무소지(12)·레벨(15·16)·정원(17)·패거리(18)·패거리 전용(19)·결혼(20). 등반(13)은 거부가 아니라 `tryMove`의 낙상 단계다.
- **번호의 출처** — 결혼 게이트(20)의 집 번호와 초대 명단은 [`private-house.md`](private-house.md)의 표에서 온다. 원본처럼 기혼 여부([marriage.md](marriage.md))는 보지 않는다. 패거리 번호는 가입한 사람만 가진다. 가입 신청 중에는 0이고, 해체한 패거리의 번호는 60초 주기의 소속 점검이나 그 전의 접속·패거리 명령 때 풀린다([`family-guild.md`](family-guild.md)).
- **낙상 관찰자 통지는 투명 필터만 쓴다(의도된 차이)** — 원본 `broadcast_rom`에는 투명 필터가 없지만 포트는 `world:hideObserved`와 같은 수신 범위를 위해 투명 행위자를 PDINVI 없는 관찰자에게서 거른다. 은신(PHIDDN) 행위자의 낙상은 관찰자에게 그대로 통지된다.
- **dangling 출구에서는 낙상을 굴리지 않는다(known-divergence)** — 포트는 도착 방 없는 출구를 출발 측 게이트 1b에서 먼저 거부하므로, 원본과 달리 그런 등반 출구에서는 낙상 굴림이 일어나지 않는다.
- **`go`는 통합 경로의 등반 단계를 쓴다** — 원본 `go` 안의 등반 사본을 따로 두지 않는다. `sneak` 명령은 포트에 없다.
- **`go` 원본 차이** — 서수 0은 받지 않는다(와이어가 1..99, 원본은 첫 출구로 간다). 출구 이름은 20바이트 절단 대신 32자 상한이다. dangling은 1b에서 먼저 거부한다. 등반 낙상 본인 문구는 `world:fell`의 것이라 원본 `go`의 끝 마침표가 없다. 추격·함정·`PDMINV` 방송 생략은 옮기지 않았다. 따르는 사람의 동행은 [`follow-group.md`](follow-group.md)의 이동 래퍼가 맡는다. 추적 흔적은 방향 이동과 같은 `moveThroughExit`가 기록한다([`thief-search-skills.md`](thief-search-skills.md) §흔적 기록).
- **정원 게이트 근사** — 전 점유자 카운트로 판정한다(가시 플레이어 필터 `PINVIS`는 E5 입력). 투명 플레이어가 있으면 원본보다 빨리 만원 판정될 수 있다.
- **문 명령은 별도 계층** — 열어·닫아·풀어·잠궈·따 명령은 [`door-commands.md`](door-commands.md)가 다룬다(#272). 이 계층은 전이 함수와 출구 해석만 제공한다.
- **이동 통지는 `world:presence`로 연결됨, 전달 여부만 수신자별이다** — `broadcastLeave`/`broadcastJoin`은 프로덕션에서 presence 방송기에 연결돼 `world:presence`를 보낸다. `announce` 판정은 이동자 플래그만 보고 수신자를 보지 않는다. 이벤트를 그 수신자에게 보낼지는 은신·투명 판정(위 §방 표시 가시성 필터)으로 수신자마다 정한다. DM 투명(`PDMINV`) 수신자별 가시성은 DM 투명 명령 트랙(#533) 몫이다. 방 채팅 전파는 여전히 채널 포트가 담당한다.
- **비밀·투명 출구 이름이 `moved-out` 방향으로 노출된다(as-shipped)** — `world:room`의 `exits`는 `XSECRT`·`XINVIS`·`XNOSEE` 출구를 숨기지만, `tryMove`는 `XSECRT`·`XINVIS` 출구도 통행시키고 그 출구로 나간 이동자의 `moved-out` 통지는 `direction`에 출구 이름(`ExitEdge.name`)을 그대로 싣는다. 원본 `command2.c` `move()`의 `"%M이 %s쪽으로 갔습니다."`도 같은 이름을 출력하므로 원본 동작을 유지한다. 가리는 것은 원본 변경이라 하지 않는다(#129에서 검토 후 as-shipped 유지로 확정).
- **라이브 상태만 — write-back 없음** — 방 점유자·문 상태는 인메모리 라이브 상태다. 문 상태는 저장하지 않으며 재부팅 시 데이터 초기 상태(`ltime=0`·`interval=0`)로 복귀한다. 그래서 재설정 능력이 없는 닫힌 출구(방 15 '로손' 하나)는 한 번 열면 재부팅 전까지 열린 채다(오라클은 방 캐시 축출로 디스크에 남는다, divergence).
- **던진 방 훅이 맡은 일은 빠질 수 있다** — 훅이 중간에 던지면 그 방의 활성화·리스폰·출구 재설정 가운데 뒤의 것을 하지 않는다. 나갈 때 던지면 빈 방이 활성으로 남을 수 있다. 되돌리거나 다시 부르지 않으며 다음 입·퇴장이 훅을 다시 부른다. 사망 부활도 같다.
- **이동은 좌표를 쓰지 않는다** — 이동의 기준은 그래프와 출구 이름뿐이다. 지도에 그리는 방의 자리는 따로 만든 배치 파일 `map.json`에 있다([`region-map.md`](region-map.md)).
- **방 표시 가시성 필터는 시야(실명·어둠·빛)와 `PHIDDN`·`PINVIS`(+`PDINVI` 예외)까지 관찰자 의존** — `PDMINV`는 구현하지 않는다(DM 투명 명령 트랙 #533). 위 §방 표시 가시성 필터를 따른다.
- **dangling 1b와 은신 단계 순서(known-divergence)** — 원본은 dangling 출구를 은신 분기 뒤(`command2.c:499-503`)에서 실패시킨다. 포트는 출발 측 게이트 1b에서 거부하므로 굴림이 없고 은신이 유지된다.
- **flag 52 latent bug 미재현** — A4 §8이 경고한 `F_ISSET(ext, 52)` 경계 밖 접근(비트 52는 4바이트 출구 flags 범위 밖 → ltime 침범)은 어떤 게이트·flee 로직도 읽지 않는다. 그 뒤의 `mrand(1,5) < 2` 굴림도 없다.
- **dangling 1b 순서(known-divergence)** — 포트 게이트 순서는 dangling(1b)이 맨 앞이라, dangling 출구에서 전투·경비 조건이 겹쳐도 dangling 문구가 먼저 나온다. 오라클은 전투·경비를 먼저 본다.
- **도망 후 함정 미이식** — 도착 후 `check_traps`(command7.c:131)를 이식하지 않는다. 이동 경로도 함정을 이식하지 않았다(A4 §5 범위 밖). 방 추적 흔적은 은신 해제 뒤·도착 판정 앞에 출발 방에 기록한다(`RPTRAK` 방 제외, [`thief-search-skills.md`](thief-search-skills.md) §흔적 기록). 예외로 `check_traps`의 PPREPA(경계) 해제 규칙만 이동 성공·도망 통과 도착에 이식했다(위 §경계와 도착 해제). 함정 굴림·피해·경보는 함정 발동 토픽 몫이다.
- **도망 시 `PHIDDN` 해제** — 출구가 정해지면(레벨·정원 되돌아옴 판정 앞) `releaseStealth`로 도망자의 은신을 푼다(`command7.c:95`와 같다). 해제는 `revealed`를 같은 방 관찰자에게 보낸다([character-flags.md](character-flags.md) §은신 라이브 작성자와 해제 지점).
- **되돌아옴(`bounced`) 방송 없음** — 오라클은 출발 방에 "도망을 갑니다"를, 되돌아오면 대상 방에 도착을 방송하지만 포트는 둘 다 하지 않는다. 실제 이동이 없어 재현하면 `world:presence`가 점유자 목록과 어긋난다.
- **도망 연타 대기 없음** — 오라클의 도망 대기 검사(`t < MAX(LT_ATTCK.ltime, LT_SPELL.ltime)`)는 과거 시각 비교라 죽은 분기라서 이식하지 않는다. 연타는 계정별 인바운드 프레임 한도만 받는다.
- **새로 활성화된 도착 방의 같은 틱 행동 없음** — 자동 도주로 새로 활성화된 도착 방의 몬스터는 다음 틱부터 행동한다. 오라클은 도망 뒤 활성 목록을 처음부터 다시 돌아 같은 패스에 행동할 수 있다. creatureTick 순회 구조는 바꾸지 않는다(위 §도망 경로, [`combat.md`](combat.md) §자동 도주).
- **`bounced` 문구의 문장부호는 오라클 원문 유지** — 레벨 되돌아옴 문구는 마침표를 포함한다(`어떤 힘에 의해 다시 되돌아 왔습니다.`). 이동 게이트 거부 문구가 마침표를 빼는 관례와 다르다.

## 관련 문서

- 선행: [`runtime-foundation.md`](./runtime-foundation.md) (E4-1a — `WorldClock`·타이머 seam·shutdown 정리)
- ADR: [`architecture.md`](./architecture.md) (D1 런타임·틱, D2 월드 상태 영속화, D3 방=채널)
- 콘텐츠 출처: `docs/notes/game-analysis-20260625/a4-movement-rooms.md` (A4 — 이동·방·출구 의미론)
- 기존 seam: `packages/server/src/ws/channelPort.ts`(`ChannelPort`), `packages/shared/src/schema/roomState.ts`(영속 스키마)
- 라이브 연결: [`live-world-foundation.md`](./live-world-foundation.md) — `tryMove`·`occupants`·방 채널 어댑터의 프로덕션 caller(방 배치·`world:move`·실 `ChannelPort`)
- 이슈: #69 (E4-1b 이동·방), 부모 #34 (E4 월드 상태 엔진). 후속: #68 (E4-2 스폰·AI — 방 채널·점유자 소비), #71 (E8-2 property 테스트 — RNG 시드 규약)

## Decisions

| Decision | Rationale |
|---|---|
| 남성 판정: `gender === 1`, 미설정은 남성 아님 | 착용 성별 게이트(`genderRejectCode`)와 같은 판정으로 통일한다. 원본 PMALES는 생성 시 고른 성별 비트다 |
| 무게 입력: 호출부가 `carryState`의 무게를 `carriedWeight`로 넘긴다 | 게이트 모듈이 `items/`를 import하지 않고 순수성을 지킨다(`flags`를 호출부가 합성하는 선례) |
| 데이터 없는 무소지: 출구 0개여도 강제한다 | 원본 판정이 단순하고, stub을 남기면 데이터가 생길 때 조용히 통과한다 |
| 프로토콜: 거부 게이트 강제에 와이어 변경 없음 | 거부는 기존 `error{rule_rejected}` 채널과 이벤트를 그대로 쓴다. 등반 낙상 이벤트만 따로 늘어난다(아래 `PROTOCOL_VERSION`) |
| 도망 등반 포함: 도망 후보 필터에는 등반(`XCLIMB`·`XDCLIM` + `PLEVIT` 없음)을 넣고 이동의 `XREPEL`·낙상은 도망에 넣지 않는다 | 원본 도망의 등반 조건은 낙상 없는 단순 `continue`라 순수 필터로 옮길 수 있다. 이동 등반 단계(낙상·피해·사망 부수효과)와 플래그 조합이 달라 넣으면 원본과 달라진다 |
| 도망 무게 정의: 이동 게이트와 같은 `carryState().weightCarried`(착용품 포함)를 쓴다 | 원본 `weight_ply`는 이동과 도망이 같은 함수다. 두 경로의 판정이 갈리지 않게 같은 값을 쓴다 |
| 도망 데이터 없는 무소지: 출구 0개여도 도망 후보 필터에 넣는다 | 이동 무소지 게이트와 같은 이유로, 데이터가 생겼을 때 조용히 통과하지 않는다 |
| 도망 프로토콜: 후보 필터 추가에 와이어 변경 없음 | 도망 결과 이벤트(`combat:flee`)와 문구가 그대로다 |
| 등반 위치: 게이트 배열 밖, 출발 측과 은신 사이의 부수효과 단계 | 원본은 거부가 아니라 피해·사망을 일으키고 은신 굴림보다 앞이다. 은신 단계와 같은 구조로 게이트 배열의 순수성을 지킨다 |
| 낙상 사망: health-pulse와 같은 사망 seam·통지 순서를 공용 헬퍼(`notifyPlayerDeath`)로 재사용하고 killer는 없다 | 원본 `die(ply, ply)`는 자기 사망이다. 비전투 사망 경로가 이미 하나 있어 새 경로를 만들면 사망 처리 원자성 보장이 갈린다 |
| 중단 응답: `XCLIMB` 낙상 중단은 `error`를 보내지 않고 `TryMoveResult`에 `kind:'fell'` 갈래를 둔다 | 원본은 낙상 문구 뒤 아무 문구 없이 끝난다. 판별 유니온 없이는 모든 실패가 `error{rule_rejected}`가 되어 거부 문구를 지어내게 된다 |
| 결혼·초대: 집 번호와 초대 명단을 이동자 입력(`houseId`, `isInvitedTo`)으로 받는다 | 게이트가 저장소를 모르고 동기로 판정한다. 번호가 없으면 0, 명단이 없으면 초대받지 않은 것으로 본다. 원본에서 번호를 받지 않은 플레이어의 값과 파일 없음 갈래와 같다 |
| 패거리 번호: `family?.id ?? 0` | `character-flags.md`가 `family: {id}`를 PFAMIL과 `DL_EXPND` 번호로 정했다. 가입 신청(PRDFML)은 소속 문서에만 있어 신청 중 번호는 0이다 |
| 술어 통합 범위: 무소지·성별·비행만 공용 술어이고 등반은 이름이 다른 두 술어(`isClimbRollRequired`·`isFleeClimbBlocked`)다 | 앞의 셋은 판정식이 같고, 등반은 원본에서 이동(`XCLIMB ∨ XREPEL`, 낙상)과 도망(`XCLIMB ∨ XDCLIM`, 단순 제외)의 플래그 조합이 다르다 |
| `XDCLIM` 단독 출구: 이동에서는 등반 단계를 타지 않는다 | 원본 이동 조건은 `XCLIMB ∨ XREPEL`이고 `XDCLIM`은 난도 가산만 한다(방 791 `밑`은 이동 자유, 도망 후보에서는 제외) |
| `PROTOCOL_VERSION`: 40으로 올린다 | 서버 이벤트 유니온에 `world:fell`·`world:fellObserved` 두 갈래가 생긴다 |
| 사망 송신 순서: `applyFall`은 hp·관찰자 통지만 하고, 핸들러가 `world:fell{died}`를 `sendToCharacter`로 먼저 push한 뒤 사망 통지를 실행하고 반환하지 않는다 | 반환 이벤트는 핸들러 종료 뒤 송신되어 push된 사망 통지보다 늦는다. 반환값으로 보내려면 사망 통지를 핸들러 밖으로 미루는 새 지연 경로가 필요하다. 이 방식은 핸들러 한 곳만 바꾸고, 사망 seam이 tryMove가 중단된 뒤에 불려 부활 이동(점유 재배치)이 tryMove의 출발 방 처리와 겹치지 않는다 |
| hp 출처·동기화: `PlayerCombatState.hpCurrent`를 읽고 부상도 in-place로 깎은 뒤 `applyVitals`로 라이브 문서에 되쓴다. 전투상태가 없으면 등반 판정이 걸리는 이동만 `error{internal}`이고 그 밖의 이동은 영향 없다 | health-pulse가 전투상태를 입력으로 삼고 결과를 전투상태에 먼저 쓴 뒤 문서로 되쓴다. 라이브 문서만 깎으면 다음 pulse·전투가 전투상태 값으로 덮어 피해가 사라진다. 전투상태는 place/release가 라이브 엔트리와 짝으로 관리하므로 없는 것은 불변식 위반이고, 새로 만들지 않는 선례(`refreshCombatState`)를 따른다 |
| 의존 조립 위치: `ws/moveWiring.ts` `createMoveDeps`가 `attackDeps`에서 `fall` 의존을 합성하고 `liveWorldWiring`은 타입만 쓴다 | `liveWorldWiring`의 이동 의존이 사망 seam보다 먼저 만들어진다. 도망 의존 합성(`fleeWiring`)과 같은 방식이다 |
| 눌러의 조합 자물쇠: 이식하지 않는다. 인자·지목·비 SP_COMBO 거부까지만 옮기고, SP_COMBO를 지목하면 `error{internal}` + 로그로 격리한다. 실데이터 테스트가 인스턴스 0개를 고정한다 | SP_COMBO 인스턴스가 원본 as-shipped(`perm_obj` 포함)와 포트 어디에도 없다. `combo_box`는 세션 버퍼·HP 피해와 사망·출구 잠금 해제를 함께 건드려 도달 불가 코드치고 크다. 조용한 무시 대신 internal로 두어 데이터가 바뀌면 바로 드러난다 |
| 귀환 목적지: `recallDestination` — `familyRecall`이면 `3300 + (family?.id ?? 0)`, 아니면 1001이다. "이미 광장" 판정이 먼저이고 같은 방 귀환에 특례를 두지 않는다 (#206) | 원본 PFRTUN 분기(`command1.c:811-814`)를 `설정·해제 패거리귀환` writer와 함께 넣었다. 원본도 같은 방에 다시 들어가 문구가 모두 나간다 |
| 귀환 그룹 게이트: `judgeRecall`이 원본 순서대로 광장 다음, 도력 박탈 앞에서 판정한다. 추종 저장소([`follow-group.md`](follow-group.md))는 있을 때만 귀환 deps에 싣는다 (#37) | 저장소가 없는 조립에는 추종 명령도 없어 그룹이 생길 수 없다. 조립기의 기존 키 집합도 그대로 둔다 |
| 귀환 이동과 관찰 문구: 재배치는 `relocateOccupant` 출구 없는 문맥이다. 원본 문구는 관찰 이벤트 `world:recallObserved{vanished\|appeared}`로 보내고 presence에 새 변화 종류를 만들지 않는다 | presence 스키마는 점유자 목록 갱신의 단일 경로이고 변화 종류를 늘리면 클라이언트 목록 로직·은신 수신 규칙을 함께 고쳐야 한다. 원본도 목록 변화와 귀환 문구를 따로 낸다 |
| 관찰 통지 가시성: 귀환 두 문구는 PDMINV면 보내지 않는다. 경계 문구는 PDMINV를 보지 않는다. 투명 행위자는 PDINVI가 없는 관찰자에게 보내지 않는다. 은신 행위자는 원본처럼 보낸다 | 원본 판정 그대로다(`command1.c:808,816`, `command9.c:465`). 투명 생략은 원본 "누군가" 마스킹 대신 노출만 막는 선례, 은신 노출은 원본 우선 선례다 |
| 도력 박탈 반영: 재배치 전에 전투상태 hp·mp를 얹은 문서의 `mpCurrent`를 0으로 바꿔 `commitRefreshedCharacter`로 확정하고 `character:stats`를 보낸다 | 세션 중 mp의 기준 상태는 전투상태라 문서만 바꾸면 다음 flush가 옛 mp로 덮는다. 원본 순서(박탈 문구 → 귀환 문구 → 이동)를 지킨다 |
| 경계 상태 영속: 캐릭터 문서 optional 필드 `trapPrepare: { active, readyAt } \| null`에 플래그와 대기를 함께 담고 `timerShift`가 `readyAt`을 민다 | 원본은 PPREPA와 `lasttime`을 저장하고 로그인 때 민다(`player.c:121-125`). 효과·대기를 한 엔트리에 담는 것은 `upDmg` 선례다. 비영속 저장소에 두면 서버를 다시 시작할 때 사라진다 |
| 경계 해제 지점: 원본 `check_traps`의 PPREPA 해제 규칙만 이동 성공·도망 통과 도착에 이식한다(도착 방 `trap`이 0 또는 1~7이면 끔). 귀환·초인의 돌·부활은 끄지 않는다 | 해제하지 않으면 한 번 경계한 뒤 영구히 "이미 주의하고 있습니다"가 된다. 원본 호출 지점과 정의 없는 값(49)의 비해제까지 맞춘다. `trap`은 rooms.json에 값이 있어 변환기 변경이 없다 |
| PPREPA 합성: `composeCharacterFlags`에 PPREPA를 넣지 않는다 | 읽는 소비자가 없다(함정 발동·DM 상태 표시 미이식). 필요해지면 `trapPrepare.active`에서 합성을 더한다 |
| 귀환·경계·눌러 와이어 형태: 명령 3개와 이벤트 4개를 `movementCommands.ts`·`movementEvents.ts`에 두고 union에 등록한다. 거부는 모두 `error{rule_rejected, 원문}`이고 눌러는 성공 이벤트가 없다 | `commands.ts`·`events.ts`가 상한(800)에 가깝다. 숨어와 같은 명령·본인·관찰자 구조다. 눌러의 도달 가능한 결과는 거부뿐이다 |
| `PROTOCOL_VERSION`: 45로 올린다 | 귀환·경계·눌러 명령과 관찰 이벤트를 모르는 클라이언트를 핸드셰이크에서 막는다 |
| 귀환·경계·눌러 조립 위치: deps는 `ws/movementCommandDeps.ts`의 `assemble*`가 기존 인스턴스를 참조 그대로 실어 만들고 `commandRegistryDeps.ts`가 부른다. 라이브 월드 조립·세션 FSM 모듈은 바꾸지 않는다 | 문·상점·은행 선례이고, 새 원재료(굴림·저장소)가 없어 조립이 참조 복사로 끝난다 |
| 귀환·경계·눌러 클라이언트 입력: 명령 입력란 해석만 더하고 버튼·폼은 더하지 않는다 | 세 명령 모두 인자가 없거나 지목 하나라 입력란으로 충분하다 |
| 눌러 지목 규칙: `resolveCarriedObject`(미착용 → 착용) 뒤 `resolveRoomItem`을 쓴다. 서수가 와이어 범위 밖이면 클라이언트가 "그같은 물건이 없습니다."로 로컬 거부한다 | 원본 `special_obj` 지목(`special1.c:37-58`)이 연구의 2단 탐색 + 방 바닥과 같다 |
| 귀환 목적지 미해석: 목적지 방(1001 또는 패거리 방)이 그래프에 없으면 어떤 상태도 바꾸기 전에 `error{internal}`을 돌려준다 | 원본은 로드 실패를 검사하지 않아 정의되지 않은 동작이다. 조립 오류로 보고 격리한다 |
| 경계와 실명: 실명이면 대기를 쓰고 두 문구를 내되 `active`를 켜지 않는다 | 원본 순서(`command9.c:461-469`)가 그렇다. 실명은 `composeCharacterFlags`의 PBLIND로 판정한다 |
| 가·들어가 와이어: `world:move`에 모드·서수를 더하지 않고 별도 명령 `world:go{exit?, exitOrdinal?, id?}`를 둔다. `exit` 생략이 원본 인자 없음이다 | `world:move.direction`은 정확 일치·named 비노출이 계약이다. 모드 필드를 더하면 한 핸들러가 두 판정 순서·문구 표를 분기한다 |
| 가·들어가 판정: 원 게이트 함수가 판정하고 `goGates.ts`는 거부 문구만 바꾼다. 출발 측은 무소지가 성별 앞, 등반 뒤 공격 대기(13b), dangling은 이동처럼 1b | 판정식이 한 벌이라 두 명령의 조건이 갈라지지 않는다. 순서·문구는 원본 `go`를 따른다 |
| 가·들어가 문구: 원문 그대로 끝 마침표를 보존하고 `%M%j`는 이름의 받침으로 고른다. 레벨 상한은 원문 결함대로 `hilevel + 1`을 표시한다 | 문 명령·도망 `bounced` 선례다. `+1`은 표시만 다르고 판정은 같다 |
| 가·들어가 공격 대기: `nextAttackAt`·`now`·문구 함수를 world 계층 단계에 넘기고 문구는 핸들러가 `pleaseWaitMessage`로 만든다. 전투상태가 없으면 0이다 | world 계층은 ws를 import하지 않는다. 경계(`now === nextAttackAt`이면 통과)를 단위 테스트로 고정한다 |
| 가·들어가 응답: 새 이벤트 없이 `world:move`와 같은 이벤트·presence(`mode: 'named'`)를 쓰고 낙상 본인 문구의 마침표 차이는 받아들인다 | 관찰 문구가 두 명령에서 같다. 이벤트를 늘리면 공유 파일을 함께 바꾼다 |
| 가·들어가 경비 문구 이름: `guardGate`가 거부한 뒤 같은 탐색식으로 차단 몬스터 이름을 다시 찾는다 | `moveGates.ts`가 차단 몬스터 탐색을 export하지 않는다. "go 문구 = move 문구 + 마침표" property 테스트가 두 탐색이 같은 몬스터를 고름을 고정한다 |
| `tryMove` 분리 시점: 분리 리팩터를 먼저 커밋해 기존 이동 테스트 무수정 통과로 동작 불변을 증명하고, 대기 단계·`go` 프로필은 그 다음 커밋에서 새 테스트로 고정한다 | 리팩터와 동작 추가가 한 변경이면 회귀 원인을 가를 수 없다 |
| 가·들어가 범위: 적대 몬스터 추격·함정·`PDMINV`는 옮기지 않는다(따르는 사람의 동행은 [`follow-group.md`](follow-group.md), 추적 흔적 기록은 [`thief-search-skills.md`](thief-search-skills.md)이 이식했다) | 방향 이동도 같은 범위를 뺐다. `go`만 넣으면 두 이동 명령이 갈라진다 |
| 가·들어가 출구 해석: 문 명령의 `findExit`를 그대로 쓴다(접두·서수, `XNOSEE` 제외, `PDINVI` 없으면 `XINVIS` 제외, `XSECRT` 허용). 관찰자 flags는 이동 시각 합성 flags다 | 문 명령과 같은 원본 함수(`find_ext`)라 두 경로가 같은 출구를 고른다. 새 해석 코드를 만들지 않는다 |
| 가·들어가 경로: `tryMove`의 출구 확정 뒤 단계를 `moveThroughExit`로 떼고 `MoveProfile`을 받는다. `tryMove`는 기본 프로필로 위임해 시그니처·결과가 그대로다 | 원본의 이동 복제를 하나로 합친 통합 경로를 유지한다. 등반·은신·재배치를 복제하면 두 벌이 갈라진다 |
| 가·들어가 핸들러·deps: `createGoHandler(deps: MoveHandlerDeps)`를 라우터의 `move` 블록에 등록하고, `move.ts`의 이동자 조립·응답 조립·낙상 사망 통지를 공유한다 | 필요한 seam이 모두 이동 deps에 있어 의존 조립·웹소켓 등록을 바꾸지 않는다. 응답 순서를 한 곳에서 유지한다 |
| 가·들어가 입력란: 첫 인자만 `exit`·`exitOrdinal`로 싣고 서수 범위 밖만 "그런 출구는 없습니다."로 로컬 거부한다. 둘째 이후 인자·동사 값은 버리고 방향어 정규화를 하지 않는다 | 원본은 `str[1]`·`val[1]`만 읽는다. 로컬 거부는 와이어가 받지 못하는 형태만 다룬다 |
| `PROTOCOL_VERSION`: 55로 올린다(= 병합 기준 develop 값 + 1, 방 게시판 54 병합 뒤 재번호) | `world:go` variant를 모르는 구버전을 핸드셰이크에서 막는다. 나중에 병합되는 쪽이 develop 값 + 1로 다시 매기고 `version.ts`·`version.test.ts`·`index.test.ts`·`transport-protocol.md`·이 문서를 고친다 |
| 물건 숨기기 명령: `world:hide`를 넓히지 않고 `world:hideItem`을 둔다 | 두 갈래는 확률, 결과, 대상이 다르다. 인자 없는 명령의 스키마를 그대로 둘 수 있다 |
| 물건 숨기기 대기: 자기 은신과 같은 저장소를 쓰고, 물건을 못 찾아도 쓴다 | 원본이 같은 `LT_HIDES`를 물건을 찾기 전에 쓴다. 나누면 번갈아 써서 대기를 피한다 |
| 물건 숨기기 실패: 이미 숨긴 물건이면 드러낸다 | 원본이 실패에서 표시를 끈다 |
| 물건 숨기기 장면물: 막지 않는다 | 원본이 보지 않는다. 장면물은 목록에 원래 없어 보이는 것이 달라지지 않는다 |
| 물건 숨기기 방 목록: 표시가 바뀐 때만 보낸다 | 같은 목록을 다시 보낼 까닭이 없다 |
