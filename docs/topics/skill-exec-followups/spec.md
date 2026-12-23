# 직업 기술 공통 모듈과 자기 강화 투영의 후속 정리 Spec

**Status**: Draft
**Date**: 2026-12-23
**Author**: @mario
**Issue**: #357

> **Scope**: 근접 기술과 대기 공유 기술이 함께 쓰는 실행 단계를 중립 이름의 모듈로 옮기고, 자기 강화의 두 투영 경로가 같은 값을 내는지 테스트로 고정하고, 이름과 로그 문구를 실제 역할에 맞춘다. 게임 동작과 와이어는 바뀌지 않는다.

## 1. Overview

### 1.1 Background

- 대기 공유 기술 핸들러(`ws/handlers/turnCooldownSkill.ts`)가 실행 단계를 `meleeSkillExecCommon.ts`에서, 몬스터 타격 단계 `strikeCreature`를 `meleeSkillCreature.ts`에서 가져온다. 두 파일과 그 함수 이름은 근접 기술을 가리킨다.
- `respondMeleeSkill`의 `result`는 `ServerEvent` 전체를 받는다. 기술 결과가 아닌 이벤트를 넘겨도 컴파일된다.
- `TurnCooldownTarget`이라는 이름이 둘이다. 하나는 판정 입력(`combat/turnCooldownSkill.ts`), 하나는 와이어 대상(`ws/handlers/turnCooldownSkillEvents.ts`)이다.
- 유효 능력치를 내는 길이 둘이다. `effectiveStatsAt`은 시각으로, `effectiveStatFromFlags`는 합성한 플래그로 활성 기술을 고른다. 둘이 같은 값을 내는지 직접 견주는 테스트가 없다.
- 만료 정리 루틴은 잠력격발과 자기 강화 다섯을 함께 다루는데 로그 문구는 모두 `upDmg 만료`로 시작한다. 효과를 끈 값의 타입 `UpDmgOff`도 자기 강화가 함께 쓴다.

### 1.2 Purpose

PR #355와 PR #333의 리뷰에서 남긴 LOW 항목을 닫는다.

### 1.3 Coupling Rationale

두 이슈(#357, #334)는 모두 직업 기술의 내부 정리이고 각각 작다. 이슈마다 Story와 커밋을 나누어 따로 되돌릴 수 있게 하고, 검증과 리뷰는 한 번에 한다.

## 2. Goals

- **G1**: 대기 공유 기술 핸들러가 `ws/handlers/meleeSkill*.ts`에서 아무것도 가져오지 않는다.
- **G2**: 기술 응답 함수는 근접 기술 결과와 대기 공유 기술 결과만 받는다. 다른 이벤트를 넘기면 컴파일되지 않는다.
- **G3**: `TurnCooldownTarget`은 판정 입력만 가리킨다.
- **G4**: 임의의 능력치, 자기 강화 상태, 시각에서 두 투영 경로가 다섯 능력치 모두 같은 값을 내는 것을 property 테스트가 확인한다.
- **G5**: 만료 정리의 로그 문구와 효과를 끈 값의 타입 이름이 잠력격발만 가리키지 않는다. `router.ts`의 `turnCooldownSkill`에 설명이 있고, 기준 문서의 모듈 위치가 맞다.

## 3. Architecture

### 3.1 중립 모듈 (G1)

`packages/server/src/ws/handlers/` 아래에서 옮긴다. 함수 본문은 바꾸지 않는다.

| 지금 | 뒤 |
|---|---|
| `meleeSkillExecCommon.ts` | `skillExecCommon.ts` |
| `meleeSkillExecCommon.generic.test.ts` | `skillExecCommon.test.ts` |
| `startMeleeSkill`·`rejectMeleeSkill`·`respondMeleeSkill` | `startSkill`·`rejectSkill`·`respondSkill` |
| `PreparedMeleeSkill`·`MeleeSkillAttacker` | `PreparedSkill`·`SkillExecAttacker` |
| `meleeSkillCreature.ts`의 `strikeCreature`·`CreatureStrike` | 새 파일 `skillStrike.ts` |

`skillStrike.ts`는 `skillExecCommon.ts`의 타입을 가져온다. 두 모듈은 `ws/handlers/meleeSkill*.ts`를 가져오지 않는다. 규칙 모듈 `combat/meleeSkill.ts`는 이 금지에 들지 않는다. `skillAttacker` 함수와 그것이 쓰는 `SkillAttacker` 타입의 import는 `skillExecCommon.ts`에 그대로 둔다(D6). 무기 숙련 성장 통지(`notifyWeaponGrowth`)는 근접 기술에만 있으므로 `meleeSkillCreature.ts`에 남는다. `MeleeSkillCommand` 타입과 그것을 쓰는 타입 매개변수 기본값도 `skillExecCommon.ts`에 그대로 둔다(D1).

### 3.2 응답 함수의 결과 타입 (G2)

`result`의 타입을 `Extract<ServerEvent, { type: 'skill:meleeResult' | 'skill:turnCooldownResult' }>`로 좁힌다. 이벤트 빌더 모듈을 가져오지 않고 `ServerEvent`에서 뽑으므로 의존이 늘지 않는다. 좁아진 것은 `@ts-expect-error`를 쓴 테스트로 고정한다.

### 3.3 와이어 대상의 이름 (G3)

`turnCooldownSkillEvents.ts`의 타입을 `TurnCooldownWireTarget`으로 바꾼다. 이 파일 안에서만 쓰는 이름이라 바뀌는 곳이 가장 적다.

### 3.4 두 투영 경로의 대조 (G4)

`packages/server/src/combat/selfBuffProjection.property.test.ts`를 새로 둔다. 임의의 base 능력치, 다섯 기술 각각의 상태(엔트리 없음, `until: null`, 숫자 `until`), 임의의 `now`로 문서를 만든다. 숫자 `until`은 `now`의 앞뒤와 같은 값이 고르게 나오도록 `now`에 -2~2를 더한 값에서도 뽑는다.

- 기대: `effectiveStatsAt(character, now)`의 다섯 값이 `composeCharacterFlags(character, now)`로 만든 플래그를 `effectiveStatFromFlags`에 넣어 얻은 다섯 값과 같다.
- 두 경로가 함께 틀리는 것은 이 테스트가 잡지 못한다. 가산 값은 기존 `selfBuffProjection.test.ts`가 원본 값으로 고정한다.

### 3.5 이름, 문구, 문서 (G5)

- `ws/upDmgExpiry.ts`와 `ws/upDmgExpiryWiring.ts`의 로그 문구에서 `upDmg 만료`를 `시한 기술 만료`로 바꾼다. 로그의 구조화 필드(`step`, `effect`, `consecutiveFailures`)는 그대로다. 기존 테스트가 옛 문구를 단언하면 그 문구만 새 값으로 고친다.
- `packages/shared/src/progression/upDmg.ts`의 `UpDmgOff`를 `TimedSkillOff`로 바꾼다. 자리는 그대로 두고, 두 효과가 함께 쓰는 값이라는 것을 주석에 적는다.
- `packages/server/src/character/flags.ts` 머리 주석의 비트 소유 표에 자기 강화 다섯 비트와 출처 `selfBuffs`를 더한다. 지금 표에는 `projectBuffFlags`가 세우는 이 비트들이 없다.
- `ws/router.ts`의 `turnCooldownSkill`에 한 줄 설명을 단다.
- `docs/specs/class-skills.md`의 두 소스 위치 표(테스트 행 포함)와 D14 행을 새 위치와 이름에 맞춘다.

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| D1 타입 매개변수 기본값 | `MeleeSkillCommand`를 그대로 둔다 | 근접 기술 호출처 여러 곳이 기본값에 기댄다. 지우면 주석만 늘고 막아 주는 오류가 없다 |
| D2 결과 타입을 매개변수로 두지 않는다 | 두 이벤트의 합집합으로 고정한다 | 이슈가 적은 `R extends ServerEvent = MeleeResultEvent`는 넘긴 값에서 `R`이 추론되어 아무 이벤트나 그대로 통과한다 |
| D3 #334의 할당·중복 파싱 | 바꾸지 않는다 | 느리다는 측정이 없다. `flags.ts`는 만료 경계에서 옛 값을 돌려줄 수 있어 캐시를 두지 않기로 정해 두었다 |
| D4 파일 이름 `upDmgExpiry*` | 그대로 둔다 | 부르는 곳이 많고 이슈도 문구만 가리킨다 |
| D5 #357의 `id` 길이 상한 | 다루지 않는다 | PR #445가 모든 명령에 64자 상한을 뒀다 |
| D6 `skillAttacker`의 자리 | `skillExecCommon.ts`에 둔다 | 몬스터·사람 대상 실행이 함께 쓰고 전투상태에서 성공률 입력을 뽑기만 한다. 규칙 계층의 타입을 가져오는 것은 핸들러 사이의 결합이 아니다 |

## 5. Non-goals

- 근접 기술·대기 공유 기술·자기 강화의 판정, 굴림 순서, 대기, 문구, 와이어
- `meleeSkill*.testutil.ts` 하네스의 이름과 위치
- 프로토콜 번호와 저장 형식

## 6. Open Questions

없음.

## 7. Related Documents

- 이슈 #357, #334. PR #355, #333, #445
- `docs/specs/class-skills.md`, `docs/specs/stats-core.md`
