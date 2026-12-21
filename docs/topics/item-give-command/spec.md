# 줘 — 물건·금화 주기 Spec

**Status**: Draft
**Date**: 2026-12-21
**Author**: mario
**Issue**: #343 (partial)

> **Scope**: 이슈 #343 "물건 명령 — 줘·교환·태워·감정"의 네 동사 중 **`줘`(원본 `give`·`give_money`, `command8.c:28-193`) 하나**를 옮긴다. 같은 방 사람에게 미착용 소지품 하나를, 같은 방 사람이나 몬스터에게 금화를 원본 판정 순서·문구대로 건넨다. 두 캐릭터의 라이브 상태를 한 동기 블록에서 바꾸고, 물건은 objects 문서 한 건의 owner 교체로, 금화는 "더하는 쪽 먼저" 두 캐릭터 마킹으로 영속한다(D7·D8). 와이어는 명령 `item:give`·`item:giveGold`와 이벤트 `item:given`·`item:received`·`item:giveObserved`를 더하고 `PROTOCOL_VERSION`을 merge-base develop 값 + 1로 올린다(D14). `태워`·`소각`·`감정`·`교환`은 후속 토픽이다(§1.3, §5). 기준 문서는 새 `docs/specs/item-give.md`다. 토픽 이름은 분할 뒤 범위에 맞춰 `item-give-command`로 정했다. 스펙 확정 시점 develop(9a33e9ce)의 `PROTOCOL_VERSION`은 55라 이 토픽은 56으로 시작한다(병행 토픽 status-health-info-commands도 56 — 나중에 병합되는 쪽이 develop+1로 다시 매긴다).

## 1. Overview

### 1.1 Background

**동사는 클라이언트 동사 표에만 있다.** `packages/client/src/commandLine/oracleVerbTable.ts:145`에 `줘`→`give`가 있고 `packages/client/src/commandLine/interpretCommandLine.ts`의 `HANDLERS`에는 `give` 행이 없어 passthrough(`debug:echo`)로 간다. `docs/specs/command-line-verbs.md:128` 남는 passthrough 표가 `give`·`trade`·`burn`·`info_obj`를 #343에 배정했다. 서버 핸들러·와이어 명령이 없다.

**명령 테이블**(`legacy/muhan/src/global.c`, EUC-KR — `iconv -f euc-kr -t utf-8 -c`): `{ "줘", 47, give }`(:318). 파서(`command1.c:505-580`)는 마지막 단어를 동사로, 앞 단어를 인자로 둔다 — `사과 철수 줘`는 `str[1]="사과"`·`str[2]="철수"`, `사과 2 철수 줘`는 `val[1]=2`. 포트 토크나이저(`packages/client/src/commandLine/tokenizeCommandLine.ts`)가 같은 규칙을 이미 옮겼다(`ParsedArg.ordinal`).

#### 1.1.1 원본 판정 표 — `give`(command8.c:28-134)

| # | 단계 | 줄 | 원문(거부·결과) |
|---|---|---|---|
| 1 | 인자 2개 미만 | :42-45 | "누구에게 주시려구요?" |
| 2 | 첫 인자가 `냥`으로 끝나고 3바이트 이상 → `give_money` | :47-51 | (§1.1.2) |
| 3 | `find_obj(first_obj, str[1], val[1])` 실패(미착용 소지품만, OINVIS는 PDINVI만) | :53-59 | "당신은 그런것을 갖고 있지 않습니다." |
| 4 | 은신 해제 `F_CLR(PHIDDN)` — 3 통과 뒤, 이후 거부돼도 풀린 채 | :61 | — |
| 5 | `find_crt(first_ply, str[2], val[2])` → 없으면 `find_crt(first_mon, …)` → 둘 다 없음 | :63-75 | "그런 사람은 여기 없어요!" |
| 6 | 대상이 자신(`find_crt`는 본인을 건너뛰지 않는다) | :77-80 | "자신에게는 물건을 줄 수 없습니다." |
| 7 | 대상이 몬스터 | :81-84 | "그런 사람은 여기 없어요!" |
| 8 | `questnum && class < DM` | :86-89 | "임무에 관련되는 물건은 타인에게 줄 수 없습니다." |
| 9 | `ONEWEV && class < DM && key[2] != "이벤트"` | :90-95 | "이벤트 아이템은 타인에게 줄 수 없습니다." |
| 10 | 내용물 한 단계를 앞에서부터: 항목마다 `questnum` → `ONEWEV`(이벤트 열쇠 예외 없음), `class < DM` | :97-108 | "임무에 관련되는 물건이 들어있으면 타인에게 줄 수 없습니다." / "이벤트 아이템이 들어있으면 타인에게 줄 수 없습니다." |
| 11 | 받는 사람 `weight_ply + weight_obj(obj) > max_weight` 또는 `count_inv(-1) > 150` | :110-117 | "%S%j 더이상 가질 수 없습니다."(`%S`=받는 사람 이름 원문, `"0"`=은/는) |
| 12 | 이동 `del_obj_crt` → `add_obj_crt` | :119-120 | — |
| 13 | `NODUPLE`이면 두 사람 즉시 저장 | :122-125 | — |
| 14 | 본인 · 받는 사람 · 방(두 사람 제외) | :127 · :128 · :129-130 | "당신은 %M에게 %1i%j 줍니다."(`"3"` 을/를) · "%M%j 당신에게 %1i%j 줍니다."(`"1"` 이/가) · "%M이 %M에게 %1i%j 줍니다."(주어 조사 `이` 고정) |

#### 1.1.2 원본 판정 표 — `give_money`(command8.c:143-193)

| # | 단계 | 줄 | 원문 |
|---|---|---|---|
| 1 | `amt = atol(str[1]) < 1` | :155-158 | "돈의 단위는 음수가 될수 없습니다." |
| 2 | `amt > gold` | :160-163 | "당신은 그만큼의 돈을 가지고 있지 않습니다." |
| 3 | `find_crt(first_ply, str[2], val[2])`가 없거나 **자신**이면 같은 질의·서수로 `find_crt(first_mon, …)` → 없음 | :165-177 | "그런 사람은 여기 없어요!" |
| 4 | `crt->gold += amt; ply->gold -= amt` — 받는 쪽 형식 검사 없음(몬스터도 받는다) | :179-180 | — |
| 5 | `NODUPLE` 즉시 저장(받는 쪽이 사람일 때만) | :182-185 | — |
| 6 | 본인 · 받는 사람 · 방(두 사람 제외) | :186 · :188-189 · :190-191 | "당신은 %M에게 %ld냥을 주었습니다." · "%M%j 당신에게 %ld냥을 주었습니다." · "%M%j %M에게 %ld냥을 주었습니다." |

`give_money`에는 은신 해제·무게·개수·임무 검사가 없다. 이름 표시(`misc.c:128-148 crt_str`): 사람은 이름 뒤에 `님`을 붙이고(`%M`, CAP 없음), 투명(PINVIS)한 사람을 PDINVI 없는 사람이 보면 `누군가`다. 몬스터는 이름 그대로다. `broadcast_rom2`(`io.c:1027-1043`)는 두 fd를 뺀 방 전원에게 보낸다.

#### 1.1.3 포트 현황 (develop 08e1e8b1, `PROTOCOL_VERSION` 54)

| 재사용 대상 | 위치 | 쓰임 |
|---|---|---|
| 미착용 소지품 해석(`find_obj` 1단, OINVIS 게이트) | `packages/server/src/items/drop.ts` `resolveUnwornTarget` | 3행 |
| 같은 방 사람 리졸버(접두·서수, 투명 제외, 본인 포함) | `packages/server/src/world/roomTargetResolvers.ts` `createRoomPlayerResolver` — 시전 deps `resolveRoomPlayer` | 5·6행, 금화 3행 |
| 같은 방 몬스터 리졸버 | 같은 파일 `resolveRoomCreature` — 시전 deps `resolveRoomCreature` | 금화 3행 |
| 소지 상태·한도 | `packages/server/src/items/carryState.ts` `carryState`, `packages/shared/src/economy/carry.ts` `canCarry(…, 'give')`(150개·`maxWeight`, 둘 다 strict `>`) | 11행 |
| 금화 이동 | `packages/server/src/economy/moneyService.ts` `giveMoney`(미사용 상태로 있음)·`isAddableAmount` | 금화 4행 |
| owner 교체 영속 | `packages/server/src/ws/handlers/bankVaultTrade.ts`(보관·받아 — `markObjectDirty({...doc, owner})`, register 전 `objectSchema` 검증) | D7 |
| 마킹 순서 계약 | `docs/specs/save-policy.md` #224 D8 "더하는 쪽 먼저"·`markCharacterDirtyRelocating` | D8 |
| 같은 방 사람 대상·관찰자 선례 | `packages/server/src/ws/handlers/teach.ts`(대상 통지 이름 `null`, 투명 당사자를 못 보는 관찰자 건너뜀), `packages/server/src/ws/observerBroadcast.ts` `broadcastToObservers`(`alsoExclude`·`subjectIds`) | D13·D17 |
| 인벤 삽입 순서 | `packages/server/src/items/inventoryOrder.ts` `insertByInventoryOrder` | 12행 |
| 입력란 냥·서수·절단 | `packages/client/src/commandLine/argForms.ts` `isMoneyWord`·`parseAtolAmount`·`toArgNameForm` | D12 |

몬스터 `CreatureInstance.gold`(`packages/shared/src/worldGraph.ts:117`)는 처치 드롭(`packages/server/src/combat/deathDistribution.ts:154`)이 읽지만 라이브 쓰기 경로가 없다.

### 1.2 Purpose

입력란 `<물건> <사람> 줘`·`<금액>냥 <사람|몬스터> 줘`(각 인자에 서수 가능)가 원본 `give`·`give_money`의 판정 순서·문구로 동작하고, 두 캐릭터의 소지품·금화가 라이브와 저장소 모두에서 보존 법칙(물건 개수·금화 합 불변)을 지키게 한다.

### 1.3 결합 근거와 분할 (Mergeable Unit Check)

이슈의 네 동사는 서로 독립이다 — `태워`(소각, 본인 소지품 삭제 + 보상 + 2초 대기)와 `감정`(도둑 전용 읽기 출력)은 한 캐릭터만 보고, `교환`(`trade`)은 MTRADE 몬스터의 `carry` 표·임무 비트·경험치를 쓴다. 넷이 각각 독립 배포·되돌림 가능하므로 분할 신호(독립 목표 3개 이상)에 해당한다. 이 스펙은 첫 토픽으로 `줘`만 다룬다.

| 토픽 | 범위 | 순서 근거 |
|---|---|---|
| **이 스펙** (`item-give-command` 권장) | `줘` — 물건(사람)·금화(사람·몬스터) | 이슈가 원자성 결정을 요구한 두 캐릭터 변경 경로. 나머지가 이 토픽의 와이어·deps를 쓰지 않는다 |
| 후속 A (`item-burn-appraise-commands`) | `태워`·`소각`(`command2.c:1692-1754`), `감정`(`command3.c:958-1045`) | 단일 캐릭터 명령 둘 — 목표 2개라 한 토픽이 적당하다 |
| 후속 B (`monster-trade-command`) | `교환`(`command10.c:664-790`) | 캐릭터 스키마에 임무 비트(`Q_SET`)가 없어(#349도 같은 공백을 지적) 선행 결정이 필요하다 |

이 스펙 안의 결합: 물건 주기(G1)와 금화 주기(G2)는 같은 동사 `줘`의 두 갈래다(입력란이 첫 인자의 `냥`으로 가른다). 하나만 병합하면 `100냥 철수 줘` 또는 `사과 철수 줘`가 서버 명령 없이 깨지고, 입력란·와이어·버전 상향·실소켓 검증을 두 번 해야 한다. 그래서 한 PR로 둔다.

| 기준 | 판정 |
|---|---|
| 독립 배포 | 이 토픽만 병합해도 동작한다(새 명령·이벤트·동사 행, 기존 경로 동작 불변) |
| 독립 되돌림 | 되돌리면 `줘`가 다시 passthrough가 되고 다른 기능은 영향 없다(몬스터 금화는 비영속) |
| 다른 PR과 독립 | exit-prefix-go-command(구현 중, 55 예정)·status-health-info-commands(#349, 스펙 중)와 파일 자리가 겹치지 않는다(§3.6). 프로토콜 번호만 병합 순서로 갈린다(D14) |

## 2. Goals

- **G1 물건 주기**: `item:give`를 §1.1.1 3~14행 순서·문구로 처리한다. 받는 사람은 같은 방 사람이고, 물건(내용물 포함)은 objects 문서 한 건의 owner 교체로 옮긴다.
- **G2 금화 주기**: `item:giveGold`를 §1.1.2 2~6행 순서·문구로 처리한다. 받는 쪽은 사람(먼저)이나 몬스터이고, 두 캐릭터 마킹은 "더하는 쪽 먼저"다. 몬스터는 라이브 `gold`에 더한다.
- **G3 와이어**: 명령 2개·이벤트 3개를 새 파일에 두고 `PROTOCOL_VERSION`을 merge-base + 1로 올린다.
- **G4 입력란·표시**: `HANDLERS`에 `give`를 더하고, 세 이벤트의 표시 문구를 원문 형식으로 그린다.
- **검증 가능 완료 기준**: 원본 줄 번호를 단 판정·문구 표 테스트가 §1.1.1 3~11·14행과 §1.1.2 2~3·6행을 덮고, 보존 property(임의 입력에서 성공이면 물건 id 집합·금화 합 불변, 거부면 두 엔트리 불변)가 통과하고, 마킹 순서 테스트가 D7·D8 순서를 고정하며, 실소켓 통합 테스트가 세 수신자 이벤트와 저장 뒤 owner를 확인하고, 기존 아이템·은행 테스트 파일 diff가 0이다.

## 3. Architecture

### 3.1 구성 요소

| 구성 요소 | 위치 | 변경 |
|---|---|---|
| `itemGiveCommandSchema`·`itemGiveGoldCommandSchema` | 새 `packages/shared/src/protocol/giveCommands.ts`(< 80) | 새 스키마, 머리말에 지목 규칙 |
| `itemGivenEventSchema`·`itemReceivedEventSchema`·`itemGiveObservedEventSchema` | 새 `packages/shared/src/protocol/giveEvents.ts`(< 100) | 새 스키마, 머리말에 응답 순서 |
| union 등록 | `packages/shared/src/protocol/commands.ts`·`packages/shared/src/protocol/events.ts` | import 1줄 + 주석 1줄 + variant 2·3줄 |
| export·버전 | `packages/shared/src/protocol/index.ts`·`packages/shared/src/protocol/version.ts` | 새 export 블록 2개, merge-base + 1과 이력 주석 |
| 순수 판정 | 새 `packages/server/src/items/give.ts`(< 200) | `judgeGiveObject`(§1.1.1 8~11행)·`judgeGiveGold`(§1.1.2 2행 + 가산 범위)·문구 표 `GIVE_TEXT` |
| deps 조립 | 새 `packages/server/src/ws/giveDeps.ts`(< 100) | `assembleGiveDeps(castDeps, itemDeps)` — 아래 §3.3 |
| 핸들러 | 새 `packages/server/src/ws/handlers/give.ts`(< 300)·`packages/server/src/ws/handlers/giveGold.ts`(< 250) | `createGiveHandler`·`createGiveGoldHandler` |
| 등록 | `packages/server/src/ws/router.ts`·`packages/server/src/ws/commandRegistryDeps.ts` | `give?` 필드·등록 블록, 조립 1줄 |
| 몬스터 금화 가변 | `packages/shared/src/worldGraph.ts` | 머리말 라이브 가변 목록에 `gold`(줘 금화 가산) 추가 — 타입 무변경 |
| 입력란 | 새 `packages/client/src/commandLine/interpretGiveCommand.ts`(< 120), `packages/client/src/commandLine/interpretCommandLine.ts` | `GIVE_LOCAL_REJECT`·해석 함수, `HANDLERS` 1행 |
| 표시 | 새 `packages/client/src/components/describeGiveEvent.ts`(< 120), `packages/client/src/components/describeEvent.ts` | 세 이벤트 문구, 분기 2줄 |
| 이벤트 분류 표 | `packages/client/src/transport/errorLifetime.ts`·`packages/client/src/components/combatLogFilter.ts` | `Record<ServerEvent['type'], boolean>` 3행씩 |

### 3.2 와이어 계약 (프로토콜 merge-base + 1)

```ts
// packages/shared/src/protocol/giveCommands.ts
const recipientShape = {
  recipient: targetOrdinalPayloadSchema.shape.target,          // 1..COMMAND_TARGET_MAX(32), 필수
  recipientOrdinal: targetOrdinalPayloadSchema.shape.ordinal,  // 1..99, 생략 = 1
}
export const itemGiveCommandSchema = z.strictObject({
  type: z.literal('item:give'),
  ...targetOrdinalPayloadSchema.shape,                         // target 필수(물건 이름 접두), ordinal 선택
  ...recipientShape,
  id: z.string().optional(),
})
export const itemGiveGoldCommandSchema = z.strictObject({
  type: z.literal('item:giveGold'),
  amount: z.int().min(1).max(Number.MAX_SAFE_INTEGER),         // item:dropGold와 같은 범위
  ...recipientShape,
  id: z.string().optional(),
})

// packages/shared/src/protocol/giveEvents.ts — 물건·금화 공용, itemName과 amount 중 정확히 하나(refine)
const giftShape = { itemName: z.string().min(1).nullable(), amount: z.int().min(1).nullable() }
const recipientKind = z.enum(['player', 'creature'])         // 물건(itemName)이면 'player'만(refine)
itemGivenEventSchema       = { type: 'item:given', recipientName: string(min 1), recipientKind, ...giftShape }        // 본인
itemReceivedEventSchema    = { type: 'item:received', giverName: string(min 1).nullable(), ...giftShape }             // 받는 사람, null = 투명한 주는 사람
itemGiveObservedEventSchema = { type: 'item:giveObserved', giverName: string(min 1), recipientName: string(min 1), recipientKind, ...giftShape } // 관찰자
```

- 세 이벤트는 상태 이벤트라 correlationId를 싣지 않는다. 거부는 `error{rule_rejected, 원문, correlationId: id}`다(`item:dropGold` 선례).
- `recipientName`은 서버가 정한 표시 이름(사람은 캐릭터 이름, 몬스터는 `name`)이다. `님`·조사는 클라이언트가 붙인다(D4).
- 하위 비호환: 판별 union variant 추가로 구버전이 거부한다 — 버전을 올려 핸드셰이크에서 막는다.

### 3.3 서버 흐름

**deps**(`assembleGiveDeps`): 시전 deps에서 `resolveRoomPlayer`·`resolveRoomCreature`·`sendToCharacter`, 아이템 명령 deps에서 `liveRegistry`·`resolveRoom`·`now`·`logger`·`resolveCharacterName`·`resolveActorFlags`·`sendToRoom`·`releaseStealth`·`markObjectDirty`·`markCharacterDirty`·`markCharacterDirtyRelocating`과 방 뷰 입력(`RoomViewSources`)을 **참조 그대로** 싣는다(`assembleBankDeps` 선례, 재생성 없음 — liveWorldWiring 불변식 #3).

**`item:give`**(`handlers/give.ts`) — 거부는 원문 `error{rule_rejected}` 1개이고 4단계(은신 해제) 밖의 상태를 바꾸지 않는다.

| 단계 | 동작 | 원본 |
|---|---|---|
| 0 | narrow → `resolveLiveScope`(라이브·방 없으면 `error{internal}`) | — |
| 1 | `resolveUnwornTarget(inventory, {kind:'name', query: target, ordinal}, flags)` 없음 → "당신은 그런것을 갖고 있지 않습니다." | :53-59 |
| 2 | `releaseStealth(actor)` — 이후 단계는 해제된 엔트리를 쓴다 | :61 |
| 3 | `resolveRoomPlayer(room, recipient, {characterId, flags}, recipientOrdinal)` 없음 → "그런 사람은 여기 없어요!" | :63-75·:81-84(몬스터를 찾아도 같은 문구라 몬스터 탐색을 생략한다, D5) |
| 4 | 받는 사람 = 본인 → "자신에게는 물건을 줄 수 없습니다." | :77-80 |
| 5 | 받는 사람 라이브 엔트리 없음 → `error{internal}`(리졸버가 라이브 이름으로 후보를 세워 도달 불가) | — |
| 6 | `judgeGiveObject({object, giverClass, recipientCarrier})` — 임무 → 이벤트(`keys[2] === '이벤트'` 예외) → 내용물 → 소지 한도. 한도 거부 문구는 `` `${받는사람이름}은(는) 더이상 가질 수 없습니다.` `` | :86-117 |
| 7 | owner 교체 문서 `{...object, owner:{type:'character', id: 받는사람}}`를 `objectSchema`로 검증(실패 → `error{internal}`, 아무것도 바꾸지 않음) | bank 선례 |
| 8 | 한 동기 블록: 주는 사람 `register({...giver, inventory: withoutObject})` → 받는 사람 `register({...recipient, inventory: insertByInventoryOrder(…).inventory})` → `markObjectDirty(교체 문서)` 1회 | :119-125 |
| 9 | 받는 사람 `sendToCharacter`: `inventory:added{item, index}` → `item:received{giverName|null, itemName}` | :128 |
| 10 | 관찰자 `item:giveObserved` — 두 사람 제외(`alsoExclude: [받는사람]`), 주는 사람·받는 사람이 투명해 보이지 않는 관찰자는 건너뜀(`subjectIds`) | :129-130 |
| 11 | 본인 반환 `[inventory:removed{ids:[_id]}, item:given{recipientName, itemName}]` | :127 |

**`item:giveGold`**(`handlers/giveGold.ts`) — 은신을 풀지 않는다.

| 단계 | 동작 | 원본 |
|---|---|---|
| 0 | narrow → `resolveLiveScope` | — |
| 1 | `amount > gold` → "당신은 그만큼의 돈을 가지고 있지 않습니다."(`amount < 1`은 스키마가 막는다) | :160-163 |
| 2 | `resolveRoomPlayer(…)`가 없거나 본인이면 `resolveRoomCreature(room, recipient, flags, recipientOrdinal)` → 없음 → "그런 사람은 여기 없어요!" | :165-177 |
| 3 | 받는 쪽 가산 범위(`isAddableAmount`) 밖 → `` `${이름}은(는) 더이상 가질 수 없습니다.` ``(포트 전용, D9) | — |
| 4a 사람 | `giveMoney(giverGold, recipientGold, amount)` → 두 스탯 이벤트를 상태 변경 전에 만든 뒤, 한 동기 블록에서 두 `register` → `markCharacterDirty(받는 사람)` → `markCharacterDirtyRelocating(주는 사람)` | :179-185 |
| 4b 몬스터 | 주는 사람 `register` → `creature.gold += amount`(in-place, D10) → `markCharacterDirtyRelocating(주는 사람)` | :179-180 |
| 5 | (사람) 받는 사람 `sendToCharacter`: `item:received{giverName|null, amount}` → `character:stats` | :188-189 |
| 6 | 관찰자 `item:giveObserved`(사람이면 `alsoExclude`·`subjectIds`에 받는 사람) | :190-191 |
| 7 | 본인 반환 `[item:given{recipientName, amount}, character:stats]` | :186 |

플래그는 명령당 한 번 `composeCharacterFlags(live.character, now)`로 합성해 리졸버·판정에 같이 쓴다(받는 사람 소지 상태는 받는 사람 flags로 `carryState`). 응답 순서는 기존 선례를 따른다 — 물건 제거 델타가 결과보다 먼저(`item:drop`), 금화 결과가 스탯보다 먼저(`item:dropGold`), 받는 사람 물건 델타가 결과보다 먼저(은행 받아).

### 3.4 입력란 해석 (`interpretGiveCommand.ts`)

| 입력 | 결과 | 원본 |
|---|---|---|
| 인자 0·1개 (`줘`, `사과 줘`) | 로컬 거부 "누구에게 주시려구요?" | :42-45 |
| 첫 인자 `isMoneyWord`, `parseAtolAmount < 1` (`0냥`, `-5냥`, `냥냥`) | 로컬 거부 "돈의 단위는 음수가 될수 없습니다." | :155-158 |
| 금액 > `Number.MAX_SAFE_INTEGER` | 로컬 거부 "당신은 그만큼의 돈을 가지고 있지 않습니다." | :160-163(`item:dropGold` 선례) |
| 금화 + 둘째 인자 서수 범위 밖 | 로컬 거부 "그런 사람은 여기 없어요!" | :173-176 |
| 금화 정상 (`100냥 철수 줘`, `100냥 경비병 2 줘`) | `item:giveGold{amount, recipient, recipientOrdinal?}` | — |
| 물건: 첫 인자 서수 범위 밖 | 로컬 거부 "당신은 그런것을 갖고 있지 않습니다." | :56-59 |
| 물건: 둘째 인자 서수 범위 밖 | 로컬 거부 "그런 사람은 여기 없어요!" | :71-73 |
| 물건 정상 (`사과 철수 줘`, `사과 2 철수 줘`) | `item:give{target, ordinal?, recipient, recipientOrdinal?}` | — |

- 두 인자 모두 `toArgNameForm`(32자 절단·서수 1 생략)으로 접는다. `모두`·`모든X`는 이름으로 그대로 보낸다 — 원본 `give`에 전체 지목이 없다(`toItemForm`을 쓰지 않는다).
- 셋째 이후 인자와 동사 값은 버린다(원본은 `str[1]`·`str[2]`만 읽는다).

### 3.5 표시 문구 (`describeGiveEvent.ts`)

사람 이름에는 `님`을 붙인다(`님`이 받침 ㅁ이라 뒤 조사가 `이`·`에게`로 정해진다). 몬스터 이름과 물건 이름의 조사는 기존 관례대로 병기한다(`이(가)`·`을(를)`).

| 이벤트 | 물건 | 금화 |
|---|---|---|
| `item:given` | `당신은 <받는이>에게 <물건>을(를) 줍니다.` | `당신은 <받는이>에게 <N>냥을 주었습니다.` |
| `item:received` | `<주는이>님이 당신에게 <물건>을(를) 줍니다.` / null이면 `누군가가 당신에게 …` | `<주는이>님이 당신에게 <N>냥을 주었습니다.` / `누군가가 …` |
| `item:giveObserved` | `<주는이>님이 <받는이>에게 <물건>을(를) 줍니다.` | `<주는이>님이 <받는이>에게 <N>냥을 주었습니다.` |

`<받는이>`는 `recipientKind`가 `player`면 `<이름>님`, `creature`면 이름 그대로다(§3.2).

### 3.6 파일 상한·병행 토픽

**병행 토픽**: exit-prefix-go-command(#350, 구현 중, `PROTOCOL_VERSION` 55 예정)는 공유 파일에서 **이동 항목 바로 뒤**를 쓴다. status-health-info-commands(#349, 스펙 중, `docs/topics/status-health-info-commands/spec.md` 초안)는 `info:query`·`info:result`에 action을 더한다(`packages/shared/src/protocol/commands.ts` `info:query` 유니온, `packages/shared/src/protocol/infoEvents.ts`, `packages/server/src/ws/infoDeps.ts`, `packages/server/src/ws/handlers/infoCommand.ts`). 그 초안은 `router.ts`·`commandRegistryDeps.ts`·`events.ts`·`index.ts`·`describeEvent.ts`·`errorLifetime.ts`·`combatLogFilter.ts`를 동결해 이 토픽과 겹치는 줄이 없다. 이 토픽은 **물건 항목 자리**를 쓰고 항목 추가만 한다 — 기존 줄을 바꾸거나 지우지 않는다(D15).

| 파일 | 이 토픽 자리 | 병행 토픽 자리 |
|---|---|---|
| `packages/shared/src/protocol/commands.ts` | import: `import { turnCooldownSkillCommandSchema } from './skillCommands.js'` 줄 바로 뒤. union: `bankCommandSchema,` 바로 뒤 주석 1줄 + 2줄 | go: movement import 뒤·`pushCommandSchema,` 뒤 / #349: `info:query` 유니온 안 `whois` variant 뒤 |
| `packages/shared/src/protocol/events.ts` | import: `import { inventoryItemViewSchema } from './inventoryItemView.js'` 바로 뒤. union: `itemConsumedEventSchema,` 바로 뒤 주석 1줄 + 3줄 | 무변경 / #349: `infoEvents.ts` |
| `packages/shared/src/protocol/index.ts` | `} from './bankEvents.js'` 블록 바로 뒤 새 블록 2개 | go: movement 블록 뒤 / #349: info 블록 |
| `packages/shared/src/protocol/version.ts` | 상수·이력(번호는 D14) | 같은 상수 — 나중 병합 쪽이 다시 매긴다 |
| `packages/server/src/ws/router.ts` | import: `createUseHandler` import 줄 바로 뒤. 필드: `merchant?` 필드 바로 뒤. 등록: `item:merchant` 등록 블록 바로 뒤 새 `if (deps?.give …)` 블록 | go: move import·`world:move` 등록 뒤 |
| `packages/server/src/ws/commandRegistryDeps.ts` | import: `assembleDoorDeps` import 바로 뒤. 조립: `door: assembleDoorDeps(…)` 줄 바로 뒤 | #349: `info: assembleInfoDeps(…)` |
| `packages/client/src/commandLine/interpretCommandLine.ts` | import: `interpretEquipCommand` import 바로 뒤. `HANDLERS`: `['drop', …]` 행 바로 뒤 | go: `['move', …]` 뒤 / #349: `['whois', …]` 뒤 2행 |
| `packages/client/src/components/describeEvent.ts` | import: `describeItemEvent` import 바로 뒤. 분기: `if (itemText !== undefined) return itemText` 바로 뒤 2줄 | — |
| `packages/client/src/transport/errorLifetime.ts`·`packages/client/src/components/combatLogFilter.ts` | `'item:consumed'` 행 바로 뒤 주석 1줄 + 3행 | — |

**동결 파일(diff 0)**: `packages/server/src/ws/plugin.ts`(748), `packages/server/src/ws/liveWorldWiring.ts`, `packages/server/src/ws/liveWorldWiringBundle.ts`, `packages/server/src/ws/itemCommandDeps.ts`, `packages/server/src/ws/assembleDeathSeams.ts`, `packages/server/src/ws/fsm/sessionFsm.ts`, `packages/server/src/ws/castGates.ts`, `packages/server/src/ws/observerBroadcast.ts`, `packages/server/src/ws/infoDeps.ts`, `packages/server/src/ws/handlers/infoCommand.ts`, `packages/server/src/world/roomTargetResolvers.ts`, `packages/server/src/items/drop.ts`, `packages/server/src/items/carryState.ts`, `packages/server/src/economy/moneyService.ts`, `packages/server/src/combat/deathDistribution.ts`, `packages/shared/src/economy/carry.ts`, `packages/shared/src/protocol/itemEvents.ts`, `packages/shared/src/protocol/infoEvents.ts`, `packages/client/src/commandLine/oracleVerbTable.ts`·`tokenizeCommandLine.ts`·`resolveVerb.ts`·`argForms.ts`·`interpretItemCommand.ts`·`interpretCommandLine.property.test.ts`, `packages/client/src/components/describeItemEvent.ts`·`EventLog.tsx`, 기존 테스트 `packages/server/src/ws/handlers/drop*.test.ts`·`get*.test.ts`·`bank*.test.ts`·`packages/server/src/ws/itemCommandMarkOrder.test.ts`, `legacy/muhan`, `data/world`, `packages/port`.

**기존 파일 상한**(B = 브랜치 merge-base 값, develop 08e1e8b1 참고값):

| 파일 | 참고 B | 상한 |
|---|---|---|
| `packages/shared/src/protocol/commands.ts` | 697 | B + 4 |
| `packages/shared/src/protocol/events.ts` | 727 | B + 5 |
| `packages/shared/src/protocol/index.ts` | 269 | B + 20 |
| `packages/shared/src/protocol/version.ts` | 45 | B + 4 |
| `packages/shared/src/protocol/version.test.ts`·`index.test.ts` | — | 버전 숫자 단언만 |
| `packages/shared/src/worldGraph.ts` | 322 | B + 1 |
| `packages/server/src/ws/router.ts` | 478 | B + 10 |
| `packages/server/src/ws/commandRegistryDeps.ts` | 125 | B + 2 |
| `packages/client/src/commandLine/interpretCommandLine.ts` | 143 | B + 2 |
| `packages/client/src/components/describeEvent.ts` | 709 | B + 3 |
| `packages/client/src/transport/errorLifetime.ts` | 243 | B + 4 |
| `packages/client/src/components/combatLogFilter.ts` | 162 | B + 4 |
| `docs/specs/command-line-verbs.md` | 179 | B + 4 |
| `docs/specs/transport-protocol.md` | 908 | B + 3 |
| `docs/specs/save-policy.md` | 322 | B + 3 |
| `docs/specs/economy.md` | 138 | B + 1 |
| `docs/specs/items-equipment.md` | 610 | B + 1 |

**새 파일은 모두 400줄 미만**(테스트 포함): 위 §3.1의 개별 상한, 각 테스트 파일 < 400, 새 기준 문서 `docs/specs/item-give.md` < 300.

### 3.7 원본과의 알려진 차이

| 차이 | 원본 | 포트 |
|---|---|---|
| 즉시 저장 | `NODUPLE`이면 두 사람 `savegame_nomsg`(:122-125·:182-185) | write-behind. 물건은 문서 한 건이라 중간 상태가 없고(D7), 금화는 "더하는 쪽 먼저" 순서다(D8) |
| 물건을 몬스터에게 | 몬스터를 찾은 뒤 "그런 사람은 여기 없어요!"(:69-84) | 몬스터 탐색 없이 같은 문구 — 관찰 결과가 같다(D5) |
| 투명 당사자 관찰 | `broadcast_rom2`가 모두에게, 못 보는 사람에게는 `누군가` | 주는 사람·받는 사람이 투명해 못 보는 관찰자는 건너뛴다(teach·아이템 관찰 선례, D17). 받는 사람에게는 `giverName: null` → `누군가가` |
| 투명 표지 | 볼 수 있는 투명 사람은 `이름(*)님` | `(*)` 표지 없음(기존 이름 표시 관례) |
| 받는 쪽 금화 넘침 | 검사 없음(`long` 넘침) | 가산 범위 밖이면 소지 한도 문구로 거부(D9) |
| 서수 0·100 이상 | `find_*` 매치 실패 문구 | 와이어가 1..99만 받아 클라이언트가 같은 문구로 로컬 거부. 받는 사람 서수 로컬 거부는 은신을 풀지 않는다(#264 D6 선례) |
| 인자 절단 | `str[]` 20바이트 | 32자(UTF-16, 기존 지목 규칙) |
| 무게 판정식 | `type == PLAYER && (무게 초과) \|\| cnt > 150`(연산자 우선순위, :113-114) | 대상이 늘 사람이라 `무게 초과 \|\| 개수 > 150`과 같다 — `canCarry`로 그대로 |
| DM 투명(`PDMINV`) | `crt_str`이 DM 플래그로 가린다 | 기존 리졸버 가시성 규칙 그대로(DM 트랙 몫) |

### 3.8 테스트 전략

- **원본 대조 표 테스트** `packages/server/src/items/give.test.ts`: `GIVE_TEXT` 행마다 `// command8.c:<줄>` 주석과 리터럴 기대값, `Object.keys(GIVE_TEXT)` 개수 단언. 판정 순서 — 임무·이벤트가 함께면 임무, 이벤트 + 무게 초과면 이벤트, 내용물은 앞 항목이 이긴다(임무 내용물 뒤 이벤트 내용물 → 임무 문구), `ONEWEV` + `keys[2] === '이벤트'`는 통과하지만 같은 내용물은 거부, DM(12)은 8~10행 통과·SUB_DM(11)은 거부.
- **경계**: 받는 사람 무게 `= maxWeight` 통과·`+1` 거부, 개수 150 통과·151 거부, 최상위 OWTLES 물건도 자기 무게를 센다, 금화 `amount = gold` 통과(0이 됨)·`gold + 1` 거부, 소지금 0, 받는 쪽 `MAX_SAFE_INTEGER` 근처 넘침 거부, 자기 자신(물건 → 6행 문구, 금화 → 같은 이름의 몬스터가 있으면 몬스터에게, 없으면 "그런 사람은 여기 없어요!").
- **핸들러** `packages/server/src/ws/handlers/give.test.ts`·`giveGold.test.ts`(테스트 유틸은 `itemHandler.testutil.ts` 재사용): 은신 — 물건 없음이면 유지, 물건은 있고 받는 사람 없음이면 해제, 금화는 어떤 결과에도 유지. 응답 순서(§3.3 표), 받는 사람 `inventory:added.index`가 정렬 위치, 투명 주는 사람 → `giverName: null`, 관찰자 제외·건너뜀, 거부 시 register·마킹·전송 0회, `objectSchema` 실패 → `internal`이고 아무것도 바뀌지 않음.
- **마킹 순서** 새 `packages/server/src/ws/handlers/giveMarkOrder.test.ts`(`shopMarkOrder.test.ts` 모양): 물건 — `markObjectDirty` 1회(owner = 받는 사람), 툼스톤·캐릭터 마킹 없음(은신 해제 마킹 제외). 금화(사람) — `markCharacterDirty(받는 사람)`가 `markCharacterDirtyRelocating(주는 사람)`보다 먼저, 앞 명령이 같은 키를 대기시켜도 성립. 금화(몬스터) — 주는 사람 마킹 1회.
- **보존 property** 새 `packages/server/src/items/give.property.test.ts`·`packages/server/src/ws/handlers/give.property.test.ts`(fast-check, `itemArbitraries.testutil.ts` 재사용): 임의 두 인벤·금화·명령에 대해 성공이면 두 엔트리 물건 `_id` 합집합이 같고 옮긴 물건만 소유자가 바뀌며, 금화 합(주는 사람 + 받는 쪽, 몬스터 포함)이 같다. 거부면 두 엔트리가 참조까지 그대로다.
- **입력란** 새 `packages/client/src/commandLine/interpretGiveCommand.test.ts`: §3.4 표 전 행, 절단·서수 1 생략, `모두 철수 줘` → `target:'모두'`. property 새 `interpretGiveCommand.property.test.ts`: 임의 인자 + `줘` 줄은 `GIVE_LOCAL_REJECT` 문구이거나 `clientCommandSchema.safeParse` 성공이다.
- **표시** 새 `packages/client/src/components/describeGiveEvent.test.ts`: §3.5 표 전 칸(사람·몬스터 받는이, null 주는이).
- **스키마** 새 `packages/shared/src/protocol/giveCommands.test.ts`·`giveEvents.test.ts`: 빈·33자 이름, 서수 0·100, `amount` 0·`MAX_SAFE_INTEGER + 1`, 알 수 없는 키, `itemName`·`amount` 둘 다·둘 다 없음, 물건인데 `recipientKind: 'creature'` 거부. union 소속은 `giveWire.test.ts`(`boardWire.test.ts` 선례).
- **등록·조립** 새 `packages/server/src/ws/router.give.test.ts`·`giveDeps.test.ts`: `give` 묶음이 있을 때만 두 명령 등록, 조립이 받은 인스턴스를 참조 그대로 싣는다.
- **실소켓 통합 1개** 새 `packages/server/src/ws/giveLiveWorld.integration.test.ts`(< 350, `bankLiveWorld.integration.test.ts`·`getLiveWorld.save.integration.test.ts` 모양): 같은 방 X(주는 사람)·Y(받는 사람)·Z(관찰자). `item:give{target:'사과', recipient:'Y'}` → X `inventory:removed`·`item:given`, Y `inventory:added`·`item:received`, Z `item:giveObserved`. 저장 flush 뒤 objects 문서 owner가 Y이고 Y 재접속 `inventory:snapshot`에 실린다. `item:giveGold{amount:100, recipient:'Y'}` → 두 `character:stats`와 저장 뒤 금화 합 불변. 무게 초과 받는 사람 → `error{rule_rejected, 'Y은(는) 더이상 가질 수 없습니다.', correlationId}`.
- **몬스터 금화**: `giveGold.test.ts`에서 `creature.gold` 증가와, 그 몬스터 처치 드롭 금액(`deathDistribution` 기존 경로) 반영 1건.
- **회귀**: 동결 테스트 파일 diff 0 + 통과, 클라이언트 `interpretCommandLine*.test.ts` 통과(`줘` passthrough 단언 없음 확인).

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| D1 범위·분할 | `줘`(물건·금화)만 이 토픽. `태워`·`소각`·`감정`은 후속 A, `교환`은 후속 B(§1.3) | 네 동사가 독립 배포 가능하고 목표가 3개 이상이라 분할 신호에 해당한다. `줘`의 두 갈래는 같은 동사라 함께 둔다 |
| D2 와이어: 명령 2개 | `item:give{target, ordinal?, recipient, recipientOrdinal?, id?}`·`item:giveGold{amount, recipient, recipientOrdinal?, id?}`를 새 `giveCommands.ts`에. 이름 지목만 받고 필드는 필수 | `item:drop`·`item:dropGold` 분리 선례다. 입력란 전용이라 id 형태가 필요 없다(UI 버튼 없음, §5). 인자 부족은 클라이언트 로컬 거부가 아이템 명령 관례(`ITEM_LOCAL_REJECT`)라 서버가 빈 인자를 받을 일이 없다 |
| D3 와이어: 이벤트 3개 | `item:given`(본인)·`item:received`(받는 사람)·`item:giveObserved`(관찰자). 물건·금화 공용 `itemName` XOR `amount`, `recipientKind`. `item:observed`를 확장하지 않는다 | 시점별 이벤트는 teach(`progress:taught`·`learned`·`teachObserved`)·board 선례다. `item:observed`에는 받는 사람 필드가 없고, 확장하면 기존 refine 4개와 `itemEvents.ts`·`describeItemEvent.ts` 분기를 바꿔야 한다 |
| D4 문구 | 원문 그대로, 끝 마침표·느낌표 보존. 사람 이름에는 `님`(원본 `crt_str`)을 붙이고 몬스터·물건 조사는 병기. 서버 거부 문구에 이름이 들어가는 한도 문구는 `<이름>은(는)`(원본 `%S`는 `님` 없음) | 완료 기준이 원본 문구다. 마침표 보존은 아이템 명령(`drop.ts`)·문 명령 선례, 병기는 `getMessages.ts` 경비 문구 선례다. `님`은 원본 `%M`의 출력이고 받침이 정해져 조사 병기가 줄어든다 |
| D5 받는 사람 해석 | 사람은 시전 deps의 `resolveRoomPlayer`(접두·서수·투명 제외·본인 포함). 물건 주기는 몬스터를 찾지 않는다. 금화는 사람이 없거나 본인이면 같은 질의·서수로 `resolveRoomCreature` | 원본은 물건 주기에서 몬스터를 찾아도 같은 문구로 거부하므로 관찰 결과가 같다(은신 해제는 그 전이라 동일). 금화는 원본 :168 분기를 그대로 옮긴다. 리졸버는 teach·시전과 같은 인스턴스다 |
| D6 은신 | 물건: 1단계(물건 찾음) 뒤 `releaseStealth`, 이후 거부돼도 풀린 채. 금화: 풀지 않는다 | 원본 :61 위치와 `give_money`의 부재 그대로다. 해제 헬퍼는 다른 해제 지점과 같은 참조다(#247) |
| D7 원자성 — 물건 | 판정·검증을 모두 끝낸 뒤 한 동기 블록에서 두 라이브 엔트리를 `register`하고 objects 문서 한 건을 `markObjectDirty({...doc, owner: 받는 사람})`로 마킹한다. 캐릭터는 마킹하지 않는다. `objectSchema` 검증은 register 전 | 라이브 진실은 단일 스레드 메모리라 동기 블록 안에서 중간 상태가 관찰되지 않는다. 캐릭터 문서는 소지품을 저장하지 않고(인벤은 `object.owner`에서 파생) owner 교체는 문서 한 건 write라 저장소에도 중간 상태가 없다 — 사라짐·복제 창이 둘 다 없다. 같은 키의 옛 스냅샷은 키별 LWW가 밀어낸다(은행 보관·받아 선례, `bank-items.md`). 검증이 던져 등록과 영속이 어긋나는 것을 막는다 |
| D8 원자성 — 금화 | 같은 동기 블록에서 두 `register` → `markCharacterDirty(받는 쪽)` → `markCharacterDirtyRelocating(주는 쪽)`. 중단 시 복제 창(받은 금화는 저장, 준 금화는 미저장)을 받아들인다. 트랜잭션·fence를 쓰지 않는다 | `save-policy.md` #224 D8 "더하는 쪽 먼저, 빠지는 쪽 꼬리 이동"과 상점 사·수리의 금화 차감 seam을 그대로 쓴다. 두 캐릭터 문서를 묶는 트랜잭션은 write-behind 계약 밖이고 원본도 두 번 저장했다. 잔여 위험: 받는 쪽에 은행 fence가 열려 있으면 그 마킹이 해제 때까지 보류돼 주는 쪽 차감이 먼저 써질 수 있다(그 사이 중단 시 금화 소실). fence 구간(은행 트랜잭션 수 ms)과 중단이 겹쳐야 해 받아들이고 기준 문서에 적는다 |
| D9 소지 한도 | 받는 사람 `carryState(받는 사람, 받는 사람 flags)` + `canCarry(…, toWeightNode(object), 'give')`. 금화 가산이 `isAddableAmount` 밖이면 같은 한도 문구로 거부(포트 전용) | 원본 :110-117 식과 같고 `give` 모드가 이미 있다. 넘침을 상한 절단(`addCapped`)하면 금화가 사라져 보존 법칙이 깨진다 |
| D10 몬스터 금화 | 같은 방 몬스터 인스턴스의 `gold`를 in-place로 더한다. `worldGraph.ts` 머리말의 라이브 가변 목록에 `gold`를 적는다. 영속하지 않는다 | 원본은 몬스터에게 금화를 준다(:179). 객체 교체는 전투·적대 목록이 잡은 참조를 끊는다(hpcur 선례). 몬스터는 원래 비영속이고, 더한 금화는 처치 드롭(`deathDistribution.ts:154`)으로 돌아온다 |
| D11 deps·핸들러 배치 | 새 `giveDeps.ts` `assembleGiveDeps(castDeps, itemDeps)`, 라우터 `give?` 필드와 등록 블록, `commandRegistryDeps.ts` 1줄. 핸들러는 `give.ts`·`giveGold.ts` 둘, 순수 판정은 `items/give.ts` | 은행·몬스터 상점·게시판 조립 선례다. 필요한 seam이 이미 두 묶음에 있어 `liveWorldWiring.ts`·`plugin.ts`·`itemCommandDeps.ts`를 고치지 않는다. 판정을 순수 함수로 두는 것은 `items/drop.ts`·`get.ts` 선례다 |
| D12 입력란 | `HANDLERS`에 `['give', interpretGiveCommand]`를 `['drop', …]` 바로 뒤에. §3.4 표대로 로컬 거부하고 둘째 인자까지만 싣는다. `모두`는 이름이다 | 로컬 거부 경계는 #264 D6·`interpretDropMoney` 선례(와이어가 받지 못하는 형태와 인자 부족만). 원본 `give`는 전체 지목이 없다 |
| D13 응답·관찰 | §3.3 표의 순서. 관찰자는 `broadcastToObservers`로 두 사람을 빼고, 받는 사람이 사람이면 `subjectIds`에 넣는다. `world:room`은 보내지 않는다 | 바닥·방 목록이 바뀌지 않는다. 선례 순서(`item:drop`·`item:dropGold`·은행 받아)를 따른다 |
| D14 와이어 번호 | `PROTOCOL_VERSION` = 브랜치 merge-base의 develop 값 + 1(`BASE_V + 1`). 이 문서 시점 develop 54이고 exit-prefix-go-command가 먼저 병합되면 55 → 56. 병합 직전 develop이 앞서 있으면 develop을 병합한 뒤 develop 값 + 1로 다시 매긴다. 고칠 곳: `version.ts`·`version.test.ts`·`index.test.ts`·`transport-protocol.md`·`item-give.md` | 우편 D11·게시판 D14·go D13과 같은 규칙. 완료 기준은 숫자 대신 계산식으로 대조한다 |
| D15 병행 토픽 경계 | §3.6 자리만 쓰고 기존 줄을 바꾸거나 지우지 않는다. 동결 파일 diff 0. 정보 와이어(`info:*`)는 건드리지 않는다 | go는 이동 항목, #349는 정보 항목을 쓰므로 물건 항목 자리와 겹치지 않는다. 상한 근접 파일(`plugin.ts` 748·`transport-protocol.md` 908·`commands.ts` 697·`events.ts` 727·`describeEvent.ts` 709)은 항목 추가만 한다 |
| D16 문서 | 새 기준 문서 `docs/specs/item-give.md`(판정 표·흐름·마킹·알려진 차이·결정). `save-policy.md` 마킹 순서 표에 2행, `command-line-verbs.md` 남는 표의 #343 행에서 `give` 제거와 매핑 1줄, `transport-protocol.md` 명령·이벤트 1줄과 bump 이력, `economy.md` `giveMoney` 소비처 1줄, `items-equipment.md` 범위 밖 줄에 링크 | `items-equipment.md`(610)는 800줄 상한에 가까워 새 절을 넣지 않는다. 후속 A·B가 같은 문서를 넓힐지 새 문서를 둘지는 그 토픽이 정한다 |
| D17 투명 표시 | 받는 사람에게 주는 사람이 투명하면 `giverName: null`(`누군가가`). 관찰자에게 두 당사자 중 하나라도 투명하면 그 관찰자를 건너뛴다 | teach D20·아이템 관찰 헬퍼 선례다. 원본 `누군가` 관찰 문구를 내려면 새 이름 가림 규칙이 필요하다 |
| D18 골든 fixture 없음 | 원본 줄 번호 표 테스트·보존 property·마킹 순서·실소켓 통합으로 고정한다 | 새 수식이 없다(무게·한도는 기존 `canCarry`) |

## 5. Non-goals

- **`태워`·`소각`·`감정`** — 후속 A. 메모: `burn`은 `ONOBUN`·임무·이벤트(`shotscur > 0`이고 `class < SUB_DM`일 때만) 거부, 성공 시 금화 +4·경험치 +1, `(time + mrand(1,100)) % 250 == 9`이면 금화 +100000·경험치 +10, fd별 2초 대기(:1707-1751). `info_obj`는 도둑 또는 `class ≥ INVINCIBLE`만, 이름·사용회수·종류·타격치/방어력·특성 출력(특성 유무를 EUC-KR 바이트 길이 `> 11`로 판정, :1037). 기존 `item:burned`(착용 소각)와 이름이 겹치니 그 토픽이 정리한다.
- **`교환`** — 후속 B. 캐릭터 임무 비트(`Q_SET`/`Q_ISSET`)와 임무 경험치가 스키마에 없다. 원본 결함도 정해야 한다: 거부 시 디버그 플래그 줄 출력(:697), 중복 제거가 `obj_list[i]`에 써서 빈 칸이 생김(:714-726), 받은 물건을 몬스터에게 넣지 않음(:748-749).
- **물건을 몬스터에게 주기** — 원본도 거부한다(:81-84).
- **UI 버튼·id 지목** — `줘`는 입력란 전용이다.
- **즉시 저장(`NODUPLE`)·두 문서 트랜잭션** — D7·D8.
- **DM 투명(`PDMINV`)·`(*)` 표지** — DM 트랙·이름 표시 공통 규칙의 몫.

## 6. Open Questions

없음 — 분할(D1), 와이어 형태(D2·D3), 원자성(D7·D8), 몬스터 금화(D10), 투명 표시(D17)를 결정으로 닫았다.

## 7. Related Documents

- 기준 문서(신설): `docs/specs/item-give.md`
- `docs/specs/items-equipment.md`(소지품 해석·버리기 판정·인벤 순서), `docs/specs/save-policy.md`(#224 D8 마킹 순서·꼬리 이동·은행 fence), `docs/specs/bank-items.md`(owner 교체 영속), `docs/specs/economy.md`(`giveMoney`·`canCarry`), `docs/specs/name-matching.md`(방 스코프 리졸버), `docs/specs/command-line-verbs.md`(남는 passthrough 표·로컬 거부 경계), `docs/specs/transport-protocol.md`, `docs/specs/shop-commands.md`(금화 차감 seam)
- 병행 토픽: `git show fac50f2f:docs/topics/exit-prefix-go-command/spec.md`(공유 파일 자리·55 예정), 이슈 #349(정보 와이어)
- 원본: `legacy/muhan/src/command8.c:28-193`, `misc.c:128-148`(`crt_str`), `io.c:1027-1043`(`broadcast_rom2`), `global.c:318`
