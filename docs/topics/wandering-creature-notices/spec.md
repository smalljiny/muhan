# 배회 몬스터의 등장과 퇴장 알림 Spec

**Status**: Draft
**Date**: 2026-12-31
**Author**: @smalljiny
**Issue**: #555

> **Scope**: 배회 몬스터가 방에 나타나거나 방을 떠날 때 방에 있는 사람의 로그에 한 줄로 알린다. 새 이벤트 하나를 더하고 프로토콜 버전을 올린다. 몬스터가 나타나고 떠나는 확률과 주기는 바꾸지 않는다.

## 1. Overview

### 1.1 Background

배회 몬스터가 나타나면 추천 버튼과 방 목록에만 이름이 생기고, 떠나면 이름만 사라진다. 로그에는 아무 말도 없다. `건달`이 나타나 이름 버튼을 눌렀는데 명령을 보내기 전에 떠나면 `그런 것은 여기 없습니다.`만 나와, 왜 없어졌는지 알 수 없다.

원본은 두 경우 모두 방에 알린다.

| 때 | 원본의 동작 | 위치 |
|---|---|---|
| 나타남 | 묶음의 첫 마리를 넣을 때 `%M%j 도착하였습니다.`를 한 번 보낸다. 투명(`MINVIS`)이나 상주(`MPERMT`) 몬스터면 보내지 않는다 | `room.c`의 `add_crt_rom`, 부르는 곳은 `update.c`의 `update_random` |
| 떠남 | `%M%j 당신 주위를 방황하고 있습니다.`를 보내고 몬스터를 없앤다. 투명인지는 보지 않는다 | `update.c`의 `update_active`(`LT_MWAND`) |

- `%M`은 `crt_str`이 그린다. 한 마리면 이름만, 여러 마리면 앞에 `(x3) `처럼 수를 붙인다(`misc.c`).
- `broadcast_rom`은 방에 있는 모두에게 보낸다. 받는 사람의 실명이나 방의 어둠을 보지 않는다(`io.c`).

지금 코드에서 확인한 사실은 다음과 같다.

- 등장은 `packages/server/src/world/randomSpawn.ts`, 퇴장은 `packages/server/src/world/creatureTick.ts`의 wander-out이 맡는다. 두 곳은 방이 바뀌었다는 것(`onRoomChanged`)만 알리고, `ws/roomChangedNotifier.ts`가 방에 `world:room`을 다시 보낸다.
- 틱 처리는 연결 계층을 직접 부르지 않는다. `world/lateBinding.ts`의 지연 바인딩 슬롯으로 알리고, `ws/liveWorldWiring.ts`가 처리기를 꽂는다.
- 방 송신기(`ws/roomBroadcast.ts`)는 수신자별 빌더를 받으며, 빌더가 `undefined`를 주면 그 사람에게는 보내지 않는다.
- `data/world`에서 `random` 후보와 `traffic`이 있는 방은 70곳이고 후보 몬스터는 57종이다. `MINVIS`인 것은 없고 `MHIDDN`은 `왕박쥐` 하나다. `traffic`의 가운데값은 30, 가장 큰 값은 70이다.

### 1.2 Purpose

방에 머무는 사람이 몬스터가 왔다는 것과 떠났다는 것을 로그에서 안다.

### 1.3 Coupling Rationale

등장과 퇴장은 같은 이벤트, 같은 송신 경로, 같은 프로토콜 버전을 쓴다. 나누면 프로토콜 버전을 두 번 올려야 한다.

## 2. Goals

- **G1**: 배회 몬스터가 나타나면 그 방의 모든 점유자가 알림 한 건을 받는다. 한 번에 여러 마리가 나타나도 한 건이고 실제로 나타난 수를 싣는다.
- **G2**: 배회 몬스터가 떠나면 그 방의 점유자가 떠난 몬스터마다 알림 한 건을 받는다.
- **G3**: 투명(`MINVIS`) 몬스터의 등장은 알리지 않는다. 투명 몬스터의 퇴장은 투명체 감지(`PDINVI`)가 있는 사람에게만 알린다.
- **G4**: 상주 몬스터의 리스폰, 처치, 소환, 침공은 이 알림을 내지 않는다.
- **G5**: 알림은 그 변화를 담은 `world:room`보다 먼저 간다.
- **G6**: 클라이언트는 `전체` 탭에 `이동` 줄로 보인다. 직전에 뜬 일시 오류는 지우지 않는다.
- **G7**: 알림을 보내다 실패해도 같은 틱의 나머지 방과 몬스터의 처리가 이어진다.

## 3. Architecture

### 3.1 이벤트

`packages/shared/src/protocol/worldEvents.ts`에 `world:wandered`를 더한다. 모든 객체는 `strictObject`다.

| 필드 | 값 |
|---|---|
| `type` | `'world:wandered'` |
| `roomId` | 방 번호, 0 이상의 정수 |
| `name` | 몬스터 이름, 빈 문자열 아님 |
| `change` | `{ change: 'arrived', count }` 또는 `{ change: 'left' }`. `count`는 1 이상의 정수다 |

`change`를 객체 안의 판별 유니온으로 두는 것은 `world:presence`와 같다.

`PROTOCOL_VERSION`을 93에서 94로 올리고, `version.ts`의 관례대로 이유를 적는다.

### 3.2 서버

**통지 슬롯** — `packages/server/src/world/`에 배회 통지의 지연 바인딩 슬롯을 더한다. `roomChangedBinding.ts`와 같은 모양이다. 넘기는 값은 방, 몬스터 하나, 변화(등장이면 수 포함)다.

- `randomSpawn.ts`: 한 마리 이상 넣은 방에서 `onRoomChanged` 앞에 한 번 부른다. 몬스터는 처음 넣은 개체이고, 수는 실제로 넣은 마릿수다.
- `creatureTick.ts`: wander-out으로 실제로 뺀 몬스터마다 부른다. 그 방의 `onRoomChanged`는 방을 다 돈 뒤 나가므로 알림이 먼저 간다.
- `worldRuntime.ts`, `index.ts`, `ws/liveWorldWiringBundle.ts`가 다른 슬롯과 같은 방식으로 잇는다.

**통지기** — `packages/server/src/ws/`에 처리기를 두고 `liveWorldWiring.ts`가 공유 방 송신기(`sendToRoom`)와 flags 리졸버로 만들어 꽂는다.

- 등장: `MINVIS`나 `MPERMT`면 보내지 않는다. 아니면 방 전체에 같은 이벤트를 보낸다.
- 퇴장: `MINVIS`가 아니면 방 전체에 보낸다. `MINVIS`면 수신자별 빌더로 `PDINVI`가 있는 사람에게만 보낸다.
- `roomChangedNotifier.ts`처럼 예외를 삼키고 로그를 남긴다.

### 3.3 클라이언트

- 문구는 이벤트 문장을 만드는 함수에 더한다. 조사는 `shared/naming`의 `withJosa`로 고른다.

| 변화 | 문구 |
|---|---|
| 한 마리 등장 | `건달이 도착하였습니다.` |
| 여러 마리 등장 | `(x3) 건달이 도착하였습니다.` |
| 퇴장 | `건달이 주위를 방황하다 떠났습니다.` |

- 분류는 `world:presence`와 같은 `이동`이다. `전체` 탭에만 보인다.
- 이벤트 타입마다 값을 요구하는 표(`errorLifetime.ts`, `combatLogFilter.ts`, `logCategory.ts`)에 더한다. 일시 오류는 지우지 않고, 전투 줄이 아니다.
- 방 목록은 고치지 않는다. 목록은 뒤따르는 `world:room`이 바꾼다.

### 3.4 테스트

| 대상 | 확인할 것 |
|---|---|
| 공유 스키마 | 등장과 퇴장을 받는다. 등장에 `count`가 없거나 0이면, 퇴장에 `count`가 있으면, 이름이 비면 거부한다 |
| `randomSpawn` | 여러 마리도 한 번, 수는 실제로 넣은 마릿수, 나타난 몬스터가 없으면 부르지 않음, `onRoomChanged`보다 먼저 |
| `creatureTick` | 떠난 몬스터마다 한 번, scavenge만 있으면 부르지 않음, `onRoomChanged`보다 먼저 |
| 통지기 | G3의 조합, 은신(`MHIDDN`) 몬스터는 알림, 전송이 던져도 밖으로 새지 않음 |
| 라이브 월드 통합 | 방에 머무는 두 사람이 등장과 퇴장을 받고 `world:room`이 뒤따른다. 다른 방의 사람은 받지 않는다 |
| 클라이언트 | 세 문구와 받침 없는 이름의 조사, 분류와 탭, 일시 오류 유지 |

### 3.5 기준 문서

- `docs/specs/creature-spawn.md`: 파일 표, 방 표시 변화의 연결 경계, 원본과 다른 점
- `docs/specs/protocol-events.md`: 새 이벤트
- `docs/specs/world-view.md`: `creatures`는 스냅샷이고 변화분이 없다는 설명에 알림은 문장만 낸다는 것
- `docs/specs/session-entry.md`: 일시 오류를 지우지 않는 이벤트. 목록을 적은 곳이 있을 때만

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| D1 등장 문구 | 원본 그대로 `(xN) ` 표기까지 쓴다 | 오라클 우선 |
| D2 퇴장 문구 | `○○이 주위를 방황하다 떠났습니다.`로 고친다 | 원본 문구로는 떠났다는 것을 알 수 없고, 그것을 알리는 것이 이 이슈의 목적이다. 원본의 낱말 `주위`와 `방황`은 남긴다 |
| D3 투명 몬스터의 퇴장 | `PDINVI`가 있는 사람에게만 알린다 | 원본은 이름을 그대로 보내 투명 몬스터가 있었다는 것이 드러난다. 방 목록과 이름 지목이 쓰는 가시성 규칙(`MINVIS`와 `PDINVI`)에 맞춘다. 지금 데이터에는 해당하는 배회 몬스터가 없다 |
| D4 투명 몬스터의 등장 | 감지한 사람에게도 알리지 않는다 | 원본 `add_crt_rom`과 같다. 감지한 사람은 뒤따르는 `world:room`의 목록에서 본다 |
| D5 은신 몬스터(`MHIDDN`) | 등장과 퇴장을 모두 알린다 | 원본은 은신을 보지 않는다. 이름으로 지목하면 찾히는 것도 원본과 같다. 해당하는 것은 `왕박쥐` 하나다. 방 목록과 id 지목이 숨기는 규칙은 그대로다 |
| D6 실명과 어둠 | 그대로 알린다 | 원본 `broadcast_rom`은 시야를 보지 않는다. 이름을 가리면 원본보다 정보가 준다 |
| D7 로그의 양 | 줄이지 않는다 | 등장은 방마다 20초에 많아야 한 건이고 `traffic` 확률을 거친다. 배회 후보가 있는 방은 70곳뿐이다. `전투`, `대화` 탭에는 보이지 않는다. 스크린 리더가 읽는 양은 #517에서 함께 정한다 |
| D8 새 이벤트 | `world:presence`를 넓히지 않는다 | `world:presence`는 점유자 목록을 고치는 델타이고 대상이 사람이다. 몬스터를 넣으면 목록 갱신과 은신 규칙이 함께 흔들린다. `world:room`에 싣지 않는 것은 그것이 수신자마다 다른 스냅샷이기 때문이다 |
| D9 떠나는 몬스터 묶기 | 묶지 않고 한 마리에 한 건 | 원본과 같다. 몬스터마다 따로 굴리므로 같은 초에 여럿이 떠나는 일이 드물다 |
| D10 `MPERMT`의 등장 | 통지기에서 한 번 더 거른다 | 배회 후보에 상주 몬스터는 없지만 원본의 조건이다. 데이터가 바뀌어도 지켜진다 |

## 5. Non-goals

- scavenge(`줍습니다`) 알림
- 상주 몬스터가 다시 나타났을 때 이미 방에 있던 사람의 화면 갱신
- 침공의 전역 알림
- 스크린 리더가 읽는 로그의 양을 조절하는 일(#517)
- 떠난 몬스터를 지목했을 때의 거부 문구

## 6. Open Questions

없음.

## 7. Related Documents

- `docs/specs/creature-spawn.md`
- `docs/specs/protocol-events.md`
- `docs/specs/world-view.md`
- `docs/notes/game-analysis-20260625/a9-monster-ai.md`
