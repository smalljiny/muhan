# Implementation Plan: hidden-item-id-guard

## Overview

방 목록에 없는 숨은 물건(`OHIDDN`)을 `instanceId`로 지목하면 없는 id와 같은 거부를 준다. 바닥 물건을 id로 찾는 세 경로(줍기, 바닥 컨테이너, 물건 숨기기)가 모두 `resolveRoomItemById`를 쓰므로 이 함수의 후보 조건 하나만 바꾼다. 이름 지목은 원본대로 둔다. 같은 모양의 본은 숨은 몬스터를 거르는 `resolveRoomCreatureById`와 그 테스트다.

나눌 단위가 없어(스펙 1.3) Story는 하나다. 새 의존성과 새 모듈은 없다.

## Spec Reference
> Based on: `docs/topics/hidden-item-id-guard/spec.md`

## Story List

### [ ] Story 1: 숨은 물건의 id 지목 차단
- **Type**: tdd
- **Goal**: `OHIDDN` 물건의 `instanceId`를 보내면 `PDINVI` 여부와 관계없이 없는 id와 같은 결과를 받고, 이름 지목과 보이는 물건의 id 지목은 그대로 동작한다.
- **Tasks**:
  - [ ] T1.1 — 리졸버 테스트에 숨은 물건의 id 차단과 보존 사례를 적는다
    - 파일: `packages/server/src/world/roomTargetResolvers.test.ts`. 도우미 `makeItem`, `makeRoom`, `flagsHex`, `NO_FLAGS`를 그대로 쓰고 `OSCENE` import를 더한다.
    - 바꿀 사례: `describe('resolveRoomItemById')`의 "OHIDDN 아이템은 id로 찾힌다(find_obj가 검사하지 않음)"를 `it.each`(PDINVI 없음, PDINVI 있음) "OHIDDN(숨은) 아이템은 id로 찾히지 않고 이름으로는 찾힌다 ($observer)"로 바꾼다. id는 `undefined`, `resolveRoomItem`은 같은 참조를 단정한다.
    - 더할 사례(보존): "같은 이름의 숨은 아이템이 앞에 있어도 보이는 아이템이 id로 찾히고 이름 서수는 숨은 쪽부터 센다". 서수 1은 숨은 물건, 2는 보이는 물건이다.
    - 더할 사례(보존): "장면물(OSCENE)은 id로 찾힌다".
    - `resolveRoomCreatureById` 위의 id 리졸버 설명 주석에 숨은 물건도 거른다고 적는다.
    - `describe('resolveRoomItem')`의 "OHIDDN 아이템은 후보로 남는다(find_obj가 검사하지 않음)"는 고치지 않는다.
  - [ ] T1.2 — 줍기 판정 테스트에 숨은 id와 없는 id의 판정이 같은 사례를 더한다
    - 파일: `packages/server/src/items/get.test.ts`, `describe('resolveGet — instanceId 지목')`. 도우미 `baseInput`, `byId`, `byName`, `makeCoin`을 쓴다.
    - 더할 사례: `it.each`(PDINVI 없음, PDINVI 있음) "숨은(OHIDDN) 금화의 id는 없는 id와 같은 not-found이고 이름으로는 줍는다 ($observer)". 같은 방에서 숨은 id와 `i-gone`의 결과가 둘 다 `{ kind: 'not-found' }`이고, `byName('동전')`은 그 금화를 `money`로 돌려준다.
    - 물건에는 `OHIDDN`만 켠다. `OINVIS`를 함께 켜면 4행의 투명 거부로 고치기 전에도 통과한다.
    - "OHIDDN 금화도 이름으로 줍는다"와 "id로 지목한 %s 금화는 not-takeable"은 고치지 않는다.
  - [ ] T1.3 — 컨테이너 해석 테스트에 숨은 바닥 컨테이너 사례를 더한다
    - 파일: `packages/server/src/items/containerTarget.test.ts`, `describe('resolveContainer — id 지목')`. 도우미 `input`, `BY_NAME`을 쓰고 `OHIDDN` import를 더한다.
    - 더할 사례: `it.each`(PDINVI 없음, PDINVI 있음) "숨은(OHIDDN) 바닥 컨테이너는 containerInstanceId로 찾히지 않고 이름으로는 찾힌다 ($observer)".
    - 컨테이너 flags는 `flagsHex(OCONTN, OHIDDN)`이고 `inventory`는 비운다. 소지품에 같은 이름이 있으면 이름 지목이 바닥까지 가지 않는다.
    - "containerInstanceId는 OINVIS 게이트를 따른다"는 고치지 않는다.
  - [ ] T1.4 — 물건 숨기기 핸들러 테스트를 이름 지목과 id 지목으로 나눈다
    - 파일: `packages/server/src/ws/handlers/hideItem.test.ts`, `describe('world:hideItem — 지목')`. 도우미 `apple`, `hideItem`, `rejected`, `makeHideItemHarness`, `thief`, `SEE_INVISIBLE`을 쓴다.
    - 바꿀 사례: "이미 숨긴 물건도 찾는다"의 두 사례(이름, `instanceId`) 가운데 이름만 남겨 "이미 숨긴 물건도 이름으로는 찾는다"로 바꾼다.
    - 더할 사례: `it.each`(투명 감지 없음, `SEE_INVISIBLE`) "숨긴 물건의 id는 없는 id와 결과와 대기 소모가 같고 표시가 그대로다". 하네스 둘을 따로 만들어 하나에는 숨은 물건의 id, 다른 하나에는 `i-9`를 보낸다. 명령 id는 둘 다 `r1`이다.
    - 단정: 두 응답이 같고 `rejected(NOT_FOUND, 'r1')`이다. 남은 대기가 둘 다 5초다. `stealthRng`와 `sendToRoom`이 불리지 않는다. 숨은 물건의 flags가 `flagsHex(OHIDDN)`이다.
    - 하네스에 `rolls: [100]`을 준다. 비워 두면 고치기 전 코드가 단정이 아니라 "굴림 스크립트 소진" 예외로 실패한다.
    - `hideItem.effects.test.ts`는 모두 이름 지목이라 고치지 않는다. "숨긴 물건에 실패하면 드러나고 모두의 목록에 돌아온다"가 G3을 지킨다.
  - [ ] T1.5 — 라이브 월드 통합 테스트에 숨긴 뒤 id로 줍는 사례를 더한다
    - 파일: `packages/server/src/ws/hideItemLiveWorld.integration.test.ts`. 도우미 `buildWorld`, `run`, `only`를 쓴다.
    - 더할 사례: "숨긴 물건의 id로 줍기를 보내면 없는 id와 같은 거부가 오고 바닥에 남으며, 이름으로는 줍는다".
    - 순서: A가 사과를 숨긴다(`[PASS]`) → `h.clearSent()` → B가 `item:get`을 `i-none`과 `APPLE`로 차례로 보낸다(둘 다 `id: 'r1'`) → B가 이름 `사과`로 줍는다.
    - 단정: 두 거부가 같고 `rule_rejected`, `그런건 여기 없어요.`, `correlationId: 'r1'`이다. 두 거부 뒤 `h.eventsFor(A)`가 비어 있다. 사과가 `h.arena.items`에 남고 `OHIDDN`이 켜져 있다. 이름으로 주운 뒤 바닥에 사과가 없다.
    - 줍는 사람은 숨긴 사람과 다른 B다. 방에는 돌과 경비가 없고 B는 실명이 아니다(`buildWorld` 기본값).
  - [ ] T1.6 — 고치기 전 코드에서 새 id 차단 사례가 단정 실패로 끝나는지 확인한다
    - `packages/shared/dist`가 없는 작업 트리면 `pnpm --filter shared build`를 먼저 돌린다.
    - 완료 기준의 다섯 파일 명령을 돌린다. 실패해야 하는 사례는 T1.1~T1.4의 `it.each` 각 2건과 T1.5의 1건, 모두 9건이다. 예외나 import 오류가 아니라 단정 실패여야 한다.
    - 보존 사례(이름 지목, 장면물, 이름이 같은 숨은 물건 뒤의 보이는 물건)는 이때도 통과한다. 실패 확인으로 세지 않는다.
    - 숨은 id의 거부가 다른 게이트 때문에 나온 것이 아닌지 입력을 확인한다. 돌, 경비, 실명, 대기 중, `ONOTAK`, `OSCENE`, `OINVIS`, 컨테이너 아님에 걸리지 않아야 한다.
  - [ ] T1.7 — resolveRoomItemById의 후보 조건에 OHIDDN이 아님을 더한다
    - 파일: `packages/server/src/world/roomTargetResolvers.ts`. `OHIDDN`을 import하고 `resolveRoomCreatureById`처럼 id 일치, `!F_ISSET(item.flags, OHIDDN)`, `isItemTargetable` 순으로 본다.
    - `isItemTargetable`과 `resolveRoomItem`은 고치지 않는다. 조건을 `isItemTargetable`에 넣으면 이름 지목이 바뀐다.
  - [ ] T1.8 — 사실과 달라진 주석을 고친다
    - `world/roomTargetResolvers.ts`: 머리의 `id 리졸버` 절(추가 게이트가 몬스터에만 있다는 설명, 숨은 물건은 거르지 않는다는 설명), `RoomItemByIdResolver` 타입, `resolveRoomItemById`. 은신한 사람(`PHIDDN`)과 장면물(`OSCENE`)은 id 지목에서도 거르지 않는다고 남긴다.
    - `items/get.ts`: `resolveTarget` 위의 "후보 가시성 게이트는 두 리졸버가 같다".
    - `items/containerTarget.ts`: 머리의 바닥 id 지목 항목 "`resolveRoomItemById`(OINVIS 게이트)".
    - `ws/handlers/hideItem.ts`: `createHideItemHandler` 주석의 단계 3. 이미 숨긴 물건은 이름으로만 찾는다.
    - `get.ts`, `containerTarget.ts`, `hideItem.ts`는 주석만 고친다.
- **Completion Criteria**:
  - [ ] 고치기 전 코드에서 T1.6의 9건이 단정 실패로 끝난 것을 확인했다.
  - [ ] 다섯 파일이 통과한다: `pnpm --filter server exec vitest run src/world/roomTargetResolvers.test.ts src/items/get.test.ts src/items/containerTarget.test.ts src/ws/handlers/hideItem.test.ts src/ws/hideItemLiveWorld.integration.test.ts`
  - [ ] G1과 G2: 숨은 물건의 id가 줍기 판정, 컨테이너 해석, 물건 숨기기에서 없는 id와 같은 결과를 주고, `PDINVI` 관찰자도 같다. 물건 숨기기는 대기 소모가 같고 `OHIDDN`이 그대로다.
  - [ ] G3과 G4: 이름과 서수 지목, 장면물의 id 지목, 보이는 물건의 id 지목을 확인하는 사례가 통과한다.
  - [ ] 고치지 않은 이웃 테스트가 통과한다: `pnpm --filter server exec vitest run src/ws/handlers/hideItem.effects.test.ts src/ws/handlers/get.test.ts src/items/get.object.test.ts src/ws/itemDropContainer.integration.test.ts src/ws/creatureTickLiveWorld.deathDrop.integration.test.ts`
  - [ ] 부르는 쪽 세 파일은 주석만 바뀌었다. 커밋 전에 저장소 루트에서 돌리면 출력 없이 exit 1이다: `git diff HEAD -U0 -- packages/server/src/items/get.ts packages/server/src/items/containerTarget.ts packages/server/src/ws/handlers/hideItem.ts | grep -E '^[+-]' | grep -vE '^(\+\+\+|---)' | grep -vE '^[+-][[:space:]]*(/\*\*|\*|//)'`
  - [ ] 리졸버의 실행 코드는 `OHIDDN` import와 `resolveRoomItemById` 본문만 바뀌었다. 커밋 전에 돌리면 그 줄만 나온다: `git diff HEAD -U0 -- packages/server/src/world/roomTargetResolvers.ts | grep -E '^[+-]' | grep -vE '^(\+\+\+|---)' | grep -vE '^[+-][[:space:]]*(/\*\*|\*|//)'`
  - [ ] 커밋 전 `git status --short -- packages`에 소스 4개(`roomTargetResolvers.ts`, `get.ts`, `containerTarget.ts`, `hideItem.ts`)와 테스트 5개만 나온다.
  - [ ] T1.8에 적은 주석이 id 지목과 이름 지목의 차이를 사실대로 적는다(G5의 주석 부분).
  - [ ] `pnpm build`가 exit 0이다.
  - [ ] `pnpm type-check`가 exit 0이다.
  - [ ] `pnpm lint`가 exit 0이다.
  - [ ] `pnpm test`가 exit 0이다.
  - [ ] `pnpm deps:check`가 exit 0이다.
  - [ ] `pnpm knip`이 exit 0이다.
- **Commit**: `fix(server): 숨은 물건을 id로 지목하지 못하게 한다`
  ```
  월드가 놓아둔 바닥 물건의 id는 방 번호와 순번이라 추측할 수 있다. 순번을
  차례로 보내면 방 목록에 없는 숨은 물건을 줍거나 그 이름을 알 수 있었다.

  id 리졸버가 OHIDDN 물건을 걸러 줍기, 바닥 컨테이너, 물건 숨기기가 없는 id와
  같은 거부를 준다. 투명체를 감지해도 같다. 이름 지목은 원본대로 숨은 물건도
  찾는다.

  관련 이슈: #572
  ```

## 기존 테스트 조사

`packages/server/src`에서 바닥 물건을 id로 지목하는 테스트를 모두 찾았다. 옳게 구현하면 실패하는 것은 앞의 두 줄뿐이다.

| 파일 | 사례 | 처리 |
|---|---|---|
| `world/roomTargetResolvers.test.ts` | "OHIDDN 아이템은 id로 찾힌다(find_obj가 검사하지 않음)" | T1.1에서 바꾼다 |
| `ws/handlers/hideItem.test.ts` | "이미 숨긴 물건도 찾는다"의 `instanceId` 사례 | T1.4에서 뺀다 |
| `items/get.test.ts`, `items/get.object.test.ts`, `items/containerTarget.test.ts`, `ws/handlers/get.test.ts` | id 지목 사례 | 물건이 `OHIDDN`이 아니라 그대로 통과한다 |
| `ws/itemDropContainer.integration.test.ts`, `ws/creatureTickLiveWorld.deathDrop.integration.test.ts` | 바닥 가방, 떨어진 물건의 id 지목 | 물건이 `OHIDDN`이 아니라 그대로 통과한다 |

## 문서 단계 인계

기준 문서는 Story에서 고치지 않는다. 구현 뒤 문서 단계에서 다음을 고친다(스펙 3.4, G5의 문서 부분).

| 문서 | 고칠 곳 |
|---|---|
| `docs/specs/name-matching.md` | "방 아이템 지목"의 `resolveRoomItemById` 문단: 게이트가 이름 경로와 같다는 설명에 `OHIDDN`을 더한다. "id 지목" 절: 추가 게이트가 몬스터에만 있다는 설명과 끝의 "숨은 물건(`OHIDDN`)은 id 지목에서도 거르지 않는다". Decisions 표: 숨은 물건의 id 지목(D1), 이름 지목(D2), 투명체 감지(D3), 장면물(D4), 보이다가 숨은 물건(D5), 거부 문구(D6) |
| `docs/specs/movement-rooms.md` | 물건 숨기기 단계 4의 "이미 숨긴 물건은 늘 찾는다". "드러나는 정보"의 "`instanceId` 지목은 줍기처럼 숨긴 물건도 받는다" |
| `docs/specs/items-equipment.md` | 줍기의 "OHIDDN은 대상 해석이 검사하지 않아" 항목과 "id 지목 경로" 항목. "#224 소지품 id 지목의 OINVIS" 항목 가운데 바닥 id 지목(`containerInstanceId`)의 게이트 |
| `docs/specs/world-view.md` | 표시와 지목의 게이트 표에 `OHIDDN` 행이 없으므로 더한다. 표시는 거름, 이름 지목은 거르지 않음, id 지목은 거름(`PDINVI`와 무관)이다 |

## 함께 진행 중인 작업

`wandering-creature-notices`(#555)는 `world/randomSpawn.ts`, `world/creatureTick.ts`, `world/worldRuntime.ts`, `ws/liveWorldWiring.ts`, `index.ts` 등을 고친다. 이 토픽은 그 파일을 고치지 않는다.
