# 도망 출구 후보 필터 원본 맞춤 Spec

**Status**: Draft
**Date**: 2026-12-20
**Author**: @mario
**Issue**: #288

> **Scope**: 도망 출구 선택(`world/flee.ts` `selectFleeExit`)의 후보 필터에 원본 `flee()`가 거르는 등반·무소지·성별·비행 출구 조건을 원본 순서대로 더한다. 이동 게이트(`world/moveGates.ts`)와 도망 실행 순서·문구는 바꾸지 않는다.

## 1. Overview

### 1.1 Background

원본 `flee()`(`command7.c:36-55`)는 출구를 앞에서부터 보며 다음 조건의 출구를 후보에서 건너뛴다(`continue`).

| 순서 | 원본 조건 | 실데이터 |
|---|---|---|
| 1 | `XCLOSD`(3) | 기존 이식 |
| 2 | (`XCLIMB`(8) 또는 `XDCLIM`(10)) && `!PLEVIT`(25) | 출구 XCLIMB 1 · XDCLIM 1 |
| 3 | `XNAKED`(7) && `weight_ply(ply_ptr)` | 출구 0 |
| 4 | `XFEMAL`(12) && `PMALES` | 출구 3 |
| 5 | `XMALES`(13) && `!PMALES` | 출구 3 |
| 6 | `XFLYSP`(11) && `!PFLYSP`(31) | 출구 14 |
| 7 | `!PDINVI` && `XINVIS`(1) | 기존 이식 |
| 8 | `XSECRT`(0) · `XNOSEE`(19) · 시간 · 경비 | 기존 이식 |

포트 `selectFleeExit`는 2~6을 known-divergence D6으로 빼 두었다. PR #286이 이동 게이트에서 비행·성별·무소지를 강제하면서, 걸어서는 막히는 출구로 도망은 빠져나갈 수 있게 됐다. 도망 실행 코어는 명령(`combat:flee`)과 자동 도주(`ws/autoFleeWiring.ts`)가 같은 `runFlee`(`ws/handlers/flee.ts`)를 쓴다.

### 1.2 Purpose

도망 후보 필터를 원본과 같게 해, 비행·성별·무소지·등반 조건을 못 갖춘 플레이어가 그 출구로 도망치지 못하게 한다.

## 2. Goals

1. `isFleeCandidate`에 원본 2~6 조건을 원본 순서(닫힘 뒤, 투명 앞)로 더한다.
   - 등반: 출구에 XCLIMB 또는 XDCLIM이 있고 도망자 flags에 PLEVIT가 없으면 후보가 아니다.
   - 무소지: XNAKED 출구에서 소지 무게가 0보다 크면 후보가 아니다.
   - 성별: XFEMAL 출구는 남성을, XMALES 출구는 남성이 아닌 도망자를 뺀다. 남성 판정은 이동 게이트와 같은 `gender === 1`이고 미설정은 남성이 아니다.
   - 비행: XFLYSP 출구에서 도망자 flags에 PFLYSP가 없으면 후보가 아니다.
2. `FleeActor`에 `gender`·`carriedWeight`를 더하고, `runFlee`가 이동 핸들러와 같은 출처(라이브 문서 `gender`, `carryState(live, flags).weightCarried`)로 싣는다. 명령과 자동 도주가 같은 코어를 쓰므로 두 경로가 함께 바뀐다.
3. 후보가 모두 빠지면 기존과 같이 `failed`(도망 실패 문구)가 된다. 후보 필터는 굴림 전에 적용되므로 굴림 횟수가 바뀌는 경우는 거른 출구 수만큼 줄어드는 것뿐이다.
4. D6 known-divergence 서술을 모두 고친다: `world/flee.ts` D6 주석, `ws/handlers/flee.ts` JSDoc, `docs/specs/movement-rooms.md` §도망 경로와 §제약사항.

## 3. Architecture

### 3.1 판정 재사용

비행·성별·무소지의 출구 비트 상수와 남성 값은 `moveGates.ts`에 이미 있다(`XNAKED`·`XFLYSP`·`XFEMAL`·`XMALES`·`MOVE_GATE_MALE`). `flee.ts`가 이미 `moveGates.ts`에서 `isTimeBlocked`·`XPGUAR` 등을 가져오는 선례대로 같은 상수를 export해 쓴다. 등반 비트 `XCLIMB`(8)·`XDCLIM`(10)은 `moveGates.ts`에 상수로 두고(등반 게이트 #199가 나중에 같은 값을 쓴다) `PLEVIT`는 `hexFlags.ts`의 것을 쓴다. 이동 게이트의 거부 predicate를 그대로 부르지 않는 이유는 입력 shape(`MoveGateInput`)가 다르고, 등반은 이동 쪽에 predicate가 없기 때문이다. 판정식 자체는 한 줄씩이라 중복 비용이 작다.

### 3.2 입력

`FleeActor`에 `gender: number | undefined`·`carriedWeight: number`를 더한다. `runFlee`는 이미 `composeCharacterFlags(character, now)`로 flags를 한 번 합성하므로, 같은 flags로 `carryState(live, flags).weightCarried`를 계산한다(이동 핸들러 선례). PLEVIT·PFLYSP는 합성 flags의 버프 투영(`projectBuffFlags`)에서 온다.

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| D1 등반 포함 | 도망 후보 필터에는 등반을 넣는다 | 원본 도망의 등반 조건은 낙상 없는 단순 `continue`라 순수 필터로 옮길 수 있다. 이동 게이트 13(낙상·피해·사망 부수효과)과 다르다. 이동 쪽 등반은 #199에 남는다 |
| D2 무게 정의 | 이동 게이트와 같은 `carryState().weightCarried`(착용품 포함) | 원본 `weight_ply`는 이동과 도망이 같은 함수다. 두 경로의 판정이 갈리지 않게 같은 값을 쓴다 |
| D3 데이터 없는 무소지 | 출구 0개여도 필터에 넣는다 | 이동 게이트 D4와 같은 이유. 데이터가 생겼을 때 조용히 통과하지 않는다 |
| D4 프로토콜 | 변경 없음 | 도망 결과 이벤트와 문구가 그대로다 |

## 5. Non-goals

- 이동 게이트 등반(13)과 패거리결혼(18~20) — #199.
- 도망 굴림 확률·손실·도착 판정 변경.
- PLEVIT·PFLYSP를 거는 경로(부양·비행 주문은 이미 연결됨).

## 6. Open Questions

없음.

## 7. Related Documents

- `packages/server/src/world/flee.ts`, `world/moveGates.ts`, `world/hexFlags.ts`, `ws/handlers/flee.ts`, `ws/autoFleeWiring.ts`, `items/carryState.ts`
- `docs/specs/movement-rooms.md` §도망 경로
- 원본 `legacy/muhan/src/command7.c:36-55`, `legacy/muhan/util/ed/mtype.h:529-548`
- #199 · #198 · PR #286
