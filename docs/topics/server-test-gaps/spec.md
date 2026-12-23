# 서버 테스트의 빈틈과 큰 테스트 파일 정리 Spec

**Status**: Draft
**Date**: 2026-12-23
**Author**: @mario
**Issue**: #322

> **Scope**: 리뷰에서 미룬 서버 테스트의 빈틈 셋을 채우고, 상한을 넘은 근접 기술 테스트 두 파일을 나누고, 관측 카운터 단언을 한곳에 둔다. 제품 코드의 동작은 바뀌지 않는다.

## 1. Overview

### 1.1 Background

- `wrapLiveEntryWithCombat`은 나뉜 뒤 직접 테스트가 없었다. 그 뒤 #426이 `ws/liveEntryWiring.combatTimers.test.ts`를 더해 종결 순서와 재연결의 값 잇기를 고정했다. 남은 빈틈은 하나다. 재연결 때 전투상태를 새로 읽은 문서가 아니라 레지스트리에 이미 있는 엔트리로 조립하는 것을 보는 사례가 없다.
- `ws/handlers/shopTrade.ts`의 `BuySource`는 그 파일에서만 쓰는데 export되어 있다.
- 귀환은 도착한 방을 시야 판정을 거쳐 보여 준다. 귀환 핸들러 테스트에는 실명이나 어두운 방 사례가 없다.
- `combat/meleeSkill.test.ts`는 686줄, `combat/meleeSkillRules.test.ts`는 443줄이다. 새 파일은 400줄 미만이라는 상한을 넘었다.
- 관측 카운터가 모두 1 이상인지 보는 반복문이 세 테스트(`bank/bankVault`, `bank/bankGoldCoordinator`, `vote/agendaText`의 property 테스트)에 따로 있고, 0인 카운터가 여럿이어도 첫 번째만 알려 준다.
- `docs/specs/property-testing.md`의 구조 트리에 `bankGoldCoordinator.testutil.test.ts`가 빠져 있다.

### 1.2 Purpose

PR #321, #324, #326, #339의 리뷰에서 남긴 LOW 항목을 닫는다.

### 1.3 Coupling Rationale

네 이슈(#322, #325 일부, #327, #340)의 항목은 각각 작고 모두 테스트와 문서다. 주제마다 Story와 커밋을 나누어 따로 되돌릴 수 있게 하고, 검증과 리뷰는 한 번에 한다.

## 2. Goals

- **G1**: 재연결 때 전투상태가 레지스트리에 있던 엔트리로 조립되는 것을 테스트가 확인한다. 새로 읽은 문서로 조립하도록 바꾸면 실패한다.
- **G2**: 귀환한 사람이 실명이거나 도착한 방이 어두우면 응답의 방 뷰가 가려지는 것을 테스트가 확인한다.
- **G3**: 근접 기술의 순수 규칙 테스트 파일이 모두 400줄 미만이다. 테스트 사례의 이름과 수는 그대로다.
- **G4**: 관측 카운터 단언이 한 함수에 있고, 0인 카운터의 이름을 모두 seed와 함께 알려 준다.
- **G5**: `BuySource`가 export되지 않고, 기준 문서의 구조 트리와 카운터 규약이 실제 파일과 맞는다.

## 3. Architecture

### 3.1 재연결의 조립 출처 (G1)

`ws/liveEntryWiring.combatTimers.test.ts`의 하네스를 그대로 써서 사례 하나를 더한다. 첫 로그인 뒤 저장소가 돌려주는 문서의 레벨을 바꾸고 다시 `place`한다. 등록된 전투상태의 레벨은 레지스트리에 있던 엔트리의 값이고, `place`가 돌려주는 값도 그 엔트리다. 하네스의 저장소 응답은 사례가 바꿀 수 있게 변수로 뽑는다.

### 3.2 귀환의 시야 (G2)

`ws/handlers/recall.test.ts`는 498줄이라 더 늘리지 않는다. 새 파일 `ws/handlers/recall.sight.test.ts`에 두 사례를 둔다(이동의 `move.sight.test.ts`와 같은 방식).

| 사례 | 기대 |
|---|---|
| 실명한 사람이 귀환한다 | 응답의 `world:room`이 `obscured: 'blind'`이고 점유는 광장으로 옮겨진다 |
| 빛이 없는 사람이 어두운 도착 방으로 귀환한다 | 응답의 `world:room`이 `obscured: 'dark'`이다 |

`recall.test.ts`의 하네스는 `recall.testutil.ts`로 옮겨 두 파일이 함께 쓴다. 기존 사례의 단언은 바꾸지 않는다.

### 3.3 근접 기술 테스트의 분할 (G3)

`describe` 블록을 통째로 옮긴다. 이름과 본문은 바꾸지 않는다.

| 새 파일(`packages/server/src/combat/`) | 담는 것 |
|---|---|
| `meleeSkill.test.ts` | 클래스 자격과 대기 슬롯, `circleLevel`, 세 성공률, 명중 임계와 두 굴림 경계 |
| `meleeSkill.damage.test.ts` | 기습·맹공·차기 피해, 지속·상한·대기 간격 |
| `meleeSkill.property.test.ts` | property |
| `meleeSkillRules.test.ts` | 단계 순서, 질의 길이, `SKILL_PVP_RULES`, `isVictimCharmRefused` |
| `meleeSkillRules.text.test.ts` | 고정·대명사·이름 거부 문구 |

도우미는 쓰는 파일로 함께 옮긴다. `attacker`·`target`은 `meleeSkill.test.ts`에 남고 `foldRng`는 `meleeSkill.property.test.ts`로 간다. 두 파일이 쓰는 것은 `ZERO`와 한 줄짜리 `bit`뿐이라 공용 파일을 만들지 않고 각 파일에 둔다.

### 3.4 관측 카운터 단언 (G4)

`packages/server/src/property/expectAllSeen.testutil.ts`에 `expectAllSeen(stats, seed)`를 둔다. 값이 1보다 작은 카운터의 이름을 모두 모아 빈 목록과 비교하고, 실패 문구에 `seed=<n>`을 넣는다. 인자 타입이 `Readonly<Record<string, number>>`라 숫자가 아닌 필드를 넘기면 컴파일되지 않는다. 세 property 테스트가 이것을 쓴다. 은행 두 테스트의 `interface Stats`는 색인 서명이 없어 그대로는 넘길 수 없으므로 같은 내용의 `type`으로 바꾼다. 도우미의 단위 테스트는 모두 1 이상이면 통과하고, 0인 것이 둘이면 두 이름과 seed가 모두 문구에 나오는 것을 본다.

### 3.5 export와 문서 (G5)

- `ws/handlers/shopTrade.ts`의 `BuySource`에서 `export`만 뺀다.
- `docs/specs/property-testing.md`의 구조 트리에 `bankGoldCoordinator.testutil.test.ts`와 새 도우미를 더하고, "CI 비-vacuity 카운터" 절에 0인 카운터를 모두 알려 준다는 것과 도우미 위치를 적는다.

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| D1 #322의 종결 순서와 값 잇기 | 새로 쓰지 않는다 | #426의 테스트가 이미 같은 함수를 직접 부르며 고정했다 |
| D2 `BuySource` | `@public`을 달지 않고 export를 뺀다 | 다른 파일이 쓰지 않는다 |
| D3 도우미의 자리 | `packages/server/src/property/` | 은행 도우미 파일에 두면 투표 테스트가 은행 모듈에 기댄다. `resolvePropertySeed`는 옮기지 않는다. 부르는 곳이 많고 이 이슈의 대상이 아니다 |
| D4 #325의 나머지 | 다루지 않는다 | DM 투명은 그 명령을 이식할 때 함께 본다. 문서 분할은 따로 한다. `id` 상한은 PR #445가 처리했다 |

## 5. Non-goals

- 제품 코드의 동작, 와이어, 저장 형식
- 800줄을 넘은 클라이언트 테스트 파일(#317)과 `docs/specs/transport-protocol.md`의 분할
- 근접 기술 핸들러 테스트(`ws/handlers/meleeSkill*`)

## 6. Open Questions

없음.

## 7. Related Documents

- 이슈 #322, #325, #327, #340, #426
- `docs/specs/property-testing.md`
