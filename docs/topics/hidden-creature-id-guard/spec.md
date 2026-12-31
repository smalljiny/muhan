# 숨은 몬스터의 id 지목 차단 Spec

**Status**: Draft
**Date**: 2026-12-31
**Author**: @smalljiny
**Issue**: #564

> **Scope**: 방 목록에 없는 숨은 몬스터(`MHIDDN`)를 `instanceId`로 지목하면 없는 id와 같은 거부를 준다. 서버의 대상 해석만 바꾼다. 프로토콜과 클라이언트는 바꾸지 않는다.

## 1. Overview

### 1.1 Background

방 목록은 숨은 몬스터를 빼고 보낸다. 그런데 몬스터의 id가 `<방 번호>:c<순번>` 형식이라, 조작한 클라이언트가 `c0`, `c1`, …을 차례로 보내면 숨은 몬스터가 찾힌다. 성공 응답에는 그 몬스터의 이름이 실린다.

코드에서 확인한 사실은 다음과 같다.

- `packages/server/src/world/roomTargetResolvers.ts`의 `resolveRoomCreatureById`는 이름 지목과 같은 `isCreatureTargetable`만 적용한다. 이 함수는 `MHIDDN`을 보지 않는다.
- 몬스터를 id로 지목하는 경로는 모두 이 함수를 쓴다.

| 명령 | 부르는 곳 | 찾지 못했을 때 |
|---|---|---|
| 공격 `combat:attack` | `ws/handlers/attack.ts` `resolveAttackTarget` | `rule_rejected`, `그런 것이 여기에 없습니다` |
| 대화 `talk:ask` | `ws/handlers/talk.ts` `resolveTalkTarget` | `rule_rejected`, `TALK_TEXT.notHere` |
| 공격 주문 등 `progress:cast` | `ws/castGates.ts` `resolveCastTarget` | `CAST_TARGET_MESSAGES.notFound` |
| 디버프 주문 `progress:cast` | `ws/debuffCastGates.ts` `resolveCreatureFirst`, `resolvePlayerFirst` | 주문 규칙의 없음 문구 (`notFound(rule)`) |

- 방 목록(`world/roomView.ts`의 `isCreatureHidden`)은 `MHIDDN` 몬스터를 늘 뺀다. 관찰자가 투명체를 감지해도(`PDINVI`) 같다.
- 서버에는 실행 중에 몬스터의 `MHIDDN`을 켜거나 끄는 코드가 없다. 보이던 몬스터가 나중에 숨는 일이 없으므로, 정상 클라이언트가 방 목록에서 받은 id는 숨은 몬스터의 것이 아니다.
- 클라이언트의 `공격`, `대화` 버튼과 주문의 대상은 방 목록의 몬스터에서만 만든다(`RoomPanel.tsx`, `suggestionTargets.ts`).
- 수색(`world/searchTrack.ts`)의 결과는 이름만 싣고 id는 싣지 않는다.
- `data/world/creatures.json`의 템플릿 674개 가운데 20개가 `MHIDDN`이다.

원본에는 id 지목이 없다. 이름 지목(`creature.c:29-60` `find_crt`)에는 은신 검사가 없어 숨은 몬스터도 이름으로는 찾힌다. 다만 이름의 앞부분을 알아야 한다.

### 1.2 Purpose

이름을 모르는 사람이 id를 추측해 숨은 몬스터의 목록을 만들지 못하게 한다. 이름으로 지목하는 원본의 동작은 그대로 둔다.

### 1.3 Coupling Rationale

공격, 대화, 주문이 같은 리졸버를 쓰므로 한 곳을 고치면 함께 막힌다. 나눌 단위가 없다.

## 2. Goals

- **G1**: `MHIDDN` 몬스터의 `instanceId`로 공격, 대화, 몬스터 대상 주문을 하면, 같은 방에 없는 id를 보냈을 때와 같은 이벤트를 받는다. 코드와 문구가 같고, 은신 해제, 대기 시간 소모, 관찰자 통지처럼 뒤따르는 변화도 없는 id일 때와 같다.
- **G2**: G1은 시전자나 공격자가 투명체를 감지해도(`PDINVI`) 같다.
- **G3**: 이름과 서수로 지목하면 숨은 몬스터도 지금처럼 찾히고, 서수를 세는 자리도 그대로다.
- **G4**: 방 목록에 보이는 몬스터는 id로 지금처럼 찾힌다. 이름이 같은 숨은 몬스터가 앞에 있어도 같다.
- **G5**: 코드 주석과 기준 문서가 id 지목과 이름 지목의 차이를 사실대로 적는다.

## 3. Architecture

### 3.1 대상 해석

`resolveRoomCreatureById`의 후보 조건에 "`MHIDDN`이 아님"을 더한다. 이름 리졸버 `resolveRoomCreature`와 두 경로가 함께 쓰는 `isCreatureTargetable`은 바꾸지 않는다.

| 게이트 | 이름 지목 | id 지목 |
|---|---|---|
| DM 투명 (`class >= CARETAKER`와 비트 10) | 거름 | 거름 |
| `MINVIS` | 거름 (`PDINVI`면 통과) | 거름 (`PDINVI`면 통과) |
| `MHIDDN` | 거르지 않음 | **거름** (`PDINVI`여도) |

부르는 쪽의 코드는 바꾸지 않는다. 네 경로 모두 리졸버가 `undefined`를 주면 없는 id와 같은 분기를 탄다.

### 3.2 주석

`roomTargetResolvers.ts`에서 사실과 달라지는 설명을 고친다.

- 파일 머리의 `id 리졸버` 절: 후보 자격이 이름 리졸버와 완전히 같다는 설명, 숨은 몬스터도 id로 찾는다는 설명, 안 보이는 개체의 id를 알 경로가 막혀 있다는 설명
- `resolveRoomCreatureById`의 주석: `MHIDDN`은 거르지 않는다는 설명
- `RoomCreatureByIdResolver` 타입의 주석: 가시성 게이트가 이름 경로와 같다는 설명
- 은신한 사람(`PHIDDN`)과 숨은 물건(`OHIDDN`)은 id 지목에서 여전히 거르지 않는다는 것도 함께 적는다

`ws/handlers/combatHandlerDeps.ts`와 `ws/handlers/talk.ts`에도 두 경로의 가시성 게이트가 같다는 주석이 있어 함께 고친다.

### 3.3 테스트

| 파일 | 확인할 것 |
|---|---|
| `world/roomTargetResolvers.test.ts` | 숨은 몬스터는 id로 찾히지 않고 이름으로는 찾힌다. `PDINVI` 관찰자도 같다. 지금의 "MHIDDN 몬스터도 id로 찾힌다"를 바꾼다 |
| `ws/handlers/talk.test.ts` | 숨은 몬스터의 id와 없는 id의 결과가 같다. 지금의 "숨은 몬스터도 이름 지목처럼 답한다"를 이름 지목만 확인하도록 바꾼다 |
| `ws/handlers/attack.test.ts` | 숨은 몬스터의 id와 없는 id의 결과가 같고, 공격이 시작되지 않는다. 보이는 개체와 이름 지목의 대조 테스트는 그대로 통과한다 |
| `ws/castTarget.test.ts` | 숨은 몬스터의 id가 공격 주문의 없음 문구로 끝난다 |
| `ws/debuffCastGates.test.ts` | 몬스터 먼저와 사람 먼저의 두 해석 순서 모두, 숨은 몬스터의 id가 없음 문구로 끝난다. 이 파일의 리졸버는 대역이므로 새 사례는 실제 `resolveRoomCreatureById`를 넘긴다 |

id로 숨은 몬스터를 지목하는 새 사례는 고치기 전 코드에서 실패한다.

### 3.4 기준 문서

- `docs/specs/name-matching.md`: `id 지목` 절과 "생존·은신 게이트". D4의 한계는 `id 지목` 절에 적는다
- `docs/specs/world-view.md`: 표시 경로와 지목 경로의 게이트 표와 그 아래 설명
- `docs/specs/monster-talk.md`: 단계 1의 대상 해석 설명이 새 동작과 어긋나면 고친다

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| D1 막는 방법 | id 지목에서 `MHIDDN`을 거른다 | 한 함수만 고치면 네 경로가 함께 막힌다. id를 추측할 수 없는 값으로 바꾸면 id 형식에 기대는 소지품 id(`<instanceId>:i<n>`), 금화 id, 테스트까지 고쳐야 하고, 정상 버튼이 얻는 것은 같다 |
| D2 이름 지목 | 그대로 둔다 | 원본 `find_crt`에 은신 검사가 없다 (`creature.c:29-60`) |
| D3 투명체 감지 | `PDINVI`여도 숨은 몬스터는 id로 찾지 못한다 | 방 목록이 `PDINVI` 관찰자에게도 숨은 몬스터를 보내지 않는다 (`room.c:672-673`). id 지목은 목록에 보인 것을 고르는 수단이다 |
| D4 어두운 방과 실명 | id 지목을 더 막지 않는다 | 방이 가려지기 전에 받은 id로 싸움을 잇는 것은 정상 사용이다. 원본도 어둠과 실명에서 이름 지목을 막지 않는다. 가려진 방에서 추측한 id로 보통 몬스터의 이름을 알 수 있는 점은 남으며, 기준 문서에 한계로 적는다 |
| D5 거부 문구 | 각 명령의 없음 문구를 그대로 쓴다 | 다른 문구를 주면 그 id에 숨은 몬스터가 있다는 것이 드러난다 |

## 5. Non-goals

- 몬스터와 물건의 id 형식을 바꾸는 일
- 바닥의 숨은 물건(`OHIDDN`)을 id로 지목하는 문제. 같은 모양의 문제가 `resolveRoomItemById`에 있지만, 물건 숨기기로 보이던 물건이 숨는 경우와 풍경 물건까지 따로 정해야 하므로 후속 이슈로 남긴다
- 숨은 사람(`PHIDDN`)의 지목. 사람의 id는 추측할 수 있는 순번이 아니다
- 은신한 몬스터를 수색으로 찾은 뒤 버튼으로 고르게 하는 일

## 6. Open Questions

없음.

## 7. Related Documents

- `docs/specs/name-matching.md`
- `docs/specs/world-view.md`
- `docs/specs/monster-talk.md`
- `docs/specs/combat.md`
