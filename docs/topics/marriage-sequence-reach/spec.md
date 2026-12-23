# 결혼 순서 테스트의 도달 보장 Spec

**Status**: Draft
**Date**: 2026-12-24
**Author**: @mario
**Issue**: #473

> **Scope**: `marriageSequence.property.test.ts`의 도달 확인이 seed에 따라 실패하지 않게, 확인하는 경로를 반드시 밟는 정해진 순서를 함께 돌린다. 제품 코드는 바꾸지 않는다.

## 1. Overview

### 1.1 Background

- 이 테스트는 3~6명이 아무 순서로 결혼, 이혼, 사랑말, 접속 전환을 해도 다섯 불변식이 지켜지는지 200회 본다. 끝에는 여섯 경로에 한 번은 닿았는지 확인한다: `accepted`, `divorceRequested`, `divorced`, `sent`, `spouseOffline`, `requestedAfterLookup`.
- seed 698454477에서는 `spouseOffline`에 한 번도 닿지 않아 실패한다. 두 번 돌려 두 번 모두 실패했다. seed 1~60은 모두 통과했다. 불변식이 깨진 것은 아니다.
- CI는 실행마다 seed를 새로 뽑으므로, 이 테스트와 무관한 PR의 CI도 드물게 막힌다.
- `docs/specs/property-testing.md`의 "CI 비-vacuity 카운터"가 이미 이 문제의 규칙을 정한다. 경로는 fast-check `examples`로 보장하고, 무작위 횟수는 유지하며, 빈 카운터는 `expectAllSeen`으로 모두 알린다. 이 테스트만 `examples` 없이 순서의 운에 기댄다.

### 1.2 미리 확인한 것

- `fc.commands`를 쓰는 property에도 `examples`로 명령 객체의 배열을 그대로 넘길 수 있다(fast-check, 이 저장소에 설치된 판). `fc.asyncModelRun`이 배열을 순서대로 실행한다.
- 예시에서 실패하면 fast-check가 그 배열을 `toString`으로 보여 준다.

### 1.3 Purpose

도달 확인의 뜻을 지키면서, 결과가 seed에 좌우되지 않게 한다.

## 2. Goals

- **G1**: 여섯 경로를 정해진 순서가 모두 밟는다. 무작위 순서가 한 번도 닿지 않는 seed에서도 도달 확인이 통과한다.
- **G2**: 무작위 200회와 다섯 불변식의 검사는 그대로다.

## 3. Architecture

### 3.1 정해진 순서 (G1)

- 명령을 만드는 `step` 도우미가 정해진 `pick`으로도 `Step`을 만들 수 있게 한다. 같은 종류의 명령을 무작위 쪽과 예시 쪽이 함께 쓴다. 선택지와 실행 코드를 두 벌 두지 않는다.
- 예시는 남녀 한 쌍으로 다음을 밟는다. 순서를 하나로 이을지 나눌지는 구현에서 정하되, 저마다 어느 경로를 밟는지 이름이나 주석으로 적는다.

| 경로 | 밟는 순서 |
|---|---|
| `accepted` | 청혼 → 수락 |
| `sent` | 결혼한 뒤 둘 다 접속한 채 사랑말 |
| `spouseOffline` | 결혼한 뒤 배우자가 나가고 이혼 → 조회 완료 |
| `requestedAfterLookup` | 결혼한 뒤 이름을 조회하는 사이 배우자가 돌아온다 |
| `divorceRequested`, `divorced` | 결혼한 뒤 이혼 신청 → 이혼 수락 |

- 예시의 명령이 `check`에서 걸러져 조용히 빠지면 예시가 경로를 놓친다. 그래서 예시만 돌려(`numRuns: examples.length`) 여섯 카운터가 모두 1 이상인지 구현할 때 확인하고 기록한다. `property-testing.md`가 정한 방법이며 CI 테스트로 두지 않는다.

### 3.2 실행 횟수와 단언 (G1, G2)

- `numRuns`는 `200 + examples.length`다.
- 카운터는 여섯 이름을 0으로 시작하는 `type`으로 두고 `expectAllSeen(…, seed)`로 확인한다. 지금처럼 카운터마다 따로 단언하지 않는다. 여섯 밖의 결과를 세던 것이 다른 곳에서 쓰이지 않으면 함께 정리한다.
- `finishLookups`가 `divorceRequested`의 증가로 `requestedAfterLookup`을 세는 방법은 그대로다.
- 다섯 불변식, 명령 열 종류, 최대 명령 수 40은 바꾸지 않는다.

### 3.3 확인

- `FC_SEED=698454477`로 고치기 전에는 실패하고 고친 뒤에는 통과한다.
- 고친 뒤 여러 seed로 돌려 모두 통과한다.

### 3.4 기준 문서

`docs/specs/property-testing.md`에서, 이 테스트가 카운터를 따로 단언하는 예외라고 적은 말을 지우고 규칙을 따르는 테스트로 적는다. `fc.commands`에는 명령 배열을 예시로 넘긴다는 한 줄을 더한다.

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| D1 방법 | 정해진 순서를 `examples`로 함께 돌린다 | 저장소의 기존 규칙이다. 횟수를 늘리면 실패 확률이 줄 뿐 0이 아니고, seed를 고정하면 탐색이 사라진다 |
| D2 여섯 경로 모두 | 실패한 `spouseOffline`만 넣지 않는다 | 나머지도 같은 운에 기댄다. 규칙은 카운터마다 예시를 요구한다 |
| D3 도달 확인은 남긴다 | 지우지 않는다 | 생성기가 바뀌어 불변식이 빈 상태만 보게 되는 일을 잡는 안전망이다 |

## 5. Non-goals

- 결혼 제품 코드의 변경
- 다른 property 테스트의 정리. `ws/playTimeWiring`은 이미 `examples`를 쓰므로 단언 방법이 달라도 흔들리지 않는다
- 명령 종류나 무작위 분포의 조정

## 6. Open Questions

없음.

## 7. Related Documents

- 이슈 #473, #323
- `docs/specs/property-testing.md`, `docs/specs/marriage.md`
