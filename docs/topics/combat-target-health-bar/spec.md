# 전투 중 대상 체력 막대 Spec

**Status**: Draft
**Date**: 2026-12-31
**Author**: @mario
**Issue**: #553

> **Scope**: 내가 대상을 맞혔을 때 결과 줄에 대상의 남은 체력 막대를 붙인다. 근접 공격, 몬스터 라운드의 반격, 차기, 공격 주문이 대상이다. 서버의 이벤트 조립, 와이어 스키마, 로그 줄 그리기를 다룬다.

## 1. Overview

### 1.1 Background

지금은 때린 피해량만 나오고 대상의 남은 체력은 나오지 않는다. 얼마나 더 때려야 하는지, 물러나야 하는지 알기 어렵다. `상태` 명령을 치면 막대가 한 번 나오지만 싸우면서 매번 쳐야 한다.

원본은 공격이 맞을 때마다 피해 문장 뒤에 대상의 체력 막대를 그렸다(`display_status`, `legacy/muhan/src/creature.c:897-930`).

| 원본에서 막대를 그리는 때 | 위치 | 지금 포트 |
|---|---|---|
| 근접 공격 명중 (명령과 몬스터 라운드의 반격이 같은 `attack_crt`를 쓴다) | `command5.c:327` | 없음 |
| 차기 명중 | `command8.c:1301` | 없음 |
| 남에게 건 공격 주문 명중 | `magic1.c:1252` | 없음 |
| 자신에게 건 공격 주문, 독약 | `magic1.c:1000`, `:1006` | 없음 |
| `상태` 명령 | `command8.c:1373` | 있음 (`info:result{action:'status'}`) |

원본의 막대는 숫자 없이 `=` 최대 15칸과 다섯 단계 색으로 되어 있다. 빗나가면 그리지 않는다. 공격한 사람에게만 그린다. 대상이 사람이어도 그리고, 공격자가 실명 상태인지는 보지 않는다. 체력을 깎은 뒤 죽음을 처리하기 전에 그리므로 대상이 죽으면 빈 막대가 나온다.

칸 수와 색 단계는 서버의 `computeHpBar(hpcur, hpmax)`(`packages/server/src/info/enemyStatus.ts`)가 이미 원본 식으로 계산한다.

### 1.2 Purpose

싸우는 사람이 명령을 더 치지 않고도 대상의 남은 체력을 결과 줄에서 바로 본다.

### 1.3 Coupling Rationale

네 경로가 같은 와이어 값과 같은 그리기 코드를 쓴다. 나누면 프로토콜 버전을 여러 번 올려야 하고, 어떤 공격에는 막대가 있고 어떤 공격에는 없는 중간 상태가 생긴다. 한 PR로 낸다.

## 2. Goals

- **G1**: 근접 공격 명령이 맞으면 그 결과 줄에 대상의 남은 체력 막대가 보인다. 대상이 몬스터일 때와 사람일 때 모두 그렇다.
- **G2**: 몬스터 라운드에서 내 반격이 맞으면 그 라운드 줄에 막대가 보인다. 여러 사람이 반격하면 각자 자기 반격 직후의 체력을 본다.
- **G3**: 차기와 남에게 건 공격 주문이 맞으면 결과 줄에 막대가 보인다. 두루마리와 지팡이처럼 같은 시전 결과 이벤트를 쓰는 경로도 같다.
- **G4**: 빗나가면 막대가 없다. 피해자와 구경꾼이 받는 이벤트에는 대상의 체력이 실리지 않는다.
- **G5**: 막대는 칸 수와 색 단계만 싣고 체력 숫자를 싣지 않는다.

## 3. Architecture

### 3.1 와이어 값

새 모듈 `packages/shared/src/protocol/healthBar.ts`에 막대 스키마를 둔다.

- `HP_BAR_CELLS_MAX`(15)와 `hpBarTierSchema`를 `infoEvents.ts`에서 이 모듈로 옮긴다. `hpBarTierSchema`와 `HpBarTier`를 가져오는 경로는 그대로 둔다. 전투 이벤트 모듈이 `infoEvents.ts`를 가져오지 않게 하려는 것이다. 지금 `HP_BAR_CELLS_MAX`는 밖으로 내보내지 않고 서버의 `enemyStatus.ts`와 클라이언트의 `describeInfoEvent.ts`가 15를 따로 적는다. 옮긴 상수를 내보내 두 곳도 함께 쓴다.
- `healthBarSchema`는 strict 객체 `{ cells: 0~15 정수, tier: hpBarTierSchema }`다.

`info:result{action:'status'}`의 형태(`cells`, `tier`가 최상위)는 바꾸지 않는다.

아래 네 곳에 필수 필드 `targetHealth: healthBar | null`을 더한다.

| 이벤트 | 위치 | null이 아닌 때 |
|---|---|---|
| `combat:attacked` | 최상위 | `hit`이 true |
| `combat:pvpAttacked` | 최상위 | `hit`이 true |
| `combat:round` | `counter` 안 | `counter.hit`이 true |
| `skill:meleeResult` | 최상위 | `skill`이 `kick`이고 `succeeded`가 true |

`magic:cast`는 `outcome: 'hit'`에만 필수 필드 `targetHealth: healthBar`를 더한다. 명중에서만 나오는 갈래라 null이 없다.

위 표의 조건은 스키마의 refine으로도 지킨다. 조건과 `targetHealth`의 null 여부가 어긋나면 거부한다. `combat:round`의 `received`와 관찰자·피해자 이벤트(`combat:observed`, `combat:pvpReceived`, `combat:pvpObserved`, `skill:meleeReceived`, `skill:meleeObserved`, `magic:observed`, `magic:pvpReceived`, `magic:pvpObserved`)는 바꾸지 않는다.

`events.ts`의 판별 유니온이 refine을 붙인 객체를 받지 못하면, 같은 유니온에 이미 있는 refine 붙은 이벤트의 등록 방식을 따른다.

strict 객체에 필수 필드가 늘어 구버전과 서로 거부한다. `PROTOCOL_VERSION`을 94에서 95로 올린다.

### 3.2 서버

막대는 **타격이 체력을 깎은 뒤, 사망 처리가 체력을 바꾸기 전** 값으로 `computeHpBar`를 불러 만든다. 대상이 이번 타격으로 죽었으면 체력이 1 미만이므로 0칸 `red`다.

| 경로 | 조립하는 곳 | 체력과 최대치 |
|---|---|---|
| 근접, 몬스터 | `ws/handlers/attack.ts`의 `finishAttack` | `creature.hpcur`, `creature.hpmax` |
| 근접, 사람 | `ws/handlers/attackPlayer.ts` | 타격 직후 피해자 전투상태의 `hpCurrent`, `resolveEffectiveHpMax(피해자 캐릭터, now)` |
| 반격 | `combat/combatTick.ts`의 보고서 → `ws/combatRoundProjection.ts` | 아래 참조 |
| 차기 | `ws/handlers/meleeSkillCreature.ts`, `meleeSkillPlayer.ts` → `buildMeleeResult` | 근접과 같다 |
| 공격 주문 | `ws/handlers/executeOffensiveSpell.ts`, `offensiveAtPlayer.ts` → `buildMagicCastEvent` | 근접과 같다 |

- 한 번의 공격이 여러 번 때려도 결과 줄은 하나다. 마지막 타격 뒤의 체력을 한 번 그린다.
- 반격은 여러 사람이 차례로 때린다. 라운드 보고서의 `counters` 원소마다 그 반격 직후의 몬스터 체력을 `creatureHpAfter`로 기록하고, 투영이 `creature.hpmax`와 함께 막대로 바꾼다. 라운드 끝의 `creature.hpcur`를 쓰지 않는다. 뒤에 때린 사람의 피해까지 섞이기 때문이다.
- `attack.ts`의 `judgementFields`와 `attackPlayer.ts`의 `pvpJudgement`는 관찰자 이벤트와 함께 쓴다. 막대는 이 함수에 넣지 않고 `fumble`처럼 본인 이벤트에만 덧붙인다.
- 사람의 최대치에 `resolveEffectiveHpMax`를 쓰는 까닭은 잠력격발의 +100이 원본에서도 `hpmax`에 들어 있기 때문이다.
- 굴림 횟수와 순서, 피해, 사망 처리는 바꾸지 않는다.

### 3.3 클라이언트

막대는 결과 줄의 문장 **끝**에 빈칸 하나를 두고 붙인다. `GameLogRow`가 이벤트에서 막대를 골라 `HealthBar` 컴포넌트로 그린다. `describeEvent`가 만드는 문장은 바꾸지 않는다.

```text
전투  당신 → 생쥐 · 피해 5 [========       ]
전투  생쥐 · 피격 3 · 반격 4 [====           ]
전투  당신 → 생쥐 · 피해 6 · 처치 [               ]
```

- 이벤트에서 막대를 고르는 함수는 다섯 이벤트에서 `targetHealth`를 돌려주고 나머지는 null이다.
- 모양은 `상태` 줄과 같은 `[` + `=` × 칸 수 + 공백 × (15 − 칸 수) + `]`다. 막대 글을 만드는 함수 하나를 두 곳이 함께 쓴다.
- 원본처럼 `=`만 단계 색(`HEALTH_TIER_COLOR`)으로 칠하고 대괄호와 문장은 줄의 색을 따른다.
- 막대 안의 공백은 접히지 않고, 막대 가운데서 줄이 바뀌지 않는다. 자리가 모자라면 막대가 통째로 다음 줄로 간다. 너비 320px 화면에서 로그가 옆으로 넘치지 않는다.
- 스크린 리더에는 기호 17개 대신 `남은 체력 15칸 중 8칸`이라는 이름 하나로 알린다. 막대 요소는 `role="img"`와 `aria-label`을 갖는다.
- 로그의 분류, 탭, 굵게 쓰는 조건은 바꾸지 않는다.

### 3.4 문서

| 문서 | 고칠 내용 |
|---|---|
| `docs/specs/combat.md` | 막대를 그리는 경로, 체력을 읽는 시점, 원본과의 차이 |
| `docs/specs/class-skills.md` | "차기 막대가 없다"는 차이와 비목표를 지운다 |
| `docs/specs/magic.md` | 명중 결과의 막대 |
| `docs/specs/info-commands.md` | `computeHpBar`를 전투 결과도 쓴다는 것 |
| `docs/specs/protocol-events.md`, `protocol-history.md` | 새 필드와 95 |
| `docs/specs/transport-shell.md`, `DESIGN.md` | 로그 줄의 막대와 색, 읽어 주는 이름 |

### 3.5 검증

- 스키마: 명중과 빗나감마다 `targetHealth`의 null 여부가 어긋난 값을 거부한다. 피해자·관찰자 이벤트에 `targetHealth`를 넣으면 거부한다.
- 서버: 다섯 이벤트 각각에서 명중, 빗나감, 처치의 막대를 확인한다. 두 사람이 차례로 반격한 라운드에서 두 사람의 막대가 서로 다르고 각자 자기 반격 직후 값인지 확인한다. 잠력격발 중인 사람이 대상일 때 최대치에 100이 더해지는지 확인한다.
- 클라이언트: 막대의 글, 단계 색, 읽어 주는 이름, 빗나간 줄에 막대가 없는 것을 확인한다.
- 화면: 너비 320px에서 막대가 쪼개지거나 로그가 옆으로 넘치지 않는지 e2e로 확인한다. 기존 공격 e2e(`packages/client/e2e/attack.spec.ts`)에 막대가 보이는지도 더한다.
- 새 테스트는 고치기 전 코드에서 실패하는 것을 먼저 확인한다.

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| D1 보이는 자리 | 로그의 결과 줄 끝에 붙인다 | 원본은 피해 문장과 함께 그린다. 줄이 늘지 않고, 결과와 체력을 한눈에 본다. 한곳에 고정한 막대는 싸우는 대상이 여럿일 때 무엇을 보일지, 싸움이 끝난 때를 어떻게 알지 새로 정해야 한다 |
| D2 정확도 | 칸 수와 색 단계만 보낸다 | 원본은 숫자를 보이지 않는다. 숫자를 와이어에 실으면 화면에 안 그려도 알 수 있다 |
| D3 빗나감 | 그리지 않는다 | 원본과 같다. 체력이 바뀌지 않았다 |
| D4 실명 | 막지 않는다 | 원본 `display_status`와 부르는 쪽 모두 실명을 보지 않는다. 직접 때려 얻은 결과라 `상태` 명령의 거부와 다르다 |
| D5 구경꾼과 피해자 | 보내지 않는다 | 원본은 공격자에게만 그린다 |
| D6 싸우지 않는 동안의 회복 | 다음에 맞혔을 때 새 값으로 나온다 | 원본과 같다. 그 사이에는 `상태` 명령으로 본다 |
| D7 사람 대상 | 그린다 | 원본은 대상 종류를 가리지 않는다 |
| D8 기습, 맹공, 교란, 혈도봉쇄 등 | 그리지 않는다 | 원본에서 `display_status`를 부르지 않는다. 이어지는 반격이나 공격이 맞으면 막대가 나온다 |
| D9 처치 | 빈 막대를 그린다 | 원본은 죽음을 처리하기 전에 그린다. "맞으면 막대가 있다"는 규칙도 예외 없이 지켜진다 |
| D10 원본과 다른 자리 | 문장 끝에 붙인다. 원본은 피해 문장과 처치 문장 사이에 그린다 | 포트의 결과는 한 줄 요약이다. 가운데에 넣으면 좁은 화면에서 문장이 끊긴다 |
| D11 스크린 리더 | 짧은 이름 하나로 읽는다 | 눈으로 보는 것과 같은 정보를 주되 기호를 하나씩 읽지 않게 한다. 전투 줄 전체의 양은 #517에서 다룬다 |
| D12 필수 필드 | 선택 필드가 아니라 `null`을 허용하는 필수 필드로 둔다 | 조립에서 빠뜨리면 컴파일과 검증에서 드러난다 |

## 5. Non-goals

- 화면 한곳에 고정한 대상 체력 막대, 방의 몬스터 목록에 붙인 막대
- 자신에게 건 공격 주문과 독약의 막대. 자기 체력은 이미 화면에 늘 보인다
- 스크린 리더가 읽는 전투 줄의 양 (#517)
- `상태` 명령의 응답 형태와 줄 모양, 색 단계의 경계
- 피해 공식, 회복, 도주 판정

## 6. Open Questions

없음.

## 7. Related Documents

- `docs/specs/combat.md`, `docs/specs/class-skills.md`, `docs/specs/magic.md`
- `docs/specs/info-commands.md`의 "체력 막대 (`computeHpBar`)"
- `docs/specs/protocol-events.md`
- `DESIGN.md`의 "체력 색"
