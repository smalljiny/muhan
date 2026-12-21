# 검색·추적 — 탐색 기술 Spec

**Status**: Draft
**Date**: 2026-12-21
**Author**: mario
**Issue**: #344 (partial)

> **Scope**: 이슈 #344 "도둑·탐색 기술 — 훔쳐·엿봐·검색·추적"의 네 동사 중 **탐색 둘**, `검색`·`찾아`(원본 `search`, `command5.c:549-641`)와 `추적`(원본 `track`, `command4.c:881-930`)을 옮긴다. 검색은 숨은 출구·물건·사람·몬스터를 하나씩 굴려 찾은 것을 **본인에게 한 번 출력**하고 상태를 남기지 않는다(D8 — 방 투영 무변경). 추적은 방에 남은 마지막 퇴장 출구 이름(`room.track`)을 읽는다. 포트에는 이 흔적을 쓰는 곳이 없어서, `RoomNode.track` 라이브 필드와 이동·가·도망의 기록 지점을 함께 넣는다(D9·D10). 와이어에는 명령 `world:search`·`world:track`과 이벤트 `world:searched`·`world:searchObserved`·`world:tracked`·`world:trackObserved`를 더하고, `PROTOCOL_VERSION`을 merge-base develop 값 + 1로 올린다(D13). `엿봐`·`훔쳐`는 후속 토픽이다(§1.3, §5). 기준 문서는 새 `docs/specs/thief-search-skills.md`다. 분할 뒤 범위에 맞춰 토픽 이름은 `search-track-skills`를 권장한다. 스펙 작성 시점 develop(31de9e67)의 `PROTOCOL_VERSION`은 56이다. item-give-command(PR #367)가 57을 쓰므로, 그쪽이 먼저 병합되면 이 토픽은 58이 된다.

## 1. Overview

### 1.1 Background

**동사는 클라이언트 동사 표에만 있다.** `packages/client/src/commandLine/oracleVerbTable.ts:110·116·117`에 `추적`→`track`, `검색`·`찾아`→`search`가 있다. `packages/client/src/commandLine/interpretCommandLine.ts`의 `HANDLERS`에는 이 두 handler가 없어서 입력이 passthrough(`debug:echo`)로 간다. `docs/specs/command-line-verbs.md:131`의 남는 passthrough 표는 `steal`·`peek`·`search`·`track`을 #344에 배정했다. 서버 핸들러와 와이어 명령은 없다.

**명령 테이블**(`legacy/muhan/src/global.c`, EUC-KR — `iconv -f euc-kr -t utf-8 -c`로 읽는다): `{ "추적", 21, track }`(:283), `{ "엿봐", 22, peek }`(:284), `{ "검색", 24, search }`(:289), `{ "찾아", 24, search }`(:290), `{ "훔쳐", 36, steal }`(:304). 주문 표의 `{ "추적", STRACK, magictrack, 4 }`(:597)는 `주문` 명령의 인자라 이 동사와 다르다(§5).

**클래스 값**(`mtype.h:100-105`): RANGER(포졸) 7, THIEF(도둑) 8, INVINCIBLE 9, CARETAKER 10, SUB_DM 11, DM 12. 원본 `bonus[]`(`global.c:57-61`)는 포트의 `bonusOf`(`packages/shared/src/stats/tables.ts:57`)다. `c(x) = (x+3)/4`는 C 정수 나눗셈(`Math.trunc`)이다.

#### 1.1.1 원본 판정 표 — `search`(command5.c:549-641)

인자를 읽지 않고, 직업 제한도 없다.

| # | 단계 | 줄 | 원문·식 |
|---|---|---|---|
| 1 | 확률 `chance = 15 + 5*bonus[piety] + c(level)*2` → `min(chance, 90)` | :563-564 | — |
| 2 | 포졸이면 `chance = 100`(1행 상한 뒤에 적용). 포졸 가산식 `+= c(level)*8`은 주석 처리된 죽은 코드다 | :565-569 | — |
| 3 | 실명(PBLIND)이면 `min(chance, 20)` — 포졸도 20으로 깎인다 | :570-571 | — |
| 4 | `class >= CARETAKER`면 `chance = 100`. 실명 검사 뒤라 실명이어도 100이다 | :572-573 | — |
| 5 | 대기 `t < LT(LT_SERCH)` → 거부. **은신 해제 전**에 검사하므로 대기 거부면 은신이 유지된다 | :575-581 | `please_wait`: "1초만 기다리세요." / "%d초동안 기다리세요."(`misc.c:734-742`) |
| 6 | 은신 해제 `F_CLR(PHIDDN)` | :583 | — |
| 7 | 대기 기록 `ltime = t`. 포졸은 `interval = 3`, 그 밖은 7(CARETAKER 이상도 7) | :585-589 | — |
| 8 | 출구 순회: `XSECRT && mrand(1,100) <= chance`이고 `(!XINVIS \|\| 본인 PDINVI) && !XNOSEE`이면 찾는다. **굴림이 가시성 검사보다 먼저**라 XSECRT 출구마다 굴림 1회를 늘 쓴다 | :591-600 | "\n출구를 찾았습니다: %s."(출구 이름) |
| 9 | 바닥 물건 순회: `OHIDDN && 굴림`이고 `!OINVIS \|\| 본인 PDINVI`이면 찾는다 | :602-610 | "\n당신은 %1i%j 찾았습니다."(`"3"` 을/를) |
| 10 | 방 사람 순회(`first_ply`): `PHIDDN && !PDMINV && 굴림`이고 `!PINVIS \|\| 본인 PDINVI`이면 찾는다. 본인은 6단계에서 은신이 풀려 후보가 아니다 | :612-621 | "\n당신은 숨어있는 %S%j 찾아내었습니다."(`%S` = 이름 원문, `님` 없음) |
| 11 | 방 몬스터 순회(`first_mon`): `MHIDDN && 굴림`이고 `!MINVIS \|\| 본인 PDINVI`이면 찾는다 | :623-631 | "\n당신은 숨어있는 %1M%j 찾아내었습니다." |
| 12 | 본인을 뺀 방 전원에게 늘 알린다 | :633 | "\n%M이 주변을 샅샅이 뒤져봅니다." |
| 13 | 하나라도 찾았으면 방에 한 줄 더 알린다. 하나도 못 찾았으면 본인에게 알린다 | :635-639 | "\n%s가 뭘 발견한것 같군요!"(`F_ISSET(ply, MMALES)`면 `그`, 아니면 `그녀`) / "당신은 아무것도 찾지 못했습니다." |

- **찾은 결과는 출력뿐이다.** 어느 대상의 플래그도 바꾸지 않는다. 숨은 출구는 그 뒤에도 방 목록에 나오지 않고, 숨은 사람의 은신도 풀리지 않는다. 찾아진 사람에게 따로 알리지도 않는다. 그 사람은 12·13행의 방 알림만 받는다.
- 13행의 `MMALES`(12)는 몬스터 비트다. 하지만 플레이어 비트 `PMALES`와 번호(12)가 같아서 결과는 플레이어 성별을 따른다.
- 자동 수색 `auto_search`(command2.c:1757-1825)는 같은 순회에 다른 확률식(포졸 가산)을 쓴다. 다만 유일한 호출부(command2.c:567-571)가 주석 처리돼 있어 실행되지 않는다.

#### 1.1.2 원본 판정 표 — `track`(command4.c:881-930)

인자를 읽지 않는다.

| # | 단계 | 줄 | 원문·식 |
|---|---|---|---|
| 1 | `class != RANGER && class < INVINCIBLE` | :890-893 | "포졸만 쓸수 있는 명령입니다." |
| 2 | 은신 해제 `F_CLR(PHIDDN)`. 검색과 반대로 **대기 검사 전**이라 대기 거부여도 은신이 풀린다 | :895 | — |
| 3 | 대기 `t < LT(LT_TRACK)` → 거부 | :897-903 | `please_wait` |
| 4 | 대기 기록 `ltime = t`, `interval = 5 - bonus[dexterity]`. 민첩 보너스가 5 이상이면 0 이하라 다음 시도에 대기가 없다 | :905-906 | — |
| 5 | 실명 → 거부. 대기는 이미 기록된 뒤다 | :908-911 | "당신은 눈이 멀어 있습니다. 도저히 추적을 할 수 없습니다." |
| 6 | 확률 `chance = 25 + (bonus[dexterity] + c(level))*5`. 상한도 클래스별 100도 없다 | :912 | — |
| 7 | `mrand(1,100) > chance` | :914-917 | "추적 실패!" |
| 8 | `room->track[0] == 0` | :919-922 | "아무런 흔적이 남아있지 않습니다." |
| 9 | 성공: 본인에게 출력하고 방(본인 제외)에 알린다 | :924-925 · :926 | "%s쪽으로 흔적이 나 있습니다."(`track` 문자열) · "\n%M이 적이 지나간 흔적을 찾았습니다." |

#### 1.1.3 원본 흔적 기록 — `room->track`

흔적은 방 구조체의 `char track[80]`(`mstruct.h:150`)이다. 방 파일과 함께 통째로 저장·적재되고, 아래 세 곳만 쓴다. 세 곳 모두 **출발 방**에 **나간 출구 이름**을 덮어쓰며, 출발 방이 `RPTRAK`(방 비트 18, "Permanent tracks in room", `mtype.h:319`)이면 쓰지 않는다.

| 쓰는 곳 | 줄 | 시점 |
|---|---|---|
| `move`(방향 이동) | command2.c:495-496 | 등반·은신 단계 뒤, **목적지 게이트(레벨·정원·패거리·결혼) 전**. 목적지에서 거부돼도 흔적은 남는다 |
| `go`(가·들어가) | command6.c:239-240 | `move`와 같은 위치다(공격 대기·등반·은신 뒤, 목적지 게이트 전) |
| `flee`(도망) | command7.c:102-103 | 출구 선택·은신 해제 뒤, 도착 판정("어떤 힘에 의해 다시 되돌아 왔습니다." :115-120) 전. 되돌아와도 남는다 |
| `sneak` | command10.c:170-171 | 명령 표에서 주석 처리돼(`global.c:351`) 실행되지 않는다 |

몬스터 이동·귀환·순간이동은 흔적을 쓰지 않는다. 기준 데이터 `data/world/rooms.json`은 변환기 `packages/port/parseRoom.js:24·130`이 오프셋 104에서 추출한 흔적을 싣는다.

- 방 2341개 중 2136개에 흔적이 있다.
- 값은 출구 이름이다. 가장 긴 값은 7자(`금으로 된 문`)다.
- 많이 나오는 값은 `북` 440, `서` 415, `동` 390, `남` 359, 빈 값 205다.
- `RPTRAK` 방 31개(8034, 8070~8108 대역)는 모두 빈 값이다. 이 방에서 추적하면 늘 "아무런 흔적이 남아있지 않습니다."가 나온다.

#### 1.1.4 포트 현황 (develop 31de9e67, `PROTOCOL_VERSION` 56)

| 재사용 대상 | 위치 | 쓰임 |
|---|---|---|
| 단일 시도 대기 저장소(`remaining`·`consume`·`clear`, `nextAt = now + interval`) | `packages/server/src/ws/hideCooldowns.ts` `createHideCooldowns`. `packages/server/src/ws/pickCooldowns.ts`가 같은 구현을 별도 인스턴스로 쓴다 | LT_SERCH·LT_TRACK(D6) |
| 대기 문구 | `packages/server/src/ws/castGates.ts:172` `pleaseWaitMessage` | 검색 5행·추적 3행 |
| 도둑 기술 한 판 선례(은신 해제 → 대기 → 굴림 → 관찰자) | `packages/server/src/ws/handlers/doorPick.ts` `runPick`, `packages/server/src/ws/doorDeps.ts` `assembleDoorDeps`(시전 deps 참조를 그대로 싣는다) | 핸들러·deps 모양 |
| 굴림 seam `mrand(min,max)` | 시전 deps `rng`(프로덕션 `defaultCombatRng`) | D7 |
| 은신 해제 헬퍼 | 시전 deps `releaseStealth`(`packages/server/src/ws/stealthRelease.ts`, #247 단일 참조) | 검색 6행·추적 2행 |
| 합성 P-flag(PBLIND·PDINVI·PHIDDN·PINVIS·PDMINV) | `packages/server/src/character/flags.ts` `composeCharacterFlags`, 시전 deps `resolveActorFlags` | 확률·가시성 |
| 유효 능력치·보너스 | `shared` `effectiveStatsAt`·`StatIndex`·`bonusOf`(`doorPick.ts` 선례) | 신앙심·민첩 |
| 출구·물건·몬스터 비트 | `packages/server/src/world/door.ts` `XSECRT`·`XINVIS`·`XNOSEE`·`hasFlag`, `packages/server/src/world/hexFlags.ts` `OHIDDN`·`OINVIS`·`MHIDDN`·`MINVIS`·`F_ISSET` | 8~11행 |
| 방 표시 필터(XSECRT·OHIDDN·MHIDDN은 늘 숨긴다) | `packages/server/src/world/roomView.ts:81-97` | D8 — 바꾸지 않는다 |
| 점유자 순서 | `packages/server/src/world/nameOrder.ts` `orderOccupants`(방 뷰와 같은 순서) | 검색 10행 |
| 투명 행위자 관찰자 처리 | `packages/server/src/ws/observerBroadcast.ts` `actorObservedForFlags`(`world:hideObserved` 선례, `packages/server/src/ws/handlers/hide.ts:66-88`) | D11 |
| 이동 단계 본체 | `packages/server/src/world/tryMove.ts:399-470` `moveThroughExit`. `tryMove`(방향·이름)와 `packages/server/src/ws/handlers/go.ts`가 함께 쓴다 | D10 |
| 도망 실행 | `packages/server/src/ws/handlers/flee.ts:173-222` `runFlee` — 은신 해제(:205) 뒤에 도착 판정(:208)을 한다 | D10 |
| 방 로더 | `packages/server/src/world/worldGraph.ts:60-90` `toRoomNode`(`trap` 선례) | D9 |

포트는 흔적을 쓰지 않는다고 명시해 두었다.

- `packages/server/src/world/flee.ts:37`(D8)과 `packages/server/src/ws/handlers/flee.ts:236`: "방 추적(RPTRAK)을 기록하지 않는다".
- `packages/server/src/ws/handlers/go.ts:32`와 `docs/specs/movement-rooms.md:413·424·486`: "추적 기록 미이식".

숨은 대상은 이름만 알면 이미 쓸 수 있다.

- 숨은 물건: 원본 `find_obj`처럼 포트 바닥 리졸버도 `OHIDDN`을 보지 않는다(`packages/server/src/world/roomTargetResolvers.ts:191`). 이름을 알면 이미 집을 수 있다.
- 숨은 출구: `findMoveExit`가 `XNOSEE`만 빼므로(`tryMove.ts` (2)) 이름으로 지나갈 수 있다.

기준 데이터에는 XSECRT 출구 46개, OHIDDN 바닥 물건 33개(예: 50번 방 `숨겨진 돈주머니`), MHIDDN embedded 몬스터 19마리가 있다.

### 1.2 Purpose

입력란 `검색`·`찾아`·`추적`이 원본 `search`·`track`과 같은 판정 순서·확률·대기·문구로 동작하게 한다. 추적이 읽을 방 흔적도 원본과 같은 시점(이동·가·도망)에 기록되게 한다.

### 1.3 결합 근거와 분할 (Mergeable Unit Check)

이슈의 네 동사는 서로 독립이다. 넷 모두 따로 배포하고 되돌릴 수 있으므로 분할 신호(독립 목표 3개 이상)에 해당한다. 성격으로 보면 두 묶음으로 나뉜다.

- **탐색**(검색·추적): 대상을 지목하지 않는 방 단위 기술이다. 물건·금화·PvP 상태를 바꾸지 않는다.
- **도둑**(엿봐·훔쳐): 같은 방 사람·몬스터를 지목하고 대상의 소지품을 해석한다(`find_crt` 몬스터 → 사람 순, `find_obj(crt->first_obj)`). 훔쳐는 물건을 옮기고, 성향 게이트·적대·PvP 타이머가 붙는다.

| 토픽 | 범위 | 순서 근거 |
|---|---|---|
| **이 스펙** (`search-track-skills` 권장) | `검색`·`찾아`·`추적` + 흔적 기록 | 진행 중인 물건 토픽(item-give-command·item-burn-appraise)과 겹치는 상태가 없어 지금 진행할 수 있다 |
| 후속 (`thief-peek-steal-skills` 권장) | `엿봐`(command4.c:940-1028), `훔쳐`(command6.c:723-883) | 훔쳐의 물건 이동은 item-give-command의 owner 교체 경로(`markObjectDirty({...doc, owner})`)를 재사용해야 하므로 그 PR이 병합된 뒤에 진행한다. 몬스터 소지품(라이브 `ItemInstance`)을 캐릭터 objects 문서로 바꾸는 방식도 정해야 한다(§5) |

이 스펙 안에서 검색(G1)과 추적(G2)은 각각 따로 배포할 수 있지만 한 PR로 묶는다. 근거는 다음과 같다.

- 와이어 모양이 같다. 둘 다 인자 없는 `world:` 명령 + 본인 결과 + 관찰자 통지다.
- 새 와이어 파일 한 쌍, deps 묶음 하나, 입력란·표시 파일 한 쌍, 실소켓 통합 하네스 하나를 함께 쓴다. 따로 내면 프로토콜 상향, 공유 파일 자리 편집, 검증을 두 번 해야 한다.
- 목표가 두 개라 분할 신호에 해당하지 않는다.

흔적 기록(G3)은 추적의 유일한 입력이다. 추적과 떼어 내면 추적은 늘 "흔적 없음"이나 부팅 데이터의 고정값만 낸다.

| 기준 | 판정 |
|---|---|
| 독립 배포 | 이 토픽만 병합해도 동작한다(새 명령·이벤트·동사 행, `RoomNode.track` 기록). 기존 이동·도망 응답은 바뀌지 않는다 |
| 독립 되돌림 | 되돌리면 세 동사는 다시 passthrough가 되고 흔적 기록이 사라진다. 흔적을 읽는 다른 기능은 없다 |
| 다른 PR과 독립 | item-give-command(PR #367, 57)와 item-burn-appraise(스펙 작성 중)는 공유 파일의 **물건 항목 자리**와 정보 유니온의 compare 뒤를 쓴다. 이 토픽은 **숨어(`world:hide`) 항목 바로 뒤**를 쓴다(§3.7). 프로토콜 번호만 병합 순서에 따라 정해진다(D13) |

## 2. Goals

- **G1 검색**: `world:search`를 §1.1.1 1~13행의 순서·확률·대기·문구로 처리한다. 결과는 본인 이벤트 하나와 관찰자 이벤트 하나다. 은신 해제·대기 기록 외에는 방과 대상의 상태를 바꾸지 않는다.
- **G2 추적**: `world:track`을 §1.1.2 1~9행의 순서·확률·대기·문구로 처리한다.
- **G3 흔적 기록**: 로더가 `RoomNode.track`을 `rooms.json`의 `track`으로 채운다. 방향 이동·가(`moveThroughExit`)와 도망(`runFlee`)은 §1.1.3 시점에 출발 방에 나간 출구 이름을 쓴다. `RPTRAK` 방은 쓰지 않는다.
- **G4 와이어·입력란·표시**: 명령 2개와 이벤트 4개를 새 파일에 두고 `PROTOCOL_VERSION`을 merge-base + 1로 올린다. `HANDLERS`에 `search`·`track`을 더하고, 네 이벤트의 문구를 원문 형식으로 그린다.
- **검증 가능 완료 기준**:
  - 원본 줄 번호를 단 판정·문구 표 테스트가 §1.1.1 1~13행과 §1.1.2 1~9행을 덮는다.
  - 굴림 property가 통과한다. 굴림 횟수가 후보 수와 같고, 찾은 목록이 후보의 순서를 지킨 부분열이며, 방과 대상이 바뀌지 않는다.
  - 흔적 기록 테스트가 이동·가·도망의 목적지 거부·되돌아옴 경로까지 고정한다.
  - 실소켓 통합 테스트가 기준 데이터 50번 방의 숨은 물건 검색과 흔적 추적을 끝까지 관통한다.
  - 동결 파일 diff가 0이다. 예외는 §3.7 "기존 줄 변경" 표뿐이다.

## 3. Architecture

### 3.1 구성 요소

| 구성 요소 | 위치 | 변경 |
|---|---|---|
| `worldSearchCommandSchema`·`worldTrackCommandSchema` | 새 `packages/shared/src/protocol/searchTrackCommands.ts`(< 40) | 새 스키마. 머리말에 인자 없음과 응답 규칙 |
| 네 이벤트 스키마 | 새 `packages/shared/src/protocol/searchTrackEvents.ts`(< 100) | 새 스키마. 머리말에 수신 범위와 투명 행위자 규칙 |
| union 등록 | `packages/shared/src/protocol/commands.ts`·`packages/shared/src/protocol/events.ts` | import 1줄 + 주석 1줄 + variant 2줄(명령)·4줄(이벤트) |
| export·버전 | `packages/shared/src/protocol/index.ts`·`packages/shared/src/protocol/version.ts` | 새 export 블록 2개, merge-base + 1과 이력 주석 |
| 방 흔적 필드 | `packages/shared/src/worldGraph.ts` | `RoomNode.track?: string`(필드 주석에 라이브 가변·비영속 명시), 머리말 가변성 문단에 1줄 |
| 방 비트 | `packages/server/src/world/roomFlags.ts` | `RPTRAK = 18` 상수 1개 |
| 순수 규칙 | 새 `packages/server/src/world/searchTrack.ts`(< 220) | `searchChance`·`searchInterval`·`collectSearchFinds`·`canTrack`·`trackInterval`·`trackChance`·`recordTrack`, 문구 표 `SEARCH_TRACK_TEXT`, 클래스 로컬 사본 `SEARCH_TRACK_CLASS` |
| 로더 | `packages/server/src/world/worldGraph.ts` | `RawRoom.track?: string`, `track: raw.track ?? ''` |
| 흔적 기록 | `packages/server/src/world/tryMove.ts`, `packages/server/src/ws/handlers/flee.ts` | 파일마다 `recordTrack(sourceRoom, exit.name)` 호출 1줄 + import + 주석 갱신 |
| deps 조립 | 새 `packages/server/src/ws/searchTrackDeps.ts`(< 90) | `assembleSearchTrackDeps(castDeps)` — 시전 deps 참조를 그대로 싣고 대기 저장소 2개를 만든다(D6) |
| 핸들러 | 새 `packages/server/src/ws/handlers/search.ts`(< 200)·`packages/server/src/ws/handlers/track.ts`(< 170) | `createSearchHandler`·`createTrackHandler` |
| 등록 | `packages/server/src/ws/router.ts`·`packages/server/src/ws/commandRegistryDeps.ts` | `searchTrack?` 필드와 등록 블록, 조립 1줄 |
| 입력란 | 새 `packages/client/src/commandLine/interpretSearchTrackCommand.ts`(< 40), `packages/client/src/commandLine/interpretCommandLine.ts` | 해석 함수, `HANDLERS` 2행 |
| 표시 | 새 `packages/client/src/components/describeSearchTrackEvent.ts`(< 110), `packages/client/src/components/describeEvent.ts` | 네 이벤트 문구, 분기 2줄 |
| 이벤트 분류 표 | `packages/client/src/transport/errorLifetime.ts`·`packages/client/src/components/combatLogFilter.ts` | `Record<ServerEvent['type'], boolean>`에 4행씩 |

### 3.2 와이어 계약 (프로토콜 merge-base + 1)

```ts
// packages/shared/src/protocol/searchTrackCommands.ts — 인자 없음(world:hide 선례)
export const worldSearchCommandSchema = z.strictObject({ type: z.literal('world:search'), id: z.string().optional() })
export const worldTrackCommandSchema  = z.strictObject({ type: z.literal('world:track'),  id: z.string().optional() })

// packages/shared/src/protocol/searchTrackEvents.ts
const searchFindSchema = z.strictObject({
  kind: z.enum(['exit', 'item', 'player', 'creature']),
  name: z.string().min(1),
})
worldSearchedEventSchema       = { type: 'world:searched', finds: z.array(searchFindSchema) }          // 본인, 원본 출력 순서
worldSearchObservedEventSchema = { type: 'world:searchObserved', actor: occupantRef, found: boolean, actorMale: boolean } // 관찰자
worldTrackedEventSchema        = { type: 'world:tracked', outcome: z.enum(['failed', 'none', 'found']),
                                   direction: z.string().min(1).nullable() }                            // 본인, refine: found ⇔ direction !== null
worldTrackObservedEventSchema  = { type: 'world:trackObserved', actor: occupantRef }                    // 관찰자(성공 때만)
```

- 네 이벤트는 상태 이벤트라 correlationId를 싣지 않는다. 굴림 전 거부(대기·직업·실명)는 `error{rule_rejected, 원문, correlationId: id}`로 보낸다(`world:hide`·`world:door` 선례).
- `finds[].name`은 서버가 정한 표시 이름이다(출구·물건·몬스터는 `name`, 사람은 캐릭터 이름). 조사와 `님`은 클라이언트가 붙인다(D4).
- 찾은 사람의 characterId는 싣지 않는다. 원본도 이름만 출력하고, 이 이벤트로 지목 경로를 열지 않기 위해서다.
- `actorMale`은 원본 13행의 `그`/`그녀` 선택값이다. `character.gender === 1`이면 true다(`moveGates.ts:81` `MOVE_GATE_MALE` 규약). 성별이 미설정이면 false라 `그녀`가 된다.
- 하위 비호환: 판별 union에 variant를 더하므로 구버전은 새 메시지를 거부한다. 버전을 올려 핸드셰이크 단계에서 막는다.

### 3.3 서버 흐름 — `world:search`(`handlers/search.ts`)

| 단계 | 동작 | 원본 |
|---|---|---|
| 0 | 명령 narrow → 라이브 엔트리·방 해석(없으면 `error{internal}`). `now`를 1회 읽고 `flags = composeCharacterFlags(character, now)`를 만든다 | — |
| 1 | `chance = searchChance({class, level, pietyBonus: bonusOf(유효 piety), blind: PBLIND})` — 순수 계산이라 부수효과가 없다 | :563-573 |
| 2 | `searchCooldowns.remaining(id, now) > 0`이면 `error{rule_rejected, pleaseWaitMessage(남은 초)}`. 은신은 유지된다 | :575-581 |
| 3 | `releaseStealth(id)` | :583 |
| 4 | `searchCooldowns.consume(id, now, searchInterval(class))` — 포졸 3, 그 밖 7 | :585-589 |
| 5 | `collectSearchFinds(...)`(§3.5) — 출구 → 바닥 물건 → 사람 → 몬스터 순으로 후보마다 `rng(1,100)`을 1회 굴린다 | :591-631 |
| 6 | 본인을 뺀 방 전원에게 관찰자 이벤트 `world:searchObserved{actor, found: finds.length > 0, actorMale}`를 보낸다. 행위자가 투명하면 `actorObservedForFlags`로 PDINVI 없는 관찰자를 건너뛴다(D11). 이름이 해석되지 않으면 보내지 않는다. 전송 실패는 격리한다(`isolateCall`) | :633-637 |
| 7 | 본인에게 `[world:searched{finds}]`를 반환한다. 빈 배열이면 클라이언트가 "당신은 아무것도 찾지 못했습니다."를 그린다 | :597·:607·:618·:628·:639 |

### 3.4 서버 흐름 — `world:track`(`handlers/track.ts`)

| 단계 | 동작 | 원본 |
|---|---|---|
| 0 | 명령 narrow → 라이브 엔트리·방 해석, `now` 1회 | — |
| 1 | `!canTrack(class)`이면 `error{rule_rejected, "포졸만 쓸수 있는 명령입니다."}`. 부수효과는 없다 | :890-893 |
| 2 | `releaseStealth(id)` — 대기 검사보다 먼저 한다 | :895 |
| 3 | `trackCooldowns.remaining > 0`이면 `pleaseWaitMessage`로 거부한다(은신은 이미 풀린 뒤다) | :897-903 |
| 4 | `trackCooldowns.consume(id, now, trackInterval(dexBonus))` — `5 - bonusOf(유효 민첩)`. 0 이하면 다음 시도에 대기가 없다 | :905-906 |
| 5 | 은신 해제 뒤 엔트리로 합성한 flags에 PBLIND가 있으면 `error{rule_rejected, "당신은 눈이 멀어 있습니다. 도저히 추적을 할 수 없습니다."}`. 대기 기록과 은신 해제는 그대로 남는다 | :908-911 |
| 6 | `rng(1,100) > trackChance({level, dexBonus})`이면 `[world:tracked{outcome:'failed', direction:null}]` | :912-917 |
| 7 | `(room.track ?? '') === ''`이면 `[world:tracked{outcome:'none', direction:null}]` | :919-922 |
| 8 | 관찰자 `world:trackObserved{actor}`(검색 6단계와 같은 투명 처리)를 보낸 뒤 본인에게 `[world:tracked{outcome:'found', direction: room.track}]` | :924-926 |

### 3.5 순수 규칙 (`world/searchTrack.ts`)

```ts
searchChance({ class, level, pietyBonus, blind }): number
  // c = min(15 + 5*pietyBonus + trunc((level+3)/4)*2, 90); RANGER → 100; blind → min(c, 20); class >= CARETAKER → 100
searchInterval(cls): number                 // RANGER 3, 그 밖 7
collectSearchFinds(input, roll: () => number): SearchFind[]
  // input: { exits, items, creatures, occupants(orderOccupants 순서 id), searcherId, seesInvisible, chance,
  //          resolveFlags(id), resolveName(id) }
  // 출구: XSECRT → roll() <= chance → (!XINVIS || seesInvisible) && !XNOSEE
  // 물건: room.items 바닥 1단(contains로 내려가지 않음) OHIDDN → roll → (!OINVIS || seesInvisible)
  // 사람: 본인 제외, 합성 flags PHIDDN && !PDMINV → roll → (!PINVIS || seesInvisible). 이름 미해석은 굴림 뒤 목록에서 뺀다
  // 몬스터: hpcur > 0만(사망 대기 개체는 원본 목록에 없다 — 굴리지 않는다) MHIDDN → roll → (!MINVIS || seesInvisible)
canTrack(cls): boolean                      // cls === RANGER || cls >= INVINCIBLE
trackInterval(dexBonus): number             // 5 - dexBonus
trackChance({ level, dexBonus }): number    // 25 + (dexBonus + trunc((level+3)/4))*5, 상한 없음
recordTrack(room: RoomNode, exitName: string): void  // !hasFlag(room.flags, RPTRAK)이면 room.track = exitName (in-place)
```

- `world/`는 `combat/`을 import하지 않는다. 그래서 클래스 값은 로컬 사본 `SEARCH_TRACK_CLASS = { RANGER: 7, INVINCIBLE: 9, CARETAKER: 10 }`으로 두고, 테스트가 `combat/constants.ts`와 값이 같은지 단언한다(`stealth.ts` `STEALTH_CLASS`·`door.ts` `DOOR_CLASS` 선례).
- `recordTrack` 외의 함수는 입력을 바꾸지 않는다. `roll`에는 `() => deps.rng(1, 100)`을 넘긴다.
- `SEARCH_TRACK_TEXT`는 서버가 내는 거부 원문 두 개(직업·실명)를 담는다. 대기 문구는 `pleaseWaitMessage`를 쓴다.

### 3.6 흔적 기록 (G3)

| 경로 | 위치 | 삽입 |
|---|---|---|
| 방향·이름 이동, 가·들어가 | `packages/server/src/world/tryMove.ts` `moveThroughExit` | (5) `runStealthStep` 뒤, (6) `profile.evaluateDestination` 앞에 `recordTrack(sourceRoom, exit.name)`을 넣는다. 출발 측 거부·낙상 멈춤·공격 대기 거부는 그 앞에서 끝나므로 흔적을 쓰지 않는다. 목적지 측 거부는 흔적을 쓴 뒤에 일어난다(원본과 같다) |
| 도망 | `packages/server/src/ws/handlers/flee.ts` `runFlee` | `releaseStealth` 뒤, `checkFleeArrival` 앞에 `recordTrack(sourceRoom, exit.name)`을 넣는다. `failed`·`not-fighting`은 쓰지 않고 `bounced`·`fled`는 쓴다 |
| 귀환·초인의 돌·밀어 등 출구 없는 재배치 | `relocateOccupant` 직접 호출부 | 쓰지 않는다(원본에도 없다). `relocateOccupant` 자체에도 넣지 않는다. 도망은 그보다 앞에서(되돌아옴 포함) 흔적을 써야 하기 때문이다 |

- 로더: `track: raw.track ?? ''`. `RoomNode.track`은 리터럴 픽스처 호환을 위해 선택 필드로 둔다(`lolevel`·`trap` 선례). 소비자는 `room.track ?? ''`로 읽는다.
- 비영속: 포트는 방을 저장하지 않는다(문 상태 D3 선례). 재시작하면 기준 데이터 값으로 돌아간다.
- 투영 무변경: `world:room`·`projectRoomView`에 흔적을 싣지 않는다.

### 3.7 파일 상한·병행 토픽

**병행 토픽**: item-give-command(#343 partial, PR #367, `PROTOCOL_VERSION` 57)는 공유 파일의 **물건 항목 자리**를 쓴다.

| 파일 | item-give-command 자리 |
|---|---|
| `commands.ts` | `turnCooldownSkillCommandSchema` import 뒤, `bankCommandSchema,` 뒤 |
| `events.ts` | `inventoryItemView` import 뒤, `itemConsumedEventSchema,` 뒤 |
| `router.ts` | `createDrinkHandler` 근처 import, `item:merchant` 등록 뒤 |
| `interpretCommandLine.ts` | `interpretEquipCommand` import 뒤, `['drop', …]` 뒤 |
| `describeEvent.ts` | `describeDoorEvent` 근처 import, `itemText` 분기 뒤 |
| `errorLifetime.ts`·`combatLogFilter.ts` | `'item:consumed'` 뒤 |
| shared `worldGraph.ts` | 머리말 12행 뒤 |

item-burn-appraise(#343 후속, 스펙 작성 중)가 쓰는 자리는 다음과 같다.

| 파일 | item-burn-appraise 자리 |
|---|---|
| `events.ts` | `itemBurnedEventSchema,`(union, :609) 뒤 |
| `router.ts` | `shop` 뒤 |
| `commandRegistryDeps.ts` | `merchant:` 줄 뒤 |
| `errorLifetime.ts`·`combatLogFilter.ts` | `'item:burned'` 행 뒤(:71·:131) |
| 정보 유니온(`info:query` action·`info:result`) | 비교(compare) 바로 뒤 |

이 토픽은 **숨어(`world:hide`) 항목 바로 뒤**를 쓰고, 항목을 더하기만 한다. 정보 유니온(`info:*`)은 건드리지 않는다. 기존 줄을 바꾸거나 지우는 곳은 아래 "기존 줄 변경" 표뿐이다(D14).

| 파일 | 이 토픽 자리 |
|---|---|
| `packages/shared/src/protocol/commands.ts` | import: `import { goCommandSchema } from './movementCommands.js'` 줄 바로 뒤. union: `world:hide` variant의 닫는 `}),` 바로 뒤(문 명령 주석 앞)에 주석 1줄 + 2줄 |
| `packages/shared/src/protocol/events.ts` | import: `import { fellEventSchema, fellObservedEventSchema } from './fallEvents.js'` 바로 뒤. union: `world:hideObserved` variant의 닫는 `}),`(:497 부근) 바로 뒤(문 명령 결과 주석 앞)에 주석 1줄 + 4줄. `itemBurnedEventSchema,`(:609)와 떨어져 있다 |
| `packages/shared/src/protocol/index.ts` | `export { fellEventSchema, fellObservedEventSchema } from './fallEvents.js'` 바로 뒤에 새 블록 2개 |
| `packages/shared/src/protocol/version.ts` | 상수와 이력(번호는 D13). 같은 상수는 나중에 병합되는 쪽이 다시 매긴다 |
| `packages/shared/src/worldGraph.ts` | `RoomNode`의 `trap?` 필드 뒤에 `track?` 필드. 머리말은 "방 flags와 exit flags를 혼동하지 않는다" 줄 바로 뒤에 1줄(item-give-command의 머리말 12행 삽입과 떨어진 자리) |
| `packages/server/src/ws/router.ts` | import: `createHideHandler` import 줄 바로 뒤. 필드: `hide?` 필드 바로 뒤. 등록: `world:hide` 등록 블록 바로 뒤에 새 `if (deps?.searchTrack …)` 블록 |
| `packages/server/src/ws/commandRegistryDeps.ts` | import: `assembleSelfBuffDeps` import 바로 뒤. 조립: `hide: wiring.hideDeps,` 줄 바로 뒤 |
| `packages/client/src/commandLine/interpretCommandLine.ts` | import: `interpretTurnCooldownSkillCommand` import 바로 뒤. `HANDLERS`: `['hide', …]` 행 바로 뒤에 2행 |
| `packages/client/src/components/describeEvent.ts` | import: `describeMovementEvent` import 바로 뒤. 분기: `if (movementText !== undefined) return movementText` 바로 뒤에 2줄 |
| `packages/client/src/transport/errorLifetime.ts` | 본인 이벤트 2행: `'world:hid': true,`(:91) 바로 뒤에 주석 1줄 + 2행. 관찰 이벤트 2행: `'world:hideObserved': false,`(:151) 바로 뒤에 주석 1줄 + 2행 |
| `packages/client/src/components/combatLogFilter.ts` | `'world:hideObserved': false,`(:79) 바로 뒤에 주석 1줄 + 4행 |

**기존 줄 변경**(내용이 틀려지는 주석·문서와 스코프 가드 테스트만):

| 파일 | 변경 |
|---|---|
| `packages/server/src/world/flee.ts:37` | D8 "방 추적을 기록하지 않는다"를 "기록 위치는 `ws/handlers/flee.ts`"로 바꾸는 1줄(로직 무변경) |
| `packages/server/src/ws/handlers/flee.ts:236` | 같은 취지로 주석 갱신 |
| `packages/server/src/ws/handlers/go.ts:32` | "이식하지 않는 단계" 목록에서 추적 기록을 뺀다(로직 무변경 — `moveThroughExit`가 쓴다) |
| `packages/server/src/world/worldGraph.test.ts:195-213` | `RoomNode` 키 목록 스코프 가드에 `'track'` 1줄. 의도된 갱신이다(테스트가 새 필드를 고정한다) |
| `docs/specs/movement-rooms.md:413·424·486` | "추적 기록 미이식" 문구를 기록 규칙 링크로 교체 |
| `docs/specs/command-line-verbs.md:131` | #344 행에서 `search`·`track` 제거 |

**동결 파일(diff 0)**:

- 서버 ws 조립·공용: `packages/server/src/ws/plugin.ts`(748), `liveWorldWiring.ts`, `liveWorldWiringBundle.ts`, `liveEntryWiring.ts`, `hideCooldowns.ts`, `pickCooldowns.ts`, `hideWiring.ts`, `castGates.ts`, `observerBroadcast.ts`, `stealthRelease.ts`, `roomViewSources.ts`, `infoDeps.ts`(모두 `packages/server/src/ws/` 아래)
- 서버 ws 핸들러: `packages/server/src/ws/handlers/hide.ts`, `move.ts`, `doorPick.ts`, `infoCommand.ts`
- 서버 world·character: `packages/server/src/world/roomView.ts`, `roomTargetResolvers.ts`, `occupantVisibility.ts`, `stealth.ts`, `nameOrder.ts`, `door.ts`, `hexFlags.ts`(`packages/server/src/world/` 아래), `packages/server/src/character/flags.ts`
- 병행 물건 토픽 파일 전부: `packages/server/src/items/**`, `packages/server/src/ws/giveDeps.ts`, `packages/server/src/ws/handlers/give*.ts`, `packages/shared/src/protocol/give*.ts`, `itemEvents.ts`, `infoEvents.ts`
- 클라이언트: `packages/client/src/commandLine/oracleVerbTable.ts`, `tokenizeCommandLine.ts`, `resolveVerb.ts`, `interpretCoreVerbCommand.ts`, `interpretCommandLine.property.test.ts`, `packages/client/src/components/describeMovementEvent.ts`, `EventLog.tsx`
- 기존 테스트: `packages/server/src/world/tryMove*.test.ts`, `flee*.test.ts`, `goGates*.test.ts`, `roomView*.test.ts`, `packages/server/src/ws/handlers/flee*.test.ts`, `go*.test.ts`, `move*.test.ts`, `hide*.test.ts`
- 기타: `legacy/muhan`, `data/world`, `packages/port`

**기존 파일 상한**(B = 브랜치 merge-base 값, develop 31de9e67 기준 참고값):

| 파일 | 참고 B | 상한 |
|---|---|---|
| `packages/shared/src/protocol/commands.ts` | 712 | B + 4 |
| `packages/shared/src/protocol/events.ts` | 727 | B + 6 |
| `packages/shared/src/protocol/index.ts` | 270 | B + 16 |
| `packages/shared/src/protocol/version.ts` | 52 | B + 4 |
| `packages/shared/src/protocol/version.test.ts`·`index.test.ts` | — | 버전 숫자 단언만 |
| `packages/shared/src/worldGraph.ts` | 322 | B + 8 |
| `packages/server/src/world/roomFlags.ts` | 84 | B + 3 |
| `packages/server/src/world/worldGraph.ts` | 110 | B + 3 |
| `packages/server/src/world/worldGraph.test.ts` | — | B + 1 |
| `packages/server/src/world/tryMove.ts` | 470 | B + 4 |
| `packages/server/src/world/flee.ts` | 164 | B + 0(1줄 교체) |
| `packages/server/src/ws/handlers/flee.ts` | 276 | B + 4 |
| `packages/server/src/ws/handlers/go.ts` | 99 | B + 0(1줄 교체) |
| `packages/server/src/ws/router.ts` | 480 | B + 8 |
| `packages/server/src/ws/commandRegistryDeps.ts` | 125 | B + 2 |
| `packages/client/src/commandLine/interpretCommandLine.ts` | 146 | B + 3 |
| `packages/client/src/components/describeEvent.ts` | 709 | B + 3 |
| `packages/client/src/transport/errorLifetime.ts` | 243 | B + 6 |
| `packages/client/src/components/combatLogFilter.ts` | 162 | B + 5 |
| `docs/specs/command-line-verbs.md` | 179 | B + 3 |
| `docs/specs/transport-protocol.md` | 915 | B + 4(이미 800줄 초과 — 항목 추가만) |
| `docs/specs/movement-rooms.md` | 491 | B + 2 |
| `docs/specs/world-view.md` | 191 | B + 1 |
| `docs/specs/class-skills.md` | 589 | B + 1 |

**새 파일은 테스트를 포함해 모두 400줄 미만이다.** 개별 상한은 §3.1에 적었다. 각 테스트 파일은 400줄 미만, 새 기준 문서 `docs/specs/thief-search-skills.md`는 300줄 미만이다.

### 3.8 입력란·표시

**입력란**(`interpretSearchTrackCommand.ts`): `search`는 `world:search`로, `track`은 `world:track`으로 보낸다. 원본이 `cmnd`를 읽지 않으므로 인자는 버린다. 직업·실명·대기는 서버가 판정하므로 로컬 거부는 없다.

**표시**(`describeSearchTrackEvent.ts`): 물건·몬스터·사람 이름의 조사는 기존 관례대로 병기한다(`을(를)`). 관찰자 문구의 행위자는 원본 `%M`이라 `<이름>님`으로 쓰고, `님` 뒤 조사는 `이`로 고정한다.

| 이벤트 | 문구 |
|---|---|
| `world:searched` | `finds`가 비면 `당신은 아무것도 찾지 못했습니다.` 아니면 항목마다 한 줄씩 만들어 `\n`으로 잇는다. exit `출구를 찾았습니다: <이름>.` / item `당신은 <이름>을(를) 찾았습니다.` / player `당신은 숨어있는 <이름>을(를) 찾아내었습니다.`(`님` 없음, 원본 `%S`) / creature `당신은 숨어있는 <이름>을(를) 찾아내었습니다.` |
| `world:searchObserved` | `<이름>님이 주변을 샅샅이 뒤져봅니다.` + `found`면 `\n<그\|그녀>가 뭘 발견한것 같군요!`(`actorMale`로 선택) |
| `world:tracked` | failed `추적 실패!` / none `아무런 흔적이 남아있지 않습니다.` / found `<direction>쪽으로 흔적이 나 있습니다.` |
| `world:trackObserved` | `<이름>님이 적이 지나간 흔적을 찾았습니다.` |

**분류 표**: `world:searched`·`world:tracked`는 본인 조작 결과라 transient 오류를 해제한다(`true`, `world:hid` 선례). 관찰 이벤트 두 개는 `false`다. `combatLogFilter`에서는 네 개 모두 비전투라 `false`다(`world:hid`·`world:hideObserved` 선례).

### 3.9 원본과의 알려진 차이

| 차이 | 원본 | 포트 |
|---|---|---|
| 대기 영속 | `lasttime`을 캐릭터 파일에 저장 | 라이브 메모리에 둔다. 재접속 뒤에도 남지만 재시작하면 사라진다(D6) |
| 흔적 영속 | 방 파일에 저장 | 라이브 메모리에 둔다. 재시작하면 기준 데이터 값으로 돌아간다(D9) |
| 투명 행위자 관찰 | `broadcast_rom`이 모두에게 보내고, PDINVI 없는 사람에게는 `누군가`로 보인다 | PDINVI 없는 관찰자는 건너뛴다(`world:hideObserved`·`world:doorObserved` 선례, D11) |
| 물건 이름 표지 | `obj_str`이 감지 플래그에 따라 표지를 붙일 수 있다 | 이름만 보인다(기존 아이템 표시 관례) |
| 출력 줄 | 찾을 때마다 `print` 한 줄 | 한 이벤트의 `finds` 배열을 로그 항목 하나에 줄바꿈으로 잇는다 |
| 사망 대기 몬스터 | 목록에 없다 | `hpcur <= 0` 개체는 굴리지 않는다(방 뷰 필터와 같다) |
| `DM` 투명(`PDMINV`) 관찰 | `crt_str`이 DM 플래그로 가린다 | 기존 관찰자 가시성 규칙을 그대로 쓴다(DM 트랙 몫). 검색 후보 제외(10행)는 원본대로 넣는다 |

### 3.10 테스트 전략

- **원본 대조 표 테스트** 새 `packages/server/src/world/searchTrack.test.ts`: `SEARCH_TRACK_TEXT`의 각 행과 확률·대기 식마다 `// command5.c:<줄>`·`// command4.c:<줄>` 주석과 리터럴 기대값을 둔다. `SEARCH_TRACK_CLASS`가 `combat/constants.ts`와 같은지 단언한다.
- **경계**:
  - 검색 확률: 신앙심 보너스 −4·레벨 1이면 −3이라 굴림이 늘 실패한다. 상한 90 직전·직후를 확인한다. 포졸 100, 실명 포졸 20, 실명 CARETAKER 100이다. INVINCIBLE은 100이 아니라 식대로 계산한다.
  - 검색 대기: 포졸 3, 그 밖 7, DM도 7이다.
  - 추적 확률: 민첩 보너스 −4·레벨 1이면 10이다. 100을 넘는 값은 늘 성공한다.
  - 추적 대기: 민첩 보너스 4 → 1초, 5 → 0, 7 → −2(다음 틱에 대기 없음).
  - 대기 문구: 남은 1초는 "1초만 기다리세요.", 0초는 통과다.
  - 추적 직업: 포졸 통과, 도둑 거부, INVINCIBLE 통과다.
- **핸들러** 새 `packages/server/src/ws/handlers/search.test.ts`·`track.test.ts`(`doorPick.test.ts`·`hide.test.ts` 모양):
  - 은신: 검색은 대기 거부면 은신이 유지되고, 추적은 대기 거부여도 은신이 풀린다.
  - 추적 거부의 부수효과: 직업 거부는 은신 해제·대기 기록이 없고, 실명 거부는 둘 다 남는다.
  - 굴림 횟수: 검색은 후보 수와 같고, 추적은 1회다. 직업·대기·실명 거부는 0회다.
  - 관찰자: 본인을 뺀다. 투명 행위자이면 PDINVI 없는 관찰자를 생략한다. `found`와 `actorMale`(gender 1 → true, 2·미설정 → false)을 확인한다. 추적 실패·흔적 없음에는 관찰 이벤트가 없다.
  - 검색 후보: 투명한 숨은 사람(PDINVI 있음/없음), PDMINV 숨은 사람 제외, XNOSEE·XINVIS 비밀 출구의 굴림 소비, 내용물 속 OHIDDN 미탐색을 확인한다.
- **굴림 property** 새 `packages/server/src/world/searchTrack.property.test.ts`(fast-check): 입력은 임의의 방(출구·물건·몬스터 플래그, 점유자 PHIDDN·PINVIS·PDMINV), 확률, PDINVI, 굴림 열이다.
  - 굴림 호출 수 = XSECRT 출구 수 + OHIDDN 물건 수 + 본인 외 PHIDDN·!PDMINV 사람 수 + 살아 있는 MHIDDN 몬스터 수.
  - `finds`는 후보의 순서를 지킨 부분열이다(종류 순서 exit → item → player → creature).
  - chance ≥ 100이면 보이는 후보 전부, chance ≤ 0이면 빈 배열이다.
  - 방 노드(출구 flags·items·creatures·occupants)가 호출 전 깊은 복사본과 같다(물건 보존).
  - `recordTrack`: RPTRAK 방은 절대 바뀌지 않고, 그 밖의 방은 마지막 호출의 출구 이름을 가진다.
- **흔적 기록**:
  - 새 `packages/server/src/world/tryMove.track.test.ts`: 통과하면 출발 방 `track`이 출구 이름이 되고 도착 방은 그대로다. 목적지 레벨 거부도 기록된다. 출발 측 거부(잠김)·낙상 멈춤·공격 대기 거부는 기록되지 않는다. RPTRAK 출발 방은 바뀌지 않는다. 같은 경로로 `go` 프로필 1건을 확인한다.
  - 새 `packages/server/src/ws/handlers/flee.track.test.ts`: fled·bounced는 기록되고 failed·not-fighting은 기록되지 않는다.
  - 새 `packages/server/src/world/worldGraph.track.test.ts`: 기준 데이터 50번 방은 `track === '서'`, RPTRAK 방 8034는 `''`, 키가 없는 raw는 `''`다.
- **입력란** 새 `packages/client/src/commandLine/interpretSearchTrackCommand.test.ts`: `검색`·`찾아`·`추적`이 각 명령이 되고, 인자를 붙여도 같은 명령이 된다. property 새 `interpretSearchTrackCommand.property.test.ts`: 세 동사에 임의 인자를 붙인 줄은 늘 `clientCommandSchema.safeParse`를 통과한다(bad_payload 없음).
- **표시** 새 `packages/client/src/components/describeSearchTrackEvent.test.ts`: §3.8 표의 전 칸을 덮는다(네 종류가 섞인 finds 순서, 빈 finds, `actorMale` 두 값, outcome 세 값).
- **스키마** 새 `packages/shared/src/protocol/searchTrackCommands.test.ts`·`searchTrackEvents.test.ts`: 알 수 없는 키, 빈 이름, `found`인데 `direction: null`, `failed`인데 direction 있음, 알 수 없는 kind를 모두 거부한다. union 소속은 `searchTrackWire.test.ts`에서 확인한다(`boardWire.test.ts` 선례).
- **등록·조립** 새 `packages/server/src/ws/router.searchTrack.test.ts`·`searchTrackDeps.test.ts`: `searchTrack` 묶음이 있을 때만 두 명령을 등록한다. 조립은 받은 인스턴스를 참조 그대로 싣고, 두 대기 저장소는 서로 독립이다.
- **실소켓 통합 1개** 새 `packages/server/src/ws/searchTrackSocket.integration.test.ts`(< 300, `meleeSkillPvpSocket.integration.test.ts` 모양 — `multiAccountLiveWorld.testutil.ts`와 기준 방 그래프를 쓰고, `scriptedCombatRng.testutil.ts`로 `defaultCombatRng`만 바꾼다):
  1. 계정 A(포졸)와 B를 50번 방에 둔다.
  2. A가 `world:search`를 보내고 굴림 1(≤ 100)을 받으면, A는 `world:searched{finds:[{kind:'item', name:'숨겨진 돈주머니'}]}`를, B는 `world:searchObserved{found:true}`를 받는다.
  3. A가 곧바로 다시 검색하면 `error{rule_rejected, '3초동안 기다리세요.', correlationId}`를 받는다.
  4. A가 `world:track`을 보내고 굴림 1을 받으면 A는 `world:tracked{found, direction:'서'}`를, B는 `world:trackObserved`를 받는다.
  5. B가 `world:move{direction:'동'}`로 나간 뒤 대기가 지나 A가 다시 추적하면 `direction:'동'`을 받는다.
- **회귀**: 동결 테스트 파일은 diff 0으로 통과한다. 클라이언트 `interpretCommandLine*.test.ts`가 통과하고, 세 동사에 대한 passthrough 단언이 없음을 확인한다.

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| D1 범위·분할 | 이 토픽은 검색·찾아·추적과 흔적 기록만 다룬다. 엿봐·훔쳐는 후속 토픽(`thief-peek-steal-skills`)으로 넘긴다(§1.3) | 네 동사를 각각 따로 배포할 수 있고 목표가 3개 이상이라 분할 신호에 해당한다. 탐색 둘은 대상 지목·물건 이동이 없다. 도둑 둘은 대상 소지품 해석을 공유하고, 훔쳐는 item-give-command의 owner 교체를 재사용해야 하므로 그 PR 병합 뒤가 맞다 |
| D2 와이어: 명령 | `world:search{id?}`·`world:track{id?}` 두 variant를 새 `searchTrackCommands.ts`에 둔다. 인자는 받지 않는다 | `world:hide` 선례(인자 없는 방 기술)를 따른다. 원본이 인자를 읽지 않는다. 두 명령의 결과 모양이 달라서 `world:door`처럼 action 하나로 묶을 이점이 없다 |
| D3 와이어: 이벤트 | 본인에게는 `world:searched{finds[]}`·`world:tracked{outcome, direction}`, 관찰자에게는 `world:searchObserved{actor, found, actorMale}`·`world:trackObserved{actor}`를 보낸다. 굴림 전 거부만 `error{rule_rejected}`다 | 굴림까지 간 결과는 상태 이벤트(`world:hid`·`world:doorResult` 선례), 그 전 거부는 오류라는 기존 경계를 따른다. 검색은 출력이 여러 줄이라 배열 하나로 순서를 고정한다. 원본 13행의 방 알림 두 줄은 관찰 이벤트 하나로 합친다(문장 전용, 목록 델타 없음) |
| D4 문구 | 원문을 그대로 쓰고 끝의 마침표·느낌표도 지킨다. 관찰자 문구의 행위자는 `<이름>님`, 찾은 사람은 `님` 없는 이름(`%S`)이다. 물건·몬스터·사람의 목적격 조사는 `을(를)`로 병기한다. `그`/`그녀`는 서버가 `actorMale`로 넘기고 클라이언트가 고른다 | 완료 기준이 원본 문구다. `%M`(님)과 `%S`(원문)의 구분은 원본 출력 그대로다. 병기는 `world:hideObserved`·문 명령 선례다 |
| D5 판정 순서 | §1.1.1·§1.1.2의 순서를 그대로 따른다. 검색은 확률 계산 → 대기 → 은신 해제 → 대기 기록 → 굴림이다. 추적은 직업 → 은신 해제 → 대기 → 대기 기록 → 실명 → 굴림 → 흔적이다. 두 명령의 은신 해제 위치가 다르다 | 원본의 줄 순서가 관찰 가능한 차이를 만든다(대기 거부 때 은신이 풀리는지, 실명 거부에도 대기가 차는지). 해제 헬퍼는 다른 해제 지점과 같은 참조다(#247) |
| D6 대기 저장소 | LT_SERCH·LT_TRACK을 `createHideCooldowns()` 인스턴스 두 개로 둔다. `assembleSearchTrackDeps`가 명령 레지스트리를 조립할 때(plugin 등록당 1회) 만든다. 세션 종결 `release`로 지우지 않는다 | "다음 시도 가능 틱"이라는 같은 모양이다(`pickCooldowns.ts` 선례). 원본은 `lasttime`을 영속하므로 재접속 뒤에도 남는 쪽이 원본에 가깝다. `liveWorldWiring.ts`의 `releaseStores`를 고치지 않으므로 병행 토픽(소각 2초 대기 등)이 쓸 수 있는 자리와 겹치지 않는다. 남은 항목은 최대 7초만 의미가 있고, 캐릭터 수만큼만 쌓인다 |
| D7 무작위 | 시전 deps의 `rng`(`mrand(min,max)`, 프로덕션 `defaultCombatRng`)를 `rng(1,100)`로 쓴다. 검색은 후보마다 가시성 검사 **전에** 1회 굴린다. 사망 대기 몬스터와 본인은 후보가 아니다 | 따(`doorPick.ts`)와 같은 굴림 스트림이라 통합 테스트가 `scriptedCombatRng`로 고정할 수 있다. 굴림 소비 순서는 원본 `&&` 단락 평가와 같다. 즉 XSECRT·OHIDDN·PHIDDN·MHIDDN 검사 뒤, XINVIS·XNOSEE·OINVIS·PINVIS·MINVIS 검사 전에 굴린다 |
| D8 검색 결과의 지속성 | 일회성 출력이다. 대상 플래그·방 표시·플레이어별 발견 상태를 두지 않는다. `projectRoomView`·`roomView.ts`는 바꾸지 않는다 | 원본은 어떤 비트도 세우지 않는다(§1.1.1). 포트에서도 숨은 출구는 이름으로 이미 지나갈 수 있고 숨은 물건은 이름으로 이미 집을 수 있다(§1.1.4). 찾은 이름을 알려 주는 것만으로 원본과 같은 이득이 된다. 플레이어별 상태를 두려면 관찰자 무관 부분을 공유하는 방 투영 캐시를 깨야 한다 |
| D9 흔적 상태 | `RoomNode.track?: string`을 라이브 가변 필드로 더한다. 로더가 `rooms.json`의 `track`(없으면 `''`)으로 채우고, 영속하지 않는다 | 원본은 방 파일과 함께 흔적을 적재하므로 부팅 값도 데이터에서 가져온다. `RPTRAK` 방(모두 빈 값)은 그 값을 영구히 유지해야 한다. 흔적을 별도 저장소에 두면 동결 파일 `liveWorldWiring.ts`가 조립하는 `TryMoveDeps`를 넓혀야 한다. 방 노드의 라이브 필드로 두는 것은 출구 `ltime`과 같은 기존 관례다 |
| D10 흔적 기록 지점 | `moveThroughExit`의 은신 단계 뒤·목적지 게이트 앞, 그리고 `runFlee`의 은신 해제 뒤·도착 판정 앞에서 `recordTrack(sourceRoom, exit.name)`을 부른다. `RPTRAK`는 `roomFlags.ts`에 둔다. 출구 없는 재배치는 흔적을 쓰지 않는다 | 원본 세 곳의 위치(§1.1.3)와 같다. 목적지 거부나 되돌아옴에도 흔적이 남는 원본 동작을 그대로 옮긴다. `moveThroughExit` 한 곳이 방향·이름 이동과 가를 모두 덮는다 |
| D11 관찰자·투명 | 관찰자는 본인을 뺀 방 전원이다(숨은 사람·실명인 사람 포함). 행위자가 투명하면 `actorObservedForFlags`로 PDINVI 없는 관찰자를 건너뛴다. 찾아진 사람에게 따로 알리지 않는다 | 원본 `broadcast_rom`은 fd 하나만 뺀다. 투명 행위자 생략은 `world:hideObserved` 선례다. 이벤트가 행위자 이름을 싣는데, 그 관찰자의 점유자 목록에는 행위자가 없기 때문이다. 원본의 `누군가` 문구를 내려면 새 이름 가림 규칙이 필요하다 |
| D12 계층·배치 | 순수 규칙은 `world/searchTrack.ts`에 두고 클래스 로컬 사본을 쓴다. deps는 새 `searchTrackDeps.ts`, 핸들러는 `search.ts`·`track.ts` 둘이다. 라우터의 `searchTrack?` 필드 하나로 두 명령을 등록한다 | `world/`에서 `combat/`을 import하지 않는다는 규약(`stealth.ts`·`door.ts`)을 따른다. 필요한 seam이 모두 시전 deps에 있어 `liveWorldWiring.ts`·`plugin.ts`를 고치지 않는다(`assembleDoorDeps` 선례) |
| D13 와이어 번호 | `PROTOCOL_VERSION` = 브랜치 merge-base의 develop 값 + 1(`BASE_V + 1`). 작성 시점 develop은 56이고, item-give-command(PR #367, 57)가 먼저 병합되면 이 토픽은 58이다. 병합 직전에 develop이 앞서 있으면 develop을 병합한 뒤 develop 값 + 1로 다시 매긴다. 고칠 곳은 `version.ts`·`version.test.ts`·`index.test.ts`·`transport-protocol.md`·`thief-search-skills.md`다 (스펙 확정 시점 develop f3218eca는 줘 PR #367 병합 뒤라 `PROTOCOL_VERSION` 57 — 이 토픽은 58로 시작한다. 병행 토픽 item-burn-appraise도 58이라 나중에 병합되는 쪽이 develop+1로 다시 매긴다. 상한 기준값 B는 브랜치 merge-base에서 다시 잰다.) | 우편 D11·게시판 D14·go D13·줘 D14와 같은 규칙이다. 완료 기준은 숫자 대신 계산식으로 대조한다 |
| D14 병행 토픽 경계 | §3.7의 자리만 쓴다. 기존 줄은 "기존 줄 변경" 표에 있는 것만 바꾼다. 동결 파일은 diff 0이다. 물건 파일(`items/**`)과 정보 유니온(`info:*`)은 건드리지 않는다 | item-give-command·item-burn-appraise는 물건 항목 자리와 정보 유니온의 compare 뒤를 쓰고, 이 토픽은 숨어 항목 자리를 쓰므로 겹치는 줄이 없다. 상한에 가까운 파일(`plugin.ts` 748, `transport-protocol.md` 915, `commands.ts` 712, `events.ts` 727, `describeEvent.ts` 709)에는 항목을 더하기만 한다 |
| D15 문서 | 새 기준 문서 `docs/specs/thief-search-skills.md`를 만든다(판정 표·흐름·흔적 기록·알려진 차이·결정). 후속 도둑 토픽이 같은 문서에 엿봐·훔쳐 절을 더한다. 기존 문서 갱신: `movement-rooms.md`의 추적 문구 3곳, `command-line-verbs.md` #344 행과 매핑 1줄, `transport-protocol.md` 명령·이벤트 1줄씩과 bump 이력, `world-view.md`에 "검색은 투영을 바꾸지 않는다" 1줄, `class-skills.md` 링크 1줄 | 이슈 하나에 기준 문서 하나를 둔다. `movement-rooms.md`의 "미이식" 서술은 이 토픽이 병합되면 틀린 문장이 되므로 함께 고친다 |
| D16 입력란 | `HANDLERS`에 `['search', …]`·`['track', …]`를 `['hide', …]` 바로 뒤에 둔다. 인자는 버리고 로컬 거부는 없다 | 원본이 인자를 읽지 않는다. 숨어는 인자가 있으면 passthrough지만(물건 숨기기 분기 미이식, `interpretCoreVerbCommand.ts:95-96`) 검색·추적에는 그런 분기가 없다 |
| D17 골든 fixture 없음 | 원본 줄 번호 표 테스트, 굴림 property, 흔적 기록 테스트, 실소켓 통합으로 동작을 고정한다 | 새 식은 정수 산술 몇 줄뿐이다. 전투 피해처럼 분포를 대조할 대상이 없다 |

## 5. Non-goals

- **`엿봐`·`훔쳐`** — 후속 토픽 `thief-peek-steal-skills`에서 다룬다. 원본에서 확인한 내용을 남긴다.
  - `peek`(command4.c:940-1028) 기본 흐름: 도둑 또는 `class ≥ INVINCIBLE`만 쓸 수 있다(:958-961). 실명이면 거부하고(:964-969), 대상은 몬스터를 먼저 찾고 없으면 사람을 찾는다(:972-982). 대기 LT_PEEKS 5는 대상을 찾은 **뒤에** 기록한다(:985-994).
  - `peek` 게이트: 대상이 `MUNSTL`·`MTRADE`·`MPURIT`이면 거부한다(:996-999). 이 검사가 사람 대상에도 적용돼서, 플레이어 비트 15·36·37(`PEAVES`·`PRCOLD`·`PBRWAT`)을 읽게 된다.
  - `peek` 굴림: 1차 확률은 `25 + c(나)*10 − c(대상)*5`다(하한 0, CARETAKER 이상 100)(:1001-1007). 2차 들킴 판정은 `min(90, 15 + c(나)*5)`를 넘으면 대상과 방에 알린다(:1009-1016). 소지품 목록은 `list_obj`로 만들며 OHIDDN·OSCENE을 뺀다.
  - `steal`(command6.c:723-883) 기본 흐름: 인자가 2개 필요하고(:737-745), 도둑 또는 `class ≥ INVINCIBLE`만 쓸 수 있다(:747-750). 대기 검사 전에 은신을 풀고(:752), LT_STEAL은 5다(:769-770). 투명(PINVIS)이면 투명을 풀고 방에 알린다(:762-767). 포트에서는 `buffs`의 SINVIS를 지우는 동작이 된다.
  - `steal` 대상 게이트: 몬스터는 MUNKIL이거나 적대 중이면 거부한다(:788-799). 적대 중일 때의 문구 "싸우는 중이 아닙니다"는 조건과 반대 뜻이다. 사람은 RNOKIL이 아니고 양쪽 모두 PCHAOS여야 한다(:801-815). 이어서 실명 검사(:816-819)와 대상 소지품 `find_obj`(:820-827)를 한다.
  - `steal` 확률: `c(나)*(도둑 4, 그 외 3) + bonus[민첩]*3 − 15*(레벨차 c)`이고 상한은 65다(:829-835). MUNSTL·임무·ONEWEV·내용물 조건에 걸리면 0, DM은 100, 대상이 DM이면 0이다(:837-851).
  - `steal` 결과: 사람에게서 훔치는 데 성공하면 LT_PLYKL 7~10일을 매긴다(:860-865). 포트에는 이 슬롯이 없다. 실패 시 방 알림은 :868-873, 대상이 몬스터면 적대에 추가한다(:878).
  - 후속 토픽이 정할 것: 몬스터 소지품(라이브 `ItemInstance`)을 objects 문서로 바꾸는 경로.
  - 후속 토픽이 엿봐 결과를 `info:query`·`info:result`에 넣는다면, item-burn-appraise가 쓰는 compare 뒤가 아닌 다른 자리를 고른다.
- **`주문 추적`(`magictrack`, magic5.c:362)** — 주문 체계(#84 계열) 몫이다. 동사 `추적`과는 별개다.
- **자동 수색 `auto_search`·`sneak`** — 원본에서 호출부와 명령 행이 주석 처리돼 실행되지 않는다(command2.c:567-571, global.c:351).
- **검색 결과의 지속 표시·플레이어별 발견 상태** — D8.
- **흔적 영속·몬스터 이동 흔적** — D9. 원본도 몬스터 이동은 흔적을 쓰지 않는다.
- **DM 투명(`PDMINV`) 관찰·`(*)` 표지·물건 이름 표지** — DM 트랙과 이름 표시 공통 규칙의 몫이다.

## 6. Open Questions

없음 — 분할(D1), 와이어 형태(D2·D3), 대기 저장소 수명(D6), 검색 결과 지속성(D8), 흔적 초깃값·기록 지점(D9·D10), 투명 표시(D11)를 모두 결정으로 정했다.

## 7. Related Documents

- 기준 문서(신설): `docs/specs/thief-search-skills.md`
- 관련 기준 문서:
  - `docs/specs/character-flags.md`(은신 라이브 작성자·해제 지점)
  - `docs/specs/movement-rooms.md`(이동·가·도망 단계 순서)
  - `docs/specs/world-view.md`(방 투영 필터)
  - `docs/specs/class-skills.md`(직업 기술·대기 슬롯)
  - `docs/specs/door-commands.md`(따 — 도둑 기술 한 판 선례)
  - `docs/specs/command-line-verbs.md`(남는 passthrough 표)
  - `docs/specs/transport-protocol.md`
- 병행 토픽: item-give-command(PR #367, 공유 파일 물건 자리, PROTOCOL 57), item-burn-appraise(스펙 작성 중, 물건 자리와 정보 유니온 compare 뒤)
- 원본:
  - `legacy/muhan/src/command5.c:549-641`(search), `command4.c:881-930`(track), `command4.c:940-1028`(peek), `command6.c:723-883`(steal)
  - 흔적 기록: `command2.c:495-496`, `command6.c:239-240`, `command7.c:102-103`
  - `command2.c:1757-1825`(auto_search, 죽은 코드), `misc.c:734-742`(please_wait), `mstruct.h:150`(track), `mtype.h:319`(RPTRAK), `global.c:283-304`
