# 배운 주문 목록 이벤트 Spec

**Status**: Draft
**Date**: 2026-12-24
**Author**: @mario
**Issue**: #507 (partial)

> **Scope**: 서버가 캐릭터가 배운 주문의 이름, 묶음, 드는 도력, 걸 수 있는 대상을 이벤트로 보낸다. 화면은 만들지 않는다.

## 1. Overview

### 1.1 Background

- 주문 서랍은 배운 주문을 묶음별로 놓고, 드는 도력을 적고, 걸 수 있는 대상을 고르게 한다(`DESIGN.md`). 이 데이터를 보내는 이벤트가 없다.
- `progress:studied`와 `progress:learned`는 배운 주문의 비트마스크를 싣지만, 입장할 때는 오지 않고 도력과 대상도 없다.
- 드는 도력은 서버의 주문 표(`spellFamilyOf`)에 고정값으로 있다. 주문 56종 가운데 50종이 표에 있고, 빙의, 귀환, 소환, 추적, 천리안, 전송은 효과가 없어 거절된다.

### 1.2 Purpose

클라이언트가 주문의 규칙을 따로 갖지 않고도 서랍을 그릴 수 있게 한다.

## 2. Goals

- **G1**: 게임에 들어가면(이어서 들어올 때 포함) 배운 주문의 목록을 받는다. 배운 주문이 없으면 빈 목록을 받는다.
- **G2**: 연마나 전수로 주문을 배우면 배운 사람이 새 목록을 받는다.
- **G3**: 목록에는 지금 걸 수 있는 종류의 주문만 있고, 주문마다 이름, 묶음, 드는 도력, 걸 수 있는 대상이 있다.
- **G4**: 도력과 대상은 시전을 판정하는 표에서 나온다. 따로 적은 값이 없다.

## 3. Architecture

### 3.1 와이어 (`packages/shared/src/protocol`)

이벤트 `character:spells`를 더하고 프로토콜 번호를 하나 올린다.

| 필드 | 값 |
|---|---|
| `spells` | 최대 56개의 배열. 원소는 아래 네 필드 |
| `name` | 주문의 한글 이름. `progress:cast.spell`에 그대로 넣을 수 있다 |
| `group` | `attack`, `heal`, `aid` |
| `manaCost` | 0 이상의 정수 |
| `targets` | `self`, `creature`, `player` 가운데 하나 이상. 겹치지 않는다 |

다른 상태 이벤트처럼 모르는 키를 거부하고 `correlationId`를 싣지 않는다. `name`은 한 글자 이상이다.

### 3.2 목록 만들기 (`packages/server/src/ws/characterSpellsEvent.ts`)

캐릭터의 `spells`를 받아 이벤트를 만드는 순수 함수다. 주문 번호 순서로 배운 주문을 돌며 `spellFamilyOf`로 표의 행을 찾는다. 행이 없는 주문은 뺀다.

| 갈래 | `group` | `targets` |
|---|---|---|
| 공격 | `attack` | `creature`, `player` |
| 디버프 | `attack` | `creature`, `player` |
| 지원, 대상 하나(`single`) | `heal`. 축지법(`effect.kind`가 `teleport`)은 `aid` | `self`, `player` |
| 지원, 방 전체(`room`) | `heal` | `self` |
| 지원, 도력반(`restore`) | `heal` | `player` |
| 버프, 자신이나 사람(`selfOrPlayer`) | `aid` | `self`, `player` |
| 버프, 자신만(`selfOnly`) | `aid` | `self` |

### 3.3 보내는 때

배운 주문이 바뀐 것을 알리는 이벤트 바로 뒤에, `character:stats`보다 앞에 보낸다.

| 때 | 차례 |
|---|---|
| 입장 | `world:room`, `inventory:snapshot`, `character:spells`, `character:stats` |
| 연마의 응답 | `progress:studied`, `character:spells`, `character:stats` |
| 남에게 전수 | 배운 사람에게 `progress:learned`, `character:spells`. 가르친 사람의 응답은 `progress:taught` 그대로다 |
| 자신에게 전수 | 응답이 `progress:learned`, `character:spells`, `progress:taught` |

배운 사람에게 보내기가 실패해도 전수는 되돌리지 않는다. 두 이벤트는 따로 격리해 하나가 실패해도 다른 하나를 보낸다.

### 3.4 클라이언트

새 이벤트를 받아도 로그에 줄이 생기지 않고, 표시 중인 오류도 지우지 않는다. 상태로 저장하는 일은 서랍을 만들 때 한다.

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| D1 새 이벤트 | `character:stats`에 넣지 않는다 | 스탯은 싸울 때마다 보낸다. 거의 바뀌지 않는 목록을 함께 실으면 낭비다 |
| D2 완성된 목록 | 비트마스크를 해석하게 하지 않고 이름, 도력, 대상을 싣는다 | 규칙이 서버의 표 하나에만 있어야 값이 갈리지 않는다 |
| D3 효과 없는 주문 | 뺀다 | 걸면 늘 거절된다. 배운 주문 전체는 정보 화면에 그대로 나온다 |
| D4 공격 주문의 자신 | `targets`에 넣지 않는다 | 걸 수는 있지만 자신이 다친다. 서랍에서 잘못 누르지 않게 한다. 글로 치면 지금처럼 된다 |
| D5 도력반의 자신 | `targets`에 넣지 않는다 | 운영자 등급만 자신에게 걸 수 있다 |
| D6 직업, 도력, 하루 횟수, 대련장 | 목록에서 거르지 않는다 | 때와 상황에 따라 바뀐다. 시전할 때 서버가 판정하고 까닭을 알린다 |
| D7 디버프의 묶음 | `attack` | 상대를 해치는 주문이고 대상도 공격 주문과 같다 |
| D8 입장할 때의 차례 | `character:stats`를 입장 뷰의 마지막 이벤트로 둔다 | 지금의 규약이고, 마지막 이벤트를 기다리는 테스트가 많다 |

## 5. Non-goals

- 주문 서랍의 화면과 주문 폼 빼기(다음 토픽)
- 주문의 규칙, 도력, 문구의 변경
- `progress:studied`와 `progress:learned`의 모양 변경
- 효과 없는 주문 여섯 종의 구현

## 6. Open Questions

없음.

## 7. Related Documents

- 이슈 #507, #459
- `docs/specs/magic-progression.md`, `protocol-events.md`, `protocol-history.md`, `transport-protocol.md`, `DESIGN.md`의 데이터 차이 표. 구현이 끝나면 고친다
