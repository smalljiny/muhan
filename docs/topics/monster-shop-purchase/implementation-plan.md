# Implementation Plan: monster-shop-purchase

## Overview
원본 `command10.c`의 `선택`(selection, :597-653)과 `구입`(purchase, :492-588)을 라이브 세션에 연결한다. 와이어 계약(`item:merchant` 명령, `merchant:list`·`merchant:result`·`merchant:observed` 이벤트, 프로토콜 v34)을 먼저 세운다. 다음으로 살아 있는 몬스터가 판매 목록 `carry`를 들고 생기게 한다. 방에 박힌 몬스터의 `carry`는 지금 변환기가 `rooms.json`에 싣지 않으므로(`docs/specs/creature-spawn.md` §68, "교환·구매 범위라 싣지 않는다") 변환기와 `data/world/rooms.json`도 이 토픽에서 고친다. 이어서 서버 판정 표·핸들러·관찰 통지·라이브 월드 조립, 웹 클라이언트 입력·표시를 붙이고, 마지막으로 기준 문서를 갱신한다. 판정 순서와 문구는 원본을 따르고, 방 상점(#203)의 모듈 분리(`shopGates`·`shopDeps`·`shopCommand`·`shopTrade`·`shopObservers`)를 그대로 따른다.

## Spec Reference
> Based on: `docs/topics/monster-shop-purchase/spec.md`

## Plan Decisions

스펙이 정하지 않은 구현 선택이다. 각 Story가 이 결정을 따른다.

| ID | 결정 | 근거 |
|---|---|---|
| P1 | `CreatureInstance.carry`는 타입에서 **선택 필드**(`carry?: readonly number[]`)로 선언하고, 팩토리(`materialize`)는 두 출처 모두 항상 배열(없으면 `[]`)을 채운다. 소비자는 `creature.carry ?? []`로 읽는다 | `CreatureInstance` 인라인 리터럴을 쓰는 테스트 픽스처가 많아 필수 필드면 전부 컴파일이 깨진다. `keys`·`experience` 선택 필드 선례와 같다. 라이브 값은 팩토리가 항상 채우므로 스펙 §3.1("없으면 빈 배열")과 결과가 같다 |
| P2 | 방에 박힌 몬스터의 `carry`는 변환기(`packages/port/parseRoom.js`)가 `readCarry`로 읽어 방 몬스터에 싣고, `data/world/rooms.json`을 다시 만든다 | 현재 `rooms.json` 방 몬스터에는 `carry` 키가 없다(`convertWorld.carry.test.js:56`). 실데이터에 방에 박힌 `아가씨`·`장사꾼`·`한약방 주인`·`빠텐더`·`슈퍼마켓 아주머니`가 있어, 싣지 않으면 스펙 Goal 1(두 출처 모두 옮김)을 만족해도 이 몬스터들은 늘 "팔 물건이 없습니다"가 된다 |
| P3 | 아이템 템플릿 인덱스는 라이브 월드 묶음(`LiveWorldWiringBundle`)의 선택 필드 `objectTemplates`로 받아 wiring 출력에 싣고, 상점 deps 조립(`assembleMerchantDeps`)이 소비한다. 미지정이면 빈 `Map`이다. `packages/server/src/index.ts`는 부팅 때 한 번 로드한 같은 인스턴스(`objectTemplates`)를 넘긴다 | `carryRoller`·`creatureRng` 선택 필드 선례. 필수 필드로 두면 묶음을 조립하는 기존 테스트가 모두 깨진다 |
| P4 | 새 물건은 템플릿 → `ItemInstance` 변환(`items/carryRoll.ts`의 private `instantiate`를 `items/objectTemplate.ts`의 `instantiateObjectTemplate`로 옮겨 export, `carryRoll.ts`는 그것을 import) → `toOwnedObject(…, purchaseTransition)`로 만든다. 인챈트(`rand_enchant`)·값 변동은 하지 않는다. `purchaseTransition`은 flags를 그대로 돌려주는 항등 전이다 | 원본 구입은 `load_obj` 결과를 그대로 `add_obj_crt`한다(c10:548·583, 스펙 D7). `toOwnedObject`의 기본 전이는 `pickupTransition`이라 명시 항등 전이가 필요하다 |
| P5 | 상태 변경은 `shopTrade.ts`의 `applyBuy`를 재사용한다. `applyBuy`에 선택 인자 `transition: FlagTransition = buyTransition`를 더하고 구입은 `purchaseTransition`을 넘긴다. 인자 이름 `stockItem`은 그대로 둔다 | 등록·마킹 순서(인벤 삽입+금화 차감 register → `markObjectDirty` → `markCharacterDirty`)와 반환 이벤트(`inventory:added`, `character:stats`)가 스펙 §3.3과 같다. 사 동작은 기본값으로 바뀌지 않는다 |
| P6 | 구입의 개수·무게 판정은 핸들러가 `canCarry(carryState(live, flags), toWeightNode(새 물건), 'purchase')` 한 번으로 한다(개수 `> 150` 또는 무게 초과). 그다음 `shopService.purchase()`가 금화를 본다. `purchase()` 안의 판정 순서도 개수 → 금화로 바꾼다(D4) | 원본 c10:564-577 순서. `canCarry`의 `'purchase'` 모드가 이미 150 상한을 쓴다 |
| P7 | 구입 입력에 물건 인자가 없으면(`<몬스터>[ n] 구입`), 클라이언트는 몬스터 서수가 와이어 범위(1..99) 밖이어도 로컬 거부하지 않는다. 서수를 빼고 `{action:'buy', merchant}`만 보낸다. 서버는 "사용법: <괴물이름> <물건> 구입"으로 답한다 | 원본은 인자 개수 검사(c10:511)가 몬스터 해석(c10:516)보다 먼저다. D6의 로컬 거부는 물건 인자까지 있어 몬스터·물건 해석 단계에 닿는 입력에만 적용한다 |
| P8 | 판매 항목 해석은 순수 함수 `merchantStock(carry, templates)`가 맡는다. 반환은 슬롯 순서 배열 `(ObjectTemplate \| null)[]`이고, `null`은 템플릿 해석 실패(매진) 칸이다. 선택 목록은 이 배열을 그대로 싣는다. 구입 매칭은 `null`을 뺀 뒤 OINVIS 게이트(관찰자 PDINVI면 통과) → `matchTarget`(이름+별칭 접두, 서수)을 쓴다 | 스펙 §3.1·§3.2와 D2. 방 리졸버(`resolveRoomItem`)와 같이 게이트를 매칭 **앞**에 둔다 — 원본 c10:549의 OINVIS 조건이 `match++` 앞에 있다 |

## Story List

### [x] Story 1: 몬스터 상점 와이어 계약(v34)
- **Type**: tdd
- **Goal**: `item:merchant` 명령과 `merchant:list`·`merchant:result`·`merchant:observed` 이벤트 스키마를 더하고 프로토콜 버전을 34로 올린다.
- **Tasks**:
  - [x] T1.1 — Write failing schema tests for item:merchant and the merchant events
    - 새 테스트 파일 `packages/shared/src/protocol/merchantEvents.test.ts`와 기존 명령 스키마 테스트(`commands`의 `item:shop` 테스트 옆)에 케이스를 더한다.
    - 명령: `action`은 `list`·`buy`만, `merchant`·`target`은 `COMMAND_TARGET_MAX` 상한, `merchantOrdinal`은 `merchant`가 있을 때만, `ordinal`은 `target`이 있을 때만, 서수는 1..99, 모르는 키는 거부(strict).
    - `merchant:list`: `merchant`(min 1), `items`의 원소는 `{name(min 1), price(int ≥ 0)}` 또는 `null`.
    - `merchant:result`: `merchant`·`item`(min 1), `amount`(int ≥ 0).
    - `merchant:observed`: `actor`(occupantRef), `merchant`·`item`(min 1), `amount`(int ≥ 0).
  - [x] T1.2 — Add the item:merchant variant to clientCommandSchema
    - `packages/shared/src/protocol/commands.ts`: `merchantActionSchema = z.enum(['list','buy'])`를 export하고, `item:shop` 블록 뒤에 variant를 둔다. `target`·`ordinal`은 `itemNameShape`를 spread하고, `merchant`·`merchantOrdinal`은 같은 상한 규칙을 따른다. refine 둘: `hasOrdinalOnlyWithTarget`(기존), `merchantOrdinal`은 `merchant`가 있을 때만.
    - 주석에 스펙 D3(방 상점과 별도 명령)과 "list는 target·ordinal을 무시한다"를 적는다.
  - [x] T1.3 — Add merchantEvents.ts and register the events in the union and barrel
    - 새 파일 `packages/shared/src/protocol/merchantEvents.ts`(`shopEvents.ts` 선례). `events.ts` 판별 유니온과 `protocol/index.ts` export에 세 스키마를 더한다.
  - [x] T1.4 — Bump PROTOCOL_VERSION to 34
    - `packages/shared/src/protocol/version.ts`, `version.test.ts:6`, `index.test.ts:31`의 기대값을 34로 바꾼다.
  - [x] T1.5 — Classify the new events in client exhaustive tables
    - `packages/client/src/transport/errorLifetime.ts` `CLEARS_TRANSIENT_ERROR`: `merchant:list`·`merchant:result`는 `true`, `merchant:observed`는 `false`.
    - `packages/client/src/components/combatLogFilter.ts`와 `combatLogFilter.test.ts` 기대표: 세 이벤트 모두 `false`.
    - 이 표들은 `Record<ServerEvent['type'], boolean>`이라, 이 Story에서 채우지 않으면 클라이언트 타입 검사가 깨진다.
- **Completion Criteria**:
  - [x] `pnpm --filter shared test`가 통과하고, T1.1의 새 케이스가 구현 전에 실패했다가 구현 뒤 통과한다
  - [x] `PROTOCOL_VERSION`이 34이다(`version.test.ts`·`index.test.ts` 통과)
  - [x] `{type:'item:merchant', action:'list', merchantOrdinal:2}`(merchant 없음)과 `{type:'item:merchant', action:'buy', merchant:'문주', ordinal:1}`(target 없음)이 `clientCommandSchema`에서 거부된다(테스트 케이스로 확인)
  - [x] `{type:'merchant:list', merchant:'문주', items:[{name:'단검', price:10}, null]}`가 `serverEventSchema`를 통과한다(테스트 케이스로 확인)
  - [x] `pnpm type-check`가 통과한다(클라이언트 분류표 포함)
  - [x] `pnpm test`가 통과한다
- **Done**: 91d9596d9c032db01d8570d9233127be7beab0b1
- **Commit**: `feat(shared): 몬스터 상점 명령과 결과·관찰 이벤트 계약을 추가한다`
  ```
  item:merchant(list·buy) 명령과 merchant:list·merchant:result·merchant:observed
  이벤트를 더하고 프로토콜 버전을 33에서 34로 올린다.
  ```

### [x] Story 2: 몬스터가 판매 목록 carry를 들고 생긴다
- **Type**: tdd
- **Goal**: 템플릿 스폰과 방에 박힌 몬스터 두 출처 모두 `CreatureInstance.carry`를 생성 때 옮기고, 방에 박힌 몬스터의 `carry`를 변환기와 `rooms.json`에 싣는다(P1·P2).
- **Tasks**:
  - [x] T2.1 — Flip port carry tests to expect carry on room-file monsters
    - `packages/port/convertWorld.carry.test.js`: "rooms.json 번들의 방 몬스터에는 carry 키가 없다"(:56)와 "rooms/*.json … carry가 없어야 한다"(:63)를 "모든 방 몬스터가 길이 10의 정수 배열 `carry`를 싣는다"로 바꾼다. 머리 주석(:6-7)도 고친다.
    - 템플릿 엔트리 케이스(:32-53)는 그대로 둔다.
  - [x] T2.2 — Emit carry for room-file monsters in parseCreature
    - `packages/port/parseRoom.js` `parseCreature`: `readCreature` 결과 뒤, `inventory` 앞에 `carry: readCarry(b, base)`를 둔다. `readCarry`를 import한다.
    - `templates.js` `readCarry` 주석(:89-93)과 `convertWorld.js` 머리 주석(:6-7)에서 "방 파일 몬스터에는 싣지 않는다"를 고친다.
  - [x] T2.3 — Regenerate data/world/rooms.json from legacy/muhan
    - 스크래치 디렉터리로 변환한다: `node packages/port/convertWorld.js legacy/muhan <scratch>`. 거기서 나온 `rooms.json`만 `data/world/rooms.json`에 복사한다(`rooms/` 방별 파일은 저장소에 두지 않는다).
    - `meta.json`·`objects.json`·`creatures.json`은 바이트가 같아야 한다. 다르면 멈추고 보고한다.
  - [x] T2.4 — Verify real-data assumptions for embedded MPURIT monsters
    - 다시 만든 `rooms.json`에서 MPURIT(36) 방 몬스터의 `carry`가 앞부터 채워지고 중복이 없는지(스펙 D2 전제) 확인하는 서버 테스트를 더한다(`packages/server/src/world/worldGraph.carry.test.ts` 신규, 실데이터 `loadWorldGraph()` 사용).
    - 확인 결과(몬스터 이름·방 번호·carry)를 Story 보고서에 적는다. 전제가 깨지는 몬스터가 있으면 진행을 멈추고 보고한다.
  - [x] T2.5 — Add MPURIT constant and CreatureInstance.carry field
    - `packages/server/src/world/hexFlags.ts`: `export const MPURIT = 36`(mtype.h 근거 주석, `MTRADE` 옆).
    - `packages/shared/src/worldGraph.ts` `CreatureInstance`: `carry?: readonly number[]`와 JSDoc(콘텐츠·불변, 판매 목록 objnum, 0 = 빈칸, 선택 필드 이유 P1).
  - [x] T2.6 — Write failing factory tests for carry on both creature sources
    - `packages/server/src/world/creatureFactory.carry.test.ts`에 케이스를 더한다: `fromTemplate`은 템플릿 `carry`를 새 배열로 옮긴다(굴림기 옵션 유무와 무관), `fromEmbedded`는 소스 `carry`를 새 배열로 옮긴다, 소스에 없으면 `[]`다, 인스턴스끼리 배열을 공유하지 않는다.
  - [x] T2.7 — Copy carry in materialize for template and embedded sources
    - `packages/server/src/world/creatureFactory.ts`: `EmbeddedCreatureSource`에 `carry?: readonly number[]`, `materialize`에 `carry` 인자를 더해 `[...(src.carry ?? [])]`로 싣는다. `worldGraph.ts`의 `RawMonster`는 `EmbeddedCreatureSource`를 그대로 쓰므로 타입만 따라온다.
    - 소지품 굴림(`carryRoller`)과 금화 굴림 순서·횟수는 바꾸지 않는다.
- **Completion Criteria**:
  - [x] `pnpm --filter @muhan/port test`가 통과한다(바뀐 carry 케이스 포함, 멱등 테스트 `convertWorld.test.js:76` 통과)
  - [x] 다시 변환한 스크래치 `rooms.json`과 `data/world/rooms.json`이 바이트 단위로 같다(`cmp <scratch>/rooms.json data/world/rooms.json`가 exit 0)
  - [x] `git diff --stat -- data/world`에 `rooms.json`만 나온다(`meta.json`·`objects.json`·`creatures.json` 불변)
  - [x] T2.4 테스트가 통과하고, Story 보고서에 방에 박힌 MPURIT 몬스터 목록과 carry가 있다
  - [x] T2.6 케이스가 구현 전에 실패했다가 구현 뒤 통과한다
  - [x] 기존 소지품 굴림 테스트(`creatureFactory.carry.test.ts`의 기존 케이스, `spawn.permCarry.test.ts`, `randomSpawn.carry.test.ts`, `creatureDeath.carry.test.ts`, `worldRuntime.carry.test.ts`)가 수정 없이 통과한다 — 굴림 순서·횟수 보존
  - [x] `pnpm type-check`와 `pnpm test`가 통과한다
- **Done**: 96021f461fed8cef8c21ff893cb3b5c3eb31a672
- **Commit**: `feat(server): 몬스터가 판매 목록 carry를 들고 생기게 한다`
  ```
  템플릿 스폰과 방에 박힌 몬스터 모두 생성 때 carry를 옮긴다.
  방 파일 몬스터의 carry를 변환기가 싣도록 고치고 rooms.json을 다시 만든다.
  ```

### [x] Story 3: 서버 선택·구입 명령
- **Type**: tdd
- **Goal**: `item:merchant` 핸들러가 원본 판정 순서대로 거부하거나 선택 목록을 보내고, 구입 시 템플릿으로 새 물건을 만들어 금화를 차감·영속하고 같은 방 관찰자에게 알린다. 라이브 월드 조립까지 연결한다.
- **Tasks**:
  - [x] T3.1 — Reorder purchase() gates to count before gold
    - `packages/server/src/economy/shopService.ts` `purchase()`: 개수(`invCount > 150`) → 금화 순서로 바꾸고 JSDoc을 고친다(D4). `shopService.test.ts`에 "개수 초과이면서 금화 부족이면 `count-limit`" 케이스를 먼저 더한다(RED).
    - 같은 파일 머리 주석·`purchase` JSDoc의 "라이브 호출자가 없다(#277 담당)" 문장을 지금 상태로 고친다.
  - [x] T3.2 — Add merchantStock pure resolver with dedupe and sold-out slots
    - 새 파일 `packages/server/src/economy/merchantStock.ts`(+ `merchantStock.test.ts`): `merchantStockSlots(carry)` = `carry`에서 0보다 큰 값을 처음 나온 순서대로 중복 없이 모은다(D2). `merchantStock(carry, templates)` = 각 슬롯을 템플릿 인덱스로 해석하고 실패 칸은 `null`이다(P8).
    - 테스트: 빈 배열·전부 0·중복·0 사이 값·해석 실패 칸.
  - [x] T3.3 — Export template instantiation and add purchaseTransition
    - `instantiate`(`items/carryRoll.ts:56`)를 `items/objectTemplate.ts`의 `instantiateObjectTemplate(template, instanceId)`로 옮겨 export하고 `carryRoll.ts`가 import한다(P4). `carryRoll` 기존 테스트가 그대로 통과해야 한다.
    - `items/flagTransitions.ts`에 항등 `purchaseTransition`(c10:583 근거 주석)을 더하고 테스트한다.
    - `ws/handlers/shopTrade.ts` `applyBuy`에 선택 인자 `transition: FlagTransition = buyTransition`을 더한다(P5). 기존 사 테스트는 수정 없이 통과해야 한다.
  - [x] T3.4 — Add merchantGates ordered rule table with original messages
    - 새 파일 `packages/server/src/ws/merchantGates.ts`(+ 테스트, `shopGates.ts` 표 패턴). 문구는 스펙 §3.2 원문이고 몬스터 이름을 넣는 문구는 함수로 둔다.
    - 선택: 몬스터 인자 없음 "누구의 물건을 봅니까?" → 몬스터 미해석 "그런 사람은 없습니다." → MPURIT 아님 "{M}는 아무것도 없습니다." → 판매 항목 없음 "{M}은 팔 물건이 없습니다.".
    - 구입: 몬스터 인자 없음 "무엇을 구입하시려구요?" → 물건 인자 없음 "사용법: <괴물이름> <물건> 구입" → 몬스터 미해석 "그것은 여기 없습니다." → MPURIT 아님 "당신은 {m}에게서 물건을 구입할 수 없습니다." → 판매 항목 없음 "{M}이(가) 팔 물건을 갖고 있지 않습니다." → 물건 미해석 "{M}이(가) \"미안합니다. 그런 물건은 갖고 있지 않습니다.\"라고 말합니다.".
    - 개수·무게 "당신은 더이상 가질 수 없습니다."와 금화 부족 "{M}이(가) \"{amt}냥입니다. 깎아줄순 없습니다.\"라고 말합니다."는 핸들러가 이어서 판정한다(P6). 두 문구도 이 모듈의 메시지 표에 둔다.
    - 몬스터 해석은 `resolveRoomCreature`(관찰자 flags), 인자 없음은 `undefined`와 빈 문자열 모두다. `''`가 첫 후보에 매치하지 않게 해석 앞에서 거른다(`shopGates` 선례).
    - 은신 해제는 없다(스펙 §3.2).
  - [x] T3.5 — Add MerchantHandlerDeps and assembleMerchantDeps
    - 새 파일 `packages/server/src/ws/merchantDeps.ts`(+ 테스트, `shopDeps.ts` 선례): 시전 deps의 `liveRegistry`·`resolveRoom`·`now`·`sendToRoom`·`resolveCharacterName`·`resolveActorFlags`·`logger`, `ShopItemDeps`, `objectTemplates: ObjectTemplateIndex`. 라우터를 import하지 않는다.
  - [x] T3.6 — Implement createMerchantHandler for list and buy
    - 새 파일 `packages/server/src/ws/handlers/merchantCommand.ts`(+ `merchantCommand.list.test.ts`·`merchantCommand.buy.test.ts`, 필요하면 `.testutil.ts`).
    - 선택 성공: `merchant:list{merchant: 몬스터 이름, items: 슬롯 순서, 해석 칸은 {name, price: mobBuyPrice(value)}, 실패 칸은 null}`. 관찰 통지는 없다.
    - 구입 흐름: 판정 표 → 새 물건 인스턴스(`instantiateObjectTemplate`) → `canCarry(…, 'purchase')`(개수·무게) → `shopService.purchase()`(금화, `ShopRejectError`는 원문으로, 원문 없는 사유는 로그 + `error{internal}`) → `applyBuy(…, purchaseTransition)` → 관찰 통지 → `[inventory:added, character:stats, merchant:result{merchant, item, amount}]`.
    - 모든 거부는 `error{rule_rejected, 원문}`이고 `id`를 `correlationId`로 반향한다. 거부 시 금화·소지품·dirty 마킹이 바뀌지 않는다.
    - `list`는 `target`·`ordinal`을 무시한다.
  - [x] T3.7 — Add notifyMerchantObservers with invisibility and isolation
    - 새 파일 `packages/server/src/ws/handlers/merchantObservers.ts`(+ 테스트, `shopObservers.ts` 선례): 본인을 뺀 같은 방 점유자에게 `merchant:observed{actor, merchant, item, amount}`를 보낸다. 투명 행위자를 감지하지 못하는 관찰자는 제외(`actorObservedFor`)하고, 전송 실패는 격리해 로그만 남긴다.
  - [x] T3.8 — Wire item:merchant through router, registry deps, wiring, and boot
    - `ws/router.ts`: `GameCommandDeps.merchant?: MerchantHandlerDeps`, `registry.set('item:merchant', createMerchantHandler(deps.merchant))`.
    - `ws/liveWorldWiring.ts`: 묶음에 선택 필드 `objectTemplates?: ObjectTemplateIndex`(JSDoc: boot가 저장소·굴림기와 같은 인스턴스를 싣는다, 미지정이면 빈 인덱스), wiring 출력에 `objectTemplates`를 싣는다(P3).
    - `ws/commandRegistryDeps.ts`: `CommandDepsWiring`에 `objectTemplates`를 더하고 `merchant: assembleMerchantDeps(wiring.castDeps, wiring.itemDeps, wiring.objectTemplates)`.
    - `src/index.ts`: `liveWorldDeps`에 `objectTemplates`를 넘긴다.
  - [x] T3.9 — Add live-world integration test for selection and purchase
    - 새 파일 `packages/server/src/ws/merchantLiveWorld.integration.test.ts`(`shopLiveWorld.integration.test.ts` 선례): 임시 `rooms.json`에 `carry`가 있는 MPURIT 방 몬스터와 MPURIT가 아닌 몬스터를 두고, 묶음에 합성 `objectTemplates`를 넘긴다.
    - 손님 A가 선택 → 구입(성공) → 금화 부족 거부를 하고, 구경꾼 B가 `merchant:observed`를 받는다. 영속은 묶음의 `markDirty` 기록으로 새 물건 문서 → 캐릭터 문서 순서를 확인한다. 모든 서버 이벤트가 `serverEventSchema`를 통과한다.
- **Completion Criteria**:
  - [x] T3.1·T3.2·T3.4·T3.6·T3.7·T3.9의 새 테스트가 구현 전에 실패했다가 구현 뒤 통과한다
  - [x] 판정 표 테스트가 스펙 §3.2의 선택 4단계·구입 8단계를 각각 앞 단계를 모두 통과하는 입력으로 검증한다(다층 guard 원칙)
  - [x] 구입 성공 테스트가 금화 `gold − max(10, value)`, 소지품 1개 증가, 새 문서 flags가 템플릿 flags와 같음(`buyTransition` 미적용), `markObjectDirty` → `markCharacterDirty` 순서를 단정한다
  - [x] 구입 거부 테스트(8종 모두)가 금화·소지품·dirty 마킹·관찰 통지가 바뀌지 않음을 단정한다
  - [x] 선택 테스트가 해석 실패 칸을 `null`로, 가격을 `mobBuyPrice(value)`로 싣고 관찰 통지를 보내지 않음을 단정한다
  - [x] 기존 방 상점 테스트(`shopCommand.*.test.ts`·`shopTrade.test.ts`·`shopLiveWorld.integration.test.ts`)와 `carryRoll` 테스트가 수정 없이 통과한다 — 사 동작과 소지품 굴림 보존
  - [x] `grep -n 'objectTemplates' packages/server/src/index.ts`가 `liveWorldDeps`에 넘기는 줄을 찾는다
  - [x] `pnpm type-check`, `pnpm lint`, `pnpm test`가 통과한다
- **Done**: c5659fe64f8938325ec67f4338e06c9e531ceba5
- **Commit**: `feat(server): 몬스터 상점 선택·구입 명령을 연결한다`
  ```
  판매 목록을 템플릿으로 해석해 선택 목록을 보내고, 구입하면 새 물건을
  소지품에 넣고 금화를 차감한다. 개수·무게를 금화보다 먼저 판정하도록
  purchase 규칙의 순서를 원본에 맞춘다.
  ```

### [x] Story 4: 클라이언트 선택·구입 입력과 표시
- **Type**: tdd
- **Goal**: 입력란의 `선택`·`구입`을 `item:merchant`로 보내거나 원문으로 로컬 거부하고, 결과·관찰 이벤트를 원문 문구로 로그에 그린다.
- **Tasks**:
  - [x] T4.1 — Write failing tests for interpretMerchantCommand
    - 새 파일 `packages/client/src/commandLine/interpretMerchantCommand.test.ts`.
    - 선택: 인자 없음 → `{action:'list'}`; `문주 2 선택` → `{action:'list', merchant:'문주', merchantOrdinal:2}`; 몬스터 서수 범위 밖 → 로컬 거부 "그런 사람은 없습니다."; 둘째 이후 인자는 버린다.
    - 구입: 인자 없음 → `{action:'buy'}`; 물건 인자 없음 → `{action:'buy', merchant}`(몬스터 서수가 범위 밖이면 서수를 빼고 보낸다, P7); 몬스터 또는 물건 서수 범위 밖(두 인자 모두 있음) → 로컬 거부 "그것은 여기 없습니다."(D6); 정상 → `{action:'buy', merchant, merchantOrdinal?, target, ordinal?}`. 이름은 기존 `toArgNameForm` 규칙(32자 자르기·서수 1 생략)을 따른다.
  - [x] T4.2 — Implement interpretMerchantCommand and register selection and purchase
    - 새 파일 `interpretMerchantCommand.ts`(`interpretDoorCommand.ts`의 두 인자 형태 선례). `interpretCommandLine.ts` `HANDLERS`에 `['selection', …]`·`['purchase', …]`를 더한다(`oracleVerbTable.ts:180-181`의 handler 값).
  - [x] T4.3 — Write failing tests for describeMerchantEvent
    - 새 파일 `packages/client/src/components/describeMerchantEvent.test.ts`.
    - 선택: 머리 "{M}의 물건들:" 뒤 행 "{n}) {이름 EUC-KR 바이트 폭 22로 채움}    {가격}냥" 또는 "{n}) 매진."을 줄바꿈으로 잇는다. 넘치는 이름은 자르지 않는다.
    - 결과: "당신은 {m}에게 {amt}냥을 줍니다." + "{M}이(가) \"고맙습니다. 여기 {I}이(가) 있습니다.\"라고 말합니다."(oracleText 공통 규칙으로 잇는다).
    - 관찰: "{M}이(가) {m}에게 {I}을(를) 구입할 돈 {amt}냥을 줍니다."(M=행위자, m=몬스터).
  - [x] T4.4 — Implement describeMerchantEvent and delegate from describeEvent
    - 새 파일 `describeMerchantEvent.ts`. `describeShopEvent.ts`의 private `legacyWidth`·`padLegacy`를 새 모듈 `components/legacyPad.ts`로 옮겨 두 모듈이 import한다(방 상점 품목 문구는 바이트 단위로 같아야 한다).
    - `describeEvent.ts`가 `describeShopEvent`처럼 위임한다.
  - [x] T4.5 — Preserve whitespace for merchant:list rows in EventLog
    - `components/EventLog.tsx` `MULTILINE_EVENT_TYPES`에 `merchant:list`를 더한다.
  - [x] T4.6 — Add App-level merchant flow test
    - 새 파일 `packages/client/src/App.merchant.test.tsx`(`App.shop.test.tsx` 선례): 입력 → 보낸 `item:merchant` 프레임 → 받은 이벤트의 로그 문구. `merchant:list`·`merchant:result`는 transient 오류를 해제하고 `merchant:observed`는 해제하지 않는다.
- **Completion Criteria**:
  - [x] T4.1·T4.3·T4.6의 새 테스트가 구현 전에 실패했다가 구현 뒤 통과한다
  - [x] `describeShopEvent.test.ts`와 `App.shop.test.tsx`가 수정 없이 통과한다 — 방 상점 품목 정렬 보존
  - [x] `interpretCommandLine.test.ts`·`interpretCommandLine.property.test.ts`가 통과한다
  - [x] `EventLog` 또는 App 테스트가 `merchant:list` 행에 줄바꿈·정렬 공백 보존(`whitespace-pre-wrap`)이 걸려 있음을 단언한다(T4.5)
  - [x] `pnpm --filter client test`, `pnpm type-check`, `pnpm lint`가 통과한다
- **Done**: f98220bd6ba5fc2ba7ea62c7aa56e9f4b1118ca1
- **Commit**: `feat(client): 몬스터 상점 선택·구입 입력과 결과 문구를 추가한다`

### [ ] Story 5: 기준 문서 갱신
- **Type**: config
- **Goal**: 기준 문서가 몬스터 상점 구입·선택, v34 계약, `purchase` 판정 순서, 방 몬스터 `carry` 출처를 지금 코드대로 기술한다.
- **Tasks**:
  - [ ] T5.1 — Add the monster shop section to shop-commands.md
    - `docs/specs/shop-commands.md`: 몬스터 상점 절(모듈 표 — `merchantStock`·`merchantGates`·`merchantDeps`·`merchantCommand`·`merchantObservers`·`interpretMerchantCommand`·`describeMerchantEvent`, 와이어 계약, 판정 순서 표, 새 물건·영속·이벤트, 관찰 통지, 클라이언트 입력·표시, 제약사항 — 원본 dedupe 인덱스 버그 비이식(D2), 금화 부족 `error` 표현(D5), 조사 병기, P7 로컬 거부 범위). "범위 밖"·"후속"·D1의 몬스터 상점 문구를 고친다.
  - [ ] T5.2 — Update economy.md purchase order and wiring status
    - `docs/specs/economy.md`: `purchase` 판정 순서(개수 → 금화), 템플릿 해석은 `merchantStock`이 맡는다는 연결 표기. :73·:125("몬스터 상점의 템플릿 해석은 아직 없다")·:127("몬스터 상점 구입·선택(`purchase`)과 `양도` 명령은 아직 연결하지 않았고")·:136(후속 목록)에서 몬스터 상점 부분만 고치고 `양도` 미연결 문장은 남긴다.
  - [ ] T5.3 — Update transport-protocol.md for v34
    - `docs/specs/transport-protocol.md`: `PROTOCOL_VERSION = 34`(:31), 직전 bump 문단(:33-34)에 33 → 34 추가, 명령 목록에 `item:merchant`, 이벤트 목록에 세 이벤트(transient 해제 여부·전투 로그 제외), 버전 이력(:666 부근)에 33→34.
  - [ ] T5.4 — Correct creature-spawn.md on room monster carry
    - `docs/specs/creature-spawn.md:68`의 "내장 몬스터의 `carry`는 … `rooms.json`에 싣지 않는다"를 "방 몬스터도 `carry`를 싣고 `CreatureInstance.carry`로 옮긴다(판매 목록)"로 고친다. 이 문서가 Story 2 뒤 사실과 달라지므로 함께 고친다.
- **Completion Criteria**:
  - [ ] `grep -n 'PROTOCOL_VERSION = 34' docs/specs/transport-protocol.md`가 1줄 이상 찾는다
  - [ ] `grep -n 'item:merchant' docs/specs/transport-protocol.md docs/specs/shop-commands.md`가 두 파일 모두에서 찾는다
  - [ ] `grep -n '내장 몬스터의' docs/specs/creature-spawn.md`가 exit 1이고 출력이 없다
  - [ ] `grep -n '템플릿 해석은 아직 없다' docs/specs/economy.md`가 exit 1이고 출력이 없다
  - [ ] `grep -n '몬스터 상점 구입·선택(`purchase`)과' docs/specs/economy.md`가 exit 1이고 출력이 없다
  - [ ] 문서의 모듈 경로가 실제 파일과 맞는다(`ls packages/server/src/ws/merchantGates.ts packages/server/src/economy/merchantStock.ts packages/client/src/components/describeMerchantEvent.ts`가 exit 0)
- **Commit**: `docs(specs): 몬스터 상점 구입·선택 기준 문서를 갱신한다`
