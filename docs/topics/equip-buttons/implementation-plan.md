# Implementation Plan: equip-buttons

## Overview

소지품을 입고, 무장하고, 쥐는 일은 지금 글로 쳐야만 된다. 서버가 소지품 항목에 착용 명령의 종류(`equipVerb`)를 싣고, 클라이언트가 그것으로 소지품 패널과 추천 줄에 `입어`, `무장`, `쥐어`를 둔다. 처음 생긴 일의 안내 `item`의 터치 글도 이 버튼을 알린다. 착용 판정의 결과, 거부 코드, 거부의 차례는 바꾸지 않는다. 세 Story로 나누고, 문서는 그 동작을 바꾸는 Story에 넣는다.

| Story | 스펙 |
|---|---|
| 1. 소지품 항목의 착용 명령 종류 | G1, §3.1 |
| 2. 소지품 패널의 버튼 | G2, §3.2, §3.3 |
| 3. 추천 줄과 안내의 글 | G3, G4, §3.4, §3.5 |

차례대로 한다. Story 2는 Story 1의 필드를, Story 3은 Story 2의 동사 표와 버튼을 쓴다. Story 1만 올려도 클라이언트는 새 필드를 쓰지 않을 뿐 빌드되고 시험이 통과한다.

### 선행 조건

`touch-guidance` 토픽이 먼저 병합되어 있어야 한다. 시작하기 전에 `grep -n 'touchText' packages/client/src/components/firstTimeTips.ts`가 결과를 내는지 본다. 없으면 멈추고 알린다.

### 모든 Story에 걸리는 것

- 의존성을 더하지 않는다. 명령 스키마(`item:wear`·`item:wield`·`item:hold`)는 이미 `objectId`를 받으므로 고치지 않는다.
- server와 client는 빌드한 shared를 쓴다. shared를 고친 뒤 파일을 지정해 시험을 돌리려면 `pnpm --filter shared build`를 먼저 한다.
- 커버리지의 문턱(80%)은 전체를 돌릴 때만 뜻이 있다.
- e2e는 가짜 서버를 쓰는 파일만 지정해 돌린다. dev DB를 초기화하는 `layout`, `attack`, `exploration`, `family`, `itemUse`, `suggestions`, `talkPartner`는 로컬에서 돌리지 않고 CI에 맡긴다. 이 일곱 파일의 단언은 읽어서 확인했고 고칠 것이 없다. 행의 버튼은 `itemUse`만 쓰며 `마셔`를 이름으로 찾는다.
- e2e 설정은 포트 5173에 이미 떠 있는 Vite를 그대로 쓴다. 돌리기 전에 `lsof -nP -iTCP:5173 -sTCP:LISTEN`으로 보고, 다른 체크아웃의 Vite가 떠 있으면 그 결과를 믿지 않는다.
- `DESIGN.md`는 전부터 `prettier --check`에 걸리므로 형식 검사에 넣지 않는다.

## Spec Reference

> Based on: `docs/topics/equip-buttons/spec.md`

## Story List

### [x] Story 1: 소지품 항목의 착용 명령 종류
- **Type**: tdd
- **Goal**: 서버가 보내는 모든 소지품 항목에 스펙 §3.1의 규칙대로 `equipVerb`가 실린다.
- **Tasks**:
  - [x] T1.1 — 와이어 스키마와 프로토콜 번호의 시험을 쓰고 실패를 확인한다
    - `packages/shared/src/protocol/inventoryItemView.test.ts`: `wear`, `wield`, `hold`가 그대로 통과하고, `useVerb`와 함께 있어도 통과한다. 고치기 전에는 strict 객체가 모르는 키로 거부해 실패한다. 열거의 값 셋도 `useVerb`의 시험처럼 견준다.
    - 회귀 시험(고치기 전에도 통과한다): 생략한 항목이 통과하고 결과에 `equipVerb` 키가 없다. `null`과 모르는 값(`remove`)은 거부된다.
    - 번호를 글자로 적은 두 시험의 기대값을 97로 고친다: `packages/shared/src/protocol/version.test.ts`(제목과 값), `packages/shared/src/protocol/index.test.ts`.
  - [x] T1.2 — 스키마에 착용 동사를 더하고 번호를 올린다
    - `packages/shared/src/protocol/inventoryItemView.ts`: `itemUseVerbSchema` 옆에 `itemEquipVerbSchema = z.enum(['wear', 'wield', 'hold'])`와 타입 `ItemEquipVerb`를 두고, `equipVerb`를 선택 필드로 더한다. 필드 설명에 생략하는 때를 적는다.
    - `packages/shared/src/protocol/index.ts`: 사용 동사를 내보내는 자리에 함께 더한다.
    - `packages/shared/src/protocol/version.ts`: 값을 97로 올리고 주석에 97의 문단을 더한다.
  - [x] T1.3 — 쥐기 거부의 차례를 고정하는 회귀 시험을 더한다
    - `packages/server/src/items/wear.codes.test.ts`의 `holdGate 거부 코드`. 모두 고치기 전에도 통과하며, T1.5에서 판정을 함수로 뽑을 때 차례가 바뀌지 않는지 지킨다.
    - 쥔 칸이 차 있고 주사위 합이 101이면 `held-occupied`다.
    - 쥔 칸이 차 있고 OEVENT, `questnum` 1, ONEWEV 가운데 하나이면 `not-holdable`이다.
    - 주사위 합이 101이고 OCLSEL로 직업도 맞지 않으면 `not-holdable`이다. 주사위 합이 100이면 `equipped`다.
  - [x] T1.4 — 항목을 만드는 규칙의 시험을 쓰고 실패를 확인한다
    - `packages/server/src/ws/inventoryView.test.ts`: 스펙 §3.1의 표를 줄마다 본다. 결과를 항목 전체로 견준다.

      | 물건 | `equipVerb` |
      |---|---|
      | 입는 부위의 처음과 끝(`wearflag` 1, 19)과 BODY | `wear` |
      | WIELD | `wield` |
      | WIELD인 물약 | `wield`, `useVerb`는 `drink` |
      | HELD이고 사용 동사가 없고 주사위 합이 100 | `hold` |
      | 착용한 갑옷 | `wear` |
      | 이벤트(OEVENT), 임무(`questnum` 1), 귀속(ONEWEV)인 WIELD | `wield` |
      | HELD인 물약, 두루마리, 막대 | 생략 |
      | HELD이고 OEVENT, `questnum` 1, ONEWEV, 주사위 합 101 가운데 하나 | 생략 |
      | `wearflag` 0, 21 | 생략 |

    - 생략하는 줄은 고치기 전에도 통과하는 회귀 시험이다. 값이 `undefined`인 키도 없는지 `Object.hasOwn`으로 본다.
    - `packages/server/src/ws/inventoryView.realData.test.ts`(새 파일): `loadObjectTemplates()`의 모든 템플릿으로 `makeObjectInstance`를 만들어 항목으로 바꾼다. 방식은 `packages/server/src/info/appraise.realData.test.ts`를 따른다. 템플릿이 600개를 넘고, 세 동사가 저마다 하나 이상 나오는지 먼저 본다(고치기 전에는 여기서 실패한다). 그다음 빈 칸에서 `hold`인 물건의 `holdGate`가 `not-holdable`이 아니고, `wear`인 물건의 `wearGate`가 `not-wearable`이 아니고, `wield`인 물건의 `readyGate`가 `not-wieldable`이 아닌지 본다. 어긋난 물건의 번호를 모아 빈 배열과 견준다.
  - [x] T1.5 — 늘 거부되는 물건의 판정을 뽑고 항목에 착용 동사를 싣는다
    - `packages/server/src/items/wear.ts`: 늘 거부되는 물건의 판정을 순수 함수로 뽑는다. `holdGate`는 플래그와 임무를 쥔 칸보다 먼저, 주사위 합을 쥔 칸보다 나중에 본다. 그래서 술어를 둘(플래그와 임무 / 주사위 합)로 나눠 `holdGate`의 지금 자리에서 저마다 부르고, 둘을 합친 함수를 내보내 항목을 만드는 쪽이 쓴다. `holdGate`의 차례와 코드, 원본의 행을 적은 주석은 그대로 둔다.
    - `packages/server/src/ws/inventoryView.ts`: 표의 차례대로 동사를 정하고 없으면 키를 넣지 않는다. `isWearableFlag`, `WIELD`, `HELD`와 위의 함수를 쓴다. `taxonomy.ts`의 `routeWearCommand`는 쓰지 않는다. `wearflag` 0과 범위 밖에도 `wear`를 준다. 머리 주석에 규칙을 더한다.
  - [x] T1.6 — 항목 전체를 견주는 서버 시험의 기대값에 착용 동사를 더한다
    - `wearflag`가 있는 물건을 글자로 적어 견주는 곳이다. 기대값에 필드 하나만 더하고 다른 단언은 고치지 않는다.

      | 파일(`packages/server/src/ws/`) | 줄과 값 |
      |---|---|
      | `equipLiveWorld.integration.test.ts` | 250, 267, 277, 356은 `wear`. 268, 287, 325는 `wield` |
      | `equipLiveWorld.save.integration.test.ts` | 170은 `wear`, 181은 `wield` |
      | `weaponDropLiveWorld.integration.test.ts` | 260은 `wield` |
      | `marriageLiveWorld.integration.test.ts` | 121은 `wear` |

    - 이 밖에 서버 전체 시험에서 깨지는 곳이 있으면, 물건의 `wearflag`로 보아 규칙에 맞는 값일 때만 같은 방법으로 고치고 Story 보고에 적는다.
  - [x] T1.7 — 문서에 새 필드와 규칙과 번호를 적는다
    - `docs/specs/protocol-events.md`: `InventoryItemView`의 모양과 설명에 `equipVerb`(v97)를 더한다.
    - `docs/specs/items-equipment.md` §착용·벗기·무장·쥐기·장비 명령: `equipVerb`의 규칙 표, 늘 거부되는 물건의 판정을 `holdGate`와 함께 쓴다는 것, 사람이나 때에 따라 다른 거부는 보지 않는다는 것.
    - `docs/specs/transport-protocol.md`: `version.ts` 문단의 번호를 97로 고친다.
    - `docs/specs/protocol-history.md`: 맨 위에 `96 → 97` 항목을 더한다.
- **Completion Criteria**:
  - [x] T1.1과 T1.4에서 회귀 시험이라고 밝힌 것을 뺀 새 시험이 구현 전에 실패했다. T1.3은 `holdGate`를 고치기 전에 통과했고 고친 뒤에도 그대로 통과한다(Story 보고에 적는다).
  - [x] `pnpm --filter shared exec vitest run src/protocol/inventoryItemView.test.ts src/protocol/version.test.ts src/protocol/index.test.ts`가 종료 코드 0이다.
  - [x] `pnpm --filter shared build` 뒤에 `pnpm --filter server exec vitest run src/items/wear.test.ts src/items/wear.codes.test.ts src/ws/inventoryView.test.ts src/ws/inventoryView.realData.test.ts src/ws/equipLiveWorld.integration.test.ts src/ws/equipLiveWorld.save.integration.test.ts src/ws/weaponDropLiveWorld.integration.test.ts src/ws/marriageLiveWorld.integration.test.ts`가 종료 코드 0이다.
  - [x] `git diff HEAD -- packages/server/src/items/wear.test.ts packages/server/src/items/wear.codes.test.ts | grep '^-[^-]'`가 출력 없이 종료 코드 1이다(커밋 전에 본다. 지금 있는 판정의 단언을 지우거나 고치지 않았다).
  - [x] `pnpm turbo run build type-check lint test`가 종료 코드 0이다. 세 패키지를 모두 본다.
  - [x] `pnpm knip`과 `pnpm deps:check`가 종료 코드 0이다.
  - [x] `grep -rn 'PROTOCOL_VERSION = 96' packages/shared/src docs/specs`가 출력 없이 종료 코드 1이고, `grep -n '96 → 97' docs/specs/protocol-history.md`가 한 줄을 보인다.
  - [x] `grep -l 'equipVerb' docs/specs/protocol-events.md docs/specs/items-equipment.md`가 두 파일을 모두 보인다.
  - [x] 고치거나 더한 `.ts` 파일마다 `pnpm exec prettier --check <파일>`이 종료 코드 0이다.
- **Done**: 11943af794c47882690e34e273f664af1cbed2c7
- **Commit**: `feat(server): 소지품 항목에 착용 명령의 종류를 싣는다`
  ```
  클라이언트는 어느 물건을 입고 무장하고 쥘 수 있는지 몰랐다.
  소지품 항목에 선택 필드 equipVerb를 더하고 프로토콜을 97로 올린다.
  누가 쥐어도 거부되는 물건은 쥐기 판정과 같은 함수로 가려 싣지 않는다.
  쥐기 판정의 차례와 거부 코드는 그대로다.
  ```

### [x] Story 2: 소지품 패널의 버튼
- **Type**: tdd
- **Goal**: 소지품 행에서 종류에 맞는 `입어`, `무장`, `쥐어`를 누르면 그 물건의 id로 명령이 나간다.
- **Tasks**:
  - [x] T2.1 — 송신과 명령 글과 동작의 단위 시험을 쓰고 실패를 확인한다
    - `packages/client/src/transport/wsClient.equip.test.ts`: 세 메서드가 저마다 `{ type: 'item:wear' | 'item:wield' | 'item:hold', objectId }`를 보낸다. 형식은 `wsClient.itemUse.test.ts`의 표를 따른다.
    - `packages/client/src/commandLine/commandText.test.ts`: `TARGET_VERBS`에 `입어`(`item:wear`), `무장`(`item:wield`), `쥐어`(`item:hold`)를 더한다. 이름의 첫 단어가 `모두`이면 `입어`는 전체 지목으로 풀리므로 그 줄의 목록에 `입어`를 더한다. `무장`과 `쥐어`는 이름으로 읽으므로 더하지 않는다.
    - `packages/client/src/useGameActions.test.ts`: `CASES`와 `MISSING`에 새 동작을 종류마다 더한다. 보내는 프레임, 로그의 글(`<물건> 입어`, `<물건> 무장`, `<물건> 쥐어`), 착용하지 않은 같은 단어의 물건을 센 번호, 목록에 없는 물건이면 글을 남기지 않고 보내기만 하는 것을 본다.
  - [x] T2.2 — 패널의 버튼과 막음과 화면의 시험을 쓰고 실패를 확인한다
    - `packages/client/src/components/InventoryPanel.equip.test.tsx`(새 파일, `InventoryPanel.use.test.tsx`의 형식): 종류마다 버튼이 하나이고 누르면 동사와 id를 넘긴다. 사용 동사도 있으면 버튼이 `버려`, `무장`, `마셔`의 차례다. 묶음 행은 첫 항목의 id를 넘긴다. `disabled`면 못 누른다.
    - 같은 파일의 회귀 시험(고치기 전에도 통과한다): `equipVerb`가 없거나, 동작을 주지 않았거나, 이미 착용한 물건이면 세 버튼이 없다.
    - `packages/client/src/components/InventoryPanel.tapGuard.test.tsx`: 물건을 입은 자리로 온 다른 이름의 물건의 `입어`, `버려`, 사용 버튼을 0.7초 막는다. 이름이 같은 물건의 `입어`는 이어 보낸다. 세 종류를 모두 본다.
    - `packages/client/src/App.equipItem.test.tsx`(새 파일, `App.itemUse.test.tsx`의 형식): 종류마다 행의 버튼을 누르면 프레임 하나와 명령 줄이 나오고, `inventory:updated`를 받으면 그 행이 착용 장비로 옮겨 간다.
  - [x] T2.3 — 좁은 화면의 e2e를 더하고 실패를 확인한다
    - 파일: `packages/client/e2e/textSize.spec.ts`. 지금 있는 `ENTRY`와 단언은 고치지 않고 시험을 하나 더한다.
    - 320×640의 `더 크게`에서 소지품 스냅샷을 하나 더 보내 행을 바꾼다. 행은 `입어`가 있는 갑옷, `쥐어`가 있는 물건, `무장`과 `마셔`가 함께 있어 버튼이 셋인 물건이고, 이름에는 공백 없는 여덟 글자가 하나 있다.
    - `소지품` 패널을 열어 세 버튼이 보이는지 먼저 단언한다(고치기 전에는 여기서 실패한다). 그다음 `brokenText(panel)`이 빈 배열이고, 소지품 행마다 `scrollWidth`가 `clientWidth`보다 크지 않고, 모든 버튼의 오른쪽 끝이 320 안인지 본다.
  - [x] T2.4 — 착용 명령을 보내는 동작을 더한다
    - `packages/client/src/transport/wsClient.ts`: `dropItem`, `removeItem` 옆에 `wearItem`, `wieldItem`, `holdItem`을 둔다. 머리 주석의 메서드 목록도 맞춘다.
    - `packages/client/src/commandLine/commandText.ts`: `COMMAND_TYPES`에 세 동사를 더하고, `ITEM_USE_VERBS`처럼 종류마다 쓰는 동사의 표(`ITEM_EQUIP_VERBS`)를 둔다.
    - `packages/client/src/useGameActions.ts`: 종류와 id를 받는 동작을 하나 더한다. 사용 동작처럼 착용하지 않은 소지품에서 찾아 글을 만든다.
  - [x] T2.5 — 소지품 행에 착용 버튼을 두고 화면에 잇는다
    - `packages/client/src/components/InventoryPanel.tsx`: 묶음의 첫 항목에서 `equipVerb`를 가져오고, 선택 prop `onEquipItem(verb, objectId)`가 있으면 `버려` 다음, 사용 버튼 앞에 둔다. 막음의 키는 `wear:`, `wield:`, `hold:`와 물건 이름이다. `useStrayTapGuard.ts`는 고치지 않는다. 입기와 무장과 쥐기를 버튼으로 두지 않는다고 적은 머리 주석을 고친다.
    - `packages/client/src/components/SelfPanel.tsx`와 `packages/client/src/components/GameScreen.tsx`: 새 prop을 넘긴다.
  - [x] T2.6 — 문서에 버튼과 막음을 적는다
    - `docs/specs/transport-shell.md`: `InventoryPanel.tsx`와 `e2e/textSize.spec.ts`의 요약 줄, §명령 줄과 이전 명령의 버튼의 글 표와 목록(착용하지 않은 소지품에서 센다), §터치 화면의 입력줄 여닫기의 막음 표에서 소지품 패널의 줄.
    - `docs/specs/items-equipment.md`: 착용 명령 절에 버튼과 보내는 명령, 무기에 `쥐어` 버튼을 두지 않는 까닭. 웹 클라이언트의 송신 경로를 적은 줄에 세 버튼을 더한다.
    - `DESIGN.md`: 터치 배치의 소지품 패널에서 막는 버튼의 목록에 `입어`, `무장`, `쥐어`를 더한다.
- **Completion Criteria**:
  - [x] T2.1, T2.2, T2.3에서 회귀 시험이라고 밝힌 것을 뺀 새 시험이 T2.4와 T2.5 전에 실패했다. 메서드나 동사가 없어 타입 검사에서 걸린 것도 시험을 돌려 실패를 확인했다(Story 보고에 적는다).
  - [x] `pnpm --filter client exec vitest run src/transport/wsClient.equip.test.ts src/commandLine/commandText.test.ts src/useGameActions.test.ts src/components/InventoryPanel.test.tsx src/components/InventoryPanel.use.test.tsx src/components/InventoryPanel.remove.test.tsx src/components/InventoryPanel.equip.test.tsx src/components/InventoryPanel.tapGuard.test.tsx src/App.equipItem.test.tsx src/App.selfPanelTapGuard.test.tsx`가 종료 코드 0이다.
  - [x] `pnpm --filter client exec playwright test e2e/textSize.spec.ts e2e/selfPanelTapGuard.spec.ts`가 종료 코드 0이다.
  - [x] `git diff HEAD -- packages/client/e2e | grep '^-[^-]'`가 출력 없이 종료 코드 1이다(커밋 전에 본다. 지금 있는 e2e의 줄을 지우거나 고치지 않았다).
  - [x] `pnpm turbo run build type-check lint test --filter=client`가 종료 코드 0이다.
  - [x] `pnpm knip`과 `pnpm deps:check`가 종료 코드 0이다.
  - [x] 고치거나 더한 `.ts`, `.tsx` 파일마다 `pnpm exec prettier --check <파일>`이 종료 코드 0이다.
  - [x] `grep -n 'wearflag가 없어 버튼으로 두지 않는다' packages/client/src/components/InventoryPanel.tsx`가 출력 없이 종료 코드 1이다.
  - [x] `git diff HEAD -- docs/specs/transport-shell.md docs/specs/items-equipment.md DESIGN.md`에서 세 파일 모두 `입어`, `무장`, `쥐어` 버튼을 적은 줄이 더해졌다(커밋 전에 본다).
  - [x] `git status --porcelain -- packages/shared packages/server`의 출력이 비어 있다.
- **Done**: c168a53697170a4b9ca40d2fb2c3b9910bd38a7d
- **Commit**: `feat(client): 소지품 패널에 입어, 무장, 쥐어 버튼을 둔다`
  ```
  휴대폰에서도 장비를 쓰려면 입력줄을 열어 이름과 명령을 쳐야 했다.
  소지품 행마다 그 물건을 착용하는 버튼 하나를 두고 id로 보낸다.
  터치 배치에서 입은 자리로 온 다른 물건의 누름은 다른 버튼처럼 막는다.
  ```

### [ ] Story 3: 추천 줄과 안내의 글
- **Type**: tdd
- **Goal**: 추천 줄에서 소지품을 고르면 착용 동작이 보이고, 안내 `item`의 터치 글이 패널의 버튼을 알린다.
- **Tasks**:
  - [ ] T3.1 — 추천의 차례 시험을 쓰고 실패를 확인한다
    - `packages/client/src/commandLine/suggestionTargets.test.ts`: 종류마다 동작이 `봐`, 착용 동사, `버려`이고 글이 `<부름말> <동사>`다. 사용 동사도 있으면 `봐`, `무장`, `마셔`, `버려`다.
    - 이름의 첫 단어가 `모두`인 입을 수 있는 물건에는 `입어`가 없다. 처음부터 통과하는 회귀 시험이다.
    - `suggestions.property.test.ts`는 소지품에 착용 동사를 싣지 않으므로 고치지 않아도 통과한다.
  - [ ] T3.2 — 안내의 터치 글 시험의 기대값을 바꾸고 실패를 확인한다
    - 새 글: `가진 물건은 '메뉴'의 '소지품'에 있습니다. 물건 옆의 '입어'나 '무장'을 누르면 장비를 씁니다`
    - 옛 터치 글을 적은 곳을 `grep -rn '물건 이름 뒤에 옷은' packages/client/src packages/client/e2e docs/specs DESIGN.md`로 모두 찾는다. 첫 문장은 새 글과 같으므로 그것으로 찾지 않는다. 결과가 없으면 병합된 글이 `touch-guidance` 스펙과 다른 것이니 멈추고 알린다.
    - 고칠 것으로 보는 시험: `packages/client/src/components/firstTimeTips.test.ts`, `packages/client/src/App.firstTimeTips.test.tsx`, `packages/client/e2e/firstTimeTips.spec.ts`. `useFirstTimeTips.test.tsx`는 글을 글자로 적었을 때만 고친다.
    - `firstTimeTips.test.ts`에서 터치 글 `item`의 따옴표 안의 말은 버튼의 이름이 `메뉴`, `소지품`, `입어`, `무장`이고 명령은 없다. 터치가 아닌 글의 명령 `입어`, `무장`과 그것을 따라 친 줄의 판정은 그대로 둔다.
  - [ ] T3.3 — 추천에 착용 동사를 넣고 안내의 터치 글을 바꾼다
    - `packages/client/src/commandLine/suggestionTargets.ts`: `carriedVerbs`가 `봐`, 착용 동사, 사용 동사, `버려`의 차례로 준다. Story 2의 `ITEM_EQUIP_VERBS`를 쓴다. 다른 함수는 고치지 않는다.
    - `packages/client/src/components/firstTimeTips.ts`: `item`의 `touchText`만 바꾼다. `text`는 그대로 둔다.
  - [ ] T3.4 — 문서의 추천 표와 안내의 글을 맞춘다
    - `docs/specs/transport-shell.md` §추천의 대상과 동작 표에서 소지품의 줄, §처음 생긴 일의 안내의 터치 글.
    - T3.2에서 찾은 문서에 옛 터치 글이 더 있으면 함께 고친다.
- **Completion Criteria**:
  - [ ] T3.1의 차례 시험과 T3.2의 새 글이 T3.3 전에 실패했다(Story 보고에 적는다).
  - [ ] `pnpm --filter client exec vitest run src/commandLine/suggestionTargets.test.ts src/commandLine/suggestions.test.ts src/commandLine/suggestions.property.test.ts src/components/firstTimeTips.test.ts src/components/useFirstTimeTips.test.tsx src/App.firstTimeTips.test.tsx`가 종료 코드 0이다.
  - [ ] `pnpm --filter client exec playwright test e2e/firstTimeTips.spec.ts e2e/suggestionBar.spec.ts e2e/suggestionCues.spec.ts`가 종료 코드 0이다. 320px 폭의 `더 크게`에서 새 글이 가로로 넘치지 않는 것을 포함한다.
  - [ ] `pnpm turbo run build type-check lint test --filter=client`가 종료 코드 0이다.
  - [ ] `pnpm knip`과 `pnpm deps:check`가 종료 코드 0이다.
  - [ ] 고친 `.ts`, `.tsx` 파일마다 `pnpm exec prettier --check <파일>`이 종료 코드 0이다.
  - [ ] `grep -l "물건 옆의 '입어'나 '무장'을 누르면" packages/client/src/components/firstTimeTips.ts docs/specs/transport-shell.md`가 두 파일을 모두 보인다.
  - [ ] `grep -rn '물건 이름 뒤에 옷은' packages/client/src packages/client/e2e docs/specs DESIGN.md`가 출력 없이 종료 코드 1이다.
  - [ ] `git diff HEAD -- packages/client/src/components/firstTimeTips.ts`에서 바뀐 글이 `item`의 `touchText` 하나다(커밋 전에 본다).
  - [ ] `git status --porcelain -- packages/shared packages/server`의 출력이 비어 있다.
- **Commit**: `feat(client): 추천 줄과 도움 줄이 장비 버튼을 알린다`
  ```
  추천 줄에서 소지품을 고르면 입고 무장하고 쥐는 동작을 함께 보인다.
  터치 화면의 물건 안내는 명령을 치는 대신 소지품 패널의 버튼을 알린다.
  ```

## Risks

- **프로토콜 번호**: 병합 전에 develop의 번호가 97 이상이 되면 develop + 1로 다시 매긴다. `version.ts`의 값과 주석, `version.test.ts`, `index.test.ts`, `transport-protocol.md`, `protocol-history.md`, `protocol-events.md`의 v97을 함께 고친다.
- **쥐기 판정의 차례**: 스펙은 늘 거부되는 물건의 판정을 `holdGate`와 같은 함수로 쓰라고 한다. 원본은 주사위 합을 쥔 칸보다 나중에 보므로 한 번에 판정하면 거부 코드가 바뀐다. 그래서 술어를 둘로 나누고 T1.3의 시험으로 차례를 지킨다.
- **좁은 행**: 320px의 `더 크게`에서 버튼 셋이 드는지는 CSS를 읽어 짐작한 것이고 재어 보지 않았다. T2.3이 버튼을 둔 뒤에도 실패하면 단언이나 스펙의 버튼을 줄이지 말고 멈추고 알린다.
- **안내의 시험**: `touch-guidance`의 코드는 아직 없어 그 스펙과 계획을 보고 적었다. 시험의 나눔이 계획과 다르면 병합된 모양에 맞춘다.
- **실기기**: 휴대폰의 행에서 버튼 둘이나 셋이 누르기 좁은지는 스펙의 Open Questions에 남아 있고 이 계획이 답하지 않는다.
