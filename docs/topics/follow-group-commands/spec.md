# 추종·그룹 — 따라·내보내·그룹·그룹말 Spec

**Status**: Draft
**Date**: 2026-12-22
**Author**: @mario
**Issue**: #37 (partial)

> **Scope**: 에픽 #37 토픽 4의 첫 갈래(2026-12-22 결정 코멘트: 토픽 4 = 추종·그룹 / 패거리 / 결혼, 이 갈래가 먼저). 원본 `따라`(`follow`, `command4.c:626-716`)·`내보내`(`lose`, `:728-805`)·`그룹`·`무리`(`group`, `:817-872`)·`그룹말`·`무리말`·`=`(`gtalk`, `command10.c:244-318`) 네 명령과, 이 명령들이 만드는 추종 관계가 원본에서 영향을 주는 세 지점 — 대장 이동 때 따르는 사람 이동(`command2.c:573-584`·`command6.c:308-319`), 접속 종료 정리(`player.c:283-311`), 귀환 그룹 게이트(`command1.c:787-796`) — 을 다룬다. 와이어 명령 4·이벤트 5, 라이브 전용 추종 저장소, 순수 판정, 핸들러·deps, 이동 래퍼, 세션 종료 래퍼, 입력란·표시, 채널 표시 필터의 `그룹말` 채널, 기준 문서 `docs/specs/follow-group.md`를 다룬다. 패거리·결혼, DM 명령(`*cfollow`·`*group`), 몬스터 추종(MDMFOL)·적대 몬스터 추격(MFOLLO)은 다루지 않는다.

## 1. Overview

### 1.1 Background

**동사는 클라이언트 동사 표에만 있다.** `packages/client/src/commandLine/oracleVerbTable.ts:106-109`에 `따라`→`follow`, `내보내`→`lose`, `그룹`·`무리`→`group`, `:155-157`에 `그룹말`·`무리말`·`=`→`gtalk`가 있고 `interpretCommandLine.ts`의 `HANDLERS`에 행이 없어 passthrough(`debug:echo`)로 간다. `docs/specs/command-line-verbs.md:151` 남는 passthrough 표의 `#37 E7 — family-marriage-follow` 행 끝에 네 handler가 남아 있다. 서버에는 추종 상태가 없다 — `world/tryMove.ts:46` 머리말이 "추종자(first_fol)"를 범위 밖으로 적었고, `world/recall.ts:10-12`·`movement-rooms.md:256·465`가 귀환 그룹 게이트 자리를 "그룹을 이식하는 토픽이 넣는다"로 비워 두었다.

원본 소스는 EUC-KR이다. 아래 줄 번호는 모두 `iconv -f euc-kr -t utf-8 -c`로 읽은 실제 줄이다(`legacy/muhan/src/`).

#### 1.1.1 원본 자료 구조

- `creature`의 `following`(따라가는 대상 포인터)과 `first_fol`(나를 따르는 `ctag` 연결 리스트)이 전부다(`mstruct.h:207-208`). 새로 따르는 사람은 리스트 **앞**에 붙는다(`command4.c:702-707`) — 목록·이동·그룹말 순서는 최근에 따른 사람이 먼저다.
- **저장하지 않는다.** 플레이어를 읽을 때 `first_fol = 0`·`following = 0`으로 초기화하고(`files1.c:448·452`, `files3.c:205·208`) 저장 형식에 필드가 없다(포인터다).
- 그룹은 별도 객체가 아니라 "대장 + 대장의 `first_fol`"이다. 그룹 명령·그룹말·귀환 게이트는 모두 `following ? following->first_fol : first_fol`로 한 단계만 본다.
- 순환 방지는 직접 2-순환만이다(`command4.c:662` `new_ptr->following == ply_ptr`). A→B, B→C, C→A 같은 3-순환은 만들 수 있다.
- 사람만 따른다. 대상은 방 **플레이어** 목록(`rom_ptr->first_ply`)에서만 찾는다(`:649-650`). 몬스터가 사람을 따르는 경로는 DM 명령 `*cfollow`(`dm6.c:78-150`, MDMFOL)뿐이다.

#### 1.1.2 원본 판정 표 — `follow`(command4.c:626-716)

| # | 원본 | 판정·동작 | 원문 |
|---|---|---|---|
| F1 | :642-645 | `num < 2`(인자 없음) | "누구를 따라 가시고 싶으세요?" |
| F2 | :647 | 은신(PHIDDN)을 푼다 — 대상 해석 **전**, 실패해도 푼다 | — |
| F3 | :648-650 | 인자가 정확히 `나`면 자기 자신, 아니면 `find_crt(rom_ptr->first_ply, str[1], val[1])`(자기 자신도 후보) | — |
| F4 | :652-655 | 대상 없음 | "그런 사람은 여기 없습니다." |
| F5 | :657-660 | 대상이 자기 자신이고 따르는 대장이 없음 | "자기자신을 따라 갈순 없습니다." |
| F6 | :662-666 | 대상이 이미 나를 따름 | "이미 %s는 당신을 따라다니고 있습니다."(%s = 대상 PMALES면 `그`, 아니면 `그녀`) |
| F7 | :668-689 | 이미 대장이 있으면 옛 대장 리스트에서 빼고 본인에게, 옛 대장에게는 본인이 PDMINV가 아닐 때 | 본인: "당신은 %s님을 그만 따라 다니기로 하였습니다."(%s = 옛 대장 이름, 가림 없음) / 옛 대장: "%M은 이제 당신을 따라다니지 않습니다." |
| F8 | :691-692 | 대상이 자기 자신이면 여기서 끝(= 따라 나 → 해제만) | — |
| F9 | :694-707 | `following = 대상`, 대상 리스트 앞에 붙임 | — |
| F10 | :709-714 | 본인에게, 본인이 PDMINV가 아니면 대상과 방(두 사람 제외)에게 | 본인: "당신은 이제부터 %s님을 따라다닙니다."(가림 없음) / 대상: "%M이 이제부터 당신을 따라다닙니다." / 방: "%M이 이제부터 %M을 따라다닙니다." |

- 같은 대장을 다시 따르면 F7(해제 문구 둘) → F9(리스트 맨 앞으로) → F10이 모두 난다.
- `%M`은 수신자 기준 `crt_str`이다(`io.c:604-660`, `misc.c:128-146`): 수신자에게 PDINVI가 없고 대상이 PINVIS면 `누군가`, 아니면 `이름님`. 뒤의 조사는 원문 고정(`%M이`·`%M은`·`%M을`)이라 가려지면 `누군가이`·`누군가은`이 된다.
- 전투·실명·대기·방 제한 검사가 없다. 대상이 다른 사람을 따르고 있어도 된다(사슬).

#### 1.1.3 원본 판정 표 — `lose`(command4.c:728-805)

| # | 원본 | 판정·동작 | 원문 |
|---|---|---|---|
| L1 | :738-743 | 인자 없음 + 대장 없음 | "당신은 누구를 따라다니고 있지 않습니다." |
| L2 | :745-764 | 인자 없음 — 대장 리스트에서 나를 뺀다. 은신을 풀지 않는다 | 본인: "당신은 %M을 그만 따라다니기로 하였습니다."(%M = 대장, 본인 시점 가림) / 대장(본인 PDMINV 아닐 때): "%M은 이제 당신을 따라 다니지 않습니다."(F7과 띄어쓰기가 다르다) |
| L3 | :767-769 | 인자 있음 — 은신을 풀고 이름을 소문자화 | — |
| L4 | :770-776 | `find_crt(ply_ptr->first_fol, …)` — **방이 아니라 나를 따르는 사람 목록**에서 찾는다(다른 방에 있어도 된다) | "그 사람은 당신을 따라다니고 있지 않습니다." |
| L5 | :778-781 | 찾은 사람의 대장이 내가 아님(리스트와 포인터가 어긋날 때의 방어) | L4와 같은 문구 |
| L6 | :783-797 | 리스트에서 빼고 `following = 0` | — |
| L7 | :799-804 | 본인에게, 본인이 PDMINV가 아니면 대상에게 | 본인: "당신은 %M이 당신을 못따라 오도록 하였습니다." / 대상: "%M이 당신이 못따라 오도록 하였습니다." |
| L8 | :802-803 | 방 방송 `broadcast_rom2(fd, crt_ptr->fd, "\n%M이 %M을 못따라 오도록 하였습니다.", ply_ptr, crt_ptr)` — **방 번호 인자가 빠졌다**. 시그니처(`io.c:1027`)는 `(ignore1, ignore2, rm, fmt, …)`라 문구 포인터가 방 번호로, 행위자 구조체가 형식 문자열로 들어간다. 그 번호의 방에 있는 사람이 없어 실제로는 아무에게도 가지 않는다 | (출력 없음) |

#### 1.1.4 원본 판정 표 — `group`(command4.c:817-872)

| # | 원본 | 판정·동작 | 원문 |
|---|---|---|---|
| R1 | :833-843 | 대장이 있으면 (대장, 대장의 리스트), 없으면 (나, 내 리스트). 내 리스트가 비면 거부 | "당신은 그룹에 속해 있지 않습니다." |
| R2 | :846-849 | 머리 줄과 대장 줄 | "그룹원:" / `"  %14s  체력:%4d 도력:%4d (대장)"` |
| R3 | :851-858 | 리스트 순서(최근 순)로 PDMINV가 아닌 사람마다 한 줄 | `"  %14s  체력:%4d 도력:%4d"` |
| R4 | :860-863 | 출력한 그룹원이 없음(모두 PDMINV) | R1과 같은 문구 |

- 이름은 `crt_str(…, 0, INV)`로 **관찰자의 PDINVI와 무관하게** 투명한 사람도 보이고 `이름(*)님`으로 표시한다. PDMINV 대장은 DM 관찰자 외에는 `누군가`다. `%14s`는 EUC-KR 바이트 폭 14 오른쪽 맞춤이다.
- 체력·도력은 현재 값(`hpcur`·`mpcur`)이다. 방이 달라도 모두 나온다. 대장의 대장(사슬 위쪽)과 내 리스트(사슬 아래쪽, 내가 중간일 때)는 나오지 않는다.

#### 1.1.5 원본 판정 표 — `gtalk`(command10.c:244-318)

| # | 원본 | 판정·동작 | 원문 |
|---|---|---|---|
| G1 | :255-269 | 대장이 있으면 (대장, 대장의 리스트), 없으면 (나, 내 리스트). 리스트가 비면 거부 | "당신은 그룹에 속해있지 않습니다."(그룹 목록과 띄어쓰기가 다르다) |
| G2 | :270-276 | 본문 = 마지막 공백 앞(`cut_command`, `command1.c:670-685`), 255바이트 절단. 비면 거부 | "그룹원들에게 무슨말을 하시려구요?" |
| G3 | :277-280 | 화자 PSILNC | "입이 막혀 말이 나오질 않습니다." |
| G4 | :284-295 | 리스트 순서로 각 그룹원: (PIGNOR이고 화자 class < CARETAKER이고 그룹원 PDMINV 아님)이면 화자에게 거부 문구 — **그러나 중괄호가 없어 전달 `print`는 조건과 무관하게 실행된다**(:287-292의 `else`는 `ANSI(fd, MAGENTA)` 한 줄만 받는다) | 화자: "%s는 이야기 듣기 거부 상태입니다."(가림 없음) / 그룹원: "%M이 그룹원들에게 \"%s\"라고 말합니다." |
| G5 | :296-300 | 리스트에 PDMINV 아닌 사람이 없으면 거부 — G4에서 이미 전달한 **뒤**다 | G1과 같은 문구 |
| G6 | :302-310 | 대장에게도 같은 판정(문구에 `님`이 붙는다)과 같은 무조건 전달 | 화자: "%s님은 이야기 듣기 거부 상태입니다." / 대장: G4와 같은 문구 |
| G7 | :312-314 | DM 도청 `broadcast_eaves` | "# %s님이 그룹원들에게 …" |

- 화자는 따르는 사람이면 리스트 안에서, 대장이면 G6에서 자기 말을 받는다. 다른 방에 있어도 받는다. 은신을 풀지 않는다. 화자 이름 `%M`은 수신자 시점으로 가린다.
- 듣기거부 목록(`ignore`, `command9.c:597-634`)은 보지 않는다. PIGNOR(`이야기 듣기 거부`, 포트 `noTells`)만 본다.

#### 1.1.6 추종 관계가 영향을 주는 원본 지점

| 지점 | 원본 | 동작 |
|---|---|---|
| 방향 이동 | `command2.c:564-584` | 대장을 새 방에 넣은 **뒤** 리스트 순서로, 출발 방에 남아 있는 플레이어마다 `move(cp->crt, cmnd)` — 대장이 친 명령 그대로 따르는 사람이 다시 실행한다(모든 게이트·낙상·은신 굴림을 다시 탄다). 실패하면 그 사람에게 거부 문구가 가고 관계는 남는다. 따르는 사람의 이동이 다시 그 사람의 리스트를 데려간다(재귀). 그 뒤 적대 몬스터 추격(:586-623)·함정(:626) |
| 가·들어가 | `command6.c:305-319` | 같은 방식으로 `go(cp->crt, cmnd)` |
| 도망 | `command7.c:19-` | 따르는 사람을 데려가지 않는다 |
| 귀환 | `command1.c:787-796` | 3단계: 그룹(대장이 있거나 따르는 사람이 있음)이면 "먼저 그룹에서 나오세요." (1 전투 중 → 2 이미 광장 → 3 그룹) |
| DM 순간이동 | `dm1.c:42-50` | 같은 그룹 게이트(DM 명령 트랙) |
| 접속 종료 | `player.c:280-311` | 방에서 뺀 뒤, 나를 따르는 사람마다 관계를 끊고 "당신은 %s님을 그만 따라다닙니다."(대장 PDMINV여도 보낸다), 내 대장이 있으면 리스트에서 빼고 대장에게 "%s님이 당신을 그만 따라다닙니다."(본인 PDMINV면 안 보냄). 그 뒤 퇴장 공지(:326-329) |
| 사망 | `creature.c:262-` | 플레이어 사망은 관계를 정리하지 않는다(1008번 방으로 옮겨져도 계속 따른다). MDMFOL 몬스터 사망만 리스트에서 뺀다(:342-359) |
| 경험치·전리품 | `creature.c:274-301` | 추종 그룹 분배가 **없다**. 몬스터 경험치는 적 목록(`first_enm`) 기여자에게 간다. 그룹킬 보너스 판정 변수 `cp`는 초기화하지 않은 포인터라(포트는 기여자 2명 이상으로 대체, `combat.md:298·789`) 추종과 무관하다 |

### 1.2 Purpose

입력란 `<이름> 따라`·`[<이름>] 내보내`·`그룹`·`<말> 그룹말`이 원본 판정 순서·문구대로 동작하고, 대장이 방향 이동·`가`로 움직이면 같은 방의 따르는 사람이 같은 명령으로 따라오며, 접속 종료·귀환이 원본처럼 그룹을 다룬다. 추종 관계는 원본처럼 저장하지 않는다.

### 1.3 Mergeable Unit Check

#### 토픽 4 갈래 상태

| 갈래 | 범위 | 상태 |
|---|---|---|
| **4a follow-group-commands(이 토픽)** | 따라·내보내·그룹·그룹말, 따르는 사람 이동, 접속 종료 정리, 귀환 게이트 | 이 스펙 |
| 4b 패거리 | 가입·탈퇴·추방·패거리말·누구·명부·공지·가입허가·선전포고, 두목(운영 CLI) | 후속(Open Q 5 결정 완료) |
| 4c 결혼 | 결혼·이혼·초대·사랑말 | 후속(#347 투표의 누적 접속 시간 필드 병합 뒤) |

#### 목표와 결합 근거

목표는 G1(추종 관계와 따라·내보내), G2(따르는 사람 이동), G3(그룹 목록·그룹말), G4(접속 종료 정리·귀환 게이트), G5(입력란·표시·채널)다.

- G1 없이 나머지는 상태가 없다. G2 없이 G1은 "따라다닙니다"라고 말하고 따라가지 않는 명령이 된다. G4 없이 G1은 접속을 끊은 사람을 계속 대장·그룹원으로 남겨 G2·G3이 사라진 캐릭터를 다룬다. G5 없이 G1~G4는 입력란에서 닿을 수 없다. 이 넷은 부분 병합이 동작을 깨는 의존 사슬이다.
- G3(그룹 목록·그룹말)은 G1 위에 얹혀 따로 낼 수도 있다. 그러나 그룹 목록이 관계를 확인하는 유일한 수단이고(원본도 그렇다), 그룹말을 떼면 `PROTOCOL_VERSION`을 두 번 올리고 같은 공유 등록 파일·`GROUP_TEXT`·`describeGroupEvent.ts`를 두 번 고친다. 검증 비용이 두 배가 되므로 한 단위로 둔다. 리뷰가 크기를 문제 삼으면 G3을 4a-2로 떼는 것이 유일한 분할선이다(G1·G2·G4·G5의 follow·lose 부분이 4a-1).

| 기준 | 판정 |
|---|---|
| 독립 배포 | 된다. 새 명령 넷·이벤트 다섯과 새 라이브 저장소를 더하고, 이동·귀환은 저장소가 있을 때만 바뀐다. 캐릭터 스키마·저장 형식을 바꾸지 않는다. 구버전 클라이언트는 `PROTOCOL_VERSION` 불일치로 핸드셰이크에서 막힌다 |
| 독립 되돌림 | 된다. 추종 관계는 라이브 전용이라 DB에 남는 것이 없다. 되돌리면 이동·귀환은 지금 동작(따르는 사람 없음, 그룹 게이트 없음)으로 돌아간다 |
| 다른 PR과 독립 | 된다. 병행 `vote-booth-ballot`(#347 투표)·`monster-keyword-talk`(#347 대화)와 겹치는 것은 프로토콜 번호(셋 다 71)와 공유 등록 파일의 삽입 줄뿐이다(§3.10). 캐릭터 스키마·`markCharacterDirty.test.ts`·`persistence.md`는 이 토픽이 건드리지 않는다 |

## 2. Goals

- G1 `따라`·`내보내`: F1~F10·L1~L8 판정 순서·문구를 원문대로 재현한다(L8은 원본 실제 동작대로 방 통지 없음). 관계는 라이브 전용 저장소 `FollowRegistry` 하나가 갖고, 새로 따르는 사람이 목록 앞에 온다.
- G2 대장의 `world:move`·`world:go`가 성공하면 출발 방에 남아 접속 중인 따르는 사람마다 목록 순서로 같은 명령을 그 사람의 행위로 실행하고 결과를 그 사람에게 보낸다. 따르는 사람의 이동은 다시 그 사람의 따르는 사람을 데려간다. 한 명령에서 같은 캐릭터는 많아야 한 번 움직이고 연쇄는 반드시 끝난다.
- G3 `그룹`: R1~R4 목록을, `그룹말`: G1~G6을 원본 순서·문구로 재현한다. 듣기 거부(`noTells`) 그룹원에게는 전달하지 않는다(원본 중괄호 결함을 고친다, D9).
- G4 세션 종료(`quit`·`graceExpired`·`idleTimeout`·`evictedByNewLogin`·`shutdown`)에서 관계를 모두 정리하고 `player.c:283-311` 문구를 보낸다(`shutdown`은 정리만). 귀환은 3단계 그룹 게이트 "먼저 그룹에서 나오세요."를 둔다.
- G5 입력란 네 동사가 와이어 명령을 보내고 결과·통지가 원문 문구로 보인다. 정상 입력란 줄은 `bad_payload`를 만들지 않는다. 그룹말은 채널 표시 필터의 새 채널 `그룹말`에 든다.

## 3. Architecture

### 3.1 구성 요소

| 구성 요소 | 위치 | 새/수정 |
|---|---|---|
| 문구 표 `GROUP_TEXT` | `packages/shared/src/protocol/groupText.ts` | 새(< 90줄) |
| 명령 스키마 `groupFollowCommandSchema`·`groupLoseCommandSchema`·`groupListCommandSchema`·`groupSayCommandSchema` | `packages/shared/src/protocol/groupCommands.ts` | 새(< 90줄) |
| 이벤트 스키마 `groupFollowedEventSchema`·`groupLostEventSchema`·`groupMembersEventSchema`·`groupSaidEventSchema`·`groupNoticeEventSchema` | `packages/shared/src/protocol/groupEvents.ts` | 새(< 150줄) |
| 라이브 추종 저장소 `createFollowRegistry`·`FollowRegistry` | `packages/server/src/group/followRegistry.ts` | 새(< 150줄) |
| 순수 판정 `judgeFollow`·`judgeLose`·`judgeGroupList`·`planGroupSay`·`resolveFollowerByName` | `packages/server/src/group/followRules.ts` | 새(< 220줄) |
| 핸들러 `createFollowHandler`·`createLoseHandler` | `packages/server/src/ws/handlers/follow.ts` | 새(< 250줄) |
| 핸들러 `createGroupListHandler`·`createGroupSayHandler` | `packages/server/src/ws/handlers/groupTalk.ts` | 새(< 220줄) |
| 이동 래퍼 `withFollowers(inner, deps)` | `packages/server/src/ws/followMovement.ts` | 새(< 150줄) |
| 세션 종료 래퍼 `withFollowGroups(wiring)` | `packages/server/src/ws/followGroupWiring.ts` | 새(< 120줄) |
| deps 조립 `assembleGroupDeps` | `packages/server/src/ws/groupDeps.ts` | 새(< 70줄) |
| 귀환 그룹 게이트 | `world/recall.ts`(입력 `inGroup?`·문구 `inGroup`), `ws/handlers/recall.ts`(판정 입력), `ws/movementCommandDeps.ts`(선택 필드 `followRegistry?`) | 수정 |
| 등록 | `router.ts`(묶음 `group?`, 이동 래핑, 명령 넷), `commandRegistryDeps.ts`(조립), `liveWorldWiring.ts`(묶음 타입 선택 필드 1개), `plugin.ts`(래퍼 1겹) | 수정 |
| 입력란 `interpretGroupCommand`·`interpretGroupSay`·`GROUP_LOCAL_REJECT` | `packages/client/src/commandLine/interpretGroupCommand.ts` | 새(< 100줄) |
| 표시 `describeGroupEvent` | `packages/client/src/components/describeGroupEvent.ts` | 새(< 130줄) |
| 채널 `group`(라벨 `그룹말`) | `packages/client/src/components/streamChannel.ts` | 수정(+3줄) |
| 분류 | `combatLogFilter.ts`·`errorLifetime.ts` 각 5행 | 수정 |
| 기준 문서 | `docs/specs/follow-group.md` | 새(< 260줄) |

### 3.2 라이브 추종 저장소 — `group/followRegistry.ts`

원본 `following`·`first_fol` 두 포인터를 캐릭터 id 두 Map으로 옮긴다. 라이브 가변 저장소다(전투상태 `combatRegistry`·읽기 대기 `readCooldowns`와 같은 carve-out) — 메서드가 돌려주는 배열은 복사본이다.

```text
createFollowRegistry(): FollowRegistry
  leaderOf(id): string | undefined                 // 원본 following
  followersOf(id): readonly string[]               // 원본 first_fol, 최근 순(복사본)
  groupOf(id): { leaderId, memberIds } | undefined // 대장이 있으면 (대장, 대장의 목록), 없으면 (나, 내 목록). 목록이 비면 undefined
  follow(followerId, leaderId): void               // 옛 대장 목록에서 빼고 새 대장 목록 맨 앞에. follower === leader는 던진다
  unfollow(followerId): string | undefined         // 대장 목록에서 빼고 옛 대장 id를 돌려준다
  release(id): { leaderId?: string, followerIds: readonly string[] }  // 접속 종료: 양방향 모두 끊는다
```

- 불변식: `leaderOf(f) === l` ⇔ `followersOf(l)`에 `f`가 정확히 한 번 있다. 자기 자신을 따르지 않는다. 2-순환 방지는 저장소가 아니라 판정(`judgeFollow` F6)이 한다(원본과 같다 — 3-순환은 허용).
- 캐릭터 문서·`LiveCharacter` 엔트리에 필드를 더하지 않는다(D1). 엔트리는 상태가 바뀔 때마다 새 객체로 교체되므로 관계를 실으면 모든 교체 지점이 그것을 옮겨야 한다.
- 하나의 인스턴스를 `withFollowGroups`가 만들고 묶음 필드 `followRegistry`로 내보낸다. 명령 핸들러·이동 래퍼·귀환·세션 종료가 **같은 참조**를 쓴다(liveWorldWiring 불변식 #3).

### 3.3 순수 판정 — `group/followRules.ts`

```text
judgeFollow({ selfId, targetId | undefined, leaderOfSelf, leaderOfTarget, targetIsMale })
  → { kind: 'not-here' }                                    // F4
  | { kind: 'self-alone' }                                  // F5
  | { kind: 'already-following-you', pronoun: '그'|'그녀' }  // F6
  | { kind: 'unfollow-only', previousLeaderId }             // F7 + F8 (따라 나)
  | { kind: 'follow', previousLeaderId | undefined, leaderId } // F7? + F9 + F10

judgeLose({ hasTarget, leaderOfSelf, matchedFollowerId | undefined })
  → { kind: 'not-following' }        // L1
  | { kind: 'quit', leaderId }       // L2
  | { kind: 'not-follower' }         // L4·L5
  | { kind: 'expel', followerId }    // L6·L7

judgeGroupList(group | undefined, members: { id, dmInvisible }[])
  → { kind: 'none' } | { kind: 'list', leaderId, memberIds }   // R1·R4, PDMINV 그룹원 제외

planGroupSay({ group, sender, text, silenced, members: { id, noTells, dmInvisible }[], leader })
  → { kind: 'none' } | { kind: 'empty' } | { kind: 'silenced' }   // G1·G2·G3, G5
  | { kind: 'deliver', recipients: string[], refusals: { name, leader: boolean }[] }

resolveFollowerByName(followers: { id, name, invisible }[], query, ordinal, observerDetectsInvisible)
  // L4 — 목록 순서(최근 순)로 matchTarget(접두·서수). 관찰자에게 PDINVI가 없으면 투명한 사람을 뺀다(find_crt MINVIS)
```

- `planGroupSay` 순서: G1(그룹 없음) → G2(정규화 뒤 빈 본문) → G3(PSILNC) → G5(대장 제외 그룹원 중 PDMINV 아닌 사람이 없으면 `none`) → 수신자 결정. 수신자는 그룹원 목록 순서, 그다음 대장이다. 화자 자신은 늘 받는다. 화자가 아닌 그룹원·대장이 `noTells`이고 화자 class < CARETAKER이고 그 사람이 PDMINV가 아니면 받지 않고 `refusals`에 들어간다(그룹원은 `leader:false`, 대장은 `leader:true`) — D9.
- 입력을 바꾸지 않는다. rng·시계를 쓰지 않는다.

### 3.4 와이어

```text
group:follow  { target, ordinal?, id? }   // target 1..32자, ordinal 1..99 (item:give 지목 형태). target '나'는 자기 자신
group:lose    { target?, ordinal?, id? }  // target 없으면 대장 떠나기. target 없이 ordinal은 거부
group:list    { id? }
group:say     { text, id? }               // 0..CHAT_TEXT_MAX. 빈 문자열을 받는다(G1이 G2보다 먼저라 서버가 판정)

group:followed { previousLeader: string | null, leader: string | null }  // 본인. 둘 다 null은 거부(refine)
group:lost     { role: 'leader' | 'follower', name: string | null }      // 본인. leader = L2, follower = L7. null = 누군가
group:members  { leader: GroupMemberView, members: GroupMemberView[] }   // 본인. GroupMemberView { name: string | null, invisible: boolean, hp: int, mp: int }
group:said     { speakerCharacterId: string | null, speakerName: string | null, text }  // 화자 포함 수신자 전원. 둘은 함께 null(가림)
group:notice   { notice: GroupNotice }    // 본인 명령 결과가 아닌 통지. kind 판별 union(chat:notice 선례)
```

| notice kind | 필드 | 받는 사람 | 문구(`GROUP_TEXT`) | 원본 |
|---|---|---|---|---|
| `followStarted` | `name \| null` | 새 대장 | `followStarted(m)` | command4.c:711 |
| `followerSwitched` | `name \| null` | 옛 대장(따라로 바꿈) | `followerSwitched(m)` | :687 |
| `followerQuit` | `name \| null` | 대장(인자 없는 내보내) | `followerQuit(m)` | :763 |
| `followObserved` | `follower \| null`, `leader \| null` | 방(두 사람 제외) | `followObserved(a, b)` | :712-713 |
| `expelled` | `name \| null` | 내보내진 사람 | `expelled(m)` | :801 |
| `leaderLeft` | `name` | 따르던 사람(대장 접속 종료) | `leaderLeft(n)` | player.c:286 |
| `followerLeft` | `name` | 대장(따르던 사람 접속 종료) | `followerLeft(n)` | player.c:310-311 |
| `refusing` | `name`, `leader: boolean` | 그룹말 화자 | `refusingMember(n)`·`refusingLeader(n)` | command10.c:286·304 |

- 이름 필드는 `chatEvents.ts`의 이름 규칙과 같은 `containsForbiddenNameChars` refine, `text`는 `chatTextSchema`와 같은 채팅 본문 규칙이다. `null` 이름은 수신자 시점 가림이고 클라이언트가 `누군가`로 그린다. 가려지지 않은 사람 이름은 클라이언트가 `님`을 붙인다(`%M`). `leaderLeft`·`followerLeft`·`refusing`·`group:followed`는 원본 `%s`라 가리지 않는다.
- 거부는 `error{rule_rejected, 원문, correlationId: id}` 1건이고 상태·통지가 없다. 라이브 미등록은 `error{internal}`.
- 상태 이벤트라 correlationId가 없다. 클라이언트 분류: `CLEARS_TRANSIENT_ERROR` `group:followed`·`group:lost`·`group:members` true, `group:said`·`group:notice` false. `COMBAT_LOG_TYPES` 다섯 모두 false. 스트림 채널 `group:said` → `group`, 나머지 `game`.
- 판별 union variant 아홉(명령 넷·이벤트 다섯)을 더해 `PROTOCOL_VERSION`을 70 → 71로 올린다(D13).

`GROUP_TEXT`(원문, 앞뒤 `\n`만 뺀다):

| 키 | 문구 | 원본 |
|---|---|---|
| `followNoArgs` | 누구를 따라 가시고 싶으세요? | command4.c:643 |
| `followNotHere` | 그런 사람은 여기 없습니다. | :653 |
| `followSelf` | 자기자신을 따라 갈순 없습니다. | :658 |
| `alreadyFollowingYou(p)` | 이미 ${p}는 당신을 따라다니고 있습니다. | :663-664 |
| `stoppedFollowing(n)` | 당신은 ${n}님을 그만 따라 다니기로 하였습니다. | :685 |
| `nowFollowing(n)` | 당신은 이제부터 ${n}님을 따라다닙니다. | :709 |
| `followerSwitched(m)` | ${m}은 이제 당신을 따라다니지 않습니다. | :687 |
| `followStarted(m)` | ${m}이 이제부터 당신을 따라다닙니다. | :711 |
| `followObserved(a, b)` | ${a}이 이제부터 ${b}을 따라다닙니다. | :713 |
| `loseNotFollowing` | 당신은 누구를 따라다니고 있지 않습니다. | :741 |
| `quitFollowing(m)` | 당신은 ${m}을 그만 따라다니기로 하였습니다. | :761 |
| `followerQuit(m)` | ${m}은 이제 당신을 따라 다니지 않습니다. | :763 |
| `loseNotFollower` | 그 사람은 당신을 따라다니고 있지 않습니다. | :774·:779 |
| `expelledFollower(m)` | 당신은 ${m}이 당신을 못따라 오도록 하였습니다. | :799 |
| `expelled(m)` | ${m}이 당신이 못따라 오도록 하였습니다. | :801 |
| `groupNone` | 당신은 그룹에 속해 있지 않습니다. | :841·:862 |
| `groupHeader` / `groupLeaderTag` | 그룹원: / (대장) | :846·:847 |
| `gtalkNone` | 당신은 그룹에 속해있지 않습니다. | command10.c:267·:299 |
| `gtalkEmpty` | 그룹원들에게 무슨말을 하시려구요? | :274 |
| `gtalkSilenced` | 입이 막혀 말이 나오질 않습니다. | :278 |
| `gtalkSaid(m, t)` | ${m}이 그룹원들에게 "${t}"라고 말합니다. | :290·:308 |
| `refusingMember(n)` / `refusingLeader(n)` | ${n}는 이야기 듣기 거부 상태입니다. / ${n}님은 이야기 듣기 거부 상태입니다. | :286·:304 |
| `leaderLeft(n)` | 당신은 ${n}님을 그만 따라다닙니다. | player.c:286 |
| `followerLeft(n)` | ${n}님이 당신을 그만 따라다닙니다. | player.c:310-311 |

서버는 거부 문구를, 클라이언트는 결과·통지 문구를 같은 표에서 가져온다(단일 출처). 귀환 문구 "먼저 그룹에서 나오세요."(`command1.c:794`)는 기존 `RECALL_MESSAGES`에 `inGroup`으로 둔다(귀환 문구의 기존 출처).

### 3.5 서버 흐름

**deps** — `GroupHandlerDeps = Pick<CastHandlerDeps, 'liveRegistry' | 'resolveRoom' | 'resolveRoomPlayer' | 'resolveActorFlags' | 'resolveCharacterName' | 'sendToRoom' | 'sendToCharacter' | 'releaseStealth' | 'now' | 'logger'> & { followRegistry, combatRegistry: Pick<CombatRegistry, 'get'>, resolveConnection }`. `assembleGroupDeps(castDeps, attackDeps.combatRegistry, followRegistry, resolveConnection)`는 받은 인스턴스를 참조 그대로 싣는다(몬스터 상점 조립 선례). `resolveConnection`은 `buildGameCommandDeps`가 이미 받는 인자(소셜 채팅 묶음과 같은 값)다.

**`group:follow`**

| 단계 | 동작 | 원본 |
|---|---|---|
| 0 | narrow → `now` 1회 → 라이브 엔트리·방(없으면 `error{internal}`) → 행위자 flags 1회 합성 | — |
| 1 | `releaseStealth(self)` — 대상 해석 전, 거부여도 푼다 | :647 |
| 2 | `target === '나'`면 자기 자신(서수 무시), 아니면 `resolveRoomPlayer(room, target, {characterId, flags}, ordinal)` | :648-650 |
| 3 | `judgeFollow` → `not-here`·`self-alone`·`already-following-you` 거부(대명사는 대상 `gender === MALE`) | :652-666 |
| 4 | 옛 대장이 있으면 `followRegistry.unfollow(self)`, 본인 PDMINV가 아니면 옛 대장에게 `group:notice{followerSwitched}`(옛 대장 시점 가림) | :668-689 |
| 5 | `unfollow-only`면 반환 `group:followed{previousLeader, leader: null}` | :691-692 |
| 6 | `followRegistry.follow(self, leader)`. 본인 PDMINV가 아니면 대장에게 `followStarted`, 방(본인·대장 제외)에게 수신자별 가림 `followObserved` | :694-714 |
| 7 | 반환 `group:followed{previousLeader, leader}`(이름은 가리지 않는다) | :685·:709 |

**`group:lose`**

| 단계 | 동작 | 원본 |
|---|---|---|
| 0 | 0단계는 follow와 같다 | — |
| 1 | target 없음: 대장 없음 → `loseNotFollowing`. 있으면 `unfollow`, 반환 `group:lost{role:'leader', name}`(본인 시점 가림), 본인 PDMINV가 아니면 대장에게 `followerQuit` | :738-764 |
| 2 | target 있음: `releaseStealth(self)` | :767 |
| 3 | `resolveFollowerByName(followersOf(self) 순서, target, ordinal, 본인 PDINVI)` → 없으면 `loseNotFollower` | :770-781 |
| 4 | `unfollow(follower)`, 반환 `group:lost{role:'follower', name}`, 본인 PDMINV가 아니면 그 사람에게 `expelled`. 방 통지는 보내지 않는다(L8, D8) | :783-804 |

**`group:list`** — `judgeGroupList(groupOf(self), …)` → `none`이면 `groupNone` 거부, 아니면 `group:members`. 체력·도력은 전투상태(`combatRegistry.get`)의 `hpCurrent`·`mpCurrent`, 없으면 문서 값(귀환 도력 박탈 선례 — 세션 중 hp·mp 기준은 전투상태다). `invisible`은 그 사람 합성 flags의 PINVIS, `name`은 대장이 PDMINV이고 관찰자 class < DM이면 null. 은신을 풀지 않는다.

**`group:say`** — `planGroupSay` → `none`·`empty`·`silenced`는 거부. `deliver`면 수신자마다(화자 제외) `sendToCharacter(id, group:said)`(수신자 시점 가림 `isInvisibleTo`, 화자 본인은 가리지 않는다), 반환은 `[...refusals를 group:notice{refusing}로, group:said(화자 본인)]`. 본문은 `normalizeChatText`. 은신을 풀지 않는다. 운영자 도청(G7)은 옮기지 않는다(이야기 D10 선례). 송신은 수신자마다 `isolateCall`로 격리한다.

### 3.6 따르는 사람 이동 — `ws/followMovement.ts`

`withFollowers(inner, deps)`는 `world:move`·`world:go` 핸들러를 감싼다. deps는 `Pick<GroupHandlerDeps, 'followRegistry' | 'liveRegistry' | 'resolveConnection' | 'sendToCharacter' | 'logger'>`. 라우터가 묶음 `group`이 있을 때만 감싼다.

| 단계 | 동작 | 원본 |
|---|---|---|
| 1 | 대장 라이브 엔트리의 `currentRoom`을 읽는다(출발 방) | — |
| 2 | `result = inner(command, actor)` | :284-571 |
| 3 | 결과에 `world:room`이 있고 엔트리의 `currentRoom`이 출발 방과 다를 때만 "이동함"이다. 아니면(거부·XCLIMB 부상·낙상 사망 — 사망은 부활 방으로 옮겨지지만 `undefined`를 돌려준다) `result`를 그대로 반환 | :564-565 |
| 4 | `followersOf(leader)` 복사본이 비면 `result`를 그대로 반환 | :573 |
| 5 | 대장 `result` 이벤트를 순서대로 `sendToCharacter(leader, …)`로 먼저 보낸다 — 따르는 사람의 도착 presence가 대장의 새 `world:room`보다 먼저 가지 않게 한다 | — |
| 6 | 목록 순서(최근 순)로 각 따르는 사람: 이번 명령에서 이미 처리한 id, 라이브 엔트리 없음, `currentRoom ≠ 출발 방`, 라이브 연결 없음(`resolveConnection` undefined — link-dead 유예 중)이면 건너뛴다. 아니면 처리 표시 → `buildActorContext(connection)` → 감싼 핸들러(재귀)를 `id`를 뺀 같은 명령으로 실행 → 결과를 그 사람에게 순서대로 보낸다. 사람마다 `isolateCall`로 격리하고 로그 1건 | :574-584 |
| 7 | `undefined` 반환(대장 응답은 5단계에서 이미 보냈다, 낙상 사망 선례) | — |

- 따르는 사람이 실패하면 그 사람이 상관 id 없는 `error{rule_rejected}`를 받고 관계는 남는다(원본 `move`가 그 사람 fd에 거부 문구를 찍는 것과 같다). 대장에게는 알리지 않는다.
- 종료: 재귀는 이동에 성공한 사람에게서만 일어나고, 성공한 사람은 출발 방을 떠나 6단계 조건을 다시 만족하지 않는다. 처리 표시 집합이 같은 캐릭터의 두 번째 처리를 막는다(3-순환 대비 방어선). 연쇄 길이는 출발 방 점유자 수 이하다.
- 도망·귀환·순간이동 계열·특수 물약·사망 재배치는 감싸지 않는다(원본도 데려가지 않는다).
- `move.ts`·`go.ts`·`tryMove.ts`·`moveWiring.ts`는 바꾸지 않는다.

### 3.7 세션 종료 — `ws/followGroupWiring.ts`

`withFollowGroups(wiring)`은 `createFollowRegistry()`를 1회 만들고 `{ ...wiring, followRegistry, lifecyclePort: { onSessionEnd } }`를 돌려준다(`withWorldNotices` 스프레드 선례). `plugin.ts`는 `withWorldNotices(withFollowGroups(createLiveWorldWiring(…)))`로 감싼다 — 퇴장 공지 래퍼가 바깥이라 추종 통지가 퇴장 공지보다 먼저 나간다(원본 `player.c:283-311` → `:326-329` 순서).

`onSessionEnd(ctx)`: ① 떠나는 사람 이름·PDMINV, 따르는 사람 목록·대장을 내부 호출 **전에** 읽고 `release(id)`로 양방향을 끊는다 → ② 내부 `onSessionEnd` → ③ `finally`에서 사유가 `shutdown`이 아니면 따르는 사람마다 `leaderLeft{name}`(대장 PDMINV여도 보낸다), 대장이 있고 떠나는 사람이 PDMINV가 아니면 대장에게 `followerLeft{name}`. 통지 송신은 격리한다. rebind(유예 안 재연결)는 세션 종료가 아니라 관계가 남는다. 같은 캐릭터 새 로그인(evict)은 종료가 먼저라 관계가 끊긴다(원본 재접속과 같다).

사망은 정리하지 않는다(원본 `die`가 플레이어 관계를 건드리지 않는다). 사망 재배치 뒤에도 관계가 남아 대장이 다시 같은 방에 오면 이동이 이어진다.

### 3.8 귀환 그룹 게이트

`RecallInput`에 선택 필드 `inGroup?: boolean`(없으면 false), `RECALL_MESSAGES.inGroup = '먼저 그룹에서 나오세요.'`. `judgeRecall` 순서: 전투 → 광장 → **그룹** → 박탈. `RecallHandlerDeps`에 선택 필드 `followRegistry?: Pick<FollowRegistry, 'groupOf'>`를 더하고 핸들러가 `groupOf(id) !== undefined`를 넘긴다. `assembleRecallDeps(moveDeps, attackDeps, followRegistry?)`는 셋째 인자가 있을 때만 키를 싣는다 — 저장소가 없으면 추종 명령도 등록되지 않아 그룹이 생길 수 없으므로 게이트가 없어도 원본과 같다. 그룹 판정은 원본처럼 PDMINV 그룹원도 센다.

### 3.9 입력란·표시

`interpretGroupCommand.ts`:

| 동사 | 입력 | 결과 |
|---|---|---|
| `follow` | 인자 0개 | 로컬 거부 `followNoArgs`(F1) |
| | 서수 범위 밖 | 로컬 거부 `followNotHere`(F4) |
| | 그 밖 | `group:follow{target, ordinal?}`(`toArgNameForm`, 첫 인자만). `나`도 그대로 보낸다 |
| `lose` | 인자 0개 | `group:lose{}` |
| | 서수 범위 밖 | 로컬 거부 `loseNotFollower`(L4) |
| | 그 밖 | `group:lose{target, ordinal?}`(첫 인자만) |
| `group` | 무시 | `group:list` |
| `gtalk` | 동사 앞 원문(`chatHeadOf`) | 상한 초과면 로컬 거부 "너무 깁니다."(채팅 동사 선례), 아니면 `group:say{text}`(빈 문자열도 송신 — 서버가 G1을 G2보다 먼저 본다) |

- `HANDLERS`에 `follow`·`lose`·`group` 세 행, `gtalk`는 원문 본문이 필요해 진입점의 handler 분기(`memo`·`ply_aliases` 선례)에 1줄. 토크나이저·동사 표·`argForms.ts`는 바꾸지 않는다.

`describeGroupEvent.ts`:

| 이벤트 | 문구(줄 단위, `GROUP_TEXT`) |
|---|---|
| `group:followed` | `previousLeader`가 있으면 `stoppedFollowing`, `leader`가 있으면 `nowFollowing` |
| `group:lost` | `leader` → `quitFollowing(m)`, `follower` → `expelledFollower(m)` |
| `group:members` | `groupHeader` 뒤 대장 줄 `"  " + padLegacyStart(label, 14) + "  체력:" + hp(4칸) + " 도력:" + mp(4칸) + " (대장)"`, 그룹원 줄은 꼬리표 없이. `label` = `이름(*)님`(invisible) / `이름님` / `누군가` |
| `group:said` | `gtalkSaid(m, text)` |
| `group:notice` | kind별 위 표 |

`m` = `name`이 있으면 `${name}님`, null이면 `누군가`. `describeEvent.ts`는 import 1줄 + 분기 2줄만 더한다(본문 745줄, 분리 파일 패턴). 4칸 맞춤은 `String.padStart(4)`(`%4d`), 14폭은 기존 `components/legacyPad.ts`의 `padLegacyStart`(EUC-KR 바이트 폭)다.

**채널**: `CHAT_STREAM_CHANNELS`에 `{ id: 'group', label: '그룹말' }`을 `tell` 뒤에(방 → 개인 → 전역 순서, 개인 범위), `CHAT_TYPE_CHANNEL`에 `'group:said': 'group'`, `isSelfAuthored`에 `group:said`(화자 id가 본인)를 더한다. 체크박스가 8개 → 9개가 된다. 저장된 끈 채널 목록은 id 집합이라 기존 저장값과 호환된다.

### 3.10 공유 파일 자리·동결·줄 수

공유 파일 삽입 자리는 **우편(mail) 항목 바로 뒤, 게시판(board) 항목 앞**이다(같은 #37 묶음). 병행 `vote-booth-ballot`·`monster-keyword-talk`(#347)는 #347 사용자정보(finger) 근처나 표 끝에 둘 가능성이 커서, 아래 자리는 모두 그 후보 자리와 변경되지 않은 줄 둘 이상 떨어져 있다. 행 번호는 develop 0b717d9f 실측이고 착수 때 다시 잰다.

| 파일 | 이 토픽 자리 |
|---|---|
| `packages/shared/src/protocol/commands.ts` | import `mailCommands`(:19) 뒤 1줄, union `mailCommands.mailDeleteCommandSchema,`(:753) 뒤 주석 1 + 4줄 |
| `packages/shared/src/protocol/events.ts` | import `mailEvents`(:58) 뒤 1줄, union `mailEvents.mailWaitingEventSchema,`(:745) 뒤 주석 1 + 5줄 |
| `packages/shared/src/protocol/index.ts` | `} from './mailEvents.js'`(:379) 뒤 export 블록 셋(문구·명령·이벤트) |
| `packages/shared/src/protocol/version.ts` | 이력 주석 71 문단 + `PROTOCOL_VERSION = 71` |
| `packages/server/src/ws/router.ts` | import `MailHandlerDeps`(:66) 뒤 3줄, 필드 `mail?`(:225-226) 뒤 주석 1 + 1줄, 등록 `mail` 블록(:432-438) 뒤 7줄, 이동 등록(:276-279) 2줄 수정 + 1줄 |
| `packages/server/src/ws/commandRegistryDeps.ts` | import `assembleMailDeps`(:27) 뒤 1줄, Pick `'mailStore'`(:52) 뒤 1줄, `mail:`(:145) 뒤 3줄, `recall:`(:140) 인자 1개 추가(줄 수 불변) |
| `packages/server/src/ws/liveWorldWiring.ts` | 묶음 타입 `mailStore?`(:150-151) 뒤 주석 1 + 필드 1(타입만, 조립 본문 불변) |
| `packages/server/src/ws/plugin.ts` | import `withWorldNotices`(:36) 뒤 1줄, `withWorldNotices(createLiveWorldWiring(`(:346)·닫는 `}))`(:352) 2줄 수정 |
| `packages/client/src/commandLine/interpretCommandLine.ts` | import `interpretMailCommand`(:29) 뒤 1줄, `HANDLERS` `['ignore', …]`(:136) 뒤 3행, `ply_aliases` 분기(:171) 뒤 1줄 |
| `packages/client/src/components/describeEvent.ts` | import `describeMailEvent`(:172) 뒤 1줄, `mailText` 분기(:298-299) 뒤 2줄 |
| `packages/client/src/components/combatLogFilter.ts` | `'mail:waiting': false,`(:193) 뒤 주석 1 + 5행 |
| `packages/client/src/transport/errorLifetime.ts` | `'mail:waiting': false,`(:261) 뒤 주석 1 + 5행 |
| `packages/client/src/components/streamChannel.ts` | `{ id: 'tell', … }` 뒤 1행, `'chat:told': 'tell',` 뒤 1행, `isSelfAuthored`의 `chat:tellSent` 갈래 뒤 2줄 |

**기존 테스트 파일 수정 예외** — 아래만 허용하고, 수정한 파일과 사유를 PR 본문에 적는다.
- 버전 숫자: `version.test.ts`(:5-6 이름·단언 2줄), `index.test.ts`(:97 숫자 1줄).
- 이벤트 타입 전수 표: `combatLogFilter.test.ts` `EXPECTED`(`'mail:waiting'` :153 뒤 5행)·`FIXTURES`(`'mail:waiting'` :651 뒤 다섯 객체), `streamChannel.test.ts` `EXPECTED`(`'chat:notice'` :27 뒤 `'group:said': 'group'` 1행, `'mail:waiting'` :107 뒤 4행 `'game'`), `errorLifetime.test.ts` 갱신 목록(`'mail:deleted',` :104 뒤 3행)·비갱신 목록(`'mail:waiting',` :164 뒤 2행).
- 채널 수: `App.channelFilter.test.tsx:87` `toHaveLength(8)` → 9.
- 그 밖의 기존 테스트(`recall.test.ts`·`movementCommandDeps.test.ts`·`router.recall.test.ts` 포함)는 고치지 않는다. 귀환 그룹 게이트는 새 테스트 파일이 본다.

**동결 파일(merge-base 대비 diff 0)**: `packages/shared/src/schema/**`, `packages/shared/src/worldGraph.ts`, `packages/shared/src/protocol/chatEvents.ts`·`chatCommands.ts`·`payloads.ts`, `packages/server/src/world/tryMove.ts`·`moveGates.ts`·`markCharacterDirty.ts`·`markCharacterDirty.test.ts`·`hexFlags.ts`·`roomTargetResolvers.ts`·`occupantVisibility.ts`·`liveCharacterRegistry.ts`·`flee.ts`, `packages/server/src/ws/handlers/move.ts`·`go.ts`·`flee.ts`·`tell.ts`·`chat.ts`·`socialAction.ts`, `packages/server/src/ws/moveWiring.ts`·`worldNoticeWiring.ts`·`mailNoticeWiring.ts`·`sessionLifecyclePort.ts`·`resolveDisconnect.ts`·`sessionLifecycle.ts`·`assembleDeathSeams.ts`·`playerDeathNotice.ts`·`chatSessionState.ts`·`chatChannelDeps.ts`·`roomBroadcast.ts`·`observerBroadcast.ts`·`actorContext.ts`·`mongoSocketHarness.testutil.ts`·`wsTestClient.testutil.ts`, `packages/server/src/ws/fsm/**`, `packages/server/src/chat/**`, `packages/server/src/combat/**`, `packages/server/src/repo/**`, `packages/server/src/save/**`, `packages/port/**`, `data/world/**`, `packages/client/src/commandLine/oracleVerbTable.ts`·`tokenizeCommandLine.ts`·`resolveVerb.ts`·`argForms.ts`, `packages/client/src/components/legacyPad.ts`·`chatSaidParts.ts`·`ChannelFilter.tsx`·`channelFilterStorage.ts`·`EventLog.tsx`, `packages/client/src/transport/wsClient.ts`·`presence.ts`, `docs/specs/persistence.md`·`save-policy.md`.

**기존 파일 줄 수 상한**(B = merge-base 줄 수, 아래는 develop 0b717d9f 실측, 코드 상한 800):

| 파일 | B | 상한 |
|---|---|---|
| `packages/shared/src/protocol/commands.ts` | 773 | B + 6 |
| `packages/shared/src/protocol/events.ts` | 783 | B + 7 |
| `packages/shared/src/protocol/index.ts` | 442 | B + 30 |
| `packages/shared/src/protocol/version.ts` | 102 | B + 4 |
| `packages/shared/src/protocol/version.test.ts`·`index.test.ts` | 13·129 | B + 0 |
| `packages/server/src/ws/router.ts` | 573 | B + 13 |
| `packages/server/src/ws/commandRegistryDeps.ts` | 148 | B + 5 |
| `packages/server/src/ws/liveWorldWiring.ts` | 583 | B + 2 |
| `packages/server/src/ws/plugin.ts` | 748 | B + 1 |
| `packages/server/src/ws/movementCommandDeps.ts` | 125 | B + 8 |
| `packages/server/src/ws/handlers/recall.ts` | 125 | B + 6 |
| `packages/server/src/world/recall.ts` | 67 | B + 10 |
| `packages/client/src/commandLine/interpretCommandLine.ts` | 178 | B + 5 |
| `packages/client/src/components/describeEvent.ts` | 745 | B + 3 |
| `packages/client/src/components/combatLogFilter.ts` | 206 | B + 6 |
| `packages/client/src/components/combatLogFilter.test.ts` | 685 | B + 30 |
| `packages/client/src/components/streamChannel.ts` | 92 | B + 4 |
| `packages/client/src/components/streamChannel.test.ts` | 335 | B + 5 |
| `packages/client/src/transport/errorLifetime.ts` | 289 | B + 6 |
| `packages/client/src/transport/errorLifetime.test.ts` | 251 | B + 5 |
| `packages/client/src/App.channelFilter.test.tsx` | 184 | B + 0 |
| `docs/specs/transport-protocol.md` | 965 | B + 1 |
| `docs/specs/command-line-verbs.md` | 195 | B + 4 |
| `docs/specs/movement-rooms.md` | 491 | B + 2 |
| `docs/specs/social-chat-ui.md` | 131 | B + 1 |
| `docs/glossary.md` | 174 | B + 3 |

800줄에 가까운 `events.ts`(783 → 790)·`commands.ts`(773 → 779)·`plugin.ts`(748 → 749)·`describeEvent.ts`(745 → 748)는 본문을 새 파일에 두고 등록 몇 줄만 더한다. 새 파일은 테스트 파일 포함 모두 400줄 미만이다(핸들러 테스트는 follow·lose·list·say로 나눈다).

**병행 토픽(`vote-booth-ballot`·`monster-keyword-talk`, 둘 다 PROTOCOL 71)과 겹치는 지점**

| 파일 | 그 토픽(예상) | 이 토픽 | 처리 |
|---|---|---|---|
| `version.ts`·`version.test.ts`·`index.test.ts`·`transport-protocol.md` | 70 → 71 | 70 → 71 | **나중에 병합하는 쪽**이 develop을 병합한 뒤 develop + 1로 재번호한다 — `transport-protocol.md` 상단 "직전 bump" 행은 맨 앞 단어만 "그 전 bump"로 바꾸고 새 "직전 bump" 행을 그 위에 더하며 아래 이력은 보존, `version.ts` 이력은 앞선 문단을 모두 남기고 새 문단을 더하며, 숫자는 `version.ts`·`version.test.ts`(이름·단언 2줄)·`index.test.ts`(1줄)·`transport-protocol.md`를 함께 고친다. 셋째로 병합하는 쪽은 72가 된다 |
| `commands.ts`·`events.ts`·`index.ts`·`router.ts`·`commandRegistryDeps.ts`·`describeEvent.ts`·`combatLogFilter.ts`(.test)·`errorLifetime.ts`(.test)·`streamChannel.test.ts`·`interpretCommandLine.ts` | 사용자정보(finger) 근처 또는 표 끝 | 우편 뒤·게시판 앞 | 자리가 떨어져 줄 충돌이 나지 않는다. 충돌하면 두 쪽을 모두 남긴다 |
| `docs/specs/command-line-verbs.md` 남는 passthrough 표 | #347 행(:149)에서 `talk`·`vote` 삭제, :155 문장 | #37 행(:151)에서 네 handler 삭제 | 사이가 한 줄(:150)이라 줄 충돌이 날 수 있다. 나중 병합 쪽이 두 수정을 모두 반영한다. :155 문장은 그 토픽 몫이다 |
| `docs/glossary.md` | 용어 행 가능 | 행 3줄 | 충돌하면 모두 남긴다 |
| `packages/shared/src/schema/character.ts`(투표 토픽의 누적 접속 시간 필드) | 수정 | 동결 | 겹침 없음 |

### 3.11 원본과의 알려진 차이

| 차이 | 원본 | 포트 |
|---|---|---|
| 그룹말 듣기 거부 | 중괄호 결함으로 PIGNOR 그룹원도 받고, 화자는 "거부 상태" 문구도 받는다(G4·G6) | `noTells` 그룹원·대장은 받지 않고 화자만 문구를 받는다. 화자 자신은 거부 판정에서 뺀다(D9) |
| 그룹말 PDMINV 그룹원뿐 | 전달한 뒤 "속해있지 않습니다" | 전달하지 않고 거부(판정을 전달 앞으로, D9) |
| 그룹말 화자 자기 가림 | 투명하고 PDINVI 없는 화자는 자기 말에서 `누군가` | 본인은 가리지 않는다(`isInvisibleTo` 본인 예외, 이야기 선례) |
| 운영자 도청(G7) | `broadcast_eaves` | 옮기지 않는다(이야기 D10 선례 — 수신자가 없는 방송) |
| 내보내(인자) 방 통지(L8) | 인자 누락 결함으로 아무에게도 가지 않는다 | 보내지 않는다(실제 동작과 같다, D8) |
| 이동 중 따르는 사람의 순서 | 대장 이동 → 따르는 사람 → 적대 몬스터 추격 → 대장 함정 | 대장 이동(추격·함정은 포트에 없다) → 대장 응답 송신 → 따르는 사람 |
| link-dead 따르는 사람 | (유예 개념 없음 — 끊기면 즉시 정리) | 유예 중에는 데려가지 않고 관계는 남긴다. 유예가 끝나면 정리 |
| 퇴장 통지 시점 | 끊기는 즉시 | 세션 종료 시점(끊김은 유예 뒤, `quit`은 즉시) — 퇴장 공지(`social-chat.md` OQ8)와 같다 |
| 그룹 목록 `(*)` | 관찰자와 무관하게 표시 | 같다(`invisible` 필드). 다른 문구의 `(*)` 미표기(`social-chat.md`)와 달리 원본 `crt_str` 플래그가 고정이라 옮긴다 |
| 이름 맞춤 | `%14s` EUC-KR 바이트 | `padLegacyStart` — 같다. 14바이트를 넘는 이름은 자르지 않는다(원본과 같다) |
| 그룹말 길이 | 255바이트 절단 | `CHAT_TEXT_MAX` 초과는 클라이언트 로컬 거부(채팅 선례) |
| 가림 조사 | `누군가이`·`누군가은`·`누군가을` | 같다(원문 고정 조사, 교환 D4 선례) |
| 줄바꿈·색 | `\n`·MAGENTA | 줄 단위 이벤트 문구, 색 없음 |

### 3.12 테스트 계획

**원본 줄 번호 대조 표**(`group/followRules.test.ts`·핸들러 테스트, `it.each`, 행 이름에 `// command4.c:<줄>`):

| 행 | 원본 | 입력·상태 | 기대 |
|---|---|---|---|
| F2 | c4:647 | 숨은 사람이 없는 이름 지목 | `not-here`, 은신 해제 1회 |
| F3 | c4:648-650 | `나` / 자기 이름 / 서수 2 | 자기 자신 / 자기 자신 / 두 번째 일치 |
| F4 | c4:652-655 | 방에 없음, 몬스터 이름만 있음, 투명 + PDINVI 없음 | `followNotHere` |
| F5 | c4:657-660 | `나`, 대장 없음 | `followSelf` |
| F6 | c4:662-666 | 대상이 나를 따름, 남·여·미설정 | `이미 그는…`/`이미 그녀는…`/`이미 그녀는…` |
| F7·F8 | c4:668-692 | 대장 있음 + `나` | `group:followed{previousLeader, leader:null}`, 옛 대장 `followerSwitched` |
| F9·F10 | c4:694-714 | 정상 / 다른 대장에서 갈아탐 / 같은 대장 다시 | 목록 맨 앞, 통지 셋(대장·방) / 문구 둘 / 해제+재등록 |
| L1·L2 | c4:738-764 | 인자 없음, 대장 없음 / 있음 | `loseNotFollowing` / `group:lost{leader}` + `followerQuit`, 은신 유지 |
| L4 | c4:770-776 | 나를 따르지 않는 사람 / 다른 방에 있는 따르는 사람 | `loseNotFollower` / 성공 |
| L7·L8 | c4:799-804 | 정상 | `group:lost{follower}` + `expelled`, 방 통지 0건 |
| R1~R4 | c4:833-866 | 혼자 / 대장 / 따르는 사람 / 그룹원 모두 PDMINV | `groupNone` / 목록(최근 순) / 대장의 목록 / `groupNone` |
| G1~G6 | c10:255-310 | 그룹 없음 / 빈 본문 / 침묵 / 거부 그룹원 + 화자 class 10 이상 | 순서대로 세 거부 / 거부 그룹원 미수신 + `refusing` / 운영진이면 수신 |
| 귀환 3단계 | c1:787-796 | 전투 중 + 그룹 / 광장 + 그룹 / 대장 / 따르는 사람 / PDMINV 따르는 사람만 | 전투 문구 / 광장 문구 / `inGroup` ×3 |
| 접속 종료 | player.c:283-311 | 대장 종료 / 따르는 사람 종료 / PDMINV 종료 / `shutdown` | `leaderLeft` 각자 / `followerLeft` / 대장 통지 없음 / 통지 0, 관계 정리 |

**경계**: 서수 1·99, 이름 32자, 따르는 사람 0·1·여럿(순서), 3-순환(A→B→C→A)에서 B 이동, 대장 사망 뒤 관계 유지, 재접속(rebind) 관계 유지, evict 정리, 대장 낙상 사망 시 따르는 사람 정지, XCLIMB 부상 정지, 따르는 사람만 게이트 거부(레벨·정원·성별), link-dead 따르는 사람 건너뜀.

**fast-check property**:
- 저장소 불변식(`group/followRegistry.property.test.ts`): 임의 `follow`·`unfollow`·`release` 연산 열 뒤 `leaderOf(f) === l` ⇔ `f ∈ followersOf(l)`(정확히 한 번), 자기 추종 없음, `followersOf`는 마지막 `follow` 시각의 역순, `release(x)` 뒤 x는 어느 쪽에도 없음, 반환 배열을 바꿔도 저장소 불변.
- 이동 연쇄(`ws/followMovement.property.test.ts`, 가짜 inner 핸들러): 임의 추종 그래프(3-순환 포함)·임의 통과/거부 표에 대해 ① 핸들러 호출 횟수 ≤ 출발 방 점유자 수(종료), ② 같은 캐릭터 처리 ≤ 1회, ③ 움직인 집합 = 대장에서 "통과한 사람의 따르는 사람" 관계로 닿는 출발 방 점유자 중 통과한 사람, ④ 대장 이벤트가 어느 따르는 사람 이벤트보다 먼저 송신된다.
- 그룹말 수신자(`group/followRules.property.test.ts`): 수신자 ∪ 거부자 = 그룹(화자 포함, PDMINV 거부 제외)이고 서로소, 화자는 늘 수신자, 운영진 화자면 거부자 0.
- 입력란: 동사가 `따라`·`내보내`·`그룹`·`그룹말`·`=`인 임의 줄은 로컬 거부이거나 `clientCommandSchema`를 통과한다 — `bad_payload` 없음.

**deps·라우터**: `groupDeps.test.ts`(참조 그대로 싣기), `router.group.test.ts`(묶음이 있을 때만 네 명령 등록, 이동 두 명령이 감싸짐), `followGroupWiring.test.ts`(같은 저장소 참조, 통지 순서가 내부 종료 뒤·바깥 퇴장 공지 앞, 내부가 던져도 통지), `recall.group.test.ts`(판정·핸들러·`assembleRecallDeps` 셋째 인자).

**스키마**: `groupCommands.test.ts`·`groupEvents.test.ts`·`groupWire.test.ts` — strict, 여분 키 거부, 이름 길이·서수 범위, `group:lose` 서수 단독 거부, `group:followed` 둘 다 null 거부, 빈 `group:say.text` 허용, notice kind 여덟, `GROUP_TEXT` 원문 대조.

**실소켓 통합**(`ws/followGroupLiveWorld.integration.test.ts`, `buildMongoSocketApp` — 하네스 동결, `tradeLiveWorld.integration.test.ts` 선례): 방 두 개(출구 북)에 A·B·C 접속. ① B `따라 A` → B `group:followed`, A `followStarted`, C `followObserved`. ② A `북` → A가 새 방 `world:room`을 B의 도착 presence보다 먼저 받고, B가 새 방 `world:room`을 받는다. C는 남는다. ③ B `그룹` → 대장 A·그룹원 B 목록. ④ A `안녕 그룹말` → A·B가 `group:said`, C는 받지 않는다. ⑤ A `귀환` → "먼저 그룹에서 나오세요.". ⑥ A 연결을 `끝`으로 닫으면 B가 `leaderLeft`를 퇴장 공지보다 먼저 받고, B `그룹` → `groupNone`.

**입력란·표시**: `interpretGroupCommand.test.ts`(동사 넷 × 인자 0·1·2개, 서수 범위 밖, `나`, 빈 그룹말, 상한 초과), `describeGroupEvent.test.ts`(모든 kind·갈래 문구가 `GROUP_TEXT`와 같음, 14바이트 맞춤·`(*)`·`누군가`), `streamChannel.test.ts` 행(위 예외).

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| D1 상태 모델 | 추종 관계는 라이브 전용 `FollowRegistry`(캐릭터 id → 대장 id, 대장 id → 최근 순 목록) 하나에 둔다. 캐릭터 문서·`LiveCharacter`·DB에 넣지 않는다 | 원본이 저장하지 않는다(`files1.c:448·452`). 엔트리는 상태마다 새 객체로 교체되어 필드를 실으면 모든 교체 지점이 옮겨야 한다. 전투상태·읽기 대기 저장소 선례이고 되돌림에 DB 절차가 없다 |
| D2 저장소 소유·수명 | `withFollowGroups`가 1회 만들어 묶음 선택 필드 `followRegistry`로 내보내고, 명령·이동·귀환·세션 종료가 같은 참조를 쓴다. 저장소가 없으면 네 명령 미등록·이동 래핑 없음·귀환 게이트 없음 | liveWorldWiring 불변식 #3. 저장소가 없으면 그룹이 생길 수 없어 게이트를 빼도 원본과 같다(항상 거짓인 술어가 아니라 상태 부재다) |
| D3 순환 | 직접 2-순환만 판정(F6)으로 막고 3-순환은 허용한다. 이동은 "출발 방에 남은 사람만" + 처리 표시 집합으로 끝난다 | 원본과 같다. 3-순환을 막으면 원본에서 되던 `따라`가 거부된다. 종료는 property ①②로 고정한다 |
| D4 따르는 사람 이동 | 대장의 `world:move`·`world:go`가 `world:room`을 내고 방이 바뀌었을 때만, 출발 방에 남고 라이브 연결이 있는 따르는 사람마다 최근 순으로 같은 명령(id 제외)을 그 사람의 행위로 재귀 실행하고 결과를 그 사람에게 보낸다. 대장 응답을 먼저 push하고 핸들러는 `undefined`를 반환한다. 실패는 그 사람만 거부를 받고 관계는 남는다 | 원본 `move(cp->crt, cmnd)`·`go(cp->crt, cmnd)` — 따르는 사람이 모든 게이트·낙상·은신 굴림을 다시 탄다. 대장 응답을 먼저 보내지 않으면 따르는 사람의 도착 presence가 대장의 새 방 화면보다 먼저 와서 옛 방에 붙는다. 낙상 사망은 부활 방으로 옮겨지지만 `undefined`를 반환하므로 따르는 사람이 따라가지 않는다(원본도 `die` 뒤 `move`가 끝난다) |
| D5 이동 래퍼 위치 | 새 `ws/followMovement.ts`, 라우터가 묶음 `group`이 있을 때 두 핸들러를 감싼다. `move.ts`·`go.ts`·`tryMove.ts`는 동결 | 이동 판정은 이미 원본 순서로 검증돼 있다. 추종은 "같은 명령을 다른 행위자로 다시 실행"이라 핸들러 바깥이 맞다 |
| D6 link-dead | 유예 중인 따르는 사람은 데려가지 않고 관계는 남긴다. 정리는 세션 종료에서 한다 | 원본에는 유예가 없어 끊긴 사람이 따라 움직이는 일이 없다. 이야기 후보도 live 연결만 본다(OQ2 선례) |
| D7 세션 종료·사망·순간이동 | 세션 종료(모든 사유)에서 양방향 정리, `shutdown`을 뺀 사유는 `player.c` 문구 두 종을 보낸다. 래퍼는 퇴장 공지 래퍼 안쪽이다. 사망·귀환·순간이동 계열은 관계를 건드리지 않는다 | 원본 `uninit_ply` 순서(추종 정리 → 퇴장 공지). 원본 `die`는 플레이어 관계를 정리하지 않는다. `shutdown`은 모든 소켓을 닫는 중이다(퇴장 공지 선례) |
| D8 판정 순서·문구 | F1~F10·L1~L7·R1~R4·G1~G6 원문 그대로. 원문 띄어쓰기 차이(`따라 다니지`/`따라다니지`, `속해 있지`/`속해있지`)를 그대로 둔다. 가림 조사는 원문 고정 조사(`누군가이`). L8 방 통지는 보내지 않는다 | 완료 기준이 원본이다. L8은 원본 결함이지만 실제 결과가 "통지 없음"이라 그대로 옮기면 동작이 같다 |
| D9 그룹말 듣기 거부 | `noTells` 그룹원·대장(화자 class < CARETAKER, 그 사람 PDMINV 아님, 화자 본인 아님)에게는 보내지 않고 화자에게 `refusing` 통지를 보낸다. PDMINV뿐인 그룹은 전달 전에 거부한다 | 원본은 중괄호 결함으로 듣기 거부를 무시한 채 전달하고 거부 문구까지 낸다 — 들여쓰기·문구로 보아 의도는 "거부면 전달하지 않음"이다. 이야기(`tell`)가 같은 `noTells`를 존중하므로 그룹말만 뚫리면 듣기 거부 설정이 무의미해진다. 오라클 결함 비재현 선례(`combat.md` cp 미초기화) |
| D10 그룹말 범위 | 수신자는 대장 + 대장의 목록(화자 포함)이고 방·연결과 무관하다. 듣기거부 목록(`ignore`)은 보지 않는다. 은신을 풀지 않는다. 도청은 옮기지 않는다 | 원본 G1·G4·G6. 원본 `gtalk`은 `PIGNOR`만 읽는다 |
| D11 그룹 목록 | 대장 줄 + PDMINV가 아닌 그룹원 최근 순, 체력·도력은 전투상태 우선, 이름은 관찰자와 무관하게 `(*)` 표시, 대장 PDMINV는 DM 미만에게 `누군가`. 서버는 구조 데이터를, 클라이언트가 `%14s`·`%4d`로 그린다 | 원본 `crt_str(…, 0, INV)`. 세션 중 hp·mp 기준은 전투상태다(귀환 D6 선례). 문구 조립은 클라이언트가 하는 와이어 관례 |
| D12 와이어 | 명령 `group:follow{target, ordinal?}`·`group:lose{target?, ordinal?}`·`group:list`·`group:say{text}`, 이벤트 `group:followed`·`group:lost`·`group:members`·`group:said`·`group:notice{notice: kind 여덟}` | 본인 결과·통지 분리는 교환·몬스터 상점 선례, 통지 하나에 kind union은 `chat:notice` 선례(`events.ts`가 783줄이라 variant 수를 줄인다). `chat:said`에 채널을 더하지 않는다 — 방·전역 채널 포트(`CHANNEL_METADATA`)는 그룹 수신자 집합을 표현하지 못한다 |
| D13 프로토콜 번호 | 70 → 71. 병합 직전 develop + 1, 앞서면 다시 매긴다. `version.ts` 이력 문단, `transport-protocol.md` 상단 새 "직전 bump" 행(기존 행 맨 앞 단어를 "그 전 bump"로, 아래 이력 보존), `version.test.ts` 이름·단언 2줄, `index.test.ts` 1줄 | 판별 union variant 아홉이 구버전 거부를 만든다. 병행 `vote-booth-ballot`·`monster-keyword-talk`도 71이라 나중 병합 쪽이 재번호한다(#383·#385·#390·#395 규칙) |
| D14 입력란 | `HANDLERS` `follow`·`lose`·`group` 세 행, `gtalk`는 진입점 handler 분기 1줄(원문 본문). 로컬 거부는 `따라` 인자 없음·서수 범위 밖, `내보내` 서수 범위 밖, 그룹말 상한 초과만. 빈 그룹말도 보낸다 | 와이어가 받지 못하는 형태만 로컬 거부한다(#264 D6 관례). 원본은 그룹 판정(G1)이 빈 본문(G2)보다 먼저라 빈 본문을 서버로 보내야 순서가 같다(메모 빈 본문 송신 선례) |
| D15 채널 | 채널 표시 필터에 `group`(라벨 `그룹말`)을 `tell` 뒤에 더한다. `group:said`만 이 채널, 나머지 `game` | 사람이 보낸 채팅이다(채널 분류 원칙). `tell`에 넣으면 이야기를 끌 때 그룹말도 사라진다. 원본도 그룹말을 별도 색(MAGENTA)으로 구분했다 |
| D16 귀환 게이트 | `judgeRecall` 3단계 `inGroup`(대장이 있거나 따르는 사람이 있음, PDMINV 포함), 문구는 `RECALL_MESSAGES.inGroup`. 입력·deps 필드는 선택이라 기존 귀환 테스트를 고치지 않는다 | `movement-rooms.md:256·465`가 남긴 자리. 원본 `command1.c:787-796` 순서 |
| D17 몬스터 | 따라 대상은 방 플레이어만. MDMFOL(`*cfollow`)·`*group`은 DM 명령 트랙, MFOLLO 적대 몬스터 추격은 이동 범위(A4 §5)라 이 토픽 밖 | 원본 `follow`는 `first_ply`만 찾는다. 몬스터가 따르는 유일한 경로는 DM 명령이다 |
| D18 경험치·전리품 | 그룹 분배를 두지 않는다 | 원본에 없다(§1.1.6). 포트 그룹킬 보너스는 기여자 기준이고 추종과 무관하다 |
| D19 공유 파일 자리 | 우편 항목 뒤·게시판 항목 앞(파일별 §3.10) | 같은 #37 묶음이고, 병행 #347 토픽의 예상 자리(사용자정보 근처·표 끝)와 변경되지 않은 줄 둘 이상 떨어진다 |
| D20 기준 문서 | 새 `docs/specs/follow-group.md`(개요·원본 판정 표·저장소·서버 흐름·이동 연쇄·세션 종료·귀환 게이트·와이어·입력란·표시·알려진 차이·범위 밖·유효한 결정·테스트 위치). `command-line-verbs.md` 동사별 매핑 표 4행(교환 행 뒤)·남는 passthrough 표 #37 행에서 네 handler 삭제, `movement-rooms.md` 귀환 2단계 문장·결정 행(:465)·`go` 차이(:413·:486)의 "추종자 미이식"을 링크로, `social-chat-ui.md` 채널 표 1행·개수 문장, `transport-protocol.md` 번호 행, glossary `대장`·`따르는 사람`·`그룹말` 3행 | 교환·사용자정보가 갈래별 기준 문서를 가진 선례 |
| D21 골든 fixture | 두지 않는다 | 새 수식이 없다 — 원본 줄 번호 표·property·실소켓 통합으로 고정한다(교환 D16 선례) |
| D22 Closes | PR 본문에 `Refs #37`(에픽, 토픽 4의 첫 갈래). #37 진행 표의 토픽 4 행을 4a 완료·4b·4c 남음으로 고친다. 새 후속 이슈는 리뷰 결과로만 만든다 | 에픽은 패거리·결혼이 남아 닫지 않는다 |

## 5. Non-goals

- 패거리(가입·탈퇴·추방·패거리말·누구·명부·공지·가입허가·선전포고, 두목 운영 CLI) → 토픽 4b.
- 결혼·이혼·초대·사랑말 → 토픽 4c.
- DM 명령 `*cfollow`(`dm_follow`)·`*group`(`dm_group`), DM 순간이동 그룹 게이트(`dm1.c:42-50`) → DM 명령 트랙.
- 몬스터 추종(MDMFOL)과 그 사망 정리(`creature.c:342-359`), 적대 몬스터 추격(MFOLLO, `command2.c:586-623`), 함정(`check_traps`).
- 그룹 경험치·전리품 분배(원본에 없다), 도망·순간이동·귀환으로 따르는 사람 데려가기(원본에 없다).
- 추종 관계 저장·재접속 복원(원본이 저장하지 않는다).
- 운영자 도청(`broadcast_eaves`), 그룹 패널·행동 막대 버튼 등 새 화면, 색.
- 캐릭터 스키마·`persistence.md`·`save-policy.md` 변경.

## 6. Open Questions

모두 결정으로 닫았다.

| # | 질문 | 결정 | 근거 |
|---|---|---|---|
| Q1 | 추종 관계를 저장할지 | 저장하지 않는다(D1) | 원본이 읽을 때 0으로 초기화하고 저장 필드가 없다. 라이브 전용이면 되돌림에 DB 절차가 없다 |
| Q2 | 따르는 사람이 대장 이동을 못 따라갈 때 | 그 사람만 거부 문구를 받고 관계는 유지(D4) | 원본 `move(cp->crt, cmnd)`가 그 사람 fd에 거부를 찍고 끝난다 |
| Q3 | 3-순환을 막을지 | 막지 않는다(D3) | 원본은 직접 2-순환만 막는다. 이동은 출발 방 조건과 처리 표시로 반드시 끝난다 |
| Q4 | 그룹말 중괄호 결함을 재현할지 | 재현하지 않고 듣기 거부를 존중(D9) | 결함 재현은 사용자 설정(`이야기 듣기 거부`)을 무력화한다. 의도는 들여쓰기와 문구로 분명하다 |
| Q5 | 내보내(인자) 방 통지 결함 | 통지 없음(D8) | 원본 실제 결과와 같다 |
| Q6 | 그룹말을 `chat:said` 채널로 둘지 새 이벤트로 둘지 | 새 `group:said`(D12) | 채널 포트가 그룹 수신자 집합을 표현하지 못하고, `chat:said` 채널 열거를 넓히면 방·전역 채널 메타데이터까지 바뀐다 |
| Q7 | 그룹말 채널 표시 | 새 채널 `그룹말`(D15) | 이야기와 묶으면 한쪽만 끌 수 없다 |
| Q8 | link-dead 따르는 사람 | 데려가지 않음, 관계 유지(D6) | 원본에는 끊긴 사람이 움직이는 일이 없다 |
| Q9 | 대장 사망·순간이동 | 관계 유지(D7) | 원본 `die`가 정리하지 않고 순간이동 계열은 추종을 보지 않는다 |
| Q10 | 그룹 경험치 분배가 있는가 | 없다(D18) | `creature.c:274-301`은 적 목록 기여자만 본다 |
| Q11 | 범위가 한 PR에 맞는가 | 맞다. 분할선은 G3(그룹 목록·그룹말) 하나(§1.3) | 나머지는 부분 병합이 동작을 깨는 의존 사슬이다 |
| Q12 | 병행 토픽과 번호·파일 충돌 | 나중 병합 쪽 재번호, 삽입 자리 분리(D13·D19, §3.10) | 지난 토픽들의 재번호 규칙 |

## 7. Related Documents

- `docs/specs/movement-rooms.md` — `tryMove`·이동·`가`·귀환(그룹 게이트 자리 :256·:465, 추종자 미이식 :413·:486)
- `docs/specs/social-chat.md`·`docs/specs/freechat-permission-seam.md` — 이야기·듣기 거부(`noTells`)·가림 규칙·`chat:notice` kind union 선례·퇴장 공지 시점(OQ8)
- `docs/specs/social-chat-ui.md` — 채널 표시 필터
- `docs/specs/session-lifecycle.md` — 세션 종료 사유·rebind·evict
- `docs/specs/item-trade.md`·`docs/specs/user-finger.md` — 원본 판정 표·와이어·공유 파일 자리 형식 선례
- `docs/specs/combat.md` — 몬스터 경험치 분배(그룹킬 = 기여자 2명 이상, cp 미초기화 비재현 :789)
- `docs/specs/transport-protocol.md` — `PROTOCOL_VERSION` 이력
- `docs/specs/command-line-verbs.md` — 동사별 매핑·남는 passthrough 표
- `docs/glossary.md` — 투명·은신 용어
- 이전 토픽 스펙: `git show 90114e26^:docs/topics/item-trade-command/spec.md`
- 원본: `legacy/muhan/src/command4.c:626-716`(`follow`)·`:728-805`(`lose`)·`:817-872`(`group`), `command10.c:244-318`(`gtalk`), `command1.c:670-685`(`cut_command`)·`:766-818`(귀환, 그룹 게이트 `:787-796`), `command2.c:564-626`(이동·따르는 사람·추격·함정), `command6.c:305-354`(`go`), `command7.c:19-`(도망), `player.c:271-330`(`uninit_ply`), `creature.c:29-60`(`find_crt`)·`:262-520`(`die`), `dm1.c:42-50`, `dm4.c:417-470`, `dm6.c:72-150`, `files1.c:448·452`, `files3.c:205·208`, `global.c:279-282·328-330`, `io.c:604-660·1027-1043`, `misc.c:128-146`, `mstruct.h:207-208`, `mtype.h:347·355·357·380·413·420·457`
- 이슈: #37(2026-12-22 결정 코멘트), #206, #347(병행 `vote-booth-ballot`·`monster-keyword-talk`), #332·#325(DM 투명 노출 정책)
