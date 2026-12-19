# 정보 명령 — 비교·상태·시간 Spec

**Status**: Draft
**Date**: 2026-12-20
**Author**: @mario
**Issue**: #202 (partial)

> **Scope**: 원본 정보 명령 가운데 한 줄 텍스트로 답하는 `비교`(obj_compare)·`상태`(enemy_status)·`시간`(prt_time)을 원본 판정·문구대로 웹 명령으로 연결한다. 봐(대상)와 누구·사용자검색은 별도 하위 토픽이다.

## 1. Overview

### 1.1 Background

상위 스펙 `info-commands`(#202)를 세 하위 토픽으로 나눈 가운데 가장 작은 묶음이다. 세 명령 모두 부수효과 없이 조회 결과를 한두 줄로 돌려준다.

| 명령 | 원본 | 판정·문구 |
|---|---|---|
| 비교 `<아이템> [n]` | `obj_compare`(command12.c:20) | 인자 없음 → "무엇을 비교하시려고요?" / 소지품에 없음 → "당신은 그런 것을 갖고 있지 않습니다." / 방어구: `check_ac = armor × (BODY면 2, 아니면 5)`, 29 초과면 "{I}은(는) {ac} 레벨부터 입을 수 있습니다.", 아니면 "{I}은(는) 누구나 입을 수 있습니다." / 무기(type < ARMOR): `check_dmg = ndice×sdice+pdice`에서 FIGHTER −7, ASSASSIN·THIEF −3, PALADIN·RANGER −2. class ≥ INVINCIBLE이면 15 초과 시 직업별 레벨 두 줄, 아니면 "누구나 무장할 수 있습니다.". 그 밖은 15 초과 시 "{I}은(는) {dmg×3} 레벨부터 무장할 수 있습니다." / 그 밖의 종류 → "무기나 방어구만 가능합니다." |
| 상태 `<대상> [n]` | `enemy_status`(command8.c:1339) | 실명(PBLIND) → "아무것도 보이지 않습니다!" / 인자 없음 → "누구의 상태를 보시겠습니까?" / 방 몬스터에 없음 → "그런것은 여기에 없습니다." / 있으면 "{이름} : [" + 체력 막대(`display_status`, creature.c:897) + "]" |
| 시간 | `prt_time`(command8.c:309) | "현재 시간: {오전\|오후} {h}시." + "실제 시간: {ctime} (PST)." |

### 1.2 Purpose

정보 명령 세 개를 원본대로 쓸 수 있게 하고, 이후 봐·누구 하위 토픽이 따를 정보 명령 계약(명령 variant·응답 이벤트·조립 모듈)의 틀을 만든다.

## 2. Goals

1. 명령 계약: `info:query{action:'compare'|'status'|'time', target?, ordinal?}` 한 variant를 더한다. 이후 하위 토픽이 action을 늘린다.
2. 비교: 소지품(미착용·착용) 아이템을 기존 소지 대상 리졸버로 찾아 원본 판정·문구로 답한다. `{I}` 조사는 기존 조사 규칙(`%I%j "0"` = 은/는)을 따른다.
3. 상태: 방 몬스터를 기존 방 스코프 리졸버(`resolveRoomCreature`, 투명 필터 포함)로 찾는다. 체력 막대는 와이어에 칸 수(0~15)와 색 단계로 싣고 클라이언트가 그린다(§3.3).
4. 시간: 게임 시각은 `GameTime.currentHour()`로 원본 식(`daytime > 11` 오후, `daytime%12 == 0`이면 12)을 따른다. 실제 시간은 서버가 epoch ms를 싣고 클라이언트가 사용자의 로컬 시각으로 그린다.
5. 거부 문구는 `error{rule_rejected}`로, 성공 응답은 `info:result` 계열 이벤트로 보낸다.
6. 웹 명령 줄이 `비교 <아이템> [n]`·`상태 <대상> [n]`·`시간`을 해석한다.
7. 조립은 새 모듈(예: `ws/infoWiring.ts`)에 두고 `liveWorldWiring.ts`(797줄)에는 호출 한두 줄만 더한다.
8. `PROTOCOL_VERSION`을 올리고 `docs/specs/transport-protocol.md`와 정보 명령 기준 문서를 갱신한다.

## 3. Architecture

### 3.1 서버

판정은 순수 함수(`info/compare.ts`·`info/enemyStatus.ts` 등(시각 문구는 클라이언트가 만든다))로 두고, 핸들러는 라이브 조회·리졸버 호출·이벤트 조립만 한다. 직업 상수는 기존 `combat/constants.ts`의 것을 쓴다.

### 3.2 클라이언트

- 결과 한 건은 이벤트 로그 한 행이다. `describeEvent`가 문구를 만들고, 비교의 두 줄(INVINCIBLE 이상 직업별 안내)과 체력 막대의 정렬 공백은 `EventLog`의 `MULTILINE_EVENT_TYPES`에 `info:result`를 더해 `pre-wrap`으로 보존한다(`shop:list`·`merchant:list` 선례).
- 체력 막대는 `describeEvent`가 텍스트 `{이름} : [` + `=`×`cells` + 공백×(15−`cells`) + `]`로 만든다. 색 단계는 `EventLog`가 `info:result`(action `status`) 행에만 단계별 CSS 클래스(`hp-bar-cyan`·`hp-bar-green`·`hp-bar-yellow`·`hp-bar-magenta`·`hp-bar-red`)를 행 전체에 건다. 막대만 따로 색칠하지 않는다(원본도 `[` 뒤 색을 바꾸고 줄 끝까지 유지했다).
- 게임 시각 문구 "현재 시간: {오전|오후} {h}시."와 실제 시간 문구 "실제 시간: {로컬 시각}."은 클라이언트가 만든다. 로컬 시각 형식은 `YYYY-MM-DD HH:mm:ss`(사용자 시간대, 24시간제)로 고정한다.

### 3.3 와이어 계약

명령(클라이언트 → 서버):

```
info:query { action: 'compare', target: string, ordinal?: int≥1 }
info:query { action: 'status',  target: string, ordinal?: int≥1 }
info:query { action: 'time' }
```

- `action` 판별 유니온이다. `time` variant는 `strict`로 `target`·`ordinal`이 오면 스키마 거부(`error{invalid_message}`)한다.
- 인자 생략: 클라이언트는 로컬에서 거부하지 않고 빈 `target: ''`을 보낸다. 서버가 원본 문구("무엇을 비교하시려고요?"·"누구의 상태를 보시겠습니까?")로 `error{rule_rejected}`를 돌려준다(문 명령 `interpretDoorCommand` 선례).

응답(서버 → 클라이언트): 단일 이벤트 `info:result`에 `action` 판별 유니온.

```
info:result { action: 'compare', item: string, kind: 'armor',  minLevel: int|null }
info:result { action: 'compare', item: string, kind: 'weapon', minLevel: int|null,
              perClass: { fighter: int, assassinThief: int, paladinRanger: int, others: int } | null }
info:result { action: 'status',  name: string, cells: int(0..15), tier: 'cyan'|'green'|'yellow'|'magenta'|'red' }
info:result { action: 'time',    gameHour: int(0..23), realTimeMs: int }
```

- 비교: `minLevel`이 `null`이면 "누구나 입을/무장할 수 있습니다.". `perClass`는 관찰자 class ≥ INVINCIBLE이고 `check_dmg > 15`일 때만 싣는다(이때 `minLevel`은 `null`). `item`은 관찰자 기준 표시 이름이다.
- 상태: 서버가 원본 식으로 계산한다. `st = hpcur > 0 && hpmax > 0 ? hpcur / hpmax × 15 : 0`, `cells = clamp(ceil(st), 0, 15)`(원본 `for(tes=0; tes<st; tes++)`가 실수 `st`를 넘을 때까지 돌므로 올림과 같다). `tier`는 `st` 기준 `> 12` cyan, `> 10` green, `> 7` yellow, `> 4` magenta, 그 밖 red. `hpmax <= 0`이면 `st = 0`(red, 0칸).
- 시간: `gameHour`는 `GameTime.currentHour()`, `realTimeMs`는 서버 `Date.now()`다. 오전·오후와 12시 표기는 클라이언트가 원본 식으로 만든다.
- 거부는 모두 `error{rule_rejected, message}`이고 문구는 §1.1 표의 원본 그대로다.

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| D1 실제 시간 | 서버 epoch ms, 클라이언트 로컬 시각 표시, `(PST)` 표기 없음 | 원본 PST는 서버 소재지 표기였다. 웹 사용자는 자기 시간대가 자연스럽다 |
| D2 상태 대상 | 방 몬스터만 | 원본이 `first_mon`만 찾는다 |
| D3 명령 묶음 | `info:query` 한 variant + action | 상점(`item:shop`)·상인(`item:merchant`) 선례. 이후 하위 토픽이 action만 늘린다 |
| D4 조립 위치 | 새 wiring 모듈 | `liveWorldWiring.ts` 800줄 상한(#290) |

## 5. Non-goals

- 봐(대상), 누구·사용자검색(다른 하위 토픽).
- 건강·정보 텍스트 명령(스탯 패널이 대신).
- 체력 막대의 ANSI 색 재현 외 다른 스타일.

## 6. Open Questions

없음.

## 7. Related Documents

- 원본 `legacy/muhan/src/command12.c:20`, `command8.c:309·1339`, `creature.c:897`
- `packages/server/src/items/carriedTargetResolver.ts`, `world/roomTargetResolvers.ts`, `world/gameTime.ts`, `combat/constants.ts`, `ws/liveWorldWiring.ts`
- 상위 이슈 #202 분할: 봐(대상) `info-look-target`, 누구·사용자검색 `info-who-list`
