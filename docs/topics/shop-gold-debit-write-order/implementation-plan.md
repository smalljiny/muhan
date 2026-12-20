# Implementation Plan: shop-gold-debit-write-order

## Overview
사·몬스터 상점 구입(`applyBuy`)과 수리 성공(`applyRepair`)은 지금 금화가 빠지는 쪽인 캐릭터 문서를 일반 `markCharacterDirty`로 마킹한다. 일반 seam은 이미 대기 중인 키의 첫 자리를 유지하므로, 이동·health-pulse·전투 통지·같은 명령의 은신 해제가 캐릭터 키를 먼저 남겨 두면 실제 write 시도 순서가 `캐릭터(금화 차감) → 물건`이 된다. 두 write 사이에서 중단되면 금화만 빠지고 물건은 없다. 이 계획은 세 Story로 고친다. (1) 캐릭터 전체 문서 스냅샷을 꼬리 이동으로 마킹하는 seam `markCharacterDirtyRelocating`을 `createMarkCharacterDirty(markDirtyRelocating, now)`로 만들어 아이템 명령 묶음과 상점·몬스터 상점 deps까지 넘긴다. `liveWorldWiring.ts`에는 줄을 더하지 않는다. (2) `applyBuy`·`applyRepair`의 금화 차감 마킹을 이 seam으로 바꾸고, 실제 `DirtyTracker`로 시도 순서가 `물건 → 캐릭터`임을 고정하는 회귀 테스트를 더한다. (3) `docs/specs/shop-commands.md`와 `docs/specs/save-policy.md`에 바뀐 순서와 보장 범위, 잔여 위험을 적는다. 저장 엔진 동작, 저장 스키마, 프로토콜(`PROTOCOL_VERSION` 36), 은행 경로는 바꾸지 않는다.

## Spec Reference
> Based on: `docs/topics/shop-gold-debit-write-order/spec.md`

## Story List

### [x] Story 1: 캐릭터 꼬리 이동 마킹 seam을 아이템 명령·상점 deps에 조립
- **Type**: tdd
- **Goal**: `markCharacterDirtyRelocating`(타입 `MarkCharacterDirty`)을 `assembleItemCommandDeps`에서 만들어 `ItemCommandDeps`·`ShopItemDeps`를 거쳐 상점·몬스터 상점 deps로 참조 그대로 넘긴다. 이 Story에서는 아직 아무 핸들러도 이 seam을 부르지 않는다.
- **Tasks**:
  - [x] T1.1 — Add failing tests for markCharacterDirtyRelocating assembly and pass-through
    - `packages/server/src/ws/itemCommandDeps.test.ts`: `assembleItemCommandDeps(bundle, parts).markCharacterDirtyRelocating(id, character)`가 `bundle.markDirtyRelocating`을 `('characters', id, snapshot)`로 1회 부르는지 확인한다. `bundle.markDirty`는 부르지 않는다. snapshot에 `status`가 없고 `lastSeenTick === bundle.now()`이며, snapshot이 라이브 `character`와 다른 참조인지도 본다. `Object.keys(...).sort()` 기대 목록에 `'markCharacterDirtyRelocating'`을 더한다.
    - 같은 파일의 wiring 기반 케이스(`wiring.itemDeps`): `markCharacterDirtyRelocating`이 `wiring.markCharacterDirty`와 **다른** 참조이고, 호출하면 꼬리 이동 seam으로 characters 키를 마킹하는지 확인한다(`markObjectDirtyRelocating` 케이스와 같은 방식).
    - `packages/server/src/ws/shopDeps.test.ts`·`merchantDeps.test.ts`: `deps.markCharacterDirtyRelocating`이 `wiring.itemDeps.markCharacterDirtyRelocating`과 같은 참조(`toBe`)인지 확인하고 키 목록 기대값에 이 필드를 더한다.
    - `packages/server/src/ws/commandRegistryDeps.test.ts`: `deps.shop.markCharacterDirtyRelocating`·`deps.merchant.markCharacterDirtyRelocating`이 `wiring.itemDeps.markCharacterDirtyRelocating`과 같은 참조인지 확인한다.
  - [x] T1.2 — Assemble markCharacterDirtyRelocating in assembleItemCommandDeps
    - `packages/server/src/ws/itemCommandDeps.ts`: `ItemCommandDeps`에 `readonly markCharacterDirtyRelocating: MarkCharacterDirty`를 더하고, `assembleItemCommandDeps`가 `createMarkCharacterDirty(bundle.markDirtyRelocating, bundle.now)`로 인스턴스 1개를 만든다. 스냅샷 복사 로직을 새로 두지 않는다.
    - 헤더 주석의 seam 선택 원칙에 "금화가 빠지는 캐릭터(상점 사·수리)는 `markCharacterDirtyRelocating`"을 한 줄 더한다.
    - `packages/server/src/ws/liveWorldWiring.ts`는 고치지 않는다. 이 파일은 이미 `bundle`을 `assembleItemCommandDeps`에 넘기고 있다.
  - [x] T1.3 — Pass markCharacterDirtyRelocating through ShopItemDeps to shop and merchant deps
    - `packages/server/src/ws/shopDeps.ts`: `ShopItemDeps`에 `readonly markCharacterDirtyRelocating: MarkCharacterDirty`를 더하고, `assembleShopDeps`가 `itemDeps.markCharacterDirtyRelocating`을 참조 그대로 싣는다. 헤더 주석의 영속 seam 목록도 고친다.
    - `packages/server/src/ws/merchantDeps.ts`: `assembleMerchantDeps`가 같은 필드를 참조 그대로 싣는다.
  - [x] T1.4 — Update test fixtures that build ItemCommandDeps or ShopItemDeps
    - `packages/server/src/ws/handlers/itemUse.testutil.ts`: `ItemUseMark` 종류에 `'characterRelocating'`을 더한다. 호출하면 `marks`에 `['characterRelocating', id]`를 넣는 `markCharacterDirtyRelocating` mock을 만들어 harness에 노출하고, `itemCommandDepsOf`에 싣는다.
    - `packages/server/src/ws/handlers/shopCommand.testutil.ts`·`merchantCommand.testutil.ts`: `shopDeps`·`merchantDeps` 리터럴에 `markCharacterDirtyRelocating: h.markCharacterDirtyRelocating`을 더한다.
    - `packages/server/src/ws/handlers/itemHandler.testutil.ts`, `packages/server/src/ws/itemCommandMarkOrder.test.ts`를 비롯해 `ItemCommandDeps`·`ShopItemDeps`를 리터럴로 만드는 나머지 픽스처는 type-check가 알려 주는 대로 같은 필드를 더한다. 기존 기대 순서는 바꾸지 않는다.
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/ws/itemCommandDeps.test.ts src/ws/shopDeps.test.ts src/ws/merchantDeps.test.ts src/ws/commandRegistryDeps.test.ts`가 통과한다. T1.1에서 더한 케이스는 T1.2·T1.3 전에 실패했다(RED 확인).
  - [x] `markCharacterDirtyRelocating`이 `bundle.markDirtyRelocating`으로 `characters` 키를 마킹하고, snapshot에 `status`가 없으며 `lastSeenTick`이 `bundle.now()`임을 테스트가 단언한다.
  - [x] `wiring.itemDeps.markCharacterDirtyRelocating`·`deps.shop.markCharacterDirtyRelocating`·`deps.merchant.markCharacterDirtyRelocating`이 같은 참조임을 테스트가 단언한다(같은 인스턴스 공유 #3).
  - [x] 기존 상점·몬스터 상점·아이템 명령 테스트가 기대값을 바꾸지 않고 통과한다. `pnpm --filter server test`가 통과한다.
  - [x] `pnpm --filter server type-check`와 `pnpm --filter server lint`가 통과한다.
  - [x] `grep -rn 'markCharacterDirtyRelocating' packages/server/src --include='*.ts' --exclude='*.test.ts' --exclude='*.testutil.ts'`가 `itemCommandDeps.ts`·`shopDeps.ts`·`merchantDeps.ts`에서만 매치하고 `handlers/shopTrade.ts`에서는 매치하지 않는다(소비는 Story 2에서 한다).
  - [x] `wc -l < packages/server/src/ws/liveWorldWiring.ts`가 797 이하다(줄 수가 늘지 않는다).
  - [x] `git diff --name-only -- legacy/muhan packages/port data/world packages/shared`가 빈 출력이다. `git diff --name-only $(git merge-base develop HEAD) -- legacy/muhan packages/port data/world packages/shared`도 빈 출력이다.
  - [x] `PROTOCOL_VERSION`이 바뀌지 않는다. `git diff $(git merge-base develop HEAD) -- packages/shared`가 빈 출력이다.
- **Done**: 5a7a2555aa0d5909e0023da4780a6a9fc4cf3839
- **Commit**: `feat(server): 캐릭터 꼬리 이동 마킹 seam을 아이템·상점 deps에 더한다`
  ```
  createMarkCharacterDirty에 꼬리 이동 원시 seam과 같은 now를 넣어 만든
  markCharacterDirtyRelocating을 아이템 명령 묶음에서 조립하고, 상점·몬스터
  상점 deps에 참조 그대로 넘긴다. liveWorldWiring.ts는 줄이 늘지 않는다.
  ```

### [x] Story 2: 사·수리 성공의 금화 차감을 꼬리 이동으로 마킹하고 순서 회귀 테스트 고정
- **Type**: tdd
- **Goal**: `applyBuy`·`applyRepair`가 `register` → `markObjectDirty` → `markCharacterDirtyRelocating` 순서로 마킹해, 캐릭터 키가 먼저 대기 중이어도 실제 `DirtyTracker` checkout 순서가 `[objects, characters]`가 되게 한다.
- **Tasks**:
  - [x] T2.1 — Add failing shopTrade unit tests for relocating gold debit mark
    - `packages/server/src/ws/handlers/shopTrade.test.ts`: `Call` 종류와 `fakeDeps`에 `markCharacterDirtyRelocating`을 더한다. `applyBuy`·`applyRepair`의 기대 순서를 `['register', 'markObjectDirty', 'markCharacterDirtyRelocating']`로 바꾸고 `markCharacterDirty`가 불리지 않음을 단언한다.
    - `applySell`(`['register', 'markCharacterDirty', 'markObjectDeleted']`)과 `applyRepairBroken`(`markCharacterDirty`·`markCharacterDirtyRelocating` 둘 다 호출 없음)이 그대로인지 단언한다.
  - [x] T2.2 — Add failing shop and merchant command mark assertions
    - `packages/server/src/ws/handlers/shopCommand.buy.test.ts`의 성공 케이스 기대 marks를 `[['objectDirty', NEW_OBJECT_ID], ['characterRelocating', actor.characterId]]`로 바꾼다.
    - `shopCommand.repair.test.ts`의 수리 성공 기대 marks와 `merchantCommand.buy.test.ts`의 "markObjectDirty(새 문서) → …" 케이스도 같은 방식으로 바꾼다. 테스트 이름도 새 seam 이름으로 고친다.
    - 은신 해제가 남기는 `['character', id]`를 걸러 내는 기존 필터(`kind !== 'character'`)를 쓰는 거부 케이스는 바꾸지 않는다. 거부 케이스에서는 `characterRelocating`이 없어야 한다.
  - [x] T2.3 — Switch applyBuy and applyRepair to markCharacterDirtyRelocating
    - `packages/server/src/ws/handlers/shopTrade.ts`: `ShopTradeDeps`의 Pick에 `'markCharacterDirtyRelocating'`을 더한다. `applyBuy`의 `deps.markCharacterDirty(characterId, character)`와 `applyRepair`의 `deps.markCharacterDirty(character._id, character)`를 `deps.markCharacterDirtyRelocating(...)`으로 바꾼다. `applyRepair`의 deps Pick도 `'markCharacterDirty'`를 `'markCharacterDirtyRelocating'`으로 바꾼다.
    - `applySell`·`applyRepairBroken`은 바꾸지 않는다.
    - 파일 헤더의 등록·마킹 표(사·수리 성공 행)와 "더하는 쪽 먼저" 문단을 고친다. 꼬리 이동이 툼스톤과 사·수리의 금화 차감에 적용된다는 것, 보장은 tracker 대기 단계와 명령 하나 단위라는 것을 적는다.
  - [x] T2.4 — Add DirtyTracker-backed shop mark order regression test
    - 새 파일 `packages/server/src/ws/handlers/shopMarkOrder.test.ts`(선례 `ws/itemCommandMarkOrder.test.ts`). 실제 `DirtyTracker`를 쓰고 seam은 wiring과 같은 구성으로 만든다. `markCharacterDirty` = `createMarkCharacterDirty(tracker.markDirty 래퍼)`, `markCharacterDirtyRelocating` = `createMarkCharacterDirty(tracker.markDirtyRelocating 래퍼)`, `markObjectDirty` = `createMarkObjectDirty(markDirty)`, `markObjectDeleted` = `createMarkObjectDeleted(markDirtyRelocating)`. 이 seam들로 `setupShop`·`setupMerchant` harness의 deps를 덮어쓰고 handler를 만든다. 은신 해제 헬퍼가 같은 tracker에 마킹하도록 `h.markCharacterDirty.mockImplementation`도 tracker 기반 seam으로 바꾼다. 파일 상단에 harness가 요구하는 `../../character/flags.js` 부분 mock을 선언한다.
    - 케이스 (a) 사: 캐릭터 키를 tracker에 먼저 마킹한 뒤 사 → `checkout()` 순서가 `[upsert:<새 문서>, characters:<id>]`다.
    - 케이스 (b) 숨은 캐릭터 사(`hidden: true`, 미리 마킹 없음): 같은 명령의 은신 해제가 캐릭터를 먼저 마킹해도 순서가 `[upsert:<새 문서>, characters:<id>]`다.
    - 케이스 (c) 몬스터 상점 구입: 캐릭터 키를 먼저 마킹한 뒤 구입 → `[upsert:<새 문서>, characters:<id>]`다.
    - 케이스 (d) 수리 성공: 캐릭터 키를 먼저 마킹한 뒤 수리 → `[upsert:<수리한 물건>, characters:<id>]`다.
    - 케이스 (e) 보장 경계, 같은 flush의 팔아(X) → 사(Y): 순서가 `[delete:X, upsert:Y, characters:<id>]`다(스펙 잔여 위험). 이 경우를 고치지 않는다는 점을 주석으로 남긴다.
    - (a)~(d)에서는 checkout된 characters snapshot의 `gold`가 차감 뒤 값인지도 단언한다.
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/ws/handlers/shopTrade.test.ts src/ws/handlers/shopMarkOrder.test.ts src/ws/handlers/shopCommand.buy.test.ts src/ws/handlers/shopCommand.repair.test.ts src/ws/handlers/shopCommand.sell.test.ts src/ws/handlers/merchantCommand.buy.test.ts`가 통과한다. T2.1·T2.2·T2.4의 사·구입·수리 기대는 T2.3 전에 실패했다(RED 확인).
  - [x] `shopMarkOrder.test.ts`가 (a) 사, (b) 숨은 캐릭터 사, (c) 몬스터 구입, (d) 수리 성공에서 checkout 순서 `[objects, characters]`를 단언하고, (e) 팔아 → 사에서 `[delete:X, upsert:Y, characters]`를 단언한다.
  - [x] `applySell`이 `markCharacterDirty` → `markObjectDeleted` 순서를 유지하고 `applyRepairBroken`이 캐릭터를 마킹하지 않음을 `shopTrade.test.ts`가 단언한다(팔아·수리 파손 보존).
  - [x] `grep -n 'markCharacterDirty(' packages/server/src/ws/handlers/shopTrade.ts`가 `applySell` 안의 호출 1줄에만 매치한다. `grep -c 'markCharacterDirtyRelocating(' packages/server/src/ws/handlers/shopTrade.ts`가 `2`를 출력한다.
  - [x] `pnpm --filter server test`, `pnpm --filter server type-check`, `pnpm --filter server lint`가 통과한다.
  - [x] `git diff --name-only $(git merge-base develop HEAD) -- packages/server/src/save`가 빈 출력이다(`SaveEngine`·`DirtyTracker`·`AsyncWriteQueue` 무변경).
  - [x] `wc -l < packages/server/src/ws/liveWorldWiring.ts`가 797 이하다.
  - [x] `git diff --name-only -- legacy/muhan packages/port data/world packages/shared`가 빈 출력이다. `git diff --name-only $(git merge-base develop HEAD) -- legacy/muhan packages/port data/world packages/shared`도 빈 출력이다(`PROTOCOL_VERSION` 36 그대로).
- **Done**: cf794e1ec0301e62ecffe3cfb4d14dc67d76d709
- **Commit**: `fix(server): 상점 사·수리에서 금화 차감 write를 물건 write 뒤로 보낸다`
  ```
  applyBuy·applyRepair가 금화가 빠지는 캐릭터 문서를 꼬리 이동 seam으로
  마킹한다. 이동·health-pulse·은신 해제가 캐릭터 키를 먼저 남겨도 같은
  명령 안의 시도 순서는 물건 → 캐릭터다. 몬스터 상점 구입도 applyBuy를
  공유해 함께 고쳐진다. 팔아·수리 파손은 그대로다.
  ```

### [ ] Story 3: 상점·저장 정책 스펙에 금화 차감 순서와 보장 범위 반영
- **Type**: config
- **Goal**: `docs/specs/shop-commands.md`와 `docs/specs/save-policy.md`가 구현된 마킹 순서, 보장 범위, 잔여 위험을 설명하게 한다.
- **Tasks**:
  - [ ] T3.1 — Update shop-commands.md mark table and known-risk items
    - `docs/specs/shop-commands.md` 영속 절(≈116–122행): 사·수리 성공 행을 `markObjectDirty` → `markCharacterDirtyRelocating`(꼬리 이동)으로 고치고, 쓰는 seam 목록에 `markCharacterDirtyRelocating`을 더한다. 팔아 행은 그대로 둔다.
    - 몬스터 상점 구입 절(≈225행): 마킹 순서를 같게 고치고 "기록 순서를 보장하지 않는다"는 문장을 보장 범위 문장으로 바꾼다.
    - 제약사항의 "금화·물건 기록 순서 미보장(≈250행)"과 "몬스터 상점: 금화·물건 기록 순서 미보장(≈264행)"을 보장 범위와 남은 위험으로 바꾼다. 보장 범위는 tracker 대기 단계에서 명령 하나 안의 순서다. 남은 위험은 같은 flush의 팔아 → 사, 큐 단계 적체, 재시도 소진, 두 write 사이 중단의 복제다. 후속 목록(≈275행)에서 #278 항목을 정리한다.
  - [ ] T3.2 — Add shop rows and guarantee scope to save-policy.md D8
    - `docs/specs/save-policy.md` #224 D8 절(≈190–206행): 마킹 seam 설명에 `markCharacterDirtyRelocating`(아이템 명령 묶음 조립, 상점·몬스터 상점이 받음)을 더한다. "빠지는 쪽" 목록에 "상점 사·수리 성공의 금화 차감 캐릭터"를 더한다. "더하는 쪽" 목록에는 팔아·제물의 금화 가산이 일반 seam이라는 점을 남긴다.
    - 같은 절의 `| 명령 | 마킹 순서 |` 표(≈208–221행)에도 상점 사·팔아·수리 행을 더한다.
    - "같은 flush의 여러 명령" 잔여 위험 목록에 팔아(X) → 사(Y)의 `X 툼스톤 → Y → 캐릭터` 항목을 더한다. 고치기 전 순서와 비교해 잃는 것만 바뀐다는 점도 적는다. 큐 단계 적체 위험은 기존 후속 과제(쓰기 간 의존 순서)에 묶어 적는다. 회귀 테스트 경로 `ws/handlers/shopMarkOrder.test.ts`를 언급한다.
- **Completion Criteria**:
  - [ ] `grep -n 'markCharacterDirtyRelocating' docs/specs/shop-commands.md docs/specs/save-policy.md`가 두 파일 모두에서 매치한다.
  - [ ] `grep -n '기록 순서 미보장' docs/specs/shop-commands.md`가 exit 1이고 출력이 없다.
  - [ ] `grep -n 'shopMarkOrder' docs/specs/save-policy.md`가 1건 이상 매치한다.
  - [ ] `docs/specs/save-policy.md` D8 절에 팔아 → 사 잔여 위험 항목과 큐 단계 위험 항목이 있다(읽어서 확인).
  - [ ] 커밋 전 작업 트리 기준 `git diff --name-only -- . ':(exclude)docs/topics'`가 `docs/specs/shop-commands.md`와 `docs/specs/save-policy.md`만 출력한다(코드 무변경).
  - [ ] `wc -l < packages/server/src/ws/liveWorldWiring.ts`가 797 이하다.
  - [ ] `git diff --name-only -- legacy/muhan packages/port data/world packages/shared`가 빈 출력이다. `git diff --name-only $(git merge-base develop HEAD) -- legacy/muhan packages/port data/world packages/shared`도 빈 출력이다.
- **Commit**: `docs(specs): 상점 금화 차감 기록 순서와 보장 범위를 반영한다`
