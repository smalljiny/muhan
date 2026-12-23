# 서버 이벤트 정의 파일 분리 Spec

**Status**: Draft
**Date**: 2026-12-23
**Author**: @mario
**Issue**: #396 (partial)

> **Scope**: `packages/shared/src/protocol/events.ts`에 직접 적힌 이벤트 정의를 영역별 파일로 옮긴다. 와이어 계약과 동작은 바꾸지 않는다.

## 1. Overview

### 1.1 Background

`events.ts`는 799줄이고 파일 상한은 800줄이다. 이벤트를 하나라도 더하는 다음 토픽(몬스터의 경험치 흡수 등)은 이 파일을 먼저 나눠야 한다. 새 이벤트는 이미 영역별 파일(`doorEvents.ts`, `talkEvents.ts` 등)에 두고 `events.ts`에는 합집합 등록만 남기는 관례가 있다. 초기에 만든 이벤트 32종만 `events.ts` 안에 그대로 있다.

### 1.2 Purpose

초기 이벤트를 같은 관례로 옮겨 `events.ts`를 합집합 등록과 재수출만 하는 파일로 만든다.

## 2. Goals

- **G1**: `events.ts`에 직접 적힌 이벤트 정의(`z.strictObject`)가 0개이고 파일이 400줄 이하이다.
- **G2**: 와이어 계약이 그대로다. 합집합의 이벤트 종류·순서·필드·제약이 같고 `PROTOCOL_VERSION`은 79다.
- **G3**: 공개 이름이 그대로다. `events.ts`와 배럴(`index.ts`)이 내보내는 이름과 타입이 같아 서버·클라이언트 코드를 고치지 않는다.

## 3. Architecture

### 3.1 옮길 곳

모두 `packages/shared/src/protocol/`의 새 파일이다. 정의와 그 위의 주석을 함께 글자 그대로 옮긴다.

| 새 파일 | 이벤트 | 함께 옮기는 것 |
|---|---|---|
| `systemEvents.ts` | `system:hello`·`system:reload`·`debug:echo:result`·`error`·`session:prompt`·`session:characterList`·`session:entered`·`session:resumed` | `errorCodeSchema` |
| `worldEvents.ts` | `world:room`·`world:presence`·`world:hid`·`world:hideObserved`·`world:unveiled`·`world:stealthFailed` | `unveilCauseSchema` |
| `progressEvents.ts` | `progress:trained`·`progress:studied`·`progress:taught`·`progress:learned`·`progress:teachObserved`·`character:stats` | `SPELL_MASK_BYTES`, `wireStatsSchema` |
| `combatEvents.ts` | `combat:attacked`·`combat:observed`·`combat:aggro`·`combat:round`·`combat:flee`·`combat:upDmgResult`·`combat:upDmgObserved`·`combat:upDmgExpired` | `strikeResultShape` |
| `inventoryEvents.ts` | `item:gotGold`·`item:got`·`inventory:snapshot`·`inventory:added` | — |

`character:stats`를 `progressEvents.ts`에 두는 까닭은 `progress:trained`와 능력치 튜플 `wireStatsSchema`를 함께 쓰기 때문이다.

### 3.2 `events.ts`에 남는 것

- `serverEventSchema` 합집합. 각 자리에 옮긴 스키마 이름을 넣어 순서를 유지한다.
- `ServerEvent`·`ErrorCode`·`InventoryItemView`·`UnveilCause`·`ServerEventPayload` 타입과 지금의 재수출. `errorCodeSchema`와 `unveilCauseSchema`는 새 파일에서 가져와 다시 내보낸다.

새 파일은 `events.ts`를 import하지 않는다. import하면 순환이 되어 모듈 최상위의 스키마 평가가 실패한다(`wireAttack.ts` 선례).

### 3.3 같은 계약임을 보이는 방법

- 옮기기 전과 후의 `z.toJSONSchema(serverEventSchema)` 출력을 비교해 바이트까지 같음을 확인한다. 배열 순서도 비교에 들어간다. JSON Schema로 표현하지 못하는 `refine` 등은 글자 그대로 옮기고 기존 이벤트 테스트로 확인한다.
- 기존 테스트의 단언을 고치지 않는다.
- 서버·클라이언트의 타입 검사가 코드 수정 없이 통과한다.

### 3.4 문서와 주석

- `docs/specs/transport-protocol.md`의 `events.ts` 설명에 새 파일을 적는다. 정의 위치를 가리키는 다른 문장(`world-view.md` 구조 표 등)도 고친다.
- 정의가 `events.ts`에 있다고 가리키는 코드 주석(`roomView.ts`의 `world:room` 안내 등)을 새 파일로 고친다. "events.ts가 상한에 가까워 따로 둔다"는 과거 이유 설명은 그대로 둔다.

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| D1 범위 | `events.ts`만 나눈다. `commands.ts`(790줄)는 나누지 않는다 | 바로 다음 토픽이 막히는 곳은 이벤트다. 명령은 그 파일에 명령을 더하는 토픽이 같은 방법으로 나눈다 |
| D2 나누는 기준 | 이벤트 이름의 영역. 예외는 `character:stats` 하나 | 기존 영역별 파일과 같은 기준이라 찾기 쉽다 |
| D3 합집합 등록 | 스키마 이름을 한 줄씩 넣고 묶음 튜플을 만들지 않는다 | 순서를 그대로 둘 수 있고 여유 줄이 충분하다 |
| D4 직접 import | 소비처는 지금처럼 배럴이나 `events.ts`를 쓴다 | 공개 이름을 유지해 변경을 한 폴더로 묶는다 |

## 5. Non-goals

- 이벤트의 이름·필드·제약 변경, 프로토콜 번호 변경
- `commands.ts`·`describeEvent.ts` 등 다른 큰 파일의 분리
- 기존 테스트 파일의 분리나 정리
- 명령 `id` 길이 상한 같은 프로토콜 일괄 정리

## 6. Open Questions

없음.

## 7. Related Documents

- `docs/specs/transport-protocol.md` — 와이어 계약의 기준 문서
- `packages/shared/src/protocol/wireAttack.ts` — 순환 import를 피한 선례
