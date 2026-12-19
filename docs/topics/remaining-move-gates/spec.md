# 이동 게이트 잔여 이식 (침묵·비행·성별·무소지) Spec

**Status**: Draft
**Date**: 2026-12-19
**Author**: @mario
**Issue**: #199 (partial)

> **Scope**: 이동 게이트 배열(`world/moveGates.ts`)에 남은 항상 통과 stub 가운데 입력이 준비된 침묵(2)·비행(6)·성별(10·11)·무소지(12)를 원본 `command2.c` `move()` 판정과 문구로 강제한다. 등반(13)과 패거리결혼(18~20)은 다루지 않는다.

## 1. Overview

### 1.1 Background

원본 `move()`(command2.c:284)는 출구를 찾은 뒤 약 20단 게이트를 차례로 검사한다. 포트는 그 순서를 `MOVE_DEPARTURE_GATES`·`MOVE_DESTINATION_GATES` 배열로 옮겼고, 입력이 없던 게이트는 `passStub`로 자리만 지켰다. 2026-12-15 이슈 점검에서 전투(3)·경비(9)·레벨(15·16)은 강제됐고, 남은 stub 6행 가운데 패거리결혼을 뺀 다섯의 입력이 생겼다고 정리했다.

| 게이트 | 원본 | 입력 | 실데이터 |
|---|---|---|---|
| 2 침묵 | `PSILNC` → "당신은 움직일수 없습니다." (c2:362) | `composeCharacterFlags`의 PSILNC(44, 상태이상) | 플레이어에게 걸리는 경로는 #230 |
| 6 비행 | 출구 `XFLYSP`(11) && 이동자 `!PFLYSP`(31) → "그 쪽으로는 날아서 가야 될것 같군요." (c2:395) | `composeCharacterFlags`의 PFLYSP(버프, #229) | 출구 14개 |
| 10 성별(여) | 출구 `XFEMAL`(12) && `PMALES` → "여성만 들어갈수 있습니다. 여탕인가~~" (c2:428) | `character.gender` | 출구 3개 |
| 11 성별(남) | 출구 `XMALES`(13) && `!PMALES` → "남성만 들어갈수 있습니다." (c2:433) | `character.gender` | 출구 3개 |
| 12 무소지 | 출구 `XNAKED`(7) && `weight_ply > 0` → "뭘 가지고는 들어갈수 없습니다." (c2:438) | 소지 무게(`items/carryState.ts`) | 출구 0개 |

### 1.2 Purpose

입력이 준비된 이동 게이트 네 행을 원본대로 강제해, 비행 전용 출구와 성별 전용 출구(여탕·남탕)가 의도대로 막히게 한다.

### 1.3 Coupling Rationale

네 게이트는 같은 배열의 같은 입력 확장(`MoveGateActor`에 성별·소지 무게)을 공유하고 각각 몇 줄이다. 따로 나누면 같은 타입과 이동 핸들러 조립을 여러 번 고치게 되므로 한 PR로 둔다.

## 2. Goals

1. 침묵(2): 이동자 flags에 PSILNC가 있으면 원문으로 거부한다.
2. 비행(6): 출구에 XFLYSP가 있고 이동자 flags에 PFLYSP가 없으면 원문으로 거부한다.
3. 성별(10·11): XFEMAL 출구는 남성을, XMALES 출구는 남성이 아닌 이동자를 원문으로 거부한다. 남성 판정은 `gender === 1`(MALE)이고 성별 미설정은 남성이 아니다(`items/wear.ts` `genderRejectCode` 선례).
4. 무소지(12): XNAKED 출구에서 소지 무게(`weight_ply`, 착용품 포함)가 0보다 크면 원문으로 거부한다.
5. 게이트 순서 배열과 이름(`MOVE_GATE_ORDER`)은 바뀌지 않는다. stub 네 항목만 실제 predicate로 바뀐다.
6. 기준 문서 `docs/specs/movement-rooms.md`의 게이트 stub 표기를 고친다.

## 3. Architecture

### 3.1 게이트 입력

- `MoveGateActor`에 `gender: number | undefined`와 `carriedWeight: number`를 더한다. 둘 다 호출부가 계산해 넘기고 게이트는 읽기만 한다(순수성 유지).
- `TryMoveActor`가 같은 두 필드를 싣는다(`Pick<MoveGateActor, ...>` 확장). 이동 핸들러(`ws/handlers/move.ts`)가 라이브 문서에서 `gender`를, `carryState`의 소지 무게(오라클 `weight_ply`)를 `carriedWeight`로 싣는다. `tryMove`를 부르는 다른 경로(sneak 등)가 있으면 같은 방식으로 싣는다.
- 출구 비트는 기존 `hasFlag(exit.flags, bit)`로, 이동자 비트는 `F_ISSET(actor.flags, bit)`로 읽는다. 새 상수 `XNAKED=7`·`XFLYSP=11`·`XFEMAL=12`·`XMALES=13`은 `moveGates.ts`에 둔다(기존 XNGHTO 등 선례). `PSILNC`·`PFLYSP`는 `hexFlags.ts`의 것을 쓴다. 남성 값 `MALE = 1`은 `items/`를 import하지 않도록 `moveGates.ts`에 로컬 상수로 두고, 테스트가 `items/` 쪽 값과 같음을 단언한다(`MOVE_GATE_CLASS` 선례).

### 3.2 문구

모듈 관례대로 원문 끝 마침표를 뺀다("당신은 움직일수 없습니다", "그 쪽으로는 날아서 가야 될것 같군요", "남성만 들어갈수 있습니다", "뭘 가지고는 들어갈수 없습니다"). "여성만 들어갈수 있습니다. 여탕인가~~"는 끝이 마침표가 아니므로 그대로 둔다. 거부는 기존처럼 `MoveGateResult.reason`이 `error{rule_rejected}`의 메시지로 나간다(와이어 변경 없음).

### 3.3 순서

배열 순서는 그대로다: dangling → 침묵 → 전투 → 잠김 → 닫힘 → 비행 → 시간 → 경비 → 성별 → 무소지 → 등반(stub) → (은신) → 레벨 → 정원 → 패거리결혼(stub). 성별 행은 원본 순서대로 XFEMAL 판정 뒤 XMALES 판정이다. 한 출구에 두 비트가 함께 있는 데이터는 없다.

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| D1 등반(13) 제외 | stub으로 남기고 별도 이슈로 넘긴다 | 원본은 거부가 아니라 낙상 굴림·피해·사망(`die`)·방송을 일으키는 부수효과 단계다. 순수 predicate 배열에 넣을 수 없고, 은신 단계처럼 tryMove 쪽 설계가 필요하다. 대상 출구는 2개다 |
| D2 남성 판정 | `gender === 1`, 미설정은 남성 아님 | 착용 성별 게이트(`genderRejectCode`)와 같은 판정으로 통일한다. 원본 PMALES는 생성 시 고른 성별 비트다 |
| D3 무게 입력 | 호출부가 `carryState`의 무게를 `carriedWeight`로 넘긴다 | 게이트 모듈이 `items/`를 import하지 않고 순수성을 지킨다(`flags`를 호출부가 합성하는 선례) |
| D4 데이터 없는 무소지 | 출구 0개여도 강제한다 | 원본 판정이 단순하고, stub을 남기면 데이터가 생길 때 조용히 통과한다 |
| D5 프로토콜 | 변경 없음 | 거부 채널과 이벤트가 그대로다 |

## 5. Non-goals

- 등반(13, XCLIMB·XREPEL·XDCLIM 낙상)과 패거리결혼(18~20).
- 도망(`world/flee.ts`)의 출구 후보 필터. 원본 `flee()`는 `move()` 게이트를 거치지 않는다.
- 이동자에게 PSILNC·PFLYSP를 거는 경로(#229·#230 담당).

## 6. Open Questions

없음.

## 7. Related Documents

- `packages/server/src/world/moveGates.ts`, `world/tryMove.ts`, `ws/handlers/move.ts`, `items/wear.ts`, `items/carryState.ts`
- 원본 `legacy/muhan/src/command2.c:357-444`, `legacy/muhan/util/ed/mtype.h:357-376·536-542`
- #199, #229, #230
