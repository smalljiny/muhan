# Implementation Plan: shop-item-kinds

## Overview

상점의 `품목` 표에서 이름과 값 사이에 상품의 종류(`검`, `방어구`, `약` 등)를 보인다. `shop:list`의 상품에 필수 필드 `kind`를 더하고(프로토콜 102 → 103), 서버가 `감정`과 같은 표로 그 값을 정하며, 표가 `감정`과 같은 말로 그린다.

Story는 셋이고 1 → 2 → 3 순서로 한다. 필수 필드를 shared에만 더하면 서버 생산자와 클라이언트 픽스처가 깨지므로 셋을 Story 1에서 함께 고친다. 그래서 각 Story의 커밋만으로 build, type-check, test가 통과한다.

## Spec Reference

> Based on: `docs/topics/shop-item-kinds/spec.md`

| 스펙 | Story |
|---|---|
| §3.1 와이어, §3.2 서버 | 1 |
| §3.3 화면 | 2 |
| §3.4 시험 | shared·서버 단위·서버 통합은 1, 화면 단위·가짜 서버 e2e는 2 |
| §3.5 문서 | 3 |

공통 규칙:

- **시작 조건**: `self-name-title`이 develop에 병합돼 `PROTOCOL_VERSION`이 102인 뒤에 시작한다. 그 토픽이 고치는 파일은 행 번호 대신 문구로 가리킨다. 병합 직전 develop이 102가 아니면 develop + 1로 다시 매기고, 이 계획의 103도 그 값으로 읽는다.
- **새 시험은 먼저 실패를 확인한다.** 구현을 고치기 전의 코드에서 실행해, 새 단언이 걸려 실패하는 것을 본 뒤 구현한다. 고치기 전에도 통과하는 보존용 단언은 그렇다고 적는다.
- **Vitest는 없는 경로가 섞여도 exit 0일 수 있다.** 완료 기준에 적은 시험 파일 수(`Test Files`)도 확인한다.
- **shared를 고치면 먼저 빌드한다.** server와 client의 시험은 `packages/shared/dist`를 읽는다. `pnpm --filter … exec vitest`나 `playwright`를 바로 돌리기 전에 `pnpm --filter shared build`를 돌린다. 빌드가 낡으면 코드와 상관없는 실패가 난다.
- **prettier는 그 Story에서 고친 `packages/` 아래의 파일에만 돌린다.** `docs/`와 `DESIGN.md`는 넣지 않는다.
- **로컬에서 돌리지 않는 e2e**: dev DB를 초기화하는 `layout`, `attack`, `exploration`, `family`, `itemUse`, `suggestions`, `talkPartner`, `channelFilter`, `characterSelect`, `clientBundle`, `commandLog`, `leakCheck`, `transport`는 CI에 맡긴다. 이 파일들에는 `품목`, `상점`, `shop:list`, `상품들`이 나오지 않아 고칠 것이 없다.
- **실기기 확인은 할 수 없다.** 폭 320px은 Playwright의 화면 크기로 확인한다.

## Story List

### [x] Story 1: 품목의 상품에 종류를 싣는다

- **Type**: tdd
- **Goal**: `shop:list`의 상품이 필수 필드 `kind`를 싣고, 서버가 창고 물건의 type으로 그 값을 채운다. 화면은 아직 바뀌지 않는다.
- **Tasks**:
  - [x] T1.1 — shared 스키마와 프로토콜 번호의 실패하는 시험을 쓴다
    - `packages/shared/src/protocol/shopEvents.test.ts`의 `shop:list` 묶음: 열두 값(`sharp`, `thrust`, `blunt`, `pole`, `missile`, `armor`, `potion`, `scroll`, `wand`, `container`, `key`, `light`)과 `null`을 받는다. `kind`가 없거나 `weapon`, `misc`, `none`, `''`, 모르는 값이면 거부한다.
    - 기존 상품 리터럴에는 `kind: null`을 더한다. 빈 이름, 음수, 소수, 여분 필드의 거부 사례도 그렇게 해, `kind`가 없어서 거부되는 일이 없게 한다. 머리 주석의 "이름과 사는 값"에 종류를 더한다.
    - `packages/shared/src/protocol/version.test.ts`(시험 이름 포함)와 `packages/shared/src/protocol/index.test.ts`의 기대 번호를 103으로 바꾼다.
  - [x] T1.2 — shopListEventSchema에 kind를 더하고 번호를 103으로 올린다
    - `packages/shared/src/protocol/shopEvents.ts`: 상품에 `kind: z.enum([...열두 값]).nullable()`. 값은 `appraiseEvents.ts`의 `weaponClass`와 `category`에서 `weapon`, `misc`, `none`을 뺀 것이다. 머리 주석의 `품목 → shop:list` 줄과 스키마 위의 주석에 종류와 `null`의 뜻을 적는다.
    - `packages/shared/src/protocol/version.ts`: 상수를 103으로 올리고 이력 주석에 `103 — shop-item-kinds` 항목을 더한다.
  - [x] T1.3 — 서버의 종류 판정과 품목의 실패하는 시험을 쓴다
    - 새 파일 `packages/server/src/info/appraise.itemKind.test.ts`: type 0~14와 `-1`, `15`, `100`마다 기대값을 스펙 §3.1의 표대로 적는다. 같은 type의 물건을 `judgeAppraise`에 넣은 결과와도 견준다(`weaponClass`가 있으면 그것, `category`가 `misc`나 `none`이면 `null`, 나머지는 `category`).
    - `packages/server/src/ws/handlers/shopCommand.list.test.ts`의 첫 품목 시험: 장검은 `type: THRUST`를 주어 `thrust`, 방패는 `stockItem`의 기본 type 5라 `armor`다. `MISC` 물건 하나를 더해 `null`을 본다. 순서와 값의 기대는 그대로 둔다.
    - `packages/server/src/ws/shopLiveWorld.integration.test.ts`: `단검`은 `rawItem`의 기본 type `MISC`라 기대값에 `kind: null`을 더한다. type은 바꾸지 않는다(무기로 바꾸면 내구도 0이라 뒤의 `팔아`가 거부된다).
  - [x] T1.4 — 실 소켓으로 품목의 종류를 보는 통합 시험을 쓴다
    - 기존 `shopLiveWorld.integration.test.ts`는 소켓 없이 도므로 새 파일 `packages/server/src/ws/shopListLiveWorld.integration.test.ts`를 둔다. `incinerateLiveWorld.integration.test.ts`처럼 `mongoSocketHarness.testutil.ts`를 쓴다.
    - 방은 `RSHOPP` 상점과 번호 + 1의 창고 둘이다. 창고에는 `makeItem`으로 무기(`MISSILE`), 약(`POTION`), 잡화(`MISC`)를 둔다.
    - `품목`의 프레임이 `missile`, `potion`, `null`을 방 순서대로 싣는지 본다.
    - 도둑(`THIEF`)이 무기와 약을 사서 `감정`하면 `weaponClass: 'missile'`과 `category: 'potion'`이 나와 품목의 `kind`와 같은지 본다.
  - [x] T1.5 — appraise.ts에 종류를 정하는 함수를 두고 runList가 싣는다
    - `packages/server/src/info/appraise.ts`: 순수 함수 `itemKind(type: number)`를 내보낸다. `WEAPON_CLASS_BY_TYPE`과 `CATEGORY_BY_TYPE`을 그대로 읽고 `misc`, `none`, 없는 type은 `null`이다. 반환 타입은 `AppraiseWeaponClass`와 `AppraiseCategory`에서 만들어, 스키마와 어긋나면 `runList`에서 타입 오류가 나게 한다. 머리 주석에 품목도 이 표를 쓴다고 적는다.
    - `packages/server/src/ws/handlers/shopCommand.ts`의 `runList`: `kind: itemKind(item.type)`을 더하고 위의 주석을 고친다.
  - [x] T1.6 — 클라이언트 시험과 픽스처의 상품에 kind를 더한다
    - 모두 `kind: null`로 둔다. 그러면 지금의 접근 이름(`단검 30냥` 등)과 그것으로 줄을 고르는 단언이 Story 2 뒤에도 그대로다. 새 도우미는 만들지 않는다.
    - 공용 픽스처 둘: `packages/client/src/test/optionsTable.testutil.tsx`의 `SHOP`, `packages/client/src/test/serverEventSamples.item.testutil.ts`의 `shop:list`. `SHOP`을 쓰는 `App.mapCovered`, `App.settingsPanel`, `App.spellDrawer`, `App.suggestionCues`, `App.fightButtons`, `App.phoneKeyboard` 등은 따로 고치지 않는다.
    - `packages/client/src`의 시험 넷: `App.logTableRooms.test.tsx`, `App.logTables.test.tsx`, `App.shop.test.tsx`, `App.shopTable.test.tsx`.
    - `packages/client/src/components`의 시험 열: `GameLog.shopTable.test.tsx`, `GameLog.table.test.tsx`, `describeMerchantEvent.test.ts`(마지막의 `shop:list` 하나만), `describeShopEvent.test.ts`, `gameLogRows.newLines.test.ts`, `gameLogRows.olderChat.test.ts`, `gameLogRows.options.test.ts`, `gameLogRows.table.test.ts`, `gameLogRows.tableRooms.test.ts`, `logTable.test.ts`.
    - `packages/client/e2e`의 넷: `logTables.spec.ts`, `textSize.spec.ts`, `regionMap.spec.ts`, `spellDrawer.spec.ts`.
    - `merchant:list`의 상품은 다른 스키마라 고치지 않는다. 빈 `items: []`도 그대로다.
- **Completion Criteria**:
  - [x] T1.1, T1.3, T1.4의 새 단언이 구현 전 코드에서 실패하는 것을 확인했다
  - [x] `pnpm --filter shared exec vitest run src/protocol/shopEvents.test.ts src/protocol/version.test.ts src/protocol/index.test.ts`가 시험 파일 3개를 돌리고 exit 0이다
  - [x] `pnpm --filter server exec vitest run src/info/appraise src/ws/handlers/shopCommand.list.test.ts src/ws/shopLiveWorld.integration.test.ts src/ws/shopListLiveWorld.integration.test.ts`가 시험 파일 6개(`appraise`로 시작하는 것 3개 포함)를 돌리고 exit 0이며 건너뛴 시험이 0건이다
  - [x] `git diff --stat HEAD -- packages/server/src/info/appraise.test.ts packages/server/src/info/appraise.realData.test.ts packages/server/src/ws/handlers/infoCommand.appraise.test.ts`가 커밋 전에 아무것도 내지 않는다(`감정`의 기존 시험을 고치지 않았다)
  - [x] `pnpm --filter client exec vitest run`이 exit 0이다
  - [x] `pnpm --filter client exec playwright test e2e/logTables.spec.ts e2e/textSize.spec.ts e2e/regionMap.spec.ts e2e/spellDrawer.spec.ts --workers=3`이 exit 0이다
  - [x] `grep -rn 'PROTOCOL_VERSION = 103' packages/shared/src --include='version.ts'`가 정확히 한 줄을 낸다
  - [x] `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`, `pnpm knip`이 모두 exit 0이다
  - [x] `pnpm exec prettier --check <이 Story에서 고친 packages 아래 파일>`이 exit 0이다
- **Done**: a4a693d5aa1ef8492b396029cfeb7e3c3c08e189
- **Commit**: `feat(shared): 품목의 상품에 종류를 싣는다`
  ```
  shop:list의 상품에 필수 필드 kind를 더한다. 서버는 감정이 쓰는 표로
  종류를 정하고, 알려 줄 종류가 없으면 null을 싣는다.

  strict 스키마의 필수 필드가 늘어 구버전과 서로 거부하므로 프로토콜
  번호를 103으로 올린다.
  ```

### [x] Story 2: 품목 표의 이름과 값 사이에 종류를 보인다

- **Type**: tdd
- **Goal**: 품목 표의 줄이 이름, 종류, 값의 차례로 보이고, 종류가 없는 줄은 지금과 같게 보인다. 줄을 눌러 사는 동작은 그대로다. Story 1이 먼저 있어야 한다.
- **Tasks**:
  - [x] T2.1 — shopTable의 실패하는 시험을 쓴다
    - `packages/client/src/components/logTable.test.ts`: 열두 값마다 스펙 §3.1의 글을, `null`이면 `kind: null`을 낸다. 줄을 통째로 견주는 기존 단언 둘(제목과 한 줄, 이름이 같은 상품)에 `kind: null`을 더한다.
  - [x] T2.2 — 줄의 차례와 접근 이름, 사는 동작의 시험을 쓴다
    - `packages/client/src/components/GameLog.table.test.tsx`: 종류가 있는 상품의 줄은 `['단검', '검', '300냥']`이고 버튼의 접근 이름은 `단검 검 300냥`이다. 종류가 없는 상품의 줄은 요소가 둘이고 이름이 `보석 12,480냥`이다. 기존 시험의 기대값은 고치지 않는다.
    - `packages/client/src/App.shopTable.test.tsx`: `{ name: '단검', price: 30, kind: 'thrust' }`를 `단검 검 30냥`으로 찾아 누르면 입력줄이 `단검 `이고, `사`를 누르면 `{ type: 'item:shop', action: 'buy', target: '단검' }`이 나간다. 입력줄과 프레임은 보존용 단언이고, 구현 전에는 접근 이름에서 실패한다.
  - [x] T2.3 — 종류의 이름을 한 표로 모아 감정과 품목이 함께 쓴다
    - `packages/client/src/components/describeAppraise.ts`: 열두 값의 이름을 담은 상수 `ITEM_KIND_NAMES`를 내보낸다. 분기 안에 직접 적힌 `방어구`도 여기로 옮긴다. `misc`의 `모르겠음`과 `none`의 빈 글은 `감정`에만 쓰이므로 이 파일 안에 남긴다. `감정`이 내는 글은 바뀌지 않는다.
    - `packages/client/src/components/logTable.ts`: `ShopTableRow`에 `kind: string | null`을 더하고 `shopTable`이 채운다.
  - [x] T2.4 — ProductRow가 종류를 그리고 격자를 세 칸으로 바꾼다
    - `packages/client/src/components/LogTableView.tsx`: 종류가 있을 때만 이름과 값 사이에 `<span className={styles.meta}>`와 공백 하나를 둔다. 빈 요소는 두지 않는다. `span`은 버튼의 바로 아래 자식이라야 흐린 줄, 고른 줄, 다른 방의 색 규칙(`> *`)이 걸린다.
    - `packages/client/src/components/LogTableView.module.css`: `.shop`을 이름, 종류, 값의 세 칸으로 한다(`minmax(calc(3em + 14px), 1fr) auto auto`. 이름의 최소 폭은 `.listing`과 같다). `.price`에 `grid-column: 3`을 주어 종류가 없어도 값이 가운데 칸으로 당겨지지 않게 한다. `.price`는 품목 줄만 쓴다.
    - 1080px 이하에서는 지금의 flex 규칙이 이름 아래에 종류와 값을 왼쪽부터 놓는다. 새 규칙을 더하지 않는다. 두 글이 폭에 다 들지 않으면 값이 다음 줄로 내려간다.
    - 새 색과 토큰을 만들지 않는다.
  - [x] T2.5 — 가짜 서버 e2e로 칸의 맞춤과 넘침을 확인한다
    - 새 파일 `packages/client/e2e/shopKinds.spec.ts`. `serveGame`, `brokenText`, `screenFit.ts`의 `saveTextSize`, `rectOf`, `DESKTOP`을 쓴다.
    - 상품 넷: 띄어쓰기 없는 80자 이름의 `wand`(`주문걸린 물건`)와 값 1,234,567,890, `단검`의 `thrust`와 값 30, 종류가 없는 `보석`과 값 1,234,567,890, 종류가 없는 `돌`과 값 5.
    - 화면 둘(`DESKTOP`, 320×640)과 글자 크기 셋(`normal`, `large`, `larger`)의 여섯 조합에, 세 칸이 가장 좁은 1100×800 `larger`를 더한 일곱 조합을 돈다.
    - 모든 조합: 표의 `brokenText`가 빈 배열이고, 로그와 문서가 가로로 넘치지 않는다. 이름, 종류, 값의 글이 모두 있다.
    - 넓은 화면: 네 줄에서 값 글자의 오른쪽 끝이 같고(오차 1px), 종류가 있는 두 줄에서 종류의 왼쪽 끝이 같다.
    - 320px: 네 줄의 높이가 44px 이상이다. `단검`의 종류와 값은 이름 아래의 같은 줄에 있다. `보석`과 `돌`의 값은 이름과 왼쪽 끝이 같다.
    - 구현한 뒤 `.price`의 `grid-column`을 잠시 빼고 넓은 화면의 오른쪽 끝 단언이 실패하는 것을 확인한 다음 되돌린다.
  - [x] T2.6 — 기존 e2e의 색 시험이 종류도 보게 한다
    - `packages/client/e2e/logTables.spec.ts`: `긴 창`의 `kind`를 `pole`로 바꾼다. `고른 줄과 다른 방의 표는 글자색이 바뀐다`가 줄의 모든 `span`을 보므로 흐린 줄, 고른 줄, 다른 방의 줄에서 종류의 색까지 확인한다. 줄을 고르는 `/^긴 창 /`은 그대로 맞는다.
- **Completion Criteria**:
  - [x] T2.1, T2.2, T2.5의 새 단언이 구현 전 코드에서 실패하는 것을 확인했다
  - [x] `.price`의 `grid-column`을 빼면 넓은 화면의 값의 오른쪽 끝 단언이 실패하는 것을 확인하고 되돌렸다
  - [x] `pnpm --filter client exec vitest run src/components/logTable.test.ts src/components/describeAppraise.test.ts src/components/GameLog.table.test.tsx src/components/GameLog.shopTable.test.tsx src/App.shopTable.test.tsx`가 시험 파일 5개를 돌리고 exit 0이다
  - [x] `git diff --stat HEAD -- packages/client/src/components/describeAppraise.test.ts packages/client/src/commandLine/commandText.ts`가 커밋 전에 아무것도 내지 않는다(`감정`의 글과 부름말을 만드는 함수가 그대로다)
  - [x] `grep -rn '주문걸린 물건' packages/client/src --include='*.ts' --include='*.tsx' --exclude='*.test.*'`가 `describeAppraise.ts`의 한 줄만 낸다(이름의 표가 하나다)
  - [x] `pnpm --filter client exec playwright test e2e/shopKinds.spec.ts --workers=3`이 exit 0이고 일곱 조합이 모두 실행된다
  - [x] `pnpm --filter client exec playwright test e2e/logTables.spec.ts e2e/textSize.spec.ts e2e/peopleTables.spec.ts e2e/regionMap.spec.ts e2e/spellDrawer.spec.ts --workers=3`이 exit 0이다(같은 CSS나 품목 표를 쓰는 기존 화면)
  - [x] `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`, `pnpm knip`이 모두 exit 0이다
  - [x] `pnpm exec prettier --check <이 Story에서 고친 packages 아래 파일>`이 exit 0이다
- **Done**: 0e8cc461fad9026b7884c2844bc82dac86375766
- **Commit**: `feat(client): 품목 표의 이름과 값 사이에 종류를 보인다`
  ```
  감정과 같은 말로 종류를 적는다. 종류가 없는 상품은 그 자리를 비우고
  값의 세로줄은 유지한다. 줄을 눌러 채우는 부름말은 바뀌지 않는다.
  ```

### [ ] Story 3: 기준 문서에 품목 표의 종류를 적는다

- **Type**: config
- **Goal**: `DESIGN.md`와 `docs/specs/`가 `shop:list`의 새 필드와 세 칸의 표를 그대로 적는다. Story 1과 2가 먼저 있어야 한다.
- **Tasks**:
  - [ ] T3.1 — DESIGN.md의 품목 줄에 종류를 적고 차이 표의 줄을 지운다
    - 「로그 안의 표」: 품목 줄은 이름, 종류(14px `--color-text-muted`), 값이고, 1080px 이하에서는 이름 아래에 종류와 값을 둔다. 종류가 없으면 비운다.
    - 「지금 데이터와의 차이」: `상점 표의 종류` 줄을 지운다. `표에서 고르지 않고 친 상품 이름의 사` 줄은 둔다.
  - [ ] T3.2 — transport-shell.md의 표 설명과 결정을 고친다
    - 「로그 안의 표」의 `shop:list` 줄을 `이름, 종류, 값`으로 고치고, 종류가 없을 때, 접근 이름, 좁은 화면의 모양을 적는다.
    - `품목 표의 종류 칸: 두지 않는다(#459)` 결정을, 종류를 `감정`의 말로 두고 `모르겠음`은 적지 않는다는 결정과 근거로 바꾼다.
    - e2e 목록의 `logTables.spec.ts` 뒤에 `shopKinds.spec.ts`를 더한다(목록은 스펙 §3.5에 없다).
  - [ ] T3.3 — shop-commands.md의 이벤트와 표의 설명을 고친다
    - 개요의 품목 줄, 와이어 계약의 `shop:list`와 `kind`의 값과 뜻, 재고 출처의 마지막 문장, 클라이언트 표시의 품목 줄을 고친다.
    - 모듈 표에 `info/appraise.ts`의 `itemKind`와 `components/describeAppraise.ts`의 이름 표를 더한다.
    - Decisions에 종류만 보이는 까닭(스펙 §4)을 더한다. 번호는 그 표의 마지막 다음이다.
  - [ ] T3.4 — protocol-events.md의 shop:list 항목을 고친다
    - 필드 `kind`의 열두 값과 `null`의 뜻을 적는다. `transport-protocol.md`의 규칙대로 와이어 설명에 번호를 붙이지 않는다.
  - [ ] T3.5 — 프로토콜 번호의 이력과 현재 값을 고친다
    - `protocol-history.md`의 맨 위에 `102 → 103` 항목(#459)을 더한다.
    - `transport-protocol.md`의 `PROTOCOL_VERSION = 102`를 103으로 고친다.
  - [ ] T3.6 — item-burn-appraise.md에 품목도 같은 표를 쓴다고 적는다
    - 스펙 §3.5에 없는 문서다. 구성 요소 표의 `info/appraise.ts`와 `describeAppraise.ts` 줄, 그리고 `judgeAppraise`의 type 표를 설명하는 문단에 적는다. `감정`의 와이어와 문구 설명은 바꾸지 않는다.
  - [ ] T3.7 — 낡은 설명이 남지 않았는지 찾아본다
    - 찾아본 나머지 문서는 고칠 것이 없다. `economy.md`, `protocol-commands.md`, `info-commands.md`, `bulletin-boards.md`, `family-guild.md`와 `docs/design/web-client.md`는 품목 표의 칸이나 `shop:list`의 필드를 적지 않는다. `protocol-history.md`의 `31 → 32` 항목은 그때의 기록이라 둔다.
- **Completion Criteria**:
  - [ ] `grep -n '상점 표의 종류' DESIGN.md`가 아무것도 내지 않고 exit 1이다
  - [ ] `grep -rnE '종류 칸: 두지 않는다|서버가 종류를 보내지 않는다' docs/specs --include='*.md'`가 아무것도 내지 않고 exit 1이다
  - [ ] `grep -nF 'items: { name: string, price: number }[]' docs/specs/shop-commands.md`가 아무것도 내지 않고 exit 1이다
  - [ ] `grep -nE "type: 'shop:list'.*kind: " docs/specs/shop-commands.md docs/specs/protocol-events.md`가 파일마다 한 줄씩 정확히 두 줄을 낸다
  - [ ] `grep -nE '^\| .shop:list. .*이름, 종류, 값' docs/specs/transport-shell.md`가 정확히 한 줄을 낸다
  - [ ] `grep -n 'shopKinds.spec.ts' docs/specs/transport-shell.md`가 정확히 한 줄을 낸다
  - [ ] `grep -rn 'PROTOCOL_VERSION = 102' docs/specs --include='*.md'`가 아무것도 내지 않고 exit 1이다
  - [ ] `grep -n 'PROTOCOL_VERSION = 103' docs/specs/transport-protocol.md`가 정확히 한 줄을 낸다
  - [ ] `grep -n '^- 102 → 103' docs/specs/protocol-history.md`가 정확히 한 줄을 낸다
  - [ ] `grep -n '품목' docs/specs/item-burn-appraise.md`가 한 줄 이상을 낸다
  - [ ] `git diff --name-only HEAD`가 커밋 전에 `DESIGN.md`와 `docs/` 아래의 파일만 낸다
- **Commit**: `docs(specs): 품목 표의 종류를 기준 문서에 적는다`
  ```
  shop:list의 kind와 세 칸의 표를 적고, 종류 칸을 두지 않는다던 결정을
  바꾼다. DESIGN.md의 차이 표에서 상점 표의 종류를 지운다.
  ```
