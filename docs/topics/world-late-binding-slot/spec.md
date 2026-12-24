# 지연 바인딩 슬롯의 공통 부분 모으기 Spec

**Status**: Confirmed
**Date**: 2026-12-24
**Author**: @mario
**Issue**: #404 (partial)

> **Scope**: `packages/server/src/world`의 지연 바인딩 파일 여섯이 되풀이하는 코드를 한 파일로 모은다. 동작은 바꾸지 않는다.

## 1. Overview

### 1.1 Background

월드 런타임은 서버가 뜰 때 만들어지고, 전투와 전송을 아는 처리기는 나중에 만들어진다. 그 사이를 잇는 슬롯이 여섯 있다: `combatTickBinding.ts`, `creatureRemovedBinding.ts`, `roomChangedBinding.ts`, `healthPulseBinding.ts`, `upDmgExpiryBinding.ts`, `playTimeBinding.ts`. 여섯이 같은 코드(바인딩 전 no-op, 한 번만 `bind`, 참조 유지)와 같은 설명을 되풀이한다. 뒤의 셋은 1초 주기의 월드 슬롯이라는 것까지 같다.

### 1.2 Purpose

계약을 한 곳에서 읽고 고치게 하고, 새 슬롯을 만들 때 코드를 베끼지 않게 한다.

## 2. Goals

- **G1**: 바인딩의 상태와 규칙을 가진 코드가 한 파일에만 있고, 여섯 파일이 그것을 쓴다.
- **G2**: 여섯 파일이 내보내는 이름과 타입, 슬롯의 이름과 주기, 오류의 글, 부르는 쪽 코드가 그대로다. 지금 있는 여섯 테스트가 고치지 않고 통과한다.

## 3. Architecture

### 3.1 새 파일 `world/lateBinding.ts`

- `createLateBinding<Args>(label)`: `{ dispatch, bind }`를 돌려준다.
  - `dispatch(...args)`는 바인딩 전에는 아무 일도 하지 않고, 뒤에는 처리기에 인자를 그대로 넘긴다. 바인딩 전후로 같은 함수다. 처리기가 던진 것은 잡지 않는다.
  - `bind(handler)`를 두 번째 부르면 `조립 오류: <label> 핸들러가 이미 바인딩됐다(bind는 1회만 허용)`를 던지고 첫 처리기를 유지한다.
- `createTickSlotBinding(name, label)`: `{ slot, bind }`를 돌려준다. `slot`은 주어진 이름의 1초 주기 `WorldTickSlot`이고 `run`이 `createLateBinding`의 `dispatch`에 `tickSec`을 넘긴다. `slot`도 바인딩 전후로 같은 객체다.
- 왜 no-op이 안전한지, 왜 두 번 막는지, 왜 참조가 같아야 하는지의 공통 설명을 이 파일에 둔다. 다른 레이어를 가져오지 않는다.

### 3.2 여섯 파일

- 내보내는 인터페이스, 처리기 타입, `create…Binding` 함수를 유지하고 안에서 3.1을 부른다.
- 주석에는 그 슬롯만의 내용(누가 부르는지, 왜 전용 슬롯인지, 등록 순서, 예외를 어디서 막는지)만 남긴다.

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| D1 여섯 파일 | 없애지 않는다 | 이름이 있는 진입점과 슬롯마다의 설명이 남고, 부르는 쪽과 문서를 고치지 않는다 |
| D2 테스트 | 여섯 테스트를 그대로 두고 공통 파일의 테스트를 더한다 | 동작이 그대로라는 증거가 된다 |
| D3 1초 주기 | 인자로 받지 않는다 | 다른 주기를 쓰는 슬롯이 없다 |

## 5. Non-goals

- `ws/liveWorldBinding.ts`와 `ws`의 다른 연결 코드
- 슬롯의 등록 순서와 부르는 때
- 레인 핸들러의 공통 틀

## 6. Open Questions

없음.

## 7. Related Documents

- 이슈 #404
- `docs/specs/creature-spawn.md`. 구현이 끝나면 새 파일을 적는다
