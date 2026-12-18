# Implementation Plan: shop-commands

## Overview

방 상점 명령 5종(품목·사·팔아·가치/가격·수리)을 라이브 세션에 연결한다(#203). 기반 상수·전이·사 전용 개수 계산을 먼저 두고, 순수 함수 `shopService`에 수리 인챈트 하향을 넣은 뒤, 와이어 계약(`item:shop`, `shop:list`·`shop:result`·`shop:observed`, PROTOCOL_VERSION 32)을 연다. 서버는 판정 표(`shopGates.ts`) → 상태 변경·영속 마킹(`shopTrade.ts`) → 명령 흐름(`shopCommand.ts`) → 레지스트리·wiring 연결 순으로 쌓고, 마지막으로 웹 클라이언트 입력 해석과 로그 문구를 붙인다. 문 명령(#272) 선례의 파일 배치·의존 방향(새 파일은 `ws/router.ts`를 import하지 않는다)을 그대로 따른다.

### 계획 단계 결정

- **P1 (스펙 Open Question 1 — 무기 하향의 shotsmax 음수)**: 소유 문서 스키마(`packages/shared/src/schema/object.ts`의 `objectPropertiesSchema.shotsmax: z.int()`)는 음수를 허용한다. 그러나 `shopService.sell`·`shopService.repair`는 진입점에서 `assertNonNegativeInt(shotsmax)`로 음수를 `invalid-input`으로 거부하므로, 음수 shotsmax가 생기면 그 물건은 이후 영구히 팔 수도 고칠 수도 없게 된다. 그래서 `shotsmax = max(shotsmax − adj×10, 0)`으로 하한을 두고 divergence로 기록한다(코드 주석 + 기준 문서 `docs/specs/economy.md`). shotsmax ≥ adj×10이면 오라클과 결과가 같다.
- **P2 (수리 하향 문구)**: 스펙 §3.6은 수리 문구 범위를 command8.c:256-296으로 잡는데, 그 안의 :278(인챈트 하향 시 수리점 주인 대사)은 §3.2 `shop:result` 필드로 표현할 수 없다. 그래서 `shop:result`에 repair 전용 선택 필드 `downgraded?: boolean`을 더한다(`lucky`·`broken`과 같은 모양, 하향이 일어났을 때만 `true`를 싣는다).
- **P3 (골든 fixture)**: `packages/shared/src/oracle/fixtures/repair.json`은 생성 뒤 frozen이고 8개 케이스가 모두 비인챈트(adjustment 0·OENCHA 없음)라 하향 굴림이 끼어들지 않는다. fixture는 재생성하지 않고, 기존 교차검증이 새 입력 필드(`enchanted: false`·`adjustment: 0` 등)를 채워 그대로 통과하게 한다. 인챈트 하향은 손 계산 리터럴 단위 테스트로 덮는다.
- **P4 (은신 해제 위치)**: 명령마다 은신 해제 위치가 달라(사: 모든 판정 뒤 :211, 팔아·가치: 대상 인자 검사 뒤·해석 전, 수리: 해석 뒤·ONOFIX 전, 품목: 없음) 판정 표를 "해제 전 단계"와 "해제 후 단계" 두 배열로 나눈다. 핸들러는 두 단계 사이에서 `deps.releaseStealth(id) ?? live`를 부르고 이후 단계에는 반환 엔트리를 쓴다.
- **P5 (클라이언트 로컬 거부)**: 범위 밖 서수는 서버로 보내지 않는다(스펙 §3.6). 그 결과 팔아·가치에서는 서버의 은신 해제 단계를 건너뛴다 — 문 명령 R7과 같은 종류의 차이로 두고 주석에 남긴다.
- **P6 (기준 문서)**: `docs/specs/transport-protocol.md`의 v32 bump 이력, `docs/specs/economy.md`의 D5 해소·P1 divergence, 신규 기준 문서는 문서 확정 단계에서 반영한다. 이 계획의 Story는 코드와 테스트만 다룬다. 문서 확정 때 반영할 항목: (a) `shop:result.downgraded` 필드와 refine 규칙(repair 전용, `broken`과 동시에 `true`일 수 없음)을 transport-protocol v32와 상점 기준 문서에 적는다(P2, 스펙 §3.2에 없던 필드). (b) P1의 `shotsmax` 하한 0을 economy.md에 divergence로 적는다.
- **P7 (스펙 Open Question 2)**: 창고 사물함(OCONTN·ONOTAK·OSCENE)은 as-shipped로 둔다. 별도 작업이 없다.

## Spec Reference
> Based on: `docs/topics/shop-commands/spec.md`

## Story List

### [x] Story 1: 상점 방 플래그·ONOFIX 상수, 구매 플래그 전이, 사 전용 개수 계산
- **Type**: tdd
- **Goal**: 상점 판정과 사 복제에 필요한 상수·전이·개수 계산을 순수 함수로 더하고, 실데이터의 상점 방 배치를 테스트로 고정한다.
- **Tasks**:
  - [x] T1.1 — Add RSHOPP=0, RPAWNS=2, RREPAI=7 to world/roomFlags.ts
    - `packages/server/src/world/roomFlags.ts`. 기존 상수와 같은 형식(mtype.h 줄 근거 주석)으로 단다. 헤더 주석의 비트 충돌 설명에 RDUMPR(1)과 겹치지 않음을 적는다.
  - [x] T1.2 — Add ONOFIX=15 to items/flags.ts
    - `packages/server/src/items/flags.ts`. 기존 OENCHA(14)·ONEWEV(50)와 같은 형식이다.
  - [x] T1.3 — Add buyTransition to items/flagTransitions.ts
    - OPERM2·OPERMT·OTEMPP를 조건 없이 해제한다(command7.c:213-215). OHIDDN 등 다른 비트는 유지한다.
    - 테스트: `packages/server/src/items/flagTransitions.test.ts`(없으면 새로 만든다)에 세 비트가 모두 꺼지고 나머지 비트가 그대로임을 확인하는 케이스를 둔다.
  - [x] T1.4 — Add buyInvCount to items/carryState.ts
    - `buyInvCount(inventory)` = 착용 수 + `min(200, 미착용 수)`. 보따리 내용물(OCONTN의 shotscur)은 세지 않는다(오라클 `count_inv(ply, 0)`, 스펙 D6). 기존 `carryState`(count_inv(-1))는 바꾸지 않는다.
    - 테스트: 착용 2 + 미착용 3 → 5, 미착용 250 → 착용 수 + 200, 내용물 있는 보따리 1개 → 1(내용물 제외).
  - [x] T1.5 — Pin real shop room layout in a data test
    - `packages/server/src/world/shopRooms.data.test.ts`: `loadWorldGraph`로 저장소의 `data/world`를 읽어 RSHOPP 방 17곳(618,715,1010,1012,1023,1029,1031,1044,1046,1048,1071,1077,2651,3188,3297,3374,3476)이 모두 `roomId+1` 방을 가지는지, RPAWNS 방이 1004 하나, RREPAI 방이 1025 하나인지 `hasFlag`로 확인한다.
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/items/flagTransitions.test.ts src/items/carryState.test.ts src/world/shopRooms.data.test.ts` 통과
  - [x] 기존 `carryState` 동작 보존: `carryState.test.ts`의 기존 케이스가 수정 없이 통과
  - [x] `pnpm --filter server type-check` 통과
- **Done**: 9bba90bbe266a872465a5dee903c18e1b9be5111
- **Commit**: `feat(server): 상점 방 플래그와 ONOFIX 상수, 구매 전이·개수 계산을 더한다`

### [x] Story 2: shopService 수리 인챈트 하향과 ShopItem.objnum 제거
- **Type**: tdd
- **Goal**: `repair`에 broke와 내구도 굴림 사이의 인챈트 하향 단계를 넣고, 가격 게이트 입력에서 objnum을 뺀다(스펙 §3.4, D4, D7).
- **Tasks**:
  - [x] T2.1 — Remove objnum from ShopItem and cloneShopItem
    - `packages/server/src/economy/shopService.ts`. `buy`·`purchase` 테스트의 objnum 기대값을 고친다(`shopService.test.ts`). 헤더 주석의 "#203 담당" 서술을 현재 상태로 고친다.
  - [x] T2.2 — Extend RepairItem with enchant fields and downgrade step
    - `RepairItem`에 `type`·`wearflag`·`armor`·`pdice`·`adjustment`·`enchanted`(OENCHA 여부)를 더한다.
    - 굴림 순서: broke(1,100) → `enchanted || adjustment !== 0`일 때만 rng(1,50) → durability(5,9). 하향 조건은 `roll > piety`.
    - 하향: ARMOR+BODY(`items/taxonomy.ts`의 `BODY`=1, wearflag 비교)면 `armor = max(armor − adj×2, 0)`, 그 밖의 ARMOR는 `max(armor − adj, 0)`, `type ≤ MISSILE`이면 `shotsmax = max(shotsmax − adj×10, 0)`(P1 divergence 주석)·`pdice = max(pdice − adj, 0)`. 이어서 `adjustment = 0`, `enchanted = false`.
    - 내구도는 하향된 shotsmax로 `trunc(shotsmax × rng(5,9) / 10)`.
    - 반환에 `downgraded: boolean`을 더한다. 입력 객체는 바꾸지 않는다.
  - [x] T2.3 — Cover enchant downgrade with hand-computed tests in a new file
    - `packages/server/src/economy/shopService.repairEnchant.test.ts`(기존 테스트 파일이 701줄이라 분리). `seqRng`로 굴림 순서를 고정한다.
    - 케이스: 몸통 방어구 하향, 그 밖의 방어구 하향, 무기 하향(shotsmax·pdice), shotsmax가 0 아래로 내려가는 무기(0으로 고정), roll ≤ piety면 하향 없음(굴림 3회 소비), 비인챈트(굴림 2회만 소비 — 세 번째 값이 남는지 확인), 음수 adjustment(값이 오른다), 파손이면 하향 굴림 없음(굴림 1회).
  - [x] T2.4 — Keep repair golden cross-check passing without regenerating fixture
    - `shopService.test.ts`의 `런타임 repair SUT 골든 교차검증`이 만드는 item에 `enchanted: false`·`adjustment: 0`과 나머지 새 필드를 채운다. `packages/shared/src/oracle/fixtures/repair.json`은 바꾸지 않는다(P3).
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/economy/` 통과(기존 골든 교차검증 포함)
  - [x] `git diff --exit-code packages/shared/src/oracle/fixtures/repair.json` exit 0 (fixture 불변)
  - [x] `grep -n 'objnum' packages/server/src/economy/shopService.ts`가 exit 1이고 출력이 없다
  - [x] 하향 테스트가 굴림 순서 broke → 하향 → 내구도를 `seqRng` 소비 개수로 검증한다
  - [x] `pnpm --filter server type-check` 통과
- **Done**: 5ce062841004cd52c522698725949e8dde48ea07
- **Commit**: `feat(server): 수리에 인챈트 하향 굴림을 넣고 상점 품목의 objnum을 뺀다`

### [x] Story 3: 상점 와이어 계약(item:shop, shop 이벤트 3종, v32)
- **Type**: tdd
- **Goal**: 명령 `item:shop`과 이벤트 `shop:list`·`shop:result`·`shop:observed`를 Zod 스키마로 열고 PROTOCOL_VERSION을 32로 올린다(스펙 §3.2, D2).
- **Tasks**:
  - [x] T3.1 — Add item:shop variant to clientCommandSchema
    - `packages/shared/src/protocol/commands.ts`. `shopActionSchema = z.enum(['list','buy','sell','value','repair'])`를 export한다. 필드: `action`, `target: targetOrdinalPayloadSchema.shape.target.optional()`, `ordinal: targetOrdinalPayloadSchema.shape.ordinal`, `id`(기존 명령 id 스키마). 와이어는 list에도 target을 허용한다(서버가 무시한다).
  - [x] T3.2 — Add protocol/shopEvents.ts with three event schemas
    - `shop:list{items: {name: string, price: int ≥ 0}[]}`.
    - `shop:result{action: buy|sell|value|repair, item: string(min 1), amount: int ≥ 0, lucky?, broken?, downgraded?, valueKind?: 'pawn'|'repair'}` — refine: `lucky`는 sell만, `broken`·`downgraded`는 repair만, `valueKind`는 value에서 필수이고 그 밖에서는 불허, `broken`과 `downgraded`는 동시에 true일 수 없다.
    - `shop:observed{action: buy|sell|value|repair, actor: occupantRefShape, item: string(min 1), phase?: 'handover'|'broken'}` — refine: repair에서 phase 필수, 그 밖에서는 불허.
    - 헤더 주석에 P2(`downgraded`) 근거를 적는다.
  - [x] T3.3 — Wire shop events into events union, index, and bump version to 32
    - `packages/shared/src/protocol/events.ts` union(문 이벤트 옆), `protocol/index.ts` export, `version.ts` 32, `version.test.ts` 기대값 32.
  - [x] T3.4 — Register shop events in client exhaustive Records
    - `packages/client/src/transport/errorLifetime.ts` `CLEARS_TRANSIENT_ERROR`: `shop:list`·`shop:result` true, `shop:observed` false. `packages/client/src/components/combatLogFilter.ts`: 세 타입 모두 false. 이 둘이 없으면 클라이언트 컴파일이 깨지므로 이 Story에 포함한다.
  - [x] T3.5 — Test command and event schemas
    - `packages/shared/src/protocol/shopEvents.test.ts`·명령 스키마 테스트(기존 `commands` 테스트 파일 관례): 정상 형태 통과, `target` 길이 상한 초과·서수 0/100 거부, refine 위반(sell 아닌 lucky, value에 valueKind 없음, repair observed에 phase 없음, buy observed에 phase 있음) 거부.
- **Completion Criteria**:
  - [x] `pnpm --filter shared exec vitest run src/protocol/` 통과(`PROTOCOL_VERSION`이 32)
  - [x] `pnpm --filter shared type-check`·`pnpm --filter client type-check`·`pnpm --filter server type-check` 통과
  - [x] refine 위반 케이스 각각이 `safeParse(...).success === false`로 테스트된다
- **Done**: 0a2eed024e9007596c8bb85f0681132cf3333be0
- **Commit**: `feat(shared): 상점 명령과 결과·관찰 이벤트를 더하고 프로토콜을 v32로 올린다`

### [x] Story 4: 상점 판정 표와 원문 문구(shopGates.ts)
- **Type**: tdd
- **Goal**: 명령별 판정 순서를 은신 해제 전·후 두 단계의 순수 게이트 배열로 옮기고 원문 거부 문구를 한곳에 둔다(스펙 §3.3, P4).
- **Tasks**:
  - [x] T4.1 — Add SHOP_MESSAGES with original strings and line numbers
    - `packages/server/src/ws/shopGates.ts`. 스펙 §3.3 표의 문구 전부와 `ShopRejectReason` → 문구 매핑(`insufficient-gold`는 사·수리 문구가 다르다, `count-limit`과 무게 초과는 같은 문구). 원문 대조는 `iconv -f euc-kr -t utf-8 -c legacy/muhan/src/command7.c`·`command8.c`로 하고 키마다 줄 번호 주석을 단다. 조사는 병기한다(문 명령 P5 선례).
  - [x] T4.2 — Implement pre-release and post-release gate tables per action
    - 입력: 액션, 방 flags, 대상 인자, 창고 방(`RoomNode | undefined`), 관찰자 flags, 소지품. 출력: 거부 문구 또는 해석 결과(창고 물건·소지품 물건).
    - list: RSHOPP → 창고 방(해제 없음). buy(전 단계만): RSHOPP → 대상 → 창고 → `resolveRoomItem` 해석. sell: 전 단계 RPAWNS → 대상 / 후 단계 `resolveUnwornObject` 해석. value: 전 단계 RPAWNS·RREPAI 중 하나 → 대상 / 후 단계 해석. repair: 전 단계 대상 → RREPAI → 해석 / 후 단계 ONOFIX → 무기·방어구 → "아직 멀쩡"(`shotscur > max(3, trunc(shotsmax/10))`).
    - 금화·무게·개수·팔아 거부 cascade는 `shopService`와 핸들러가 맡는다(이 모듈은 부수효과도 rng도 없다).
    - 빈 문자열 대상은 `undefined`와 같게 본다.
  - [x] T4.3 — Test every gate in order with inputs that pass all earlier gates
    - `packages/server/src/ws/shopGates.test.ts`. 거부마다 앞선 게이트를 모두 통과하는 입력으로 만든다(다층 Guard 원칙). 수리는 대상 검사가 방 검사보다 먼저인지, 값 명령은 RPAWNS·RREPAI 둘 다 통과하는지 확인한다. OINVIS 창고 물건이 해석되지 않는지, 착용품이 팔아 대상이 되지 않는지 확인한다.
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/ws/shopGates.test.ts` 통과
  - [x] 스펙 §3.3 표의 거부 문구마다 그 문구를 기대하는 테스트가 하나 이상 있다
  - [x] 라우터 import 없음: `grep -n 'router.js' packages/server/src/ws/shopGates.ts`가 exit 1이고 출력이 없다
  - [x] `pnpm --filter server type-check` 통과
- **Done**: 4c2bf7c80cdfe702cf53e18cc73b8e1dda3ad169
- **Commit**: `feat(server): 상점 명령 판정 순서와 원문 거부 문구를 더한다`

### [x] Story 5: 상점 deps·상태 변경·관찰 통지(shopDeps·shopTrade·shopObservers)
- **Type**: tdd
- **Goal**: 사·팔아·수리의 상태 변경과 write-behind 마킹을 "더하는 쪽 먼저" 순서로 구현하고, 상점 deps 묶음과 관찰 통지 헬퍼를 둔다(스펙 §3.5, D5, D8).
- **Tasks**:
  - [x] T5.1 — Add ShopHandlerDeps and assembleShopDeps in ws/shopDeps.ts
    - `assembleShopDeps(castDeps, itemDeps, resolveRoomById)` — 받은 인스턴스를 참조 그대로 싣는다(`assembleDoorDeps` 선례). 필드: `liveRegistry`·`resolveRoom`·`now`·`rng`·`releaseStealth`·`sendToRoom`·`resolveCharacterName`·`resolveActorFlags`·`logger`(cast), `markCharacterDirty`·`markObjectDirty`·`markObjectDeleted`·`newObjectId`(item), `resolveRoomById`.
    - 테스트 `shopDeps.test.ts`: 각 필드가 입력 인스턴스와 같은 참조인지 확인한다.
  - [x] T5.2 — Add notifyShopObservers in ws/handlers/shopObservers.ts
    - `notifyDoorObservers`와 같은 모양: 본인 제외, `actorObservedFor`로 투명 행위자 생략, 이름 미해석이면 생략, `isolateCall`로 전송 격리. repair는 phase를 싣는다.
  - [x] T5.3 — Implement applyBuy, applySell, applyRepair, applyRepairBroken in shopTrade.ts
    - `packages/server/src/ws/handlers/shopTrade.ts`.
    - applyBuy: `toOwnedObject({ ...stockItem, contains: [] }, characterId, deps.newObjectId(), buyTransition)` — 변환 실패면 로그 + `error{internal}`, 상태 불변. 성공이면 인벤 삽입(`insertById`)과 금화 차감을 한 번에 register → `markObjectDirty(doc)` → `markCharacterDirty`. 반환 `[inventory:added, character:stats]`. 창고 방 `items`는 바꾸지 않는다.
    - applySell: 금화 가산 + 인벤 제거를 한 번에 register → `markCharacterDirty` → `markObjectDeleted(id)`. 반환 `[inventory:removed, character:stats]`.
    - applyRepair: 물건 갱신(shotscur·shotsmax·armor·pdice·adjustment, 하향이면 `F_CLR(flags, OENCHA)`) + 금화 차감 register → `markObjectDirty` → `markCharacterDirty`. 반환 `[inventory:updated, character:stats]`.
    - applyRepairBroken: 인벤 제거 register(금화 불변) → `markObjectDeleted`. 반환 `[inventory:removed]`.
    - `character:stats`는 register 전에 새 문서로 만든다(`get.ts` pickUpMoney 선례). 기존 문서·배열은 바꾸지 않고 새 객체로 교체한다.
  - [x] T5.4 — Test mutation order, events, and immutability for each apply function
    - `shopTrade.test.ts`: 호출 순서 기록용 가짜 deps로 register → 마킹 순서를 확인한다. 사 복제본에 내용물이 없고 `_id`가 새 값이며 OPERM2·OPERMT·OTEMPP가 꺼졌는지, 창고 물건과 원 인벤 배열이 그대로인지 확인한다. 관찰 통지 테스트는 투명 행위자 생략·한 관찰자 송신 실패 뒤 계속 송신을 다룬다(`shopObservers.test.ts`).
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/ws/shopDeps.test.ts src/ws/handlers/shopTrade.test.ts src/ws/handlers/shopObservers.test.ts` 통과
  - [x] 스펙 §3.5 표의 네 행 각각의 register·마킹 순서와 이벤트 목록이 테스트로 고정된다
  - [x] 창고 물건 불변 검증: 사 뒤 창고 방 `items` 길이와 원 물건의 `contains`가 그대로임을 테스트가 확인한다
  - [x] 라우터 import 없음: `grep -n 'router.js' packages/server/src/ws/shopDeps.ts packages/server/src/ws/handlers/shopTrade.ts packages/server/src/ws/handlers/shopObservers.ts`가 exit 1이고 출력이 없다
  - [x] `pnpm --filter server type-check` 통과
- **Done**: 2a0352d7e27fb628c09f494cb06d98d954d86a5a
- **Commit**: `feat(server): 상점 거래의 상태 변경·영속 마킹과 관찰 통지를 더한다`

### [x] Story 6: item:shop 명령 흐름(shopCommand.ts)
- **Type**: tdd
- **Goal**: `createShopHandler`가 5개 action을 판정 → 은신 해제 → 규칙 함수 → 상태 변경 → 관찰 통지 → 본인 결과 순서로 처리한다(스펙 §3.2·§3.3·§3.4).
- **Tasks**:
  - [x] T6.1 — Implement list and value flows
    - list: 판정 → `shop:list{items: 창고 바닥 물건을 방 순서대로 {name, price: buyPrice(value)}}`. 은신 해제·관찰 통지 없음.
    - value: 전 단계 → 해제 → 후 단계 → RPAWNS면 `sellPrice(value)`·`valueKind: 'pawn'`, 아니면 `repairCost(value)`·`valueKind: 'repair'` → 관찰 통지 → `shop:result`.
  - [x] T6.2 — Implement buy flow with gold, count, and weight checks
    - 판정 → `shopService.buy({gold, invCount: buyInvCount(inventory)}, {type, value, shotscur})`(금화 → 개수) → 무게 `carryState(live, flags).weightCarried + weightOf(toWeightNode({...item, contains: []})) > maxWeight(context)` → 은신 해제(:211) → applyBuy → 관찰 → `[...apply, shop:result{buy, amount: 가격}]`.
  - [x] T6.3 — Implement sell flow with pawn cascade and lucky payout
    - 전 단계 → 해제 → 해석 → `shopService.sell(..., {rng})`(PawnItem: `onewev`=ONEWEV, `hasContents`=`contains.length > 0`) → applySell → 관찰 → `shop:result{sell, amount: payout, lucky}`(lucky일 때만 싣는다).
  - [x] T6.4 — Implement repair flow with broken and downgraded outcomes
    - 전 단계 → 해제 → 후 단계 → `shopService.repair({gold, piety: stats[4]}, item, {rng})` → 관찰 handover → 파손이면 applyRepairBroken → 관찰 broken → `shop:result{repair, amount: cost, broken: true}`, 아니면 applyRepair → `shop:result{repair, amount: cost, downgraded?}`.
  - [x] T6.5 — Map ShopRejectError reasons to error events
    - 규칙 거부는 `error{rule_rejected, SHOP_MESSAGES 원문}`, `invalid-input`은 로그 + `error{internal}`. 라이브 엔트리·방이 없으면 `error{internal}`. 첫 거부에서 멈추고 부수효과가 없다(은신 해제 전 거부는 해제하지 않는다).
  - [x] T6.6 — Test each action flow across split test files
    - `shopCommand.list.test.ts`·`shopCommand.buy.test.ts`·`shopCommand.sell.test.ts`·`shopCommand.repair.test.ts`(파일당 800줄 이하). 은신 해제 위치(해제 전 거부는 `releaseStealth` 미호출, 해제 후 거부는 호출), 금화 부족·개수 201·무게 초과 거부, lucky 두 배, 수리 파손 net 0, 하향 시 OENCHA 해제와 `downgraded: true`, value의 RPAWNS 우선을 다룬다.
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/ws/handlers/shopCommand` 통과
  - [x] 각 action의 은신 해제 위치가 스펙 §3.3과 같음을 `releaseStealth` 호출 여부 테스트가 확인한다
  - [x] 수리 파손 후 금화가 수리 전과 같고 물건이 인벤에서 빠짐을 테스트가 확인한다
  - [x] 라우터 import 없음: `grep -n 'router.js' packages/server/src/ws/handlers/shopCommand.ts`가 exit 1이고 출력이 없다
  - [x] `pnpm --filter server type-check`·`pnpm --filter server lint` 통과
- **Done**: b77cbd7757c5021d6a81a1bdb2b95d1090198e28
- **Commit**: `feat(server): 품목·사·팔아·가치·수리 명령 흐름을 처리한다`

### [x] Story 7: 상점 명령 레지스트리·라이브 월드 연결
- **Type**: tdd
- **Goal**: `item:shop`을 라우터 레지스트리에 등록하고 라이브 wiring에서 방 번호 리졸버를 넘겨 실서버 조립 경로로 동작시킨다.
- **Tasks**:
  - [x] T7.1 — Expose resolveRoomById from LiveWorldWiring
    - `packages/server/src/ws/liveWorldWiring.ts`: 인터페이스 필드 1개 + 반환 객체 1줄만 더한다(현재 780줄, 800줄 이하 유지). 기존 지역 함수 인스턴스를 그대로 싣는다.
  - [x] T7.2 — Add shop to GameCommandDeps and register item:shop
    - `ws/router.ts`: `readonly shop?: ShopHandlerDeps`, `if (deps?.shop !== undefined) registry.set('item:shop', createShopHandler(deps.shop))`.
    - `ws/commandRegistryDeps.ts`: `CommandDepsWiring`에 `resolveRoomById`를 더하고 `shop: assembleShopDeps(wiring.castDeps, wiring.itemDeps, wiring.resolveRoomById)`. 가짜 wiring을 만드는 기존 테스트(`commandRegistryDeps.test.ts`, `handlers/get.all.test.ts` 등)에 필드를 채운다.
  - [x] T7.3 — Add router and live-world integration tests
    - `ws/router.shop.test.ts`: deps 있으면 `item:shop` 등록, 없으면 `unknown_type`.
    - `ws/shopLiveWorld.integration.test.ts`: 임시 `rooms.json` → `loadWorldGraph`(monsterInventoryDrop 통합 테스트 선례)로 상점 방+창고 방, 전당포 방, 수리점 방을 만들고 `createLiveWorldWiring` → `buildGameCommandDeps` → 레지스트리로 품목 → 사 → 가치 → 팔아 → 수리를 관통한다. `markObjectDirty`·`markCharacterDirty`·`markObjectDeleted`가 실제 마킹 seam에 기록되는지, 같은 방 다른 플레이어가 `shop:observed`를 받는지 확인한다.
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/ws/router.shop.test.ts src/ws/shopLiveWorld.integration.test.ts src/ws/commandRegistryDeps.test.ts` 통과
  - [x] `liveWorldWiring.ts` 800줄 이하 유지: `wc -l packages/server/src/ws/liveWorldWiring.ts` 값이 800 이하
  - [x] 새 순환 의존 없음: `pnpm deps:check` 오류 0건이고 `ws/router.ts`를 포함한 새 순환 경고가 늘지 않는다
  - [x] `pnpm --filter server test` 통과(커버리지 80% 이상 유지)
- **Done**: 3d0a27f8cca365e7cf3c6ddcfa9a0cdd1596bfa8
- **Commit**: `feat(server): 상점 명령을 명령 레지스트리와 라이브 월드에 연결한다`

### [x] Story 8: 입력란 상점 명령 해석(interpretShopCommand)
- **Type**: tdd
- **Goal**: 입력란 문장 `품목`·`<물건> [n] 사|팔아|가치|가격|수리`를 `item:shop` 명령 또는 원문 로컬 거부로 푼다(스펙 §3.6, P5).
- **Tasks**:
  - [x] T8.1 — Add interpretShopCommand for list, buy, sell, value, repair
    - `packages/client/src/commandLine/interpretShopCommand.ts`. handler 이름(`list`·`buy`·`sell`·`value`·`repair`) → action. list는 인자를 버린다. 그 밖은 첫 인자만 `toArgNameForm`으로 풀고(32자 자르기·서수 1 생략) 둘째 이후 인자는 버린다. 인자가 없으면 target 없이 보낸다.
    - 서수 범위 밖: 사는 "그런 물건은 팔지 않습니다.", 그 밖은 "당신은 그런 물건을 갖고 있지 않습니다."로 로컬 거부. 머리 주석에 P5 차이를 적는다.
  - [x] T8.2 — Register shop handlers in interpretCommandLine HANDLERS
    - `oracleVerbTable.ts`는 고치지 않는다(품목·사·팔아·가치·가격·수리 매핑이 이미 있다).
  - [x] T8.3 — Test verbs, ordinals, truncation, and local rejects
    - `interpretShopCommand.test.ts`·`interpretCommandLine` 테스트: `품목`, `칼 사`, `칼 2 팔아`, `칼 가격`(value), 인자 없는 `수리`, 서수 0·100 로컬 거부 문구, 33자 이름 자르기.
- **Completion Criteria**:
  - [x] `pnpm --filter client exec vitest run src/commandLine/` 통과
  - [x] `git diff --exit-code packages/client/src/commandLine/oracleVerbTable.ts` exit 0 (동사 표 불변)
  - [x] `pnpm --filter client type-check` 통과
- **Done**: c5b9d2a79973518c3fd170808535828b144f0f22
- **Commit**: `feat(client): 입력란에서 상점 명령 5종을 해석해 보낸다`

### [ ] Story 9: 상점 결과·관찰 로그 문구(describeShopEvent)
- **Type**: tdd
- **Goal**: `shop:list`·`shop:result`·`shop:observed`를 원문 문구로 로그에 그린다(스펙 §3.6, P2).
- **Tasks**:
  - [ ] T9.1 — Add describeShopEvent with original strings
    - `packages/client/src/components/describeShopEvent.ts`. 문구는 스펙 §3.6과 원문(`iconv -f euc-kr -t utf-8 -c legacy/muhan/src/command7.c`·`command8.c`)으로 확정한다: 품목 머리·행 형식(command7.c 품목 출력부), 사, 팔아(lucky면 두 배 줄 추가), 가치·가격(pawn/repair), 수리 건넴·파손·환불·하향(:278)·완료(command8.c:256-296), 관찰 다섯 종. 조사는 병기한다.
  - [ ] T9.2 — Delegate shop events from describeEvent
    - `packages/client/src/components/describeEvent.ts`: `describeDoorEvent` 위임 옆에 같은 방식으로 위임한다.
  - [ ] T9.3 — Test each event text and an App-level shop flow
    - `describeShopEvent.test.ts`: action·필드 조합별 문구. `App.shop.test.tsx`(`App.door.test.tsx` 선례): 입력 → 송신 명령 → 수신 이벤트 → 로그 문구.
- **Completion Criteria**:
  - [ ] `pnpm --filter client exec vitest run src/components/describeShopEvent.test.ts src/App.shop.test.tsx` 통과
  - [ ] 스펙 §3.6의 문구 목록과 :278 하향 문구 각각을 기대하는 테스트가 있다
  - [ ] `pnpm --filter client test`·`pnpm --filter client lint`·`pnpm --filter client type-check` 통과
- **Commit**: `feat(client): 상점 결과와 관찰 이벤트를 원문 문구로 보인다`
