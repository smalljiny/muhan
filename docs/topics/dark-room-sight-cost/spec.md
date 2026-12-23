# 어두운 방을 그리는 비용 줄이기 Spec

**Status**: Draft
**Date**: 2026-12-23
**Author**: @mario
**Issue**: #317 (partial)

> **Scope**: 어두운 방의 방 뷰를 만들 때 같은 계산을 되풀이하지 않고, 결과에 쓰이지 않는 계산을 하지 않는다. 누가 무엇을 보는지, 와이어, 문구는 바꾸지 않는다.

## 1. Overview

### 1.1 Background

- 방 뷰 투영기(`world/roomView.ts`의 `createRoomViewProjector`)는 캐릭터마다 P-flag 합성 결과를 기억해 은신·투명 판정에 다시 쓴다. 그런데 어두운 방에서 빛을 볼 때 부르는 `resolveSightTraits`(`ws/roomViewSources.ts`)는 P-flag를 따로 한 번 더 합성한다.
- 어두운 방의 관찰자가 실명이면 시야 특성이 결과에 쓰이지 않는데도 먼저 구한다. `judgeSight`에 값을 넘기려고 미리 계산하기 때문이다.
- 어둠을 보는 종족(엘프·드워프)이나 직업(초인 이상)은 빛이 없어도 방을 본다. 그런데 이 판정이 방의 모든 점유자에게 빛이 있는지 돌아본 뒤에 있다.
- `world/roomSight.ts`의 `roomHasFlag`는 `world/door.ts`의 `hasFlag`와 같은 함수다. 받는 배열의 `readonly` 여부만 다르다.
- `world/roomView.ts`의 주석 두 곳은 DM 투명의 남은 일을 #129로 적는다. 기준 문서는 #206으로 적는다. `world-view.md`는 `EventLog`가 방을 이름과 번호로 표시한다고만 적고 가려진 방을 적지 않았다.

### 1.2 Purpose

사람이 많은 어두운 방에서 이동과 전투 때마다 드는 계산을 줄인다.

## 2. Goals

- **G1**: 한 번의 전송 안에서 캐릭터 한 명의 P-flag를 한 번만 합성한다. 어두운 방에서도 같다.
- **G2**: 실명인 관찰자의 시야 특성을 구하지 않는다. 다른 관찰자나 빛 판정이 필요로 할 때만 구한다.
- **G3**: 어둠을 보는 종족이나 직업의 관찰자 때문에 다른 점유자의 빛을 돌아보지 않는다.
- **G4**: 계산이 던지지 않는 모든 입력에서 관찰자가 받는 방 뷰가 지금과 같다. 던지는 경우는 D2를 따른다.
- **G5**: 같은 비트 판정 함수가 하나만 있고, 주석과 기준 문서가 §1.1의 두 곳에서 맞다.

## 3. Architecture

### 3.1 P-flag를 넘겨받는다 (G1)

`RoomViewSources.resolveSightTraits`가 캐릭터 id와 함께 그 캐릭터의 합성된 P-flag를 받는다. 투영기가 기억해 둔 값을 넘긴다. `createRoomViewSources`의 구현은 P-flag를 합성하지 않고 받은 값으로 빛을 판정한다. 등록되지 않은 캐릭터의 결과는 지금과 같다. 이 함수를 직접 부르는 곳은 투영기뿐이고, 나머지는 참조를 전달만 한다.

### 3.2 판정 순서 (G2, G3)

`judgeSight`는 관찰자의 시야 특성을 값 대신 함수로 받아 필요할 때 부른다. 순서는 실명 → 밝은 방 → 관찰자의 빛 → 관찰자의 종족·직업 → 다른 점유자의 빛 → 어두움이다. 원본(`room.c:520-547`)은 다른 점유자의 빛을 종족·직업보다 먼저 보지만, 둘 다 결과가 "보인다"이고 부수 효과가 없어 순서를 바꿔도 결과가 같다. 주석에 원본의 순서와 바꾼 까닭을 적는다.

밝은 방에서 시야 특성을 구하지 않는 지금 동작은 함수로 받으면 그대로 지켜진다. 그 때문에 두었던 빈 특성 값이 쓰이지 않게 되면 지운다.

### 3.3 정리 (G5)

`door.ts`의 `hasFlag`가 `readonly number[]`를 받게 하고 `roomSight.ts`가 그것을 쓴다. `roomView.ts` 주석의 DM 투명 항목은 #206으로 적는다. `world-view.md`에 가려진 방이 이벤트 기록에 어떻게 표시되는지 지금 동작대로 적는다. 시야 판정 순서를 적은 곳을 모두 새 순서로 맞춘다: `roomView.ts`의 머리 주석(광원·실명 게이트)과 `createRoomViewProjector` 주석, `world-view.md`의 광원·실명 게이트 절과 결정 표.

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| D1 P-flag를 넘기는 방식 | 인자로 넘긴다 | 기억 장치는 투영기에 이미 있다. 전송을 넘겨 기억하면 만료된 은신과 투명이 남는다 |
| D2 판정이 던질 때 | 부르지 않게 된 계산의 오류는 그 관찰자에게 더는 나지 않는다 | 결과에 쓰이지 않는 값 때문에 방을 못 보던 경우가 줄 뿐이다. 관찰자 본인의 P-flag 합성이 던지면 지금처럼 던진다 |
| D3 가려진 뷰의 스키마 검사 | 넣지 않는다 | 서버 생성 함수가 보장하고 `roomView.ts`(shared) 주석이 그렇게 정했다. 넣으면 와이어가 바뀐다 |

## 5. Non-goals

- 전송 사이의 기억, P-flag 합성 자체의 최적화
- 와이어 스키마, 프로토콜 번호, 클라이언트 코드
- 800줄을 넘은 테스트 파일 나누기(#317에 남긴다)

## 6. Open Questions

없음.

## 7. Related Documents

- 이슈 #317
- `docs/specs/world-view.md`, `docs/specs/movement-rooms.md`
- `packages/server/src/world/roomView.ts`, `packages/server/src/world/roomSight.ts`, `packages/server/src/ws/roomViewSources.ts`, `packages/server/src/world/door.ts`
- 원본: `legacy/muhan/src/room.c:520-547`, `legacy/muhan/src/player.c:1404-1430`
