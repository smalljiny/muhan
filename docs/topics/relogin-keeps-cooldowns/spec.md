# 다시 로그인하면 대기 시간이 사라지는 문제 Spec

**Status**: Draft
**Date**: 2026-12-23
**Author**: @mario
**Issue**: #426

> **Scope**: 세션이 끝난 뒤 다시 로그인해도 공격·주문·기술의 남은 대기 시간이 이어지게 한다. 서버 메모리에만 두며 와이어와 저장 형식은 바꾸지 않는다.

## 1. Overview

### 1.1 Background

세션이 끝나면 진입 래퍼의 `release`(`ws/liveEntryWiring.ts`)가 전투상태를 지우고 대기 저장소 셋을 비운다. 다시 로그인하면 아래 대기가 0에서 시작한다. 접속 중에 다시 로그인하면 `끝`의 제한도 거치지 않으므로, 대기가 긴 기술을 쓴 직후 로그인만 다시 하면 바로 또 쓸 수 있다.

| 값 | 원본 | 지금 있는 곳 | 최대 |
|---|---|---|---|
| 공격 `nextAttackAt` | `LT_ATTCK` | 전투상태 | 수 초, 상대에게 걸린 멈춤이면 더 길다 |
| 주문 `nextCastAt` | `LT_SPELL` | 전투상태 | 5초, 혼동이면 9초 |
| 차기 `nextKickAt` | `LT_KICK` | 전투상태 | 3초 |
| 공유 기술 `nextTurnAt` | `LT_TURNS` | 전투상태 | 30초 |
| 내가 매혹된 만료 `charmedUntil` | `LT_CHRMD`·`PCHARM` | 전투상태 | 주문이 정한 시간 |
| 숨어·두루마리·자물쇠 | `LT_HIDES`·`LT_READS`·`LT_PICKL` | `ws`의 대기 저장소 | 15초·3초·10초 |

원본은 `lasttime[]`과 플래그를 캐릭터에 저장하고, 접속할 때 나가 있던 시간만큼 뒤로 밀어 남은 대기를 그대로 잇는다(`init_ply`, `player.c`). 포트에서도 살펴보기·추적·엿보기·훔치기·소각의 대기는 세션이 끝나도 메모리에 남아 이어진다. 위 표의 값만 다르다.

### 1.2 Purpose

다시 로그인하는 것이 대기 시간이나 매혹을 피하는 방법이 되지 않게 한다.

## 2. Goals

- **G1**: 세션이 어떤 까닭으로 끝나든, 같은 서버 프로세스에 다시 로그인하면 §1.1 표의 여덟 값이 끝날 때의 만료 시각 그대로 이어진다.
- **G2**: 이미 지난 대기는 잇지 않는다. 끝난 세션의 기록이 전투상태 전체를 메모리에 붙잡아 두지 않는다.
- **G3**: 끊긴 세션의 재연결, 첫 로그인, 체력·도력, 몬스터의 적대 정리는 지금과 같다.

## 3. Architecture

### 3.1 전투상태의 대기

`combat/`에 캐릭터별 대기 기록을 하나 둔다. 전투상태에서 `nextAttackAt`·`nextCastAt`·`nextKickAt`·`nextTurnAt`·`charmedUntil` 다섯 값만 다룬다. 시각은 인자로 받는다.

- **기억하기**: 다섯 가운데 지금보다 뒤인 값이 하나라도 있으면 그 값들만 저장한다. 없으면 그 캐릭터의 기록을 지운다. 저장할 때 모든 값이 지난 다른 캐릭터의 기록도 함께 버린다.
- **꺼내기**: 아직 지나지 않은 값만 돌려주고 기록을 지운다. 없으면 없음을 준다.
- **경계**: 지금 있는 판정을 따른다. 대기 넷은 만료 시각이 지금과 같으면 지난 값이고, `charmedUntil`은 만료 시각까지 매혹으로 보므로 지금과 같아도 남은 값이다.

진입 래퍼가 이를 잇는다.

| 자리 | 동작 |
|---|---|
| `release` | 전투상태를 지우기 직전에 기억한다 |
| `place`, 등록된 전투상태가 없음 | 지금처럼 조립한 상태에 꺼낸 값을 얹어 등록한다. 체력·도력은 문서의 값이다 |
| `place`, 등록된 전투상태가 있음 | 지금처럼 `toCarry`로 잇는다. 기록을 보지 않는다 |

만료 시각은 서버의 단조 틱이라 한 프로세스 안에서만 뜻이 있다. 기록도 메모리에만 두므로 재시작하면 함께 사라진다.

기억하기가 던져도 점유 해제와 전투상태 제거가 이미 끝났거나 이어서 실행되도록, 이 단계의 예외는 기록만 하고 밖으로 내지 않는다. 꺼내기도 같다. 실패하면 대기 없이 들어간다.

### 3.2 숨어·두루마리·자물쇠

`release`가 이 세 저장소를 비우지 않는다. 저장소는 이미 만료 시각을 캐릭터 id별로 들고 있어 그대로 이어진다. 쓰는 곳이 없어지는 `releaseStores`와 저장소의 `clear`를 지운다. 남는 것은 캐릭터마다 숫자 하나이고, 살펴보기·추적 저장소와 같은 방식이다.

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| D1 보관 위치 | 서버 메모리 | 가장 긴 기술 대기가 30초다. 재시작까지 이으려면 캐릭터 스키마를 바꿔야 하는데 얻는 것이 적다. 살펴보기·추적의 선례와도 같다 |
| D2 나가 있던 시간 | 대기에서 뺀다 | 원본은 나가 있는 동안 대기가 멈춘다. 포트는 만료 시각을 그대로 두어 기다린 만큼 줄어든다. 긴 대기를 접속하지 않고 기다리는 것은 피하는 방법이 되지 않는다 |
| D3 적용 범위 | 접속 중 재로그인뿐 아니라 모든 종결 | 종결 까닭마다 규칙이 다르면 `끝`이나 끊고 기다리기가 새 우회로가 된다 |
| D4 매혹 | 매혹된 상태는 잇고, 내가 매혹한 목록은 잇지 않는다 | 매혹된 상태는 원본이 플래그와 시각으로 저장한다. 매혹한 목록은 원본에서도 접속 단위다 |

## 5. Non-goals

- 몬스터의 적대 유지. 원본도 나갈 때 지운다(`uninit_ply`의 `clear_enm_crt`).
- 서버 재시작 뒤까지 잇기, 캐릭터 스키마 변경
- 대기 시간의 길이나 `끝`의 제한 바꾸기
- 와이어·클라이언트 변경

## 6. Open Questions

없음.

## 7. Related Documents

- `docs/specs/live-world-foundation.md` — "재로그인이 지우는 상태"를 고친다
- `docs/specs/combat.md`, `docs/specs/class-skills.md`, `docs/specs/character-flags.md`, `docs/specs/items-equipment.md`, `docs/specs/door-commands.md` — 대기가 세션 종결로 사라진다고 적은 곳을 고친다
- `packages/server/src/ws/liveEntryWiring.ts`, `packages/server/src/ws/liveWorldWiring.ts`, `packages/server/src/combat/assemblePlayerCombatState.ts`
- `packages/server/src/ws/hideCooldowns.ts`, `packages/server/src/ws/readCooldowns.ts`, `packages/server/src/ws/pickCooldowns.ts`
