# 이름 서수 EUC-KR 정렬 Spec

**Status**: Draft
**Date**: 2026-12-20
**Author**: mario
**Issue**: #137

> **Scope**: 오라클이 `strcmp` 이름 정렬 삽입으로 유지하는 목록 다섯 개(방 플레이어·방 몬스터·소지품·방 바닥 아이템·컨테이너 내용물)를 포트에서 같은 순서로 유지한다. 순서 비교는 EUC-KR 바이트 `strcmp`와 같은 결과를 내는 비교 함수 하나가 맡는다. 이름 서수(`고블린 2`의 "2")와 방·소지품 목록의 표시 순서가 오라클과 같아진다. 와이어 스키마는 바뀌지 않는다.

## 1. Overview

### 1.1 Background

오라클은 이름으로 대상을 지목할 때 서수를 연결 리스트 순회로 정한다(`find_crt` creature.c:29-60, `find_obj` object.c). 그 리스트는 모두 `strcmp` 이름 정렬 삽입이다. 삽입은 "앞에서부터 훑어 `strcmp(기존, 새것) > 0`인 첫 원소 앞에 넣고, 없으면 끝에 붙인다"이고 정렬이 아니다. 동률은 나중에 들어온 것이 뒤에 온다. 방 파일에서 읽은 몬스터·아이템은 파일 순서 그대로 이어 붙이므로(`read_rom` files1.c:569-620) 처음 목록은 정렬되지 않았을 수 있고, 이후 삽입은 그 목록을 같은 방식으로 훑는다.

| # | 대상 | 오라클 삽입 | 2차 키 | 포트의 현재 순서 (develop) |
|---|---|---|---|---|
| 1 | 방 플레이어 | `add_ply_rom` room.c:21 (:58-72) | 없음 | `room.occupants`(`Set`) 삽입 = 도착 순서. 리졸버 `createRoomPlayerResolver`(world/roomTargetResolvers.ts:311), 표시 `createRoomViewProjector`(world/roomView.ts:182)가 Set을 그대로 순회 |
| 2 | 방 몬스터 | `add_crt_rom` room.c:220 (:246-261) | 없음 | `room.creatures` 배열. 초기 로드는 파일 순서(오라클과 같음), 런타임 추가는 `push` 4곳 — world/spawn.ts:187, world/randomSpawn.ts:123, world/invasion.ts:91, world/creatureDeath.ts:81 |
| 3 | 소지품 | `add_obj_crt` player.c:857-898 | `adjustment` 오름차순 | `_id` UTF-8 바이트 순(`compareIdBytes`). 저장소 `findByOwner` `sort({_id:1})`(repo/objectRepository.ts), 진입 시 `overlayPendingObjects`가 같은 기준으로 정렬(world/overlayPendingObjects.ts:53), 라이브 추가는 `insertById`(items/inventoryOrder.ts) — 줍기 ws/handlers/get.ts:153, 꺼내기 take.ts:188, 사기 shopTrade.ts:98, `모두` 줍기·꺼내기 itemHandlerCommon.ts:178 |
| 4 | 방 바닥 아이템 | `add_obj_rom` room.c:126 (:154-170) | `adjustment` 오름차순 | `room.items` 배열. 초기 로드는 파일 순서, 추가는 끝에 붙임 — 버리기 ws/handlers/carriedToFloor.ts:86(버리기·무장/쥐기 튕김·사용 튕김 공용), `모두` 버리기 dropAll.ts:79, `냥` 버리기 dropGold.ts:63, 몬스터 처치 드롭 ws/assembleDeathSeams.ts:285, 플레이어 사망 드롭 :463 |
| 5 | 컨테이너 내용물 | `add_obj_obj` object.c:45 (:67-84) | `adjustment` 오름차순 | `contains` 배열 끝에 붙임 — 소유 컨테이너 items/containerContents.ts:18(넣기 put.ts:189), `모두` 넣기 putAll.ts:68, 바닥 컨테이너 put.ts:156·putAll.ts:113 |

이슈는 1~3번만 들었으나, 4·5번은 같은 오라클 삽입 코드(이름 + `adjustment`)이고 기준 문서가 이미 이 이슈로 넘겨 두었다 — items-equipment.md:186·222·368·594("버린 아이템은 끝에 붙는다, 이름순 삽입은 #137"), world-view.md:137. 이 토픽이 끝나면 그 포인터가 갈 곳이 없어지므로 함께 다룬다.

**라이브 노출(2026-12 기준)** — 이슈 본문의 "방 쪽 dormant"는 만료됐다. 다섯 목록 모두 라이브 명령의 서수 지목에 쓰인다.

| 목록 | 리졸버 | 라이브 소비 명령 |
|---|---|---|
| 방 몬스터 | `resolveRoomCreature` | 공격(ws/handlers/attack.ts), 공격·디버프 주문(ws/castGates.ts·debuffCastGates.ts·castDebuff.ts), 봐(infoLook.ts), 정보 명령(infoCommand.ts), 상인(ws/merchantGates.ts) |
| 방 플레이어 | `createRoomPlayerResolver` | 공격, 버프·보조·디버프 주문(castBuff.ts·castSupport.ts·castDebuff.ts), 가르치기(teach.ts), 봐, 플레이어 지목 게이트(ws/playerTargetGates.ts) |
| 방 바닥 | `resolveRoomItem` | 줍기(items/get.ts), 바닥 컨테이너 지목(items/containerTarget.ts — 넣기·꺼내기), 사기(ws/shopGates.ts — 창고 방), 봐 |
| 소지품 | `resolveUnwornObject`·`resolveCarriedObject` | 버리기(items/drop.ts), 넣기·꺼내기(containerTarget.ts), 팔기·수리(shopGates.ts), 문 열쇠(ws/doorGates.ts), 정보 명령, 사용(itemUse.ts·itemUseCommon.ts), 연마(study.ts), 착용 계열(items/equip.ts), 봐 |
| 컨테이너 내용물 | `findContentIndex`(items/take.ts:138) | 꺼내기, 봐(컨테이너 내용물 목록 info/lookItem.ts:79) |

표시도 같은 배열을 따른다. 오라클 방 표시(`display_rom`)와 소지품 목록은 같은 연결 리스트를 순회하므로, 포트의 `world:room`(`items`·`creatures`·`occupants`), `inventory:snapshot.items`, `inventory:added.index`, 봐의 내용물 목록도 이 순서가 기준이다.

**현재 순서 차이의 실제 크기** — KS X 1001 한글 2,350자(B0A1~C8FE)는 Unicode Hangul Syllables 안에서 같은 상대 순서로 놓여 있다. 호환 자모(A4A1~A4FE ↔ U+3131~318E)도 같다. 그래서 ASCII·KS 한글·호환 자모로만 된 이름끼리는 JS 문자열 비교가 이미 `strcmp`와 같다. 달라지는 것은 한자(CA~FD 행, Unicode에서는 한글보다 앞), 전각 문자(A3 행, Unicode U+FFxx라 한글보다 뒤), 기호(A1·A2·A6·A8·A9 행), CP949 확장 한글이 섞인 경우다. `data/world`의 이름 3,387개 중 67개가 한글·ASCII 밖 문자를 담고(`永世第一劍`·`ＮＩＣＥ`·`♡` 등), 이 중 36개는 변환기 디코드 실패로 U+FFFD를 담는다. 이 이름들과 플레이어 이름(이름 금지 문자 말고는 제한이 없다, ws/fsm/sessionFsm.ts:318-334)이 비교 함수가 필요한 이유다. 그리고 1·2·4·5번은 비교 함수와 무관하게 "끝에 붙임"이라 이름이 한글뿐이어도 순서가 다르다.

**기존 EUC-KR 자원** — `packages/port`에 인코드 표는 없다. 변환기는 `new TextDecoder('euc-kr')`로 디코드만 한다(parseRoom.js:37, templates.js:29). Node 24(ICU 78.3)의 이 디코더는 WHATWG euc-kr(CP949)이 아니라 KS X 1001 영역(lead·trail 0xA1~0xFE)만 디코드한다 — 8,412칸, CP949 확장(0x8141~0xC652)은 디코드하지 않고, A2E6(€)·A2E7(®)도 없다. 브라우저의 같은 레이블은 WHATWG 표라 결과가 다르다. 오라클의 `kstbl.h`는 완성형 2,350자 → 조합형 변환표(조사 처리용)이고 정렬표가 아니다. Node `TextEncoder`·`Buffer`는 EUC-KR 인코딩을 지원하지 않는다.

### 1.2 Purpose

다섯 목록의 순서를 오라클 삽입 규칙과 EUC-KR `strcmp`로 맞춰 이름 서수와 목록 표시 순서의 알려진 차이를 없애고 #137을 닫는다.

### 1.3 Mergeable Unit Check

| Criterion | 판단 |
|---|---|
| Independently deployable | 예. 와이어 스키마·저장 문서 형태가 그대로이고, 배열 순서만 바뀐다 |
| Independently revertible | 예. 되돌리면 도착 순서·`_id` 순서로 돌아갈 뿐 저장 데이터는 손대지 않는다(소지품 순서는 진입 때마다 다시 계산한다) |
| Independent of other PRs | 예. 진행 중인 `movement-gate-climb-family`(#199)가 바꾸는 파일(ws/moveWiring.ts·world/tryMove.ts·ws/playerDeathNotice.ts·ws/handlers/move.ts·ws/healthPulseWiring.ts·ws/observerBroadcast.ts·server·shared의 worldGraph.ts·protocol/version.ts·transport-protocol.md)을 건드리지 않는다 |
| Coupling Rationale | 목표 1(비교 함수)은 소비자가 없으면 배포 가치가 없고, 목표 2·3(목록별 삽입)은 같은 비교 함수와 같은 삽입 도우미를 쓴다. 목록별로 나누면 같은 기준 문서 절(name-matching.md·items-equipment.md·live-world-foundation.md의 서수 차이)을 세 번 고치고, 도우미 API를 처음 PR에서 확정하지 못한 채 뒤 PR이 바꾸게 된다. 바꾸는 코드는 목록마다 삽입 호출 몇 줄이라 한 PR로 묶는다 |

## 2. Goals

1. **비교 함수**: `compareEucKr(a, b)`가 모든 이름 쌍에 대해 C `strcmp`(unsigned char)를 EUC-KR 바이트에 적용한 결과와 같은 부호를 낸다. KS X 1001 밖 문자의 동작을 정해 전순서(total order)로 만든다. 서버와 클라이언트가 같은 결과를 낸다.
2. **방 목록 순서**: 방 몬스터·방 바닥 아이템은 오라클 삽입 규칙으로 배열에 넣고, 방 플레이어는 이름 순서로 읽는다. 리졸버와 방 표시가 이 순서를 쓴다.
3. **소지품·컨테이너 순서**: 소지품은 (이름, `adjustment`, `_id`) 순서로 진입 때 정렬하고 같은 순서로 삽입한다. 컨테이너 내용물은 오라클 삽입 규칙으로 넣는다.
4. **표시·클라이언트**: 클라이언트는 `world:presence`로 점유자를 더할 때 같은 비교 함수로 제자리에 넣는다. 와이어 스키마와 `PROTOCOL_VERSION`은 바꾸지 않는다.
5. **기록 정정**: 차이 기록(코드 머리말·기준 문서)과 그 선택을 고정하던 회귀 테스트를 새 동작으로 고친다.

## 3. Architecture

### 3.1 비교 함수 (shared)

- `packages/shared/src/naming/eucKrCollation.ts`(신규, 순수): 문자 하나를 정렬 키 바이트로 바꾸고, 이름의 키를 이어 붙여 바이트 사전순으로 비교한다.

  | 문자 | 키 바이트 | 근거 |
  |---|---|---|
  | U+0000~007F | 그 값 1바이트 | EUC-KR의 ASCII |
  | KS X 1001 표에 있는 문자 | 2바이트(lead 0xA1~0xFE, trail 0xA1~0xFE) | 아래 표 데이터 |
  | 표에 없는 한글 음절(U+AC00~D7A3) 8,822자 | CP949 확장 코드 2바이트(0x8141~0xC652) | 알고리즘으로 계산(아래) |
  | 그 밖(U+FFFD·이모지·라틴 확장 등) | `0xFF, cp>>16, (cp>>8)&0xFF, cp&0xFF` 4바이트 | EUC-KR·CP949의 lead는 0xFE가 끝이라 0xFF는 어떤 인코딩 문자보다 뒤다 |

  첫 바이트가 길이를 정하므로(0x00~7F → 1, 0x81~0xFE → 2, 0xFF → 4) 키는 접두 없는 부호다. 그래서 이어 붙인 바이트의 사전순이 곧 문자별 비교의 사전순이고, 짧은 쪽이 접두면 앞이다(`strcmp`의 NUL 비교와 같다). 키 사상은 단사라 서로 다른 이름은 0을 내지 않는다.
- `compareEucKr(a, b): number`는 부호만 의미가 있다(음수·0·양수). `eucKrKey(name): Uint8Array`도 공개해 테스트와 디버깅에 쓴다. 키 캐시는 두지 않는다 — 이름은 40자 이하이고 비교는 삽입·리졸버 호출당 목록 길이만큼이다.
- **KS X 1001 표** `packages/shared/src/naming/ksx1001Table.ts`(생성 데이터): lead 0xA1~0xFD 93행(0xFE 행은 매핑 문자 없음), 행마다 trail 0xA1~0xFE 94칸 문자열(디코드되지 않는 칸은 빈 칸 표시). 모듈 로드 때 1회 `Map<codepoint, code>`로 펼친다(8,412항목, Node 디코드로 만들었을 때 약 20ms가 걸렸고 표 펼치기는 그보다 싸다). 표는 변환기가 쓰는 디코더와 **같은** Node `TextDecoder('euc-kr', {fatal:true})`로 만든다. 그래서 변환기가 디코드한 `data/world` 이름은 이 표로 원래 바이트로 정확히 돌아간다(U+FFFD로 잃은 바이트는 제외).
- **생성기** `packages/port/ksx1001Table.js`(신규, CommonJS, 의존성 없음): parseRoom.js·templates.js와 같은 디코더로 표를 만들어 위 TS 파일을 쓴다. 수동 실행(`node packages/port/ksx1001Table.js <출력 경로>`)이고 빌드에 끼지 않는다. 런타임에 디코더로 표를 만들지 않는 이유는 D2다.
- **CP949 확장 한글**: U+AC00~D7A3에서 표에 없는 음절을 코드포인트 순으로, CP949 확장 칸을 lead 0x81~0xC6 순서로 채운다. 칸은 lead 0x81~0xA0이면 trail 0x41~5A·0x61~7A·0x81~FE(178칸), lead 0xA1~0xC6이면 0x41~5A·0x61~7A·0x81~A0(84칸)이다. 8,822번째가 0xC652에서 끝난다. 확인한 값: `갂`=8141, `똠`=8C63, `햏`=C164, `쀍`=97CD. 표 없이 KS 한글 집합만으로 계산한다.
- `packages/shared/src/index.ts`에서 `compareEucKr`·`eucKrKey`를 내보낸다(서버·클라이언트 공용).

### 3.2 삽입 규칙 (server)

- `packages/server/src/world/nameOrder.ts`(신규, 순수 + 라이브 가변 carve-out):
  - `compareObjectOrder(a, b)` = `compareEucKr(a.name, b.name)`, 0이면 `a.adjustment - b.adjustment`. 바닥 아이템(`ItemInstance`)·내용물(`ContainedObject`)·소유 문서 모두 `name`·`adjustment`를 싣는다.
  - `insertionIndex(list, item, cmp)` = `cmp(list[i], item) > 0`인 첫 `i`, 없으면 `list.length`. 오라클 루프 그대로이며 목록이 정렬돼 있다고 가정하지 않는다(파일 순서로 시작한 목록도 오라클과 같은 자리에 넣는다).
  - `insertCreature(room, creature)` — `compareEucKr(name)`만 비교, `room.creatures`를 제자리에서 바꾼다(기존 `push`와 같은 carve-out).
  - `insertFloorItem(items, item)` — `compareObjectOrder`, `room.items`·바닥 컨테이너 `contains`를 제자리에서 바꾼다. 여러 개를 넣는 곳(`모두` 버리기·드롭)은 원래 넣던 순서대로 하나씩 넣는다(오라클도 원소마다 `add_obj_rom`).
  - `withContained(contains, item)` — 소유 컨테이너용 불변 버전. 새 배열과 위치를 돌려준다.
  - `orderOccupants(ids, nameOf)` — 이름이 해석되는 점유자를 `compareEucKr` 순으로 정렬한 새 배열. 플레이어 이름은 unique 인덱스(repo/characterRepository.ts:51)라 동률이 없고, 그래서 "빈 목록에서 시작한 정렬 삽입"인 `first_ply`와 결과가 같다. `room.occupants`의 자료형(`Set`)은 바꾸지 않는다(D5).
- 몬스터 추가 4곳(spawn.ts:187·randomSpawn.ts:123·invasion.ts:91·creatureDeath.ts:81)의 `room.creatures.push`를 `insertCreature`로 바꾼다. 같은 동명 MPERMT 계산(spawn.ts:177-179)은 순서와 무관해 그대로다.
- 바닥 추가 5곳(carriedToFloor.ts:86·dropAll.ts:79·dropGold.ts:63·assembleDeathSeams.ts:285·:463)과 바닥 컨테이너 2곳(put.ts:156·putAll.ts:113)을 `insertFloorItem`으로, 소유 컨테이너 2곳(containerContents.ts:18 `addToOwnedContainer`·putAll.ts:68)을 `withContained`로 바꾼다. 줍기·꺼내기의 제거(`splice`·`filter`)는 순서를 지키므로 그대로다.

### 3.3 방 목록 읽기

- `createRoomPlayerResolver`(roomTargetResolvers.ts:311)는 `room.occupants` 대신 `orderOccupants`가 돌려준 순서로 후보를 세운다. 가시성 판정(`resolveTargetableOccupantName`)은 그 뒤 그대로 걸러 서수 슬롯을 쓰지 않는다. id 리졸버는 순서와 무관해 그대로다.
- `resolveRoomCreature`·`resolveRoomItem`은 바꾸지 않는다 — 배열이 오라클 순서이므로 "배열 순서 = 서수 기준"이 그대로 맞는다. 리졸버 안에서 정렬하지 않는다(파일 순서로 시작한 목록은 전체 정렬과 결과가 다르다).
- `createRoomViewProjector`(roomView.ts:182)의 점유자 순회와 `projectRoomView`가 같은 `orderOccupants`를 쓴다. 숨은 점유자에게 `nameOf`를 부르지 않는 현재 계약을 지키기 위해 `isHiddenFrom` 가시성 필터를 먼저 적용하고 남은 점유자에만 `orderOccupants`를 적용한다. `items`·`creatures`는 배열 순서를 그대로 옮기므로 바꿀 것이 없다.

### 3.4 소지품·컨테이너

- `items/inventoryOrder.ts`: `compareInventoryOrder(a, b)` = `compareObjectOrder`, 0이면 `compareIdBytes(a._id, b._id)`. `insertById`·`insertAllById`를 `insertByInventoryOrder`·`insertAllByInventoryOrder`로 바꾸고 판정만 새 비교로 바꾼다(반환 형태 `{inventory, index}`·`{inventory, inserted}`는 그대로). 호출 4곳(get.ts·take.ts·shopTrade.ts·itemHandlerCommon.ts)은 이름만 바뀐다.
- `overlayPendingObjects.ts:53`의 정렬을 `compareInventoryOrder`로 바꾼다. 저장소 `findByOwner`의 `sort({_id:1})`은 그대로 둔다 — 인덱스가 제공하는 결정적 조회 순서일 뿐 서수 계약이 아니게 된다(persistence.md 문구를 고친다). 저장 문서·인덱스는 바뀌지 않는다.
- 3차 키 `_id`: 오라클은 (이름, `adjustment`)이 같으면 나중 획득이 뒤다. 포트에서 새 소유 문서의 `_id`는 획득 때 만든 ObjectId(시간 순)라 대부분 획득 순서와 같고, 진입 정렬과 라이브 삽입이 같은 전순서를 써 재접속 전후 서수가 같다(D4).
- 착용품은 소지품 배열 안에 `equipped`로 섞여 있다. 1단 리졸버가 `equipped === false`만 순서를 지켜 거르므로 결과는 오라클 `first_obj`(착용품 제외 목록)와 같다. 2단(`ready[]` 슬롯 순)은 해당 없다.

### 3.5 표시·와이어·클라이언트

- 서버가 보내는 배열 순서가 곧 표시 순서다. `world:room`은 통째로 교체되고, 소지품은 `inventory:snapshot` + `inventory:added.index`(서버 배열 위치)라 클라이언트는 바꿀 것이 없다.
- `world:presence`의 등장(`moved-in`·`entered`·`revealed`)은 지금 점유자 목록 끝에 붙는다(packages/client/src/transport/presence.ts `nextOccupants`). 이것을 `compareEucKr(name)` 순 제자리 삽입으로 바꾼다. 서버 `world:room` 순서와 같아지고, 와이어에 위치 필드를 더하지 않아도 된다.
- 와이어 스키마는 바뀌지 않는다. 배열 순서는 스키마 계약이 아니고, 구버전 클라이언트도 새 서버의 순서를 그대로 받는다(점유자 델타만 끝에 붙는 표시 차이). 그래서 `PROTOCOL_VERSION`(develop 39)을 올리지 않는다(D7).

### 3.6 기록·회귀 테스트 정정

| 위치 (develop에서 확인) | 고칠 내용 |
|---|---|
| `world/roomTargetResolvers.ts` 머리말 "알려진 divergence — 서수 기준 순서"(:59-71)와 플레이어 리졸버 주석(:305-306) | 오라클 순서를 쓴다는 설명으로 바꾼다(몬스터·바닥은 삽입이 순서를 만들고, 플레이어는 이름 순서로 읽는다) |
| `world/roomTargetResolvers.test.ts` :146-160(몬스터), :189-200(플레이어) | 몬스터 테스트는 "리졸버가 배열 순서를 쓴다"를 계속 고정하되 주석을 고친다. 플레이어 테스트는 도착 순서와 무관하게 이름 순서(`테스토스` < `테이` — 둘째 글자 `스` BDBA < `이` C0CC)를 단언하도록 바꾼다 |
| `world/liveCharacterEntry.ts` 머리말 "순서"(:44)·"알려진 divergence — 인벤 서수"(:57-70) | 새 순서 계약과 3차 키, 재접속 차이(D4)로 바꾼다 |
| `world/liveCharacterEntry.test.ts` :466(바이트 순 정렬 단언), :751-753(없는 CLAUDE.md 절을 가리키는 주석) | :466은 이름 순서로 기대값을 바꾸고, :751-753은 기준 문서(name-matching.md)를 가리키게 고친다 |
| `items/carriedTargetResolver.ts` "1단 서수 기준 순서"(:64-71) | 차이 기록을 지운다 |
| `items/inventoryOrder.ts`·`.test.ts`, `world/overlayPendingObjects.ts`·`.test.ts`(:9·:75) | `_id` 순서 설명·단언을 새 비교로 바꾼다 |
| `CLAUDE.md` 알려진 divergence 절 | develop에 그 절이 없다(이슈 작성 뒤 사라짐). 할 일 없음 |
| `docs/specs/name-matching.md` §알려진 divergence(:125)·후속(:149), `live-world-foundation.md:196`, `items-equipment.md` :147·186·197·205·222·368·458·594, `persistence.md:148`, `world-view.md:137`, `info-commands.md:310`, `shop-commands.md:269`, `creature-spawn.md:170` | 차이 기록을 새 순서 규칙으로 바꾸거나 지운다. creature-spawn.md:170의 몬스터 소지품 순서는 범위 밖으로 남긴다(§5) |

server·shared의 `worldGraph.ts` 주석("스폰 push")은 #199가 같은 파일을 바꾸므로 이 토픽에서 고치지 않는다. 기준 문서 world-view.md·creature-spawn.md가 새 규칙을 기술한다.

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| D1 비교 구현 | 정적 KS X 1001 표 + CP949 확장 알고리즘 + 범위 밖 0xFF 키. 의존성을 더하지 않는다 | 이슈 선택지 1(인코딩 후 바이트 비교)과 2(표 이식)를 합친 형태다. `packages/port`에 인코드 표가 없고 Node `Buffer`·`TextEncoder`가 EUC-KR 인코딩을 못 하므로 표는 필요하다. `iconv-lite` 같은 의존성은 shared(브라우저 번들 포함)에 새 런타임 의존을 들이고, 변환기와 다른 매핑을 쓸 위험이 있다. 변환기와 같은 디코더로 만든 표는 데이터 이름을 원래 바이트로 정확히 되돌린다 |
| D2 표를 정적 데이터로 둠 | 런타임 디코더로 표를 만들지 않고 생성한 TS 데이터를 커밋한다 | Node(ICU) `euc-kr`은 KS X 1001 영역만, 브라우저는 WHATWG CP949 표를 써서 같은 코드가 환경마다 다른 표를 만든다(€·® 등 기호, 확장 한글). 정적 표는 서버·클라이언트가 같은 결과를 내고, Node 버전이 바뀌어 디코드가 달라지면 표 검증 테스트가 잡는다 |
| D3 KS X 1001 밖 문자 | 한글 음절은 CP949 확장 코드, 나머지는 0xFF 4바이트 키(코드포인트 순, 모든 인코딩 문자 뒤) | 원작 시절 완성형 밖 한글은 CP949 클라이언트가 보낸 바이트로 저장·비교됐을 것이라 그 순서가 가장 가깝고, 표 없이 계산된다. 나머지는 원작이 저장할 수 없던 문자라 재현할 원래 순서가 없다 — 결정적이고 단사인 키면 충분하다. 데이터의 U+FFFD(36개 이름)도 이 규칙을 따르며 원래 바이트 순서와는 다를 수 있다(알려진 차이로 남김) |
| D4 소지품 3차 키 | (이름, `adjustment`, `_id`) 전순서로 진입 정렬과 라이브 삽입을 함께 한다 | 오라클은 저장 파일이 리스트 순서를 보존하지만 포트 소지품은 문서별 저장이라 순서를 저장하지 않는다. 진입 때 다시 정렬하므로 라이브 삽입도 같은 전순서를 써야 재접속 전후 서수가 같다. ObjectId가 시간 순이라 동률의 "나중 획득이 뒤"도 대부분 맞는다. 남는 차이: `seed-book` 같은 비 ObjectId, 그리고 수리(`adjustment = 0`)처럼 제자리 변경된 아이템이 재접속 뒤 정렬 위치로 옮겨지는 것(오라클은 저장 순서를 보존) — 동명 아이템 사이에서만 생긴다 |
| D5 방 플레이어 | `Set`은 그대로 두고 읽을 때 이름 순으로 정렬 | 점유는 많은 곳이 `has`·`add`·`delete`로 쓰고, 순서를 보는 곳은 리졸버·방 표시뿐이다. 이름이 unique라 읽을 때 정렬한 결과가 오라클 정렬 삽입 결과와 같다. 방 인원이 적어 비용도 작다 |
| D6 몬스터·바닥·내용물 | 리졸버에서 정렬하지 않고 삽입 지점에서 오라클 루프를 재현 | 초기 목록은 파일 순서(미정렬일 수 있음)이고 오라클은 그 위에 "첫 번째 더 큰 원소 앞" 삽입을 한다. 읽을 때 전체 정렬하면 파일 순서가 정렬과 다른 방에서 오라클과 달라진다 |
| D7 PROTOCOL_VERSION | 올리지 않는다 | transport-protocol.md:31 정책은 "하위 비호환으로 바뀔 때"다. 스키마·필드 의미가 그대로이고(`inventory:added.index`는 여전히 서버 배열 위치), 구·신 조합 모두 프레임을 받아들인다. #199(40으로 올림)와 버전 충돌도 생기지 않는다 |
| D8 클라이언트 점유자 삽입 | 공용 `compareEucKr`로 제자리 삽입, 와이어에 위치를 싣지 않음 | 위치 필드를 더하면 스키마 변경·버전 상향이 필요하다. 표 데이터(UTF-8 약 26KB)가 클라이언트 번들에 들어가지만 비교 결과가 서버와 같다는 보장이 더 중요하다 |
| D9 범위 확장(4·5번 목록) | 방 바닥·컨테이너 내용물을 함께 고친다 | 같은 오라클 삽입 코드와 같은 비교 함수이고, 기준 문서가 이미 #137로 넘겨 두었다. 빼면 이슈를 닫은 뒤 포인터가 갈 곳 없이 남는다 |
| D10 unsigned char | `strcmp`를 unsigned char 비교로 본다 | C89 7.11.4.2가 차이의 부호를 unsigned char 값으로 정한다. 키 바이트를 `Uint8Array`로 비교하는 것이 이와 같다 |

## 5. Non-goals

- 몬스터 소지품 순서(`carryRoll` push, scavenge 추가 creatureTick.ts:104) — 이름 지목 대상이 아니고, 드롭은 바닥 삽입이 순서를 정한다. creature-spawn.md:170은 범위 밖으로 남긴다.
- 순서에 따라 rng 소비만 바뀌는 순회 — 선공 후보 누적 walk(combat/combatTick.ts:303, 확률 분포는 같다), 방 전체 주문 대상 나열(ws/castGates.ts:518), 몬스터 tick 처리 순서(creatureTick.ts:128). 오라클도 이들은 별도 목록(active 리스트 등)이나 분포 동등 경로다.
- 방 표시의 `(xN)` 묶음(room.c:676)·묘사 문장 — info-commands.md가 범위 밖으로 둔다. 이 토픽 뒤에는 같은 이름이 이웃하므로 묶음 구현의 전제가 생긴다.
- 은행 소유 문서(`owner.type === 'bank'`) 순서 — 은행 서비스가 연결되지 않았다.
- 변환기의 CP949 확장 바이트 디코드 손실(U+FFFD 36개 이름)과 `data/world` 재생성. Node ICU `euc-kr`이 확장 영역을 디코드하지 않아 생긴 문제로, 별도 이슈로 넘긴다.
- `matchTarget`의 매칭 규칙(접두·별칭·서수) 변경.

## 6. Open Questions

없음. 초안에서 다음과 같이 정했다.

- 범위 밖 문자 규칙: D3(확장 한글은 CP949 코드, 나머지는 0xFF 키).
- 소지품 동률 처리: D4(`_id` 3차 키, 재접속 차이는 동명 아이템 사이로 한정해 알려진 차이로 기록).
- 버전: D7(올리지 않음). 구현 중 스키마를 바꿔야 하는 일이 생기면 그때 develop의 현재 값보다 하나 올린다.
- 후속 제안: 변환기 CP949 디코드 손실(§5)을 새 이슈로 연다. 이 토픽의 완료 조건은 아니다.

## 7. Related Documents

- 오라클 `legacy/muhan/src/room.c:21`(add_ply_rom)·`:126`(add_obj_rom)·`:220`(add_crt_rom)·`:676`(같은 이름 묶음), `player.c:857-898`(add_obj_crt), `object.c:45`(add_obj_obj), `files1.c:569-620`(read_rom 파일 순서), `creature.c:29-60`(find_crt), `kstbl.h`(완성형→조합형, 정렬표 아님)
- `docs/specs/name-matching.md`, `live-world-foundation.md`, `items-equipment.md`, `persistence.md`, `world-view.md`, `info-commands.md`, `shop-commands.md`, `creature-spawn.md`, `transport-protocol.md`(버전 정책만 참조, 수정 없음)
- `packages/port/parseRoom.js`·`templates.js`(EUC-KR 디코더), `packages/shared/src/naming/matchTarget.ts`, `packages/shared/src/schema/object.ts`(`compareIdBytes`)
- `packages/server/src/world/roomTargetResolvers.ts`·`roomView.ts`·`spawn.ts`·`randomSpawn.ts`·`invasion.ts`·`creatureDeath.ts`·`liveCharacterEntry.ts`·`overlayPendingObjects.ts`, `items/inventoryOrder.ts`·`carriedTargetResolver.ts`·`containerContents.ts`·`take.ts`, `ws/handlers/carriedToFloor.ts`·`dropAll.ts`·`dropGold.ts`·`put.ts`·`putAll.ts`·`get.ts`·`take.ts`·`shopTrade.ts`·`itemHandlerCommon.ts`, `ws/assembleDeathSeams.ts`, `packages/client/src/transport/presence.ts`
- GitHub #137, #142(통합·close), #118, #120, #222, #224, #201

## 8. Test Strategy

- **비교 함수 property(`eucKrCollation.property.test.ts`, fast-check)**: 이름을 바이트 공간에서 만든다 — 원소는 ASCII(0x20~0x7E)와 표에서 디코드되는 KS 칸을 섞고, 공통 접두 풀에서 앞부분을 뽑아 접두가 같은 쌍이 자주 나오게 한다. 바이트를 Node `TextDecoder('euc-kr', {fatal:true})`로 디코드해 이름을 얻고, `sign(compareEucKr(na, nb)) === sign(Buffer.compare(ba, bb))`와 `eucKrKey(decode(b))`가 `b`와 같음을 단언한다. 비교 대상(Buffer 비교·ICU 디코더)이 비교 함수의 인코드 경로와 독립이다.
- **전순서 property**: 임의 Unicode 문자열(확장 한글·이모지·U+FFFD 포함)에서 반대칭(`sign(c(a,b)) = -sign(c(b,a))`), `c(a,a) = 0`, `a ≠ b`면 0이 아님(단사), 정렬 결과가 이웃 쌍 비교와 모순 없음(추이성).
- **고정 벡터**: `갂`=8141·`똠`=8C63·`햏`=C164·확장 8,822자가 0xC652에서 끝남, `똠` < `가`(8C63 < B0A1), 한자 `永`(E7B5) > 한글, 전각 `Ｎ`(A3CE) < 한글(JS 비교와 반대), 범위 밖 문자가 같은 위치의 모든 인코딩 문자보다 뒤, ASCII 대소문자 바이트 순, 접두 관계(`고블린` < `고블린 대장`).
- **표 검증(`ksx1001Table.test.ts`)**: lead 0xA1~0xFD 93행 × trail 94칸(생성기와 같은 범위)마다 Node 디코더 결과와 표가 같고(빈 칸은 디코드 실패), 펼친 Map이 8,412항목이며 코드포인트가 중복되지 않는다. KS 한글 2,350자의 코드포인트가 바이트 순으로 단조 증가함(배경의 사실 고정).
- **실데이터 골든 fixture(`fixtures/name_order.json`)**: 생성기가 `legacy/muhan/objmon`의 몬스터·아이템 레코드에서 name 필드(templates.js 오프셋, NUL까지)의 **원 바이트**를 읽어 `Buffer.compare`로 정렬한 이름 순서를 기록한다(U+FFFD로 디코드되는 이름은 뺀다). 한자·전각·기호 이름을 반드시 포함한다. `approve` 러너로 `compareEucKr` 정렬 결과와 대조한다. 참조는 비교 함수를 import하지 않는다(anti-tautology).
- **삽입 단위(`nameOrder.test.ts`)**: 오라클 `add_crt_rom`·`add_obj_rom` 루프를 테스트 안에 `Buffer` 바이트로 독립 구현한 참조와, 임의 초기 목록(미정렬 포함) + 임의 삽입열에서 결과가 같음을 property로 확인한다. 동률은 뒤, `adjustment` 2차 키, 미정렬 초기 목록에서 전체 정렬과 다른 결과가 나오는 사례를 고정 케이스로 둔다. `orderOccupants`는 도착 순서와 무관한 이름 순서와 미해석 이름 제외.
- **소지품(`inventoryOrder.test.ts`·`overlayPendingObjects.test.ts`·`liveCharacterEntry.test.ts`)**: 삽입 결과가 `compareInventoryOrder` 전체 정렬과 같음(property), `index`가 새 배열 위치, 진입 정렬과 라이브 삽입이 같은 순서(재접속 전후 서수 동일), 동명 `adjustment` 오름차순, 동률 `_id` 순.
- **리졸버·핸들러 회귀**: 플레이어 리졸버 이름 순서(§3.6), 공격 `고 2`가 `고블린 대장`보다 `고블린`을 먼저 세는 방(스폰 순서를 일부러 뒤집어 만든다), 줍기·버리기 뒤 `world:room.items` 순서, `모두` 버리기 여러 개의 삽입, 몬스터 처치 드롭 위치, 넣기 뒤 봐 내용물 순서와 꺼내기 서수, `inventory:added.index`가 서버 배열 위치와 같음.
- **클라이언트(`presence.test.ts`)**: 등장 점유자가 이름 순서 자리에 들어가고, 서버 `world:room` 순서와 같은 목록이 되는지.
- **기존 테스트 영향**: 소지품 픽스처의 `_id`(`obj-a`·`obj-b`)와 이름 순서가 다른 핸들러 테스트, 스폰 순서에 기대는 방 테스트, seeded rng로 tick 순서를 고정한 테스트가 깨질 수 있다. 기대값은 새 순서로 고치되, 테스트가 검증하던 동작(게이트·문구)이 바뀌지 않았는지 함께 본다.
- **비용 확인**: 표 펼치기 1회와 40자 이름 비교 10만 회를 측정해 결과를 PR에 적는다(차단 기준은 두지 않는다).
