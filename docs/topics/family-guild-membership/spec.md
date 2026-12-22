# 패거리 명부·가입 — 가입·허가·탈퇴·추방·패거리누구·패거리원·모든패거리 Spec

**Status**: Draft
**Date**: 2026-12-22
**Author**: @mario
**Issue**: #37 (partial)

> **Scope**: 에픽 #37 토픽 4b(패거리)의 첫 갈래 `family-guild-membership`. 2026-12-22 Open Q 5 결정 코멘트대로 패거리를 MongoDB 문서로 두고 창설·두목 지정·해체를 서버 패키지 운영 CLI `ops:family`로 한다(게임 안 창설 명령 없음, 원본 시험 데이터 사악파·타이는 시드하지 않음, 두목 판정은 원본처럼 이름 대조). 원본 명령 일곱 — 패거리가입(`family`)·가입허가(`boss_family`)·패거리탈퇴(`out_family`)·패거리추방(`fm_out`)·패거리누구(`family_who`)·패거리원(`family_member`)·모든패거리(`list_family`)(`command11.c:474-865`, `command12.c:151-336`) — 와 접속 때 해체·두목 판정(`player.c:69-82`), 누구 목록 패거리 열(`command5.c:470-478`)을 다룬다. 패거리말·패거리공지·접속 공지(4b-2 `family-guild-talk-news`), 선전포고와 전쟁 효과(4b-3 `family-war`), 결혼(4c)은 다루지 않는다.

## 1. Overview

### 1.1 Background

원본은 패거리를 두 종류 파일로 관리했다. 포트에는 데이터·명령이 모두 없고, 이미 이식된 소비처(패거리 방 게이트·패거리 귀환·PvP 게이트의 `check_war` seam·누구 목록 패거리 열)는 캐릭터 문서의 `family: { id }`(PFAMIL 거울)를 읽지만 이 값을 켜는 경로가 없다(`personalityFlags.ts` `setFamily` JSDoc).

#### 1.1.1 원본 자료 구조

| 항목 | 원본 | 비고 |
|---|---|---|
| 패거리 표 | `player/family/family_list` — 줄마다 `번호 이름 두목이름 가입보조금`(`%d %s %s %d`), 번호 `16` 줄이 끝 표시. 가입보조금 실제 금액은 ×10000 | `load_family`(`command11.c:474-492`). 최대 16(`MAXFAMILY`, `mtype.h:156`), 이름 15바이트 배열(`global.c:74-76`, 공백 불가 — `%s`) |
| 해체 | 두목 칸이 `*해체*` | 접속 때 소속·신청을 지운다(`player.c:73-77`) |
| 명부 | `player/family/family_member_N` — 줄마다 `직업번호 이름`, 직업 `0` 줄이 끝 | `edit_member`(`command12.c:234-299`): 1 가입(끝에 붙임), 2 탈퇴·추방·자살(지움), 3 직업 변경(갱신). 가입 순서가 명부 순서다 |
| 캐릭터 소속 | `daily[DL_EXPND].max` = 패거리 번호(`mtype.h:154`) + 플래그 PFAMIL(55 가입자)·PRDFML(56 가입 대기자)·PFMBOS(57 두목)·PFRTUN(58 패거리귀환) | PRDFML이면 번호는 "신청한 패거리"다. 둘은 동시에 켜지지 않는다 |
| 기준 월드 | 방 3300~3315 `RFAMIL`(37), 이름 "사악파 회의실"(3300, special 0)·"낭인 회의실"(3301, special 1)… "회용사의 회의실"(3315). `RONFML`(38) 방은 없다. 게시판 type 101~115 = `family1`~`family15`(`board.c:39-53`) | 패거리 번호 1~15가 귀환 방 `3300+번호`·게시판 type `100+번호`와 맞물린다 |
| 빌드 | `CHECKFAMILY`가 정의되지 않았다(`Makefile`·헤더 어디에도 없음) | 표는 부팅 때 한 번(`main.c:73`)만 읽고(모든패거리만 매번 다시 읽는다, `command11.c:855`), PFMBOS는 접속 때만 정한다(`player.c:79-82`) |

#### 1.1.2 패거리가입 `family`·`add_family`(command11.c:494-583)

대화형 3단계다(PREADI).

| # | 줄 | 판정·동작 | 문구 |
|---|---|---|---|
| J1 | :505-509 | PFAMIL | 당신은 이미 패거리에 가입이 되어있습니다. |
| J2 | :511-515 | PRDFML | 당신은 이미 가입신청을 해두고 있습니다. |
| J3 | :536-544 | 목록(번호 1부터, 해체 포함)과 질문 | 머리 `다음과 같은 패거리가 있습니다.` / `%-20s  %-20s`(`패거리이름`·`두목 이름`) / 행 `%-20s  %-20s` / `당신은 어떤 패거리에 가입을 원하십니까? ` / `패거리의 이름을 입력해 주십시요.  ` |
| J4 | :546-551 | 이름 완전 일치, 두목 칸 `*해체*` | 해체된 패거리입니다. |
| J5 | :552-557 | 두목이 접속 중이 아님(`find_who`, 가시성 안 봄) | 패거리의 두목인 %s님이 현재 이용중이 아닙니다. |
| J6 | :559-561 | 번호를 미리 적고 확인 질문 | %s에 가입을 하시겠습니까? (예/아니오) |
| J7 | :563-566 | 일치하는 이름 없음 | 잘못된 선택입니다. |
| J8 | :568-573 | 답이 `예`가 아님 — 번호를 0으로 | 가입 신청을 취소합니다. |
| J9 | :575-580 | 두목에게 알리고 PRDFML을 켠다 | 두목 `>>> %s님이 당신의 패거리에 가입하기를 원합니다.`, 본인 `가입 신청을 하였습니다. ` / `패거리 두목의 허가를 기다리십시요.` |

J9는 두목을 다시 찾고 null 검사 없이 `crt_ptr->fd`를 쓴다(`:575-576`). J6과 J9 사이에 두목이 나가면 서버가 죽는다.

#### 1.1.3 가입허가 `boss_family`(command11.c:585-648)

| # | 줄 | 판정·동작 | 문구 |
|---|---|---|---|
| A1 | :602-605 | PFMBOS 아님 | 패거리의 두목만이 가능합니다. |
| A2 | :606-609 | 인자 없음 | 누구의 가입을 허가 하시겠습니까? |
| A3 | :614-619 | 대상 없음·DM 투명·본인 실명·감지 없이 투명 | 현재 이용중이 아닙니다. |
| A4 | :621-626 | 대상이 PRDFML이 아니거나 신청 번호가 다르거나 이미 PFAMIL | 당신의 패거리에 가입신청을 한 사람이 아닙니다. |
| A5 | :628-633 | 두목 소지금 < 가입보조금 | 당신의 자금사정으로는 패거리원을 받을수 없습니다. |
| A6 | :635-647 | PRDFML→PFAMIL, 명부 끝에 붙임, **두목 소지금에서 대상에게 가입보조금을 옮긴다** | 두목 `%s님의 패거리 가입을 허가하였습니다.` / `%s님에게 가입축하금을 지급하였습니다.`, 전체(`broadcast_all`) `### %s님이 %s에 가입을 하였습니다.`, 대상 `당신은 당신의 패거리로부터 가입축하금을 받았습니다.` / `당신은 이제 %ld냥을 갖고 있습니다.` |

#### 1.1.4 패거리탈퇴 `out_family`·`exit_family`(command11.c:650-727)

| # | 줄 | 판정·동작 | 문구 |
|---|---|---|---|
| L1 | :680-684 | PFMBOS | 패거리의 두목은 탈퇴를 할수 없습니다. |
| L2 | :685-691 | PRDFML — 신청 취소(확인 없음) | 패거리 가입신청을 취소합니다. |
| L3 | :692-696 | 소속 없음 | 당신은 어떤 패거리에도 가입이 되어 있지 않습니다. |
| L4 | :699-701 | 확인 질문 | 당신은 지금 현재의 패거리를 탈퇴하실 생각입니까? (예/아니오) |
| L5 | :703-707 | 답이 `예`가 아님 | 패거리를 탈퇴하지 않았습니다. |
| L6 | :709-714 | 소지금 < 가입보조금×2(탈퇴비) | 당신이 가진 돈으로는 패거리탈퇴비를 낼수 없습니다. / 패거리를 탈퇴하지 않았습니다. |
| L7 | :715-724 | 탈퇴비를 **없앤다**(누구에게도 가지 않음), 명부에서 지움, PFAMIL·번호 해제 | 본인 `당신은 패거리에서 탈퇴를 하였습니다.` / `당신은 이제 %ld냥을 갖고 있습니다.`, 전체 `### %s님이 %s에서 탈퇴를 하였습니다.` |

#### 1.1.5 패거리추방 `fm_out`(command12.c:151-232)

| # | 줄 | 판정·동작 | 문구 |
|---|---|---|---|
| X1 | :169-172 | PFMBOS 아님 | 패거리의 두목만이 사용가능한 명령입니다. |
| X2 | :173-176 | 인자 없음 | 누구를 패거리에서 쫓아내시려고요? |
| X3 | :177-182 | 첫 글자 대문자화 뒤 접속자에서 찾고, 자기 자신이면 | 자기 자신을 추방하려고요? |
| X4 | :183-192 | 접속 중이 아니면 플레이어 파일을 읽는다. 없으면 | 그런 사용자는 없습니다. |
| X5 | :193-211 | (오프라인) 같은 패거리 PFAMIL이면 해제·명부 삭제·저장, 아니면 | `%s님을 패거리에서 추방하였습니다.` / `그 사람은 당신의 패거리원이 아닙니다.` |
| X6 | :215-231 | (접속 중, 투명이어도 찾는다) 같은 패거리 PFAMIL이면 해제 | 두목 `%s님을 패거리에서 추방하였습니다.`, 대상 `당신은 패거리에서 추방되었습니다.` / 아니면 `그 사람은 당신의 패거리원이 아닙니다.` |

신청자(PRDFML)는 추방할 수 없다(X5·X6이 PFAMIL만 본다). 전체 방송이 없다.

#### 1.1.6 패거리누구 `family_who`(command11.c:773-845)·패거리원 `family_member`(command12.c:301-336)·모든패거리 `list_family`(command11.c:847-865)

| # | 줄 | 판정·동작 | 문구·형식 |
|---|---|---|---|
| W1 | :788-791 | 본인 실명(인자 유무와 무관, 맨 먼저) | 당신은 눈이 멀어 있습니다! |
| W2 | :793-811 | 인자가 정확히 하나: A3과 같은 가시성으로 찾음 → 없음 `현재 이용중이 아닙니다.` → 소속·신청 없음 `%s님은 어떤 패거리에도 소속되어 있지 않습니다.` → 신청 중 `%s님은 [%s] 패거리에 가입을 신청중입니다.` → `%s님은 [%s] 패거리에 속해있습니다.` | |
| W3 | :813-816 | (인자 0개 또는 2개 이상) 본인 소속·신청 없음 | 당신은 어떤 패거리에도 소속되어 있지 않습니다. |
| W4 | :818-824 | 머리 | `당신은 [%s] 패거리에 가입을 신청중입니다.` 또는 `당신은 [%s] 패거리에 소속되어 있습니다.` + 빈 줄 |
| W5 | :826-843 | 접속자(끊긴 사람 제외, 투명·DM 투명 포함, 본인 포함) 가운데 같은 번호 — 가입자 `   %-14s`, 신청자 `(-)%-14s`, 세 명마다 줄바꿈 | 끝 `총 %d명의 패거리원들이 이용중입니다.` |
| M1 | c12:311-314 | PFAMIL 아님(신청자 포함) | 당신은 패거리에 가입되어 있지 않습니다. |
| M2 | c12:315-335 | 명부 파일 전체(오프라인 포함, 가입 순서) — 머리 `당신은 [%s] 패거리에 가입되어 있습니다.`, 행 `[%-4.4s]  %-15s  `(직업 표시 4바이트·이름), 세 명마다 줄바꿈 | 끝 `총 %d명의 사람들이 가입되어 있습니다.` |
| F1 | :847-865 | 자격 검사 없음. 번호 1부터 전부(해체 포함, 두목 칸 `*해체*`) | `다음과 같은 패거리가 있습니다.` / `%-14s %-14s `(`패거리이름`·`두목이름`) / `-`×44 / 행 `%-14s %-14s ` / 빈 줄 + `총 %d 개의 패거리가 활동중에 있습니다.`(해체 포함 개수) |
| WH | command5.c:470-478 | 누구 목록 패거리 열: PFAMIL이면 `[%-4.4s] `(패거리 이름 앞 4바이트), 아니면 `[중립] ` | |

#### 1.1.7 포트 현황 (develop ec56fbbe)

| 항목 | 위치 | 상태 |
|---|---|---|
| 소속 거울 `family: { id ≥ 1 } \| null`(PFAMIL 합성) | `shared/schema/character.ts:199-203`, `character/personalityFlags.ts` `setFamily` | 있음, 켜는 경로 없음 |
| 패거리귀환 `familyRecall`(PFRTUN) | `ws/handlers/options.ts`, `world/recall.ts`(3300 + 번호) | 있음 |
| 패거리 방 게이트 RFAMIL 18·RONFML 19 | `world/moveGates.ts:361-385` | 있음 |
| PvP `checkWar(a, b, atWar = 0)` | `combat/pvp.ts:101` | 있음(4b-3이 `atWar`를 주입) |
| 누구 목록 패거리 열 | `info:result` who `familyId`(`infoEvents.ts:170`), 클라이언트 `[3   ]`/`[중립]`(`describeWhoEvent.ts:47-48`) — info-commands.md W5 "이름 카탈로그는 패거리 토픽이 채운다" | 번호만 |
| 입력란 동사 | `client/commandLine/oracleVerbTable.ts:259-268` | 동사 행만 있고 handler 없음(passthrough) |
| 운영 CLI | PR #400 병합으로 `packages/server/src/ops/opsEnv.ts`(`parseOpsEnv`)·`voteAgendaCli.ts`(`EXIT_FAILURE` :30, `dbErrorLine` :58)·`voteAgendaMain.ts`, `package.json:13` `ops:vote` | 재사용(§3.8) |

### 1.2 Purpose

운영자가 `ops:family`로 패거리를 만들고 두목을 정하면, 플레이어가 입력란 일곱 동사로 원본 판정 순서·문구대로 가입 신청·허가·탈퇴·추방·명부 조회를 하고, 가입이 이미 이식된 패거리 방·패거리 귀환·누구 목록에 반영된다.

### 1.3 Mergeable Unit Check

#### 토픽 4 갈래 상태

| 갈래 | 범위 | 상태 |
|---|---|---|
| 4a follow-group-commands | 따라·내보내·그룹·그룹말 | 완료 — PR #402 (PROTOCOL 72) |
| **4b-1 family-guild-membership(이 스펙)** | 데이터·운영 CLI·접속 정리, 가입·허가·탈퇴·추방·패거리누구·패거리원·모든패거리, 누구 목록 이름 | 이 스펙 |
| 4b-2 family-guild-talk-news | 패거리말·`]`, 패거리공지, 접속 공지(`player.c:234-241`) | 후속. 이 갈래의 소속 거울·소속 문서·`familyRegistration`·묶음 배열·composer `family` 갈래 위에 얹는다 |
| 4b-3 family-war | 선전포고, 전쟁 중 PvP 동의 생략·장비 낙하 면제·두목 사망 패전·누구 목록 끝 줄 | 후속. 전투 규칙을 바꿔 되돌림·회귀 검증을 따로 한다. 이 갈래의 표 캐시(§3.3)를 두목 사망 판정에 쓴다 |
| 4c 결혼 | 결혼·이혼·초대·사랑말 | 후속(#400 누적 접속 시간 필드 병합됨) |

#### 목표와 결합 근거

목표는 G1(데이터·운영 CLI), G2(접속·명령 때 소속 정리와 두목 판정), G3(가입·허가·탈퇴·추방), G4(패거리누구·패거리원·모든패거리·누구 목록 이름), G5(입력란·표시)다.

- G1 없이 나머지는 읽을 패거리가 없다. G3 없이 G1은 운영자만 쓰는 빈 표다. G4 없이는 G3의 결과를 확인할 수단이 없다(원본도 패거리누구·패거리원이 유일한 확인 수단). G2 없이 G3은 해체·두목 교체·오프라인 추방을 반영하지 못한다. G5 없이 G3·G4는 입력란에서 닿을 수 없다. 부분 병합이 동작을 깨는 의존 사슬이다.
- 리뷰가 크기를 문제 삼으면 G4의 누구 목록 이름(`info:result` 필드)만 뗄 수 있다. 다른 분할선은 위 사슬을 끊는다.

| 기준 | 판정 |
|---|---|
| 독립 배포 | 된다. 새 컬렉션 둘·명령 9·이벤트 4, `chat:notice` kind 2, 누구 목록 필드 1. 캐릭터 스키마는 바꾸지 않는다(D2). 구버전 클라이언트는 `PROTOCOL_VERSION` 불일치로 핸드셰이크에서 막힌다 |
| 독립 되돌림 | 된다. 되돌리면 컬렉션이 남지만 읽는 코드가 없다. 캐릭터 `family` 거울은 기존 소비처가 그대로 읽으므로 가입자는 패거리 방 출입·패거리 귀환이 남는다 — PR 본문 되돌림 안내에 "되돌린 뒤 `characters`의 `family`를 `null`로 일괄 설정" 한 줄을 적는다 |
| 다른 PR과 독립 | 된다. 병행 `monster-talk-cast`(#401)와는 프로토콜 번호(둘 다 74 가능)·`events.ts` 줄 예산·공유 등록 파일 삽입 줄만 겹친다(§3.10) |

## 2. Goals

- **G1** 패거리 문서 `families`와 소속 문서 `familyMembers`(§3.2)를 두고, 운영 CLI `ops:family`(`list`·`show`·`create`·`boss`·`subsidy`·`dissolve`, 파괴적 명령은 `--yes` 없으면 미리 보기)로 창설·두목 지정·가입보조금·해체를 한다. 번호는 1~15다.
- **G2** 접속 때와 모든 패거리 명령 때 소속 정리(`reconcileFamily`, §3.4)로 캐릭터 거울 `family`를 소속 문서에 맞추고(해체·추방된 소속 해제, 운영자가 넣은 두목 소속 반영) 두목을 이름 대조로 판정한다.
- **G3** 패거리가입 J1~J9, 가입허가 A1~A6, 패거리탈퇴 L1~L7, 패거리추방 X1~X6을 원본 순서·문구로 재현한다. 가입보조금은 두목이 대상에게 주고 탈퇴비(보조금×2)는 사라진다. 가입·탈퇴는 전 서버 공지(잡담듣기 거부 무시)로 알린다.
- **G4** 패거리누구 W1~W5, 패거리원 M1~M2(오프라인 포함, 가입 순서, 현재 직업), 모든패거리 F1을 원본 형식으로 재현한다. 누구 목록 패거리 열은 번호 대신 패거리 이름 앞 4바이트를 보인다(WH, info-commands W5 해소).
- **G5** 입력란 일곱 동사(`패거리가입`·`가입허가`·`패거리탈퇴`·`패거리추방`·`패거리누구`·`패거리원`·`모든패거리`)가 와이어 명령을 보내고, 대화형 단계(가입 이름·확인, 탈퇴 확인)는 composer `family` 갈래가 받는다. 정상 입력란 줄은 `bad_payload`를 만들지 않는다.

## 3. Architecture

### 3.1 구성 요소

| 계층 | 파일(새 파일, 테스트 포함 모두 400줄 미만) | 역할 |
|---|---|---|
| shared | `protocol/familyText.ts` | 원문 문구 표 `FAMILY_TEXT`, 상수 `FAMILY_ID_MIN = 1`·`FAMILY_ID_MAX = 15`·`FAMILY_NAME_MAX_BYTES = 14`·`FAMILY_DISSOLVED_BOSS = '*해체*'`·`FAMILY_SUBSIDY_UNIT = 10_000`·`FAMILY_LEAVE_FEE_MULTIPLIER = 2`·`FAMILY_SUBSIDY_UNITS_MAX = 10_000`, 이름 스키마 `familyNameSchema` |
| shared | `protocol/familyCommands.ts` | 명령 스키마와 묶음 배열 `FAMILY_COMMAND_SCHEMAS` |
| shared | `protocol/familyEvents.ts` | 이벤트 스키마와 묶음 배열 `FAMILY_EVENT_SCHEMAS` |
| server repo | `repo/familyRepository.ts` | 두 컬렉션 경계 스키마, `init`(인덱스)·읽기·조건부 쓰기(§3.2) |
| server domain | `family/familyStore.ts` | `FamilyStore` 계약 = 패거리 저장소 + 캐릭터 이름·직업·존재 조회. `createFamilyStore(families, characters)` |
| server domain | `family/familyDirectory.ts` | 동기 소비처용 패거리 표 캐시(`get(id)`·`list()`) |
| server domain | `family/familyRules.ts` | 순수 판정 `judgeJoinOpen`·`judgeApply`·`judgeApprove`·`judgeLeave`·`judgeExpel`·`judgeFamilyWho`·`judgeRoster` — 문자열 없이 판정 결과만 |
| server domain | `family/familyReconcile.ts` | 순수 `reconcileFamily(character, membership, family) → { mirror, isBoss, dropMembership }` |
| server ws | `ws/familyDeps.ts` | `assembleFamilyDeps` — 저장소·디렉터리·라이브 레지스트리·송신기·dirty 마킹·패거리 레인(`createBankLane` 재사용, 키 = 패거리 번호 문자열) |
| server ws | `ws/familyRegistration.ts` | `registerFamilyHandlers(registry, deps)` — 라우터는 이 한 줄만 부른다(후속 갈래도 여기에 행을 더한다) |
| server ws | `ws/handlers/familyJoin.ts`·`familyLeave.ts`·`familyInfo.ts` | 가입·신청·허가 / 탈퇴·추방 / 누구·명부·모든패거리 |
| server ws | `ws/familyEntryWiring.ts` | `withFamilyEntry(wiring)` — 접속 정리 |
| server ops | `ops/familyCli.ts`·`ops/familyMain.ts`·`ops/opsOutput.ts` | 운영 CLI 본체·진입점, 운영 CLI 공용 출력(§3.8) |
| client | `commandLine/interpretFamilyCommand.ts` | 입력란 해석, `FAMILY_LOCAL_REJECT` |
| client | `commandLine/composerFamily.ts` | composer `family` 갈래 — 가입 이름·확인, 탈퇴 확인 |
| client | `components/describeFamilyEvent.ts` | 표시 문구 |

### 3.2 저장 — `families`·`familyMembers`

```text
families      { _id: int(1..15), name: familyName, bossName: string, subsidyUnits: int(0..10_000),
                dissolved: boolean, createdAt: Date, updatedAt: Date }      // strict 경계 스키마
                인덱스: { name: 1 } unique
familyMembers { _id: string(캐릭터 _id), familyId: int(1..15), status: 'member' | 'applicant',
                since: Date }
                인덱스: { familyId: 1, since: 1 }
```

- **소속의 기준은 `familyMembers`다.** 캐릭터 문서의 `family: { id }`는 PFAMIL을 동기로 읽는 기존 소비처(PvP 게이트·이동 게이트·귀환·누구 목록)를 위한 **거울**이고, 서버만 라이브 캐릭터에 대해 고친다(D3). 원본도 캐릭터 플래그와 명부 파일을 따로 가졌다.
- `_id` = 캐릭터 id라 한 캐릭터는 많아야 한 패거리에 속하거나 신청한다(PFAMIL·PRDFML 배타와 같다). 신청 대기(PRDFML)는 `status: 'applicant'`이고 캐릭터 문서에는 아무것도 두지 않는다(D2).
- 명부 순서는 `since` 오름차순(원본 명부 파일의 가입 순서). 직업·이름은 명부를 읽을 때 캐릭터 문서에서 가져와 늘 현재 값이다(원본 `edit_member` 3과 같은 결과). 삭제된 캐릭터(`status: 'deleted'`)는 명부·인원에서 뺀다(원본 자살의 `edit_member` 2).
- 조건부 쓰기(모두 `_id`·`familyId`·`status`를 필터에 넣어 경쟁해도 한 번만 성공): `insertApplicant`(없을 때만), `cancelApplication`, `promoteApplicant`(applicant → member), `demoteMember`(member → applicant, 허가 보상 전용 — §3.5), `removeMember`, `restoreMember`(탈퇴 보상 전용).
- 가입보조금 = `subsidyUnits × 10_000`, 탈퇴비 = `subsidyUnits × 20_000`(원본 `family_gold*10000`·`*20000`).
- 해체는 문서를 지우지 않고 `dissolved: true`로 둔다. 모든패거리·가입 목록에서 두목 칸을 `*해체*`로 보이기 위해서다. `bossName`은 운영 기록으로 남긴다.
- 캐릭터 `family.id` 스키마(`min(1)`, 상한 없음)는 바꾸지 않는다. 1~15 범위는 운영 CLI와 `families` 경계 스키마가 지킨다.
- 공지 필드(`news`)는 두지 않는다. 4b-2가 선택 필드로 더한다(D16).

### 3.3 패거리 표 캐시 — `family/familyDirectory.ts`

동기 핸들러(누구 목록의 이름)가 DB를 기다리지 않도록 `families` 전체(많아야 15문서)를 메모리에 둔다.

- 갱신: 부팅 때 1회, 패거리 명령이 `families`를 읽을 때마다 그 결과로, 그리고 60초마다(`setInterval`, 종료 때 정리). 운영 CLI는 다른 프로세스라 서버에 알릴 길이 없으므로 누구 목록의 이름은 많아야 60초 늦다(원본은 재부팅해야 반영됐다, D5).
- 상태를 바꾸는 패거리 명령의 판정은 캐시가 아니라 그 명령의 DB 읽기를 쓴다.
- 캐시에 없는 번호(거울만 남은 경우)는 누구 목록에서 `familyName: null`이다.

### 3.4 소속 정리와 두목 판정 — `family/familyReconcile.ts`

`reconcileFamily(character, membership | null, family | null)`은 순수 함수다.

| 입력 | 결과 거울 `family` | 비고 |
|---|---|---|
| 소속 행 `member`, 패거리 문서 있고 해체 아님 | `{ id: familyId }` | 운영자가 `create`·`boss`로 넣은 두목도 여기서 거울이 켜진다 |
| 소속 행 `member`, 문서 없음 또는 해체 | `null`, `dropMembership` | 원본 `player.c:73-77` |
| 소속 행 `applicant`, 문서 없음 또는 해체 | `null`, `dropMembership` | 원본 PRDFML 해제 |
| 소속 행 `applicant`(정상) 또는 없음 | `null` | |

- **두목** `isBoss` = 결과 거울이 켜져 있고 `family.bossName === character.name`(완전 일치, 원본 `strcmp`). 저장하지 않고 매번 계산한다(D4).
- 호출 시점: (1) 접속 — `withFamilyEntry`가 새 배치(입장 공지와 같은 기준, rebind 제외) 뒤 비동기로 소속 행·문서를 읽어 거울이 바뀌면 라이브 캐릭터를 교체하고 `markCharacterDirty`한다. 읽는 동안 그 배치가 끝났으면 적용하지 않는다(편지 알림의 세대 판정 선례). (2) 모든 패거리 명령 — 핸들러가 레인 안에서 행위자 정리를 먼저 하고 그 결과로 판정한다.
- 거울은 `setFamily`(`personalityFlags.ts`)로만 바꾼다. `familyRecall`은 건드리지 않는다(원본도 PFRTUN을 남긴다, 기존 D7).
- 정리가 소속 행을 새로 만들지는 않는다. 두목 소속 행은 운영 CLI가 넣는다.

### 3.5 서버 흐름

공통: `resolveLiveScope` → 패거리 레인(키 = 대상 패거리 번호, 아직 모르면 `'0'`) → 행위자 정리(§3.4) → 판정 → 조건부 DB 쓰기 → **같은 동기 구간에서** 라이브 재조회·재판정·적용. 거부는 원문 문구의 `error{rule_rejected}` 1건이고 `id`를 반향한다. 레인이 차면 `error{busy}`(은행 선례). 은신을 풀지 않는다(원본에 없다).

| 명령 | 흐름 |
|---|---|
| `family:joinOpen` | 정리 → J1(거울 있음)·J2(신청 행 있음) → 전체 문서 목록과 두목 접속 여부로 `family:composing{step:'join', families}` |
| `family:apply{name}` | 정리 → J1·J2 → 이름 완전 일치 문서 없음 J7 → 해체 J4 → 두목 접속자 없음 J5(`findWhoTarget`, 가시성 안 봄) → `insertApplicant`(실패 = J2) → 두목에게 `family:notice{applicationReceived}`, 본인 `family:result{applied}` |
| `family:approve{target}` | 정리 → 두목 아님 A1 → 빈 대상 A2 → `findWhoTarget` + `isFoundByWhois`(사용자검색과 같은 가시성) 실패 A3 → 대상 소속 행이 내 패거리 `applicant`가 아님 A4 → 두목 소지금 < 보조금 A5 → `promoteApplicant` → 라이브 재조회: 두목·대상이 레지스트리에 없거나 두목 소지금이 모자라면 `demoteMember`로 되돌리고 A3·A5 문구로 거부 → 두목 gold −, 대상 gold +, 대상 거울 켜기, `markCharacterDirty(대상)` → `markCharacterDirtyRelocating(두목)`(주기 선례) → 두목 `family:result{approved}`, 대상 `family:notice{joinApproved, gold}`, 전 서버 `chat:notice{familyJoined}`(필터 없음) |
| `family:leaveOpen` | 정리 → 두목 L1 → 신청 행이면 `cancelApplication` 후 `family:result{applicationCancelled}`(L2) → 소속 없음 L3 → `family:composing{step:'leave'}` |
| `family:leave` | 정리 → L1·L2(신청이면 취소)·L3 → 소지금 < 탈퇴비 L6 → `removeMember` → 라이브 재조회: 소지금이 모자라면 `restoreMember`로 되돌리고 L6 → gold − 탈퇴비, 거울 끄기, dirty → 본인 `family:result{left, gold}`, 전 서버 `chat:notice{familyLeft}` |
| `family:expel{target}` | 정리 → 두목 아님 X1 → 빈 대상 X2 → 접속자(`findWhoTarget`, 가시성 안 봄, 유예 중 포함)가 본인이면 X3 → 접속자가 아니면 `findActiveByName` 없음 X4 → 대상 소속 행이 내 패거리 `member`가 아님 X5·X6 문구 → `removeMember` → 접속 중이면 거울 끄기·dirty·대상 `family:notice{expelled}` → 두목 `family:result{expelled, name}`. 오프라인이면 캐릭터 문서를 쓰지 않는다(다음 접속 정리가 끈다, D3) |
| `family:who{target?}` | 실명 W1 → 대상 있으면 W2(가시성 A3. 대상은 소속 행·문서만 읽고 거울은 고치지 않는다) → 없으면 정리 → W3 → 같은 번호 소속 행 가운데 접속자를 `$in`으로 한 번에 읽어 `family:listing{view:'online'}` |
| `family:members` | 정리 → M1 → 명부(§3.2) `family:listing{view:'roster'}` |
| `family:list` | 전체 문서 `family:listing{view:'all'}`. 자격 검사 없음 |

- W2의 "대상 소속·신청 없음"(`%s님은 어떤 패거리에도 소속되어 있지 않습니다.`)은 W3처럼 `error{rule_rejected}`로 보낸다. `family:listing`의 `whois` variant는 소속·신청 중인 대상만 싣는다.
- 결과 이벤트는 상태 이벤트라 correlationId를 싣지 않는다(follow-group 선례). 문구 조립은 클라이언트가 한다(D11).
- 접속자 판정: 원본 `find_who`는 끊긴 사람도 찾는다. 포트는 라이브 레지스트리(유예 중 포함)를 쓴다. 송신은 끊긴 사람에게 가지 않는다(송신기 기존 동작). 패거리누구 W5는 원본처럼 끊긴 사람을 뺀다(연결 있는 사람만).
- 누구 목록(`info:result` who): `infoWhoCommand.ts`가 `familyName: familyDirectory.get(character.family?.id)?.name ?? null`을 싣는다. 해체된 패거리도 이름을 싣는다(거울이 남은 짧은 동안 원본처럼 이름이 보인다).

### 3.6 와이어

메시지 형태는 이 절이 기준이고 번호 이력은 [`transport-protocol.md`](../../specs/transport-protocol.md)에 둔다. 스키마는 모두 strict다.

```text
family:joinOpen   { id? }
family:apply      { name: familyName, id? }                        // 1..14바이트(EUC-KR 폭), 공백·금지 문자 없음
family:approve    { target: string(0..CHARACTER_NAME_MAX), id? }   // '' 허용 — A1이 A2보다 먼저
family:leaveOpen  { id? }
family:leave      { id? }
family:expel      { target: string(0..CHARACTER_NAME_MAX), id? }   // '' 허용 — X1이 X2보다 먼저
family:who        { target?: string(1..CHARACTER_NAME_MAX), id? }
family:members    { id? }
family:list       { id? }

family:composing  { step: 'join', families: JoinEntry[] } | { step: 'leave' }
                    JoinEntry = { name, boss: string | null(해체), bossOnline: boolean }
family:result     { result: { kind: 'applied', family } | { kind: 'applicationCancelled' }
                    | { kind: 'approved', name } | { kind: 'left', gold } | { kind: 'expelled', name } }
family:notice     { notice: { kind: 'applicationReceived', name } | { kind: 'joinApproved', gold }
                    | { kind: 'expelled' } }
family:listing    { view: { kind: 'online', family, status: 'member'|'applicant', people: { name, applicant }[] }
                    | { kind: 'whois', name, family, status: 'member'|'applicant' }
                    | { kind: 'roster', family, members: { name, class: int(0..12) }[] }
                    | { kind: 'all', families: { name, boss: string | null }[] } }
chat:notice kind  familyJoined { name, family } · familyLeft { name, family }
info:result who   players[].familyName: string | null              // familyId는 유지
```

- `step`·`result.kind`·`view.kind`는 판별 union이라 후속 갈래가 variant를 더할 수 있다(4b-2의 `step:'news'` 등).
- `family:composing`·`family:result`·`family:listing`은 transient 오류를 해제하고 `family:notice`는 해제하지 않는다. 모두 전투 로그 대상이 아니고 스트림 채널은 `game`이다.
- 등록: `familyCommands.ts`·`familyEvents.ts`가 묶음 배열(`as const` 튜플)을 내보내고 `commands.ts`·`events.ts`는 import 1줄과 펼침 1줄(끝 주석, `...familyEvents.FAMILY_EVENT_SCHEMAS, // …`)만 더한다(D13).
- `chat:notice`의 새 kind는 `chatEvents.ts`에 더한다. 바깥 variant·분류표는 그대로다(그 파일 머리말 "토픽 4가 kind를 더해도").

### 3.7 입력란·표시

| 입력 | 결과 |
|---|---|
| `패거리가입` | `family:joinOpen` |
| (composer `join`) 이름 줄 | 목록 스냅샷에서 완전 일치 없음 → 로컬 `잘못된 선택입니다.`, 해체 → `해체된 패거리입니다.`, 두목 미접속 → J5 문구(모두 로컬, 갈래 종료). 그 밖 → 확인 질문 J6 |
| (composer `join`) 확인 줄 | `예`면 `family:apply{name}`(서버가 J1~J5를 다시 본다), 아니면 로컬 `가입 신청을 취소합니다.` |
| `<이름> 가입허가` / `가입허가` | `family:approve{target}` / `family:approve{target: ''}` |
| `패거리탈퇴` → (composer `leave`) 확인 줄 | `family:leaveOpen` → `예`면 `family:leave`, 아니면 로컬 `패거리를 탈퇴하지 않았습니다.` |
| `<이름> 패거리추방` / `패거리추방` | `family:expel{target}` / `''` |
| `<이름> 패거리누구` / `패거리누구`(인자 2개 이상도) | `family:who{target}` / `family:who` |
| `패거리원`, `모든패거리`(인자는 보지 않는다) | `family:members`, `family:list` |

- 판정 순서의 서버 몫을 지키려고 인자 없는 명령도 보낸다(`pfinger` 선례). 로컬 거부는 composer 안의 원본 대화 단계뿐이다.
- 해석 진입: `interpretCommandLine`에 `isFamilyHandler(handlerName)` 분기 1줄(`titleDescription` 선례).
- composer: `composer.ts`의 시작 표에 `'family:composing'` 행, 갈래 표에 `family` 행, 처리기는 `composerFamily.ts`. 공통 규칙(새 시작 이벤트가 진행 중 갈래를 덮음, 확정 송신 때 idle)은 그대로다.
- 표시: `describeFamilyEvent`가 원문 형식(`%-20s`·`%-14s`·`[%-4.4s]`는 EUC-KR 바이트 폭, `legacyPad` 재사용)을 그린다. `family:listing`·`family:composing{join}`·`family:result{applied|approved|left}`·`family:notice{joinApproved}`는 `EventLog.tsx` `MULTILINE_EVENT_TYPES`에 넣는다. 직업 표시는 `classLabel` 앞 4바이트다.
- 누구 목록: `describeWhoEvent`가 `familyName`이 있으면 `[%-4.4s]`(바이트 폭), 없으면 `[중립]`.

### 3.8 운영 CLI — `ops:family`

```text
사용법: ops:family <하위 명령> [인자]
  list                                          패거리 표를 본다(번호·이름·두목·보조금·해체·인원·신청)
  show <번호>                                   한 패거리와 명부·신청자를 본다
  create <번호> <이름> <두목> <보조금> [--yes]   패거리를 만든다. 보조금은 만 냥 단위(원본 표와 같다)
  boss <번호> <두목> [--yes]                     두목을 바꾼다. 옛 두목은 패거리원으로 남는다
  subsidy <번호> <보조금> [--yes]                가입보조금을 바꾼다
  dissolve <번호> [--yes]                        해체한다. 소속·신청 행을 모두 지운다
--yes가 없으면 미리 보기만 한다(종료 코드 1).
```

- 검증: 번호 1~15 정수, 이름 `familyNameSchema`이고 `*해체*`가 아님, 보조금 0~10000 정수, 두목은 삭제되지 않은 캐릭터 이름(`findActiveByName`, 완전 일치).
- `create`: 번호가 쓰이는 중(해체 아님)이면 거부. 해체된 번호는 미리 보기에 "해체된 패거리를 덮어씁니다"를 보이고 `--yes`로 교체. 두목이 다른 패거리의 소속·신청 행을 가지면 거부(그쪽을 먼저 정리하라는 안내). 같은 패거리 신청자면 `member`로 올린다. 두목 소속 행을 `member`로 넣는다(원본은 운영자가 두목의 `daily`·PFAMIL을 손으로 켰다).
- `boss`: `create`와 같은 두목 규칙. `dissolve`: `dissolved: true` + 그 번호의 소속 행 전부 삭제. 미리 보기에 "접속 중인 소속원은 다음 접속이나 패거리 명령 때 풀린다"를 보인다.
- 서버는 상태 판정에 캐시를 쓰지 않으므로 서버가 떠 있는 동안 돌려도 된다. 캐릭터 문서는 쓰지 않는다(D3).
- **#400 병합 뒤 경로로 확정**: `ops/opsEnv.ts`의 `parseOpsEnv`를 그대로 import한다. `voteAgendaCli.ts`의 `EXIT_FAILURE`(:30)·`dbErrorLine`(:58, 접속 문자열 가림 포함)은 새 `ops/opsOutput.ts`로 옮기고 `voteAgendaCli.ts`는 그것을 import·재노출한다(`voteAgendaMain.ts`·`voteAgendaCli.test.ts` 불변). 종료 코드는 투표 CLI와 같다(0 성공, 1 사용법·상태·미리 보기, 2 env·DB). `familyMain.ts`는 `voteAgendaMain.ts`와 같은 모양(env 파싱 → 연결 → 대상 DB 표시 → 저장소 `init` → 본체 → 연결 종료)이다.
- `package.json:13` `ops:vote` 뒤에 `"ops:family": "tsx --env-file-if-exists=../../.secrets/dev/.env src/ops/familyMain.ts"`.

### 3.9 원본과의 알려진 차이

| 차이 | 원본 | 포트 |
|---|---|---|
| 소속 저장 | 캐릭터 플래그 + 명부 파일 | 소속 문서가 기준, 캐릭터 `family`는 거울(D3) |
| 오프라인 추방 | 플레이어 파일을 읽고 고쳐 저장 | 소속 행만 지운다. 거울은 다음 접속 정리가 끈다 |
| 해체·두목 교체 반영 | 재부팅(표는 부팅 때 한 번 읽는다) 또는 재접속 | 다음 패거리 명령·접속 때. 누구 목록 이름은 60초 안 |
| 접속 중 소속원의 해체 | 재접속까지 PFAMIL 유지 | 다음 패거리 명령 또는 재접속까지 거울 유지 |
| 접속 정리 시점 | 접속 처리 안에서 동기 | 배치 뒤 비동기라 아주 짧게 옛 거울로 이동·PvP 판정이 날 수 있다 |
| 가입 J9 두목 이탈 | null 역참조로 서버가 죽는다 | 서버가 J5를 다시 보고 거부 |
| 가입 단계의 판정 위치 | 서버가 단계마다 판정 | J4·J5·J7은 목록 스냅샷으로 클라이언트가 먼저, 서버가 `apply`에서 다시 판정 |
| 허가·탈퇴 경쟁 | 동기라 경쟁 없음 | 레인 직렬 + 조건부 쓰기 + await 뒤 재판정, 실패 시 보상 쓰기 |
| 영문 이름 추방 | 첫 글자를 대문자로 올림(X3) | `findWhoTarget`·`findActiveByName`의 ASCII 대소문자 규칙을 따른다 |
| 패거리 0 | 시험 데이터가 번호 0(= 무소속)에 사악파를 두어 목록에 안 보이고 타이가 "무소속의 두목" | 번호 1~15만, 시드 없음 |
| 자살·삭제 | 명부에서 지움 | 소속 행은 남고 읽을 때 삭제 캐릭터를 뺀다 |

### 3.10 공유 파일 자리·동결·줄 수

**삽입 자리**: #37 계열인 **그룹(group) 항목 바로 뒤**다. 병행 `monster-talk-cast`(#401)는 대화(talk) 항목 근처를 쓴다. 행 번호는 develop ec56fbbe 실측이고 착수 때 다시 잰다.

| 파일 | 이 토픽 자리 |
|---|---|
| `packages/shared/src/protocol/commands.ts` | import `groupCommands`(:20) 뒤 1줄, union `groupCommands.groupSayCommandSchema,`(:766) 뒤 펼침 1줄 |
| `packages/shared/src/protocol/events.ts` | import `groupEvents`(:60) 뒤 1줄, union `groupEvents.groupNoticeEventSchema,`(:760) 뒤 펼침 1줄 |
| `packages/shared/src/protocol/index.ts` | `} from './groupEvents.js'`(:419) 뒤 export 블록 셋(문구·명령·이벤트) |
| `packages/shared/src/protocol/chatEvents.ts` | `statUpgrade` kind(:192-195) 뒤 kind 2 |
| `packages/shared/src/protocol/infoEvents.ts` | who 항목 `familyId`(:170) 뒤 1줄 |
| `packages/shared/src/protocol/version.ts` | 이력 문단 + `PROTOCOL_VERSION = 74`(:112) |
| `packages/server/src/ws/router.ts` | import `GroupHandlerDeps`(:73) 뒤 2줄, 필드 `group?`(:239-240) 뒤 주석 1 + 1줄, 등록 `group` 블록(:461-466) 뒤 `if (deps?.family !== undefined) registerFamilyHandlers(registry, deps.family)` 1줄 |
| `packages/server/src/ws/commandRegistryDeps.ts` | import `assembleGroupDeps`(:30) 뒤 1줄, `group:`(:153) 블록 뒤 3줄, Pick에 `'familyStore'` |
| `packages/server/src/ws/liveWorldWiringBundle.ts` | `voteStore?`(:108) 뒤 주석 1 + 1줄(`familyStore?`) |
| `packages/server/src/ws/liveWorldWiring.ts` | `followRegistry?`(:155) 뒤 주석 1 + 1줄 |
| `packages/server/src/ws/worldNoticeWiring.ts` | import 1줄, `return withMailNotice({`(:81)를 `return withMailNotice(withFamilyEntry({`로(닫는 줄 1 수정) |
| `packages/server/src/index.ts` | `new VoteRepository`(:72) 뒤 1줄, `init` 1줄, `voteStore: votes,`(:211) 뒤 `familyStore:` 1줄, 디렉터리 정리 훅 1줄 |
| `packages/server/src/ws/handlers/infoWhoCommand.ts` | `familyId`(:60) 뒤 1줄, deps에 디렉터리 |
| `packages/server/src/ws/infoDeps.ts` | `InfoHandlerDeps`·`assembleInfoDeps`에 패거리 디렉터리 1줄씩 |
| `packages/server/package.json` | `ops:vote`(:13) 뒤 1줄 |
| `packages/server/src/ops/voteAgendaCli.ts` | `EXIT_FAILURE`(:30)·`dbErrorLine`(:58-63) 본문을 `opsOutput.ts`로 옮기고 import·재노출 |
| `packages/client/src/commandLine/interpretCommandLine.ts` | import `interpretGroupCommand`(:32) 뒤 1줄, `isTitleDescriptionHandler` 분기(:176-177) 뒤 1줄 |
| `packages/client/src/commandLine/composer.ts` | 머리말 투표 줄(:15) 뒤 1줄, import(:34) 뒤 1줄, 타입 export(:40) 뒤 1줄, `ComposerState`(:42)·`ComposerStartType`(:63)에 항목 추가, 시작 행 `'vote:composing'`(:73) 뒤 1줄, 갈래 `vote`(:86) 뒤 1줄 |
| `packages/client/src/components/describeEvent.ts` | import `describeGroupEvent`(:175) 뒤 1줄, `groupText` 분기(:307-308) 뒤 2줄 |
| `packages/client/src/components/describeSocialEvent.ts` | `statUpgrade` case(:80) 뒤 kind case 2 |
| `packages/client/src/components/describeWhoEvent.ts` | `familyField`(:47-48) |
| `packages/client/src/components/combatLogFilter.ts`·`transport/errorLifetime.ts` | `'group:notice'`(:205·:273) 뒤 주석 1 + 4행 |
| `packages/client/src/components/EventLog.tsx` | `'group:followed'`(:59) 뒤 주석 1 + 행 |

**동결 파일(merge-base 대비 diff 0)**: `packages/shared/src/schema/**`, `packages/server/src/world/markCharacterDirty.ts`·`markCharacterDirty.test.ts`(`EXPECTED_KEYS` — `family`·`familyRecall`이 이미 있다), `packages/server/src/ws/reconnectRevert.testutil.ts`(`SNAPSHOT_KEYS`)·`reconnectRevert.regression.test.ts`, `packages/server/src/repo/characterRepository.ts`·`characterSchemas.ts`·`characterBackfill.ts`, `packages/server/src/save/**`, `packages/server/src/character/personalityFlags.ts`·`flags.ts`, `packages/server/src/world/moveGates.ts`·`recall.ts`·`roomFlags.ts`·`hexFlags.ts`, `packages/server/src/ws/plugin.ts`(749줄 — 조립은 `worldNoticeWiring.ts` 안에서), `packages/server/src/ws/mailNoticeWiring.ts`·`memoNoticeWiring.ts`·`followGroupWiring.ts`·`playTimeWiring.ts`·`sessionLifecycle.ts`·`fsm/**`, `packages/server/src/group/**`, `packages/server/src/combat/**`, `packages/server/src/items/deathDrop.ts`, `packages/server/src/ws/assembleDeathSeams.ts`·`spellPvpGate.ts`, `packages/server/src/ws/handlers/options.ts`·`follow.ts`·`groupTalk.ts`·`attackPlayer.ts`·`meleeSkill.ts`, `packages/server/src/ops/opsEnv.ts`·`opsEnv.test.ts`·`voteAgendaMain.ts`·`voteAgendaCli.test.ts`, `packages/port/**`, `data/world/**`, `packages/client/src/commandLine/oracleVerbTable.ts`(동사 행이 이미 있다)·`tokenizeCommandLine.ts`·`resolveVerb.ts`·`composerVote.ts`, `packages/client/src/components/legacyPad.ts`·`streamChannel.ts`·`ChannelFilter.tsx`, `docs/specs/persistence.md`·`save-policy.md`.

검증: `grep -rn "EXPECTED_KEYS\|SNAPSHOT_KEYS" packages --include='*.ts'` → 정의는 `markCharacterDirty.test.ts:574`·`reconnectRevert.testutil.ts:123` 둘뿐이고 캐릭터 필드를 더하지 않으므로 둘 다 바뀌지 않는다.

**기존 파일 줄 수 상한**(B = merge-base 줄 수. 아래 값은 develop ec56fbbe 실측, 코드 상한 800):

| 파일 | B | 상한 |
|---|---|---|
| `packages/shared/src/protocol/events.ts` | 798 | B + 2(아래 규칙) |
| `packages/shared/src/protocol/commands.ts` | 786 | B + 2 |
| `packages/shared/src/protocol/index.ts` | 482 | B + 30 |
| `packages/shared/src/protocol/chatEvents.ts` | 197 | B + 12 |
| `packages/shared/src/protocol/infoEvents.ts` | 229 | B + 3 |
| `packages/shared/src/protocol/version.ts` | 112 | B + 4 |
| `packages/shared/src/protocol/version.test.ts`·`index.test.ts` | — | B + 0(숫자만) |
| `packages/server/src/ws/router.ts` | 601 | B + 5 |
| `packages/server/src/ws/commandRegistryDeps.ts` | 161 | B + 5 |
| `packages/server/src/ws/liveWorldWiring.ts` | 601 | B + 2 |
| `packages/server/src/ws/liveWorldWiringBundle.ts` | 194 | B + 3 |
| `packages/server/src/ws/worldNoticeWiring.ts` | 91 | B + 2 |
| `packages/server/src/index.ts` | 324 | B + 6 |
| `packages/server/src/ws/handlers/infoWhoCommand.ts` | 94 | B + 6 |
| `packages/server/src/ws/infoDeps.ts` | 76 | B + 4 |
| `packages/server/src/ops/voteAgendaCli.ts` | 224 | B − 5 이하(줄어든다) |
| `packages/server/package.json` | 35 | B + 1 |
| `packages/client/src/commandLine/interpretCommandLine.ts` | 187 | B + 3 |
| `packages/client/src/commandLine/composer.ts` | 127 | B + 6 |
| `packages/client/src/components/describeEvent.ts` | 754 | B + 3 |
| `packages/client/src/components/describeSocialEvent.ts` | 89 | B + 10 |
| `packages/client/src/components/describeWhoEvent.ts` | 121 | B + 8 |
| `packages/client/src/components/combatLogFilter.ts` | 218 | B + 6 |
| `packages/client/src/components/combatLogFilter.test.ts` | 729 | B + 30 |
| `packages/client/src/transport/errorLifetime.ts` | 301 | B + 6 |
| `packages/client/src/transport/errorLifetime.test.ts` | 260 | B + 6 |
| `packages/client/src/components/EventLog.tsx` | 108 | B + 6 |
| `docs/specs/transport-protocol.md` | 971 | B + 1 |
| `docs/specs/command-line-verbs.md` | 199 | B + 8 |
| `docs/specs/info-commands.md` | 402 | B + 2 |
| `docs/glossary.md` | 178 | B + 5 |

- **`events.ts` 예산**: 798 + 2 = 800으로 상한에 닿는다. 병합 시점 B + 2가 800을 넘으면(예: #401이 먼저 줄을 더함) 이 토픽이 같은 #37 묶음인 우편 이벤트 5행과 주석(:749-754)을 `mailEvents.ts`의 묶음 배열 `MAIL_EVENT_SCHEMAS` 펼침 1줄로 바꿔 5줄을 되찾는다(union 구성원이 같아 와이어·테스트 불변). `commands.ts`(786)도 같은 규칙을 우편 명령에 적용한다.
- 새 이벤트 넷은 `events.ts`에 개별 행으로 넣지 않는다(묶음 배열, D13). 후속 4b-2·4b-3은 묶음 배열에 원소를 더하므로 `commands.ts`·`events.ts`·`router.ts`를 다시 고치지 않는다.

**기존 테스트 파일 수정 예외** — 버전 숫자(`version.test.ts` 이름·단언 2줄, `index.test.ts` 1줄), 이벤트 타입 전수 표(`combatLogFilter.test.ts` `EXPECTED`·`FIXTURES`, `streamChannel.test.ts` `EXPECTED`의 `'game'` 4행, `errorLifetime.test.ts` 갱신·비갱신 목록), 누구 목록 픽스처의 `familyName` 키(`infoEvents`·`infoWhoCommand`·`describeWhoEvent` 테스트). 수정한 파일과 사유를 PR 본문에 적는다.

**프로토콜 번호**: develop 73 + 1 = 74를 가정한다. 병행 `monster-talk-cast`(#401)도 74로 갈 수 있다. **나중에 병합하는 쪽**이 develop을 병합한 뒤 develop + 1로 다시 매긴다 — `transport-protocol.md` 상단 "직전 bump" 행은 맨 앞 단어만 "그 전 bump"로 바꾸고 새 "직전 bump" 행을 그 위에 더하며 아래 이력은 보존하고, `version.ts` 이력은 앞선 문단을 남기고 새 문단을 더한다. 숫자는 `version.ts`·`version.test.ts`·`index.test.ts`·`transport-protocol.md`를 함께 고친다.

**병행 토픽과 겹치는 지점**

| 파일 | #401 monster-talk-cast | 이 토픽 | 처리 |
|---|---|---|---|
| 번호 4종 | 74 가능 | 74 | 위 재번호 규칙 |
| `events.ts`·`commands.ts` | talk 근처에 줄 추가 가능 | group 뒤 펼침 1줄씩 | 줄 충돌 없음. 줄 예산은 위 우편 묶음 대체 규칙 |
| `index.ts`·`describeEvent.ts`·`combatLogFilter.ts`(.test)·`errorLifetime.ts`(.test)·`interpretCommandLine.ts`(.property.test) | talk 근처 | group 뒤 | 자리가 떨어져 줄 충돌이 없다. 나면 모두 남긴다 |
| `docs/specs/command-line-verbs.md` 남는 passthrough 표(:155) | 없음 | #37 행에서 일곱 handler 삭제(`family_talk`·`family_news`·`call_war`와 결혼 계열은 남김) | — |

### 3.11 테스트 계획

- **원본 줄 번호 대조 표**: `family/familyRules.test.ts`가 J1~J9·A1~A6·L1~L7·X1~X6·W1~W5·M1~M2·F1을 행마다 한 케이스로 고정한다. 선행 판정을 모두 통과하는 입력으로 각 판정을 검증한다(다층 가드 원칙).
- **문구**: `protocol/familyText.test.ts`가 원문과 줄 번호를 대조한다. `describeFamilyEvent.test.ts`가 폭(`%-20s`·`%-14s`·`[%-4.4s]`, EUC-KR 바이트)과 세 명 줄바꿈을 고정한다.
- **property**: `familyReconcile.property.test.ts`(정리 멱등, 거울은 소속 행 `member` + 해체 아닌 문서일 때만 켜짐, 두목은 거울이 켜졌을 때만), `interpretFamilyCommand.property.test.ts`(정상 줄은 스키마 통과), `familyRules.property.test.ts`(허가 보조금 보존: 두목 감소분 = 대상 증가분, 탈퇴 뒤 소지금 = 이전 − 탈퇴비).
- **저장소**: `repo/familyRepository.test.ts`(기존 저장소 테스트 선례) — 조건부 쓰기가 경쟁에서 한 번만 성공, `_id` 유일, 명부 순서, 삭제 캐릭터 제외.
- **핸들러**: `familyJoin.test.ts`·`familyLeave.test.ts`·`familyInfo.test.ts` — 허가·탈퇴의 await 뒤 재판정과 보상 쓰기, 오프라인 추방이 캐릭터 문서를 쓰지 않음, 레인 직렬, 레인 가득 참 `busy`.
- **조립·접속**: `familyEntryWiring.test.ts`(새 배치만, rebind 제외, 세대 판정, 해체·추방 정리, 두목 거울 켜기), `router.family.test.ts`(묶음이 없으면 미등록), `familyDirectory.test.ts`(주기 갱신·종료 정리, 가짜 타이머).
- **누구 목록**: `infoWhoCommand` 테스트에 `familyName`(있음·캐시 없음 null), `describeWhoEvent` 테스트에 4바이트 절단.
- **운영 CLI**: `ops/familyCli.test.ts`(가짜 저장소, 하위 명령·미리 보기·종료 코드·검증·두목 규칙·해체 덮어쓰기), `ops/opsOutput.test.ts`(접속 문자열 가림 — 기존 투표 테스트의 단언을 옮기지 않고 새로 쓴다).
- **실소켓 통합**(`buildMongoSocketApp`, follow-group 선례): `familyLiveWorld.integration.test.ts` — 저장소에 패거리 1(두목 B, 보조금 10) 시드 → A `패거리가입`·이름·`예` → B가 `applicationReceived` → B `A 가입허가` → A `joinApproved`(소지금 + 100000), 전원 `familyJoined` → A `패거리누구`·`패거리원`·`누구`(이름 열) → A가 RFAMIL 방 3301로 이동 가능 → A `패거리탈퇴`·`예` → 소지금 − 200000, `familyLeft`. `familyExpelLiveWorld.integration.test.ts` — B가 오프라인 C를 추방한 뒤 C가 접속하면 거울이 꺼지고 RFAMIL 방 진입이 거부된다.
- **e2e**: Playwright는 입력란 대화형 가입 한 경로만 더한다.
- 골든 fixture는 두지 않는다(새 수식 없음).

### 3.12 기준 문서

`docs/specs/family-guild.md`(새 기준 문서, 후속 4b-2·4b-3이 절을 더한다)가 상세를 소유한다. `transport-protocol.md`(번호·이력·링크), `command-line-verbs.md`(동사 행 일곱), `info-commands.md`(W5 갱신), `character-flags.md`(`family` 거울을 켜는 경로 링크 1줄), `glossary.md`(용어 행: 패거리원·가입보조금·탈퇴비·두목)는 링크와 한 줄 요약만 둔다.

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| D1 범위 | 4b-1은 데이터·운영 CLI·접속 정리와 명령 일곱. 패거리말·공지는 4b-2, 선전포고는 4b-3 | 명령 열 중 B·C는 각각 혼자 배포된다. C는 전투 규칙을 바꿔 되돌림과 회귀 검증을 따로 해야 한다. A는 의존 사슬이라 더 나누면 동작이 깨진다 |
| D2 캐릭터 스키마 | 바꾸지 않는다. 신청 대기는 `familyMembers.status`, 두목은 계산값 | 캐릭터 필드를 더하면 `EXPECTED_KEYS`·`SNAPSHOT_KEYS`·`persistence.md`·스냅샷 형태가 함께 움직인다. 신청·두목을 읽는 곳은 패거리 명령뿐이다 |
| D3 소속의 기준 | `familyMembers`가 기준, 캐릭터 `family`는 서버가 라이브 캐릭터에만 고치는 거울. 운영 CLI와 오프라인 추방은 캐릭터 문서를 쓰지 않는다 | 서버가 떠 있는 동안 다른 프로세스나 오프라인 쓰기가 캐릭터 문서를 바꾸면 라이브 사본·미영속 스냅샷의 `$set` flush가 그 값을 되돌린다([`save-policy.md`](../../specs/save-policy.md)). 소속 행은 서버가 캐시하지 않아 경쟁이 없고, 거울은 접속·명령 정리가 맞춘다 |
| D4 두목 판정 | 원본처럼 이름 완전 일치, 저장하지 않고 접속·패거리 명령 때 계산. 두목도 소속 행 `member`여야 한다 | 2026-12-22 결정. 원본 두목도 같은 번호의 소속이었다(운영자가 손으로 켬). 이름은 재사용되지 않는다(`{name:1}` unique) |
| D5 표 캐시 | 상태 판정은 매 명령 DB 읽기, 동기 소비처(누구 목록 이름)만 60초 주기 캐시 | 운영 CLI는 다른 프로세스라 알릴 길이 없다. 원본은 재부팅해야 반영됐으므로 60초는 원본보다 빠르다. 4b-3의 두목 사망 판정도 같은 캐시를 쓴다 |
| D6 번호 범위 | 1~15, 0은 무소속 | 귀환 방 3301~3315·게시판 type 101~115가 번호에 묶여 있다. 원본 시험 데이터의 번호 0 사용은 무소속과 충돌하는 결함이다 |
| D7 해체 | 문서를 남기고 `dissolved: true`, 소속 행 삭제. 해체된 번호는 `create --yes`로 덮어쓴다 | 원본 목록이 해체 패거리를 `*해체*`로 보이고 개수에 센다. 행을 지워 두면 번호를 다시 써도 옛 거울이 새 패거리 소속이 되지 않는다(정리가 행을 본다) |
| D8 경제 | 보조금 = 표 값×10000을 두목이 대상에게, 탈퇴비 = ×20000을 소멸. 금액 상한 없음, 표 값 0~10000 | 원본 그대로. 운영 CLI 상한은 입력 실수 방지다 |
| D9 접속자 | 대상 찾기는 라이브 레지스트리(유예 중 포함), 가시성은 원본 판정별(A3·W2는 `isFoundByWhois`, J5·X3은 보지 않음) | 원본 `find_who` 호출부마다 가시성 검사가 다르다 |
| D10 오프라인 추방 | 소속 행 삭제만, 대상 캐릭터 문서 미변경 | D3. 원본 `load_ply`/`save_ply`의 접속 경쟁도 피한다 |
| D11 와이어 | 명령 `family:*` 9, 이벤트 `family:composing`·`result`·`notice`·`listing`, 전 서버 공지는 `chat:notice` kind, 누구 목록은 `info:result` 필드. 문구 조립은 클라이언트 | follow-group·mail 선례. 결과·통지를 kind 판별 union으로 모아 이벤트 수와 `events.ts` 줄을 줄이고 후속 갈래가 variant만 더하게 한다 |
| D12 대화형 단계 | 시작 명령 → `family:composing` → composer `family` 갈래 → 확정 명령. 확정 명령이 모든 선행 판정을 다시 본다 | 서버는 줄 편집 상태를 갖지 않는다(우편·게시판·직업전환·투표 선례). 원본 J9의 두목 이탈 결함을 확정 판정이 막는다 |
| D13 등록 묶음 | `commands.ts`·`events.ts`는 묶음 배열 펼침 1줄씩, 라우터는 `registerFamilyHandlers` 1줄. 넘치면 우편 묶음 대체 | `events.ts`가 798줄이다. 후속 갈래가 공유 파일을 다시 고치지 않게 한다 |
| D14 레인과 경쟁 | 상태 변경은 패거리 번호별 직렬 레인, DB 조건부 쓰기 뒤 같은 동기 구간에서 라이브 재판정, 실패하면 보상 쓰기 | 원본은 동기라 경쟁이 없었다. 소지금·접속 상태는 await 사이에 바뀔 수 있다 |
| D15 접속 정리 위치 | `worldNoticeWiring.ts` 안 `withMailNotice(withFamilyEntry(…))` | `plugin.ts`가 749줄이다. 새 배치 판정 기준을 입장 공지·편지 알림과 같게 둔다. 4b-2의 접속 공지도 같은 래퍼에 붙는다 |
| D16 공지 데이터 자리 | `families`에 `news`를 미리 두지 않는다. 4b-2가 선택 필드로 더한다 | 경계 스키마가 strict여도 선택 키 추가는 기존 문서를 깨지 않아 backfill이 필요 없다. 쓰지 않는 필드를 두면 이 갈래의 검증·운영 CLI(`create` 덮어쓰기 때 처리)가 읽지 않는 값을 다뤄야 한다 |
| D17 운영 CLI | `ops:family` 여섯 하위 명령, `--yes` 미리 보기, `opsEnv.ts` 재사용, 공용 출력은 `ops/opsOutput.ts`로 옮김 | 2026-12-22 결정("투표 안건과 같은 방식"). #400이 develop에 병합됐다. 공용 함수를 투표 파일에서 import하면 두 CLI가 엮인다 |
| D18 누구 목록 | `familyId` 유지 + `familyName` 추가, 표시는 이름 앞 4바이트 | info-commands W5가 이 토픽에 남긴 일이다. `familyId`를 지우면 다른 소비처가 함께 바뀐다 |

## 5. Non-goals

- 패거리말·`]`, 패거리공지, 접속 때 패거리 공지(`command11.c:729-771`, `post.c:287-391`, `player.c:234-241`) — 후속 4b-2 `family-guild-talk-news`.
- 선전포고와 전쟁 효과(PvP 선악 검사 생략, 장비 낙하 면제, 두목 사망 패전 공지, 누구 목록 끝 줄)(`special1.c:181-255`, `command12.c:430-459`, `creature.c:472·509-516`, `command5.c:489-491`) — 후속 4b-3 `family-war`. 이 갈래는 `checkWar` 호출을 바꾸지 않는다.
- 결혼(4c)·사랑말·초대.
- 게임 안 패거리 창설·두목 임명·이름 변경 명령(원본에 없다, 2026-12-22 결정). 운영 CLI의 이름 변경 하위 명령도 두지 않는다.
- 원본 시험 데이터(사악파·타이) 시드, 원본 명부 파일 변환(모두 비어 있다).
- 경험치 전수 `trans_exp`(`command11.c:871-935`, 원본 명령표에서 주석 처리).
- 패거리 게시판(type 101~116) 접근 제한 — 원본 게시판 코드도 권한을 보지 않는다([`bulletin-boards.md`](../../specs/bulletin-boards.md)).
- 패거리 전용 방(RONFML) 데이터 추가 — 기준 월드에 없다. 게이트는 이미 있다.
- DM 명령의 패거리 표시(`dm2.c:384-387`), 운영자 도청.
- 자살·캐릭터 삭제 때 소속 행 정리(읽을 때 삭제 캐릭터를 뺀다).

## 6. Open Questions

모두 결정으로 닫았다.

| # | 질문 | 결정 | 근거 |
|---|---|---|---|
| Q1 | 신청 대기를 캐릭터에 둘까 | 소속 문서 `status`(D2) | 캐릭터 키 가드 영향 없음 |
| Q2 | 오프라인 추방 반영 | 소속 행만, 거울은 접속 정리(D3·D10) | flush 경쟁 |
| Q3 | 두목 판정 시점 | 접속·모든 패거리 명령(D4) | 원본 PFMBOS 갱신 시점 |
| Q4 | 해체 처리 | `dissolved` + 소속 행 삭제(D7) | 원본 목록 형태 유지와 번호 재사용 안전 |
| Q5 | 가입 경제 금액·문구 | 원본 그대로(D8) | — |
| Q6 | 누구 목록 이름 | `familyName` 추가(D18) | — |
| Q7 | `events.ts` 800줄 | 묶음 배열 + 우편 묶음 대체 규칙(D13, §3.10) | develop ec56fbbe 798줄 |
| Q8 | 공지 필드를 미리 둘까 | 두지 않는다(D16) | 선택 키 추가는 무중단 |
| Q9 | 운영 CLI 공용 파일 | #400 병합 뒤 경로 — `opsEnv.ts` 재사용, `opsOutput.ts` 추출(D17) | develop에 있다 |
| Q10 | 특수 방 `sp.c`·`special1.c`의 패거리 관련 | 이 갈래와 무관. 빌드되는 것은 `special1.c`(`Makefile:20`, `sp.c`는 거의 같은 사본)이고 패거리 관련은 `call_war`뿐(4b-3). 방·물건 특수 처리에 패거리 분기가 없고, 실제 영향은 기준 월드 RFAMIL 방 3300~3315(이미 이식된 게이트)뿐이다 | 원본 확인 |

## 7. Related Documents

- 원본: `legacy/muhan/src/command11.c:474-865`·`command12.c:151-336`·`player.c:69-82`·`command5.c:470-478`·`mtype.h:154-156·338-339·400-403`·`global.c:73-76·440-449`, `legacy/muhan/player/family/`
- 이슈: #37(에픽, 2026-12-22 Open Q 5 결정 코멘트), PR #400(투표 운영 CLI 선례, 병합됨), #401(병행 몬스터 대화 주문)
- 참고 초안: 패거리 전체(A·B·C) 결정 초안 — 후속 4b-2·4b-3 스펙의 출발점
- [`follow-group.md`](../../specs/follow-group.md) — 와이어·문구·실소켓 통합 선례
- [`mail.md`](../../specs/mail.md)·[`bulletin-boards.md`](../../specs/bulletin-boards.md) — composer·저장소 주입·레인 선례
- [`vote-ballot.md`](../../specs/vote-ballot.md) — 운영 CLI 선례
- [`character-flags.md`](../../specs/character-flags.md) — `family`·`familyRecall` 거울
- [`movement-rooms.md`](../../specs/movement-rooms.md) — 패거리 방 게이트·귀환
- [`combat.md`](../../specs/combat.md) — PvP 게이트 `checkWar` seam
- [`info-commands.md`](../../specs/info-commands.md) — 누구 목록 W5
- [`transport-protocol.md`](../../specs/transport-protocol.md)·[`command-line-verbs.md`](../../specs/command-line-verbs.md)
- [`save-policy.md`](../../specs/save-policy.md) — `$set` flush와 미영속 스냅샷(D3 근거)
