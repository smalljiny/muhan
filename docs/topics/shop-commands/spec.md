# 상점 명령 연결 Spec

**Status**: Draft
**Date**: 2026-12-18
**Author**: @smalljiny
**Issue**: #203

> **Scope**: 방 상점 명령 5종(품목·사·팔아·가치(가격)·수리)을 라이브 세션에 연결한다. 몬스터 상점(구입·선택)과 은행 명령(#275)은 다루지 않는다.

## 1. Overview

### 1.1 Background

상점 순수 함수 `economy/shopService.ts`(buy·sell·repair)는 있지만 비테스트 호출처가 0건이고 `clientCommandSchema`에 variant도 없다. 실데이터에는 RSHOPP 방 17곳(재고는 rom_num+1 창고 방의 바닥 물건), RPAWNS 1곳(1004), RREPAI 1곳(1025)이 있다. 줍기(#196·#222)로 금화가 모이지만 쓸 곳은 연마뿐이다.

### 1.2 Purpose

플레이어가 상점에서 재고를 보고 사고, 전당포에서 팔고 값을 묻고, 수리점에서 무기·방어구를 고칠 수 있게 한다. 금화·소지품 변경은 기존 write-behind 경로(`markCharacterDirty`·`markObjectDirty`·`markObjectDeleted`)로 영속한다.

### 1.3 Coupling Rationale

5개 명령은 상점 방 판정, 창고 해석, 와이어 명령 하나, 상점 문구 표, 관찰 통지를 함께 쓴다. 명령마다 나누면 같은 기반 변경(프로토콜 bump, 방 플래그 상수, deps 조립)을 PR마다 반복해야 하고 검증 비용이 두 배가 된다. 그래서 한 단위로 묶는다.

## 2. Goals

- G1 품목: RSHOPP 방에서 창고(rom_num+1) 바닥 물건의 이름과 가격을 나열한다.
- G2 사: 창고 물건을 이름+서수로 지목하고, 금화·무게·개수를 판정한 뒤 복제본을 소지품에 넣는다(창고는 줄지 않는다).
- G3 팔아: RPAWNS 방에서 미착용 소지품을 팔아 금화를 받는다(거부 cascade와 1/250 두 배 지급 포함).
- G4 가치/가격: RPAWNS에서는 판매가를, RREPAI에서는 수리비를 알려 준다.
- G5 수리: RREPAI에서 자격 판정, 파손 굴림, 인챈트 하향, 내구도 복원을 원본 굴림 순서대로 처리한다.
- G6 영속: 금화·소지품의 생성·삭제·변경을 write-behind 경로로 마킹한다. 은행 직접 쓰기 경로는 쓰지 않는다.
- G7 웹 클라이언트: 입력란 문장으로 명령을 보내고 결과와 관찰 문구를 로그에 보인다.

## 3. Architecture

### 3.1 모듈

| 파일 | 패키지 | 역할 |
|---|---|---|
| `world/roomFlags.ts` | server | `RSHOPP=0`·`RPAWNS=2`·`RREPAI=7` 상수 추가 |
| `items/flags.ts` | server | `ONOFIX=15` 상수 추가 |
| `items/flagTransitions.ts` | server | `buyTransition`(OPERM2·OPERMT·OTEMPP 해제, command7.c:213-215) |
| `economy/shopService.ts` | server | `ShopItem.objnum` 제거(가격 게이트에 불필요, 창고 바닥 물건에 objnum 없음); `repair`에 인챈트 하향 단계 추가(§3.4) |
| `ws/shopGates.ts` | server | 명령별 판정 순서 `checkShopGates`와 원문 문구 `SHOP_MESSAGES` |
| `ws/shopDeps.ts` | server | `ShopHandlerDeps`·`assembleShopDeps`(itemDeps 참조 + `resolveRoomById`) |
| `ws/handlers/shopCommand.ts` | server | `createShopHandler`(action 분기) |
| `ws/handlers/shopTrade.ts` | server | 사·팔아·수리의 상태 변경과 영속 마킹 |
| `ws/handlers/shopObservers.ts` | server | 같은 방 관찰 통지 |
| `protocol/shopEvents.ts` | shared | `shop:list`·`shop:result`·`shop:observed` 스키마 |
| `commandLine/interpretShopCommand.ts` | client | 입력란 문장 → `item:shop` 또는 로컬 거부 |
| `components/describeShopEvent.ts` | client | 결과·관찰 이벤트 로그 문구 |

동사 표(`oracleVerbTable`)에는 품목·사·팔아·가치·가격·수리가 이미 있어 고치지 않는다. `liveWorldWiring.ts`가 780줄이라, 새 조립은 `shopDeps.ts`에 두고 wiring에는 `resolveRoomById` 전달 한 줄만 더한다.

### 3.2 와이어 계약 (PROTOCOL_VERSION 31 → 32)

```ts
// 명령
{ type: 'item:shop', action: 'list' | 'buy' | 'sell' | 'value' | 'repair',
  target?: string, ordinal?: number, id?: string }
// 품목 — 행위자에게 1건
{ type: 'shop:list', items: { name: string, price: number }[] }
// 본인 결과 — 행위자에게 1건
{ type: 'shop:result', action: 'buy' | 'sell' | 'value' | 'repair', item: string,
  amount: number, lucky?: boolean, broken?: boolean, valueKind?: 'pawn' | 'repair' }
// 관찰 — 본인을 뺀 같은 방 점유자에게 1건씩
{ type: 'shop:observed', action: 'buy' | 'sell' | 'value' | 'repair', actor: OccupantRef,
  item: string, phase?: 'handover' | 'broken' }
```

- `target`은 길이 상한 `COMMAND_TARGET_MAX`, 서수는 1..99다. 인자가 비면 서버가 원문 "무엇을 …"으로 거부한다. list는 `target`을 무시한다.
- `amount`: buy=가격, sell=받은 금액(lucky면 두 배), value=판매가 또는 수리비, repair=건넨 수리비.
- `lucky`는 sell에서만, `broken`은 repair에서만, `valueKind`는 value에서만 쓴다.
- 판정 거부는 모두 `error{rule_rejected, 원문}`이다. 수리 파손은 거부가 아니라 `shop:result{repair, broken:true}`다.
- 금화 변화는 `character:stats`로, 소지품 변화는 `inventory:added`·`inventory:removed`·`inventory:updated`로 함께 보낸다.

### 3.3 명령별 판정 순서 (원문 문구)

| 명령 | 판정 순서 → 거부 문구 | 성공 |
|---|---|---|
| 품목 c7:139 | RSHOPP 아님 "여기는 상점이 아닙니다." → 창고 방 없음 "살 물건이 없습니다." | `shop:list` — 창고 바닥 물건을 방 순서대로, 가격은 `buyPrice(value)`. 은신 해제·관찰 통지 없음 |
| 사 c7:169 | RSHOPP 아님 "여기는 상점이 아닙니다." → 대상 없음 "무엇을 사시려구요?" → 창고 없음 "살 물건이 없습니다." → 창고 미해석 "그런 물건은 팔지 않습니다." → 금화 부족 "돈도 없으면서... 외상사절!" → 무게 또는 개수 초과 "당신은 더이상 가질 수 없습니다." | 은신 해제(:211), 복제본을 소지품에 넣고 금화 차감, 관찰 통지 |
| 팔아 c7:227 | RPAWNS 아님 "여기는 전당포가 아닙니다." → "무엇을 파시려구요?" → 은신 해제 → 미해석 "당신은 그런 물건을 갖고 있지 않습니다." → low-value·low-quality "전당포주인이 \"그런 쓰레기는 안사요!\"라고 말합니다." → bound-item "…\"그런건 안사요!\"…" → non-empty-container "…\"그 안에 뭔가가 들어있군요.\"…" → unsellable-type "…\"두루마기나 독약같은것은 안사요!\"…" | 금화 가산(1/250이면 두 배), 물건 삭제, 관찰 통지 |
| 가치·가격 c7:294 | RPAWNS·RREPAI 둘 다 아님 "전당포에 가셔서 물건의 가치를 알아보세요." → "어떤 물건의 가치를 알고 싶으세요?" → 은신 해제 → 미해석 "당신은 그런 물건을 갖고 있지 않습니다." | RPAWNS면 `sellPrice`, 아니면 `repairCost`. 관찰 통지 |
| 수리 c8:202 | 대상 없음 "무엇을 수리하시려구요?" → RREPAI 아님 "여기서는 수리할 수 없습니다." → 미해석 "당신은 그런 물건을 갖고 있지 않습니다." → 은신 해제 → ONOFIX "그것은 수리할수 없는 물건입니다." → 무기·방어구 아님 "수리점 주인이 \"무기나 방호구만 수리할 수 있네.\"…" → `shotscur > max(3, trunc(shotsmax/10))` "…\"그건 아직 멀쩡한데...\"…" → 금화 부족 "…\"공짜로는 수리해줄 수 없네. 돈을 더 벌어오게나..\"…" | §3.4 |

- 판정 순서는 원본 그대로다(수리만 대상 검사가 방 검사보다 먼저다).
- 창고 물건은 `resolveRoomItem`(OINVIS 게이트)으로, 소지품은 `resolveUnwornObject`(미착용만)로 해석한다. 오라클 `find_obj`와 같다.
- 사의 개수는 오라클 `cnt = 착용 수 + min(200, 미착용 수)`(`count_inv(0)`, 보따리 내용물 제외)이고 `cnt > 200`이면 거부한다. 무게는 `weight_ply + weightOf(물건) > maxWeight`다. 개수를 `count_inv(-1)`로 세는 줍기용 `carryState`와 달라서, 사 전용 개수 계산을 둔다.
- 사의 복제본은 `toOwnedObject({ ...창고 물건, contains: [] }, buyTransition)`로 만든다. `toOwnedObject`는 `contains`를 그대로 복사하므로, 호출부가 빈 내용물을 넘겨 내용물을 복제하지 않는다(`toOwnedObject`는 고치지 않는다). 오라클은 구조체를 얕게 복사해 내용물 포인터를 공유하는데, 이건 버그이므로 이식하지 않는다.
- 관찰 통지(`shop:observed`)는 문 명령 선례(`actorObservedFor`)를 따른다. 행위자가 투명(PINVIS)이고 관찰자가 그를 보지 못하면(PDINVI 없음) 그 관찰자에게는 보내지 않는다. 한 관찰자에게 보내다 실패해도 나머지에게는 계속 보낸다.

### 3.4 수리 굴림 (shopService.repair 확장)

1. 수리비 `trunc(value/4)`를 건넨다.
2. `broke = rng(1,100) + bonusOf(piety)`로 굴린다. `(broke ≤ 15 && shotscur < 1) || (broke ≤ 5 && shotscur > 0)`이면 파손이다. 수리비를 돌려주고(net 0) 물건을 삭제한 뒤 끝낸다.
3. 인챈트 하향: `(OENCHA || adjustment ≠ 0)`일 때만 `rng(1,50)`를 굴린다. 결과가 piety보다 크면 아래처럼 하향한다.
   - 몸통(BODY) 방어구는 `armor = max(armor − adj×2, 0)`, 그 밖의 방어구는 `armor = max(armor − adj, 0)`이다.
   - 무기(`type ≤ MISSILE`)는 `shotsmax −= adj×10`, `pdice = max(pdice − adj, 0)`이다.
   - 그다음 `adjustment = 0`으로 만들고 OENCHA를 지운다.
4. `shotscur = trunc(shotsmax × rng(5,9) / 10)`이다. 하향된 shotsmax를 쓴다.

굴림 순서는 broke → (조건부) 하향 → 내구도다. `RepairItem`에 type·wearflag·armor·pdice·adjustment·enchanted를 더한다. 플래그 비트(OENCHA) 해제는 핸들러가 문서에 반영한다.

### 3.5 영속·이벤트 순서 ("더하는 쪽 먼저")

| 명령 | 등록·마킹 순서 | 이벤트 |
|---|---|---|
| 사 | 인벤 삽입 + 금화 차감을 한 번에 register → `markObjectDirty(새 문서)` → `markCharacterDirty` | `inventory:added`, `character:stats`, `shop:result` |
| 팔아 | 금화 가산 + 인벤 제거를 한 번에 register → `markCharacterDirty` → `markObjectDeleted` | `inventory:removed`, `character:stats`, `shop:result` |
| 수리 성공 | 물건 갱신 + 금화 차감을 register → `markObjectDirty` → `markCharacterDirty` | `inventory:updated`, `character:stats`, `shop:result` |
| 수리 파손 | 인벤 제거를 register(금화 불변) → `markObjectDeleted` | `inventory:removed`, `shop:result{broken}` |

### 3.6 클라이언트

- 입력 형태는 `품목`, `<물건> [n] 사|팔아|가치|가격|수리`다. 둘째 이후 인자는 버린다. 이름은 32자로 자르고 서수 1은 생략한다.
- 범위 밖 서수는 서버로 보내지 않고 원문으로 로컬 거부한다. 사는 "그런 물건은 팔지 않습니다.", 그 밖의 명령은 "당신은 그런 물건을 갖고 있지 않습니다."다.
- 결과·관찰 문구는 원문을 따른다. 조사는 병기한다(문 명령 선례).
  - 사: "당신은 {I}을(를) 샀습니다"
  - 팔아: "제가 {I}을(를) 사죠.\n전당포주인이 당신에게 {n}냥을 줍니다." (lucky면 "오늘은 기분이 좋으니 두배로 드리죠." 줄 추가)
  - 가치·가격: "상점주인이 \"{I}이라면 {n}냥  정도는 드릴 수  있어요.\"라고 말합니다." / "…\"{I}을(를) 수리하는데 {n}냥이 듭니다.\"…"
  - 수리: 건넴, 파손, 환불, 완료 문구(command8.c:256-296)
  - 관찰: "{M}이(가) {I}을(를) 샀습니다." · "{M}이(가) 전당포주인에게 {I}을(를) 팝니다." · "{M}이(가) {I}의 가치를 알아봅니다." · "{M}이(가) 수리를 위해 수리점 주인에게 {I}를 건네주었습니다." · "이런 주인이 실수를 했습니다."

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| D1 범위 | 방 상점 5종만 다룬다. 몬스터 상점(구입·선택)은 후속 이슈로 넘긴다 | 몬스터 지목·carry[] 템플릿 해석이 따로 필요하고 재고 출처·문구가 다르다(사용자 결정) |
| D2 와이어 모양 | 명령 `item:shop` 하나에 action 5종, 이벤트 3종 | 문 명령(`world:door`) 선례와 같다. 명령마다 variant를 두면 union과 클라이언트 표가 5배로 늘어난다 |
| D3 재고 출처 | 오라클처럼 창고 방 `rom_num+1`의 라이브 바닥 물건을 쓴다(`worldGraph.get(roomId+1)`) | 17곳 모두 창고 방이 있고 값이 방 파일에 인라인으로 들어 있다. 별도 상점 설정은 발명이다(economy D5 보류 해소) |
| D4 `ShopItem.objnum` 제거 | 가격 게이트 입력에서 objnum을 뺀다 | 바닥 `ItemInstance`에 objnum이 없고, 창고 값이 템플릿과 달라 역추적할 수 없다. buy 게이트는 value만 쓴다 |
| D5 복제 | `toOwnedObject` + 새 `buyTransition`(OPERM2·OPERMT·OTEMPP 해제), 내용물은 복제하지 않는다(호출부가 `contains: []`를 넘긴다) | 오라클 command7.c:213-215. 얕은 복사로 내용물 포인터를 공유하는 건 원본 버그다 |
| D6 사 개수 | `착용 수 + min(200, 미착용 수) > 200`, 보따리 내용물 제외 | 오라클 `count_inv(ply, 0)`. `shopService.buy`의 invCount에 이 값을 넣는다 |
| D7 수리 인챈트 하향 | 이번에 이식하고, 굴림은 broke와 내구도 사이에 둔다 | 실데이터 창고에 OENCHA·adjustment 물건이 있다. 생략하면 강화가 수리 뒤에도 남는다(사용자 결정) |
| D8 영속 | 기존 write-behind 마킹만 쓰고 "더하는 쪽 먼저" 순서를 따른다. 은행 직접 쓰기는 쓰지 않는다 | #43과 부딪치지 않는다(이슈 범위 변경 2026-12-18). 제물 처리(D8 선례)와 같은 모양이다 |
| D9 거부 표현 | 판정 거부는 `error{rule_rejected, 원문}`, 수리 파손은 `shop:result{broken}` | 문 명령 선례. 파손은 금화·소지품이 바뀌는 결과다 |
| D10 판매 두 배 | `rng(1,250) === 9`(기존 `sell`), 벽시계 의존은 버린다 | economy 스펙 A8 §10-e |

## 5. Non-goals

- 몬스터 상점 구입·선택(D1), 은행 명령(#275), `양도`(give) 명령
- 물물교환(trade), 상점 재고 소진·재입고(상점은 복제·무소진)
- 창고 방 접근 차단: 619·2652·3189·3375·3477은 걸어 들어가 물건을 주울 수 있다. 오라클과 같으므로 그대로 둔다
- gold 상한값 확정(economy Open Q#3), 상점 방 바닥 상태 영속화
- 서수 순서를 이름순으로 맞추는 작업(#142 divergence 유지)

## 6. Open Questions

1. 무기 인챈트 하향의 `shotsmax −= adj×10`은 원본에 하한이 없어 음수가 될 수 있다. 소유 문서 스키마가 음수를 허용하지 않으면 `max(…, 0)`으로 막고 divergence로 기록할지, 실데이터 최소값(shotsmax ≥ adj×10)을 테스트로 고정해 충분하다고 볼지 정해야 한다. 계획 단계에서 스키마를 확인하고 정한다.
2. 창고 2652·3375의 사물함(OCONTN·ONOTAK·OSCENE)이 품목에 나오고 살 수 있다. 오라클 buy는 ONOTAK을 보지 않으므로 as-shipped로 두는 것이 기본값이다. 문제가 되면 후속에서 다룬다.

## 7. Related Documents

- [`docs/specs/economy.md`](../../specs/economy.md) — shopService·priceConfig·carry
- [`docs/specs/door-commands.md`](../../specs/door-commands.md) — 명령 하나 + action 분기, 판정 표, 관찰 통지 선례
- [`docs/specs/items-equipment.md`](../../specs/items-equipment.md) · [`name-matching.md`](../../specs/name-matching.md) · [`transport-protocol.md`](../../specs/transport-protocol.md) · [`save-policy.md`](../../specs/save-policy.md)
- 오라클: `legacy/muhan/src/command7.c:139-338`, `command8.c:202-298`, `files1.c:90`(count_inv), `global.c:311-319`
- 후속: #275 은행 명령, 몬스터 상점 구입·선택(신규 이슈)
