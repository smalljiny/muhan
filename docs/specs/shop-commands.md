# 상점 명령 (품목·사·팔아·가치·수리)

> 방 상점 명령 5종(`command7.c:139-338`, `command8.c:202-298`)을 라이브 세션에 연결한다. 창고 방 재고 해석, 명령별 판정 순서와 원문 거부 문구, 수리 굴림과 인챈트 하향, write-behind 영속 순서, 같은 방 관찰 통지, 웹 클라이언트 입력·표시를 다룬다(#203). 같은 문서의 "몬스터 상점" 절은 MPURIT 몬스터의 `선택`·`구입`(`command10.c:492-650`)을 다룬다(#277).

## 개요

순수 거래 규칙(`economy/shopService.ts`의 buy·sell·repair, 가격 공식)은 [`economy.md`](economy.md)가 기준이다. 이 계층은 그 규칙을 플레이어 명령으로 연결한다.

- **품목**은 RSHOPP 방에서 창고 방(`rom_num+1`)의 바닥 아이템을 이름, 종류, 가격으로 나열한다.
- **사**는 창고 아이템을 이름+서수로 지목해 복제본을 소지품에 넣는다. 창고는 줄지 않는다(복제·무소진).
- **팔아**는 RPAWNS 방에서 미착용 소지품을 팔아 금화를 받는다. 1/250 확률로 두 배를 받는다.
- **가치·가격**은 RPAWNS에서는 판매가를, RREPAI에서는 수리비를 알려 준다.
- **수리**는 RREPAI에서 무기·방어구의 내구도를 복원한다. 파손 굴림과 인챈트 하향이 있다.

판정 순서와 문구는 규칙 표(`ws/shopGates.ts`)가, 상태 변경과 영속 마킹은 `ws/handlers/shopTrade.ts`가 맡는다. 문 명령([`door-commands.md`](door-commands.md))과 같은 분리다. 품목을 뺀 네 명령은 오라클 위치에서 행위자의 은신(PHIDDN)을 풀고, 성공하면 같은 방의 다른 점유자에게 알린다.

실데이터에는 RSHOPP 방 17곳(모두 창고 방이 있다), RPAWNS 1곳(1004), RREPAI 1곳(1025)이 있다.

몬스터 상점은 방이 아니라 MPURIT 몬스터가 파는 상점이다. 판매 목록은 창고 방 바닥이 아니라 몬스터의 `carry`(아이템 템플릿 번호)에서 오고, 구입한 아이템은 템플릿으로 새로 만든다(몬스터 상점 절).

## 구조 / 스키마

### 모듈

| 파일 | 패키지 | 역할 |
|---|---|---|
| `world/roomFlags.ts` | server | `RSHOPP=0`·`RPAWNS=2`·`RREPAI=7` 방 플래그 상수 |
| `items/flags.ts` | server | `ONOFIX=15` 상수 |
| `items/flagTransitions.ts` | server | `buyTransition` — 복제본의 OPERM2·OPERMT·OTEMPP 해제(c7:213-215) |
| `items/carryState.ts` | server | 사 전용 개수 `buyInvCount`(오라클 `count_inv(0)`), 몬스터 구입 전용 개수 `purchaseInvCount`(오라클 `count_inv(-1)`, 착용품 제외) |
| `economy/shopService.ts` | server | buy·sell·repair 순수 규칙. repair에 인챈트 하향 단계를 둔다 |
| `ws/shopGates.ts` | server | 명령별 판정 순서 `checkShopGates`(은신 해제 전·후 두 단계)와 원문 문구 `SHOP_MESSAGES` |
| `ws/shopDeps.ts` | server | `ShopHandlerDeps`·`assembleShopDeps`(아이템 deps 참조 + `resolveRoomById`) |
| `ws/handlers/shopCommand.ts` | server | `createShopHandler` — action 분기, 명령별 흐름 |
| `ws/handlers/shopTrade.ts` | server | `applyBuy`·`applySell`·`prepareRepair`·`applyRepair`·`applyRepairBroken` — 상태 변경과 영속 마킹 |
| `ws/handlers/shopObservers.ts` | server | `notifyShopObservers` — 같은 방 관찰 통지 |
| `info/appraise.ts` | server | `itemKind` — type을 품목의 종류로 바꾼다. `감정`과 같은 표를 읽는다([`item-burn-appraise.md`](item-burn-appraise.md)) |
| `protocol/shopEvents.ts` | shared | `shop:list`·`shop:result`·`shop:observed` 스키마 |
| `commandLine/interpretShopCommand.ts` | client | 입력란 문장 → `item:shop` 또는 로컬 거부 |
| `components/describeShopEvent.ts` | client | 빈 품목·결과·관찰 이벤트의 로그 문구 |
| `components/logTable.ts`·`components/LogTableView.tsx` | client | 품목 표의 글과 그리기 |
| `components/describeAppraise.ts` | client | 종류의 이름 표 `ITEM_KIND_NAMES`. `감정`의 글과 품목 표가 함께 쓴다 |

`liveWorldWiring.ts`에는 `resolveRoomById` 전달만 더하고 조립은 `shopDeps.ts`에 둔다. `ShopHandlerDeps`는 아이템 deps의 구조적 부분집합이라 라우터를 import하지 않는다.

### 와이어 계약

명령 하나(`item:shop`)와 이벤트 셋을 둔다. 정의는 [`protocol-commands.md`](protocol-commands.md)·[`protocol-events.md`](protocol-events.md)가 기준이다.

```ts
// 명령
{ type: 'item:shop', action: 'list' | 'buy' | 'sell' | 'value' | 'repair',
  target?: string, ordinal?: number, objectId?: string, id?: string }
// 품목 — 행위자에게 1건
{ type: 'shop:list', items: { name: string, price: number, kind: ItemKind | null }[] }
// 본인 결과 — 행위자에게 1건
{ type: 'shop:result', action: 'buy' | 'sell' | 'value' | 'repair', item: string, amount: number,
  lucky?: boolean, broken?: boolean, downgraded?: boolean, valueKind?: 'pawn' | 'repair',
  objectId?: string }
// 관찰 — 본인을 뺀 같은 방 점유자에게 1건씩
{ type: 'shop:observed', action: 'buy' | 'sell' | 'value' | 'repair', actor: OccupantRef,
  item: string, phase?: 'handover' | 'broken' }
```

- `kind`는 아이템의 종류이고 늘 싣는다. 무기는 `sharp`·`thrust`·`blunt`·`pole`·`missile`, 그 밖은 `armor`·`potion`·`scroll`·`wand`·`container`·`key`·`light`다(위의 `ItemKind`). `감정` 결과의 `weaponClass`와 `category`에 있는 값과 같다. 원본의 `감정`이 `모르겠음`으로 적는 type 13과 이름을 적지 않는 10, 14, 그 밖의 type은 `null`이다.
- `target`은 길이 상한 `COMMAND_TARGET_MAX`, 서수는 1..99이고 `target`이 있을 때만 허용한다. 인자가 비면 서버가 원문 "무엇을 …"으로 거부한다. list는 `target`을 무시한다.
- `objectId`는 소지품 항목의 id다. sell, value, repair에서만 허용하고 `target`, `ordinal`과 함께 싣지 못한다. 전당포와 수리점의 소지품 버튼이 쓴다([`transport-shell.md`](transport-shell.md#전당포와-수리점의-소지품)).
- `amount`: buy=가격, sell=받은 금액(lucky면 두 배), value=판매가 또는 수리비, repair=건넨 수리비.
- 선택 플래그는 그 일이 일어났을 때만 `true`로 싣는다. `lucky`는 sell에서만, `broken`·`downgraded`는 repair에서만 허용한다. `broken`과 `downgraded`는 동시에 `true`일 수 없다(하향 굴림은 파손 판정 뒤에만 있다). `valueKind`와 `objectId`는 value에서 필수이고 다른 action에서는 허용하지 않는다. `objectId`는 값을 매긴 물건의 id이고, 이름이나 번호로 물었을 때도 싣는다.
- `downgraded`는 인챈트 하향이 일어난 수리에서 수리점 주인 대사(c8:278)를 그리기 위한 필드다.
- `phase`는 repair 관찰에서 필수이고 다른 action에서는 허용하지 않는다.
- 판정 거부는 모두 `error{rule_rejected, 원문}`이고 `id`를 `correlationId`로 반향한다. 수리 파손은 거부가 아니라 `shop:result{repair, broken:true}`다.
- 금화 변화는 `character:stats`로, 소지품 변화는 `inventory:added`·`inventory:removed`·`inventory:updated`로 함께 보낸다.

## 동작

### 재고 출처

창고는 상점 방 번호 +1 방(`worldGraph.get(roomId+1)`)의 라이브 바닥 아이템이다. 창고 아이템은 `resolveRoomItem`(OINVIS 게이트)으로, 소지품은 `resolveUnwornTarget`(미착용만)으로 해석한다. 이름과 번호는 오라클 `find_obj`와 같이 찾는다. `objectId`는 그 id의 물건을 찾고, 투명체를 감지하지 못해도 본인의 투명한 물건을 찾는다. 품목은 창고 바닥 아이템을 방 순서대로 싣고, 가격은 `buyPrice(value)`, 종류는 창고에 놓인 아이템의 type으로 정한 `itemKind(type)`이다. 산 아이템을 `감정`한 종류와 같다.

### 명령별 판정 순서

| 명령 | 판정 순서 → 거부 문구 | 성공 |
|---|---|---|
| 품목 c7:139 | RSHOPP 아님 "여기는 상점이 아닙니다." → 창고 방 없음 "살 물건이 없습니다." | `shop:list`. 은신 해제·관찰 통지 없음 |
| 사 c7:169 | RSHOPP 아님 "여기는 상점이 아닙니다." → 대상 없음 "무엇을 사시려구요?" → 창고 없음 "살 물건이 없습니다." → 창고 미해석 "그런 물건은 팔지 않습니다." → 금화 부족 "돈도 없으면서... 외상사절!" → 개수 또는 무게 초과 "당신은 더이상 가질 수 없습니다." | 은신 해제(:211), 복제본을 소지품에 넣고 금화 차감, 관찰 통지 |
| 팔아 c7:227 | RPAWNS 아님 "여기는 전당포가 아닙니다." → 대상 없음 "무엇을 파시려구요?" → 은신 해제 → 미해석 "당신은 그런 물건을 갖고 있지 않습니다." → low-value·low-quality "전당포주인이 \"그런 쓰레기는 안사요!\"라고 말합니다." → bound-item "…\"그런건 안사요!\"…" → non-empty-container "…\"그 안에 뭔가가 들어있군요.\"…" → unsellable-type "…\"두루마기나 독약같은것은 안사요!\"…" | 금화 가산(1/250이면 두 배), 아이템 삭제, 관찰 통지 |
| 가치·가격 c7:294 | RPAWNS·RREPAI 둘 다 아님 "전당포에 가셔서 물건의 가치를 알아보세요." → 대상 없음 "어떤 물건의 가치를 알고 싶으세요?" → 은신 해제 → 미해석 "당신은 그런 물건을 갖고 있지 않습니다." | RPAWNS면 `sellPrice`, 아니면 `repairCost`. 관찰 통지 |
| 수리 c8:202 | 대상 없음 "무엇을 수리하시려구요?" → RREPAI 아님 "여기서는 수리할 수 없습니다." → 미해석 "당신은 그런 물건을 갖고 있지 않습니다." → 은신 해제 → ONOFIX "그것은 수리할수 없는 물건입니다." → 무기·방어구 아님 "수리점 주인이 \"무기나 방호구만 수리할 수 있네.\"…" → `shotscur > max(3, trunc(shotsmax/10))` "…\"그건 아직 멀쩡한데...\"…" → 금화 부족 "…\"공짜로는 수리해줄 수 없네. 돈을 더 벌어오게나..\"…" | 수리 굴림(아래) |

- 판정 순서는 원본 그대로다. 수리만 대상 검사가 방 검사보다 먼저다.
- `objectId`로 불러도 순서, 문구, 은신을 푸는 때가 같다. 대상 검사는 통과하고, 소지품에 없거나 착용 중인 물건의 id면 미해석 문구로 거부한다.
- 은신 해제 위치가 명령마다 달라, 판정 표를 "해제 전 단계"와 "해제 후 단계"로 나눈다. 핸들러는 두 단계 사이에서 `deps.releaseStealth`를 부르고 이후 단계에는 반환된 엔트리를 쓴다.
- 사의 개수는 오라클 `count_inv(0)`대로 `착용 수 + min(200, 미착용 수)`이고(보따리 내용물 제외) `> 200`이면 거부한다. 줍기용 `carryState`(`count_inv(-1)`)와 달라 `buyInvCount`를 따로 둔다.
- 사의 무게는 `weight_ply + 무게(복제본) > maxWeight`이면 거부한다. 복제본은 내용물이 없으므로 그 무게에 창고 원본의 내용물은 들어가지 않는다(제약사항 참고).

### 사 복제본

복제본은 `toOwnedObject({ ...창고 물건, contains: [] }, buyTransition)`으로 만든다. 호출부가 빈 내용물을 넘겨 내용물을 복제하지 않는다. 오라클은 구조체를 얕게 복사해 내용물 포인터를 공유하는데, 이는 원본 버그라 이식하지 않는다.

### 수리 굴림

1. 수리비 `trunc(value/4)`를 건넨다.
2. `broke = rng(1,100) + bonusOf(piety)`다. `(broke ≤ 15 && shotscur < 1) || (broke ≤ 5 && shotscur > 0)`이면 파손이다. 수리비를 돌려주고(net 0) 아이템을 삭제한 뒤 끝낸다.
3. 인챈트 하향: `(OENCHA || adjustment ≠ 0)`일 때만 `rng(1,50)`을 굴린다. 결과가 piety보다 크면 하향한다.
   - 몸통(BODY) 방어구는 `armor = max(armor − adj×2, 0)`, 그 밖의 방어구는 `armor = max(armor − adj, 0)`이다.
   - 무기(`type ≤ MISSILE`)는 `shotsmax = max(shotsmax − adj×10, 0)`, `pdice = max(pdice − adj, 0)`이다.
   - 그다음 `adjustment = 0`으로 만들고, 핸들러가 문서의 OENCHA 비트를 지운다.
4. `shotscur = trunc(shotsmax × rng(5,9) / 10)`이다. 하향된 shotsmax를 쓴다.

굴림 순서는 broke → (조건부) 하향 → 내구도다. 파손은 1회, 비인챈트 성공은 2회, 인챈트 성공은 3회 굴린다.

핸들러 흐름은 다음과 같다.

- **파손**: 관찰 `handover` → 인벤 제거·삭제 마킹(`applyRepairBroken`) → 관찰 `broken` → `shop:result{broken:true}`.
- **성공**: 갱신 문서를 만들어 저장 스키마로 검증(`prepareRepair`, 상태 변경 없음) → 관찰 `handover` → 등록·마킹(`applyRepair`) → `shop:result`(하향이면 `downgraded:true`). 검증이 실패하면 관찰자에게 아무것도 보내지 않고 본인에게 `error{internal}`만 돌려준다. 금화와 아이템은 바뀌지 않는다.

관찰자가 보는 순서(건넴 → 실수 또는 완료)는 성공·파손 모두 오라클과 같다.

### 영속과 이벤트 순서

금화·소지품 변경은 기존 write-behind 마킹(`markCharacterDirty`·`markCharacterDirtyRelocating`·`markObjectDirty`·`markObjectDeleted`)으로 영속한다. 은행 직접 쓰기 경로는 쓰지 않는다. 라이브 상태는 한 번의 register로 함께 바꾸고, 마킹은 "더하는 쪽 먼저" 순서로 부른다. 빠지는 쪽은 꼬리 이동 seam(`markDirtyRelocating`)으로 마킹한다. 팔아·수리 파손의 툼스톤(`markObjectDeleted`)과 사·수리 성공의 금화 차감 캐릭터(`markCharacterDirtyRelocating`)가 여기에 든다. `markCharacterDirtyRelocating`은 아이템 명령 묶음(`assembleItemCommandDeps`)이 조립하고 상점·몬스터 상점 deps가 참조 그대로 받는다([`save-policy.md`](save-policy.md) #224 D8).

| 명령 | 등록·마킹 순서 | 이벤트 |
|---|---|---|
| 사 | 인벤 삽입 + 금화 차감을 한 번에 register → `markObjectDirty(새 문서)` → `markCharacterDirtyRelocating`(꼬리 이동) | `inventory:added`, `character:stats`, `shop:result` |
| 팔아 | 금화 가산 + 인벤 제거를 한 번에 register → `markCharacterDirty` → `markObjectDeleted` | `inventory:removed`, `character:stats`, `shop:result` |
| 수리 성공 | 아이템 갱신 + 금화 차감을 register → `markObjectDirty` → `markCharacterDirtyRelocating`(꼬리 이동) | `inventory:updated`, `character:stats`, `shop:result` |
| 수리 파손 | 인벤 제거를 register(금화 불변) → `markObjectDeleted` | `inventory:removed`, `shop:result{broken}` |

사·수리 성공은 이동·health-pulse·전투 통지·같은 명령의 은신 해제가 같은 flush에서 캐릭터 키를 먼저 남겨 두어도, 그 키를 꼬리로 옮겨 아이템 write가 금화가 빠진 캐릭터 write보다 먼저 시도된다. 팔아의 금화 가산은 더하는 쪽이라 일반 `markCharacterDirty`다. 보장은 tracker 대기 단계에서 명령 하나 안의 순서에 한한다(제약사항 참고, 회귀 테스트 `ws/handlers/shopMarkOrder.test.ts`).

### 관찰 통지 (`notifyShopObservers`)

문 명령 선례(`actorObservedFor`)를 따른다. 같은 방의 본인을 뺀 점유자에게 1건씩 보낸다. 행위자가 투명(PINVIS)이고 관찰자가 그를 보지 못하면(PDINVI 없음) 그 관찰자에게는 보내지 않는다. 한 관찰자에게 보내다 실패해도 나머지에게는 계속 보낸다.

### 클라이언트 입력 (`interpretShopCommand`)

- 입력 형태는 `품목`, `<물건> [n] 사|팔아|가치|가격|수리`다. 둘째 이후 인자는 버린다. 이름은 32자로 자르고 서수 1은 생략한다.
- 와이어가 받지 못하는 서수(0·음수·100 이상)는 보내지 않고 원문으로 로컬 거부한다. 사는 "그런 물건은 팔지 않습니다.", 그 밖의 명령은 "당신은 그런 물건을 갖고 있지 않습니다."다.

### 클라이언트 표시 (`describeShopEvent`)

원문을 따르되, 이름 뒤 조사는 원문이 고정 조사로 쓴 자리까지 [이름의 받침으로 고른다](transport-shell.md#이름-뒤-조사). 원문 안쪽 `\n` 조각은 공백 하나로 잇는다.

- 품목: 상품이 있으면 로그 안의 표로 그린다. 제목은 `상품들`, 덧붙이는 말은 `가진 돈 <n>냥`이고, 줄마다 이름, 종류, `<price>냥`을 둔다. 종류가 `null`이면 그 자리를 비운다. 값이 가진 돈보다 큰 상품은 흐리다. 줄을 누르면 부름말이 입력줄에 들어가고 `사`를 눌러 산다. 규칙과 한계는 [`transport-shell.md`](transport-shell.md#로그-안의-표)에 있다. 상품이 없으면 원문의 머리 `상품들:` 한 줄이다.
- 사: "당신은 {I}을/를 샀습니다"(원문에 마침표가 없다)
- 팔아: "제가 {I}을/를 사죠." + (lucky면 "오늘은 기분이 좋으니 두배로 드리죠.") + "전당포주인이 당신에게 {n}냥을 줍니다."
- 가치·가격: "상점주인이 \"{I}이라면/라면 {n}냥  정도는 드릴 수  있어요.\"라고 말합니다."(두 칸 공백은 원문) / "상점주인이 \"{I}을/를 수리하는데 {n}냥이 듭니다.\"라고 말합니다."
- 수리: "당신은 수리점 주인에게 수리비 {n}냥을 건네주었습니다." 뒤에
  - 파손이면 "수리점 주인이 \"이런~~! 수리를 하다 부러뜨렸네. 미안하네\"라고 말합니다." + "수리점주인이 당신에게 돈을 돌려주었습니다."
  - 아니면 (downgraded면 "수리점 주인이 \"수리가 다되었네.\"라고 말합니다.") + "수리점 주인이 당신에게 {I}을/를 되돌려 줍니다." + "그것은 거의 새것처럼 보입니다."
- 관찰: "{M}이/가 {I}을/를 샀습니다." · "{M}이/가 전당포주인에게 {I}을/를 팝니다." · "{M}이/가 {I}의 가치를 알아봅니다." · "{M}이/가 수리를 위해 수리점 주인에게 {I}을/를 건네주었습니다." · "이런 주인이 실수를 했습니다."

`shop:list`·`shop:result`는 본인 조작 결과라 transient 오류를 해제하고, `shop:observed`는 해제하지 않는다. 세 이벤트 모두 전투 탭 대상이 아니다.

## 몬스터 상점 (선택·구입)

MPURIT(36) 몬스터가 파는 아이템을 `선택`으로 보고 `구입`으로 산다(원본 `command10.c` `selection` :592-650, `purchase` :492-583, #277). 실데이터 MPURIT 몬스터는 8종(문주·아가씨·장사꾼·한약방 주인·빠텐더·슈퍼마켓 아주머니 등)이고, 모두 `carry`가 앞에서부터 채워지고 중복이 없다. 순수 가격·개수 규칙은 [`economy.md`](economy.md)의 `purchase()`와 `mobBuyPrice`(`max(10, value)`)다.

- **선택**(`<몬스터>[ n] 선택`)은 판매 목록(번호·이름·가격, 해석 실패 칸은 "매진")을 행위자에게 보낸다. 상태 변경과 관찰 통지가 없다.
- **구입**(`<몬스터>[ n] <물건>[ n] 구입`)은 판매 목록에서 아이템을 골라 템플릿으로 새 아이템을 만들어 소지품에 넣고 금화를 차감한다. 같은 방 관찰자에게 알린다.
- 은신 해제는 없다. 원본 두 함수 모두 PHIDDN을 건드리지 않는다.

### 모듈 (몬스터 상점)

| 파일 | 패키지 | 역할 |
|---|---|---|
| `economy/merchantStock.ts` | server | `merchantStockSlots`·`merchantStock` — `carry`를 판매 항목(슬롯 순서 템플릿 배열, 실패 칸 `null`)으로 해석하는 순수 함수 |
| `ws/merchantGates.ts` | server | 명령별 판정 순서 `checkMerchantGates`와 원문 문구 `MERCHANT_MESSAGES`, 규칙 거부 변환 `merchantRejectMessage` |
| `ws/merchantDeps.ts` | server | `MerchantHandlerDeps`·`assembleMerchantDeps`(시전 deps 부분집합 + 아이템 deps + `objectTemplates`) |
| `ws/handlers/merchantCommand.ts` | server | `createMerchantHandler` — action 분기, 구입의 개수·무게·금화·상태 변경 흐름 |
| `ws/handlers/merchantObservers.ts` | server | `notifyMerchantObservers` — 같은 방 관찰 통지 |
| `items/objectTemplate.ts` | server | `instantiateObjectTemplate` — 템플릿 → `ItemInstance`(몬스터 소지품 굴림 `carryRoll`과 공유) |
| `items/flagTransitions.ts` | server | `purchaseTransition` — flags를 그대로 돌려주는 항등 전이 |
| `protocol/merchantEvents.ts`·`protocol/commands.ts` | shared | `merchant:list`·`merchant:result`·`merchant:observed` 스키마, `item:merchant` 명령과 `merchantActionSchema` |
| `commandLine/interpretMerchantCommand.ts` | client | 입력란 문장 → `item:merchant` 또는 로컬 거부 |
| `components/describeMerchantEvent.ts` | client | 선택 목록·구입 결과·관찰 이벤트의 로그 문구 |
| `components/legacyPad.ts`·`components/GameLogRow.tsx` | client | 이름 칸 EUC-KR 폭 맞춤, `merchant:list` 행의 줄바꿈·정렬 공백 보존 |

`liveWorldWiring.ts`는 묶음의 선택 필드 `objectTemplates`를 받아 wiring 출력에 싣고(미지정이면 빈 인덱스), `assembleMerchantDeps`가 이를 소비한다. 부팅(`index.ts`)이 한 번 로드한 같은 템플릿 인덱스를 넘긴다. `merchantDeps`·`merchantCommand`는 라우터를 import하지 않는다(문 명령·방 상점과 같은 순환 방지).

### 판매 목록 (`carry`)

- 몬스터(`CreatureInstance`)는 판매 목록 `carry`(objnum 배열, 0 = 빈칸, 콘텐츠·불변)를 들고 있다. 타입에서는 선택 필드(`carry?`)이고, 팩토리는 템플릿 스폰·방에 박힌 몬스터 두 출처 모두 항상 배열(없으면 `[]`)을 채운다. 소비자는 `creature.carry ?? []`로 읽는다. 출처는 [`creature-spawn.md`](creature-spawn.md)다.
- 판매 항목 `merchantStockSlots(carry)`는 `carry`에서 0보다 큰 값을 처음 나온 순서대로 중복 없이 모은 목록이다. 원본 dedupe 루프는 `obj_num[i]`·`carry[i]`처럼 인덱스를 섞어 쓰는 버그가 있다. 이식하지 않고(D16) 위 규칙으로 둔다. 실데이터 8종은 결과가 같다.
- `merchantStock(carry, templates)`는 각 슬롯을 아이템 템플릿 인덱스로 해석한다. 실패한 칸은 `null`(매진, 원본 `load_obj < 0`)이다. 선택 목록은 이 배열을 그대로 싣고, 구입 매칭은 `null`을 뺀 뒤 쓴다. 해석 실패 칸도 판매 항목 개수에는 센다(원본 `maxitem`과 같다). 실패 칸만 있는 몬스터는 "팔 물건 없음"이 아니라 전부 매진인 목록이 된다.

### 와이어 계약

명령 하나(`item:merchant`)와 이벤트 셋을 둔다. 정의는 [`protocol-commands.md`](protocol-commands.md)·[`protocol-events.md`](protocol-events.md)가 기준이다. 방 상점 `item:shop`과 별도 variant인 이유는 몬스터 지목·매진 칸·문구가 달라 `item:shop`을 넓히면 action별 필드 제약이 복잡해지기 때문이다(D12).

```ts
// 명령
{ type: 'item:merchant', action: 'list' | 'buy',
  merchant?: string, merchantOrdinal?: number, target?: string, ordinal?: number, id?: string }
// 선택 결과 — 행위자에게 1건
{ type: 'merchant:list', merchant: string, items: ({ name: string, price: number } | null)[] }
// 구입 결과 — 행위자에게 1건
{ type: 'merchant:result', merchant: string, item: string, amount: number }
// 관찰 — 본인을 뺀 같은 방 점유자에게 1건씩
{ type: 'merchant:observed', actor: OccupantRef, merchant: string, item: string, amount: number }
```

- 문자열 필드는 `COMMAND_TARGET_MAX` 상한, 서수는 1..99이고 대응 이름이 있을 때만 허용한다(`merchantOrdinal`은 `merchant`가, `ordinal`은 `target`이 있을 때). 인자가 비면 서버가 원문으로 거부한다.
- `items`의 `null`은 매진 칸이다. `price`는 `mobBuyPrice(value)`다.
- `list`는 `target`·`ordinal`을 무시한다(`item:shop`의 list 선례).
- 판정 거부는 금화 부족을 포함해 모두 `error{rule_rejected, 원문}`이고 `id`를 `correlationId`로 반향한다(D17).
- 구입 성공은 `inventory:added`, `character:stats`, `merchant:result` 순으로 행위자에게 보낸다.

### 판정 순서 (`checkMerchantGates` + 핸들러)

| 명령 | 판정 순서 → 거부 문구 | 성공 |
|---|---|---|
| 선택 c10:592 | 몬스터 인자 없음 "누구의 물건을 봅니까?" → 몬스터 미해석 "그런 사람은 없습니다." → MPURIT 아님 "{M}은/는 아무것도 없습니다." → 판매 항목 없음 "{M}은/는 팔 물건이 없습니다." | `merchant:list` |
| 구입 c10:492 | 몬스터 인자 없음 "무엇을 구입하시려구요?" → 물건 인자 없음 "사용법: <괴물이름> <물건> 구입" → 몬스터 미해석 "그것은 여기 없습니다." → MPURIT 아님 "당신은 {m}에게서 물건을 구입할 수 없습니다." → 판매 항목 없음 "{M}은/는 팔 물건을 갖고 있지 않습니다." → 물건 미해석 "{M}이/가 \"미안합니다. 그런 물건은 갖고 있지 않습니다.\"라고 말합니다." → 개수 > 150 또는 무게 초과 "당신은 더이상 가질 수 없습니다." → 금화 부족 "{M}이/가 \"{amt}냥입니다. 깎아줄순 없습니다.\"라고 말합니다." | 금화 차감, 새 물건 소지, 관찰 통지 |

- 앞 여섯 단계는 순수 판정 표(`merchantGates.ts`)가, 개수·무게와 금화는 핸들러가 이어서 판정한다. 두 문구(`cannotCarry`·`noGold`)도 표와 같은 메시지 객체에 둔다.
- 순서는 원본 그대로다. 구입은 아이템 인자 검사(c10:511)가 몬스터 해석(c10:516)보다 먼저다. 개수·무게가 금화보다 먼저다(c10:564 → :577). `shopService.purchase()`도 같은 순서(개수 → 금화)로 판정한다([`economy.md`](economy.md)).
- 몬스터 해석은 기존 `resolveRoomCreature`(관찰자 플래그로 MINVIS 등 게이트)다. 원본 `find_crt(first_mon)`과 같다.
- 아이템 매칭은 판매 항목에서 `null`을 뺀 뒤, 관찰자에게 PDINVI가 없으면 OINVIS 템플릿을 **매칭 앞에서** 빼고 `matchTarget`(이름+별칭 접두, 서수)으로 고른다. 원본 c10:549의 OINVIS 조건이 `match++` 앞에 있다.
- 개수·무게는 `canCarry({ ...carryState(live, flags), invCount: purchaseInvCount(inventory) }, toWeightNode(새 물건), 'purchase')` 한 번으로 판정한다. 개수는 원본 c10:564의 `count_inv(-1)`대로 미착용 수 + 미착용 보따리 내용물(`shotscur`)이고 착용품은 세지 않는다. 줍기(c2:714-716)가 착용 수를 따로 더하는 것과 다르다. 상한은 150이다. 무게는 `weight_ply + 무게(새 물건) > maxWeight`다. 같은 소지 상태의 개수를 금화 단계(`purchase()`의 `invCount`)에도 넘긴다.
- 인자가 비었는지는 빈 문자열도 같게 본다(직접 호출 방어). 빈 접두는 `matchTarget`에서 첫 후보에 일치하므로 해석 게이트보다 먼저 거른다.
- 구입 거부 문구 `buyNoStock`은 원본 조사 코드(`"0"`)대로 `은/는`이다. 스펙 초안의 `이/가`는 옮겨 적은 오류였고, 코드는 원문을 따른다.

### 새 물건과 영속

- 새 아이템은 템플릿에서 소유 문서로 만든다(원본 `load_obj` → `add_obj_crt`). `instantiateObjectTemplate(template, id)` → `toOwnedObject(…, purchaseTransition)`다. 인챈트(`rand_enchant`)·값 변동은 하지 않고, 내용물도 넣지 않는다.
- 방 상점의 `buyTransition`(OPERM2·OPERMT·OTEMPP 해제)은 적용하지 않는다. 원본 구입은 `load_obj` 결과를 그대로 `add_obj_crt`한다(D14). `purchaseTransition`은 flags를 그대로 돌려주는 항등 전이이다.
- 상태 변경은 방 상점 사와 같은 `applyBuy`를 쓴다. `applyBuy`는 6번째 인자로 옵션 객체 `ApplyBuyOptions { transition?, source? }`(기본 `buyTransition`·`'shop'`)를 받고, 구입은 `{ transition: purchaseTransition, source: 'merchant' }`를 넘긴다. 사 동작은 기본값으로 바뀌지 않는다.
- 소유 문서 변환이 실패하면 `applyBuy`는 `error{internal, '산 물건을 소지품으로 옮길 수 없습니다'}`를 돌려주고 레지스트리·마킹을 건드리지 않는다. 로그는 `source`로 호출 경로를 가른다(아래 표). 응답·상태·마킹 순서는 경로와 무관하다.
- 등록·마킹 순서는 사와 같다: 인벤 삽입 + 금화 차감을 한 번에 register → `markObjectDirty(새 문서)` → `markCharacterDirtyRelocating`(꼬리 이동). 캐릭터 키가 먼저 대기 중이어도 명령 하나 안에서는 새 문서 write가 금화 차감 write보다 먼저 시도된다. 보장 범위와 남은 위험은 방 상점과 같다(제약사항 참고).
- 이벤트는 `inventory:added`, `character:stats`, `merchant:result`다.

| source | 변환 실패 로그 메시지 | 구조화 필드 |
|---|---|---|
| `'shop'` | `사 소유 문서 변환 실패` | `{ err, actorId, itemInstanceId, source: 'shop' }` |
| `'merchant'` | `몬스터 상점 구입 소유 문서 변환 실패` | `{ err, actorId, itemInstanceId, source: 'merchant' }` |

### 관찰 통지 (`notifyMerchantObservers`)

`notifyShopObservers` 선례를 따른다. 같은 방의 본인을 뺀 점유자에게 `merchant:observed`를 1건씩 보낸다. 투명(PINVIS) 행위자를 보지 못하는 관찰자(PDINVI 없음)에게는 보내지 않고, 행위자 이름이 해석되지 않으면 보내지 않는다. 전송은 격리해 던져도 삼키고 로그만 남기며, 한 관찰자 실패가 나머지를 막지 않는다. 선택은 관찰 통지가 없다.

### 클라이언트 입력 (`interpretMerchantCommand`)

- 입력 형태는 `<몬스터>[ n] 선택`, `<몬스터>[ n] <물건>[ n] 구입`이다. 선택은 둘째 이후 인자를, 구입은 셋째 이후 인자를 버린다. 이름은 32자로 자르고 서수 1은 생략한다. 인자가 비면 해당 필드를 싣지 않아 서버가 원문으로 거부한다.
- 와이어가 받지 못하는 서수(0·음수·100 이상)는 보내지 않고 원문으로 로컬 거부한다. 선택은 몬스터 서수에 "그런 사람은 없습니다."를 쓴다. 구입은 몬스터·아이템 인자가 모두 있을 때 어느 서수든 "그것은 여기 없습니다."를 쓴다. 원본의 아이템 지목 실패 문구는 몬스터 이름이 든 대사라 클라이언트가 만들 수 없다(D18).
- **로컬 거부 범위(D18)**: 구입에 아이템 인자가 없으면(`<몬스터>[ n] 구입`) 몬스터 서수가 범위 밖이어도 로컬 거부하지 않는다. 서수를 빼고 `{action:'buy', merchant}`만 보내고, 서버가 "사용법: <괴물이름> <물건> 구입"으로 답한다. 원본은 인자 개수 검사(c10:511)가 몬스터 해석(c10:516)보다 먼저라서다. 로컬 거부는 아이템 인자까지 있어 몬스터·아이템 해석 단계에 닿는 입력에만 적용한다.

### 클라이언트 표시 (`describeMerchantEvent`)

원문을 따르되 이름 뒤 조사는 받침으로 고른다(방 상점과 같다).

- 선택: 머리 "{M}의 물건들:" 뒤에 행 "{n}) {이름}    {가격}냥" 또는 "{n}) 매진."을 줄바꿈으로 잇는다. n은 매진 칸을 포함한 슬롯 순서(1부터)다. 이름 칸은 원문 `%-22s`대로 EUC-KR 바이트 폭(`padLegacy`) 22칸을 채우고 넘치면 자르지 않는다. 원문 끝의 빈 줄은 로그 행 구분이 대신한다. `GameLogRow`가 `merchant:list` 행에 `pre-wrap`을 걸어 줄바꿈과 정렬 공백을 보존한다.
- 구입 결과: "당신은 {M}에게 {amt}냥을 줍니다." + "{M}이/가 \"고맙습니다. 여기 {I}이/가 있습니다.\"라고 말합니다."
- 관찰: "{행위자}이/가 {M}에게 {I}을/를 구입할 돈 {amt}냥을 줍니다."

`merchant:list`·`merchant:result`는 본인 조작 결과라 transient 오류를 해제하고, `merchant:observed`는 해제하지 않는다. 세 이벤트 모두 전투 탭 대상이 아니다.

## 제약사항

- **금화·아이템 기록 순서의 보장 범위(#278)** — 사·팔아·수리는 캐릭터 문서(금화)와 아이템 문서를 따로 dirty 마킹한다. 빠지는 쪽을 꼬리 이동으로 마킹하므로 tracker 대기 단계에서는 명령 하나 안의 시도 순서가 "더하는 쪽 → 빠지는 쪽"이다(사·수리는 아이템 → 캐릭터, 팔아는 캐릭터 → 툼스톤). 그 밖은 막지 못한다(남은 위험).
  - **같은 flush의 팔아(X) → 사(Y)**: 시도 순서가 `X 툼스톤 → Y → 캐릭터`다. 팔아의 캐릭터 자리가 사의 꼬리 이동으로 뒤로 가서, `X 툼스톤` 뒤에 중단되면 X는 없어지고 금화 가산도 빠진다. 고치기 전 순서(`캐릭터 → X 툼스톤 → Y`)에서는 Y가 없었다. 잃는 것만 바뀐다.
  - **큐 단계 적체**: 이미 checkout돼 큐에 들어간 캐릭터 엔트리의 자리는 옮기지 못한다.
  - **재시도 소진**: 한쪽 write가 재시도를 다 쓰고 폐기되면 두 문서가 어긋난다.
  - **두 write 사이 중단의 복제**: 순서가 지켜져도 아이템만 저장되고 금화 차감이 빠질 수 있다(아이템을 공짜로 얻는 쪽). 금화만 빠지는 쪽보다 덜 해로워 받아들인다. 원자성·한 트랜잭션 기록은 없다.
- **사 무게는 복제본 기준** — 무게 판정은 내용물을 뺀 복제본 무게로 한다. 오라클은 창고 원본(`weight_obj`, 내용물 포함) 무게로 판정한다. 창고에 내용물이 든 보따리가 있으면 오라클은 거부하고 이 구현은 받아들일 수 있다. 실제로 받는 아이템(내용물 없음)의 무게와 맞추었다.
- **사 무게는 은신 해제 전 엔트리로 잰다** — 판정은 해제 전 엔트리와 명령 시작 때 합성한 플래그를 쓴다. 은신 해제는 무게에 영향이 없어 결과는 같다.
- **lucky 판매 관찰은 일반 문구** — `shop:observed`는 lucky를 싣지 않으므로, lucky 판매 관찰(c7:275, 두 칸 공백) 대신 일반 판매 관찰(c7:281) 문구 하나로 그린다.
- **무기 하향 shotsmax 하한 0(divergence)** — 오라클은 하한이 없어 음수가 될 수 있다. 음수 shotsmax는 sell·repair 진입 가드에 걸려 그 아이템을 영구히 팔거나 고칠 수 없게 만들므로 0으로 막는다. shotsmax ≥ adj×10이면 결과가 같다.
- **조사는 이름의 받침으로 고른다** — 원문이 `%j`로 쓴 자리와 고정 조사(`이`·`를`·`이라면`)로 쓴 자리가 모두 같다([조사 규칙](transport-shell.md#이름-뒤-조사)).
- **클라이언트 로컬 거부는 서버 앞 단계를 건너뛴다** — 범위 밖 서수는 서버로 가지 않으므로 팔아·가치의 은신 해제 단계가 일어나지 않는다(문 명령 R7과 같은 종류).
- **창고 사물함은 그대로 판다** — 창고 2652·3375의 사물함(OCONTN·ONOTAK·OSCENE)은 품목에 나오고 살 수 있다. 오라클 buy도 ONOTAK을 보지 않는다.
- **창고 방은 열려 있다** — 619·2652·3189·3375·3477 창고 방은 걸어 들어가 아이템을 주울 수 있다. 오라클과 같다.
- **몬스터 상점: 원본 dedupe 인덱스 버그 비이식(D16)** — 원본 판매 항목 dedupe는 인덱스를 섞어 쓴다. 이식하지 않고 "0 초과·첫 등장 순서·중복 제거"로 둔다. 실데이터 MPURIT 8종은 결과가 같고, 데이터가 바뀔 때만 차이가 난다.
- **몬스터 상점: 금화 부족은 `error{rule_rejected}`(D17)** — 원본은 몬스터 대사이고 상태를 바꾸지 않는다. 포트는 다른 거부와 같이 `error{rule_rejected, 원문}`으로 보낸다(방 상점 "돈도 없으면서..." 선례).
- **몬스터 상점: 조사는 이름의 받침으로 고른다** — `%j`로 쓴 자리와 `%M는`·`%M은`처럼 고정 조사로 쓴 자리가 모두 같다. 받침과 무관한 `%m에게서`는 그대로 둔다. 구입 "팔 물건 없음"은 원문 조사 코드가 `"0"`이라 `은/는`이다(스펙 초안의 `이/가`는 옮겨 적은 오류).
- **몬스터 상점: 클라이언트 로컬 거부** — 범위 밖 서수는 서버로 가지 않으므로 서버 판정 앞 단계가 일어나지 않는다. 아이템 인자가 없는 구입은 로컬 거부하지 않는다(D18, 클라이언트 입력 참고).
- **몬스터 상점: 재고는 소진되지 않는다** — 원본처럼 템플릿을 무한 복제한다. 재입고는 없다. 교환(MTRADE)은 [`item-trade.md`](item-trade.md)가 기준이다.
- **몬스터 상점: 금화·아이템 기록 순서의 보장 범위** — 구입은 `applyBuy`를 공유하므로 방 상점 사와 같은 보장 범위와 남은 위험을 가진다(첫 항목).
- **범위 밖** — 은행 명령([`bank-items.md`](bank-items.md)), `양도`(give, [`item-give.md`](item-give.md)), 교환(trade, MTRADE, [`item-trade.md`](item-trade.md)), 재고 소진·재입고, gold 상한값, 상점 방 바닥 상태 영속화.

## 관련 문서

- [`economy.md`](economy.md) — shopService·priceConfig·carry 순수 규칙
- [`door-commands.md`](door-commands.md) — 명령 하나 + action 분기, 판정 표, 관찰 통지 선례
- [`protocol-commands.md`](protocol-commands.md)(`item:shop`·`item:merchant`)·[`protocol-events.md`](protocol-events.md)(`shop:list`·`shop:result`·`shop:observed`·`merchant:list`·`merchant:result`·`merchant:observed`)
- [`creature-spawn.md`](creature-spawn.md) — 몬스터 판매 목록 `carry`의 출처(템플릿·방 몬스터)
- [`items-equipment.md`](items-equipment.md) · [`name-matching.md`](name-matching.md) · [`save-policy.md`](save-policy.md)
- 오라클: `legacy/muhan/src/command7.c:139-338`, `command8.c:202-298`, `files1.c:90`(count_inv), `global.c:311-319`, `command10.c:484-650`(몬스터 상점 `purchase`·`selection`), `global.c:358-359`
- [`bank-items.md`](bank-items.md) — 은행 명령(같은 방 관찰 통지·판정 표 구조를 따른다)

## Decisions

| Decision | Rationale |
|---|---|
| D1 범위: 방 상점 5종(#203)을 먼저 다뤘고, 몬스터 상점(구입·선택)은 별도 이슈(#277)로 이어서 같은 문서의 "몬스터 상점" 절에 연결했다 | 몬스터 지목·carry[] 템플릿 해석이 따로 필요하고 재고 출처·문구가 달라 따로 낸 이슈다(사용자 결정) |
| D2 와이어 모양: 명령 `item:shop` 하나에 action 5종, 이벤트 3종 | 문 명령(`world:door`) 선례와 같다. 명령마다 variant를 두면 union과 클라이언트 표가 5배로 늘어난다 |
| D3 재고 출처: 오라클처럼 창고 방 `rom_num+1`의 라이브 바닥 물건을 쓴다(`worldGraph.get(roomId+1)`) | 17곳 모두 창고 방이 있고 값이 방 파일에 인라인으로 들어 있다. 별도 상점 설정은 발명이다(economy D5 보류 해소) |
| D4 `ShopItem.objnum` 제거: 가격 게이트 입력에서 objnum을 뺀다 | 바닥 `ItemInstance`에 objnum이 없고, 창고 값이 템플릿과 달라 역추적할 수 없다. buy 게이트는 value만 쓴다 |
| D5 복제: `toOwnedObject` + `buyTransition`(OPERM2·OPERMT·OTEMPP 해제), 내용물은 복제하지 않는다(호출부가 `contains: []`를 넘긴다) | 오라클 command7.c:213-215. 얕은 복사로 내용물 포인터를 공유하는 건 원본 버그다 |
| D6 사 개수: `착용 수 + min(200, 미착용 수) > 200`, 보따리 내용물 제외 | 오라클 `count_inv(ply, 0)`. `shopService.buy`의 invCount에 이 값을 넣는다 |
| D7 수리 인챈트 하향: 이식하고, 굴림은 broke와 내구도 사이에 둔다 | 실데이터 창고에 OENCHA·adjustment 아이템이 있다. 생략하면 강화가 수리 뒤에도 남는다(사용자 결정) |
| D8 영속: 기존 write-behind 마킹만 쓰고 "더하는 쪽 먼저" 순서를 따른다. 은행 직접 쓰기는 쓰지 않는다 | #43과 부딪치지 않는다. 제물 처리 선례와 같은 모양이다. |
| D9 거부 표현: 판정 거부는 `error{rule_rejected, 원문}`, 수리 파손은 `shop:result{broken}` | 문 명령 선례. 파손은 금화·소지품이 바뀌는 결과다 |
| D10 판매 두 배: `rng(1,250) === 9`(기존 `sell`), 벽시계 의존은 버린다 | economy 스펙 A8 §10-e |
| D11 몬스터 상점 판매 목록 보관: `CreatureInstance.carry`를 생성 시 옮긴다. 방에 박힌 몬스터는 변환기(`parseRoom.js`)가 `carry`를 읽어 `rooms.json`에 싣는다 | 방에 박힌 몬스터는 `templateId=null`이라 재조회할 수 없다. 싣지 않으면 방에 박힌 상인(아가씨·장사꾼 등)이 늘 "팔 물건이 없습니다"가 된다 |
| D12 몬스터 상점 와이어: 별도 명령 `item:merchant`(action 2종)와 이벤트 3종, 프로토콜 33 → 34 | 몬스터 지목·매진 칸·문구가 달라 `item:shop`을 넓히면 action별 필드 제약이 복잡해진다 |
| D13 몬스터 상점 판정 순서: 개수·무게 → 금화(원본)이고 `purchase()`도 맞춘다 | 거부 문구가 순서에 따라 달라진다 |
| D14 몬스터 상점 새 아이템 플래그: `purchaseTransition`(항등)을 적용한다. `buyTransition`은 쓰지 않는다 | 원본 구입은 `load_obj` 결과를 그대로 `add_obj_crt`한다(c10:583) |
| D15 몬스터 상점 `applyBuy` 재사용: 선택 인자 `transition`을 더해 방 상점 사와 등록·마킹 순서를 공유한다(#290에서 옵션 객체 `ApplyBuyOptions`로 바뀌었다) | 등록·마킹 순서와 반환 이벤트가 같고, 사 동작은 기본값으로 바뀌지 않는다 |
| D16 몬스터 상점 판매 항목 dedupe: 원본의 인덱스 혼용 버그를 이식하지 않고 "0 초과·첫 등장 순서·중복 제거"로 둔다 | 실데이터 MPURIT 8종 모두 결과가 같고, 버그를 재현하면 데이터가 바뀔 때만 차이가 난다 |
| D17 몬스터 상점 금화 부족 표현: 몬스터 대사 원문을 `error{rule_rejected}`로 보낸다 | 상태 불변 거부를 한 채널로 다루는 방 상점 선례 |
| D18 몬스터 상점 클라이언트 로컬 거부: 와이어가 받지 못하는 서수(1..99 밖)는 보내지 않고 원문으로 로컬 거부한다(선택 "그런 사람은 없습니다.", 구입 "그것은 여기 없습니다."). 구입에 아이템 인자가 없으면 몬스터 서수가 범위 밖이어도 거부하지 않고 서수를 빼고 보낸다 | 원본의 아이템 지목 실패 문구는 몬스터 이름이 든 대사라 클라이언트가 만들 수 없다. 원본은 인자 개수 검사(c10:511)가 몬스터 해석(c10:516)보다 먼저다 |
| D19 금화·아이템 기록 순서(#278): 쓰기 순서 보장(마킹 seam 교체)으로 다루고 트랜잭션·재시작 정합성 검사는 하지 않는다 | 저장소 전체가 이미 save-policy D8 순서 규칙을 따르고 상점만 어긋났다. 컬렉션 간 트랜잭션은 키별 큐인 저장 엔진 설계를 바꾸고 Mongo 세션 도입은 #43 범위다. 정합성 검사는 무엇이 빠졌는지 알릴 기록(저널)이 없다 |
| D20 꼬리 이동 범위: 금화가 빠지는 쪽인 `applyBuy`·`applyRepair`에만 `markCharacterDirtyRelocating`을 쓰고 `markCharacterDirty`를 전역 교체하지 않는다 | 캐릭터가 더하는 쪽인 팔아·학습·줍기에서 꼬리로 옮기면 순서가 뒤집힌다(save-policy D16의 전역 꼬리 이동 기각과 같은 이유) |
| D21 seam 형태: `createMarkCharacterDirty`에 원시 꼬리 이동 seam을 넣어 만든 별도 인스턴스를 아이템 명령 묶음에서 조립해 상점·몬스터 상점 deps에 참조 그대로 넘긴다 | 스냅샷 복사·`status` 제외·`lastSeenTick` 규칙을 한곳에 둔다. `markObjectDirtyRelocating` 조립과 같은 모양이고 `liveWorldWiring.ts`가 늘지 않는다 |
| D22 큐 단계 순서: 다루지 않고 잔여 위험으로 적는다(save-policy 후속 과제 "쓰기 간 의존 순서"에 묶음) | 큐 코얼레싱 위치를 바꾸려면 `DirtyEntry`·큐 계약이 바뀐다. 한 주기 넘는 큐 적체는 긴 DB 단절 때 생기지만, 어긋나려면 복구된 뒤 두 write 사이의 짧은 동안에 중단돼야 한다 |
| D23 중단 시 방향: 아이템·수리 결과가 먼저 저장되고 금화 차감이 뒤따른다. 사이 중단의 복제는 받아들인다 | 플레이어가 잃는 쪽보다 덜 해롭고 D8·학습의 선택과 같다. 중단 시점을 플레이어가 고를 수 없어 악용 경로가 아니다 |
| D24 은행 경계: `BankTransactionService`·은행 명령은 이 순서 규칙의 대상이 아니다 | 은행 금화는 write-behind 밖 직접 트랜잭션 경로라 실패 모델이 다르다. 조정은 `BankGoldCoordinator`가 맡는다([`save-policy.md`](save-policy.md), [`bank-items.md`](bank-items.md)) |
| D25 프로토콜: 금화 차감 순서 변경은 와이어를 바꾸지 않는다 | 서버 내부 마킹 순서만 바뀌고 이벤트·명령 형태는 같다 |
| D26 구입 변환 실패 로그 문맥(#290): `ApplyBuyOptions`의 `source`로 방 상점과 몬스터 상점 경로를 가르고, 방 상점 문구 `사 소유 문서 변환 실패`는 그대로 둔다 | `purchaseTransition` 참조로 경로를 추론하면 전이와 로그가 암묵적으로 묶인다. 기존 문구는 운영 검색어라 유지하고 몬스터 상점만 새 문구를 쓴다 |
| D27 품목에 종류만 싣는다(#459): 타격치, 방어력, 특성은 `감정`에서만 보인다. 이름이 아니라 값으로 보낸다 | 도둑만 쓰는 `감정`의 정보지만, 원본도 무기의 종류는 `봐`로 누구나 본다(command2.c:141-149). 나머지도 산 뒤에 입고 마시고 읽어 보면 안다. 직업과 `감정`처럼 글은 화면이 정한다 |
| D28 방어구의 부위(몸, 손 등)는 품목에 적지 않는다(#459) | 시안에 없고 대개 이름에 드러난다 |
