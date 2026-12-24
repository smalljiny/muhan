# 몬스터 대화 주문 코드 정리 Spec

**Status**: Draft
**Date**: 2026-12-24
**Author**: @mario
**Issue**: #407 (partial)

> **Scope**: 플레이어와 몬스터의 시전 게이트 판정을 하나로 합치고, 대화 핸들러가 같은 플래그를 두 번 구하지 않게 한다. 동작은 바꾸지 않는다. 서버와 shared의 import 한 줄만 바꾼다.

## 1. Overview

### 1.1 Background

- 지원, 디버프, 버프 주문의 단계 판정(마나, 클래스, 습득)이 두 벌이다. 플레이어 쪽은 `ws/castGates.ts`, `ws/debuffCastGates.ts`, `ws/buffCastGates.ts`에 있고, 몬스터 쪽은 `talk/monsterCast.ts`에 같은 `switch`가 다시 있다. `talk/`이 `ws/`를 import할 수 없어 복사했다. 한쪽만 고치면 플레이어와 몬스터의 규칙이 갈라진다.
- 대화 핸들러는 은신을 푼 뒤의 행위자 플래그를 두 번 구한다. 판정에 쓰는 `flags`와 관찰자 통지에 쓰는 `observedFlags`다. 제품에서는 같은 문서와 시각이라 투명 여부가 같다. 테스트의 스텁이 라이브 문서와 다른 값을 주는 곳이 있어 나뉜 채로 두었다.
- 같은 모듈에서 나뉜 import가 세 파일에 있고, `talk.actions.test.ts`는 저장소의 서식과 다르다.

### 1.2 Purpose

게이트 규칙을 한 곳에서 고치게 하고, 대화 핸들러를 읽을 때 두 플래그가 다른지 따지지 않게 한다.

### 1.3 Coupling Rationale

모두 #407의 정리 항목이고 같은 대화 주문 코드를 만진다. 나누면 같은 파일을 여러 번 리뷰한다.

## 2. Goals

- **G1**: 지원, 디버프, 버프의 단계 판정이 저장소에 하나씩만 있고 플레이어와 몬스터가 함께 쓴다.
- **G2**: 대화 핸들러의 행위자 플래그가 하나다.
- **G3**: 같은 모듈의 나뉜 import와 어긋난 서식을 바로잡는다.
- **G4**: 명령의 결과, 문구, 이벤트, 굴림의 순서가 바뀌지 않는다.

## 3. Architecture

### 3.1 단계 판정

- `magic/`에 새 모듈을 두고 단계 판정 셋(`passesSupportStep`, `passesDebuffStep`, 버프의 단계 판정)과 디버프의 클래스 하한 판정을 옮긴다. 인자의 순서와 뜻은 지금 플레이어 쪽과 같다. `magic/`은 `ws/`와 `talk/`를 import하지 않는다.
- `ws/`의 게이트는 이 판정을 부르고 거부 문구를 고르는 일만 한다. 문구 표, 아이템 사전 게이트, 다른 내보내는 이름은 그대로 둔다. 옮긴 `passesSupportStep`과 `passesDebuffStep`은 `ws/`에서 다시 내보내지 않고, 쓰는 곳이 새 모듈에서 가져온다.
- `talk/monsterCast.ts`는 `gateOrder`를 돌며 같은 판정을 부른다. 공격 주문의 마나와 습득 두 단계는 지금처럼 둔다.
- 디버프의 대련장 단계는 방의 플래그를 읽는다. 몬스터의 계획 입력에 방 플래그를 더해 같은 판정을 부르고, 지금의 "판정할 수 없다"는 예외를 없앤다. 대화로 쓰는 디버프 셋(혼동, 실명, 공포)에는 이 단계가 없어 결과가 달라지지 않는다.
- 클래스 단계에 `minClass`가 없는 표 오류는 지금처럼 던진다. 문구는 플레이어 쪽의 `DEBUFF_CAST_RULES …`로 통일한다. 사용자에게 보이지 않는 내부 오류다.

### 3.2 행위자 플래그

- `TalkScene`에서 `observedFlags`를 없애고 관찰자 통지도 `flags`를 쓴다. 주문이 걸리기 전에 구한 값이라, 대화 중에 은둔법이 걸려도 관찰자는 지금처럼 그 대화를 본다.
- 스텁이 라이브 문서와 다른 투명 값을 주는 테스트는 라이브 문서의 버프로 투명하게 만든다. 이벤트를 확인하는 단언은 바꾸지 않는다.

### 3.3 import와 서식

- `ws/playerDeathNotice.ts`, `ws/handlers/talk.ts`, `packages/shared/src/protocol/talkEvents.ts`에서 같은 모듈을 두 번 부르는 import를 하나로 합친다.
- `ws/handlers/talk.actions.test.ts`를 prettier로 맞춘다. 다른 파일 전체를 다시 서식하지 않는다.

### 3.4 기준 문서

`magic.md`와 `monster-talk.md`에서 단계 판정의 위치와 대화 핸들러의 플래그를 설명하는 곳을 새 구조에 맞춘다. 고칠 문장이 없는 문서는 그대로 둔다.

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| D1 위치 | `magic/`에 둔다 | 규칙 표와 기본 판정이 이미 거기 있고, `ws/`와 `talk/`가 모두 import할 수 있다 |
| D2 합치는 범위 | 한 단계의 판정까지만 합친다 | 플레이어는 첫 실패의 문구가, 몬스터는 통과 여부만 필요하다. 순회까지 합치면 쓰지 않는 결과를 만든다 |
| D3 공격 주문 | 그대로 둔다 | 이미 기본 판정을 함께 쓰고 표에 `gateOrder`가 없다 |

## 5. Non-goals

- 투명 몬스터의 이름 노출, 대화 주문의 대기 시간(#407의 정책 항목)
- 주문의 확률, 비용, 문구, 표의 변경
- 프로토콜과 클라이언트

## 6. Open Questions

없음.

## 7. Related Documents

- 이슈 #407
- `docs/specs/magic.md`, `docs/specs/monster-talk.md`
