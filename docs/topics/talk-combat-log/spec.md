# 몬스터 대화의 공격과 주문을 전투 줄로 분류 Spec

**Status**: Draft
**Date**: 2026-12-24
**Author**: @mario
**Issue**: #407 (partial)

> **Scope**: 몬스터가 대화 끝에 공격하거나 주문을 건 줄을 로그의 전투 탭에도 보이고, 결과에 맞는 이름과 색을 쓴다. 클라이언트만 바꾼다.

## 1. Overview

### 1.1 Background

- 몬스터에게 말을 걸면 몬스터가 공격을 시작하거나 주문을 걸 수 있다. 결과는 `talk:replied`(본인)와 `talk:observed`(같은 방의 다른 사람)의 `action`에 실린다.
- 로그의 분류는 이벤트 타입만 보고 이 둘을 모두 `알림`으로 정한다. 전투 탭을 보던 사람은 대화 주문으로 입은 피해나 디버프, 공격이 시작된 것을 보지 못한다. 색도 보통 알림과 같다.

### 1.2 Purpose

전투 탭만 보고도 대화로 시작된 싸움과 입은 피해를 알 수 있게 한다.

## 2. Goals

- **G1**: 대화의 행동이 공격 시작이거나 걸린 주문이면 그 줄이 전투 탭에도 보인다.
- **G2**: 그 줄의 이름과 색이 같은 결과의 보통 전투 줄과 같다.
- **G3**: 나머지 대화 줄은 지금처럼 전체 탭에만 `알림`으로 보인다.

## 3. Architecture

### 3.1 분류

`action`으로 정한다. 줄 하나를 나누지 않는다. 몬스터의 대답과 행동은 지금처럼 한 줄이고, 줄 전체가 아래 분류를 쓴다.

| `action` | 본인(`talk:replied`) | 다른 사람(`talk:observed`) | 견주는 이벤트 |
|---|---|---|---|
| `attack` | 피격 | 공격 | `combat:aggro` |
| `cast` 공격 주문 | 피격. 내가 죽어도 피격이다 | 주문. 죽었으면 처치 | `magic:pvpReceived`, `magic:pvpObserved` |
| `cast` 디버프 | 피격 | 주문 | `magic:debuffReceived`, `magic:debuffObserved` |
| `cast` 지원 중 체력을 되돌리는 것(`heal`, `fullHeal`, `restore`) | 회복 | 주문 | `magic:received`, `magic:observed` |
| `cast` 나머지 지원, 버프, 발광 | 주문 | 주문 | `magic:received`, `magic:buffReceived` |
| `castRefused`, `castApology`, `social`, `given`, `giveRefused`, 없음 | 알림 | 알림 | |

- 처치 줄을 굵게 쓰는 규칙(`isEmphasized`)은 그대로 따른다.
- 문구, 채널 표시, 띄운 오류를 지우는 규칙은 바꾸지 않는다.

### 3.2 코드

- 전투 줄인지는 지금처럼 `combatLogFilter.ts`의 `isCombatLogEvent` 하나가 정한다. 타입 표만으로 정할 수 없는 두 대화 이벤트만 `action`을 본다.
- 이름은 `logCategory.ts`의 처치, 피격, 회복, 주문 판정에 두 이벤트의 갈래를 더해 정한다. 주문은 지금 타입 이름이 `magic:`으로 시작하는지만 본다. 순서(처치 → 피격 → 회복 → 주문 → 공격)는 그대로다.
- `action`과 주문 결과의 종류가 늘면 빠진 갈래가 컴파일 오류로 드러나게 한다.

### 3.3 기준 문서

`docs/specs/monster-talk.md`의 전투 탭 설명 두 곳(와이어 절, 알려진 차이)을 고친다. 구현할 때 로그 분류를 적은 다른 기준 문서에 같은 설명이 있으면 함께 고친다.

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| D1 줄을 나누지 않는다 | 대답과 행동을 한 줄로 둔다 | 대답이 싸움의 까닭이다. 전투 탭에서도 함께 보이는 편이 읽기 쉽다 |
| D2 이로운 주문도 전투 탭 | 넣는다 | 다른 사람이 걸어 준 지원과 버프도 전투 탭에 보인다 |
| D3 거절과 사과 | 알림으로 둔다 | 일어난 일이 없다. 다른 주문 거부도 전투 줄이 아니다 |

## 5. Non-goals

- 프로토콜과 서버
- 투명한 몬스터의 이름을 가리는 것(정책을 먼저 정한다)
- 대화 주문의 대기시간

## 6. Open Questions

없음.

## 7. Related Documents

- 이슈 #407
- `docs/specs/monster-talk.md`, `docs/specs/transport-shell.md`
