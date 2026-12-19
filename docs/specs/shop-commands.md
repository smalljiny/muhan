# 상점 명령 (품목·사·팔아·가치·수리)

> 방 상점 명령 5종(`command7.c:139-338`, `command8.c:202-298`)을 라이브 세션에 연결한다. 창고 방 재고 해석, 명령별 판정 순서와 원문 거부 문구, 수리 굴림과 인챈트 하향, write-behind 영속 순서, 같은 방 관찰 통지, 웹 클라이언트 입력·표시를 다룬다(#203).

## 개요

순수 거래 규칙(`economy/shopService.ts`의 buy·sell·repair, 가격 공식)은 [`economy.md`](economy.md)가 기준이다. 이 계층은 그 규칙을 플레이어 명령으로 연결한다.

- **품목**은 RSHOPP 방에서 창고 방(`rom_num+1`)의 바닥 물건을 이름과 가격으로 나열한다.
- **사**는 창고 물건을 이름+서수로 지목해 복제본을 소지품에 넣는다. 창고는 줄지 않는다(복제·무소진).
- **팔아**는 RPAWNS 방에서 미착용 소지품을 팔아 금화를 받는다. 1/250 확률로 두 배를 받는다.
- **가치·가격**은 RPAWNS에서는 판매가를, RREPAI에서는 수리비를 알려 준다.
- **수리**는 RREPAI에서 무기·방어구의 내구도를 복원한다. 파손 굴림과 인챈트 하향이 있다.

판정 순서와 문구는 규칙 표(`ws/shopGates.ts`)가, 상태 변경과 영속 마킹은 `ws/handlers/shopTrade.ts`가 맡는다. 문 명령([`door-commands.md`](door-commands.md))과 같은 분리다. 품목을 뺀 네 명령은 오라클 위치에서 행위자의 은신(PHIDDN)을 풀고, 성공하면 같은 방의 다른 점유자에게 알린다.

실데이터에는 RSHOPP 방 17곳(모두 창고 방이 있다), RPAWNS 1곳(1004), RREPAI 1곳(1025)이 있다.

## 구조 / 스키마

### 모듈

| 파일 | 패키지 | 역할 |
|---|---|---|
| `world/roomFlags.ts` | server | `RSHOPP=0`·`RPAWNS=2`·`RREPAI=7` 방 플래그 상수 |
| `items/flags.ts` | server | `ONOFIX=15` 상수 |
| `items/flagTransitions.ts` | server | `buyTransition` — 복제본의 OPERM2·OPERMT·OTEMPP 해제(c7:213-215) |
| `items/carryState.ts` | server | 사 전용 개수 `buyInvCount`(오라클 `count_inv(0)`) |
| `economy/shopService.ts` | server | buy·sell·repair 순수 규칙. repair에 인챈트 하향 단계를 둔다 |
| `ws/shopGates.ts` | server | 명령별 판정 순서 `checkShopGates`(은신 해제 전·후 두 단계)와 원문 문구 `SHOP_MESSAGES` |
| `ws/shopDeps.ts` | server | `ShopHandlerDeps`·`assembleShopDeps`(아이템 deps 참조 + `resolveRoomById`) |
| `ws/handlers/shopCommand.ts` | server | `createShopHandler` — action 분기, 명령별 흐름 |
| `ws/handlers/shopTrade.ts` | server | `applyBuy`·`applySell`·`prepareRepair`·`applyRepair`·`applyRepairBroken` — 상태 변경과 영속 마킹 |
| `ws/handlers/shopObservers.ts` | server | `notifyShopObservers` — 같은 방 관찰 통지 |
| `protocol/shopEvents.ts` | shared | `shop:list`·`shop:result`·`shop:observed` 스키마 |
| `commandLine/interpretShopCommand.ts` | client | 입력란 문장 → `item:shop` 또는 로컬 거부 |
| `components/describeShopEvent.ts` | client | 품목·결과·관찰 이벤트의 로그 문구 |
| `components/EventLog.tsx` | client | `shop:list` 행의 줄바꿈·정렬 공백 보존 |

`liveWorldWiring.ts`에는 `resolveRoomById` 전달만 더하고 조립은 `shopDeps.ts`에 둔다. `ShopHandlerDeps`는 아이템 deps의 구조적 부분집합이라 라우터를 import하지 않는다.

### 와이어 계약 (프로토콜 v32)

명령 하나(`item:shop`)와 이벤트 셋을 둔다. 정의는 [`transport-protocol.md`](transport-protocol.md)가 기준이다.

```ts
// 명령
{ type: 'item:shop', action: 'list' | 'buy' | 'sell' | 'value' | 'repair',
  target?: string, ordinal?: number, id?: string }
// 품목 — 행위자에게 1건
{ type: 'shop:list', items: { name: string, price: number }[] }
// 본인 결과 — 행위자에게 1건
{ type: 'shop:result', action: 'buy' | 'sell' | 'value' | 'repair', item: string, amount: number,
  lucky?: boolean, broken?: boolean, downgraded?: boolean, valueKind?: 'pawn' | 'repair' }
// 관찰 — 본인을 뺀 같은 방 점유자에게 1건씩
{ type: 'shop:observed', action: 'buy' | 'sell' | 'value' | 'repair', actor: OccupantRef,
  item: string, phase?: 'handover' | 'broken' }
```

- `target`은 길이 상한 `COMMAND_TARGET_MAX`, 서수는 1..99이고 `target`이 있을 때만 허용한다. 인자가 비면 서버가 원문 "무엇을 …"으로 거부한다. list는 `target`을 무시한다.
- `amount`: buy=가격, sell=받은 금액(lucky면 두 배), value=판매가 또는 수리비, repair=건넨 수리비.
- 선택 플래그는 그 일이 일어났을 때만 `true`로 싣는다. `lucky`는 sell에서만, `broken`·`downgraded`는 repair에서만 허용한다. `broken`과 `downgraded`는 동시에 `true`일 수 없다(하향 굴림은 파손 판정 뒤에만 있다). `valueKind`는 value에서 필수이고 다른 action에서는 허용하지 않는다.
- `downgraded`는 인챈트 하향이 일어난 수리에서 수리점 주인 대사(c8:278)를 그리기 위한 필드다.
- `phase`는 repair 관찰에서 필수이고 다른 action에서는 허용하지 않는다.
- 판정 거부는 모두 `error{rule_rejected, 원문}`이고 `id`를 `correlationId`로 반향한다. 수리 파손은 거부가 아니라 `shop:result{repair, broken:true}`다.
- 금화 변화는 `character:stats`로, 소지품 변화는 `inventory:added`·`inventory:removed`·`inventory:updated`로 함께 보낸다.

## 동작

### 재고 출처

창고는 상점 방 번호 +1 방(`worldGraph.get(roomId+1)`)의 라이브 바닥 물건이다. 창고 물건은 `resolveRoomItem`(OINVIS 게이트)으로, 소지품은 `resolveUnwornObject`(미착용만)로 해석한다. 오라클 `find_obj`와 같다. 품목은 창고 바닥 물건을 방 순서대로 싣고 가격은 `buyPrice(value)`다.

### 명령별 판정 순서

| 명령 | 판정 순서 → 거부 문구 | 성공 |
|---|---|---|
| 품목 c7:139 | RSHOPP 아님 "여기는 상점이 아닙니다." → 창고 방 없음 "살 물건이 없습니다." | `shop:list`. 은신 해제·관찰 통지 없음 |
| 사 c7:169 | RSHOPP 아님 "여기는 상점이 아닙니다." → 대상 없음 "무엇을 사시려구요?" → 창고 없음 "살 물건이 없습니다." → 창고 미해석 "그런 물건은 팔지 않습니다." → 금화 부족 "돈도 없으면서... 외상사절!" → 개수 또는 무게 초과 "당신은 더이상 가질 수 없습니다." | 은신 해제(:211), 복제본을 소지품에 넣고 금화 차감, 관찰 통지 |
| 팔아 c7:227 | RPAWNS 아님 "여기는 전당포가 아닙니다." → 대상 없음 "무엇을 파시려구요?" → 은신 해제 → 미해석 "당신은 그런 물건을 갖고 있지 않습니다." → low-value·low-quality "전당포주인이 \"그런 쓰레기는 안사요!\"라고 말합니다." → bound-item "…\"그런건 안사요!\"…" → non-empty-container "…\"그 안에 뭔가가 들어있군요.\"…" → unsellable-type "…\"두루마기나 독약같은것은 안사요!\"…" | 금화 가산(1/250이면 두 배), 물건 삭제, 관찰 통지 |
| 가치·가격 c7:294 | RPAWNS·RREPAI 둘 다 아님 "전당포에 가셔서 물건의 가치를 알아보세요." → 대상 없음 "어떤 물건의 가치를 알고 싶으세요?" → 은신 해제 → 미해석 "당신은 그런 물건을 갖고 있지 않습니다." | RPAWNS면 `sellPrice`, 아니면 `repairCost`. 관찰 통지 |
| 수리 c8:202 | 대상 없음 "무엇을 수리하시려구요?" → RREPAI 아님 "여기서는 수리할 수 없습니다." → 미해석 "당신은 그런 물건을 갖고 있지 않습니다." → 은신 해제 → ONOFIX "그것은 수리할수 없는 물건입니다." → 무기·방어구 아님 "수리점 주인이 \"무기나 방호구만 수리할 수 있네.\"…" → `shotscur > max(3, trunc(shotsmax/10))` "…\"그건 아직 멀쩡한데...\"…" → 금화 부족 "…\"공짜로는 수리해줄 수 없네. 돈을 더 벌어오게나..\"…" | 수리 굴림(아래) |

- 판정 순서는 원본 그대로다. 수리만 대상 검사가 방 검사보다 먼저다.
- 은신 해제 위치가 명령마다 달라, 판정 표를 "해제 전 단계"와 "해제 후 단계"로 나눈다. 핸들러는 두 단계 사이에서 `deps.releaseStealth`를 부르고 이후 단계에는 반환된 엔트리를 쓴다.
- 사의 개수는 오라클 `count_inv(0)`대로 `착용 수 + min(200, 미착용 수)`이고(보따리 내용물 제외) `> 200`이면 거부한다. 줍기용 `carryState`(`count_inv(-1)`)와 달라 `buyInvCount`를 따로 둔다.
- 사의 무게는 `weight_ply + 무게(복제본) > maxWeight`이면 거부한다. 복제본은 내용물이 없으므로 그 무게에 창고 원본의 내용물은 들어가지 않는다(제약사항 참고).

### 사 복제본

복제본은 `toOwnedObject({ ...창고 물건, contains: [] }, buyTransition)`으로 만든다. 호출부가 빈 내용물을 넘겨 내용물을 복제하지 않는다. 오라클은 구조체를 얕게 복사해 내용물 포인터를 공유하는데, 이는 원본 버그라 이식하지 않는다.

### 수리 굴림

1. 수리비 `trunc(value/4)`를 건넨다.
2. `broke = rng(1,100) + bonusOf(piety)`다. `(broke ≤ 15 && shotscur < 1) || (broke ≤ 5 && shotscur > 0)`이면 파손이다. 수리비를 돌려주고(net 0) 물건을 삭제한 뒤 끝낸다.
3. 인챈트 하향: `(OENCHA || adjustment ≠ 0)`일 때만 `rng(1,50)`을 굴린다. 결과가 piety보다 크면 하향한다.
   - 몸통(BODY) 방어구는 `armor = max(armor − adj×2, 0)`, 그 밖의 방어구는 `armor = max(armor − adj, 0)`이다.
   - 무기(`type ≤ MISSILE`)는 `shotsmax = max(shotsmax − adj×10, 0)`, `pdice = max(pdice − adj, 0)`이다.
   - 그다음 `adjustment = 0`으로 만들고, 핸들러가 문서의 OENCHA 비트를 지운다.
4. `shotscur = trunc(shotsmax × rng(5,9) / 10)`이다. 하향된 shotsmax를 쓴다.

굴림 순서는 broke → (조건부) 하향 → 내구도다. 파손은 1회, 비인챈트 성공은 2회, 인챈트 성공은 3회 굴린다.

핸들러 흐름은 다음과 같다.

- **파손**: 관찰 `handover` → 인벤 제거·삭제 마킹(`applyRepairBroken`) → 관찰 `broken` → `shop:result{broken:true}`.
- **성공**: 갱신 문서를 만들어 저장 스키마로 검증(`prepareRepair`, 상태 변경 없음) → 관찰 `handover` → 등록·마킹(`applyRepair`) → `shop:result`(하향이면 `downgraded:true`). 검증이 실패하면 관찰자에게 아무것도 보내지 않고 본인에게 `error{internal}`만 돌려준다. 금화와 물건은 바뀌지 않는다.

관찰자가 보는 순서(건넴 → 실수 또는 완료)는 성공·파손 모두 오라클과 같다.

### 영속과 이벤트 순서

금화·소지품 변경은 기존 write-behind 마킹(`markCharacterDirty`·`markObjectDirty`·`markObjectDeleted`)으로 영속한다. 은행 직접 쓰기 경로는 쓰지 않는다. 라이브 상태는 한 번의 register로 함께 바꾸고, 마킹은 "더하는 쪽 먼저" 순서로 부른다.

| 명령 | 등록·마킹 순서 | 이벤트 |
|---|---|---|
| 사 | 인벤 삽입 + 금화 차감을 한 번에 register → `markObjectDirty(새 문서)` → `markCharacterDirty` | `inventory:added`, `character:stats`, `shop:result` |
| 팔아 | 금화 가산 + 인벤 제거를 한 번에 register → `markCharacterDirty` → `markObjectDeleted` | `inventory:removed`, `character:stats`, `shop:result` |
| 수리 성공 | 물건 갱신 + 금화 차감을 register → `markObjectDirty` → `markCharacterDirty` | `inventory:updated`, `character:stats`, `shop:result` |
| 수리 파손 | 인벤 제거를 register(금화 불변) → `markObjectDeleted` | `inventory:removed`, `shop:result{broken}` |

마킹 순서는 dirty 집합에 올리는 순서일 뿐이고, 캐릭터 문서와 물건 문서가 DB에 기록되는 순서는 보장하지 않는다(제약사항 참고).

### 관찰 통지 (`notifyShopObservers`)

문 명령 선례(`actorObservedFor`)를 따른다. 같은 방의 본인을 뺀 점유자에게 1건씩 보낸다. 행위자가 투명(PINVIS)이고 관찰자가 그를 보지 못하면(PDINVI 없음) 그 관찰자에게는 보내지 않는다. 한 관찰자에게 보내다 실패해도 나머지에게는 계속 보낸다.

### 클라이언트 입력 (`interpretShopCommand`)

- 입력 형태는 `품목`, `<물건> [n] 사|팔아|가치|가격|수리`다. 둘째 이후 인자는 버린다. 이름은 32자로 자르고 서수 1은 생략한다.
- 와이어가 받지 못하는 서수(0·음수·100 이상)는 보내지 않고 원문으로 로컬 거부한다. 사는 "그런 물건은 팔지 않습니다.", 그 밖의 명령은 "당신은 그런 물건을 갖고 있지 않습니다."다.

### 클라이언트 표시 (`describeShopEvent`)

원문을 따르되, 받침 판정 유틸이 없어 이름 뒤 조사는 병기한다(문 명령 선례). 원문이 고정 조사로 쓴 자리도 병기한다. 원문 안쪽 `\n` 조각은 공백 하나로 잇는다.

- 품목: 머리 `상품들:` 뒤에 행 `   <이름>   가격: <price>`를 줄바꿈으로 잇는다. 이름 칸은 원문 `%-30s`대로 EUC-KR 바이트 폭(ASCII 밖 글자는 2칸) 30칸을 채우고, 넘치면 자르지 않는다. `EventLog`가 `shop:list` 행에 `white-space: pre-wrap`을 걸어 줄바꿈과 정렬 공백을 보존한다(`character:options`와 같은 목록).
- 사: "당신은 {I}을(를) 샀습니다"(원문에 마침표가 없다)
- 팔아: "제가 {I}을(를) 사죠." + (lucky면 "오늘은 기분이 좋으니 두배로 드리죠.") + "전당포주인이 당신에게 {n}냥을 줍니다."
- 가치·가격: "상점주인이 \"{I}(이)라면 {n}냥  정도는 드릴 수  있어요.\"라고 말합니다."(두 칸 공백은 원문) / "상점주인이 \"{I}을(를) 수리하는데 {n}냥이 듭니다.\"라고 말합니다."
- 수리: "당신은 수리점 주인에게 수리비 {n}냥을 건네주었습니다." 뒤에
  - 파손이면 "수리점 주인이 \"이런~~! 수리를 하다 부러뜨렸네. 미안하네\"라고 말합니다." + "수리점주인이 당신에게 돈을 돌려주었습니다."
  - 아니면 (downgraded면 "수리점 주인이 \"수리가 다되었네.\"라고 말합니다.") + "수리점 주인이 당신에게 {I}을(를) 되돌려 줍니다." + "그것은 거의 새것처럼 보입니다."
- 관찰: "{M}이(가) {I}을(를) 샀습니다." · "{M}이(가) 전당포주인에게 {I}을(를) 팝니다." · "{M}이(가) {I}의 가치를 알아봅니다." · "{M}이(가) 수리를 위해 수리점 주인에게 {I}을(를) 건네주었습니다." · "이런 주인이 실수를 했습니다."

`shop:list`·`shop:result`는 본인 조작 결과라 transient 오류를 해제하고, `shop:observed`는 해제하지 않는다. 세 이벤트 모두 전투 로그 대상이 아니다.

## 제약사항

- **금화·물건 기록 순서 미보장(알려진 위험)** — 사·팔아·수리는 캐릭터 문서(금화)와 물건 문서를 따로 dirty 마킹하고, write-behind가 두 문서를 기록하는 순서는 보장되지 않는다. 두 기록 사이에 서버가 죽으면 금화와 물건이 어긋날 수 있다. 예를 들어 사에서 물건만 저장되고 금화 차감이 빠지거나, 팔아에서 금화만 가산되고 물건이 남는다. 코드는 바꾸지 않았고, 순서 보장(또는 한 트랜잭션 기록)은 후속 이슈로 다룬다.
- **사 무게는 복제본 기준** — 무게 판정은 내용물을 뺀 복제본 무게로 한다. 오라클은 창고 원본(`weight_obj`, 내용물 포함) 무게로 판정한다. 창고에 내용물이 든 보따리가 있으면 오라클은 거부하고 이 구현은 받아들일 수 있다. 실제로 받는 물건(내용물 없음)의 무게와 맞추었다.
- **사 무게는 은신 해제 전 엔트리로 잰다** — 판정은 해제 전 엔트리와 명령 시작 때 합성한 플래그를 쓴다. 은신 해제는 무게에 영향이 없어 결과는 같다.
- **lucky 판매 관찰은 일반 문구** — `shop:observed`는 lucky를 싣지 않으므로, lucky 판매 관찰(c7:275, 두 칸 공백) 대신 일반 판매 관찰(c7:281) 문구 하나로 그린다.
- **무기 하향 shotsmax 하한 0(divergence)** — 오라클은 하한이 없어 음수가 될 수 있다. 음수 shotsmax는 sell·repair 진입 가드에 걸려 그 물건을 영구히 팔거나 고칠 수 없게 만들므로 0으로 막는다. shotsmax ≥ adj×10이면 결과가 같다.
- **조사는 병기한다** — 원문이 `%j`나 고정 조사(`이`·`를`·`이라면`)로 쓴 자리를 `이(가)`·`을(를)`·`(이)라면`으로 쓴다.
- **클라이언트 로컬 거부는 서버 앞 단계를 건너뛴다** — 범위 밖 서수는 서버로 가지 않으므로 팔아·가치의 은신 해제 단계가 일어나지 않는다(문 명령 R7과 같은 종류).
- **창고 사물함은 그대로 판다** — 창고 2652·3375의 사물함(OCONTN·ONOTAK·OSCENE)은 품목에 나오고 살 수 있다. 오라클 buy도 ONOTAK을 보지 않는다.
- **창고 방은 열려 있다** — 619·2652·3189·3375·3477 창고 방은 걸어 들어가 물건을 주울 수 있다. 오라클과 같다.
- **범위 밖** — 몬스터 상점 구입·선택(MPURIT), 은행 명령(#275), `양도`(give), 물물교환(trade), 재고 소진·재입고, gold 상한값, 상점 방 바닥 상태 영속화, 서수 이름순 정렬(#142 divergence 유지).

## 관련 문서

- [`economy.md`](economy.md) — shopService·priceConfig·carry 순수 규칙
- [`door-commands.md`](door-commands.md) — 명령 하나 + action 분기, 판정 표, 관찰 통지 선례
- [`transport-protocol.md`](transport-protocol.md) — `item:shop`·`shop:list`·`shop:result`·`shop:observed`
- [`items-equipment.md`](items-equipment.md) · [`name-matching.md`](name-matching.md) · [`save-policy.md`](save-policy.md)
- 오라클: `legacy/muhan/src/command7.c:139-338`, `command8.c:202-298`, `files1.c:90`(count_inv), `global.c:311-319`
- 후속: #275 은행 명령, 몬스터 상점 구입·선택, 금화·물건 기록 순서 보장

## Decisions

| Decision | Rationale |
|---|---|
| D1 범위: 방 상점 5종만 다룬다. 몬스터 상점(구입·선택)은 후속 이슈로 넘긴다 | 몬스터 지목·carry[] 템플릿 해석이 따로 필요하고 재고 출처·문구가 다르다(사용자 결정) |
| D2 와이어 모양: 명령 `item:shop` 하나에 action 5종, 이벤트 3종 | 문 명령(`world:door`) 선례와 같다. 명령마다 variant를 두면 union과 클라이언트 표가 5배로 늘어난다 |
| D3 재고 출처: 오라클처럼 창고 방 `rom_num+1`의 라이브 바닥 물건을 쓴다(`worldGraph.get(roomId+1)`) | 17곳 모두 창고 방이 있고 값이 방 파일에 인라인으로 들어 있다. 별도 상점 설정은 발명이다(economy D5 보류 해소) |
| D4 `ShopItem.objnum` 제거: 가격 게이트 입력에서 objnum을 뺀다 | 바닥 `ItemInstance`에 objnum이 없고, 창고 값이 템플릿과 달라 역추적할 수 없다. buy 게이트는 value만 쓴다 |
| D5 복제: `toOwnedObject` + `buyTransition`(OPERM2·OPERMT·OTEMPP 해제), 내용물은 복제하지 않는다(호출부가 `contains: []`를 넘긴다) | 오라클 command7.c:213-215. 얕은 복사로 내용물 포인터를 공유하는 건 원본 버그다 |
| D6 사 개수: `착용 수 + min(200, 미착용 수) > 200`, 보따리 내용물 제외 | 오라클 `count_inv(ply, 0)`. `shopService.buy`의 invCount에 이 값을 넣는다 |
| D7 수리 인챈트 하향: 이식하고, 굴림은 broke와 내구도 사이에 둔다 | 실데이터 창고에 OENCHA·adjustment 물건이 있다. 생략하면 강화가 수리 뒤에도 남는다(사용자 결정) |
| D8 영속: 기존 write-behind 마킹만 쓰고 "더하는 쪽 먼저" 순서를 따른다. 은행 직접 쓰기는 쓰지 않는다 | #43과 부딪치지 않는다. 제물 처리 선례와 같은 모양이다. |
| D9 거부 표현: 판정 거부는 `error{rule_rejected, 원문}`, 수리 파손은 `shop:result{broken}` | 문 명령 선례. 파손은 금화·소지품이 바뀌는 결과다 |
| D10 판매 두 배: `rng(1,250) === 9`(기존 `sell`), 벽시계 의존은 버린다 | economy 스펙 A8 §10-e |
