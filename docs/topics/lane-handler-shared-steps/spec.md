# 레인 핸들러의 공통 단계 모으기 Spec

**Status**: Confirmed
**Date**: 2026-12-24
**Author**: @mario
**Issue**: #404 (partial)

> **Scope**: 직렬 레인을 쓰는 명령 핸들러들이 되풀이하는 두 단계를 `packages/server/src/ws/handlers`의 한 파일로 모은다. 동작은 바꾸지 않는다.

## 1. Overview

### 1.1 Background

저장소를 쓰는 명령은 캐릭터별(또는 패거리·집별) 직렬 레인에서 돈다. 핸들러들은 두 단계를 저마다 다시 쓴다.

- **넣기**: 레인에 작업을 넣고, 가득 차서 `BankLaneFullError`가 나면 기능마다의 "바쁘다" 문구로 답하고, 다른 오류는 그대로 던진다. 아홉 파일에 있다: `mail.ts`, `board.ts`, `bankCommand.ts`, `vote.ts`, `finger.ts`, `memo.ts`, `houseInvite.ts`, `marriageDivorce.ts`, `familyCommand.ts`(사람 레인).
- **마치기**: 저장소 단계를 기다리고, 오류면 명령의 내용 없이 기록한 뒤 `error{internal}`을, 아니면 결과를 본인에게 보낸다. 여섯 파일에 있다: `mail.ts`, `board.ts`, `vote.ts`, `finger.ts`, `memo.ts`, `familyCommand.ts`.

### 1.2 Purpose

오류를 다루는 규칙(무엇을 기록하지 않는지, 어떤 오류를 던지는지)을 한 곳에서 지키고, 새 명령을 더할 때 베끼지 않게 한다.

### 1.3 Coupling Rationale

G3은 이슈에 남은 문구 두 줄이다. 따로 PR을 만들 크기가 아니어서 함께 고친다.

## 2. Goals

- **G1**: 아홉 파일이 넣기를, 여섯 파일이 마치기를 공통 함수로 한다. `BankLaneFullError`를 잡아 "바쁘다"로 바꾸는 코드가 공통 파일에만 있다(5의 예외 제외).
- **G2**: 답하는 이벤트와 문구, 보내는 순서와 시점, 로그의 문구와 필드가 그대로다. 지금 있는 핸들러와 라우터 테스트가 고치지 않고 통과한다.
- **G3**: `ws/liveWorldWiringBundle.ts`의 주석과 `docs/specs/combat.md`의 health-pulse 조립 위치가 코드와 맞는다.

## 3. Architecture

### 3.1 새 파일 `ws/handlers/laneSteps.ts`

- `submitOrReject(lane, laneKey, task, busy)`: 레인에 넣고 `undefined`를 돌려준다. `BankLaneFullError`면 `busy()`가 만든 이벤트를 돌려주고, 다른 오류는 그대로 던진다. `busy`는 가득 찼을 때만 부른다. `laneKey`는 문자열이고 캐릭터 id가 아닐 수 있다.
- `settleToSelf(deps, turn, run)`: `run()`을 기다려 나온 이벤트를 본인에게 보낸다. `undefined`면 보내지 않는다. `run`이 던지거나 거부하면 `{ err, characterId, type }`과 `turn`의 문구로 error 로그를 남기고 `turn`의 오류 이벤트를 보낸다. 로그는 지금처럼 `ws/isolate.ts`의 `safeLogError`로 남겨, 로거가 던져도 오류 답이 나간다.
  - `deps`는 `logger`와 `sendToCharacter`만, `turn`은 `characterId`, 명령의 `type`, 로그 문구, 오류 이벤트를 만드는 함수를 받는다. 명령 전체를 받지 않아 내용이 로그에 들어갈 길이 없다.
  - 보내기는 `run`의 오류를 잡는 범위 밖에서 한다. 보내기가 던진 것은 지금처럼 레인으로 나간다.
- 라우터를 가져오지 않는다.

### 3.2 핸들러

- 각 핸들러는 게이트와 판정, 결과를 이벤트로 바꾸는 일만 남긴다. 결과를 이벤트로 바꾸는 코드는 `run` 안에서 한다.
- 라이브가 없을 때의 처리와 차례가 온 뒤 다시 판정하는 순서는 핸들러에 그대로 둔다. 기능마다 다르다.
- 가득 차지 않았을 때 핸들러가 돌려주는 값(`undefined` 또는 빈 배열)도 그대로다.

### 3.3 문구 (G3)

- `liveWorldWiringBundle.ts`: 한 번만 바인딩하는 계약의 위치를 `world/lateBinding.ts`로 적는다. 슬롯마다의 내용은 지금처럼 각 바인딩 파일을 가리킨다.
- `combat.md`: 처리기를 조립하는 곳을 `ws/tickHandlerWiring.ts`로, 슬롯을 등록하는 곳을 `world/registerWorldSlots.ts`로 적는다.

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| D1 범위 | 핸들러 틀 전체가 아니라 두 단계만 모은다 | 판정 순서, 라이브 없음, 결과의 모양이 기능마다 달라 틀로 묶으면 선택지가 늘고 읽기 어렵다 |
| D2 `busy` | 이벤트가 아니라 만드는 함수를 받는다 | 문구를 고르는 일이 가득 찼을 때만 일어난다 |
| D3 이름 | `BankLane`과 `BankLaneFullError`의 이름은 바꾸지 않는다 | 고칠 파일이 크게 늘고 동작과 상관없다 |

## 5. Non-goals

- 은행의 비동기 오류 표(`bankGold.ts`의 `BANK_ERROR_REPLIES`)와 대기한 은행 명령의 판정 오류 처리
- 패거리 레인이 가득 찬 것을 차례가 온 뒤에 답하는 처리(`runPersonTurn`)
- 집의 저장 단계와 이혼의 조회 단계. 저장 뒤의 일과 보내기가 달라 마치기에 맞지 않는다
- 레인의 크기, 키, 종료 때 기다리기

## 6. Open Questions

없음.

## 7. Related Documents

- 이슈 #404, PR #513
- `docs/specs/bank-items.md`, `docs/specs/combat.md`. 구현이 끝나면 고친다
