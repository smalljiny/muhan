# 큰 클라이언트 테스트 분할과 낡은 설명 정정 Spec

**Status**: Draft
**Date**: 2026-12-23
**Author**: @mario
**Issue**: #354

> **Scope**: 800줄을 넘은 클라이언트 테스트 두 파일을 나누고, 핵심 동사 property 테스트의 판정을 생성기에서 떼고, 낡은 주석과 기준 문서를 실제와 맞춘다. 제품 코드의 동작은 바뀌지 않는다.

## 1. Overview

### 1.1 Background

- `packages/client/src/components/describeEvent.test.ts`는 940줄, `packages/client/src/transport/wsClient.test.ts`는 993줄이다. 파일 상한은 800줄이다.
- `interpretCommandLine.coreVerbs.property.test.ts`는 숨기 동사인지를 `line.split(' ').at(-1)`로 다시 계산한다. 생성기가 공백 하나로 잇는다는 사실에 기댄 판정이다.
- `interpretCoreVerbCommand.test.ts`의 머리 주석은 인자 있는 동사만 말하지만, 파일은 인자 없는 동사도 다룬다.
- `describeEvent.ts`의 머리 주석은 `describeTeachEvent.ts`가 맡는 이벤트로 셋만 적었다. `progress:studied`도 그 파일이 그린다.
- `docs/specs/items-equipment.md`는 입력란의 `inventory:list` 입력을 아직 보류로 적었고, `interpretCommandLine.ts` 행의 핸들러 목록에 핵심 동사가 없다. 둘 다 이미 연결됐다.
- DM 투명(PDMINV)의 남은 일을 #129가 맡는다고 적은 곳이 남아 있다. #129는 광원·실명만 구현하고 닫혔고, DM 투명은 #206의 몫이다.
- `docs/specs/social-chat.md`는 현재 프로토콜 번호를 49라고 적었다. 실제는 82다.

### 1.2 Purpose

#354와 #317을 닫고, PR #454에서 넘긴 문서 오류를 고친다.

### 1.3 Coupling Rationale

모두 테스트, 주석, 문서이고 항목마다 작다. 주제마다 커밋을 나누어 따로 되돌릴 수 있게 하고 검증과 리뷰는 한 번에 한다.

## 2. Goals

- **G1**: 두 큰 테스트 파일과 나눈 파일이 모두 400줄 미만이다. 테스트 사례의 이름과 수는 그대로다.
- **G2**: 핵심 동사 property 테스트가 숨기 동사인지를 생성기가 고른 동사로 판정한다.
- **G3**: 주석과 기준 문서가 실제 동작, 담당 이슈와 맞는다.

## 3. Architecture

### 3.1 테스트 분할 (G1)

최상위 `describe` 블록을 통째로 옮긴다. 이름과 본문은 바꾸지 않는다. 블록 안에서만 쓰는 상수는 함께 간다.

| 새 파일(`packages/client/src/`) | 옮기는 블록 |
|---|---|
| `components/describeEvent.combat.test.ts` | `combat:round`, `combat:observed`, `combat:aggro`, `combat:flee`, `PvP events` |
| `components/describeEvent.magic.test.ts` | `magic events`, `support spell events` |
| `transport/wsClient.lastError.test.ts` | `lastError lifetime`, `dismissError` |
| `transport/wsClient.room.test.ts` | `room state`, `world:presence` |
| `transport/wsClient.validation.test.ts` | `send validation`, `sendEcho`, `receive validation` |

나머지 블록은 원래 파일에 남는다. 파일 수준의 `afterEach`가 필요한 새 파일에는 같은 것을 둔다.

### 3.2 핵심 동사 property (G2)

`sentenceOf`가 문장만이 아니라 `[문장, 고른 동사]`를 돌려준다. 세 property는 튜플을 받아 쓰고, 숨기 판정은 고른 동사가 `HIDE_VERBS`에 있는지로 한다. 생성하는 문장의 분포와 `numRuns`는 바꾸지 않는다.

### 3.3 주석과 문서 (G3)

- `interpretCoreVerbCommand.test.ts`의 머리 주석에 인자 없는 동사(수련, 도망, 숨어, 잠력격발, 소지품)를 더한다.
- `describeEvent.ts`의 머리 주석에서 `describeTeachEvent.ts`가 맡는 목록에 `progress:studied`를 더한다.
- `items-equipment.md`: `interpretCommandLine.ts` 행의 핸들러 목록은 이 문서가 다루는 물건 동사만 남기고 전체 표는 `command-line-verbs.md`가 기준이라고 적는다. 보류 목록에서 `inventory:list` 입력을 빼고, 그 괄호 안에 있던 송신 경로 설명은 연결된 것으로 옮긴다.
- DM 투명의 남은 일을 #129라고 적은 곳을 #206으로 바꾼다. 대상은 아래와 같다.

| 위치 | 비고 |
|---|---|
| `packages/server/src/group/followRules.ts`, `world/roomTargetResolvers.ts`, `world/presence.ts`(두 곳), `world/occupantVisibility.ts`, `ws/presenceBroadcaster.ts` | 주석 |
| `packages/server/src/world/presence.test.ts`(두 곳), `world/occupantVisibility.test.ts` | 사례 이름과 주석 |
| `docs/specs/follow-group.md`, `character-flags.md`, `transport-protocol.md`(PDMINV를 말하는 두 곳) | 링크 주소도 함께 |

  광원·실명을 가리키는 #129와, 출구 이름 노출을 그대로 두기로 한 기록(`movement-rooms.md`)은 맞으므로 두고, 다른 문장은 바꾸지 않는다.
- `social-chat.md`의 머리글에서 현재 프로토콜 번호를 지운다. 번호는 `transport-protocol.md`에만 적는다.

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| D1 나머지 큰 테스트 파일 | 다루지 않는다 | 서버의 저장·세션 테스트 등 여러 개다. 이슈가 가리킨 두 파일만 한다. `move.test.ts`는 이미 나뉘었다 |
| D2 숨기 판정 | 토크나이저를 부르지 않고 고른 동사를 함께 넘긴다 | 검사 대상과 같은 토크나이저로 판정하면 토크나이저의 오류를 함께 놓친다 |
| D3 #354의 `say` 표기 | 바꾸지 않는다 | 말하기가 입력란에 연결되면서 passthrough 표의 `say` 행이 없어졌고, 말하기 절이 작은따옴표를 이미 적는다 |
| D4 프로토콜 번호 | 올리지 않는다 | 와이어가 바뀌지 않는다 |

## 5. Non-goals

- 제품 코드의 동작, 와이어, 저장 형식
- DM 투명의 구현
- 기준 문서의 분할

## 6. Open Questions

없음.

## 7. Related Documents

- 이슈 #354, #317, #129, #206
- `docs/specs/command-line-verbs.md`, `docs/specs/items-equipment.md`
