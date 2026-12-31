# 숨은 물건의 id 지목 차단 Spec

**Status**: Draft
**Date**: 2026-12-31
**Author**: @smalljiny
**Issue**: #572

> **Scope**: 방 목록에 없는 숨은 물건(`OHIDDN`)을 `instanceId`로 지목하면 없는 id와 같은 거부를 준다. 서버의 대상 해석만 바꾼다. 프로토콜과 클라이언트는 바꾸지 않는다.

## 1. Overview

### 1.1 Background

방 목록은 숨은 물건을 빼고 보낸다. 그런데 월드가 처음부터 놓아둔 바닥 물건의 id는 `<방 번호>:<순번>` 형식이라, 조작한 클라이언트가 순번을 차례로 보내면 숨은 물건이 찾힌다. `줍기`는 이름을 알려 줄 뿐 아니라 물건까지 준다. 원래는 검색으로 찾아야 이름을 알 수 있다. 숨은 몬스터의 같은 문제는 #564에서 막았다.

코드와 데이터에서 확인한 사실은 다음과 같다.

- `packages/server/src/world/roomTargetResolvers.ts`의 `resolveRoomItemById`는 이름 지목과 같은 `isItemTargetable`만 적용한다. 이 함수는 `OHIDDN`을 보지 않는다.
- 바닥 물건을 id로 지목하는 경로는 모두 이 함수를 쓴다.

| 명령 | 부르는 곳 | 찾지 못했을 때 |
|---|---|---|
| 줍기 `item:get` | `items/get.ts` `resolveTarget` | `not-found`, `그런건 여기 없어요.` |
| 넣기와 꺼내기의 바닥 컨테이너 `containerInstanceId` | `items/containerTarget.ts` `resolveContainer` | 각 명령의 컨테이너 없음 거부 |
| 물건 숨기기 `world:hideItem` | `ws/handlers/hideItem.ts` `resolveTarget` | `rule_rejected`, `그런것은 여기 없어요.` |

- 방 목록(`world/roomView.ts`의 `isItemHidden`)은 `OHIDDN` 물건을 늘 뺀다. 관찰자가 투명체를 감지해도(`PDINVI`) 같다.
- 물건 숨기기로 보이던 물건이 숨을 수 있다. `OHIDDN`이 바뀌면 서버가 본인과 방 사람들에게 새 방 목록을 보내므로, 그 물건의 버튼도 목록에서 사라진다.
- 클라이언트가 바닥 물건을 id로 보내는 곳은 방 목록의 `줍기` 버튼뿐이다(`transport/wsClient.ts`). 물건 숨기기는 이름으로만 보내고, `containerInstanceId`를 보내는 곳은 없다.
- 검색(`world/searchTrack.ts`)의 결과는 이름만 싣고 id는 싣지 않는다. 찾은 물건은 이름으로 줍는다.
- `data/world/rooms.json`의 바닥 물건 가운데 33개가 `OHIDDN`이고, 방 33곳에 하나씩 있다. 모두 주울 수 있는 물건이다.
- 장면물(`OSCENE`)도 방 목록에 없다. 148개이고 모두 `ONOTAK`이 함께 있어 줍기와 숨기기가 거부된다. `OHIDDN`과 겹치는 물건은 없다.

원본에는 id 지목이 없다. 이름 지목(`object.c:134-161` `find_obj`)은 `OHIDDN`을 보지 않아 숨은 물건도 이름으로는 찾힌다. 다만 이름의 앞부분을 알아야 한다.

### 1.2 Purpose

이름을 모르는 사람이 id를 추측해 숨은 물건을 줍거나 그 이름을 알아내지 못하게 한다. 이름으로 지목하는 원본의 동작은 그대로 둔다.

### 1.3 Coupling Rationale

줍기, 바닥 컨테이너, 물건 숨기기가 같은 리졸버를 쓰므로 한 곳을 고치면 함께 막힌다. 나눌 단위가 없다.

## 2. Goals

- **G1**: `OHIDDN` 물건의 `instanceId`로 줍기, 바닥 컨테이너에 넣기와 꺼내기, 물건 숨기기를 하면, 같은 방에 없는 id를 보냈을 때와 같은 결과를 받는다. 코드와 문구가 같고, 은신 해제, 대기 시간 소모, 관찰자 통지처럼 뒤따르는 변화도 같다. 물건은 바닥에 그대로 있고 `OHIDDN`도 바뀌지 않는다.
- **G2**: G1은 행위자가 투명체를 감지해도(`PDINVI`) 같다.
- **G3**: 이름과 서수로 지목하면 숨은 물건도 지금처럼 찾히고, 서수를 세는 자리도 그대로다. 숨긴 물건을 이름으로 다시 숨기다 실패하면 드러나는 동작도 그대로다.
- **G4**: 방 목록에 보이는 물건은 id로 지금처럼 찾힌다. 이름이 같은 숨은 물건이 앞에 있어도 같다.
- **G5**: 코드 주석과 기준 문서가 id 지목과 이름 지목의 차이를 사실대로 적는다.

## 3. Architecture

### 3.1 대상 해석

`resolveRoomItemById`의 후보 조건에 "`OHIDDN`이 아님"을 더한다. 이름 리졸버 `resolveRoomItem`과 두 경로가 함께 쓰는 `isItemTargetable`은 바꾸지 않는다.

| 게이트 | 이름 지목 | id 지목 |
|---|---|---|
| `OINVIS` | 거름 (`PDINVI`면 통과) | 거름 (`PDINVI`면 통과) |
| `OHIDDN` | 거르지 않음 | **거름** (`PDINVI`여도) |
| `OSCENE` | 거르지 않음 | 거르지 않음 |

부르는 쪽의 코드는 바꾸지 않는다. 세 경로 모두 리졸버가 `undefined`를 주면 없는 id와 같은 분기를 탄다.

### 3.2 주석

사실과 달라지는 설명을 고친다.

- `world/roomTargetResolvers.ts`: 파일 머리의 `id 리졸버` 절(추가 게이트가 몬스터에만 있다는 설명, 숨은 물건은 거르지 않는다는 설명), `RoomItemByIdResolver` 타입과 `resolveRoomItemById`의 주석
- `items/get.ts`의 `resolveTarget`: 두 리졸버의 가시성 게이트가 같다는 설명
- `items/containerTarget.ts` 머리: 바닥 id 지목의 게이트
- `ws/handlers/hideItem.ts` 머리의 단계 3: 이미 숨긴 물건은 늘 찾는다는 설명. 이름 지목에만 맞다

### 3.3 테스트

| 파일 | 확인할 것 |
|---|---|
| `world/roomTargetResolvers.test.ts` | 숨은 물건은 id로 찾히지 않고 이름으로는 찾힌다. `PDINVI` 관찰자도 같다. 이름이 같은 숨은 물건이 앞에 있어도 보이는 물건이 id로 찾힌다. 장면물은 id로 찾힌다. 지금의 "OHIDDN 아이템은 id로 찾힌다"를 바꾼다 |
| `items/get.test.ts` | 숨은 물건의 id와 없는 id의 판정이 같고, 이름 지목은 줍는다 |
| `items/containerTarget.test.ts` | 숨은 컨테이너의 `containerInstanceId`는 찾히지 않고, 이름으로는 찾힌다 |
| `ws/handlers/hideItem.test.ts` | 숨은 물건의 id와 없는 id의 결과와 대기 소모가 같고 `OHIDDN`이 그대로다. 지금의 "이미 숨긴 물건도 찾는다"는 이름 지목만 확인하도록 바꾼다 |
| `ws/hideItemLiveWorld.integration.test.ts` | 숨긴 뒤 그 id로 줍기를 보내면 없는 id와 같은 거부가 오고 물건이 바닥에 남는다. 이어서 이름으로는 줍는다 |

id로 숨은 물건을 지목하는 새 사례는 고치기 전 코드에서 실패한다.

### 3.4 기준 문서

- `docs/specs/name-matching.md`: 아이템 리졸버 설명, `id 지목` 절, Decisions 표
- `docs/specs/movement-rooms.md`: 물건 숨기기의 단계 4와 "드러나는 정보"
- `docs/specs/items-equipment.md`: 줍기의 `id 지목 경로`와 `OHIDDN` 설명, 바닥 id 지목의 게이트를 적은 항목
- `docs/specs/world-view.md`: 표시 경로와 지목 경로의 게이트 표에 `OHIDDN` 행이 없으면 더한다

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| D1 막는 방법 | id 지목에서 `OHIDDN`을 거른다 | #564와 같은 방법이다. 한 함수만 고치면 세 경로가 함께 막히고 id 형식은 그대로다 |
| D2 이름 지목 | 그대로 둔다 | 원본 `find_obj`가 `OHIDDN`을 보지 않는다 (`object.c:134-161`) |
| D3 투명체 감지 | `PDINVI`여도 숨은 물건은 id로 찾지 못한다 | 방 목록이 `PDINVI` 관찰자에게도 숨은 물건을 보내지 않는다. id 지목은 목록에 보인 것을 고르는 수단이다 |
| D4 장면물 | id 지목에서 거르지 않는다 | 줍기와 숨기기는 이미 `ONOTAK`과 `OSCENE`으로 거부된다. 사물함, 표지판, 게시판처럼 누구나 이름으로 쓰는 물건이라 숨은 정보가 아니다. 거르면 장면물 컨테이너를 id로 쓰는 길만 없어진다 |
| D5 보이다가 숨은 물건 | 목록에서 받은 id여도 숨은 뒤에는 거부한다 | 새 방 목록이 버튼을 없앤다. 그 직전에 누른 요청만 거부되고, 이때의 없음 문구는 화면과 맞다 |
| D6 거부 문구 | 각 명령의 없음 문구를 그대로 쓴다 | 다른 문구를 주면 그 id에 숨은 물건이 있다는 것이 드러난다 |

## 5. Non-goals

- 물건의 id 형식을 바꾸는 일
- 컨테이너 안의 숨은 내용물. 내용물은 id로 지목할 수 없다
- 검색으로 찾은 물건을 버튼으로 줍게 하는 일

## 6. Open Questions

없음.

## 7. Related Documents

- `docs/specs/name-matching.md`
- `docs/specs/movement-rooms.md`
- `docs/specs/items-equipment.md`
- `docs/specs/world-view.md`
- `docs/specs/thief-search-skills.md`
