# 월드 뷰 (E11 — 방 표시·출구 이동)

> 방에 들어섰을 때 보이는 것을 화면에 낸다 — 이름·설명·출구·사람·사물·몬스터. 출구를 눌러 이동한다.

## 개요

CP1("걸어볼 수 있는 무한")이 요구하는 "방 설명을 읽고 이동한다"를 닫는 계층이다. 이슈 **#60**(E11).

착수 시점의 병목은 프론트엔드가 아니라 **프로토콜 한 겹**이었다. 데이터(`data/world/rooms.json` 2341방)와 서버 상태(`RoomNode`)는 이름·설명·출구·아이템·점유자·몬스터를 모두 보유했으나, `world:room` 이벤트가 `{roomId, exits}`만 날랐고 클라이언트에는 `world:room`·`world:move` 처리가 0건이었다. 따라서 이 계층은 `shared`(와이어 계약) · `server`(파생 확장 + 가시성 필터) · `client`(수신·렌더·송신) 세 계층을 걸친다.

세 계층을 한 단위로 묶는 이유는 부분 머지가 성립하지 않기 때문이다 — 스키마만 넣으면 관측 가능한 변화가 0이고, 클라만 넣는 것은 필드가 없어 불가능하며, `PROTOCOL_VERSION` bump가 동시 머지를 강제한다(서버만 올리면 구버전 클라 핸드셰이크가 거부되고 그 역도 같다).

## 구조 / 스키마

### 컴포넌트 배치

| 파일 | 계층 | 역할 |
|---|---|---|
| `shared/src/protocol/worldEvents.ts` | shared | `world:room` variant 계약 |
| `shared/src/protocol/version.ts` | shared | `PROTOCOL_VERSION` — 이 계층이 3 → 4 bump를 담당했다(현재값은 [`transport-protocol.md`](transport-protocol.md)가 단일 출처) |
| `server/src/world/roomView.ts` | server | `projectRoomView`(관찰자 기준 가시성 필터 + 이름 해석 순수 함수)와 방 단위 전송용 `createRoomViewProjector` |
| `server/src/world/roomSight.ts`·`roomSightJudge.ts` | server | 시야 판정의 순수 함수와, 방 하나의 시야를 관찰자별로 판정하는 `createRoomSightJudge`(아래 §광원·실명 게이트) |
| `server/src/world/exitVisibility.ts` | server | 감추는 출구의 판정 `isExitHidden` |
| `server/src/world/door.ts` · `hexFlags.ts` | server | 표시 필터용 비트 상수(`XSECRT`/`XINVIS`, `OINVIS`/`MHIDDN`/`MINVIS`) |
| `server/src/ws/liveWorldWiring.ts` | server | `resolveCharacterName` 단일 인스턴스 파생 |
| `server/src/ws/liveWorldBinding.ts` | server | `buildRoomSummary` → 변환 위임 |
| `client/src/transport/wsClient.ts` | client | `room` 스냅샷 서브상태 · `characterId` 보관 · 송신 메서드 `move()`·`attack(instanceId)`·`talk(instanceId)`·`getItem(instanceId)`(모두 송신 호출까지 간 경우에만 `true`를 돌려준다 — [`transport-shell.md`](transport-shell.md)) |
| `client/src/components/RoomPanel.tsx` | client | 방 패널 렌더 — 인접 지도로 보이는 출구 버튼(`ExitMap.tsx`·`exitLayout.ts`)과 `지도` 버튼([`region-map.md`](region-map.md)), 사물 행 `주워`·몬스터 행 `공격`·이야기 상대 행 `대화` 버튼(사람 행에는 버튼이 없다), e2e 선택자용 `data-room-id`·`data-instance-id`. 방 이름은 머리글과 로그의 방 띠가, 설명은 방 띠가 보인다. `guardsTaps`가 참이면(터치 배치) 누르던 자리로 온 다른 일의 버튼의 누름을 버린다([`transport-shell.md`](transport-shell.md) §터치 화면의 입력줄 여닫기의 두드리던 손가락) |
| `client/src/components/RoomBand.tsx`·`gameLogRows.ts` | client | 로그의 방 띠 렌더와 띠를 그릴지의 판정(아래 [로그의 방 띠](#로그의-방-띠)) |

기준 분담 — 와이어 계약은 [`protocol-events.md`](protocol-events.md), 가시성 필터 규칙은 [`movement-rooms.md`](movement-rooms.md) §방 표시 가시성 필터, 서버 연결은 [`live-world-foundation.md`](live-world-foundation.md), 클라 스냅샷 층 경계는 [`session-entry.md`](session-entry.md). 이 문서는 E11이 세 계층을 어떻게 잇는지를 담당한다.

### `world:room` 페이로드

| 필드 | 형태 | 비고 |
|---|---|---|
| `roomId` | `int ≥ 0` | |
| `exits` | `string[]` | 출구 **이름**(인덱스 아님). 가시 출구만 |
| `exitPlaces` | `(string \| null)[]` | 출구마다 가는 곳의 이름. `exits`와 길이와 순서가 같다. 관찰자가 아는 방이면 이름(빈 문자열 유효), 모르면 `null`이다([`region-map.md`](region-map.md) §가림 규칙) |
| `name` | `string` | 빈 문자열 유효(97방) — 클라 fallback |
| `longDesc` | `string` | 빈 문자열 유효(433방, 18.5%) — 클라 fallback |
| `occupants` | `{ characterId, name }[]` | **본인 포함** — 제외는 클라 책임 |
| `items` | `{ instanceId, name }[]` | 바닥 아이템 |
| `creatures` | `{ instanceId, name, level, unkillable }[]` | 스냅샷. 몬스터가 죽으면 그 방 점유자에게 `world:room`이 다시 온다. `unkillable`은 해칠 수 없는 대상(원본 `MUNKIL` 비트)인지이고, 보는 사람과 상관없이 같다 |
| `trainingClass` | `int 1~8 \| null` | 수련장(`RTRAIN` 방)이면 그 수련장의 직업, 아니면 `null`이다. 보는 사람과 상관없이 같고, 가려진 방에서는 `null`이다 |
| `services` | `('shop' \| 'bank' \| 'post' \| 'board' \| 'pawn' \| 'repair')[]` | 그 방의 시설. 상점(`RSHOPP`), 은행(`RBANK`), 우체국(`RPOSTO`), 게시판, 전당포(`RPAWNS`), 수리점(`RREPAI`)의 차례이고 없으면 빈 배열이다. 상점의 창고 방이 있는지는 보지 않는다. 게시판은 방 바닥의 물건이라 플래그가 없고, `게시판` 명령의 판정(`board/boardGates.ts`의 `resolveBoard`)을 그대로 불러 명령이 통할 때만 싣는다. 게시판이 둘이어도 한 번이다. 기준 월드에는 상점 17곳, 은행 2곳, 우체국 1곳, 게시판 21곳, 전당포 1곳(1004), 수리점 1곳(1025)이 있고 둘 이상 가진 방은 없다. 모든 방에서 값이 명령의 방 검사와 같은지 `ws/roomServices.realData.test.ts`가 본다. 방의 게시판이 투명한 것뿐이면 투명체를 감지하는 사람에게만 `board`가 있어 보는 사람에 따라 다를 수 있다(기준 월드에는 투명한 게시판이 없다). 나머지 시설은 보는 사람과 상관없이 같다. 가려진 방에서는 빈 배열이다 |
| `obscured` | `'dark' \| 'blind'`, 선택 | 관찰자가 어둠·실명으로 방을 볼 수 없을 때만 싣는다(#129). 있으면 `roomId`만 남고 나머지 내용 필드는 비었다(`trainingClass`는 `null`, `services`는 빈 배열. 아래 §광원·실명 게이트) |

`shortDesc`는 싣지 않는다 — 2341방 중 2327방(99.4%)이 빈 문자열이라 정보량이 0이다. 문 상태(`XLOCKD`/`XCLOSD`)도 싣지 않는다 — `exits`는 `string[]`을 유지하고, 잠긴 문은 눌렀을 때 서버가 기존 `error{rule_rejected}`로 답한다.

### 서버 방 아이템 속성 (`ItemInstance`, #222)

`world:room.items`는 `{instanceId, name}`만 싣지만, 서버의 방 바닥 `ItemInstance`는 오라클 `struct object`의 게임 속성을 모두 싣는 자기기술 값이다. `ItemInstance = { instanceId } & ObjectProperties & { contains: ItemInstance[] }`이고 `ObjectProperties`는 `name`·`description`·`keys`·`type`·`value`·`weight`·`adjustment`·`shotsmax`·`shotscur`·`ndice`·`sdice`·`pdice`·`armor`·`wearflag`·`magicpower`·`magicrealm`·`special`·`questnum`·`flags`다. 속성은 모두 필수라 소비처가 누락 분기를 두지 않는다.

- 변환기(`packages/port/parseRoom.js`)가 방 아이템(중첩 `contains`·내장 몬스터 소지품 포함)에 `weight`·`adjustment`·`shotsmax`·`shotscur`·`ndice`·`sdice`·`pdice`·`armor`·`wearflag`·`magicpower`·`magicrealm`·`special`·`questnum` 13필드를 싣고, 오프셋은 `templates.js`의 `OBJ`에서 파생한다(리터럴 복제 없음). `data/world/rooms.json`·`rooms/*.json`은 이 필드가 더해진 형태로 재생성된다.
- 월드 그래프 로더(`server/src/world/worldGraph.ts`)가 raw → `ItemInstance`로 속성을 복사한다(중첩 포함, `keys`는 새 배열). 방 표시 변환(`projectRoomView`)은 여전히 `instanceId`·`name`만 쓰며 가시성은 `flags`의 OINVIS로 거른다.
- `instanceId`는 non-durable이고, 줍기로 소유 문서가 되면 새 `_id`를 받는다([`items-equipment.md`](items-equipment.md) §줍기).

### 클라이언트 상태

```
WsClientSnapshot
├─ status, events, errors …        전송 라이프사이클
├─ room: RoomState | null          ← 서버가 기준인 월드 스냅샷 (E11이 추가)
├─ stats: StatsState | null        ← character:stats 스냅샷 (진입 전 null, 수신마다 교체)
└─ session: { phase, characterList, lastError, awaitingReply, nameRejection, characterId }
```

`RoomState`는 `Omit<Extract<ServerEvent, { type: 'world:room' }>, 'type'>`로 shared 계약에서 파생한다 — 서버의 `RoomView`와 같은 뿌리라 수기 재선언이 없고 스키마-소비자 드리프트가 타입 에러로 즉시 드러난다. `room === null`은 방 상태가 없는 구간을 표현한다(서버가 미해석 방이라 이벤트를 생략한 경우).

`StatsState`는 `ServerEventPayload<'character:stats'>`로 같은 방식으로 파생한다. 진입 전에는 `null`이고 `character:stats`를 받을 때마다 통째로 교체한다. `progress:trained`·`item:gotGold` 등 다른 이벤트로는 고치지 않는다(출처는 `character:stats` 하나). 재연결 구간에는 직전 값을 유지하고 `statsStale`이 참이 되어(새 `character:stats`를 받으면 거짓) 지금 값이 아님을 알리며, `session:entered`와 다른 캐릭터의 `session:resumed`에서 `null`로 비운다(`statsState.ts`).

## 동작

### 서버 — 단일 변환을 두 생산자가 공유

`world:room` 이벤트의 플레이어 조작 경로는 진입(`sessionFsm.enterCommand`)과 이동(`handlers/move.ts`)이다. 여기에 방 상태를 바꾸는 성공 경로(몬스터 사망 갱신, 줍기 성공(금화·일반 아이템·`모두`) — `handlers/get.ts`·`getAll.ts`, 버리기·`냥` 버리기·`모두` 버리기 — `handlers/drop.ts`·`dropGold.ts`·`dropAll.ts`, #224)가 같은 스프레드로 방 뷰를 다시 보낸다. 모든 경로가 `{ type: 'world:room', ...projectRoomView(room, deps, observerId) }` 스프레드만 쓰고 필드를 손으로 열거하지 않는다 — 열거하면 경로들의 페이로드가 조용히 분기한다. 방 뷰는 관찰자별로 달라지므로 관찰자를 필수 인자로 받는다(선택 인자로 두면 새 호출처가 필터를 빠뜨려 누출한다). 통합 테스트가 같은 방에 대해 진입·이동 두 경로 산출이 동일함을 실물 점유자·아이템·몬스터로 단정한다.

방 뷰 변환기 입력은 `RoomViewSources` 묶음(`resolveCharacterName`·`resolveActorFlags`·`resolveSightTraits`·`currentHour`·`resolveKnownRoom`)이다. `resolveKnownRoom`은 관찰자가 아는 방만 돌려주고 `exitPlaces`를 만드는 데 쓴다. `createLiveWorldWiring`이 `ws/roomViewSources.ts`의 `createRoomViewSources`로 **1회 생성**해 모든 방 뷰 생산자 deps에 같은 참조로 펼쳐 넣는다(파일이 선언한 단일 공유 불변식). 생산자 deps 타입은 이 묶음을 확장한다. 관찰자 2b 전송 헬퍼는 은행·문·상인·상점 deps까지 바꾸지 않도록 `ObserverBroadcastDeps`를 넓히지 않고 `ObserverRoomViewDeps = ObserverBroadcastDeps & RoomViewSources`를 따로 둔다. 봐(info) deps의 `currentHour`는 이동 deps의 게임 시각을 받지만 같은 `bundle.currentHour` 참조다. 레지스트리를 통째로 넘기지 않아 바인딩이 레지스트리 전체 인터페이스에 의존하지 않는다.

**점유자 은신·투명 필터** — `projectRoomView`는 관찰자 본인이 아닌 점유자 중 `isHiddenFrom`(`world/occupantVisibility.ts`)인 사람을 점유자 목록에서 뺀다(그 점유자의 이름은 해석하지 않는다). `isHiddenFrom`은 점유자가 은신(PHIDDN)이거나, 점유자가 투명(PINVIS)이고 관찰자가 은둔감지(PDINVI)를 갖지 않을 때 참이다(오라클 room.c:637). 은신·투명한 본인의 목록에는 본인이 남는다. `resolveActorFlags`(라이브 레지스트리 문서의 `composeCharacterFlags` 합성 P-flag)를 조립에서 1회 만들어 모든 방 뷰 생산자가 같은 참조로 공유하며, 만료된 은신·투명은 비트를 내지 않는다. 같은 판정이 `isInvisibleTo`(투명만)와 나뉘어 있는 이유는 플레이어 지목과 관찰자 이벤트가 은신을 거르지 않기 때문이다(아래 표).

**감지 관찰자의 표시 범위** — 관찰자가 은둔감지(PDINVI)를 갖고 있으면 `world:room`이 MINVIS 몬스터·OINVIS 아이템·XINVIS 출구도 싣는다(room.c:570·672, object.c:190). 방의 게시판이 투명한 것뿐이면 `services`의 `board`도 이 관찰자에게만 있다. 방 뷰 변환기는 관찰자의 감지 유무별로 출구·아이템·몬스터·수련장의 직업·시설 변환 결과를 최대 두 벌 캐시해 같은 감지 상태의 관찰자끼리 공유한다.

**수신자별 빌더** — 방 단위 전송(`SendToRoom`, `ws/roomBroadcast.ts`)은 이벤트 대신 `RecipientEventBuilder`(`(recipientId) => ServerEvent`)를 받을 수 있다. 몬스터 사망·방 갱신처럼 방 점유자 전원에게 `world:room`을 보내는 경로가 이 빌더로 수신자마다 다른 뷰를 만든다. 빌더는 전송마다 `createRoomViewProjector(room, sources)`를 1회 만들고 관찰자마다 부른다. 방 뷰 변환기는 출구·아이템·몬스터·수련장의 직업·시설 변환 결과, 캐릭터별 합성 flags, 점유자별 이름을 캐시해 관찰자끼리 재사용하므로, 관찰자마다 점유자 전원의 플래그를 다시 합성하는 O(N²) 판정이 캐릭터당 1회로 준다. 관찰자 flags는 실명 판정에 쓰므로 관찰자마다 늘 읽는다. 방 뷰 변환기는 한 전송 안에서만 쓰고 보관하지 않는다. 반환 뷰의 출구·아이템·몬스터·시설 배열은 관찰자끼리 공유하므로 변형하지 않는다. `exitPlaces`는 가 본 방이 저마다 달라 관찰자마다 만든다.

**presence와의 짝** — 점유자 목록은 `world:room` 스냅샷과 `world:presence` 델타가 함께 채우므로, 델타도 같은 은신·투명 규칙을 수신자별로 따른다. 수신자에게 `isHiddenFrom`인 주체의 `moved-in`·`entered`·`exited`는 그 수신자에게 보내지 않는다. 같은 방에서 은신이나 투명이 켜지면 `concealed`, 풀리면 `revealed`를 보내 관찰자 목록에서 빼고 넣는다(둘 다 `announce: false`, 주체 본인에게는 보내지 않는다). 은둔법 적용·투명 해제의 전이는 투명을 못 보던 관찰자에게만 간다. 은신 주체의 `moved-out`은 원본대로 보내고 투명 주체의 `moved-out`은 수신자에게 투명일 때 보내지 않는다. 순수 만료는 전이 델타가 없어, 만료된 은신·투명 점유자는 다음 `world:room`부터 목록에 돌아온다. 수신자별 판정표는 [`protocol-events.md`](protocol-events.md)와 [`movement-rooms.md`](movement-rooms.md)를 따른다.

가시성 필터 규칙(숨김 아이템·숨김 몬스터·죽은 개체·비밀 출구 제외)은 [`movement-rooms.md`](movement-rooms.md) §방 표시 가시성 필터가 기준이다.

### 클라이언트 — 수신·렌더·송신

1. `dispatch`의 `world:room` case가 `type`을 뺀 나머지를 `room` 스냅샷으로 **교체**한다(누적이 아니라 치환 — 방을 옮기면 이전 방은 사라진다). 갱신은 전부 새 객체 재할당이다.
2. `session:entered`·`session:resumed` 양쪽이 `characterId`를 보관한다(본인 제외용).
3. `App`이 `phase === 'entered' | 'resumed'` 분기에서 `GameScreen`을 렌더하고, `GameScreen`은 `snapshot.room !== null`일 때만 `RoomPanel`을 오른쪽 칸에 렌더한다(칸은 방이 없어도 남는다). 왼쪽 칸은 `SelfPanel`, 가운데는 `GameLog`와 `InputArea`이고 셋 다 방 유무와 무관하게 렌더한다. 넓은 화면과 좁은 화면의 배치는 [`DESIGN.md`](../../DESIGN.md)의 "화면별 배치와 모바일"이 기준이다. 받은 이벤트는 모두 `GameLog` 하나에 받은 순서로 쌓이고, 전투 이벤트(`isCombatLogEvent`)는 `전체` 탭과 `전투` 탭에 함께 보인다. 전송 `status`가 `ready`가 아니면 조작 버튼과 폼을 `disabled`로 막는다. 로그의 탭과 채널 표시는 막지 않는다.
4. 출구 버튼 클릭 → `WsClient.move(direction)` → `clientCommandSchema` 검증 → `world:move{direction}` 송신. 검증 실패 시 프레임을 보내지 않고 `false`를 돌려준다. 전송 `status`가 `ready`가 아니면 `GameScreen`이 `RoomPanel`에 `disabled`를 넘겨 출구 버튼을 비활성화하므로 이 경로가 시작되지 않는다([`session-entry.md`](session-entry.md) §제약사항). 몬스터 행의 `공격` 버튼은 `WsClient.attack(instanceId)`로 `combat:attack{instanceId}`를, 이야기 상대 행의 `대화` 버튼은 `WsClient.talk(instanceId)`로 `talk:ask{instanceId}`를, 사물 행의 `주워` 버튼은 `WsClient.getItem(instanceId)`로 `item:get{instanceId}`를 보낸다. 버튼은 이름이 아니라 그 행의 `instanceId`로 지목하므로 같은 이름 몬스터·사물이 여럿이어도 누른 행이 곧 대상이다. 세 버튼도 `disabled`일 때 비활성화된다. 행 `li`는 `data-instance-id`, 패널 `section`은 `data-room-id`를 노출한다. 입력줄 위의 `SuggestionBar`는 `도망`·`숨어`·`수련`·`잠력격발`을 콜백 prop으로 받아 바로 보낸다([`transport-shell.md`](transport-shell.md) §추천, `숨어`는 `WsClient.hide()`로 `world:hide`를 보낸다). `도망`은 `WsClient.flee()`로 `combat:flee`를 보내며 전투 여부와 무관하게 항상 보인다(클라이언트가 전투 상태를 정확히 알지 못하므로 판정은 서버가 맡고, 비전투 중에 누르면 서버의 `error{rule_rejected}`가 로그의 `알림` 줄로 남는다). 전송 `status`가 `ready`가 아니면 다른 버튼과 함께 비활성화된다. 본인 도망 결과 `combat:flee`는 `describeEvent`가 문구로 바꿔 로그의 전투 줄로 낸다(`fled` `당신은 줄행랑을 칩니다.`·`failed` `당신은 겁에 질려 다리가 떨어지지 않습니다!`·`bounced`는 `reason` 그대로, `expLost > 0`이면 이어서 `당신은 도망을 간 댓가로 N 만큼의 경험치를 잃었습니다.`). 송신 결과(거부·성공)는 방 패널이 다루지 않고 기존 경로(로그(거절, 공격 결과 `combat:attacked`, 대화의 답 `talk:replied`, 줍기 결과), `world:room` 교체)로 보인다.
5. 서버가 응답 `world:room`을 보내면 1번으로 돌아가 패널이 갱신된다.
6. `world:presence`는 `transport/presence.ts`의 `applyPresence`가 현재 방 상태에 불변 반영한다. `roomId`가 현재 방과 다르거나 `room === null`이면 무시한다. 점유자 목록은 `announce`와 무관하게 항상 갱신하고(`moved-in`·`entered`는 없을 때만 추가, `moved-out`·`exited`는 제거), `announce: true`인 변화만 로그에 `이동` 줄로 원본 문장을 남긴다(`describeSystemEvent`가 `presence.ts`의 `formatPresenceNotice`를 쓴다). 문장은 `<이름>님이 <방향>쪽으로 갔습니다.`(`moved-out`, 도망 퇴장 `fled: true`이면 `<이름>님이 <방향>쪽으로 도망을 갑니다.`)와 `<이름>님이 도착하였습니다.`(`moved-in`·`entered`)다. 원본이 항상 `님`을 붙이므로 조사를 계산하지 않고, `exited`와 은신 전이 `concealed`·`revealed`는 문장이 없다. `revealed`는 `moved-in`처럼 없을 때만 추가(이미 목록에 있으면 멱등)하고, `concealed`는 `moved-out`처럼 제거한다.
7. 다른 방으로 옮긴 `world:room`은 로그에 방 띠로 남는다.

### 로그의 방 띠

`gameLogItems`가 `world:room`을 띠로 그릴지 정한다. 띠에는 방 이름과 출구가, 그 아래에는 설명이 온다. 모양은 [`DESIGN.md`](../../DESIGN.md)의 "방 띠"가 기준이다.

| 받은 `world:room` | 로그 |
|---|---|
| 직전 방과 `roomId`가 다르다. 또는 직전 방이 없다 | 띠 |
| 직전 방과 `roomId`가 같다(줍기, 몬스터 사망 등의 갱신) | 그리지 않는다 |
| 가려진 방(`obscured`) | 띠 대신 원문 문구 줄. 같은 방이어도 그린다 |
| 가려졌던 방이 `roomId`가 같은 채로 보이게 됐다 | 띠. 그 전까지 설명이 화면에 없었다 |

- 직전 방은 버퍼에 남은 앞의 `world:room`이고, 상한으로 빠졌으면 받을 때 적어 둔 `previousRoom`이다. 그래서 버퍼 앞이 잘려도 갱신이 띠로 바뀌지 않는다.
- 지금 있는 방의 마지막 띠 하나만 "지금"(`aria-current="location"`)이고 나머지는 지나온 방이다. 가려진 다른 방으로 옮기면 "지금" 띠가 없다.
- 띠의 판정은 거르지 않은 이벤트로 한다. 탭이나 채널 표시가 띠를 바꾸지 않는다. 분류는 `이동`이라 `전체` 탭에만 보인다.

출구 이름은 **가공 없이 그대로** 보낸다 — `world:move.direction`은 방 그래프 출구 이름과 정확 일치할 최종 문자열이며 방향 별칭 해석이 불필요하다.

### 표시 규칙

| 상황 | 표시 |
|---|---|
| `name === ''` | `이름 없는 곳` |
| `longDesc === ''` | `설명이 없다.` |
| `exits.length === 0` | `나갈 곳이 없다.` |
| `occupants`·`items`·`creatures`가 빈 목록 | 해당 섹션을 렌더하지 않음 |
| `characterId === selfCharacterId`인 점유자 | 사람 목록에서 제외 |

빈 `name`·`longDesc` 대체 문구는 **표시 계층이 담당한다** — 서버가 채우면 월드 데이터를 오염시킨다. 반면 `나갈 곳이 없다.`는 데이터 결손 대체가 아니라 가시 출구 0개인 방의 정식 카피다(빈 `exits`는 그 자체로 정확한 표현이다).

본인 제외를 클라가 맡는 이유: 서버가 수신자별로 페이로드를 달리하면 방 단위 fan-out 캐시가 불가능해진다.

**표시 경로와 지목 경로는 가시성 게이트가 다르다.** 이름으로 대상을 지목하는 경로가 [`name-matching.md`](name-matching.md)로 신설되면서 두 경로가 비대칭이 됐고, 이는 오라클을 그대로 따른 결과다.

| 게이트 | 표시(`roomView`) | 지목(`find_crt`) |
|---|---|---|
| `MINVIS`(몬스터 투명) | 거름 (관찰자 `PDINVI` 보유 시 표시) | 거름 (관찰자 `PDINVI` 보유 시 통과) |
| `OINVIS`·`XINVIS`(아이템·출구 투명) | 거름 (관찰자 `PDINVI` 보유 시 표시) | 아이템은 관찰자 `PDINVI`로 통과. 출구는 이름 해석의 `XINVIS` 게이트가 없다(`tryMove`는 `XINVIS` 출구를 항상 통행시키는 기존 차이) |
| `MHIDDN`(몬스터 은신) | 거름 | 이름 지목은 **거르지 않음**(`find_crt`에 없다). id 지목은 거름(관찰자 `PDINVI` 보유와 무관) |
| `OHIDDN`(숨은 물건) | 거름 | 이름 지목은 **거르지 않음**(`find_obj`에 없다). id 지목은 거름(관찰자 `PDINVI` 보유와 무관) |
| 사망(`hpcur <= 0`) | 거름 | 거르지 않음 (제거는 `creatureDeath` 담당) |
| 플레이어 `PHIDDN` | 거름(관찰자 본인 제외) | **거르지 않음** — `find_crt`에 없다 |
| 플레이어 `PINVIS` | 거름(`isHiddenFrom`, 관찰자 `PDINVI` 보유 시 표시, #229) | 거름(`isInvisibleTo`, 관찰자 `PDINVI` 보유 시 통과, 서수 슬롯을 쓰지 않음). 본인은 자기 이름·id로 지목된다 |

즉 **숨은 몬스터는 방 목록에 안 보여도 이름으로는 지목된다**. `instanceId`로는 지목되지 않는다. id가 추측할 수 있는 순번이라 목록에 없는 몬스터의 이름이 드러나기 때문이다([`name-matching.md`](name-matching.md) §id 지목). 숨은 플레이어도 이름으로 지목된다 — 점유자 목록에서는 빠지지만 이름 지목·공격·시전 대상 해석은 거르지 않는다(원본 `find_crt`도 `PHIDDN`을 거르지 않는다). 오라클 그대로이므로 여기서 맞추지 않는다. 투명(`PINVIS`) 플레이어는 표시·지목 양쪽에서 같은 관찰자 인자(`PDINVI`)로 거른다. DM 투명(`PDMINV`)은 켜는 명령이 없어 두 경로 모두 아직 거르지 않는다(DM 투명 명령을 여는 #533 트랙이 writer와 판정을 함께 넣는다).

### 광원·실명 게이트 (#129)

원본 `display_rom`(`room.c:520-547`)처럼 방 뷰 변환기(`createRoomViewProjector`)가 관찰자마다 시야를 판정한다. 판정은 `world/roomSight.ts`의 순수 함수(`isRoomDark`·`hasLight`·`judgeSight`)이고, `world/roomSightJudge.ts`의 `createRoomSightJudge`가 라이브 방과 리졸버를 여기에 잇는다. 방 뷰 변환기, 가 본 방의 기록기, `map:view` 핸들러가 이 판정기를 함께 쓴다([`region-map.md`](region-map.md)). 입력은 `RoomViewSources`(이름·flags·시야 특성 리졸버와 게임 시각, `ws/roomViewSources.ts`가 1회 조립)다. 모든 방 뷰 생산자(진입·이동·도망·귀환·봐·몬스터 사망·줍기·버리기·방 변화 통지 등)가 같은 방 뷰 변환기를 쓰므로 같은 판정을 받는다.

판정 순서(첫 일치에서 멈춘다):

1. 관찰자 `PBLIND` → `blind`.
2. 방이 밝음 → `clear`. 방은 `RDARKR`(비트 8)이면 늘, `RDARKN`(비트 9)이면 게임 시각 21시~5시(`t < 6 || t > 20`)에 어둡다.
3. 관찰자 본인이 빛을 냄 → `clear`. 빛은 P-flag `PLIGHT`(발광 버프)이거나, 착용 아이템 중 `OLIGHT`(비트 11) 아이템이 있되 LIGHTSOURCE(type 12)면 `shotscur > 0`일 때다(`player.c:1404-1430` `has_light`).
4. 관찰자 종족이 ELF·DWARF이거나 직업이 CARETAKER(10) 이상 → `clear`.
5. 방의 다른 점유자 중 누구든 빛을 냄 → `clear`. 은신·투명 점유자의 빛도 센다(`room.c:524-531`이 점유자 전체를 본다). 몬스터 빛은 세지 않는다.
6. 그 밖 → `dark`.

이 순서는 원본과 두 곳이 다르지만 결과는 같다(#317). 원본은 빛을 먼저 구한 뒤 `!light || PBLIND`로 실명을 다시 보는데, 실명이면 빛과 무관하게 같은 결과라 실명을 먼저 본다. 원본은 다른 점유자의 빛을 종족·직업보다 먼저 보는데, 둘 다 결과가 `clear`이고 부수 효과가 없어 종족·직업을 먼저 본다. 어둠을 보는 관찰자 때문에 점유자를 모두 돌아보지 않으려는 것이다. 옛 순서와 결과가 같다는 것은 `roomSight.order.test.ts`가 모든 조합을 열거해 고정한다.

관찰자의 시야 특성은 실명이 아니고 방이 어두울 때만 구하고, 점유자 빛 계산은 1~4에서 정해지지 않을 때만 한다. 방 어둠·게임 시각·점유자 빛·캐릭터별 P-flag와 시야 특성은 방 뷰 변환기당 1회 계산한다. 시야 특성 리졸버(`resolveSightTraits(characterId, flags)`)는 P-flag를 직접 합성하지 않고 방 뷰 변환기가 기억해 둔 값을 넘겨받아 `PLIGHT`를 판정한다. 그래서 한 전송 안에서 캐릭터 한 명의 P-flag는 어두운 방에서도 한 번만 합성된다. 전송을 넘겨 기억하지는 않는다(만료된 은신·투명이 남기 때문이다).

`clear`가 아니면 방 뷰 변환기는 점유자의 은신·투명 판정과 이름 해석을 하지 않고(`dark`면 5의 빛 판정에만 점유자 P-flag를 읽는다) **가려진 뷰** `{ roomId, name: '', longDesc: '', exits: [], exitPlaces: [], occupants: [], items: [], creatures: [], trainingClass: null, services: [], obscured }`를 돌려준다. `roomId`는 남긴다 — 클라이언트의 presence 방 일치 판정과 로그의 방 띠 판정이 쓰고, 이동한 본인은 이미 아는 값이다. 내용이 빈다는 불변식은 생성 함수 `obscuredView` 하나가 만들고 property 테스트(`roomView.property.test.ts`)가 고정한다. 클라이언트는 원문 문구만 그린다 — blind면 "당신은 눈이 멀어 아무것도 볼 수 없습니다."와 "너무 어두워서 볼 수가 없습니다." 두 줄, dark면 둘째 줄(`room.c:542,544`). 방 패널·봐 로그·`world:room` 로그 줄이 `obscuredRoomText.ts` 하나를 쓰고, 입퇴장 줄은 방이 가려져도 로그에 보인다.

- **재전송 없음** — 시야가 바뀌어도(횃불을 쥠·다른 사람의 입·퇴장·버프 만료·시각 변화·실명 해제) 방 뷰를 따로 다시 보내지 않는다. 원본 `display_rom`도 진입·봐·엿보기에서만 불리는 끌어오기 방식이다. 사용자는 봐로 다시 본다.
- **연료 감소 없음** — 원본은 주기 작업(`player.c:747-757`)이 LIGHTSOURCE `shotscur`를 줄이고 다 타면 끈다. 이 포트는 아직 옮기지 않아 횃불이 꺼지지 않는다(과소 차단이며 허용한다). 판정이 `shotscur > 0`을 그대로 보므로 연료 감소가 들어오면 추가 작업 없이 맞물린다.
- **실패 범위** — 시야 판정이 관찰자 flags를 늘 읽으므로, 관찰자 본인의 flags 합성이 던지면 그 관찰자 호출이 던진다(방 송신기의 수신자별 격리 계약으로 그 수신자만 건너뛴다). 다른 점유자의 값은 읽은 관찰자에게만 오류가 난다 — 다른 점유자의 빛까지 봐야 하는 관찰자는 그 점유자의 flags 합성이나 시야 특성이 던지면 던지고, `clear` 관찰자는 은신·투명 필터가 읽는 점유자의 flags 합성이 던지면 던진다.

### 표시 안전

서버발 문자열(`name`·`longDesc`·`occupants[].name`·`items[].name`·`creatures[].name`)은 전부 React 텍스트 노드로만 렌더한다. `dangerouslySetInnerHTML`·`innerHTML`·`insertAdjacentHTML` 경로를 만들지 않으며(`packages/client/src` 전체 grep 0건), `<script>alert(1)</script>` 페이로드가 텍스트로 노출되고 `querySelector('script')`가 `null`임을 테스트가 단정한다.

`occupants[].name`은 플레이어가 캐릭터 생성 시 정한 **사용자 입력**이라 신뢰 경계 밖이다. 나머지도 1993년 월드 데이터에서 온 문자열이라 같은 규칙을 적용한다.

## 제약사항

- **`occupants`는 스냅샷 + `world:presence` 델타다** — `world:room`은 진입·이동 성공, 몬스터 사망(방 점유자 전파), 줍기 성공(금화·일반 아이템·`모두`), 버리기·`냥` 버리기·`모두` 버리기 성공(#224)에서 발생하지만, 다른 사람의 입·퇴장은 `world:presence`가 목록을 갱신하고 로그에 입퇴장 줄을 남긴다. 몬스터·아이템은 여전히 델타가 없다. 알림 문장 억제(`announce`)는 이동자 플래그로만 정해지고, 은신·투명 주체의 등장·종료 이벤트는 그 수신자에게 보내지 않는다. DM 투명(`PDMINV`) 수신자별 가시성은 DM 투명 명령 트랙(#533) 몫이다.
- **`creatures`는 스냅샷이며 델타가 없다** — 배회 몬스터의 등장과 퇴장을 알리는 `world:wandered`는 로그에 `이동` 줄만 남기고 목록을 고치지 않는다. 목록은 뒤따르는 `world:room`이 바꾼다. 몬스터 전투 tick은 연결됐다. 몬스터가 죽은 라운드에는 라운드 통지기가 그 방 점유자 전원에게 `world:room`을 보내며(사망 seam이 이미 몬스터를 뺀 상태), 플레이어 공격으로 몬스터가 죽으면 공격 핸들러가 공격자 외 점유자에게 `combat:observed`에 이어 `world:room`을 보낸다(공격자는 핸들러 반환으로 받는다, **#186**). 클라이언트는 `combat:round`·`combat:observed`로 방 목록을 고치지 않고 `world:room`으로 통째로 교체한다. 몬스터 목록의 수신자별 필터는 관찰자 은둔감지(PDINVI)로 MINVIS 몬스터를 보이는 것뿐이다. 관찰자가 실명이거나 빛 없는 어두운 방이면 몬스터를 포함한 내용 전체가 가려진다(§광원·실명 게이트). 몬스터 실시간 이동도 방 뷰에 반영되지 않는다. `instanceId` 말고는 `name`·`level`·`unkillable`만 싣는다. 몬스터 hp·전투 스탯은 E12(**#61**)에서도 싣지 않았고 담당 이슈는 미등록이다.
- **해칠 수 없는 몬스터는 이야기 상대로 나눈다** — `RoomPanel`은 `unkillable`이 참인 몬스터를 `몬스터`가 아니라 `이야기 상대` 목록에 받은 순서로 보인다. 행에는 이름과 `대화` 버튼만 있고 레벨과 `공격` 버튼은 없다. 두 목록 모두 대상이 없으면 제목을 그리지 않는다. 와이어의 `creatures`는 한 목록이고, 로그에 적는 번호도 나누기 전의 목록에서 센다([`transport-shell.md`](transport-shell.md) §명령 줄과 이전 명령).
- **몬스터 목록은 이름·개체별 한 줄(의도된 차이)** — 오라클 방 표시는 몬스터를 `description` 문장으로 출력하고 동명 개체를 `(xN)`으로 묶는다. 이 계층은 두 가지를 일부러 따르지 않는다(#202 봐 하위 토픽 D1·D2).
  - **묶음 없음(D1)**: 방 패널은 개체마다 `공격`이나 `대화` 버튼과 `instanceId`를 달아 묶으면 개체 지목이 사라진다. 봐 방 결과도 같은 규칙으로 개체마다 한 줄이라 같은 방이 두 모양으로 보이지 않는다.
  - **이름 표시(D2)**: 방 목록은 `name`을 쓰고, 원본 묘사 문장(예: "억세보이는 노동자가 서있습니다.")은 `봐 <몬스터>`가 보인다. 묘사는 `CreatureInstance`의 선택 필드 `description`이 싣는다 — 템플릿 스폰(`creatures.json`)과 방에 박힌 몬스터(`rooms.json` `monsters[]`) 모두 `creatureFactory`가 인스턴스 생성 시점에 옮기고, 소스에 없으면 `''`다. `world:room`은 묘사를 싣지 않는다.
  - 인자 없는 봐와 출구 엿보기의 방 결과(`info:result{action:'look', kind:'room'}`)는 `world:room`과 같은 공용 `RoomView`(`protocol/roomView.ts`의 `roomViewShape`)를 같은 `projectRoomView`로 만든다. 기준은 [`info-commands.md`](info-commands.md) §봐다.
- **`items`는 줍기·버리기로 바뀐다** — 금화(MONEY, type 10)와 일반 아이템은 `item:get`으로 주울 수 있고(클라이언트는 사물 행 `주워` 버튼이 `instanceId`로 보낸다. `모두`는 `all` 지목), 소지품 아이템은 `item:drop`(소지품 패널 미착용 행 `버려` 버튼은 `objectId`로 보낸다)·`item:dropGold`·`모두` 버리기로 방 바닥에 놓는다(#224). 줍기·버리기에 성공하면 `world:room`이 다시 온다. 방 바닥 목록이 바뀌는 명령에서만 보낸다 — 제물 방(RDUMPR)에서는 버린 아이템이 바닥에 남지 않아 보내지 않고, 바닥 컨테이너에 넣기·꺼내기는 컨테이너 내용물만 바뀌고 `world:room.items`(최상위 `{instanceId, name}`)는 그대로라 보내지 않는다. 버린 아이템은 원본처럼 목록의 이름 순서 자리에 들어간다([name-matching.md](name-matching.md) §서수 기준 순서). 버린 아이템·금화의 `instanceId`는 `drop:<_id>`·`drop:<새 ObjectId>`다. 줍는 사람은 핸들러 반환의 `item:gotGold` → `character:stats`(금화) 또는 `item:got` → `inventory:added`(일반 아이템) 뒤에, 같은 방의 다른 점유자는 `item:observed` 뒤에 `sendToRoom`으로 받는다(줍는 사람이 투명(PINVIS)이면 은둔감지(PDINVI)가 없는 점유자는 `item:observed` 없이 `world:room`만 받는다, #259). 클라이언트는 `creatures`와 같이 아이템도 델타로 고치지 않고 줍기로 바뀐 방을 `world:room`으로 통째로 교체한다. 방 바닥은 비영속이라 버린 아이템·바닥 컨테이너 내용물은 서버를 재시작하면 사라진다(#196 D9). 계약은 [`protocol-events.md`](protocol-events.md), 판정 게이트는 [`items-equipment.md`](items-equipment.md) §줍기가 기준이다.
- **방 화면은 지금 방과 옆방의 이름까지만 싣는다** — 지역 한 장의 지도는 따로 청하는 `map:view`가 보낸다([`region-map.md`](region-map.md)).
- **텍스트 명령 파서 없음** — 이동 입력은 출구 버튼뿐이다. 파서는 E12·E13도 요구하는 공통 관심사라 소비자가 셋일 때 한 번에 설계한다.
- **방향 별칭 단축키 없음** — numpad·자모·대각선은 향후 사용자 커스텀 단축키 기능이 흡수한다.
- **모양은 이 문서가 정하지 않는다** — 색, 글자, 배치의 기준은 [`DESIGN.md`](../../DESIGN.md)다. `RoomPanel`의 `aria-label`과 `data-*` 속성은 접근성과 e2e의 계약이다.
- **검색은 변환을 바꾸지 않는다** — `검색`·`찾아`의 결과는 본인에게 한 번 보내는 `world:searched`뿐이라, 찾은 숨은 출구·아이템·사람·몬스터도 방 목록에는 계속 나오지 않는다. 방 흔적(`RoomNode.track`)도 `world:room`에 싣지 않는다([`thief-search-skills.md`](thief-search-skills.md)).
- **점유자 필터는 `PHIDDN`·`PINVIS`(+`PDINVI` 예외)까지** — `PDMINV`(DM 투명)는 켜는 명령이 없어 구현하지 않는다(DM 투명 명령 트랙 #533이 writer와 함께 넣는다). 광원·실명 게이트는 구현됐다(§광원·실명 게이트). 투명은 은둔법 시전(#229)이 세운다([`movement-rooms.md`](movement-rooms.md)).
- **은둔감지 획득·상실과 투명 만료는 다음 스냅샷에 반영된다** — 오라클은 방을 표시할 때마다 판정하므로 은둔감지술을 받는 즉시 투명 점유자·MINVIS 몬스터·OINVIS 아이템·XINVIS 출구가 보이고 투명이 만료되면 곧바로 목록에 돌아온다. 포트는 이 전이에 델타를 보내지 않아 받은 사람의 다음 `world:room`부터 반영된다(은신 만료와 같다). 만료 통지는 후속이다.
- **거절의 자리와 수명은 세션 진입 계층이 정한다** — 출구 버튼이 잠긴 문 거부(`rule_rejected`)를 일상 이벤트로 만든다. 거부는 로그에 `알림` 줄로 남고, 넓은 화면에서 지도를 열어 두었으면 지도 위의 안내로도 보인다. 이 안내는 이후 이동 성공(`world:room`)이나 `닫기`가 지운다. 표시 규칙과 수명 분류·해제 이벤트 집합·교체 규칙은 [`session-entry.md`](session-entry.md) §에러 표면화가 기준이다.
- **로그 누적 비용 (해소)** — `world:room`은 세션당 1건에서 **이동 횟수 비례**로, 페이로드도 방 전체 스냅샷으로 커졌다. 이제 `WsClient`가 이벤트 기록을 최근 `EVENT_LOG_LIMIT`(현재 200)건으로 상한하고, `GameLog`는 `seq` 키로 메모한 줄과 띠를 다시 계산하지 않아 비용이 일정하다(가상화·디바운스 없음). 기준은 [`transport-shell.md`](transport-shell.md)다.

## 관련 문서

- 선행: [`live-world-foundation.md`](live-world-foundation.md)(라이브 상태원·`tryMove` 연결) · [`movement-rooms.md`](movement-rooms.md)(월드 그래프·문 상태머신·가시성 필터) · [`transport-protocol.md`](transport-protocol.md)(와이어 계약·버전 협상)
- 지목 경로: [`name-matching.md`](name-matching.md)(표시와 다른 가시성 게이트 — 위 대조표)
- 클라이언트 선례: [`transport-shell.md`](transport-shell.md)(E9) · [`session-entry.md`](session-entry.md)(E10)
- 지도: [`region-map.md`](region-map.md)(인접 지도, 지역 지도, 탐험 기록)
- 이슈: **#60**(E11 본 계층) · **#116**(이동 방송·점유자 델타) · **#186**(방 관찰자 통지) · **#120**(아이템 라이브화) · **#61**(E12 스탯·전투·인벤 패널)

## Decisions

| Decision | Rationale |
|---|---|
| PDMINV: 방 표시 게이트에 넣지 않는다. DM 투명 명령을 여는 토픽(#533 트랙)이 writer와 모든 PDMINV 판정을 함께 넣는다. | writer가 없어 도달 불가이고 테스트는 픽스처로만 가능하다. PDMINV는 방 목록(`room.c:639,659`)만이 아니라 presence(`room.c:37` 방송 억제와 목록), 지목(`creature.c:40-43`은 대상 `class >= CARETAKER` 기준으로 관찰자와 무관), 누구(`SUB_DM` 예외) 등 규칙이 서로 달라 목록 하나만 넣으면 presence가 이름을 흘리는 반쪽 구현이 된다. #229가 PINVIS 필터를 writer(은둔법)와 함께 넣은 선례를 따른다 |
| 광원 게이트 포함: 실명과 어둠을 함께 넣는다 | 판정 입력(방 비트 188+186방, 게임 시각, PLIGHT, 착용 OLIGHT, 종족·직업)이 모두 라이브다. 실명만 넣으면 같은 분기(`room.c:521-546`)를 반으로 자르고, 방 뷰 변환기 입력과 와이어를 두 번 바꾼다 |
| 연료 감소: 넣지 않는다. 별도 이슈로 남긴다 | `update_users` 주기 작업(`player.c:747-757`)과 착용 아이템 영속·통지("꺼졌습니다" 본인·방)를 건드리는 다른 서브시스템이다. 판정은 `shotscur > 0`을 그대로 보므로 연료 감소가 들어오면 추가 작업 없이 맞물린다. 그때까지 횃불은 꺼지지 않는다(원본보다 빛이 쉽다 — 과다 노출이 아니라 과소 차단이며 허용한다) |
| 재전송 시점: 시야가 바뀌어도 `world:room`을 따로 밀지 않는다 | 원본 `display_rom`은 진입·봐·엿보기·천리안에서만 불린다. 빛의 출처가 여럿(본인·다른 사람 입·퇴장·주문 만료·시각)이라 밀기 시점을 정하면 트리거가 넓게 퍼진다. 이미 본 내용은 다시 숨길 수 없으므로 정보 노출 차이도 없다. |
| 와이어 형태: `roomViewShape`에 선택 필드 `obscured`를 더하고 가려지면 내용 필드를 비운다. `world:room` 안에 판별 유니온을 두거나 새 이벤트를 만들지 않는다 | `world:room`은 `type` 판별 유니온의 한 변형이라 중첩 유니온이 스키마·클라이언트 상태(`RoomState`)를 크게 흔든다. 새 이벤트는 presence 방 일치 판정이 쓰는 방 상태를 따로 관리해야 한다. 선택 필드라 기존 테스트 픽스처 50여 파일을 고치지 않는다. 내용이 빈다는 불변식은 생성 함수 하나와 property 테스트로 지킨다 |
| 프로토콜: 42 → 43 | 선택 필드지만 v42 클라이언트가 가려진 뷰를 빈 방으로 그리므로 버전 불일치로 막는다. develop 현재 값 +1 |
| 입력 묶음과 조립: `RoomViewSources` 하나로 받고 deps 타입이 이를 확장한다. 리졸버는 `ws/roomViewSources.ts`가 1회 만든다 | 위치 인자를 둘 더 늘리면 12개 호출부가 또 바뀌고 다음 관찰자 의존 판정(PDMINV)도 같은 일을 반복한다. 조립을 옮겨 `liveWorldWiring.ts`가 상한(800)에 닿지 않는다 |
| 판정 순서: 실명 → 밝은 방 → 관찰자의 빛 → 관찰자의 종족·직업 → 다른 점유자의 빛 → 어둠 순으로 본다(#317에서 종족·직업을 앞으로 옮김) | 결과가 원본과 같고(실명이면 빛과 무관하게 숨김, 종족·직업과 점유자 빛은 둘 다 "보인다"), 밝은 방·실명과 어둠을 보는 관찰자에게서 점유자 빛 계산을 건너뛴다 |
| 시야 특성 리졸버에 P-flag를 인자로 넘긴다(#317) | 방 뷰 변환기가 이미 캐릭터별 P-flag를 기억한다. 전송을 넘겨 기억하면 만료된 은신과 투명이 남는다 |
| 구하지 않은 값의 오류는 그 관찰자에게 나지 않는다(#317) | 결과에 쓰이지 않는 값 때문에 방을 못 보는 일이 없다. 관찰자 본인의 P-flag 합성이 던지면 그 관찰자 호출은 던진다 |
| 가려진 뷰의 내용이 비었는지 스키마로 검사하지 않는다 | 서버 생성 함수(`obscuredView`)가 보장한다. 스키마에 넣으면 와이어가 바뀐다 |
| 빛의 출처: 다른 점유자의 빛은 은신·투명 여부와 무관하게 센다. 몬스터 빛은 세지 않는다 | `room.c:524-531`이 `first_ply` 전체를 거르지 않고 본다. 몬스터 목록은 보지 않는다 |
| 문구: 원문 그대로: "당신은 눈이 멀어 아무것도 볼 수 없습니다."(실명일 때만, 첫 줄), "너무 어두워서 볼 수가 없습니다."(늘). 문구는 클라이언트가 갖는다 | `room.c:542,544`. 방 표시 문구(`이름 없는 곳`·`[ 출구 : 없음  ]`)를 클라이언트가 갖는 기존 구조를 따른다 |
| `roomId`: 가려진 뷰에도 싣는다 | 클라이언트의 presence 방 일치·알림 유지가 쓴다. 원본 화면에 나오지 않지만 이동한 본인은 이미 아는 값이라 새 정보가 아니다 |
| 숨은 출구 방향(`moved-out.direction`): as-shipped 유지 | 원본 `move()`도 출구 이름을 찍으므로 원본 동작이다. 가리는 것은 원본 변경이라 하지 않는다 |
| 시설의 와이어: 명령이나 방 플래그가 아니라 시설의 종류(`services`)를 싣는다(#559) | 한 시설에 명령이 여럿이고, 어느 명령을 버튼으로 둘지는 화면의 일이다. 플래그 전체를 보내면 함정이나 결계처럼 알리지 않을 것까지 드러난다 |
| `services`: 선택이 아니라 필수 필드이고, 없으면 빈 배열이다(#559) | `trainingClass`와 같다. 가려진 방이 비었다는 규칙을 `obscuredView` 하나가 지킨다 |
| 게시판의 시설: `게시판` 명령의 판정(`resolveBoard`)을 그대로 쓴다(#559) | 규칙을 따로 만들면 버튼은 있는데 거부되는 방이 생긴다. 물건의 `special`로 판정하면 방 3339가 빠진다 |
| 방의 물건 목록에서 빠지는 게시판(`OSCENE`): 시설의 종류만 알린다(#559) | `OSCENE`은 배경으로 그린 물건이라는 뜻이지 비밀이 아니다. 방 1002, 1007, 1075의 설명에도 게시판이 있다고 적혀 있고, 명령을 치면 누구나 쓴다 |
| 가려진 방의 시설: 싣지 않는다(#559) | 방을 보지 못하는 사람에게 상점이라고 알리지 않는다. 명령을 글로 치면 그대로 된다 |
