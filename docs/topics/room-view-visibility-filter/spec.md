# 방 표시 광원·실명 게이트 Spec

**Status**: Draft
**Date**: 2026-12-20
**Author**: mario
**Issue**: #129

> **Scope**: 방 표시(`world:room`, 봐 `info:result{kind:'room'}`)에 원본 `display_rom`의 광원·실명 게이트(`room.c:520-547`)를 넣는다. 어두운 방(RDARKR, 밤의 RDARKN)에서 빛이 없거나 관찰자가 실명(PBLIND)이면 방 이름·설명·출구·내용물을 모두 숨기고 원문 문구만 보인다. 광원 판정(`has_light`: 착용 OLIGHT 물건·발광 PLIGHT, 같은 방 다른 사람의 빛, 엘프·드워프·CARETAKER 이상 예외), 투영기 입력 확장, 와이어 필드(`PROTOCOL_VERSION` 42 → 43), 웹 클라이언트 표시를 다룬다. 점유자 은신·투명 필터(PHIDDN·PINVIS·PDINVI)는 #247·#229가 이미 넣었다. DM 투명(PDMINV)은 켜는 명령이 생길 때 함께 넣도록 이 토픽에서 뺀다(D1).

## 1. Overview

### 1.1 Background

**이슈 #129의 범위가 줄었다.** 이슈 본문(PR #128 시점)은 두 게이트 — (1) 점유자 은신·투명·DM 투명 필터, (2) 광원·실명 게이트 — 가 모두 "도달 불가"라고 적었다. 그 뒤 상황:

- (1) 중 PHIDDN·PINVIS(+PDINVI 예외)는 완료됐다. `world/occupantVisibility.ts:37-48` `isHiddenFrom`을 투영기(`world/roomView.ts:183-191`)와 presence(`world/presence.ts:114-139`)가 쓴다(#247, #229/PR #258). 그래서 `world:room`은 이미 수신자별 페이로드다. 방 단위 전송은 `createRoomViewProjector`(`world/roomView.ts:170-203`)를 전송마다 1회 만들어 관찰자 무관 결과를 재사용한다. 이슈의 "fan-out 캐시를 포기할 것인가" 질문은 이 구조로 이미 답이 나왔다.
- (1) 중 PDMINV는 영속 필드 `dmInvisible`이 생겼고(#204, `character/personalityFlags.ts:77`) 켜는 명령이 없다(`world/occupantVisibility.ts:12`).
- (2)는 손대지 않았다. `world/roomView.ts:36-41` docstring이 그 차이를 적고 있다. 실명은 라이브라 **실명 플레이어가 지금 방 이름·설명·출구·점유자·물건·몬스터를 그대로 본다**.

**원본 방 표시 게이트** (`legacy/muhan/src/room.c`, EUC-KR, `display_rom` :503-734):

| 순서 | 조건 | 결과 | 출처 |
|---|---|---|---|
| 1 | `t = Time % 24` | 게임 시각 | room.c:520 |
| 2 | `PBLIND` 또는 `RDARKR` 또는 (`RDARKN`이고 `t<6 \|\| t>20`) | 아래 빛 판정으로 | room.c:521-522 |
| 2a | 관찰자 `has_light` | `light = 1` | room.c:523, 537-538 |
| 2b | 아니면 방의 플레이어 목록(`first_ply`) 중 한 명이라도 `has_light` | `light = 1` | room.c:524-531 |
| 2c | 아니면 관찰자가 ELF·DWARF이거나 `class >= CARETAKER` | `light = 1` | room.c:532-535 |
| 3 | `!light \|\| PBLIND` | 실명이면 "당신은 눈이 멀어 아무것도 볼 수 없습니다." 다음 줄에 "너무 어두워서 볼 수가 없습니다."를 찍고 return | room.c:540-546 |
| 4 | 그 밖 | 이름(:551-555)·설명(:557-561)·출구(:563-631)·점유자(:635-667)·몬스터(:669-700)·바닥 물건(:704-710)·교전 줄(:712-724) | room.c |

원본 메모:
- 실명은 방이 밝아도 숨긴다. 2단계 진입 조건에 `PBLIND`가 있고 3단계가 `PBLIND`를 다시 보므로 빛과 무관하게 3단계에서 끝난다. 실명이면 두 줄, 어둠이면 둘째 줄만 나온다(이슈 본문은 둘째 줄만 적었다).
- `has_light`(`player.c:1404-1430`): 착용 칸(`ready[0..MAXWEAR)`) 중 `OLIGHT`(bit 11, `mtype.h:487`) 물건이 있고 그 물건이 `LIGHTSOURCE`(type 12, `mtype.h:130`)가 아니거나 `shotscur > 0`이면 빛, 또는 `PLIGHT`(bit 17, `mtype.h:362`)면 빛. 몬스터는 보지 않는다.
- 2b의 목록은 은신·투명·DM 투명 플레이어를 거르지 않는다. 숨은 사람의 횃불도 방을 밝힌다.
- 2c 상수: `DWARF 1`·`ELF 2`(`mtype.h:108-109`), `CARETAKER 10`(`mtype.h:103`).
- `Time`은 150 실초마다 1 오른다(`update.c:55-56`, `update_time` :710-723). 아침 방송은 6시, 밤 방송은 20시인데 RDARKN 어둠은 21시~5시다(`t<6 || t>20`).
- 방 표시는 끌어오기 방식이다. `display_rom`은 방 진입(`room.c:46` `add_ply_rom`), 인자 없는 봐(`command2.c:47-50`), 출구 엿보기(`command2.c:84`), 천리안(`magic7.c:385`)에서만 불린다. 실명이 되거나 빛이 바뀌어도 방을 다시 그리지 않는다.
- 연료 감소: `update_users`가 20초마다 착용 `LIGHTSOURCE`의 `shotscur`를 줄이고 0이 되면 "당신의 %S%j 꺼졌습니다."를 알린다(`player.c:747-757`).

**비트별 현재 도달 가능성** (develop `8455cfd9`):

| 비트·입력 | 파생 경로 | 켜지는가 | 근거 |
|---|---|---|---|
| PBLIND(42) | `statusEffects.blind` → `projectStatusFlags` → `composeCharacterFlags` | **예** | 몬스터 특수공격 실명 `ws/statusGrant.ts:55-57`(#189), 해제 개안술(#228). 사람 대상 실명 시전은 #310이 연다 |
| PLIGHT(17) | `buffs`(SLIGHT) → `projectBuffFlags` | **예** | 발광 `magic/buffSpells.ts:131-143`, `magic/buffEffects.ts:198`, 시전 경로 `ws/handlers/cast.ts:108` |
| 착용 OLIGHT 물건 | `LiveCharacter.inventory`의 `equipped === true` 물건 `flags`·`type`·`shotscur` | **예** | 월드 데이터 OLIGHT 9종(횃불·랜턴·불꽃 반지 등, LIGHTSOURCE 4종), 쥐어 `ws/handlers/hold.ts:13`·`itemUse.ts:179` |
| RDARKR(8) | `RoomNode.flags`(8바이트) | **예(데이터)** | `data/world/rooms.json` 188방(예: 133 서쪽 처마끝, 149 우물 밑). 판정 코드 0건 |
| RDARKN(9) | `RoomNode.flags` + `gameTime.currentHour` | **예(데이터)** | 186방(예: 226~231 훈련장 미로). 둘 다 켜진 방 0. 시각 seam `world/gameTime.ts:55`, 배선 `ws/liveWorldWiring.ts:201-202,564` |
| 종족·직업 예외 | `Character.race`·`class` | **예** | 상수 `items/flags.ts:53-55`(DWARF·ELF), `combat/constants.ts:54`(CARETAKER) |
| LIGHTSOURCE 연료 감소 | — | **아니오** | 미이식(`꺼졌습니다` grep 0건). `shotscur`가 줄지 않는다 |
| PHIDDN(1)·PINVIS(2)·PDINVI(21) | `hidden`·`buffs` | 예 — **필터 완료** | #247, #229/PR #258 |
| PDMINV(10) | `dmInvisible` → `personalityFlags.ts:77` | **아니오** | 켜는 명령 없음(DM 명령 트랙 #206) |

비트 순서는 RBANK(39)가 은행 2방, RSHOPP(0)이 상점 17방으로 나오는 것으로 `hasFlag`(`world/door.ts:80-83`) 해석과 맞는지 확인했다.

**광원 서브시스템은 "없다"가 아니다.** 이슈가 적은 "`RDARK`·`has_light` 전수 grep 0건"은 판정 코드에 대해서만 참이다. 판정에 필요한 입력(방 비트·게임 시각·PLIGHT·착용 물건·종족·직업)은 모두 라이브에 있다. 빠진 것은 판정 함수와 투영기 입력, 그리고 연료 감소다.

**현재 포트의 방 뷰 생산자** — 모두 `createRoomViewProjector` 또는 `projectRoomView`를 거친다(`grep -rn projectRoomView packages/server/src`):

| 경로 | 파일 |
|---|---|
| 진입·재연결 | `ws/liveWorldBinding.ts:48` |
| 이동·도망 | `ws/handlers/move.ts:257`, `ws/handlers/flee.ts:159` |
| 봐(인자 없음·출구 엿보기) | `ws/handlers/infoLook.ts:88-96` |
| 처치·주문 처치 | `ws/handlers/attack.ts:421`, `ws/handlers/executeOffensiveSpell.ts:242` |
| 줍기·버리기 관찰 | `ws/handlers/itemObservers.ts:73,90` |
| 관찰자 2b·라운드·방 변화·사망 드롭·부활 | `ws/observerBroadcast.ts:183`, `ws/combatRoundNotifier.ts:153`, `ws/roomChangedNotifier.ts:47`, `ws/deathDropNotice.ts:56`, `ws/revivalNotice.ts:55` |

투영기 한 곳에 게이트를 넣으면 모든 생산자가 함께 바뀐다. 다만 투영기 입력이 늘어 12개 호출부와 그 deps 타입이 바뀐다(§3.3).

**클라이언트**: 방 패널 `client/src/components/RoomPanel.tsx`, 봐 로그 `components/describeLookEvent.ts:26-46`, `world:room` 로그 줄 `components/describeEvent.ts:219-221`(`이름 (#id)`), 방 상태 `transport/wsClient.ts:88-90,467-476`. 와이어 모양은 `shared/src/protocol/roomView.ts`의 `roomViewShape` 하나를 `world:room`과 봐 결과가 같이 쓴다.

### 1.2 Purpose

- 실명 관찰자와 빛 없는 어두운 방의 관찰자에게 방 내용을 보내지 않는다(서버에서 거른다). 클라이언트는 원문 문구를 보인다.
- 광원 판정을 원본 `has_light`·`display_rom` 순서 그대로 옮기고, 모든 방 뷰 생산자가 같은 판정을 쓰게 한다.
- 투영기 입력을 한 묶음으로 바꿔 다음 관찰자 의존 판정(PDMINV 등)이 호출부를 다시 흔들지 않게 한다.

### 1.3 결합 근거 (Mergeable Unit Check)

목표는 넷(G1~G4)이지만 따로 배포할 수 있는 것은 없다. G1(판정)은 G2(투영기 입력) 없이는 호출되지 않고, G2가 내용을 비운 뷰를 보내면 G3(와이어·클라이언트) 없이는 클라이언트가 "이름 없는 곳 / 설명이 없다. / 나갈 곳이 없다."를 그린다. 실명 게이트만 먼저 떼는 분할도 검토했으나 택하지 않는다(D2): 실명과 어둠은 같은 분기(`room.c:521-546`)와 같은 와이어 표지를 쓰고, 추가 입력은 방 비트·시각·종족·착용 물건뿐이라 나누면 투영기 입력과 와이어를 두 번 바꾼다.

| Criterion | 판정 |
|---|---|
| Independently deployable | 예 — 방 표시만 바뀌고 명령·저장 경로는 그대로다 |
| Independently revertible | 예 — 되돌리면 지금처럼 모든 관찰자가 방 내용을 받는다 |
| Independent of other PRs | 예 — 선행 없음. #310과 겹치는 파일은 §3.7 |
| Coupling Rationale | 위 문단 |

## 2. Goals

1. **G1 시야 판정.** 순수 모듈 `world/roomSight.ts`가 방 비트(RDARKR·RDARKN)·게임 시각·관찰자 P-flag·관찰자 종족/직업·관찰자와 방 점유자의 빛 여부로 `'clear' | 'dark' | 'blind'`를 정한다. 판정 순서와 경계(시각 5·6·20·21, LIGHTSOURCE `shotscur` 0/1, 실명+밝은 방)는 `room.c:520-547`·`player.c:1404-1430`과 같다.
2. **G2 투영기 게이트.** `createRoomViewProjector`·`projectRoomView`가 입력 묶음 `RoomViewSources`(이름·flags·시야 특성·시각)를 받는다. `clear`가 아니면 점유자 이름을 해석하지 않고 내용이 빈 가려진 뷰를 낸다. 12개 생산자 모두 같은 묶음을 쓴다.
3. **G3 와이어와 클라이언트.** `roomViewShape`에 선택 필드 `obscured: 'dark' | 'blind'`를 더하고 `PROTOCOL_VERSION`을 43으로 올린다. 방 패널·봐 로그·`world:room` 로그 줄은 `obscured`가 있으면 원문 문구만 그리고, 방 알림(`notices`)은 계속 보인다.
4. **G4 테스트와 문서.** 판정 경계 단위 테스트, 투영기 property 테스트(가려진 뷰는 내용이 비고, `clear`는 기존 투영과 같다), 실제 월드 데이터 통합 테스트, 클라이언트 표시 테스트를 더한다. `world-view.md`·`movement-rooms.md`·`info-commands.md`·`transport-protocol.md`와 `roomView.ts` docstring을 고친다.

## 3. Architecture

### 3.1 구성 요소

```
LiveCharacterRegistry ─┐
gameTime.currentHour ──┼─▶ createRoomViewSources (ws/roomViewSources.ts, wiring 1회)
                       │     resolveCharacterName · resolveActorFlags · resolveSightTraits · currentHour
                       ▼
12 생산자 ──▶ createRoomViewProjector(room, sources) (world/roomView.ts)
                 │ 관찰자마다: judgeSight (world/roomSight.ts)
                 ├─ 'clear' ─▶ 기존 투영(점유자 isHiddenFrom·투명 개체·이름 순서)
                 └─ 'dark' | 'blind' ─▶ obscuredView(roomId, obscured)
                       ▼
            world:room / info:result{kind:'room'} { ..., obscured? }
                       ▼
client  RoomPanel · describeLookEvent · describeEvent ─▶ 원문 문구
```

| 파일 | 패키지 | 변경 |
|---|---|---|
| `world/roomFlags.ts` | server | `RDARKR = 8`, `RDARKN = 9` 상수 추가(mtype.h:309-310) |
| `world/hexFlags.ts` | server | `OLIGHT = 11` 오브젝트 비트 추가(지금 없다) |
| `world/roomSight.ts` (신규) | server | `isRoomDark`·`hasLight`·`judgeSight`·`SightTraits` |
| `world/roomView.ts` | server | `RoomViewSources` 입력, 게이트, 가려진 뷰 캐시, docstring의 "두 게이트" 절 정리 |
| `ws/roomViewSources.ts` (신규) | server | 라이브 레지스트리·시계·시각으로 네 리졸버를 1회 만든다 |
| `ws/liveWorldWiring.ts` | server | 인라인 `resolveCharacterName`·`resolveActorFlags`(:396-404)를 위 모듈로 옮기고 deps에 묶음을 싣는다. 줄 수는 늘지 않는다(D7) |
| 12개 생산자와 그 deps 타입 | server | 호출을 `(room, deps)`로, deps 타입이 `RoomViewSources`를 확장 |
| `protocol/roomView.ts`·`protocol/version.ts` | shared | `obscured` 선택 필드, 42 → 43 |
| `RoomPanel.tsx`·`describeLookEvent.ts`·`describeEvent.ts`·`EventLog.tsx` | client | 가려진 뷰 표시, `world:room` 여러 줄 표시 |

### 3.2 시야 판정 (G1, `world/roomSight.ts`)

```ts
export type Sight = 'clear' | 'dark' | 'blind'
export interface SightTraits { readonly race: number; readonly charClass: number; readonly hasLight: boolean }
export function isRoomDark(roomFlags: readonly number[], hour: number): boolean   // RDARKR || (RDARKN && (hour < 6 || hour > 20))
export function hasLight(flags: string, equipped: readonly LightCandidate[]): boolean // player.c:1404-1430
export function judgeSight(input: {
  observerFlags: string; observer: SightTraits; roomDark: boolean; anyOccupantLit: () => boolean
}): Sight
```

`judgeSight` 순서(첫 일치에서 멈춘다):

1. `PBLIND` → `'blind'`.
2. `!roomDark` → `'clear'`.
3. `observer.hasLight` → `'clear'`.
4. `anyOccupantLit()` → `'clear'`.
5. `race ∈ {DWARF, ELF}` 또는 `charClass >= CARETAKER` → `'clear'`.
6. `'dark'`.

원본은 빛을 먼저 구하고 마지막에 `PBLIND`를 보지만, 실명이면 빛과 무관하게 같은 결과이므로 실명을 먼저 본다. 결과 집합과 문구는 같다. `anyOccupantLit`은 함수로 받아 어두운 방에서 관찰자 자신에게 빛이 없을 때만 계산한다.

`hasLight`의 후보는 착용(`equipped === true`) 물건의 `{ flags, type, shotscur }`다. 판정은 OLIGHT이고 (`type !== LIGHTSOURCE` 또는 `shotscur > 0`)인 물건이 하나라도 있거나 P-flag에 PLIGHT가 있으면 참이다. 칸 번호 순서는 결과에 영향이 없다(원본 반환값의 칸 번호는 연료 감소만 쓴다).

### 3.3 투영기 입력과 게이트 (G2)

**입력 묶음.** 지금 투영기는 `(room, resolveCharacterName, resolveActorFlags)` 위치 인자를 받는다(`roomView.ts:170-174`). 이를 하나로 바꾼다.

```ts
export interface RoomViewSources {
  readonly resolveCharacterName: (characterId: string) => string | undefined
  readonly resolveActorFlags: ResolveActorFlags
  readonly resolveSightTraits: (characterId: string) => SightTraits  // 미등록이면 { race: 0, charClass: 0, hasLight: false }
  readonly currentHour: () => number
}
createRoomViewProjector(room: RoomNode, sources: RoomViewSources): RoomViewProjector
projectRoomView(room: RoomNode, sources: RoomViewSources, observerId: string): RoomView
```

생산자 deps 타입이 `RoomViewSources`를 확장하므로 호출부는 `createRoomViewProjector(room, deps)`가 된다. 선택 인자로 두지 않는다 — 새 생산자가 시야 입력을 빠뜨리면 타입 단계에서 드러난다(기존 `OccupantVisibility` 주석 `roomView.ts:105-108`과 같은 이유).

**투영기 안의 순서**(관찰자마다):

1. 관찰자 flags(`flagsOf(observerId)`, 메모)와 방 어둠(`isRoomDark`, 투영기당 1회 — `currentHour`를 전송 시작에 1회 읽는다)으로 `judgeSight`.
2. `'dark'`·`'blind'` → 가려진 뷰를 돌려준다. 투영기당 종류별 한 벌을 캐시한다. 점유자 flags·이름을 읽지 않는다.
3. `'clear'` → 지금 코드 그대로(`roomView.ts:180-201`): 점유자 `isHiddenFrom`, 투명 개체, 이름 순서, 감지 유무별 base 캐시.

**가려진 뷰**: `{ roomId, name: '', longDesc: '', exits: [], occupants: [], items: [], creatures: [], obscured }`. `roomId`는 남긴다 — 클라이언트가 `world:presence`의 방 일치 판정(`wsClient.ts:477-479`)과 같은 방 알림 유지(`wsClient.ts:472-473`)에 쓰고, 원본 화면에 찍히는 값이 아니다.

**메모 범위.** `anyOccupantLit`은 관찰자와 무관하므로 투영기당 1회 계산한다(어두운 방에서 누군가 필요로 할 때만). 점유자 시야 특성은 `memoize`(`roomView.ts:144-154`)로 캐릭터당 1회 읽는다.

**비용.** 지금은 투명 개체가 없는 방에서 관찰자 flags를 읽지 않는다(`roomView.ts:162-163`). 실명 판정 때문에 이제 관찰자마다 flags를 한 번 읽는다. 관찰자 flags 합성은 같은 투영기 안에서 점유자 판정과 메모를 공유하므로 전송당 합성 횟수는 많아야 점유자 수다. 판정이 던지면 그 관찰자 호출만 던지는 격리 계약(`roomView.ts:164-166`, `ws/roomBroadcast.ts`)은 그대로다. 다만 던질 수 있는 범위가 "모든 관찰자의 flags 합성"으로 넓어지므로 docstring을 고친다.

**`ws/roomViewSources.ts`**: `createRoomViewSources({ liveRegistry, now, currentHour })`가 네 리졸버를 만든다. `resolveSightTraits`는 라이브 문서의 `race`·`class`, `composeCharacterFlags(character, now)`의 PLIGHT, 인벤의 착용 물건으로 `hasLight`를 계산한다. `resolveActorFlags`·`resolveCharacterName`은 `liveWorldWiring.ts:396-404`의 현재 정의를 그대로 옮긴다(단일 인스턴스 불변식 #3은 이 모듈이 1회 만들어 같은 참조를 나누는 것으로 유지).

### 3.4 와이어 계약 (프로토콜 v43)

```ts
export const roomViewShape = {
  roomId, name, longDesc, exits, occupants, items, creatures,           // 기존 그대로
  obscured: z.enum(['dark', 'blind']).optional(),                         // 신규
}
```

- `obscured`가 없으면 지금과 같다. 있으면 서버는 `name`·`longDesc`를 빈 문자열로, 배열 다섯 개를 빈 배열로 보낸다. 이 불변식은 서버의 가려진 뷰 생성 함수 하나가 만들고 property 테스트가 고정한다(스키마 refine은 쓰지 않는다, D5).
- `world:room`과 `info:result{action:'look', kind:'room'}` 둘 다 `roomViewShape`를 쓰므로 함께 바뀐다.
- `PROTOCOL_VERSION` 42 → 43(D6). 선택 필드라 v42 클라이언트가 파싱은 하지만 가려진 뷰를 "이름 없는 곳"으로 그리므로 버전을 올려 섞이지 않게 한다.

### 3.5 클라이언트

| 표시 | `obscured: 'blind'` | `obscured: 'dark'` |
|---|---|---|
| 방 패널(`RoomPanel.tsx`) | "당신은 눈이 멀어 아무것도 볼 수 없습니다." / "너무 어두워서 볼 수가 없습니다." 두 줄. 이름·설명·출구 버튼·사람·사물·몬스터 목록을 그리지 않는다. 알림(`notices`)은 그대로 그린다 | "너무 어두워서 볼 수가 없습니다." 한 줄, 나머지는 같다 |
| 봐 로그(`describeLookEvent.ts` `describeRoom`) | 두 줄을 `\n`으로 잇는다 | 한 줄 |
| `world:room` 로그(`describeEvent.ts:219-221`) | 같은 두 줄(지금의 `이름 (#id)` 대신) | 한 줄 |

- `world:room`을 `EventLog.tsx`의 `MULTILINE_EVENT_TYPES`에 더해 두 줄을 보존한다.
- 가려진 동안 도착한 `world:presence`는 지금처럼 `occupants` 상태를 고친다(알림 문장도 남긴다). 패널은 가려진 동안 사람 목록을 그리지 않고, 다음 `world:room`이 목록을 통째로 바꾼다. 원본도 어두운 방에서 "도착하였습니다" 방송(`room.c:37-40`)을 실명·어둠과 무관하게 찍는다.
- 방 상태 타입 `RoomState`(`wsClient.ts:88`)는 와이어에서 파생되므로 `obscured`가 자동으로 들어간다.

### 3.6 바꾸지 않는 것

- 방 뷰를 다시 보내는 시점. 실명 부여·해제, 발광 시전·만료, 횃불 쥐기·벗기, 빛을 든 사람의 입·퇴장, 21시·6시 경계에서 따로 `world:room`을 밀지 않는다(D4). 원본 `display_rom`이 끌어오기 방식이기 때문이다. 다음 이동·봐·방 변화 통지에서 새 판정이 적용된다.
- 관찰 통지(`combat:observed`·`item:observed`·`magic:observed`)와 presence 알림 문장. 원본 `broadcast_rom`은 어둠·실명을 보지 않는다.
- 지목 리졸버(`world/roomTargetResolvers.ts`). 원본 `find_crt`·`find_obj`는 어둠을 보지 않는다. 어두운 방에서도 이름으로 공격·줍기가 된다.
- 봐 ②의 실명 거부(`infoLook.ts:81`, `command2.c:54-61`)와 출구 엿보기. 엿보기는 대상 방의 어둠·대상 방 점유자의 빛으로 판정한다(원본 `display_rom(ply_ptr, new_rom)`과 같다). 실명이면 ②에서 먼저 거부된다.
- `world/occupantVisibility.ts`의 판정과 presence 전달 규칙.

### 3.7 병행 토픽과 겹치는 곳

| 토픽 | 겹치는 파일 | 처리 |
|---|---|---|
| #310 PvP 주문·디버프 사람 대상 | `ws/handlers/executeOffensiveSpell.ts`(투영 호출 1줄), `ws/handlers/combatHandlerDeps.ts`(deps 타입), 시전 deps 조립 | 이 토픽의 변경은 호출 인자와 타입 확장뿐이다. 나중 병합 쪽이 호출 한 줄을 맞춘다. #310이 사람 대상 실명을 열면 그 대상의 다음 방 뷰가 자동으로 가려진다(추가 작업 없음) |
| 그 밖 `PROTOCOL_VERSION`을 올리는 토픽 | `shared/src/protocol/version.ts` | 나중 병합 쪽이 +1로 맞춘다 |

`ws/liveWorldWiring.ts`(779줄, 상한 800)는 리졸버 정의를 `ws/roomViewSources.ts`로 옮기고 deps 조립에서 두 줄(`resolveCharacterName,`·`resolveActorFlags,`)을 묶음 하나로 바꾸므로 줄 수가 줄어든다.

### 3.8 테스트 전략

**server 단위**
- `roomSight.test.ts`: `isRoomDark` — RDARKR은 모든 시각, RDARKN은 21·23·0·5시 어둠, 6·12·20시 밝음, 비트 없음은 늘 밝음. `hasLight` — OLIGHT 갑옷(type 5) 착용, LIGHTSOURCE `shotscur` 0은 빛 없음·1은 빛, OLIGHT 미착용은 빛 없음, PLIGHT만으로 빛. `judgeSight` — 실명+밝은 방 `blind`, 실명+빛 `blind`, 어둠+본인 빛 `clear`, 어둠+다른 점유자 빛 `clear`(그 점유자가 은신·투명이어도), 어둠+ELF·DWARF·CARETAKER·DM `clear`, 어둠+HUMAN·빛 없음 `dark`, 밝은 방에서 `anyOccupantLit`을 부르지 않음.
- `roomView.test.ts` 추가: 가려진 뷰의 모양, 가려진 관찰자에 대해 `resolveCharacterName`·점유자 flags를 부르지 않음, 같은 전송에서 밝은 관찰자(엘프)와 어두운 관찰자(인간)가 다른 뷰를 받음, `anyOccupantLit`·방 어둠이 투영기당 1회 계산됨, 기존 은신·투명 테스트 회귀 없음.
- `roomView.property.test.ts`(신규, fast-check, `property-testing.md` 규약): 무작위 방·점유자·flags·시각에서 (a) `obscured`가 있으면 내용 필드가 모두 비었다, (b) `judgeSight`가 `clear`인 관찰자의 뷰는 시야 입력을 뺀 기존 투영과 같다, (c) 실명 관찰자는 항상 `blind`.
- 생산자 테스트: 12개 호출부의 기존 테스트가 새 입력 묶음으로 통과한다. 대표 경로(이동·봐·방 변화 통지) 각 1건에 실명 관찰자 케이스를 더한다.

**server 통합** (라이브 월드 묶음, 실제 `data/world`)
- 시각 0(부팅 직후)에 RDARKN 방(226)으로 이동한 인간 → `world:room.obscured === 'dark'`. 횃불을 쥐고 봐 → `clear`. 엘프 캐릭터 → `clear`.
- RDARKR 방(149)에서 같은 방의 다른 캐릭터가 횃불을 쥔 상태로 진입 → `clear`.
- 실명 부여(`grantBlind`) 뒤 인자 없는 봐 → `info:result.view.obscured === 'blind'`. 개안술 뒤 봐 → `clear`.
- 실명 관찰자가 있는 방에서 몬스터가 죽어 방 변화 통지 → 실명 관찰자만 가려진 뷰, 다른 관찰자는 기존 뷰.

**shared**
- `roomView` 스키마: `obscured` 생략·`'dark'`·`'blind'` 수락, 그 밖 값 거부. `PROTOCOL_VERSION === 43`.

**client**
- `RoomPanel.test.tsx`: 실명·어둠 문구, 출구 버튼·목록 없음, 알림은 보임.
- `describeLookEvent.test.ts`·`describeEvent.test.ts`: 원문 문구(공백·마침표 포함).
- `wsClient.test.ts`: 가려진 방 상태에서 `world:presence` 처리 후 다음 `world:room`이 목록을 교체.

**가드**: `wc -l < packages/server/src/ws/liveWorldWiring.ts` ≤ 779, `git diff --name-only -- legacy/muhan data/world packages/port` 빈 출력, `world/occupantVisibility.ts`·`world/presence.ts` diff 없음.

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| D1 PDMINV | 이 토픽에서 넣지 않는다. DM 투명 명령을 여는 토픽(#206 트랙)이 writer와 모든 PDMINV 판정을 함께 넣는다. 이슈 #129의 PDMINV 완료 조건은 그쪽으로 옮기자고 제안한다 | writer가 없어 도달 불가이고 테스트는 픽스처로만 가능하다. PDMINV는 방 목록(`room.c:639,659`)만이 아니라 presence(`room.c:37` 방송 억제와 목록), 지목(`creature.c:40-43`은 대상 `class >= CARETAKER` 기준으로 관찰자와 무관), 누구(`SUB_DM` 예외) 등 규칙이 서로 달라 목록 하나만 넣으면 presence가 이름을 흘리는 반쪽 구현이 된다. #229가 PINVIS 필터를 writer(은둔법)와 함께 넣은 선례를 따른다 |
| D2 광원 게이트 포함 | 실명과 어둠을 함께 넣는다 | 판정 입력(방 비트 188+186방, 게임 시각, PLIGHT, 착용 OLIGHT, 종족·직업)이 모두 라이브다. 실명만 넣으면 같은 분기(`room.c:521-546`)를 반으로 자르고, 투영기 입력과 와이어를 두 번 바꾼다 |
| D3 연료 감소 | 넣지 않는다. 별도 이슈로 남긴다 | `update_users` 주기 작업(`player.c:747-757`)과 착용 물건 영속·통지("꺼졌습니다" 본인·방)를 건드리는 다른 서브시스템이다. 판정은 `shotscur > 0`을 그대로 보므로 연료 감소가 들어오면 추가 작업 없이 맞물린다. 그때까지 횃불은 꺼지지 않는다(원본보다 빛이 쉽다 — 과다 노출이 아니라 과소 차단이며 허용한다) |
| D4 재전송 시점 | 시야가 바뀌어도 `world:room`을 따로 밀지 않는다 | 원본 `display_rom`은 진입·봐·엿보기·천리안에서만 불린다. 빛의 출처가 여럿(본인·다른 사람 입·퇴장·주문 만료·시각)이라 밀기 시점을 정하면 트리거가 넓게 퍼진다. 이미 본 내용은 다시 숨길 수 없으므로 정보 노출 차이도 없다. UX 개선은 OQ2 |
| D5 와이어 형태 | `roomViewShape`에 선택 필드 `obscured`를 더하고 가려지면 내용 필드를 비운다. `world:room` 안에 판별 유니온을 두거나 새 이벤트를 만들지 않는다 | `world:room`은 `type` 판별 유니온의 한 변형이라 중첩 유니온이 스키마·클라이언트 상태(`RoomState`)를 크게 흔든다. 새 이벤트는 presence 방 일치 판정이 쓰는 방 상태를 따로 관리해야 한다. 선택 필드라 기존 테스트 픽스처 50여 파일을 고치지 않는다. 내용이 빈다는 불변식은 생성 함수 하나와 property 테스트로 지킨다 |
| D6 프로토콜 | 42 → 43 | 선택 필드지만 v42 클라이언트가 가려진 뷰를 빈 방으로 그리므로 버전 불일치로 막는다. develop 현재 값 +1 |
| D7 입력 묶음과 조립 | `RoomViewSources` 하나로 받고 deps 타입이 이를 확장한다. 리졸버는 `ws/roomViewSources.ts`가 1회 만든다 | 위치 인자를 둘 더 늘리면 12개 호출부가 또 바뀌고 다음 관찰자 의존 판정(D1)도 같은 일을 반복한다. 조립을 옮겨 `liveWorldWiring.ts`가 상한(800)에 닿지 않는다 |
| D8 판정 순서 | 실명을 먼저 보고, 빛은 어두운 방에서만 본인 → 다른 점유자 → 종족·직업 순으로 본다 | 결과가 원본과 같고(실명이면 빛과 무관하게 숨김), 밝은 방·실명에서 점유자 빛 계산을 건너뛴다 |
| D9 빛의 출처 | 다른 점유자의 빛은 은신·투명 여부와 무관하게 센다. 몬스터 빛은 세지 않는다 | `room.c:524-531`이 `first_ply` 전체를 거르지 않고 본다. 몬스터 목록은 보지 않는다 |
| D10 문구 | 원문 그대로: "당신은 눈이 멀어 아무것도 볼 수 없습니다."(실명일 때만, 첫 줄), "너무 어두워서 볼 수가 없습니다."(늘). 문구는 클라이언트가 갖는다 | `room.c:542,544`. 방 표시 문구(`이름 없는 곳`·`[ 출구 : 없음  ]`)를 클라이언트가 갖는 기존 구조를 따른다 |
| D11 `roomId` | 가려진 뷰에도 싣는다 | 클라이언트의 presence 방 일치·알림 유지가 쓴다. 원본 화면에 나오지 않지만 이동한 본인은 이미 아는 값이라 새 정보가 아니다 |
| D12 숨은 출구 방향(`moved-out.direction`) | as-shipped 유지 | `movement-rooms.md:333`이 "#129와 함께 다룬다"고 남겼다. 원본 `move()`도 출구 이름을 찍으므로 원본 동작이다. 가리는 것은 원본 변경이라 하지 않는다 |
| D13 토픽 단위 | 한 토픽. 자를 자리 없음 | §1.3 |

## 5. Non-goals

- DM 투명(PDMINV)의 모든 판정(D1). DM 투명 명령 자체(#206).
- 광원 연료 감소와 "꺼졌습니다" 통지(D3).
- 6시·20시 아침·밤 방송(`update.c:719-722`, `gameTime.ts:5-7`이 이미 보류).
- 시야 변화 때 방 뷰 재전송(D4, OQ2).
- 어둠·실명에서의 지목·관찰 통지·presence 문장 변경(§3.6). 원본도 거르지 않는다.
- 몬스터 교전 줄(`room.c:712-724`), 몬스터 `(xN)` 묶음, 묘사 설정 플래그(PNORNM·PNOSDS·PNOLDS·PNOEXT·PDSCRP), PKNOWA 광채 표시 — 기존 비범위(`info-commands.md:310`).
- 천리안(`magic7.c:385`) — 미이식(`items/itemSpell.ts:5`). 이식되면 투영기를 거치므로 게이트가 자동으로 적용된다.
- 숨은 출구 방향 가림(D12).

## 6. Open Questions

이 스펙에서 정한 것:

- ~~OQ-A 방 단위 캐시 vs 수신자별~~ → **해소**: #229가 수신자별 투영기 + 전송당 캐시로 이미 정했다. 시야는 같은 투영기에 얹는다(§3.3).
- ~~OQ-B 광원 입력 조립 위치~~ → **해소**: `ws/roomViewSources.ts`(D7).
- ~~OQ-C PDMINV의 권한 개념~~ → **해소**: 이 토픽에서 빼고 DM 투명 명령과 함께(D1). 시야 특성에 `charClass`가 들어오므로 그 토픽은 같은 묶음을 재사용할 수 있다.
- ~~OQ-D 실명만 먼저~~ → **해소**: 함께(D2).

리뷰에서 확인할 것 (권장값 있음):

- **OQ1 이슈 완료 조건 이전**: #129의 "PDMINV 점유자 제외" 체크박스를 DM 투명 명령 이슈로 옮기고 #129를 이 토픽으로 닫는다(권장). 대안은 #129를 열어 두는 것이다.
- **OQ2 본인 시야 변화 때 방 뷰 재전송**: 실명 부여·개안술·발광 시전과 만료·빛 물건 쥐기와 벗기처럼 **본인 상태**가 바뀌는 경우만 본인에게 `world:room`(refresh)을 보내는 UX 개선. 원본에는 없다. 권장: 이 토픽에서는 하지 않고(D4), 필요하면 후속 이슈로 둔다.
- **OQ3 연료 감소 후속 이슈**: 등록할지. 권장: 등록한다(D3). 연료가 줄지 않는 동안 횃불 하나로 어둠 게이트가 영구히 풀린다.

## 7. Related Documents

- `docs/specs/world-view.md` — 갱신 대상(:121, :131-132, :142 "광원·실명 게이트는 적용되지 않는다(#129)")
- `docs/specs/movement-rooms.md` — 갱신 대상(§방 표시 가시성 필터 :297-298, :336)
- `docs/specs/info-commands.md` — 갱신 대상(:109 인자 없는 봐 "실명 검사 없음", :310 비범위의 #129 항목)
- `docs/specs/transport-protocol.md` — `world:room`·봐 결과 필드, 프로토콜 v43
- `docs/specs/character-flags.md` — PBLIND·PLIGHT 합성 경로
- `docs/specs/magic.md` — 발광(SLIGHT)·실명(SBLIND)·개안술
- `docs/specs/items-equipment.md` — 쥐기·착용
- `docs/specs/property-testing.md`
- 오라클: `legacy/muhan/src/room.c:15-60,495-734`, `player.c:747-757,1397-1430`, `update.c:40-70,704-723`, `command2.c:34-86`, `creature.c:29-60`, `mtype.h:103-109,130,309-310,355,362,387,487`
- 코드: `packages/server/src/world/roomView.ts`, `world/occupantVisibility.ts`, `world/presence.ts`, `world/roomFlags.ts`, `world/hexFlags.ts`, `world/gameTime.ts`, `world/door.ts`, `character/flags.ts`, `combat/statusEffects.ts`, `magic/buffSpells.ts`, `ws/liveWorldWiring.ts`, `ws/roomBroadcast.ts`, `ws/handlers/infoLook.ts`, `ws/statusGrant.ts`, `packages/shared/src/protocol/roomView.ts`, `packages/client/src/components/RoomPanel.tsx`, `components/describeLookEvent.ts`, `components/describeEvent.ts`, `transport/wsClient.ts`
- 이슈: #129(이 토픽), #247·#229(점유자 필터 선행), #189·#228(실명 부여·해제), #204(PDMINV 영속), #206(DM 명령), #310(병행)
