# 사람 대상 주문의 겹친 단계 합치기 Spec

**Status**: Draft
**Date**: 2026-12-24
**Author**: @mario
**Issue**: #319 (partial)

> **Scope**: 사람에게 쓰는 주문의 실행 코드에서 두 벌로 적힌 단계를 하나로 합치고, `사용` 명령이 까닭 없이 아무 응답도 하지 않는 경우를 로그와 오류로 드러낸다. 게시판, 메모, 투표, 패거리의 인덱스를 부팅 때 한꺼번에 만든다. 놀이의 규칙과 와이어는 바꾸지 않는다.

## 1. Overview

### 1.1 Background

- 사람에게 공격 주문을 쓸 수 있는지 보는 `checkSpellPlayerTarget`의 입력을 시전 경로(`castOffensive.ts`)와 아이템 경로(`itemUseCommon.ts`)가 같은 방법으로 따로 만든다. 시전자의 레벨과 패거리 번호를 꺼내는 코드가 두 벌이라 한쪽만 고치면 판정이 갈린다.
- 공격 주문과 디버프의 실행기(`offensiveAtPlayer.ts`, `debuffAtPlayer.ts`)가 피해자를 찾아 전투상태를 다시 만들고, 없으면 `internal`로 답하는 단계를 따로 적었다.
- `사용`(`itemUse.ts`)은 맡긴 핸들러가 `undefined`를 돌려주면 그대로 돌려준다. `undefined`는 읽어와 zap이 사람을 처치해 응답을 이미 보냈을 때만 맞다. 무장, 착용, 쥐기, 마셔에서 나오면 결함인데, 지금은 플레이어에게 아무 말도 없고 로그도 없다.
- 부팅 때 저장소 아홉의 `init()` 중 다섯은 한꺼번에, 넷(게시판, 메모, 투표, 패거리)은 하나씩 기다린다. 넷은 저마다 자기 컬렉션의 인덱스만 만들어 차례가 필요 없다.

### 1.2 Purpose

한 규칙을 한 곳에서 고치게 하고, 응답이 사라지는 결함이 생기면 바로 드러나게 한다.

### 1.3 Coupling Rationale

처음 셋은 이슈 #319의 남은 항목이고 같은 실행 경로에 있다. 부팅의 `init()`은 이슈 #361의 한 줄짜리 항목이라 따로 올리는 비용이 더 커서 함께 둔다.

## 2. Goals

- **G1**: 시전자 문서에서 게이트가 읽을 값을 꺼내는 코드가 게이트 안 한 곳에만 있다.
- **G2**: 피해자를 찾아 전투상태를 다시 만드는 단계와 실패 응답이 한 함수에만 있고 두 실행기가 쓴다.
- **G3**: 무장, 착용, 쥐기, 마셔에 맡긴 `사용`이 `undefined`를 받으면 로그를 남기고 `error{internal}`로 답한다.
- **G4**: 저장소 아홉의 `init()`을 한 `Promise.all`로 기다린다.

## 3. Architecture

### 3.1 게이트의 입력 (`ws/spellPvpGate.ts`)

`SpellPvpGateInput`의 `casterLevel`과 `casterFamilyId`를 없애고 `caster: Pick<Character, 'level' | 'family'>`를 받는다. 레벨과 `family?.id ?? 0`은 게이트가 꺼낸다. 시전자의 flags와 전투상태는 두 경로가 서로 다른 시점의 값을 쓰므로 지금처럼 부르는 쪽이 넘긴다.

### 3.2 피해자 준비 (새 파일 `ws/handlers/spellVictim.ts`)

`prepareSpellVictim(deps, victimId, now)`가 라이브 엔트리를 찾고 `refreshCombatState`로 전투상태를 다시 만들어 둘을 돌려준다. 하나라도 없으면 `undefined`다. 두 실행기가 이 함수를 쓰고, `undefined`일 때의 응답(`[...해제 선두, error{internal}]`)도 같은 파일의 함수 하나로 만든다. 문구와 상관 키는 지금과 같다. 그 뒤의 실행, 통지, 되쓰기는 두 주문이 서로 달라 합치지 않는다.

### 3.3 `사용`의 빈 응답 (`ws/handlers/itemUse.ts`)

| 맡긴 명령 | `undefined`를 받으면 |
|---|---|
| 읽어, zap | 그대로 돌려준다. 처치 응답을 이미 보냈다 |
| 무장, 착용(`모두` 포함), 쥐기, 마셔 | `logger.error`에 명령 type과 캐릭터 id를 남기고 `error{internal}`(상관 키 반향) |

문구는 `물건 사용을 처리할 수 없습니다`다. 다른 명령처럼 자기 파일에 상수로 둔다. 로그는 `safeLogError`로 감싸 로그가 실패해도 응답은 나간다. 로그에 이름이나 메일 주소를 넣지 않는다.

### 3.4 부팅 (`index.ts`)

아홉 `init()`을 한 `Promise.all`에 둔다. 하나라도 실패하면 지금처럼 부팅이 멈춘다. `createFamilyStore`와 `houseDirectory.start`는 그 뒤에 둔다.

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| D1 합치는 범위 | 같은 뜻으로 두 번 적힌 단계만 합친다 | 통지와 되쓰기는 원본부터 차례가 달라, 합치면 갈래를 나누는 인자만 는다 |
| D2 읽어, zap | 로그를 남기지 않는다 | `undefined`가 정상 결과다 |
| D3 플레이어 응답 | 빈 응답 대신 `internal`을 보낸다 | 기다리던 명령이 끝나지 않은 것처럼 보이지 않는다 |

## 5. Non-goals

- 디버프를 사람에게 쓸 때의 안전지대와 레벨 제한(운영 정책)
- 거부 문구가 피해자의 레벨 구간을 드러내는 것(원본과 같음)
- 이벤트의 `spellName` 길이 상한. 서버의 고정된 주문표에서만 나오는 값이다
- 대화 주문(`talkCast.ts`)과 근접 기술의 피해자 조회
- 와이어, 이미 있는 문구, 피해와 확률의 변경

## 6. Open Questions

없음.

## 7. Related Documents

- 이슈 #319, #361
- `docs/specs/magic.md` 「공격 주문의 사람 대상」. 구현이 끝나면 고친다
- `docs/specs/monorepo.md`의 부팅 순서
