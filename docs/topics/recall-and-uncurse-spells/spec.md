# 축지법·저주해소 — 플레이어 시전·아이템·몬스터 대화 시전 Spec

**Status**: Confirmed
**Date**: 2026-12-23
**Author**: @mario
**Issue**: #405

> **Scope**: 원본 주문 축지법(`teleport`, `magic4.c:262-386`)과 저주해소(`remove_curse`, `magic6.c:216-308`)를 지원 주문 표에 더해 플레이어 시전(자신·같은 방 사람), 물약·두루마리·막대, 몬스터 대화 시전에서 함께 쓴다. 귀환·소환을 비롯한 나머지 미이식 주문 6종은 다루지 않는다(§5).

## 1. Overview

### 1.1 Background

두 주문은 카탈로그에 이름과 학습 레벨만 있다. 시전하면 게이트 ⑥이 "아직 쓸 수 없는 주문입니다."로 거부하고(`ws/castGates.ts`), 이 주문을 담은 아이템도 같은 문구로 거부한다(`items/itemSpell.ts` `UNPORTED_ITEM_SPELLS`). 몬스터 대화는 응답 줄만 내고 끝난다(`talk/monsterCast.ts`의 `unported` 갈래).

원본 인용은 `legacy/muhan/src/<파일>:<줄>`이고 줄 번호는 UTF-8 변환본과 같다. 포트 경로는 `packages/server/src/`에서 시작하며, 다른 패키지는 이름을 적는다.

#### 1.1.1 축지법 `teleport`(magic4.c:262-386)

| # | 줄 | 판정·동작 | 문구 |
|---|---|---|---|
| T1 | :278-281 | CAST이고 도력 < 20 | 당신의 도력이 부족합니다. |
| T2 | :283-286 | CAST이고 습득하지 않음 | 당신은 아직 그런 주술을 터득하지 못했습니다. |
| T3 | :287-291 | `spell_fail` 실패(경로와 무관하게 굴린다). CAST면 도력 20을 쓴다 | 당신의 주문이 실패했습니다. |
| T4 | :294-304 | 대상 없음 → 자신. CAST면 도력 20, **모든 경로에서** 방에 알린다 | 방 `%M이 공간이동술을 사용하여 어디론가로 사라졌습니다.` |
| T5 | :306-317 | 목적지 추첨(§1.1.2) | — |
| T6 | :319-322 | 방 이동 뒤 성공 | 도착 방에 `%M%j 도착하였습니다.`(`room.c:37-40`), 본인에게 새 방 표시 |
| T7 | :328-331 | 대상 있음 + 물약 | 그 물건은 자신에게만 사용가능합니다. |
| T8 | :333-340 | 같은 방 **플레이어** 목록에서 못 찾음 | 그런 사람이 존재하지 않습니다. |
| T9 | :341-347 | 대상이 보마진(PRMAGI)이고 시전자 레벨 < 128이며 `(⌊(시전자 레벨+3)/4⌋ − ⌊(대상 레벨+3)/4⌋) × 10 < 50` → 저항. CAST면 도력 20, 반환 0 | 시전자 `%M을 공간이동 시키기엔 당신의 주문이 너무 약합니다.`, 대상 `%M이 공간이동술을 사용하여 당신을 이동 시키려 합니다.` 방에는 알리지 않는다 |
| T10 | :349-379 | 도력 20 → 시전자·대상·방 문구 → 추첨 → 대상 이동 | 대상 `당신의 몸이 안개에 휩싸이며 어디론가로 이동됩니다.` |

클래스 제한, 전투 중 판정, 그룹 판정, 출발 방 플래그 판정, 안전 방·선악 판정이 없다. 따르는 사람은 함께 움직이지 않는다.

#### 1.1.2 목적지 추첨(:306-317, :360-374)

`mrand(1, RMAX-1)`로 1~8999(`mtype.h:58` RMAX 9000)에서 뽑고, 아래 중 하나라도 걸리면 다시 뽑는다. 상한 없는 반복이다.

1. 방 파일이 없다(`files2.c:64-97` `load_rom` −1).
2. 방에 RNOTEL(12, `mtype.h:313`)이 있다.
3. 방 `lolevel` > **시전자** 레벨.
4. 방 `hilevel`이 0이 아니고 **시전자** 레벨 > `hilevel`.

타인 시전에서도 대상이 아니라 시전자의 레벨을 본다. 인원 제한, 대련장, 패거리·기혼 전용 플래그는 보지 않고, 출발 방이 다시 뽑힐 수 있다.

기준 월드 실측(`data/world/rooms.json`): 방 2341개(번호 0~9000) 가운데 RNOTEL이 792개다. 번호 1~8999이고 RNOTEL이 없는 방은 1547개이고, 레벨 제한이 있는 방은 그중 셋이다(9 `지하감옥의 틈새`·1073 `감옥`은 하한 50, 1008 `치료소`는 상한 20). 그래서 후보 수는 레벨 1~20에서 1545, 25에서 1544, 50 이상에서 1546이다.

- 패거리 전용(RONFML) 33개, 기혼 전용(RONMAR) 107개, 1인 방(RONEPL) 43개는 모두 RNOTEL도 켜져 있어 후보에 들지 않는다.
- 후보에는 대련장 플래그 방 하나(1060)와 출구 없는 방 72개가 있다. 출구 없는 방에서는 `귀환` 명령으로 나온다(전투·그룹이 아니면 늘 된다, `world/recall.ts`).

#### 1.1.3 저주해소 `remove_curse`(magic6.c:216-308)

| # | 줄 | 판정·동작 | 문구 |
|---|---|---|---|
| R1 | :228-231 | CAST이고 도력 < 18 | 당신의 도력이 부족합니다. |
| R2 | :233-236 | CAST이고 습득하지 않음 | 당신은 아직 그런 주문을 터득하지 못했습니다. |
| R3 | :237-241 | `spell_fail` 실패(경로 무관). CAST면 도력 18 | 당신의 주문이 실패했습니다. |
| R4 | :245-265 | 자신. CAST·두루마리·막대는 시전 문구와 방 통지, 물약은 본인 문구만 | 물약 `물건안에 담겨있던 성스러운 기운이 당신의 저주를 풀어줍니다.` |
| R5 | :270-282 | 물약 + 대상, 같은 방 플레이어를 못 찾음 | 그런 사람이 존재하지 않습니다. |
| R6 | :284-302 | 대상 시전. 시전자·대상·방 문구 | 대상 `당신의 몸에서 저주가 물러가는 것이 느껴집니다.` |

효과(:259-262·296-299)는 **착용 칸 20개**(`ready[MAXWEAR]`)에 있는 물건의 OCURSE(22, `mtype.h:498`)를 끄고 공포(PFEARS 43)를 끄는 것이다. 바뀌는 것은 물건 개체이고 원형은 그대로다. 들고만 있는 저주 물건은 풀리지 않는다. 풀 것이 없어도 성공이다. 저항 판정이 없다.

OCURSE를 읽는 이식된 곳은 벗기 거부와 `모두` 벗기 제외(`items/equip.ts`), 무기 불발 낙하 제외(`combat/resolveAttack.ts`), 사망 낙하 제외(`items/deathDrop.ts`)다. **기준 데이터에는 OCURSE가 켜진 물건이 없다**(`objects.json`·`rooms.json` 전수 0개). 원본에서 저주를 거는 `curse`(`magic6.c:310~`)는 주문표에 없다. 그래서 지금 월드에서 눈에 보이는 효과는 공포 해제이고, 저주 해제는 운영으로 넣은 물건에서만 드러난다.

#### 1.1.4 시전 공통 규칙

- 직접 시전은 성공(반환 1)일 때만 대기 3초(불제자·도술사·초인) 또는 5초를 건다(`magic1.c:104-112`). 실패와 저항은 걸지 않는다.
- 두루마리·막대는 명령 단계에서 `spell_fail`을 한 번 더 굴린다(`magic1.c:456·761`). 반환 0이면 물건을 쓰지 않는다(`:476·647·802`). 포트 아이템 명령이 이미 같다.
- 물약의 "먹었습니다" 방 통지는 효과 뒤의 방 번호로 나간다(`magic1.c:652`). 축지법 물약이면 도착 방이다.

#### 1.1.5 이 주문이 든 아이템

`classifyItemSpell`이 다루는 물약 76·두루마리 53·막대 37개 가운데 일곱이다.

| 원형 | 종류 | 주문 |
|---|---|---|
| 143 축지혼서 | 두루마리 | 축지법 |
| 145 힘의 지팡이, 165 빛나는 장신구 | 막대 | 축지법 |
| 504 임시4(충전 0), 602·603 임시3 | 물약 | 축지법 |
| 324 저주해소비전 | 두루마리 | 저주해소 |

무기 834 `파괴검`도 축지법 번호를 담지만 물약·두루마리·막대가 아니라 이 경로에 닿지 않는다. 두루마리·막대는 방과 몬스터 소지품에 실제로 놓여 있다.

#### 1.1.6 몬스터 대화

원본 `talk_action` case 3(`command8.c:928-968`)은 몬스터를 시전자로 세우고 `cm.num = 3`, 대상 = 대화한 플레이어로 같은 함수를 부른다. 비공격 주문은 시전 전에 적 목록을 보고 `%M%j 당신에게 어떤 주문을 거는것을 거부했습니다.`로 끝낸다(`:956-959`). 도력이 그대로면 사과한다(`:964-967`).

| 대화 파일 | 몬스터 | 배치 | 시전자 값 |
|---|---|---|---|
| `타이-5` | 방 1057에 박힌 타이 | 있음 | class 0, 레벨 5, 도력 9898, 두 주문 습득 |
| `문주-99` | 템플릿 611 | 없음 | class 1, 레벨 99, 도력 200, 두 주문 습득 |

타이는 class 0이라 `spell_fail`이 없다(`magic8.c` 기본 갈래). 레벨이 5라 보마진이 걸린 플레이어는 언제나 저항한다(T9: 시전자 단계 2, 차이가 5에 닿지 않는다). 저항해도 도력 20을 쓰므로 사과는 없다.

### 1.2 Purpose

두 주문이 원본의 판정 순서·도력·목적지 규칙대로 세 경로에서 같은 코어로 동작하게 하고, 대화 시전 31종을 모두 실행해 #401이 남긴 차이를 없앤다.

### 1.3 Mergeable Unit Check

| 기준 | 판정 |
|---|---|
| 독립 배포 | 된다. 저장 스키마 변경이 없다. 와이어는 기존 효과 union에 kind 둘을 더한다 |
| 독립 되돌림 | 된다. 저장된 문서는 물건 `flags`와 `currentRoom` 값만 달라 옛 빌드가 그대로 읽는다 |
| 다른 PR과 독립 | 된다. 병행 `family-guild-membership`·#396과는 프로토콜 번호와 조립 파일 몇 줄만 겹친다(§3.8) |

목표를 묶는 근거: 두 주문은 같은 표와 실행기와 와이어 union을 쓴다. 나누면 프로토콜 번호를 두 번 올리고 같은 정확 일치 테스트를 두 번 고친다. 지원 주문 표에 행을 더하는 순간 아이템 분류도 같은 표를 읽어 열리므로(`magic/spellFamily.ts`), 아이템 경로를 빼려면 오히려 막는 코드가 필요하다. 대화 시전은 플레이어 시전 코어가 없으면 할 수 없다.

## 2. Goals

- **G1** 축지법을 자신과 같은 방 플레이어에게 시전한다. T1~T10의 순서와 문구, §1.1.2의 목적지 규칙을 지킨다(차이는 §3.9).
- **G2** 저주해소를 자신과 같은 방 플레이어에게 시전한다. 대상의 착용품 저주와 공포가 풀리고 저장된다.
- **G3** §1.1.5의 일곱 아이템이 같은 실행기로 동작한다. 저항이면 소비하지 않는다.
- **G4** 몬스터 대화의 두 주문이 대화한 플레이어에게 걸린다. 적대 플레이어는 거부 줄을 받는다.
- **G5** 본인·대상·관찰자가 결과를 보고, 이동한 사람은 도착 방 화면을 받는다.
- **G6** 기준 문서 `monster-talk.md`의 알려진 차이와 범위 밖 항목을 비롯해 §3.10의 문서가 구현과 맞는다.

## 3. Architecture

### 3.1 구성 요소

| 파일 | 변경 |
|---|---|
| `packages/shared/src/protocol/magicEvents.ts` | `supportEffectSchema`에 kind 둘(§3.6) |
| `magic/supportSpells.ts` | 행 둘, 효과 종류 `teleport`·`uncurse` |
| `magic/castSupport.ts` | `cure`처럼 회복 디스패치 전에 두 효과를 돌려준다 |
| `world/roomFlags.ts` | `RNOTEL = 12` |
| `world/teleport.ts` (신규, 순수) | 후보 방 목록, 추첨, 저항 판정 |
| `ws/relocateByTeleport.ts` (신규) | 재배치 → 위치 저장 → 도착 방 화면 |
| `items/uncurse.ts` (신규, 순수) | 착용품의 OCURSE를 끈 새 소지품과 바뀐 문서 목록 |
| `ws/applySupportEffect.ts` | `uncurse` 반영 |
| `ws/handlers/executeSupportSpell.ts` | `teleport` 갈래(§3.4). 갈래 본체가 커지면 `executeTeleport.ts`로 뺀다 |
| `ws/handlers/combatHandlerDeps.ts`·`ws/castWiring.ts`·`ws/combatCommandDeps.ts`·`ws/liveWorldWiring.ts` | 새 묶음 `spellWorld`(§3.5) |
| `items/itemSpell.ts` | `UNPORTED_ITEM_SPELLS` 8종 → 6종 |
| `ws/handlers/itemUseDrink.ts` | 소비 관찰 통지를 효과 뒤의 방으로(§3.7) |
| `talk/monsterCast.ts`·`ws/handlers/talkCast.ts`·`ws/talkDeps.ts` | 31종 실행(§3.7) |
| `packages/client/src/components/` `describeEvent.ts`·`itemUseMessages.ts`·`describeTalkCast.ts` | 효과·저항 문구(§3.6) |

게이트 ①~⑧(`ws/castGates.ts`), 시전 핸들러(`cast.ts`·`castSupport.ts`), 아이템 판정(`itemUseCommon.ts`)은 표를 읽으므로 분기를 더하지 않는다. 낡은 주석만 고친다. `ws/handlers/talk.ts`는 바꾸지 않는다.

### 3.2 지원 주문 표의 두 행

| 필드 | 축지법 STELEP | 저주해소 SREMOV |
|---|---|---|
| `manaCost` | 20 | 18 |
| `gateOrder` | `mana` → `knowledge` | `mana` → `knowledge` |
| `allowedClasses` | 없음(제한 없음) | 없음 |
| `failClasses`·`potionFailExempt` | `'all'`·`false` | `'all'`·`false` |
| `targeting` | `single` | `single` |
| `itemPreGates` | 빈 배열 | 빈 배열 |
| `itemNotice.self` | 두루마리·물약·막대 모두 `cast`(D9) | 두루마리·막대 `cast`, 물약 `item` |
| `itemNotice.other` | 모두 `cast` | 모두 `cast` |
| `effect.kind` | `teleport` | `uncurse` |
| 문구 `mana`·`knowledge`·`noTarget` | T1·T2·T8 | R1·R2·R5 |

자기 이름 지목은 자기 시전이고, 몬스터 지목·투명한 사람·체력 0인 사람은 대상 없음이다. 지원 주문의 기존 `single` 규칙을 그대로 쓴다(`resolveSupportTarget`).

### 3.3 목적지와 저항 — `world/teleport.ts`

- `teleportCandidates(rooms, casterLevel)`: §1.1.2의 네 조건을 통과한 방 목록. 번호 1~8999만 본다.
- `pickTeleportRoom(candidates, rng)`: 비었으면 `undefined`, 아니면 `rng(1, n)` 한 번으로 고른다(D3).
- `isTeleportResisted({ casterLevel, targetLevel, targetFlags })`: T9.

세 함수는 입력을 바꾸지 않는다. `rng`는 시전 deps의 전투 굴림 seam을 넘겨받는다.

### 3.4 실행 순서

**저주해소**는 지금의 지원 주문 순서를 그대로 탄다. `applySupportEffect`의 `uncurse` 갈래는 라이브 엔트리를 다시 읽어 다음을 한다.

1. 착용품(`equipped`) 가운데 OCURSE인 문서만 새 문서로 바꾼다. 컨테이너 안과 미착용품은 보지 않는다.
2. `clearFear`로 공포를 지운다. 체력·도력은 등록 전투상태 값을 유지한다.
3. 새 소지품과 문서를 한 번에 `register`하고 `refreshCombatState`로 무기 플래그와 P-flag를 다시 만든다.
4. 바뀐 물건마다 `markObjectDirty` 1회. 바뀐 것이 없으면 부르지 않는다. 캐릭터 저장 표시와 `character:stats`는 기존 규칙이다.

소지품 화면은 저주 여부를 싣지 않으므로(`inventoryItemViewSchema`) 소지품 이벤트는 보내지 않는다.

**축지법**은 `executeSupportSpell` 안에서 다음 순서다.

1. 시전자 레벨로 후보를 구한다. 비었으면 도력을 쓰기 전에 `error{internal}`로 끝낸다(D3).
2. 전투상태 등록 → `castSupport`(도력 → `spell_fail`). 실패면 지금의 `failed` 응답이다.
3. 시전자 도력 반영. 대상이 다른 사람이면 대상의 현재 문서에서 합성한 플래그로 저항을 본다.
4. **저항**: 대상에게 `magic:received`, 시전자에게 `magic:cast`를 `resisted: true`로 보낸다. 시전자는 `failed` 갈래처럼 `finishCaster`를 거쳐 도력 차감을 확정하고 `character:stats`를 함께 받는다. 관찰자 통지와 이동이 없고 `succeeded: false`다. 그래서 대기시간도 아이템 소비도 없다.
5. **성공**: 목적지를 뽑는다 → 시전자 문서 확정 → 대상에게 `magic:received` → 출발 방 관찰자에게 `magic:observed` → `relocateByTeleport`.
6. 응답은 `[magic:cast, character:stats]`이고, 자기 시전이면 도착 방 `world:room`이 뒤따른다. 다른 사람을 옮겼으면 그 사람에게 `world:room`을 따로 보낸다.

`relocateByTeleport(deps, moverId, source, destination)`은 귀환 핸들러의 6·8단계와 같다. `relocateOccupant(…, { exitless: true })` → 라이브 재조회 → `currentRoom`을 바꾼 새 문서 `register` → 캐릭터 저장 표시 → `projectRoomView`. 재조회 실패는 `error{internal}`이고 귀환과 같은 알려진 한계를 갖는다. 목적지가 출발 방이어도 같은 순서로 다시 들어간다(귀환 선례).

### 3.5 의존 묶음 `spellWorld`

`CastHandlerDeps`에 필드 하나를 더한다.

| 필드 | 출처 |
|---|---|
| `spellWorld.relocate` | 이동 묶음의 `tryMoveDeps`와 같은 참조 |
| `spellWorld.rooms` | `() => Iterable<RoomNode>`, 월드 그래프의 방 전체 |
| `spellWorld.markObjectDirty` | 아이템 명령 묶음의 `markObjectDirty`와 같은 참조 |

`createCastDeps`가 인자로 받아 싣고 새 인스턴스를 만들지 않는다. `ItemUseDeps`의 기존 `relocate`·`markObjectDirty`는 그대로 두며 같은 참조임을 조립 테스트로 고정한다. `TalkHandlerDeps`는 `spellWorld`를 부분집합에 더한다.

### 3.6 와이어와 문구

`supportEffectSchema`에 kind 둘을 더한다. 새 이벤트 `type`은 없고 `events.ts`·`commands.ts`는 바뀌지 않는다.

| kind | 필드 | 실리는 곳 |
|---|---|---|
| `uncurse` | 없음 | `magic:cast` restored, `magic:received`, `talk:replied` support |
| `teleport` | `resisted: boolean` | 위와 같다 |

`magic:cast` restored에 refine을 더해 `resisted: true`는 `target.kind`가 `player`일 때만, 두 kind의 `target`은 `room`이 아닐 때만 받는다. 옛 클라이언트가 새 kind를 거부하므로 `PROTOCOL_VERSION`을 올린다. 번호는 **병합 시점의 develop + 1**이다. 패거리가 76으로 먼저 병합되고 다른 병합이 없으면 77이다. develop이 앞서면 늦게 병합하는 쪽이 `version.ts` 단락, 버전 테스트 둘, `transport-protocol.md`의 번호를 다시 매긴다.

| 상황 | 표시 |
|---|---|
| `describeSupportEffect` teleport | 몸이 안개에 휩싸이며 어디론가로 이동됩니다. |
| `describeSupportEffect` uncurse | 몸에서 저주가 물러가는 것이 느껴집니다. |
| 저항, 시전자 | `{대상}을(를) 공간이동 시키기엔 당신의 주문이 너무 약합니다.` |
| 저항, 대상(시전·대화 공통) | `{시전자}이(가) 공간이동술을 사용하여 당신을 이동 시키려 합니다.` 투명 시전자는 기존 `actorSubject(null)` 관례대로 `누군가가` |
| 저주해소 물약(`notice: item`) | R4 물약 문구 |

성공 줄의 앞부분은 지금의 `당신은 축지법 주문을 자신에게 걸었습니다.` 꼴을 쓴다. 저항이면 이 앞부분을 붙이지 않는다. `describeEvent.ts`는 757줄이라 저항 문구 함수는 새 파일 `teleportMessages.ts`에 둔다.

### 3.7 아이템과 대화

**아이템**: `UNPORTED_ITEM_SPELLS`에서 두 주문을 빼면 분류가 `support`로 바뀌고 기존 실행 경로를 탄다. 소비는 실행 뒤 라이브 엔트리를 다시 읽으므로(`destroyUsedItem`) 옮긴 위치와 푼 저주를 덮어쓰지 않는다. 물약의 관찰 통지는 `deps.resolveRoom(캐릭터 id)`로 효과 뒤의 방을 다시 읽어 보낸다(§1.1.4).

**대화**: `TALK_CAST_SPELLS`가 31종이 되면 `planTalkCast`의 적대 거부가 미이식 판정에 막히지 않는다. 순서와 `unported` 갈래는 그대로 둔다. 자원에 없는 카탈로그 주문이 오면 여전히 아무 줄도 내지 않는다. 실행기는 `runSupport`에서 갈래를 나눈다.

- 저주해소: 지금의 지원 갈래 그대로다. `applySupportEffect`가 플레이어에게 반영한다.
- 축지법: 후보가 비었으면 시전 전에 `error{internal}`만 덧붙이고 사과하지 않는다. `castSupport` 뒤 저항을 보고, 저항이면 본인 행동만 `resisted: true`로 싣는다. 성공이면 목적지를 뽑고 `relocateByTeleport`를 `afterResponse`에 싣는다.

`talk.ts`는 `afterResponse`가 있으면 관찰자 통지와 `talk:replied`를 먼저 보낸 뒤 부른다. 그래서 응답 줄 → 주문 줄 → 이동 → 도착 방 화면이라는 원본 순서가 핸들러 수정 없이 나온다. 도착 방 화면은 `sendToCharacter`로 보낸다.

### 3.8 병행 작업과 공유 파일

| 파일 | 겹치는 토픽 | 자리 |
|---|---|---|
| `protocol/version.ts`, 버전 테스트 둘 | 둘 다 | §3.6 재번호 규칙 |
| `ws/talkDeps.ts` | #396 | `Pick` 한 줄, 조립 한 줄. 시전 필드 묶음 끝에 넣는다 |
| `ws/liveWorldWiring.ts`(601줄)·`ws/combatCommandDeps.ts` | 패거리 | `assembleCombatCommands` 인자 |
| `ws/handlers/talk.ts` | #396 | 건드리지 않는다 |

기존 파일은 800줄 상한을 넘지 않고 새 파일은 400줄 미만이다.

### 3.9 원본과의 알려진 차이

| 차이 | 원본 | 포트 |
|---|---|---|
| 목적지 추첨 | 될 때까지 다시 뽑는다. 후보가 없으면 서버가 멈춘다 | 후보에서 한 번 뽑는다. 확률은 같다(D3) |
| 대상 없음 | 실패 굴림 뒤라 실패하면 도력을 쓴다 | 대상 해석이 먼저라 도력을 쓰지 않는다(지원 주문 공통) |
| 자기 이름 지목 | 타인 시전 문구가 두 줄 나온다 | 자기 시전이다(지원 주문 공통) |
| 주문별 묘사 줄 | 있음 | 공통 줄(`magic.md` D9) |
| 자기 시전의 도착 순서 | 시전 문구 → 이동 | 도착 방 사람은 같고, 본인은 결과·능력치·새 방 순으로 받는다 |
| 다른 사람을 옮긴 시전자 화면 | 시전 문구가 먼저 | 대상이 나갔다는 방 이벤트가 시전 결과보다 먼저 온다. 반환 이벤트는 핸들러가 끝난 뒤 나가기 때문이다 |
| 대화 시전의 이름 탐색 | 플레이어 이름으로 찾는다 | 늘 대화한 플레이어다(`monster-talk.md` D23) |

### 3.10 테스트 계획과 기준 문서

**새 테스트**

- `world/teleport.test.ts`: 네 조건의 경계(레벨 = `lolevel`, = `hilevel`, `hilevel` 0, 번호 0·1·8999·9000), 빈 후보, 저항 경계(단계 차 4·5, 레벨 127·128, 보마진 없음). `teleport.property.test.ts`: 임의 월드에서 뽑힌 방은 늘 네 조건을 만족하고, 1~n 굴림이 후보 전체를 덮는다. `teleport.realData.test.ts`: §1.1.2의 후보 수, RONFML·RONMAR·RONEPL 방이 후보에 없음.
- `items/uncurse.test.ts`: 착용 저주품만 바뀐다. 미착용·컨테이너 안·저주 없는 물건은 같은 참조다. property로 OCURSE 밖 비트가 그대로임을 본다.
- `executeSupportSpell`·`applySupportEffect` 케이스: 저주해소 뒤 벗기가 된다, 공포가 사라진다, 바뀐 물건만 저장 표시한다, 전투 중 체력이 되돌아가지 않는다. 축지법은 송신 순서, 저항 때 대기시간·소비·관찰 통지 없음, 실패 때 이동 없음, 후보 없음 때 도력 불변.
- 게이트 케이스는 선행 게이트를 모두 통과하는 입력으로 만든다(다층 가드 원칙).
- 아이템: 축지혼서·힘의 지팡이·저주해소비전 성공 소비, 저항한 두루마리 미소비, 축지법 물약의 관찰 통지가 도착 방으로 감.
- 대화: 적대면 `castRefused`이고 도력 불변, 저항이면 사과 없음, 응답 → 방 화면 순서, 침묵·실명과 무관.
- 실소켓 통합 1개: A가 B에게 축지법 → B가 `world:room`을 받고 저장된 `currentRoom`이 바뀜. 저주 착용품을 심은 캐릭터가 저주해소 뒤 벗고, 다시 접속해도 풀려 있음. Playwright는 더하지 않는다.

**깨지는 기존 테스트**(grep으로 확인)

| 파일 | 고정 값 | 바꿀 값 |
|---|---|---|
| `magic/supportSpells.test.ts` :33·:283 | 키 8종, `noTarget` 행 7 | 10종, 9 |
| `magic/spellFamily.test.ts` :33·:45 | 축지법 미분류, 48종 | 대표를 귀환으로, 50종 |
| `items/itemSpell.test.ts` :16·:21·:33-47·:68-72 | 미이식 8, 계열 48 | 6, 50 |
| `items/itemSpell.realData.test.ts` :31-33·:49-60 | 미이식 23, 지원 43 | 16, 50 |
| `talk/monsterCast.test.ts` :126-133·:279-281 | 두 주문 `unported`, 29종 | 실행 계획, 31종. `unported` 대표는 귀환 |
| `talk/talkCast.realData.test.ts` :118-123·:127-163 | 두 주문 제외, 무출력 4(배치 2), 지원 2(배치 1) | 전체 31종, 무출력 0, 지원 6(배치 3) |
| `ws/handlers/talkCast.buffDebuff.test.ts` :185, `talkCast.property.test.ts` :27, `talk.cast.test.ts` :231 | 두 주문은 무출력 | 귀환 또는 없는 주문 |
| `ws/castGates.test.ts` :162-180·:359, `ws/debuffCastGates.test.ts` :616, `ws/handlers/cast.gates.test.ts` :317, `cast.test.ts` :479 | 축지법이 미연결 대표 | 귀환 |
| `ws/handlers/itemUse{Zap,Read,Drink,Common}.test.ts` | 축지법이 미이식 대표 | 귀환 |
| `magic/castSupport.test.ts` :318 | 축지법 번호로 "핸들러 없음" 예외 | 귀환 |
| `ws/castWiring.test.ts` :22 | 키 = 공격 deps + `wallClockSec` | `spellWorld` 추가 |
| `protocol/version.test.ts` :6, `protocol/index.test.ts` :97 | 75(패거리 병합 뒤 76) | §3.6 |

`events.magic.test.ts` :142는 `cure` status `curse`를 거부하는 케이스다. 저주해소가 별도 kind라 그대로 통과한다. `magic/instantEffects.test.ts`의 seam 라벨 테스트도 그대로 둔다. 시전 deps를 손으로 만드는 픽스처는 `spellWorld` 누락이 타입 검사에서 드러난다.

**기준 문서**

| 문서 | 바꿀 곳 |
|---|---|
| `monster-talk.md` | 알려진 차이의 축지법·저주해소 행 삭제, 범위 밖 첫 항목 삭제, D24·D31, 실데이터 분류 표, 갈래 표, 송신 순서 |
| `magic.md` | 지원 주문 표 두 행과 "8종" 서술, 축지법 이동 순서, 아이템 경로와 범위 밖의 미이식 6종 |
| `magic-progression.md` | G7 seam 설명에서 두 주문이 연결됐다는 한 줄 |
| `items-equipment.md` | `unported` 행 6종, 저주를 푸는 방법 |
| `movement-rooms.md` | RNOTEL과 목적지 규칙 |
| `transport-protocol.md` | 직전 bump 행과 번호 |

### 3.11 예상 Story

1. 와이어 kind 둘, 프로토콜 번호, 클라이언트 문구.
2. `spellWorld` 조립, `world/teleport.ts`, `relocateByTeleport`.
3. 저주해소 행과 반영(직접 시전·아이템).
4. 축지법 행과 실행(직접 시전·아이템·물약 통지 방).
5. 대화 시전 31종과 실데이터 전수.
6. 실소켓 통합과 기준 문서.

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| D1 실행 자리 | 두 주문을 지원 주문 표의 행으로 넣는다. 새 계열을 만들지 않는다 | 대상(자신·같은 방 플레이어), 도력 차감, 실패 굴림, 통지 구조가 지원 주문과 같다. 새 계열은 게이트·시전·아이템·대화의 분기마다 갈래를 더한다 |
| D2 범위 | 플레이어 시전, 아이템, 대화를 한 PR로 한다 | 아이템 분류가 같은 표를 읽어 저절로 열린다(§1.3). 원본도 한 함수를 경로 인자로 나눠 쓴다 |
| D3 추첨 | 조건을 통과한 방 목록에서 균등하게 한 번 뽑는다. 후보가 없으면 도력을 쓰기 전에 내부 오류로 끝낸다 | 다시 뽑기와 확률이 같다. 원본의 상한 없는 반복은 단일 스레드 서버를 멈출 수 있다 |
| D4 이동 불가 방 | 원본대로 목적지의 RNOTEL과 레벨만 본다. 출발 방 플래그, 인원, 출구 유무는 보지 않는다 | 원본 :306-317. 사적인 방은 데이터에서 모두 RNOTEL이고, 출구 없는 방은 귀환으로 나온다 |
| D5 레벨 기준 | 타인 시전도 시전자 레벨로 방을 거른다. 몬스터가 시전하면 몬스터 레벨이다 | 원본 :364-370. 대상 레벨이 제한 밖인 방에 갈 수 있는 것도 원본과 같다 |
| D6 타인 시전 제한 | 동의, 안전 방, 선악, 전투 중 판정을 더하지 않는다. 막는 것은 보마진 저항뿐이다 | 원본에 없다. 귀환의 전투 거부는 귀환 명령의 규칙이다 |
| D7 저항 | 시전자와 대상에게만 알린다. 도력은 쓰고 대기시간·소비·관찰 통지는 없다 | 원본 :341-347이 문구 둘을 내고 0을 돌려준다 |
| D8 저주 저장 | 착용품 개체의 플래그를 끄고 물건 문서를 저장 표시한다. 원형과 미착용품은 그대로다 | 원본은 `ready[]`의 개체만 바꾸고 개체는 플레이어 파일에 저장된다 |
| D9 아이템 통지 | 축지법은 모든 경로에서 `cast` 통지를 쓴다 | 원본 :300이 경로를 보지 않고 방에 알린다. `item`으로 두면 방 통지가 사라진다 |
| D10 와이어 | `supportEffectSchema`에 kind 둘을 더한다. 새 이벤트 종류는 두지 않는다 | 기존 이벤트로는 저주 해제와 이동·저항을 구분할 수 없다. 이 union 하나가 시전·대상·대화 이벤트에 모두 실린다 |
| D11 저항 표현 | 별도 이벤트나 오류 대신 `teleport.resisted`로 싣는다 | 도력이 줄어 능력치를 함께 보내야 하고, 대상도 같은 사실을 받아야 한다. 디버프의 `resisted` 선례와 같다 |
| D12 이동 수단 | 귀환과 같은 `relocateOccupant` 출구 없는 문맥을 쓴다. 귀환 관찰 이벤트는 쓰지 않는다 | 원본도 `del_ply_rom`·`add_ply_rom`이다. 숨은 사람의 도착을 알리지 않는 규칙을 방 출입 방송이 이미 갖고 있다 |
| D13 통지 순서 | 관찰 통지를 이동보다 먼저 보낸다 | 원본이 문구를 먼저 낸다. 뒤집으면 관찰자가 이미 나간 사람의 주문을 본다 |
| D14 대화 이동 시점 | 이동을 `afterResponse`에서 한다 | 응답 줄이 방 화면보다 먼저여야 한다. 사망 처리와 같은 자리라 `talk.ts`를 고치지 않는다 |
| D15 적대·추종 | 옮겨도 출발 방 몬스터의 적 목록과 추종 관계를 지우지 않는다 | 원본에 정리 코드가 없다. 도망과 같다 |
| D16 `unported` 갈래 | 대화 계획에 남긴다 | 자원에 없는 카탈로그 주문이 데이터로 들어올 때의 방어선이다 |

## 5. Non-goals

- 귀환·소환·빙의·추적·천리안·전송 주문. 지금처럼 "아직 쓸 수 없는 주문입니다."로 거부한다. `귀환` 명령은 바꾸지 않는다.
- 저주를 거는 주문 `curse`(`magic6.c:310~`)와 저주 물건 데이터 추가. 원본 주문표와 데이터에 없다.
- 무기 834 `파괴검`에 담긴 번호의 발동.
- 도착 뒤 함정 발동. 이동 경로 전체의 후속 과제다.
- 운영자 순간이동(`dm1.c`), 월드 데이터의 RNOTEL 조정.
- 대화의 물건 주기와 임무(#396).
- 주문별 묘사 줄 원문 복원.

## 6. Open Questions

남은 질문이 없다. 추천안으로 닫은 것은 다음과 같다.

| # | 질문 | 결정 |
|---|---|---|
| Q1 | 다른 사람을 동의 없이 옮겨도 되는가 | 원본대로 둔다(D6) |
| Q2 | 출구 없는 방을 목적지에서 뺄까 | 빼지 않는다(D4) |
| Q3 | 와이어를 바꾸지 않고 할 수 있는가 | 없다. kind 둘로 줄인다(D10) |
| Q4 | 아이템 경로를 나눌까 | 함께 연다(D2) |

## 7. Related Documents

- 원본: `magic4.c:262-386`·`magic6.c:216-308`·`magic1.c:23-116·435-480·600-660·740-806`·`magic8.c:791~`(`spell_fail`)·`command8.c:928-968`·`room.c:21-74`·`files2.c:64-142`·`command3.c:487-583`·`creature.c:29-60`(`find_crt`)·`global.c:588·619`·`mtype.h:58·206·244·275·313·388·498`
- 이슈: #405, #401(대화 주문 행동), #396(임무 기록)
- [`magic.md`](../../specs/magic.md)·[`magic-progression.md`](../../specs/magic-progression.md) — 지원 주문 경로, 즉발 효과 seam
- [`monster-talk.md`](../../specs/monster-talk.md) — 대화 주문 행동
- [`movement-rooms.md`](../../specs/movement-rooms.md) — 재배치와 방 플래그
- [`items-equipment.md`](../../specs/items-equipment.md) — 아이템 사용, 저주와 벗기
- [`transport-protocol.md`](../../specs/transport-protocol.md) — 번호 규칙
