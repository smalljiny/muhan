# Implementation Plan: pawn-repair-buttons

## Overview

전당포(1004)와 수리점(1025)에서 소지품 패널의 행에 `가치`를 두고, 값을 본 뒤 그 자리에서 `팔아`나 `수리`를 누르게 한다. 먼저 와이어를 넓히고(시설 값 둘, `item:shop`의 `objectId`, 가치 결과의 `objectId`), 서버가 시설을 싣고 `objectId`로 물건을 찾게 한 다음, 클라이언트의 상태와 보내는 동작, 마지막으로 패널의 화면을 넣는다. Story 넷을 이 차례로 하며 하나의 PR로 낸다. 값, 거부 조건, 굴림은 바꾸지 않는다.

## Spec Reference

> Based on: `docs/topics/pawn-repair-buttons/spec.md`

| 스펙 | Story |
|---|---|
| G1 시설 (3.1, 3.2) | 1, 2 |
| G2 `objectId` (3.1, 3.2) | 1, 2 |
| G3 `가치`와 묻는 줄 (3.3, 3.4, 3.5) | 3, 4 |
| 3.6 추천 | 1 |
| 3.7 시험 | 1~4 |
| 3.8 문서 | Story로 두지 않는다. 끝의 "문서" 절 |

## 모든 Story에 적용하는 규칙

- 새 시험은 구현하기 전에 돌려 실패하는 것을 먼저 확인한다. 고치기 전에도 통과하는 시험은 회귀 시험이라고 시험의 주석에 적는다.
- 명령은 저장소 루트에서 돌린다. 서버 시험은 `shared`를 `dist`에서 읽으므로 먼저 `pnpm --filter shared build`를 돌린다. 클라이언트 시험과 타입 검사는 소스를 읽는다.
- `prettier --check`에는 그 Story에서 고치거나 만든 파일만 적는다. 구현하며 파일이 늘면 그 파일도 더한다.
- e2e 가운데 `layout`, `attack`, `exploration`, `family`, `itemUse`, `suggestions`, `talkPartner`는 로컬에서 돌리지 않는다. 개발 DB를 초기화한다.
- 파일은 800줄, 함수는 50줄을 넘지 않는다.

## Story List

### [x] Story 1: 와이어에 전당포, 수리점과 물건의 id를 더한다
- **Type**: tdd
- **Goal**: 프로토콜 100에서 `services`가 `pawn`과 `repair`를, `item:shop`이 `objectId`를 받고, 가치의 결과가 물어본 물건의 `objectId`를 늘 싣는다.
- **Tasks**:
  - [x] T1.1 — 시설의 새 값과 상점 명령, 가치 결과의 계약 시험을 먼저 쓴다
    - `packages/shared/src/protocol/events.world.test.ts`(220행 부근)와 `infoEvents.test.ts`(212행 부근): `['pawn']`, `['repair']`, 여섯 값을 스펙의 차례로 담은 배열을 받는다.
    - `commands.shop.test.ts`: `sell`, `value`, `repair`에서 `objectId`만 실은 것을 받고 파싱 뒤에도 남는다. `list`, `buy`의 `objectId`, `objectId`와 `target`, `objectId`와 `target`과 `ordinal`, `objectId`와 `ordinal`, 빈 `objectId`는 거부한다. 셋 다 없는 것은 지금처럼 받는다(기존 시험).
    - `shopEvents.test.ts`: `value`에서 `objectId`가 없거나 비면 거부하고, `buy`, `sell`, `repair`에 있으면 거부한다.
    - `version.test.ts`, `index.test.ts`: 기대값 100.
  - [x] T1.2 — 시설, 상점 명령, 가치 결과의 스키마를 넓히고 프로토콜을 100으로 올린다
    - `roomView.ts`: enum의 차례는 `shop`, `bank`, `post`, `board`, `pawn`, `repair`. 주석의 시설 목록도 고친다.
    - `commands.ts`의 `item:shop`: `objectId: commandIdSchema.optional()`. 기존 `hasOrdinalOnlyWithTarget`은 두고, `atMostOne(objectId, target)`과 "`objectId`는 `sell`, `value`, `repair`에서만"의 refine을 더한다. `ordinal`만 함께 온 것은 기존 refine이 거부한다. 위의 주석에 id 지목을 적는다.
    - `shopEvents.ts`의 `shop:result`: `objectId: z.string().min(1).optional()`과 `valueKind`와 같은 꼴의 refine. 머리말에도 적는다.
    - `version.ts`: 이력에 100을 더한다(services의 두 값, `item:shop`의 `objectId`, `value` 결과의 필수 `objectId`, 구버전과 서로 거부하는 까닭, 병합 직전 develop 값 + 1).
  - [x] T1.3 — 필수가 된 objectId 때문에 깨지는 가치 결과의 시험과 견본을 고친다
    - `shopEvents.test.ts`의 가치 결과. 특히 `lucky`, `broken`, `downgraded`, 미지 `valueKind`의 거부 시험은 `objectId`를 채워, 보려는 규칙 때문에 거부되게 한다. `valueKind` 누락 시험도 `objectId`는 싣는다.
    - `packages/client/src/components/describeShopEvent.test.ts`(69, 75행). refine은 타입에 나오지 않아 타입 검사가 잡지 않는다.
    - `packages/server/src/ws/handlers/shopCommand.list.test.ts`의 가치 결과 셋은 `SWORD_ID`, `packages/server/src/ws/shopLiveWorld.integration.test.ts`(342행)는 산 단검의 `_id`.
    - 그 밖에 빠진 것이 없는지 `valueKind`로 `packages/*/src`와 `packages/client/e2e`를 찾는다.
  - [x] T1.4 — 서버의 가치 결과에 해석한 물건의 id를 싣는다
    - `packages/server/src/ws/handlers/shopCommand.ts`의 `runValue`에 `objectId: object._id`. 이름이나 번호로 물었을 때도 싣는다. 이것이 없으면 이 커밋의 서버가 스스로 정한 계약을 어긴다.
  - [x] T1.5 — 추천의 시설 명령 표에 전당포와 수리점을 빈 배열로 더한다
    - `packages/client/src/commandLine/suggestions.ts`의 `SERVICE_COMMANDS`. 모든 값을 키로 요구하므로 enum과 같은 커밋이어야 타입 검사가 통과한다.
    - `suggestions.test.ts`의 「시설의 명령」: `ALL`을 여섯 값으로 늘리고, `['pawn']`과 `['repair']`에서 더하는 명령이 없는 것을 본다. `suggestions.property.test.ts`의 `SERVICES`도 늘린다.
- **Completion Criteria**:
  - [x] T1.1의 새 시험이 스키마를 고치기 전에 실패한 것을 확인했다
  - [x] `pnpm --filter shared exec vitest run src/protocol/commands.shop.test.ts src/protocol/shopEvents.test.ts src/protocol/events.world.test.ts src/protocol/infoEvents.test.ts src/protocol/version.test.ts src/protocol/index.test.ts` 통과
  - [x] `pnpm --filter shared build && pnpm --filter server exec vitest run src/ws/handlers/shopCommand.list.test.ts src/ws/shopLiveWorld.integration.test.ts` 통과하고, 이름으로 물은 가치의 결과에 `objectId`가 있다
  - [x] `pnpm --filter client exec vitest run src/commandLine/suggestions.test.ts src/commandLine/suggestions.property.test.ts src/components/describeShopEvent.test.ts` 통과
  - [x] `pnpm turbo run build type-check lint test` 통과
  - [x] `pnpm exec prettier --check packages/shared/src/protocol/roomView.ts packages/shared/src/protocol/commands.ts packages/shared/src/protocol/shopEvents.ts packages/shared/src/protocol/version.ts packages/shared/src/protocol/events.world.test.ts packages/shared/src/protocol/infoEvents.test.ts packages/shared/src/protocol/commands.shop.test.ts packages/shared/src/protocol/shopEvents.test.ts packages/shared/src/protocol/version.test.ts packages/shared/src/protocol/index.test.ts packages/server/src/ws/handlers/shopCommand.ts packages/server/src/ws/handlers/shopCommand.list.test.ts packages/server/src/ws/shopLiveWorld.integration.test.ts packages/client/src/commandLine/suggestions.ts packages/client/src/commandLine/suggestions.test.ts packages/client/src/commandLine/suggestions.property.test.ts packages/client/src/components/describeShopEvent.test.ts` 통과
- **Done**: 1f3899d86b1b4a44e38442a465dcfb3b81d054dd
- **Commit**: `feat(shared): 방 시설에 전당포와 수리점을, 상점 명령에 물건 id를 더한다`
  ```
  item:shop의 sell, value, repair가 objectId를 받고 value의 결과가 objectId를 싣는다.
  이름과 번호는 감지하지 못하는 투명한 물건이 있으면 다른 물건을 가리킨다.
  PROTOCOL_VERSION을 100으로 올린다.
  ```

### [x] Story 2: 서버가 두 시설을 싣고 고른 물건을 id로 찾는다
- **Type**: tdd
- **Goal**: 전당포와 수리점의 방 정보에 시설이 있고, `팔아`, `가치`, `수리`가 `objectId`로 고른 바로 그 물건에 통한다.
- **Tasks**:
  - [x] T2.1 — 전당포와 수리점의 시설, 차례, 가려진 방의 시험을 먼저 쓴다
    - `packages/server/src/world/roomView.services.test.ts`: 「전당포와 수리점은 싣지 않는다」를 지우고 `RPAWNS`는 `pawn`, `RREPAI`는 `repair`를 싣는 경우로 바꾼다. `ALL_SERVICES`에 둘을 더하고, 게시판까지 있는 방은 `shop`, `bank`, `post`, `board`, `pawn`, `repair`의 차례다. 「게시판이 마지막이다」라는 이름과 기대값, 파일 머리말도 고친다. 어둡거나 실명이면 다섯 플래그를 켜도 빈 배열이다.
    - `packages/server/src/ws/roomServices.realData.test.ts`: `팔아`의 방 검사와 `pawn`, `수리`의 방 검사와 `repair`가 모든 방에서 같다. 수는 하나씩이고 번호는 1004와 1025다. `수리`의 전 단계는 소지품 해석까지 하므로 게이트 입력에 미착용 물건 하나와 그것을 가리키는 `target`을 준다. 「시설을 둘 이상 가진 방이 없다」는 그대로 둔다.
  - [x] T2.2 — 시설마다 판정 함수를 짝지은 표로 방의 시설을 정한다
    - `packages/server/src/world/roomView.ts`의 `ROOM_SERVICES`를 `[플래그, 값]`에서 `[값, (room, seesInvisible) => boolean]`의 표로 바꾼다. 플래그 시설은 비트를 받아 판정을 돌려주는 작은 함수로, `board`는 지금의 `resolveBoard` 호출로 만든다. 표의 차례가 곧 와이어의 차례다.
    - `servicesIn`은 표를 거르고 값만 뽑는다. 게시판을 뒤에 붙이는 갈래는 없앤다. 게시판의 판정은 바꾸지 않는다.
    - 표의 주석과 `world/roomFlags.ts`(12행)의 주석을 고친다.
  - [x] T2.3 — 물건 id로 팔고 묻고 고치는 시험을 먼저 쓴다
    - `packages/server/src/ws/shopGates.test.ts`: `objectId`만 있으면 대상 검사를 통과하고 그 물건이 해석된다. 이름으로는 거부되는 `OINVIS` 소지품도 id로는 해석된다. 착용 중이거나 없는 id는 `SHOP_MESSAGES.notCarried`이고, 거부가 나는 단계는 `sell`과 `value`가 후 단계, `repair`가 전 단계다. `objectId`가 있어도 방 검사의 거부는 그대로다.
    - `shopCommand.sell.test.ts`, `shopCommand.list.test.ts`, `shopCommand.repair.test.ts`: `objectId`로 셋 다 성공한다. 이름이 같은 물건 둘에서 둘째 id를 팔면 둘째만 없어진다. 감지하지 못하는 투명한 같은 이름의 물건이 앞에 있어도 고른 물건이 팔린다. 착용 중이거나 없는 id의 거부와 그때의 은신(팔아와 가치는 풀림, 수리는 그대로)을 본다.
  - [x] T2.4 — 상점 판정이 물건 id를 받아 착용하지 않은 소지품에서 찾게 한다
    - `packages/server/src/ws/shopGates.ts`: `ShopGateInput`에 `objectId?: string | undefined`. `hasTarget`은 `objectId`가 있으면 참이다. `resolveCarried`는 `objectId`가 있으면 `resolveUnwornObjectById(input.inventory, input.objectId)`, 없으면 지금의 `resolveUnwornObject`를 쓴다.
    - `사`도 `requireTarget`을 쓰지만 `buy`의 `objectId`는 와이어가 거부한다. 창고 물건의 해석은 바꾸지 않는다.
    - `packages/server/src/ws/handlers/shopCommand.ts`의 `gateInput`이 `scene.command.objectId`를 넘긴다.
    - 두 파일의 머리말에서 대상 인자와 해석의 설명을 고친다. id 지목은 투명 여부를 보지 않는다는 것과 까닭(본인 소지품 목록에서 고른다)을 적는다.
  - [x] T2.5 — 이름으로 부르는 상점 명령과 기존 판정 순서의 보존을 확인한다
- **Completion Criteria**:
  - [x] T2.1과 T2.3의 새 시험이 구현 전에 실패한 것을 확인했다
  - [x] `pnpm --filter shared build && pnpm --filter server exec vitest run src/world/roomView.services.test.ts src/world/roomView.test.ts src/world/roomView.property.test.ts src/ws/roomServices.realData.test.ts` 통과
  - [x] `pnpm --filter server exec vitest run src/ws/shopGates.test.ts src/ws/handlers/shopCommand.list.test.ts src/ws/handlers/shopCommand.sell.test.ts src/ws/handlers/shopCommand.repair.test.ts src/ws/shopLiveWorld.integration.test.ts` 통과
  - [x] 이름과 번호로 부르는 기존 상점 시험의 기대값을 이 Story에서 바꾸지 않았다(판정 순서, 은신을 푸는 때, 값, 굴림, 관찰 통지 보존)
  - [x] `pnpm turbo run build type-check lint test` 통과
  - [x] `pnpm exec prettier --check packages/server/src/world/roomView.ts packages/server/src/world/roomFlags.ts packages/server/src/world/roomView.services.test.ts packages/server/src/ws/roomServices.realData.test.ts packages/server/src/ws/shopGates.ts packages/server/src/ws/shopGates.test.ts packages/server/src/ws/handlers/shopCommand.ts packages/server/src/ws/handlers/shopCommand.list.test.ts packages/server/src/ws/handlers/shopCommand.sell.test.ts packages/server/src/ws/handlers/shopCommand.repair.test.ts` 통과
- **Done**: 6970af45c28d8fb08653d7be6810c5421565f869
- **Commit**: `feat(server): 전당포와 수리점을 방 시설로 싣고 물건을 id로 찾는다`
  ```
  팔아, 가치, 수리가 objectId를 받으면 착용하지 않은 소지품에서 그 물건을 찾는다.
  본인 소지품 목록에서 고른 것이라 투명 여부는 보지 않는다.
  ```

### [x] Story 3: 클라이언트가 마지막 값을 들고 물건 id로 값을 묻고 팔고 고친다
- **Type**: tdd
- **Goal**: `WsClientSnapshot.appraisal`이 마지막으로 받은 값을 들고, `useGameActions`의 `tradeItem`이 `objectId`로 보내며 다시 칠 수 있는 글을 로그에 남긴다.
- **Tasks**:
  - [x] T3.1 — 로그 항목의 타입을 새 파일로 옮겨 전송 클라이언트의 줄 수를 줄인다
    - `packages/client/src/transport/wsClient.ts`는 지금 792줄이라 그대로 더하면 800줄을 넘는다. `LoggedEvent`, `TipKind`, `LoggedCommand`를 `transport/loggedEntries.ts`로 옮기고, `wsClient.ts`가 지금의 `export type { SocketFactory, … }`처럼 다시 내보낸다. 쓰는 쪽의 import는 바꾸지 않는다.
    - 새 파일은 `wsClient.ts`를 import하지 않는다(순환 금지). 동작은 바꾸지 않는다.
  - [x] T3.2 — 마지막 값의 상태 전이 시험을 먼저 쓴다
    - 새 파일 `transport/appraisalState.test.ts`와 `transport/wsClient.appraisal.test.ts`. 본보기는 `knownSpellsState.test.ts`와 `wsClient.stats.test.ts`다.
    - 처음은 null, 가치의 결과마다 `{ objectId, kind, amount }`로 바뀜, 팔아와 수리와 사의 결과와 다른 이벤트에는 참조가 그대로, `session:entered`에서 비움, `session:resumed`는 같은 캐릭터면 두고 다르면 비움, 끊긴 동안 유지, 로그가 상한을 넘겨 그 결과가 밀려나도 유지.
  - [x] T3.3 — 가치의 결과로 바꾸는 마지막 값을 스냅샷에 둔다
    - 새 파일 `transport/appraisalState.ts`: `Appraisal`(`{ objectId, kind: 'pawn' | 'repair', amount }`)과 `nextAppraisal(appraisal, event, characterId)`. 스키마의 refine이 타입에 나오지 않으므로 `objectId`와 `valueKind`가 undefined가 아닌지 좁혀서 읽는다. `as`는 쓰지 않는다.
    - `wsClient.ts`의 `recordEvent`가 `options`, `stats`와 같은 스냅샷에서 바꾼다. 타입, 처음 값, 머리말도 더한다.
  - [x] T3.4 — 가치, 팔아, 수리의 글과 보내는 프레임의 시험을 먼저 쓴다
    - `commandLine/commandText.test.ts`: 세 동사의 글이 그 action의 `item:shop`으로 풀린다. 첫 단어와 번호, 부를 수 없는 이름은 이름 전체, `;`가 든 이름. `callsTarget`이 `사`, `가치`, `팔아`, `수리`를 서로 인정하지 않는다. 기존 `TARGET_VERBS` 표는 명령에 action이 없어 따로 묶는다.
    - `useGameActions.test.ts`: `CASES`와 `MISSING`에 `tradeItem`의 셋을 더한다. 타입이 빠진 콜백을 요구한다.
    - `transport/wsClient.trade.test.ts`: 셋의 프레임은 `{ type: 'item:shop', action, objectId }`이고, 미연결이면 false이고 보내지 않는다.
  - [x] T3.5 — 세 동사를 표에 더하고 물건 id로 보내는 동작을 만든다
    - `commandText.ts`: `COMMAND_TYPES`에 `가치`, `팔아`, `수리`를 `item:shop`으로 더한다. action마다 동사를 적은 표(`buy`는 `사`)를 두고, `callsTarget`의 `item:shop` 검사를 `buy`만 인정하던 것에서 그 동사의 action인지로 바꾼다. `SKILL_VERBS`의 검사와 같은 꼴이다.
    - `wsClient.ts`: `tradeItem(action, objectId)`. action은 `'value' | 'sell' | 'repair'`이고 `shared`의 `ShopAction`에서 좁힌다.
    - `useGameActions.ts`: `tradeItem`은 `pickCarried`로 글을 만들고 `sendLogged`로 보내며 보냈는지를 돌려준다.
- **Completion Criteria**:
  - [x] T3.2와 T3.4의 새 시험이 구현 전에 실패한 것을 확인했다
  - [x] `pnpm --filter client exec vitest run src/transport src/commandLine/commandText.test.ts src/useGameActions.test.ts src/App.shop.test.tsx src/App.shopTable.test.tsx` 통과
  - [x] `wc -l packages/client/src/transport/wsClient.ts`가 800 이하이고, 로그 항목의 타입을 쓰는 다른 파일의 import는 그대로다
  - [x] `pnpm turbo run build type-check lint test`, `pnpm deps:check`, `pnpm knip` 통과
  - [x] `pnpm exec prettier --check packages/client/src/transport/loggedEntries.ts packages/client/src/transport/wsClient.ts packages/client/src/transport/appraisalState.ts packages/client/src/transport/appraisalState.test.ts packages/client/src/transport/wsClient.appraisal.test.ts packages/client/src/transport/wsClient.trade.test.ts packages/client/src/commandLine/commandText.ts packages/client/src/commandLine/commandText.test.ts packages/client/src/useGameActions.ts packages/client/src/useGameActions.test.ts` 통과
- **Done**: 05d9270a7c286974787a0841496b424937ddc99b
- **Commit**: `feat(client): 마지막으로 받은 물건 값을 들고 id로 팔고 고치게 한다`
  ```
  로그는 줄 수에 상한이 있어 값을 로그에서 찾지 않고 스냅샷에 둔다.
  wsClient.ts가 800줄을 넘지 않게 로그 항목의 타입을 나눈다.
  ```

### [ ] Story 4: 소지품 패널에 가치와 묻는 줄을 둔다
- **Type**: tdd
- **Goal**: 전당포와 수리점에서 소지품 행의 `가치`를 누르면 값과 `팔아` 또는 `수리`를 묻는 줄이 행 아래에 열리고, 잘못 이어 누른 것은 나가지 않는다.
- **Tasks**:
  - [ ] T4.1 — 가치 버튼과 묻는 줄의 시험을 먼저 쓴다
    - 새 파일 `packages/client/src/components/InventoryPanel.trade.test.tsx`. 본보기는 `InventoryPanel.equip.test.tsx`다.
    - 두는 행: 전당포는 모든 소지품 행, 수리점은 `equipVerb`가 있는 행만. 다른 방과 착용 장비 행에는 없다. 자리는 행 버튼의 마지막이다. 둘 다 있으면 전당포다.
    - 글: 묻는 중, 전당포의 값 하나와 묶음, 수리점의 값. 다른 물건의 값이나 다른 시설의 값이면 묻는 중이다.
    - 여닫기: 묶음 첫 물건의 id로 묻는다. 보내지 못하면 열지 않는다. 열린 행에서 다시 누르면 다시 보내고 열린 채다. 다른 행을 누르면 옮긴다. `aria-expanded`와 물건 이름의 `group`.
    - 보내기: `팔아`와 `수리`는 연 물건의 id로 한 번만 나가고 줄이 닫힌다. 보내지 못하면 줄이 남는다. `그만두기`는 보내지 않는다.
    - 닫히는 때: 첫 물건이 없어짐, 착용함, 묶음이 바뀌어 첫 물건이 아님, 시설이 바뀜, 시설이 없어짐. 시설이나 첫 물건이 되돌아와도 전에 연 줄은 나오지 않는다.
    - 초점: 세 버튼으로 닫으면 그 행의 `가치`에 있다. 미연결이면 `가치`, `팔아`, `수리`는 비활성이고 `그만두기`는 눌린다.
  - [ ] T4.2 — 누르던 자리로 온 버튼을 막는 시험을 먼저 쓴다
    - `InventoryPanel.tapGuard.test.tsx`에 더한다. `guardsTaps`가 거짓인 전당포에서 `팔아` 뒤 다음 행의 `버려`, `그만두기` 뒤 다음 행의 `버려`, `가치` 뒤 같은 자리의 `그만두기`를 막는다. 같은 행의 `가치`를 이어 누르면 나간다.
    - 시설이 없는 방에서 `guardsTaps`가 거짓이면 지금처럼 막지 않는다(회귀).
  - [ ] T4.3 — 묻는 줄의 상태와 화면을 새 파일로 만든다
    - `components/useItemTrade.ts`: 시설을 고르는 함수(`services`에 `pawn`이 있으면 전당포, 아니고 `repair`가 있으면 수리점, 없으면 null)와, 연 줄 `{ objectId, facility }` 하나를 드는 훅. 첫 물건의 목록이나 시설이 맞지 않으면 그리는 동안 상태를 null로 되돌린다(`GameScreen.tsx`의 `usePickedProduct`와 같은 꼴). 가리기만 하면 되돌아왔을 때 다시 나오므로 상태를 비운다.
    - `components/ItemTrade.tsx`: 행의 `가치`와 묻는 줄을 함께 그린다. `가치`의 ref를 여기서 들어, 닫는 버튼을 누르면 `가치`로 초점을 옮긴 뒤 닫는다. DOM 차례는 글, `팔아`나 `수리`, `그만두기`다.
    - 막음의 키는 `value:`, `sell:`, `repair:`, `cancel:`에 물건의 이름을 붙인다. `isStrayTap`은 누름마다 한 번만 부른다. `그만두기`도 부른다.
    - 금액은 `appraisal`의 `amount`를 로그처럼 그대로 적고 `냥`을 붙인다.
  - [ ] T4.4 — 소지품 패널과 게임 화면을 새 동작에 잇는다
    - `InventoryPanel.tsx`: props에 `facility`, `appraisal`, `onTradeItem`을 더한다. 주지 않으면 지금과 같다. `CarriedEntry`에 `count`를 더하고, `ItemRow`는 버튼 뒤에 그릴 것을 받는다. 상태는 `CarriedSection`이 훅으로 든다.
    - 막음은 `useStrayTapGuard(guardsTaps || facility !== null)`이다. 훅 자체는 바꾸지 않는다.
    - `SelfPanel.tsx`는 새 props를 넘긴다. `GameScreen.tsx`는 `room`의 `services`로 고른 시설, `snapshot.appraisal`, `actions.tradeItem`을 준다.
    - `InventoryPanel.tsx`의 머리말과 `GameScreen.tsx`의 막음 주석을 고친다.
  - [ ] T4.5 — 좁은 자리에서 가치와 묻는 줄이 넘치지 않게 모양을 잡는다
    - `panel.module.css`에 `가치`가 있는 행에만 붙이는 클래스를 둔다. `flex-wrap: wrap`, 이름의 칸은 `min-width: 6em`, `가치`는 둘째 줄로 내려가면 오른쪽 끝(`margin-left: auto`). 기존 `.row`, `.name`, `.action`은 방 패널도 쓰므로 바꾸지 않는다.
    - 묻는 줄은 같은 `li` 안에서 `flex: 1 0 100%`다. 글은 `flex: 1`과 `min-width: 0`이고 줄을 바꾸며, 버튼은 `flex: none`이다. `그만두기`가 오른쪽 끝이라 `팔아`가 생겨도 가로 자리가 옮겨지지 않는다.
  - [ ] T4.6 — 화면 전체에서 나가는 프레임과 로그의 글을 시험한다
    - 새 파일 `packages/client/src/App.itemTrade.test.tsx`. 본보기는 `App.roomServices.test.tsx`와 `App.selfPanelTapGuard.test.tsx`다.
    - 전당포에서 `가치`, 값, `팔아`의 프레임과 로그의 글. 수리점에서 `수리`. 이름이 같은 묶음. 마우스로 쓰는 넓은 화면에서 `팔아`를 누르고 물건이 없어진 뒤 그 자리의 다음 행 `버려`를 이어 눌러도 나가지 않는다.
    - 값을 받은 뒤 끊겼다가 같은 캐릭터로 재개해도 줄과 값이 남는다. 방이 가려지면 닫힌다.
  - [ ] T4.7 — 가짜 서버로 휴대폰과 데스크톱의 자리를 재는 e2e를 쓴다
    - 새 파일 `packages/client/e2e/itemTrade.spec.ts`. `serveGame`, `saveTextSize`, `pickMenu`, `expectTouchable`을 쓴다. 본보기는 `roomServices.spec.ts`와 `selfPanelTapGuard.spec.ts`다.
    - 390px 터치 화면: `가치`를 탭해 프레임을 보고, 가짜 서버가 값을 보내고, `팔아`를 탭해 프레임을 본다. 값이 온 뒤의 탭은 `pause`로 쉬고 한다.
    - 세 글자 크기의 390px과 1440px: 버튼이 셋인 행과 긴 이름의 행, 값을 받은 묻는 줄에서 버튼과 글이 행의 안쪽에 있고 `#self-panel`에 가로 스크롤이 없다. 전당포와 수리점을 모두 본다.
    - 390px에서는 `버려`, 착용 버튼, `가치`가 같은 줄에 있다. 값을 받기 전과 뒤의 `그만두기` 가로 자리가 같다. 반올림 차이는 1px까지 받는다.
    - 1440px에서 `가치`가 몇째 줄인지, 정확한 폭과 높이는 보지 않는다.
  - [ ] T4.8 — 시설이 없는 방의 행과 기존 소지품 버튼의 보존을 확인한다
- **Completion Criteria**:
  - [ ] T4.1, T4.2, T4.6의 새 시험(회귀 시험은 뺀다)과 T4.7의 e2e가 구현 전에 실패한 것을 확인했다
  - [ ] `pnpm --filter client exec vitest run src/components/InventoryPanel.trade.test.tsx src/components/InventoryPanel.tapGuard.test.tsx src/App.itemTrade.test.tsx` 통과
  - [ ] `팔아`나 `수리`는 값을 받은 묻는 줄에만 있고, 이어 눌러도 프레임이 하나다(위 시험이 본다)
  - [ ] 시설이 없는 방의 보존: `pnpm --filter client exec vitest run src/components/InventoryPanel.test.tsx src/components/InventoryPanel.equip.test.tsx src/components/InventoryPanel.use.test.tsx src/components/InventoryPanel.remove.test.tsx src/App.selfPanelTapGuard.test.tsx src/App.roomServices.test.tsx`가 기존 기대값을 바꾸지 않고 통과
  - [ ] `pnpm --filter client exec playwright test e2e/itemTrade.spec.ts e2e/selfPanelTapGuard.spec.ts e2e/roomPanelTapGuard.spec.ts e2e/roomServices.spec.ts` 통과
  - [ ] `pnpm turbo run build type-check lint test`, `pnpm deps:check`, `pnpm knip` 통과
  - [ ] 고치거나 만든 파일이 800줄, 함수가 50줄을 넘지 않는다
  - [ ] `pnpm exec prettier --check packages/client/src/components/useItemTrade.ts packages/client/src/components/ItemTrade.tsx packages/client/src/components/InventoryPanel.tsx packages/client/src/components/SelfPanel.tsx packages/client/src/components/GameScreen.tsx packages/client/src/components/panel.module.css packages/client/src/components/InventoryPanel.trade.test.tsx packages/client/src/components/InventoryPanel.tapGuard.test.tsx packages/client/src/App.itemTrade.test.tsx packages/client/e2e/itemTrade.spec.ts` 통과
- **Commit**: `feat(client): 전당포와 수리점의 소지품에서 값을 보고 팔거나 고친다`
  ```
  행의 가치를 누르면 행 아래에 값과 팔아 또는 수리를 묻는 줄이 열린다.
  되돌릴 수 없는 명령이라 값을 보기 전에는 그 버튼을 두지 않는다.
  줄이 닫히며 올라온 행이 눌리지 않게 두 곳에서는 마우스로 누른 것도 막는다.
  ```

## 위험

| 위험 | 대응 |
|---|---|
| `shop:result`의 필수 `objectId`가 타입에는 선택으로 나와, 빠진 곳을 타입 검사가 잡지 못한다 | Story 1에서 서버의 결과와 견본을 함께 고치고 `valueKind`로 모두 찾는다. 서버 시험 하네스는 모든 결과를 스키마로 검사한다 |
| 휴대폰의 패널은 화면 아래에 붙어 있어, 내용이 짧으면 줄이 열릴 때 행이 위로 밀리고 누르던 자리에 `그만두기`가 온다 | 두 시설에서는 늘 막고, `그만두기`도 막음에 넣는다(T4.2) |
| 연 줄을 가리기만 하면 방에 되돌아왔을 때 다시 나온다 | 상태를 비우고 되돌아오는 시험을 둔다(T4.1) |
| `develop`에 다른 프로토콜 변경이 먼저 들어온다 | 병합 직전 develop 값 + 1로 다시 매긴다 |

## 문서

Story로 만들지 않는다. 구현을 마친 뒤 문서 단계에서 고친다.

- `docs/specs/`: `shop-commands.md`, `transport-shell.md`, `world-view.md`, `protocol-commands.md`, `protocol-events.md`, `protocol-history.md`, `transport-protocol.md`
- `DESIGN.md`: 소지품 패널의 `가치`와 묻는 줄, 두 시설에서는 배치와 상관없이 막는 것
