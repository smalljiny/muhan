# 엿봐·훔쳐 — 도둑 기술 Spec

**Status**: Draft
**Date**: 2026-12-21
**Author**: mario
**Issue**: #344 (partial)

> **Scope**: 이슈 #344 "도둑·탐색 기술"의 남은 두 동사 — **`엿봐`(원본 `peek`, `legacy/muhan/src/command4.c:940-1028`)와 `훔쳐`(원본 `steal`, `legacy/muhan/src/command6.c:723-884`)** 를 옮긴다. 엿봐는 같은 방 몬스터·사람 하나를 지목해 그 미착용 소지품 목록을 보고, 들키면 대상과 방에 알린다. 훔쳐는 같은 방 몬스터·사람의 미착용 소지품 하나를 지목해 굴림에 성공하면 자기 소지품으로 옮기고, 실패하면 대상·방에 알리며 몬스터는 적대를 등록한다. 판정 순서·확률·대기·문구는 원본 그대로다. 사람 대상 훔쳐는 PvP 공용 게이트(`combat/pvp.ts` `checkPvpGate`, #248)가 아니라 원본 훔쳐 고유의 안전지대·선악 검사를 쓴다(D8). 몬스터 소지품(라이브 `ItemInstance`)은 줍기와 같은 변환으로 새 소유 문서가 되고, 사람 소지품은 줘와 같은 owner 교체로 옮긴다(D9). 기준 문서는 #370이 만든 `docs/specs/thief-search-skills.md`에 절을 더한다(D15). `PROTOCOL_VERSION`은 브랜치 merge-base의 develop 값 + 1이다(D13). 토픽 이름은 `peek-steal-skills`다.

## 1. Overview

### 1.1 Background

#344는 #206 명령 어휘 가운데 어느 이슈도 추적하지 않던 도둑·탐색 기술 넷(`훔쳐`·`엿봐`·`검색`·`추적`)이다. `검색`·`찾아`·`추적`은 PR #370(develop 5d293f36)으로 병합됐고 기준 문서 `docs/specs/thief-search-skills.md`가 생겼다. 그 문서 §후속 자리는 엿봐·훔쳐를 이 문서에 절로 더한다고 적었다(거기 적힌 이름 `thief-peek-steal-skills`는 이 토픽 `peek-steal-skills`로 고친다). #344 이슈 본문의 "할 일"은 "직업·레벨 제한, 성공 판정, 대기 시간 슬롯, 실패 시 대상·방 통지를 원본과 대조한다. 훔쳐는 PvP 게이트(#248)·성향과의 관계를 확인한다"이다.

**동사는 클라이언트 동사 표에만 있다.** `packages/client/src/commandLine/oracleVerbTable.ts:111`에 `엿봐`→`peek`, `:131`에 `훔쳐`→`steal`이 있고 `interpretCommandLine.ts`의 `HANDLERS`에 두 handler가 없어 passthrough(`debug:echo`)로 간다. `docs/specs/command-line-verbs.md:136` 남는 passthrough 표가 두 handler를 #344에 배정했다. 서버 핸들러·와이어 명령이 없다.

#### 1.1.1 원본 판정 표 — 엿봐 `peek`(command4.c:940-1028)

입력 형태는 `<대상> 엿봐`(원본 `cmnd->str[1]`·`val[1]`)다. 클래스 값(`mtype.h:94-105`): THIEF(도둑) 8, INVINCIBLE 9, CARETAKER 10, SUB_DM 11, DM 12. `c(x) = trunc((x+3)/4)`.

| # | 단계 | 줄 | 원문·식 |
|---|---|---|---|
| P1 | 인자 없음 | :954-957 | "누구의 소지품을 보려구요?" |
| P2 | `class != THIEF && class < INVINCIBLE`이면 거부 | :959-962 | "당신 직업으로는 다른사람의 소지품을 볼 수 없습니다." |
| P3 | 실명(PBLIND)이면 거부 | :964-969 | "당신은 눈이 멀어 있습니다!" |
| P4 | 방 몬스터 → 없으면 방 사람에서 찾는다(`find_crt`). **본인 제외가 없다** | :971-983 | "그런 사람 없어요!" |
| P5 | 대기 LT_PEEKS가 남았으면 거부 | :985-991 | `please_wait` |
| P6 | 대기 기록 5초(굴림·보호 검사 **전**) | :993-994 | — |
| P7 | 대상 flags의 `MUNSTL(15) \|\| MTRADE(37) \|\| MPURIT(36)` && `class < DM`이면 거부 | :996-999 | "당신은 다른사람의 소지품을 볼 수 없습니다.\n다른사람이 당신보고 도둑이라고 생각할 것입니다." |
| P8 | `chance = 25 + c(level)*10 - c(대상 level)*5`, 음수면 0, `class >= CARETAKER`면 100. 굴림 `> chance`면 실패 | :1001-1007 | "실패하였습니다!" |
| P9 | `chance2 = min(90, 15 + c(level)*5)`. **굴림을 먼저 하고** `> chance2 && class < CARETAKER`이면 들킨다 — 대상에게 한 줄, 행위자·대상을 뺀 방 전원에게 한 줄 | :1009-1016 | 대상 "%s님이 당신의 소지품을 슬쩍 엿봅니다."(행위자 이름 원문, `%s`) / 방 "%M이 %M의 소지품을 슬쩍 엿봅니다." |
| P10 | 대상 `first_obj`(미착용 소지품)를 `list_obj`로 나열. 비면 다른 문구. 대명사는 대상 비트 12(`PMALES`=`MMALES`) | :1018-1024 | "그(그녀)의 소지품: <목록>" / "그(그녀)는 아무것도 들고 있지 않습니다." |

- 은신(PHIDDN)·투명(PINVIS)을 풀지 않는다.
- 들켜도(P9) 행위자는 목록을 본다. 들킴 판정 굴림은 CARETAKER 이상에서도 소비된다(`&&` 왼쪽이 굴림).
- `list_obj`(object.c:174-200): OHIDDN·OSCENE은 늘, OINVIS는 행위자가 PDINVI가 없을 때 뺀다. 연속한 같은 이름을 `(xN)`으로 묶고, 행위자가 PDMAGI면 강화치 표지를 붙인다(§원본과의 알려진 차이).
- 성향·경험치 변화가 없다.

#### 1.1.2 원본 판정 표 — 훔쳐 `steal`(command6.c:723-884)

입력 형태는 `<물건> <대상> 훔쳐`(원본 `str[1]`=물건, `str[2]`=대상)다.

| # | 단계 | 줄 | 원문·식 |
|---|---|---|---|
| S1 | 인자 없음 | :737-740 | "무엇을 훔치려구요?" |
| S2 | 대상 인자 없음 | :742-745 | "누구한테서 훔치려구요?" |
| S3 | `class != THIEF && class < INVINCIBLE`이면 거부 | :747-750 | "도둑만 훔칠수 있습니다." |
| S4 | 은신 해제 — **대기 검사 전**이라 대기 거부여도 풀린다 | :752 | — |
| S5 | 대기 LT_STEAL이 남았으면 거부 | :754-760 | `please_wait` |
| S6 | 투명이면 해제하고 본인·방에 알린다(대기 통과 뒤) | :762-767 | "당신의 모습이 서서히 드러납니다." / "%M의 모습이 서서히 드러납니다." |
| S7 | 대기 기록 5초 | :769-770 | — |
| S8 | 방 몬스터 → 없으면 방 사람. 사람이 없거나 **본인**이거나 **행위자가 실명**이면 거부 | :772-785 | "그런건 여기 없습니다." |
| S9 | 몬스터: MUNKIL이면 거부 | :788-792 | "당신은 그(그녀)를 해칠수 없습니다." |
| S10 | 몬스터: 행위자가 이미 그 몬스터의 적이면 거부 | :793-797 | "그(그녀)는 싸우는 중이 아닙니다." |
| S11 | 사람: 방이 RNOKIL이면 거부 | :800-803 | "이 방에서는 훔칠 수 없습니다." |
| S12 | 사람: 행위자가 PCHAOS가 아니고 `class < SUB_DM`이면 거부 | :805-808 | "당신은 선해서 훔칠 수 없습니다." |
| S13 | 사람: 대상이 PCHAOS가 아니고 행위자 `class < SUB_DM`이면 거부 | :810-813 | "그 사용자는 선해서 보호받고 있습니다." |
| S14 | 실명이면 거부(사람 대상은 S8에서 이미 걸러져 몬스터 대상만 닿는다) | :815-818 | "당신은 눈이 멀어 훔칠 수 없습니다." |
| S15 | 대상 `first_obj`(미착용 소지품)에서 `find_obj`(OINVIS는 PDINVI만, OHIDDN은 보지 않음) | :819-826 | "그(그녀)는 그런 물건을 갖고 있지 않습니다." |
| S16 | 확률(아래 식) | :828-850 | — |
| S17 | 굴림 `<= chance`면 성공: 대상에게서 빼 행위자에게 넣고 두 사람을 저장. 사람 대상이면 행위자 LT_PLYKL을 `mrand(7,10)`일로 둔다 | :854-866 | "훔쳤습니다." |
| S18 | 실패: 본인 한 줄(몬스터면 둘째 줄), 행위자·대상을 뺀 방 전원에게 한 줄, 사람 대상에게 한 줄, 몬스터면 적대 등록 | :868-880 | "실패하였습니다." + "\n그가 당신을 공격합니다."(몬스터) / 방 "%M이 %M에게서 물건을 훔치려고 합니다." / 대상 "%M이 당신에게서 %1i%j 훔치려고 합니다."(`%j` "3" = 을/를) |

S16 확률(줄 순서대로 덮어쓴다):

```
chance = (class == THIEF ? 4 : 3) * c(level)            // :828-829
chance += bonus[dex] * 3                                 // :830
if (대상 level > level) chance -= 15 * (c(대상 level) - c(level))   // :831-832
if (obj.questnum) chance = 0                             // :833
chance = min(chance, 65)                                 // :834 (하한 없음 — 음수면 늘 실패)
if (obj.questnum || 대상 MUNSTL) chance = 0              // :836-837
if (class == DM) chance = 100                            // :839-840
if (대상 class == DM) chance = 0                         // :842
if (obj ONEWEV) chance = 0                               // :843 (DM도 0)
if (obj.questnum && class < DM) chance = 0               // :844
for (내용물 한 단계) if ((questnum || ONEWEV) && class < DM) chance = 0   // :845-850
```

- DM은 최상위 임무 물건도 100으로 훔친다(:836의 0을 :839가 덮고 :844는 DM을 건너뛴다). 최상위 ONEWEV는 DM도 0이다.
- 무게·개수 한도 검사가 없다(`add_obj_crt` 직행).
- 성공은 대상·방에 알리지 않는다.
- 성향·경험치 변화가 없다. 사람 대상 성공의 LT_PLYKL은 원본 어디서도 읽지 않는다(`creature.c`의 `die()`가 쓰고 지우기만 한다 — `docs/specs/combat.md` "처치자의 `LT_PLYKL`은 읽는 곳이 없어 옮기지 않는다").

#### 1.1.3 원본 헬퍼

| 헬퍼 | 위치 | 이 토픽에서의 의미 |
|---|---|---|
| `find_crt` | creature.c:29-60 | 이름 접두·서수. `class >= CARETAKER && PDMINV` 제외, MINVIS는 PDINVI만. **MHIDDN·PHIDDN 검사 없음** — 숨은 몬스터·사람도 지목된다. 포트 `resolveRoomCreature`·`resolveRoomPlayer`가 같은 규칙이다 |
| `find_obj` | object.c:134-163 | 이름 접두·서수, OINVIS는 PDINVI만. OHIDDN을 보지 않는다. 포트 `resolveUnwornObject`(사람)와 같은 규칙 |
| `list_obj` | object.c:174-217 | P10 표시 규칙 |
| `is_enm_crt`·`add_enm_crt` | creature.c:235-251·70-99 | 몬스터 적 목록 조회·끝에 추가. 포트 `creature.enemies.includes`·`registerEnemy`(`combat/enmity.ts`) |
| `broadcast_rom2` | io.c:1027-1043 | 두 fd를 뺀 방 전원(은신·실명·PNOBRD 무관) |
| `crt_str`(`%M`) | misc.c:128-148 | 사람은 `<이름>님`(투명이면 PDINVI 없는 수신자에게 `누군가`), 몬스터는 이름 그대로 |

**플래그 번호 겹침(원본 그대로 재현할 동작)**: 원본은 대상이 사람이어도 몬스터 비트 이름으로 검사한다. 번호가 같은 사람 비트가 대신 읽힌다.

| 원본 검사 | 비트 | 사람 대상일 때 실제로 읽히는 비트 | 포트 생산자 |
|---|---|---|---|
| P7 `MUNSTL` | 15 | `PEAVES`(엿듣기) | 없음 — 늘 꺼짐 |
| P7 `MPURIT` | 36 | `PRCOLD`(냉기 저항) | `projectResistFlags`(저항 주문) |
| P7 `MTRADE` | 37 | `PBRWAT`(수생) | `projectBuffFlags`(수생 주문) |
| P10·S9·S10·S15 `PMALES`/`MMALES` | 12 | 성별 | 사람은 `character.gender === 1`(`PMALES`는 합성 flags 파티션 밖), 몬스터는 `creature.flags` 비트 12 |
| S16 `MUNSTL` | 15 | `PEAVES` | 없음 — 늘 꺼짐 |

그래서 냉기 저항이나 수생 주문이 걸린 사람은 엿봐로 볼 수 없다(P7 문구로 거부). 이 동작을 재현한다(D7).

#### 1.1.4 포트 현황 (develop 5d293f36, `PROTOCOL_VERSION` 59)

| 영역 | 상태 |
|---|---|
| 대상 해석 | `resolveRoomCreature`·`resolveRoomPlayer`(`world/roomTargetResolvers.ts`, 시전 deps에 있음) — `find_crt` 규칙, 사람 리졸버는 투명 게이트·본인 지목 허용 |
| 사람 소지품 지목 | `resolveUnwornObject`(`items/carriedTargetResolver.ts`) — 미착용·OINVIS 게이트·서수 |
| 몬스터 소지품 | `CreatureInstance.inventory: ItemInstance[]`(라이브, 비영속, `worldGraph.ts` 머리말의 라이브 가변 목록). 방 박힌 몬스터는 방 파일, 템플릿 스폰은 `carry` 굴림. 실데이터에 소지품 있는 박힌 몬스터 191마리(예: 64번 방 `쓰레기장`의 `주정뱅이` 레벨 4, 소지품 `소주`, 수컷, MUNSTL·MUNKIL 없음). 처치 시 `deathDistribution`이 드롭한다 |
| 물건 → 소유 문서 | `toOwnedObject(item, characterId, id, transition)`(`items/toOwnedObject.ts`) — 줍기·꺼내기·구입이 쓴다. 항등 전이는 `purchaseTransition` |
| owner 교체 | 줘 `ws/handlers/give.ts` `commitGive` — 두 엔트리 register → `markObjectDirty(교체 문서)` 1회(`item-give.md` D7) |
| 은신·투명 해제 | `releaseStealth`(#247)·`releaseInvisibility`(#229, `world:unveiled{cause}`). `cause:'skill'`의 문구가 S6 원문과 같다(command7.c:430-431·command8.c:425-426 등) |
| 적대 등록 | `registerEnemy(creature, characterId)` — 다음 몬스터 틱이 `enemies` 중 방에 있는 사람을 공격한다(`combatTick.ts:346-350`) |
| 대기 저장소 | `createHideCooldowns()`(`ws/hideCooldowns.ts`) — 검색·추적이 레지스트리 조립당 하나씩 만든다(`searchTrackDeps.ts`) |
| 관찰자 전송 | `broadcastToObservers`(`ws/observerBroadcast.ts`) — `alsoExclude`·`subjectIds`로 대상 제외·대상 가시성 필터 |
| PvP 게이트 | `checkPvpGate`(`combat/pvp.ts`) — RNOKIL·선악(RSUVIV 예외·패거리 전쟁 판정 포함)·규칙표. 훔쳐에는 맞지 않는다(D8) |
| 상수 | `MUNKIL`·`MTRADE`·`MPURIT`·`MMALES`·`PCHAOS`·`PBLIND`·`PDINVI`·`OHIDDN`·`OSCENE`·`OINVIS`는 `world/hexFlags.ts`, `ONEWEV`는 `items/flags.ts`. **`MUNSTL`(15)이 없다** |

### 1.2 Purpose

도둑(과 INVINCIBLE 이상)이 원본과 같은 판정·문구로 남의 소지품을 엿보고 훔칠 수 있게 해 #344를 끝낸다. 훔친 물건은 줍기·줘와 같은 영속 경로로 저장되어 복제·소실 창이 기존 경로보다 넓어지지 않는다.

### 1.3 Mergeable Unit Check

| 기준 | 판단 |
|---|---|
| 독립 배포 | 된다. 새 명령 두 개와 새 이벤트를 더할 뿐이고 기존 명령의 동작을 바꾸지 않는다. 구버전 클라이언트는 `PROTOCOL_VERSION` 불일치로 핸드셰이크에서 막힌다 |
| 독립 되돌리기 | 된다. 되돌리면 두 동사가 다시 passthrough로 간다. 다른 기능이 이 토픽의 파일·필드에 기대지 않는다(새로 더하는 `MUNSTL` 상수는 이 토픽만 쓴다) |
| 다른 PR과 독립 | 된다. smithy-forge-commands(#345)·help-welcome-commands(#347 일부)와 공유 파일 삽입 자리가 변경되지 않은 줄 둘 이상 떨어져 있다(§3.7). 겹치는 것은 `PROTOCOL_VERSION` 숫자(D13)와 `command-line-verbs.md` 남는 표의 이웃 행(#344 행 삭제 ↔ #345 행 삭제)뿐이고 나중에 병합하는 쪽이 푼다. #371(검색·추적 후속 정리)이 고칠 파일(`handlers/search.ts`·`track.ts`·`searchTrackDeps.ts`·`world/searchTrack.ts`)은 동결한다 |
| 결합 근거 | 목표는 둘(엿봐·훔쳐)이라 분할 신호(3개 이상)에 닿지 않는다. 두 명령은 같은 대상 해석(몬스터 → 사람), 같은 클래스 게이트, 같은 순수 모듈·deps 묶음·대기 저장소 조립, 같은 기준 문서 절을 쓴다. 나누면 프로토콜 재번호·공유 파일 삽입·라우터 묶음이 두 번 생겨 병행 토픽과의 충돌 지점이 늘고, 검색·추적(두 명령 한 토픽) 선례와도 어긋난다. 나눠야 한다면 `peek-skill`(엿봐, 읽기 전용)을 먼저, `steal-skill`(훔쳐, 영속·적대)을 뒤에 둔다 |
| 이슈 종료 | 이 토픽이 #344의 남은 범위 전부다(검색·찾아·추적은 #370으로 끝남, 이슈 "진행" 표). 완료 기준 "네 명령이 원본 판정·문구로 동작하고 원본 대조 표 테스트가 있다"가 이 PR로 충족되므로 **PR 본문은 `Closes #344`** 를 쓴다. #371은 운영 마일스톤의 별도 정리 이슈라 #344 종료를 막지 않는다. 헤더의 `(partial)`은 이슈가 두 토픽으로 나뉘어 이 스펙이 그중 하나라는 표시다 |

## 2. Goals

- **G1 엿봐**: `<대상> 엿봐`가 §1.1.1 P1~P10을 원본 순서·문구대로 처리한다. 성공하면 본인에게 대상 미착용 소지품 이름 목록을, 들키면 대상(사람)과 방에 통지를 보낸다. 대기 LT_PEEKS 5초.
- **G2 훔쳐**: `<물건> <대상> 훔쳐`가 §1.1.2 S1~S18을 원본 순서·문구대로 처리한다. 몬스터 대상 성공은 그 `ItemInstance`를 새 소유 문서로, 사람 대상 성공은 objects 문서 owner 교체로 옮긴다. 실패는 대상·방에 알리고 몬스터면 적대를 등록한다. 대기 LT_STEAL 5초. 은신은 대기 검사 전, 투명은 대기 통과 뒤 푼다.
- **G3 와이어**: 명령 `world:peek`·`world:steal`, 이벤트 `world:peeked`·`world:peekNoticed`·`world:peekObserved`·`world:stole`·`world:stealNoticed`·`world:stealObserved`를 새 파일 두 개에 두고 `PROTOCOL_VERSION`을 merge-base develop + 1로 올린다.
- **G4 기준 문서**: `docs/specs/thief-search-skills.md`에 엿봐·훔쳐 절을 더하고 §후속 자리를 지운다. `transport-protocol.md`·`command-line-verbs.md`를 고친다.
- **검증 가능 완료 기준**: 원본 줄 번호를 단 표 테스트가 P1~P10·S1~S18과 S16 식의 모든 줄을 덮고, §1.1.3 플래그 겹침 표의 다섯 행을 각각 고정하고, property 테스트(§3.8)가 통과하고, 마킹 순서 테스트가 D9의 두 갈래를 실 `DirtyTracker`로 고정하고, 실소켓 통합 테스트가 64번 방 `주정뱅이`의 `소주` 엿봐·훔쳐와 사람 대상 훔쳐 성공·실패를 본인·대상·관찰자 양쪽으로 확인하고, §3.7의 동결 파일 diff가 0이다.

## 3. Architecture

### 3.1 구성 요소

| 구성 요소 | 위치 | 내용 |
|---|---|---|
| 명령 스키마 | 새 `packages/shared/src/protocol/peekStealCommands.ts`(< 60) | `worldPeekCommandSchema`·`worldStealCommandSchema` |
| 이벤트 스키마 | 새 `packages/shared/src/protocol/peekStealEvents.ts`(< 140) | 이벤트 6개(§3.5) |
| 상수 | `packages/server/src/world/hexFlags.ts` | `MUNSTL = 15`(mtype.h:426) 1개를 `MPURIT` 바로 뒤에 더한다 |
| 순수 규칙 | 새 `packages/server/src/world/peekSteal.ts`(< 300) | 클래스 로컬 사본 `PEEK_STEAL_CLASS`(THIEF 8·INVINCIBLE 9·CARETAKER 10·SUB_DM 11·DM 12), 원문 표 `PEEK_STEAL_TEXT`, `canPeekOrSteal(class)`, `peekChance({level, targetLevel, class})`, `peekNoticeChance(level)`, `isPeekProtected(targetFlags, class)`, `listPeekItems(items, observerFlags)`, `resolveCreatureItem(creature, query, observerFlags, ordinal)`, `stealCreatureGate`·`stealPlayerGate`, `stealChance(input)`, `stealTransition`(항등), `PEEK_WAIT_SEC = 5`·`STEAL_WAIT_SEC = 5` — `stealChance`는 민첩 보너스를 변환된 `dexBonus` 값으로 받는다(`bonus[dex]` 변환은 핸들러, `world/searchTrack.ts` 선례; `world/`는 `combat/`을 import하지 않는다) |
| deps 조립 | 새 `packages/server/src/ws/peekStealDeps.ts`(< 120) | `assemblePeekStealDeps(castDeps, itemDeps)` — 시전 deps의 `liveRegistry`·`resolveRoom`·`resolveRoomCreature`·`resolveRoomPlayer`·`now`·`rng`·`releaseStealth`·`releaseInvisibility`·`sendToRoom`·`sendToCharacter`·`resolveCharacterName`·`resolveActorFlags`·`logger`, 아이템 deps의 `markObjectDirty`·`newObjectId`·방 뷰 입력을 참조 그대로 싣고 `createHideCooldowns()`를 두 번 불러 `peekCooldowns`·`stealCooldowns`를 만든다 |
| 핸들러 | 새 `packages/server/src/ws/handlers/peek.ts`(< 220), `steal.ts`(< 300), `stealCommit.ts`(< 220) | 엿봐, 훔쳐 판정, 훔쳐 성공·실패 처리(두 갈래 이동·통지) |
| 등록 | `packages/server/src/ws/router.ts`, `packages/server/src/ws/commandRegistryDeps.ts` | `peekSteal?` 필드 하나로 두 명령, 조립 1줄 |
| 입력란 | 새 `packages/client/src/commandLine/interpretPeekStealCommand.ts`(< 70), `interpretCommandLine.ts` `HANDLERS` 2행 | §3.6 |
| 표시 | 새 `packages/client/src/components/describePeekStealEvent.ts`(< 110), `describeEvent.ts` 분기 | §3.6 |
| 이벤트 분류 | `packages/client/src/transport/errorLifetime.ts`·`packages/client/src/components/combatLogFilter.ts` | 6행씩 |

계층 규약: `world/peekSteal.ts`는 `combat/`을 import하지 않는다(`world/searchTrack.ts` D12 선례 — 클래스 값은 로컬 사본, 테스트가 `combat/constants.ts`와 같음을 단언). `items/flags.ts`의 `ONEWEV`는 import한다(`world/`→`items/` import 선례: `overlayPendingObjects.ts`·`roomSight.ts`). 적대 등록 `registerEnemy`는 핸들러(`ws/`)가 import한다.

### 3.2 엿봐 서버 흐름 (`handlers/peek.ts`)

| 단계 | 동작 | 원본 |
|---|---|---|
| 0 | `now` 1회, 라이브·방 해석(없으면 `error{internal}`, 부수효과 없음). 행위자 flags `composeCharacterFlags` 1회 | — |
| 1 | `!canPeekOrSteal(class)` → `error{rule_rejected, P2 문구}` | :959-962 |
| 2 | flags PBLIND → `error{rule_rejected, P3 문구}` | :964-969 |
| 3 | `resolveRoomCreature(room, target, flags, ordinal)` → 없으면 `resolveRoomPlayer(room, target, {characterId, flags}, ordinal)`(본인 허용) → 없으면 P4 문구 | :971-983 |
| 4 | `peekCooldowns.remaining > 0` → `pleaseWaitMessage` | :985-991 |
| 5 | `peekCooldowns.consume(now, PEEK_WAIT_SEC)` | :993-994 |
| 6 | 대상 flags(몬스터 `creature.flags`, 사람 `resolveActorFlags(id)`)로 `isPeekProtected` → P7 문구 | :996-999 |
| 7 | `rng(1,100) > peekChance` → `[world:peeked{outcome:'failed'}]` | :1001-1007 |
| 8 | `rng(1,100)`을 **늘** 굴리고 `> peekNoticeChance(level) && class < CARETAKER`면 들킴: 사람 대상에게 `world:peekNoticed{actor}`(대상이 본인이면 본인 응답에 싣는다), 행위자·대상을 뺀 방에 `world:peekObserved` | :1009-1016 |
| 9 | 본인 `world:peeked{outcome:'seen', targetMale, items: listPeekItems(대상 미착용 소지품, flags)}` | :1018-1024 |

- 사람 대상 소지품은 대상 라이브 엔트리의 `inventory` 중 `equipped === false`(원본 `first_obj`는 착용품을 담지 않는다), 몬스터는 `creature.inventory`다. 순서는 소지 순서 그대로다.
- 대상의 라이브 엔트리가 없으면(리졸버가 id를 냈는데 레지스트리에 없음) `error{internal}`이고 대기 기록 전이라 상태가 그대로다 — 이 검사는 단계 3 직후에 한다.
- `targetMale`: 사람은 `character.gender === 1`, 몬스터는 `F_ISSET(creature.flags, MMALES)`.

### 3.3 훔쳐 서버 흐름 (`handlers/steal.ts` 판정 → `stealCommit.ts` 처리)

| 단계 | 동작 | 원본 |
|---|---|---|
| 0 | `now` 1회, 라이브·방 해석 | — |
| 1 | `!canPeekOrSteal(class)` → S3 문구. 부수효과 없음 | :747-750 |
| 2 | `releaseStealth(id)` | :752 |
| 3 | `stealCooldowns.remaining > 0` → `pleaseWaitMessage`(은신은 이미 풀렸다, 투명은 유지) | :754-760 |
| 4 | `releaseInvisibility(id, 'skill')` → 활성 투명이었으면 응답 선두 `world:unveiled{cause:'skill'}`(`unveiledLead`·`withLead`). 이후 모든 응답(거부 포함)에 선두를 붙인다 | :762-767 |
| 5 | `stealCooldowns.consume(now, STEAL_WAIT_SEC)` | :769-770 |
| 6 | 해제 뒤 엔트리로 flags 재합성. `resolveRoomCreature(room, victim, flags, victimOrdinal)` → 없으면 `resolveRoomPlayer` → 없음·본인·PBLIND면 S8 문구 | :772-785 |
| 7a 몬스터 | `stealCreatureGate`: MUNKIL → S9, `creature.enemies.includes(id)` → S10 | :787-798 |
| 7b 사람 | `stealPlayerGate`: RNOKIL → S11, 행위자 비PCHAOS && `class < SUB_DM` → S12, 대상 비PCHAOS && 행위자 `class < SUB_DM` → S13 | :799-814 |
| 8 | flags PBLIND → S14 | :815-818 |
| 9 | 물건 해석: 사람은 `resolveUnwornObject(대상 inventory, target, flags, ordinal)`, 몬스터는 `resolveCreatureItem` → 없으면 S15 문구 | :819-826 |
| 10 | `stealChance` → `rng(1,100) <= chance`면 성공(§3.4), 아니면 실패(§3.4) | :828-880 |

- 대명사 `그(그녀)`는 대상 성별(§3.2 `targetMale` 규칙)이다.
- 단계 6의 사람 대상 라이브 엔트리가 없으면 `error{internal}`(대기는 이미 기록됐다 — 원본도 대기 기록 뒤 거부가 대기를 남긴다).
- S16의 `대상 class == DM`은 몬스터 `creature.class`·사람 `character.class` 둘 다 본다. 실데이터 몬스터 674종 중 class 12는 없다.
- S16의 `대상 MUNSTL`은 몬스터 `creature.flags`, 사람은 `resolveActorFlags(대상)`의 비트 15다(§1.1.3, 늘 꺼짐).
- `questnum`은 `> 0`만 임무로 본다(줘·드롭·은행 관례 — `item-give.md` §원본과의 알려진 차이).

### 3.4 훔쳐 성공·실패 처리와 영속 순서 (`stealCommit.ts`)

**성공 — 몬스터 대상(M)**

1. 새 `_id = newObjectId()`, `toOwnedObject(item, thiefId, _id, stealTransition)`. `ok: false`(내용물이 저장 스키마 밖 등)면 로그를 남기고 `error{internal, '물건을 훔치지 못했습니다'}` — 몬스터 소지품·인벤·마킹 그대로다(굴림·대기·은신/투명 해제는 이미 끝났다, 줍기 `pickUpObject` 선례).
2. 한 동기 블록: `creature.inventory`에서 그 인스턴스를 참조로 찾아 **in-place splice**(라이브 가변 필드 — 객체 교체는 전투·적대 목록 참조를 끊는다, 몬스터 금화 D10 선례) → 행위자 `register({...live, inventory: insertByInventoryOrder(...)})` → `markObjectDirty(doc)` 1회.
3. 본인 응답 `[선두?, world:stole{outcome:'stolen', victimKind:'creature', itemName}, inventory:added{item, index}]`.

**성공 — 사람 대상(P)**

1. 교체 문서 `{...object, owner:{type:'character', id: thiefId}}`를 `isStorableObject`로 검증(실패 → `error{internal}`, 상태 그대로).
2. 한 동기 블록: 대상 `register({...victim, inventory: withoutObject(...)})` → 행위자 `register(insertByInventoryOrder)` → `markObjectDirty(교체 문서)` 1회(`item-give.md` D7과 같다).
3. 대상에게 `inventory:removed{ids:[object._id]}`만 보낸다(문구 없음 — 원본 성공은 대상에게 알리지 않는다. 소지품 동기화 델타라 생략할 수 없다). 송신은 `isolateCall`로 격리한다.
4. 본인 응답 `[선두?, world:stole{outcome:'stolen', victimKind:'player', itemName}, inventory:added{item, index}]`.

**영속(D9)**: 두 갈래 모두 objects 문서 한 건의 write 1회다. 캐릭터 문서는 소지품을 저장하지 않는다(인벤은 `object.owner`에서 파생). M은 새 문서라 중단되면 물건이 몬스터(비영속, 재시작 때 재생성)에서도 행위자에게서도 사라질 뿐 복제가 없다. P는 한 문서의 owner 교체라 저장소에 중간 상태(복제·소실)가 없다. 은신·투명 해제의 캐릭터 마킹은 별개다. 툼스톤·캐릭터 마킹·`markCharacterDirtyRelocating`이 없다. 원본의 즉시 저장(`savegame_nomsg` 두 번)은 write-behind로 바뀐다(§원본과의 알려진 차이).

**실패(S18)**

1. 몬스터: `registerEnemy(creature, thiefId)`(적대 목록 끝에 추가, 다음 몬스터 틱이 공격한다).
2. 사람 대상에게 `world:stealNoticed{actor, itemName}`(격리 송신).
3. 행위자·대상을 뺀 방에 `world:stealObserved{actor, victimName, victimKind}` — `broadcastToObservers`에 `alsoExclude:[대상]`(사람일 때)·`subjectIds:[대상]`(사람일 때). 행위자는 단계 2·4에서 은신·투명이 풀려 관찰자 필터에 걸리지 않는다.
4. 본인 응답 `[선두?, world:stole{outcome:'failed', victimKind, itemName}]`.

성향·경험치는 바꾸지 않는다. 사람 대상 성공의 LT_PLYKL(`mrand(7,10)`일)은 옮기지 않고 그 굴림도 하지 않는다(D10).

### 3.5 와이어

```ts
// peekStealCommands.ts — strictObject, 이름·서수는 targetOrdinalPayloadSchema 출처(줘 선례)
world:peek{ target, ordinal?, id? }                                  // 엿봐 대상
world:steal{ target, ordinal?, victim, victimOrdinal?, id? }         // 훔칠 물건 + 대상

// peekStealEvents.ts — 상태 이벤트라 correlationId 없음
world:peeked{ outcome: 'failed'|'seen', targetMale: boolean|null, items: string(min 1)[] }
    // refine: failed ⇔ targetMale === null, failed ⇒ items.length === 0
world:peekNoticed{ actor: occupantRef }                              // 들킴 — 사람 대상에게
world:peekObserved{ actor: occupantRef, targetName: string(min 1), targetKind: 'player'|'creature' }
world:stole{ outcome: 'stolen'|'failed', victimKind: 'player'|'creature', itemName: string(min 1) }
world:stealNoticed{ actor: occupantRef, itemName: string(min 1) }   // 실패 — 사람 대상에게
world:stealObserved{ actor: occupantRef, victimName: string(min 1), victimKind: 'player'|'creature' }
```

- 굴림 전 거부(P2~P7, S3·S5·S8~S15)는 `error{rule_rejected, 원문, correlationId: id}`, 굴림까지 간 결과는 상태 이벤트다(D3, `world:hid`·`world:tracked` 경계).
- `targetName`·`victimName`은 서버가 정한 표시 이름(사람은 캐릭터 이름, 몬스터는 `name`)이고 `님`·조사는 클라이언트가 붙인다.
- 기존 이벤트 재사용: 투명 해제 `world:unveiled{cause:'skill'}`(새 enum 값 없음), 소지품 델타 `inventory:added`·`inventory:removed`.
- 분류 표: `CLEARS_TRANSIENT_ERROR`는 `world:peeked`·`world:stole` true, 나머지 넷 false. `COMBAT_LOG_TYPES`는 여섯 모두 false.
- **번호**: `PROTOCOL_VERSION` = 브랜치 merge-base의 develop 값 + 1. develop이 앞서면 develop을 병합한 뒤 develop + 1로 다시 매긴다. 숫자는 `version.ts`·`version.test.ts`·`index.test.ts`·`transport-protocol.md`에만 쓴다(이 스펙·기준 문서·`events.ts` 주석에는 쓰지 않는다).

### 3.6 입력란·표시

**입력란**(`interpretPeekStealCommand.ts`, SOV — 마지막 단어가 동사, 두 인자 모두 `toArgNameForm`으로 32자 절단·서수 1 생략):

| 입력 | 결과 |
|---|---|
| `엿봐` 인자 0개 | 로컬 거부 "누구의 소지품을 보려구요?"(P1) |
| `엿봐` 서수 범위 밖 | 로컬 거부 "그런 사람 없어요!" |
| `<대상> 엿봐` | `world:peek{target, ordinal?}`. 둘째 이후 인자는 버린다 |
| `훔쳐` 인자 0개 / 1개 | 로컬 거부 "무엇을 훔치려구요?"(S1) / "누구한테서 훔치려구요?"(S2) |
| `훔쳐` 대상 서수 범위 밖 | 로컬 거부 "그런건 여기 없습니다." |
| `훔쳐` 물건 서수 범위 밖 | 로컬 거부 "그런건 여기 없습니다."(원본은 대상 성별 대명사 문구 — 클라이언트가 대상을 모른다, §차이) |
| `<물건> <대상> 훔쳐` | `world:steal{target, ordinal?, victim, victimOrdinal?}`. 셋째 이후 인자는 버린다 |

`모두`·`모든X`는 이름으로 그대로 보낸다(원본에 전체 지목이 없다). 로컬 거부는 S1·S2·P1처럼 원본에서 직업 검사보다 앞서는 것과 와이어가 받지 못하는 서수뿐이다.

**표시**(`describePeekStealEvent.ts`). `<행위자>`는 `<이름>님`, 사람 대상은 `<이름>님`, 몬스터는 이름 그대로(원본 `%M`), 조사는 병기한다.

| 이벤트 | 문구 |
|---|---|
| `world:peeked` failed | `실패하였습니다!` |
| `world:peeked` seen | items가 있으면 `<그\|그녀>의 소지품: <이름>, <이름>`, 없으면 `<그\|그녀>는 아무것도 들고 있지 않습니다.` |
| `world:peekNoticed` | `<이름>님이 당신의 소지품을 슬쩍 엿봅니다.` |
| `world:peekObserved` | `<행위자>이 <대상>의 소지품을 슬쩍 엿봅니다.` |
| `world:stole` stolen | `훔쳤습니다.` |
| `world:stole` failed | 사람 `실패하였습니다.` / 몬스터 `실패하였습니다.\n그가 당신을 공격합니다.` |
| `world:stealNoticed` | `<이름>님이 당신에게서 <물건>을(를) 훔치려고 합니다.` |
| `world:stealObserved` | `<행위자>이 <대상>에게서 물건을 훔치려고 합니다.` |

`<행위자>이`는 `<이름>님이`가 된다(원본 `%M이` — 사람 행위자는 늘 `님`으로 끝난다). 몬스터 실패의 `그가`는 원본대로 성별과 무관하다.

### 3.7 공유 파일 자리·동결·줄 수

이 토픽은 아래 자리에 항목 추가만 한다(수정으로 적은 줄 제외). 모든 자리는 smithy-forge-commands(#345)·help-welcome-commands(#347 일부)의 삽입 지점과 변경되지 않은 줄 둘 이상 떨어져 있다(develop 5d293f36 기준 행 번호).

| 파일 | 이 토픽 자리 | #345 자리 | #347 자리 |
|---|---|---|---|
| `packages/shared/src/protocol/commands.ts` | import: `import * as aliasCommands from './aliasCommands.js'`(:17) 바로 뒤 1줄. union: `worldTrackCommandSchema,`(:342) 바로 뒤 주석 1줄 + 2줄 | import `goCommandSchema`(:23) 뒤, union `itemIncinerateCommandSchema,`(:543) 뒤 | `info:query` 유니온 `info` variant 뒤 |
| `packages/shared/src/protocol/events.ts` | import: `import * as searchTrackEvents …`(:44) 바로 뒤 1줄. union: `searchTrackEvents.worldTrackObservedEventSchema,`(:506) 바로 뒤 주석 1줄 + 6줄. `unveilCauseSchema`의 `'skill'` 주석(:154) 수정 1줄(훔쳐도 같은 문구) | import `boardEvents`(:55) 뒤, union `itemIncinerateObservedEventSchema,`(:620) 뒤 | 건드리지 않음 |
| `packages/shared/src/protocol/index.ts` | `} from './searchTrackEvents.js'`(:54) 블록 바로 뒤 새 export 블록 2개 | `incinerateEvents.js` 블록(:202) 뒤 | `characterLabels.js`(:257) 뒤 |
| `packages/shared/src/protocol/version.ts` | `PROTOCOL_VERSION` 수정 1줄 + 이력 주석 | 같은 줄(번호 경합, D13) | 같은 줄 |
| `packages/server/src/world/hexFlags.ts` | `export const MPURIT = 36`(:56) 바로 뒤 주석 1줄 + 1줄 | 동결 | — |
| `packages/server/src/ws/router.ts` | import: `import { createTrackHandler } …`(:41) 바로 뒤 3줄. 필드: `readonly searchTrack?`(:161) 바로 뒤 주석 + 필드. 등록: `world:track` 등록 블록(:302-305) 바로 뒤 새 `if (deps?.peekSteal …)` 블록 | import `IncinerateHandlerDeps`(:47) 뒤, 필드 `incinerate?`(:167) 뒤, 등록 `item:incinerate`(:312) 뒤 | 동결 |
| `packages/server/src/ws/commandRegistryDeps.ts` | import: `assembleSearchTrackDeps`(:19) 바로 뒤. 조립: `searchTrack: …`(:117) 바로 뒤 | import :9 뒤, 조립 :106 뒤 | 동결 |
| `packages/client/src/commandLine/interpretCommandLine.ts` | import: `interpretSearchTrackCommand`(:29) 바로 뒤. `HANDLERS`: `['track', …]`(:109) 바로 뒤 2행 | import :23 뒤, `['burn', …]`(:52) 뒤 | import :21 뒤, `['info', …]`(:78) 뒤 |
| `packages/client/src/components/describeEvent.ts` | import: `describeSearchTrackEvent`(:168) 바로 뒤. 분기: `if (searchTrackText …) return …`(:270) 바로 뒤 2줄 | import :160 뒤, 분기 :254 뒤 | 건드리지 않음 |
| `packages/client/src/transport/errorLifetime.ts` | `'world:tracked': true,`(:101) 바로 뒤 주석 1줄 + 2행, `'world:trackObserved': false,`(:164) 바로 뒤 주석 1줄 + 4행 | `'item:incinerateObserved'`(:74) 뒤 | 동결 |
| `packages/client/src/components/combatLogFilter.ts` | `'world:trackObserved': false,`(:84) 바로 뒤 주석 1줄 + 6행 | `'item:incinerateObserved'`(:139) 뒤 | 동결 |

**동결 파일(merge-base 대비 diff 0)**: `packages/server/src/ws/plugin.ts`, `liveWorldWiring.ts`, `liveWorldWiringBundle.ts`, `itemCommandDeps.ts`, `observerBroadcast.ts`, `hideCooldowns.ts`, `hideWiring.ts`, `stealthRelease.ts`, `invisibilityRelease.ts`, `searchTrackDeps.ts`, `handlers/search.ts`, `handlers/track.ts`, `handlers/give.ts`, `handlers/get.ts`, `handlers/itemHandlerCommon.ts`, `packages/server/src/world/searchTrack.ts`, `roomTargetResolvers.ts`, `worldGraph.ts`, `packages/server/src/combat/pvp.ts`, `enmity.ts`, `constants.ts`, `combatTick.ts`, `packages/server/src/items/toOwnedObject.ts`, `flagTransitions.ts`, `flags.ts`, `carriedTargetResolver.ts`, `inventoryOrder.ts`, `packages/server/src/character/flags.ts`, `packages/shared/src/worldGraph.ts`, `packages/shared/src/schema/object.ts`, `packages/shared/src/protocol/searchTrackCommands.ts`, `searchTrackEvents.ts`, `payloads.ts`, `occupantRef.ts`, `packages/client/src/commandLine/oracleVerbTable.ts`, `argForms.ts`, `interpretSearchTrackCommand.ts`, `composer.ts`, `packages/client/src/components/describeSearchTrackEvent.ts`, `EventLog.tsx`, `packages/client/src/transport/wsClient.ts`, `data/world/**`. `searchTrack*`·`handlers/search.ts`·`track.ts`는 #371이 고칠 파일이다.

기존 테스트 파일 수정은 버전 숫자 단언(`version.test.ts`·`index.test.ts`)과 이벤트 타입을 망라하는 표 테스트(`errorLifetime.test.ts`·`combatLogFilter.test.ts` — `combatLogFilter.test.ts`는 `EXPECTED` 행과 `FIXTURES` 견본이 함께 필요하다)에 새 행을 더하는 것만 허용하고, 수정한 파일과 사유를 PR 본문에 적는다.

**기존 파일 줄 수 상한**(B = merge-base 줄 수, 착수 때 다시 잰다. 아래 B는 develop 5d293f36 값, 상한 800):

| 파일 | B | 상한 |
|---|---|---|
| `packages/shared/src/protocol/commands.ts` | 725 | B + 4 |
| `packages/shared/src/protocol/events.ts` | 742 | B + 8 |
| `packages/shared/src/protocol/index.ts` | 309 | B + 24 |
| `packages/shared/src/protocol/version.ts` | 63 | B + 4 |
| `packages/server/src/world/hexFlags.ts` | 302 | B + 2 |
| `packages/server/src/ws/router.ts` | 504 | B + 10 |
| `packages/server/src/ws/commandRegistryDeps.ts` | 131 | B + 2 |
| `packages/client/src/commandLine/interpretCommandLine.ts` | 154 | B + 3 |
| `packages/client/src/components/describeEvent.ts` | 718 | B + 3 |
| `packages/client/src/transport/errorLifetime.ts` | 256 | B + 8 |
| `packages/client/src/components/combatLogFilter.ts` | 174 | B + 7 |
| `packages/client/src/transport/errorLifetime.test.ts` | 228 | B + 8 |
| `packages/client/src/components/combatLogFilter.test.ts` | 584 | B + 40 |
| `packages/shared/src/protocol/version.test.ts`·`index.test.ts` | 13·129 | B + 0(숫자 수정) |
| `docs/specs/thief-search-skills.md` | 194 | B + 200 |
| `docs/specs/transport-protocol.md` | 925 | B + 8 |
| `docs/specs/command-line-verbs.md` | 184 | B − 1 |

**새 파일**은 테스트 포함 모두 400줄 미만이다(§3.1의 상한과 §3.8의 테스트 상한).

### 3.8 테스트 계획

**원본 대조 표 테스트**(행마다 `// command4.c:<줄>`·`// command6.c:<줄>`):

| 파일 | 덮는 행 |
|---|---|
| `world/peekSteal.test.ts`(< 380) | P2·P7·P8·P9 식과 경계(레벨 1·4·5·대상 레벨 차, 음수 → 0, CARETAKER 100, `min(90, …)` 상한이 걸리는 레벨 64), P10 `listPeekItems`(OHIDDN·OSCENE 제외, OINVIS × PDINVI), S3, S9~S13 게이트 순서, S16 식의 모든 줄(THIEF/INVINCIBLE 계수, 민첩 보너스, 대상 레벨 높을 때만 감산, 65 상한, 음수 유지, 임무·MUNSTL 0, DM 100, 대상 DM 0, ONEWEV는 DM도 0, 최상위 임무를 DM은 100, 내용물 임무·ONEWEV는 DM 아니면 0), `PEEK_STEAL_CLASS`와 `combat/constants.ts` 일치, `PEEK_STEAL_TEXT` 원문, §1.1.3 겹침 표 다섯 행(PRCOLD·PBRWAT 사람이 P7에 걸림, 비트 15 사람 무관, 사람 대명사는 gender, 몬스터는 MMALES) |
| `ws/handlers/peek.test.ts`(< 380) | P1~P10 단계 순서: 실명이 대상 해석보다 먼저, 대상 없음은 대기 기록 전, 보호 거부는 대기 기록 뒤, 들킴 굴림이 CARETAKER에서도 소비됨(rng 호출 수 2), 본인 엿보기의 `peekNoticed` 본인 응답, 은신·투명 유지, 관찰자 제외(행위자·대상), 투명 행위자 관찰자 필터 |
| `ws/handlers/steal.test.ts`(< 380) | S3~S15 순서: 직업 거부는 은신 유지, 대기 거부는 은신 해제·투명 유지, 투명 해제 선두 이벤트가 이후 거부에도 붙음, 실명 행위자 → 사람 대상 S8·몬스터 대상 S14, 본인 지목 S8, 숨은 몬스터 지목 가능, S10 적 목록 |
| `ws/handlers/stealCommit.test.ts`(< 350) | 성공 M·P 상태 전이·이벤트 순서, 대상 `inventory:removed`, 실패 `registerEnemy`·대상 통지·관찰자, 변환 실패 `error{internal}` 무변경, 무게 한도 무시 |
| `ws/handlers/stealMarkOrder.test.ts`(< 200) | 실 `DirtyTracker`로 M(새 문서 1건)·P(owner 교체 1건) write 1회, 캐릭터 마킹 없음(해제 마킹 제외) |
| `client/.../interpretPeekStealCommand.test.ts`(< 200), `describePeekStealEvent.test.ts`(< 200) | §3.6 표 행 전부 |
| `shared/.../peekStealEvents.test.ts`(< 200), `peekStealCommands.test.ts`(< 120) | refine·strict·상한 |
| `ws/peekStealDeps.test.ts`·`ws/router.peekSteal.test.ts`(< 150 each) | 참조 동일성, 대기 저장소 둘이 독립, 등록 |

**fast-check property**(`world/peekSteal.property.test.ts`·`ws/handlers/steal.property.test.ts`, < 250 each):

- `peekChance` ∈ [0, 100], `peekNoticeChance` ≤ 90, `stealChance` ≤ 65 또는 = 100(DM 행위자이고 대상 DM 아님·최상위 ONEWEV 아님)·임무/ONEWEV/MUNSTL/대상 DM이면 비DM에서 0.
- `listPeekItems` 결과는 입력 이름 순서의 부분열이고 입력을 바꾸지 않는다.
- 핸들러: 임의 클래스·레벨·민첩·성향·방 RNOKIL·rng 스크립트에 대해 (a) 사람 대상 결과가 성공이면 두 사람 소지품 합집합(id 기준)이 같고 그 물건 하나만 owner가 바뀌며, 아니면 두 엔트리 `inventory`가 참조까지 그대로, (b) 몬스터 대상 성공이면 몬스터 소지품 −1·행위자 +1, 실패·거부면 몬스터 소지품 배열 길이 불변, (c) 응답 이벤트가 모두 `serverEventSchema`를 통과한다.
- 입력란: 임의 인자 열의 `엿봐`·`훔쳐` 줄이 로컬 거부이거나 `clientCommandSchema.safeParse` 성공인 명령만 만든다(`bad_payload` 없음).

**실소켓 통합**(`ws/peekStealSocket.integration.test.ts`, < 380, `scriptedCombatRng`): 64번 방에서 도둑 레벨 1이 `주정뱅이 엿봐` → `그의 소지품: 소주`, 바로 다시 엿봐 → 대기 거부, `소주 주정뱅이 훔쳐` 성공 → `inventory:added`·저장 flush 뒤 objects 문서 owner, 몬스터 소지품 0. 다른 소켓에서 실패 → `world:stole{failed}`·몬스터 `enemies`에 행위자. 사람 대상: 두 도둑(성향 chaos) 성공 → 대상 `inventory:removed`·문서 owner 교체, 실패 → 대상 `world:stealNoticed`·관찰자 `world:stealObserved`. 하네스 시계가 고정이라 대기 재시도는 다른 캐릭터로 한다.

골든 fixture는 쓰지 않는다(D14).

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| D1 범위·분할 | 엿봐·훔쳐를 한 토픽으로, PR은 `Closes #344` | §1.3. 목표 둘, 같은 순수 모듈·deps·기준 문서 절. #344의 남은 범위 전부다 |
| D2 와이어 명령 | `world:peek{target, ordinal?, id?}`·`world:steal{target, ordinal?, victim, victimOrdinal?, id?}`를 새 `peekStealCommands.ts`에, 이름·서수는 `targetOrdinalPayloadSchema` 출처 | 숨어·검색·추적과 같은 `world:` 도둑 기술 계열. 줘의 `recipient` 선례처럼 둘째 지목에 역할 이름을 붙인다. `commands.ts`가 상한에 가까워 파일을 나눈다 |
| D3 응답 경계 | 굴림 전 거부는 `error{rule_rejected, 원문}`, 굴림까지 간 결과는 상태 이벤트 `world:peeked`·`world:stole` | `world:hid`·`world:tracked` 경계(thief-search-skills D3) |
| D4 이벤트 | 시점별 6개(본인·대상·관찰자 × 2). 투명 해제는 `world:unveiled{cause:'skill'}`, 소지품 델타는 기존 `inventory:*` | 줘의 `given`·`received`·`giveObserved` 선례. `'skill'` 문구가 S6 원문과 같아 enum을 늘리지 않는다 |
| D5 대상 해석 | 몬스터 → 사람 순서로 시전 deps 리졸버를 쓴다. 엿봐는 본인도 지목된다, 훔쳐는 본인·실명이면 S8. 숨은 몬스터·사람도 지목된다. 물건은 사람 `resolveUnwornObject`, 몬스터 `resolveCreatureItem`(OINVIS 선필터 + `matchTarget`, OHIDDN 무시) | 원본 `find_crt`·`find_obj` 순서와 게이트. 기존 리졸버가 같은 규칙이고 `roomTargetResolvers.ts`를 고치지 않으려 몬스터 소지품 해석은 새 모듈에 둔다 |
| D6 판정·rng | 순수 함수로 원본 식을 옮기고 시전 deps `rng(1,100)`을 쓴다. 엿봐는 굴림 2회(둘째는 늘), 훔쳐는 1회. 대기 기록·은신/투명 해제 위치는 원본 줄 순서대로 | 관찰 가능한 차이(대기 거부 때 은신 해제 여부, 들킴 굴림 소비)를 고정한다. 통합 테스트가 `scriptedCombatRng`로 고정한다(thief-search-skills D7) |
| D7 플래그 겹침 | P7·S16의 몬스터 비트 검사를 사람 대상의 합성 flags에 그대로 적용한다 — 냉기 저항·수생이 걸린 사람은 엿볼 수 없다 | 원본 as-shipped(`isVictimCharmRefused` 선례 "원본 오기로 보이나 as-shipped"). 표 테스트가 다섯 행을 고정해 의도를 남긴다 |
| D8 PvP·성향 게이트 | 사람 대상 훔쳐는 `checkPvpGate`를 쓰지 않고 `stealPlayerGate`(RNOKIL → 행위자 PCHAOS → 대상 PCHAOS, 둘 다 `class < SUB_DM`만)를 새로 둔다. 몬스터 대상은 MUNKIL·적 목록만. 엿봐에는 PvP 게이트가 없다. 성향·경험치를 바꾸지 않는다 | 원본 훔쳐는 대련장(RSUVIV) 예외·패거리 전쟁·레벨 조건이 없고 SUB_DM이 선악을 우회하며 문구가 다르다 — `checkPvpGate`에 규칙표를 더하면 공용 게이트의 분기만 늘린다. #248은 닫혔고 훔쳐는 그 게이트를 소비하지 않는다 |
| D9 물건 이동·영속 | 몬스터: `toOwnedObject(…, stealTransition = 항등)` 새 문서 → 몬스터 소지품 in-place splice → 행위자 register → `markObjectDirty` 1회. 사람: owner 교체 → 대상·행위자 register → `markObjectDirty` 1회. 무게·개수 검사 없음 | 원본 `del_obj_crt`·`add_obj_crt`는 플래그를 바꾸지 않고 한도를 보지 않는다. 문서 한 건 write라 복제 창이 없다(`item-give.md` D7, 줍기 선례). 몬스터 소지품은 라이브 가변 필드라 in-place다 |
| D10 LT_PLYKL | 옮기지 않고 `mrand(7,10)` 굴림도 하지 않는다 | 원본에 읽는 곳이 없다(`combat.md` 처치자 LT_PLYKL 결정과 같다) |
| D11 대기 저장소 | `createHideCooldowns()` 두 개(`peekCooldowns`·`stealCooldowns`)를 `assemblePeekStealDeps`가 레지스트리 조립당 1회 만든다. `release`로 지우지 않는다. 검색·추적 저장소와 독립 | thief-search-skills D6 선례. LT_PEEKS(10)·LT_STEAL(5)는 서로·검색·추적과 다른 슬롯이다. `searchTrackDeps.ts`를 #371이 고치므로 묶음을 따로 둔다 |
| D12 통지 범위 | 엿봐 들킴: 사람 대상에게 행위자 이름을 늘 싣는다(원본 `%s` 원문 이름, 투명해도), 관찰자는 행위자·대상 제외·투명 행위자면 PDINVI 없는 관찰자 생략, 사람 대상이면 `world:stealObserved`와 같이 `subjectIds:[대상]`을 넘겨 투명한 대상 이름이 PDINVI 없는 관찰자에게 드러나지 않게 한다. 훔쳐 성공: 사람 대상에게 `inventory:removed`만. 훔쳐 실패: 대상·관찰자 통지 | 원본 P9의 `%s`는 `crt_str`을 거치지 않는다. 관찰자 생략은 `world:hideObserved` 선례(누군가 문구는 새 가림 규칙이 필요). 성공 무통지는 원본 그대로이고 델타는 소지품 동기화에 필요하다 |
| D13 번호 | `PROTOCOL_VERSION` = merge-base develop + 1, develop이 앞서면 develop + 1로 다시 매긴다. smithy-forge-commands·help-welcome-commands와 같은 수를 다투며 나중에 병합하는 쪽이 재번호한다 | 줘·태워·검색 추적과 같은 규칙 |
| D14 검증 | 골든 fixture 없이 원본 줄 번호 표·property·마킹 순서·실소켓 통합으로 고정 | 새 식은 정수 산술 몇 줄이라 분포를 대조할 대상이 없다(thief-search-skills D17) |
| D15 기준 문서 | `docs/specs/thief-search-skills.md`에 절을 더하고 제목을 "도둑·탐색 기술"로 넓히며 §후속 자리를 지운다. 새 기준 문서를 만들지 않는다 | 이슈 하나에 기준 문서 하나(thief-search-skills D15) |
| D16 공유 파일 자리 | §3.7 표 — 검색·추적 항목 바로 뒤를 쓰고, `commands.ts` import만 #345의 `goCommandSchema` 자리와 떼려고 `aliasCommands` 줄 뒤를 쓴다 | 병행 토픽 자리와 변경되지 않은 줄 둘 이상 간격. 검색·추적 import 줄 바로 뒤는 #345 자리와 한 줄 간격이라 피한다 |
| D17 입력란 | `HANDLERS`의 `['track', …]` 바로 뒤 2행. 로컬 거부는 원본에서 직업 검사보다 앞서는 인자 부족(P1·S1·S2)과 와이어가 못 받는 서수뿐 | 줘 D12 선례 |
| D18 표시 이름·목록 | 엿봐 목록은 이름만, 같은 이름 묶음·강화치 표지 없음 | 은행 `보관물`·검색 결과 선례(`list_obj`의 `(xN)`·`obj_str` 표지를 옮기지 않았다) |
| D19 `MUNSTL` 상수 | `world/hexFlags.ts`에 `MUNSTL = 15` 하나를 더한다 | 몬스터 비트 상수의 단일 출처. #345는 이 파일을 동결만 해 겹치지 않는다 |
| D20 몬스터 실패 적대 | `registerEnemy`만 부르고 방이 RNOKIL이어도 그대로 둔다 | 원본 몬스터 분기는 RNOKIL을 보지 않고 `add_enm_crt`만 한다. 이후 공격은 기존 몬스터 틱 규칙이 정한다 |

## 5. Non-goals

- `*뭐든지다엿봐`(`dm_spy`, DM 명령 트랙), `주문 추적`(`magictrack`), 물건 숨기기 갈래(숨어 D2).
- LT_PLYKL과 그것에 기댈 PK 표지·처벌(원본에 소비자가 없다).
- `PEAVES`(엿듣기 모드) 이식 — 비트 15는 계속 생산자가 없다.
- 대기 시간 영속(원본 `lasttime` 저장) — 검색·추적과 같이 라이브 메모리.
- 몬스터 소지품 영속·재생성 규칙 변경, 몬스터 틱의 공격 규칙 변경.
- 엿봐 목록의 같은 이름 묶음·강화치 표지, 투명 행위자의 `누군가` 문구.
- UI 버튼·id 지목(입력란 전용).
- #371 정리 항목(검색·추적 핸들러 결합·주석).

## 6. Open Questions

없음. 원본 공백은 다음 결정으로 닫았다.

- 대상이 사람인데 몬스터 비트를 읽는 검사(P7·S16) → D7 재현.
- 엿봐 본인 지목(원본 `find_crt`에 본인 제외 없음) → 허용하고 들킴 통지가 본인에게 간다(D5·§3.2).
- 실명 행위자의 사람 대상 훔쳐 문구(S8 "그런건 여기 없습니다.") vs 몬스터 대상(S14) → 원본 분기 그대로(D5).
- S10 문구가 뜻과 반대("싸우는 중이 아닙니다"인데 이미 적일 때 거부) → 원문 그대로.
- 물건 서수가 범위 밖일 때 대명사를 고를 수 없음 → 클라이언트가 "그런건 여기 없습니다."로 로컬 거부(§차이).

## 원본과의 알려진 차이 (기준 문서로 이전)

| 차이 | 원본 | 포트 |
|---|---|---|
| 즉시 저장 | 성공 때 두 사람 `savegame_nomsg` | write-behind `markObjectDirty` 1회(D9) |
| LT_PLYKL | 사람 대상 성공 때 7~10일 | 옮기지 않음(D10) |
| 대기 영속 | `lasttime` 저장 | 라이브 메모리, 재접속 뒤 남고 재시작하면 사라진다 |
| 엿봐 목록 | `(xN)` 묶음, PDMAGI 강화치 표지 | 이름만(D18) |
| 투명 행위자 관찰 | 모두에게, PDINVI 없으면 `누군가` | PDINVI 없는 관찰자 생략(D12) |
| 서수 0·100 이상 | `find_*` 실패 문구(훔쳐는 은신 해제·대기 기록 뒤) | 클라이언트 로컬 거부, 은신·대기 무변경. 물건 서수는 대명사 대신 "그런건 여기 없습니다." |
| 인자 절단 | 20바이트 | 32자(UTF-16) |
| 음수 `questnum` | 0이 아니면 임무 | `> 0`만 임무 |
| 사망 대기 몬스터 | 목록에 없다 | 리졸버가 `hpcur` 게이트가 없어 지목될 수 있다(기존 `find_crt` 이식 규칙 그대로) |

## 7. Related Documents

- `docs/specs/thief-search-skills.md` — 기준 문서(절을 더한다), D3·D6·D7·D12·D15·D17 선례
- `docs/specs/item-give.md` — owner 교체·마킹(D7), 입력란 선례(D12)
- `docs/specs/save-policy.md` — write-behind·마킹 순서
- `docs/specs/combat.md` — LT_PLYKL 미이식, 적대 등록·몬스터 틱
- `docs/specs/character-flags.md` — 합성 flags 파티션(PRCOLD·PBRWAT 생산자)
- `docs/specs/transport-protocol.md`, `docs/specs/command-line-verbs.md` — 와이어·동사 표
- `docs/glossary.md` — 몬스터·투명·은신·은둔감지·성향
- 이슈 #344, #248(닫힘), #371, 병행 토픽 `docs/topics/smithy-forge-commands/spec.md`(#345)·`docs/topics/help-welcome-commands/spec.md`(#347)
- 원본: `legacy/muhan/src/command4.c:940-1028`, `command6.c:723-884`, `creature.c:29-99·235-251`, `object.c:134-217`, `io.c:1027-1043`, `misc.c:128-148`, `mtype.h:94-105·165-172·346-426·447-448·526`
