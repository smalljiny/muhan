# 정보 명령 — 봐(대상) Spec

**Status**: Draft
**Date**: 2026-12-20
**Author**: mario
**Issue**: #202 (partial)

> **Scope**: 원본 `look`(command2.c:34)을 웹 명령 `봐`로 연결한다. 인자 없는 봐(현재 방), 출구 엿보기, 아이템 묘사(소지품 → 착용품 → 방 바닥), `나`(거울), 방 몬스터·사람 묘사와 장비, 실명 거부를 원본 순서·판정대로 옮긴다. 몬스터 묘사와 방 목록 `(xN)` 묶음 결정을 포함한다. 누구·사용자검색은 별도 하위 토픽이다.

## 1. Overview

### 1.1 Background

상위 스펙 `info-commands`(#202)의 둘째 하위 토픽이다. 첫 하위 토픽(비교·상태·시간)이 `info:query`·`info:result` action 판별 계약, `ws/infoDeps.ts`·`ws/handlers/infoCommand.ts` 조립, `describeInfoEvent` 표시 경로를 만들었다(`docs/specs/info-commands.md`). 지금 `봐`·`보다`·`조사`는 동사 표에서 handler `look`으로 풀리지만 `interpretCommandLine` 핸들러 표에 없어 passthrough(echo)된다.

원본 `look`(command2.c:34-273) 판정 순서(첫 일치에서 멈춘다):

| 순서 | 조건 | 결과 |
|---|---|---|
| 1 | 인자 없음 | `display_rom`(room.c:503)으로 현재 방 표시. 실명 검사 없음 |
| 2 | 실명(PBLIND) | "당신은 눈이 멀어 있습니다!" |
| 3 | 출구(`find_ext`, room.c:736 — 접두·서수, XNOSEE 제외, PDINVI 없으면 XINVIS 제외) | XCLOSD → "그 출구는 닫혀 있습니다." / 대상 방 없음·현재 방과 같음 → "지도가 없습니다." / RONMAR·RONFML → "그 방은 볼 수가 없습니다." / 그 밖 → 대상 방 `display_rom` |
| 4 | 미착용 소지품(`find_obj`, OINVIS는 PDINVI 필요) → 착용 슬롯(`ready[]`, 가시성 게이트 없음) → 방 바닥(`find_obj`) | 아이템 묘사(§3.3) |
| 5 | 인자가 정확히 `나`이면 자신, 아니면 방 몬스터(`find_crt`) | 생물 묘사 — 몬스터 갈래(§3.3) |
| 6 | 방 사람(`find_crt(first_ply)`) | 생물 묘사 — 사람 갈래(§3.3) |
| 7 | 그 밖 | "그런 건 보이지 않습니다." |

### 1.2 Purpose

정보 명령 가운데 가장 자주 쓰는 `봐`를 원본 판정·문구대로 쓸 수 있게 하고, 몬스터 묘사(`description`)를 라이브 인스턴스에 싣는다.

### 1.3 Mergeable Unit Check

| Criterion | 판단 |
|---|---|
| Independently deployable | 예. 새 action 하나와 이벤트 갈래만 더하고 기존 action·`world:room`은 그대로다 |
| Independently revertible | 예. 되돌려도 비교·상태·시간과 방 패널은 영향이 없다(몬스터 `description` 선택 필드는 소비처가 이 토픽뿐) |
| Independent of other PRs | 예. 누구·사용자검색 토픽과 `PROTOCOL_VERSION`만 겹친다(§4 D6) |
| Coupling Rationale | 출구·아이템·생물 갈래는 한 판정 순서의 단계라 나누면 중간 배포에서 순서가 원본과 달라진다(예: 출구 갈래만 있으면 `나` 입력이 "그런 건 보이지 않습니다."로 끝난다) |

## 2. Goals

1. 명령 계약: `info:query{action:'look', target, ordinal?}`를 기존 유니온에 더한다. 빈 `target`은 인자 없는 봐다.
2. 서버 핸들러가 §1.1 순서를 그대로 따른다. 대상 해석은 기존 리졸버(`findExit`, `resolveCarriedObject`, `resolveRoomItem`, `resolveRoomCreature`, `resolveRoomPlayer`)를 재사용한다.
3. 방 결과(인자 없음·엿보기)는 `projectRoomView`(world/roomView.ts)가 만든 관찰자 기준 뷰를 싣는다. 클라이언트 방 상태(`room` 스냅샷)는 바꾸지 않는다.
4. 아이템 결과는 묘사·광채·내용물·무기 종류·내구도 판정을, 생물 결과는 묘사·광채·부상·적의·교전·`consider`(creature.c:668)·장비를 싣는다. 판정은 순수 함수로 둔다.
5. `CreatureInstance`에 선택 필드 `description`을 더하고 `creatureFactory`가 두 출처(템플릿·방에 박힌 몬스터) 모두에서 옮긴다.
6. 생물을 보면 같은 방 다른 점유자에게 관찰 통지(`info:observed`)를 보낸다(원본 `broadcast_rom`).
7. 웹 명령 줄이 `<대상> [n] 봐`·`봐`를 해석하고 `describeInfoEvent`가 원본 문구로 그린다.
8. `PROTOCOL_VERSION`을 다음 값으로 올리고 `transport-protocol.md`·`info-commands.md`·`world-view.md`를 갱신한다.

## 3. Architecture

### 3.1 서버

- `info/lookItem.ts`(아이템 판정), `info/lookCreature.ts`(부상·`consider`·광채·거울 판정)를 순수 함수로 두고, `ws/handlers/infoCommand.ts`에 `runLook`을 더한다. 파일이 길어지면 `ws/handlers/infoLook.ts`로 분리한다.
- `InfoHandlerDeps`에 시전 deps의 기존 인스턴스(`resolveRoomPlayer`, `resolveCharacterName`, `resolveActorFlags`, `sendToRoom`)와 `resolveRoomById`(`(roomId: number) => RoomNode | undefined`)를 더한다. `resolveRoomById`는 `wiring.resolveRoomById`(`liveWorldWiring.ts:297`)를 `commandRegistryDeps.ts`의 `buildGameCommandDeps`가 `assembleInfoDeps`의 새 인자로 넘긴다(`assembleShopDeps` 선례). 방 바닥 아이템은 `world/roomTargetResolvers.ts`의 순수 함수 `resolveRoomItem`을 핸들러가 직접 호출한다. 조립은 `assembleInfoDeps` 한 곳에서 하고 `liveWorldWiring.ts`는 바꾸지 않는다.
- `world/roomFlags.ts`에 `RONFML = 38`·`RONMAR = 40`(mtype.h:339·341)을 더한다. 대상 방 해석은 `deps.resolveRoomById(exit.targetRoomId)`이고(기존 `deps.resolveRoom`은 `characterId`로 현재 방을 찾는 함수라 쓰지 않는다) `undefined`이거나 현재 방이면 "지도가 없습니다."다.
- 관찰자 P-flag는 `composeCharacterFlags(character, now)`로 1회 합성한다(PBLIND·PDINVI·PKNOWA 판정).

### 3.2 클라이언트

- `interpretInfoCommand`에 handler `look`을 더한다. 인자 없음 → `target: ''`, 첫 인자만 대상, 서수 범위 밖 → 로컬 거부 "그런 건 보이지 않습니다."(첫 하위 토픽 P6 선례).
- `describeInfoEvent`가 결과를 여러 줄 한 행으로 그린다(`info:result`는 이미 `MULTILINE_EVENT_TYPES`). 장비 줄 라벨은 `wearSlots.ts`의 `WEAR_SLOT_ORDER`를 재사용해 `[머리] 이름` 형식으로 쓴다.
- 조사는 기존 병기 규칙을 따른다: `%I%j "0"` → `은(는)`, `%M%j "3"` → `을(를)`, `%S%j "2"` → `와(과)`, `%S%j "1"` → `이(가)`.

### 3.3 와이어 계약

```
info:query  { action: 'look', target: string(max 32), ordinal?: int(1..99), id?: string }

info:result { action: 'look', kind: 'room', view: RoomView }
info:result { action: 'look', kind: 'item', name, description: string, goodGlow: bool, evilGlow: bool,
              contents: string[] | null, weaponClass: 'sharp'|'thrust'|'blunt'|'pole'|'missile'|null,
              condition: 'broken'|'worn'|null }
info:result { action: 'look', kind: 'creature', subject: 'monster'|'self'|'player', name, mirror: bool,
              male: bool, description: string, glow: 'red'|'blue'|null,
              wound: 'light'|'several'|'many'|'serious'|'dying'|null, angry: bool,
              fighting: { you: true } | { name: string } | null, consider: int(-4..4) | null,
              equipment: { slot: int(0..19), name: string }[] }
info:observed { actor: string, target: string | null }   // null = 거울
```

- `RoomView`는 `world:room`의 필드 묶음(`roomId`·`name`·`longDesc`·`exits`·`occupants`·`items`·`creatures`)을 공용 shape로 뽑아 두 이벤트가 같이 쓴다. 클라이언트는 `display_rom` 순서로 `== 이름 ==`, 설명, `[ 출구 : … ]`(없으면 `없음`), `{이름들}님이 서 있습니다.`(관찰자 본인 제외), 몬스터 이름 한 줄씩, `{아이템들}이(가) 놓여져 있습니다.`를 그린다.
- 아이템(command2.c:105-157): `description`이 빈 문자열이면 "특별한 점이 없습니다.". 광채는 관찰자 PKNOWA일 때만 OGOODO→`goodGlow`, OEVILO→`evilGlow`(둘 다 가능). `contents`는 OCONTN일 때만 배열이고, `list_obj`(object.c:174)대로 OINVIS(PDINVI 없으면)·OHIDDN·OSCENE를 뺀 이름이며 빈 배열이면 줄을 생략한다. `weaponClass`는 type ≤ MISSILE일 때 SHARP 도·THRUST 검·POLE 창·BLUNT 봉·MISSILE 궁. `condition`은 무기·ARMOR·LIGHTSOURCE·WAND·KEY에서 `shotscur < 1` → broken, `shotscur ≤ trunc(shotsmax/10)` → worn.
- 생물 `subject`별 계산:
  - `monster`·`self`(command2.c:162-226): `mirror`는 `self`이면 참, 몬스터는 관찰자 이름이 몬스터 이름으로 시작하면 참(`strncmp(crt, ply, strlen(crt))`). 광채는 PKNOWA이고 `alignment ≠ 0`일 때 음수 red, 양수 blue. `wound`는 C 정수 나눗셈 경계로 `hpmax*9/10 > hp > hpmax*8/10` light, `8~6` several, `6~4` many, `4~2` serious, `hp < hpmax*2/10` dying, 경계값은 null. `angry`는 몬스터 `enemies`에 관찰자가 있음, `fighting`은 `enemies[0]`이 관찰자면 `{you}`, 이름이 해석되면 `{name}`, 아니면 null. `consider = clamp(trunc(관찰자lv/4) − trunc(대상lv/4), −4, 4)`. `self`는 `angry=false`·`fighting=null`·`consider=0`.
  - `player`(command2.c:228-266): `mirror=false`, 광채는 PKNOWA이고 `−100 ≤ alignment < 101`이면 언제나 blue(원본 `< -100` 갈래에 도달하지 않는다), `wound`는 `hp < hpmax*3/10`일 때만 light, `angry=false`·`fighting=null`·`consider=null`.
  - 몬스터 `description`은 인스턴스 값(빈 문자열이면 "특별한 것은 보이지 않습니다."), `self`·`player`는 "{그|그녀}는 {description}서 있습니다."이며 사람의 `description`은 빈 문자열이다(D4). `male`은 몬스터 MMALES, 사람은 `character.gender === 1`.
  - `equipment`는 `equip_list`(command3.c:637) 대상의 착용품이다. 사람·자신은 착용 슬롯 인스턴스(`wornInSlotOrder`), 몬스터는 포트에 착용 슬롯이 없어 빈 배열이다.
- 관찰 통지: 생물 결과 뒤 같은 방 다른 점유자에게 `info:observed`를 보낸다. 거울(`mirror`)이면 `target: null`. 수신자 필터는 착용 관찰 통지(`item:observed`)와 같다 — 관찰자가 투명이면 은둔감지가 없는 점유자에게 보내지 않는다(#259).
- 거부는 모두 `error{rule_rejected, 원문}`이고 `id`를 `correlationId`로 반향한다. 원문의 끝 `\n`은 뺀다.

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| D1 `(xN)` 묶음 | 방 패널(`world:room`)과 봐 방 결과 모두 묶지 않고 몬스터를 개체마다 한 줄로 둔다 | 방 패널은 개체마다 `공격` 버튼과 `instanceId`를 단다. 묶으면 개체 지목이 사라진다. 같은 이름 묶음을 하지 않는 선례(`items/all.ts` D3)와 같다. 봐 방 결과만 묶으면 같은 방이 두 모양으로 보인다 |
| D2 방 목록 몬스터 문구 | 방 목록은 이름을 유지하고, 원본 `description`은 `봐 <몬스터>`가 보인다 | 원본 방 목록의 묘사 문장(예: "억세보이는 노동자가 서있습니다.")은 버튼 행 라벨로 길고, 개체 묘사는 봐가 제공한다. `world-view.md`의 "근사" 제약을 의도된 차이로 고쳐 적는다 |
| D3 게시판·지도 두루마리 | SP_BOARD(`list_board`)·SP_MAPSC(`special_obj`, special1.c)는 일반 아이템 묘사로 처리한다 | 게시판은 E7(#37) 범위, 지도 파일(`OBJPATH`)은 이식되지 않았다 |
| D4 사람 묘사·결혼 | 사람 `description`은 빈 문자열, PMARRI 문구는 내지 않는다 | 포트 캐릭터에 묘사 필드·결혼 상태가 없다. 묘사 설정 명령은 범위 밖이다 |
| D5 몬스터 `description` | `CreatureInstance`의 선택 필드 | 다수 테스트 픽스처가 인라인 리터럴이다(`keys`·`carry` 선례). 팩토리가 항상 채운다 |
| D6 프로토콜 | `PROTOCOL_VERSION`을 다음 값으로 올린다(develop 현재 36). 병렬 토픽과 충돌하면 나중에 병합하는 쪽이 한 번 더 올린다 | 명령·이벤트 variant가 늘어난다(상위 D4) |
| D7 사람 정렬 쿼크 | 사람 갈래의 광채·부상 조건을 원본 그대로 옮긴다 | 오라클 이식 원칙. 사람 성향은 현재 1·2 인코딩(#123)이라 값을 그대로 판정에 넣는다 |

## 5. Non-goals

- 누구·사용자검색(다른 하위 토픽), 게시판 목록, 지도 두루마리 파일 보기.
- 광원·어둠 방 게이트와 인자 없는 봐의 실명 문구(`display_rom`, #129), 방 목록의 몬스터 교전 줄(room.c:705-716).
- `(xN)` 묶음과 방 목록 묘사 문장(D1·D2), 이름 서수 정렬(#137), 묘사 설정 명령.

## 6. Open Questions

없음.

## 7. Related Documents

- 원본 `legacy/muhan/src/command2.c:34`(look), `room.c:503·736`(display_rom·find_ext), `object.c:174`(list_obj), `creature.c:668`(consider), `command3.c:637`(equip_list), `special1.c`(special_obj), `mtype.h`
- `docs/specs/info-commands.md`, `docs/specs/world-view.md`, `docs/specs/transport-protocol.md`, `docs/topics/info-commands/spec.md`
- `packages/server/src/world/findExit.ts`, `world/roomTargetResolvers.ts`, `world/roomView.ts`, `world/creatureFactory.ts`, `items/carriedTargetResolver.ts`, `ws/infoDeps.ts`, `ws/handlers/infoCommand.ts`
- `packages/client/src/commandLine/interpretInfoCommand.ts`, `components/describeInfoEvent.ts`, `components/wearSlots.ts`
