# 방 훅의 오류가 이동을 반쯤 끝내지 않게 하기 Spec

**Status**: Draft
**Date**: 2026-12-23
**Author**: @mario
**Issue**: #415

> **Scope**: 방에 들어가고 나올 때 부르는 월드 훅이 던져도 사람의 점유와 저장되는 위치가 어긋나지 않게 한다. 축지법·저주해소 이식 뒤에 낡은 주석과 로그 문구도 고친다. 이동 규칙과 와이어는 바꾸지 않는다.

## 1. Overview

### 1.1 Background

방을 옮기는 공용 함수(`world/tryMove.ts`의 `relocateOccupant`)는 이 순서로 돈다.

> 떠남 방송 → 출발 방 점유 제거 → `onRoomLeft` → 도착 방 점유 추가 → 도착 방송 → `onRoomEntered`

문서의 `currentRoom`은 이 함수가 돌아온 뒤에 호출자가 바꾸고 저장 표시한다. 방송기는 던지지 않지만 두 훅(`world/worldRuntime.ts`)은 방 활성화, 몬스터 리스폰, 출구 재설정을 하므로 던질 수 있다. 던지면 다음과 같이 된다.

| 던진 훅 | 결과 |
|---|---|
| `onRoomLeft` | 어느 방에도 점유가 없고 `currentRoom`은 출발 방이다 |
| `onRoomEntered` | 점유는 도착 방인데 `currentRoom`은 출발 방이다. 저장도 출발 방으로 된다 |

걷기, 들어가기, 도망(자동 도주 포함), 귀환, 축지법(시전·아이템·대화), 초인의 돌이 모두 같은 함수와 같은 훅을 쓴다. 접속 처리(`world/liveCharacterEntry.ts`)도 같은 훅을 부르며, 나갈 때 던지면 점유는 지워졌는데 라이브 엔트리가 남는다.

사망 처리(`ws/assembleDeathSeams.ts`)는 이미 두 훅을 격리한다. 실제로 던지는 입력은 확인되지 않았다.

### 1.2 Purpose

방 하나의 데이터 문제가 그 방에 들어간 사람의 위치를 망가뜨리지 않게 한다.

### 1.3 Coupling Rationale

낡은 주석 둘은 같은 이슈에 있고 이동 코드 곁의 문구다. 동작이 바뀌지 않아 함께 고친다.

## 2. Goals

- **G1**: 훅이 던져도 이동이 끝까지 된다. 점유, `currentRoom`, 저장 표시가 모두 도착 방을 가리키고 이동한 사람은 도착 방 화면을 받는다. §1.1의 모든 이동에 적용된다.
- **G2**: 접속하고 나갈 때 훅이 던져도 접속과 해제가 끝까지 된다. 나간 뒤 점유와 라이브 엔트리가 모두 없다.
- **G3**: 던진 훅마다 오류 로그를 한 건 남긴다. 어느 훅이고 어느 방, 누구의 이동인지 알 수 있다.
- **G4**: 훅이 던지지 않으면 호출 순서와 동작이 지금과 같다.
- **G5**: 지원 주문의 수와 대화 응답 뒤 처리를 적은 주석·로그 문구가 지금 코드와 맞는다.

## 3. Architecture

### 3.1 훅 격리 (G1~G4)

라이브 월드 조립(`ws/liveWorldWiring.ts`)이 받은 두 훅을 한 번 감싸고, 감싼 훅을 이동 의존(`tryMoveDeps`)과 접속 코어에 함께 넣는다. 이동 명령들은 모두 `tryMoveDeps`를 나눠 쓰므로 호출자를 고치지 않는다.

감싸는 함수는 `ws/`의 새 파일에 두고 `ws/isolate.ts`의 `isolateCall`과 `safeLogError`를 쓴다. 로그에는 훅 이름, 방 번호, 캐릭터 id를 싣는다. 로그가 던져도 이동은 계속한다.

`relocateOccupant`와 호출자의 순서는 바꾸지 않는다. 사망 처리는 자기 격리를 그대로 쓴다.

### 3.2 던진 훅이 남기는 것

훅이 중간에 던지면 그 방의 활성화, 리스폰, 출구 재설정 가운데 뒤의 것이 빠질 수 있다. 되돌리거나 다시 부르지 않는다. 다음 입장이 다시 부른다. 사망 처리와 같은 한계다.

### 3.3 문구 (G5)

- `ws/castGates.ts`의 지원 주문 수: 회복·치유 8종에 저주해소·축지법을 더해 10종으로 적는다.
- `ws/handlers/talk.ts`의 `afterResponse` 설명, 그 앞의 주석, 송신 실패 로그 문구: 사망 처리와 대화 축지법의 이동을 함께 가리키게 한다.

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| D1 격리하는 자리 | 조립부 한 곳 | 이동 함수마다 로거를 넘기지 않아도 되고, 새 이동 경로도 저절로 보호된다 |
| D2 되돌리지 않는다 | 이동을 끝낸다 | 방송이 이미 나갔고, 되돌리다 또 던질 수 있다. 사망 처리와 같은 방식이다 |
| D3 접속도 포함 | 같은 훅을 넣는다 | 원인이 같고, 나갈 때 남는 엔트리는 다음 접속을 방해할 수 있다 |

## 5. Non-goals

- 훅이 하는 일(활성화, 리스폰, 출구 재설정)의 오류를 고치거나 다시 시도하기
- 이동 뒤 라이브 엔트리가 사라지는 조립 오류의 처리(기존의 알려진 한계)
- 도착 방 화면을 만들다 나는 오류의 격리(위치는 이미 맞다)
- 이동 규칙, 문구, 와이어, 프로토콜 번호

## 6. Open Questions

없음.

## 7. Related Documents

- `docs/specs/movement-rooms.md`, `docs/specs/live-world-foundation.md`
- `packages/server/src/world/tryMove.ts`, `packages/server/src/world/worldRuntime.ts`, `packages/server/src/world/liveCharacterEntry.ts`, `packages/server/src/ws/liveWorldWiring.ts`, `packages/server/src/ws/assembleDeathSeams.ts`
