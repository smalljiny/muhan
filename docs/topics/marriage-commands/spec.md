# 결혼 — 결혼(청혼·성혼)·이혼·사랑말과 기혼 상태 소비처 Spec

**Status**: Draft
**Date**: 2026-12-22
**Author**: @mario
**Issue**: #37 (partial)

> **Scope**: 에픽 #37 토픽 4c(결혼)의 첫 갈래 `marriage-commands`. 원본 명령 셋 — 결혼(`marriage`, 청혼과 성혼 2단계)·이혼(`divorce`, 신청과 수락 2단계)·사랑말(`m_send`)(`command11.c:1112-1339`) — 과 기혼 상태(PMARRI)를 읽는 이식된 소비처 둘(결혼 전용 방어구 착용 게이트 `command3.c:105-109·329-333`, 봐 기혼자 줄 `command2.c:178-181·240-243`)을 다룬다. 나이(25세)는 develop에 병합된 누적 접속 시간 `playedSeconds`와 `ageFromPlayedSeconds`(#400, [`play-time-age.md`](../../specs/play-time-age.md))를 쓴다. 초대(`invite`, `command12.c:337-427`)와 개인 집(RONMAR 방·집 번호 `daily[DL_MARRI]`·초대 명단·접속 재배치)은 결혼 상태와 무관한 별도 체계라 후속 4c-2 `private-house-invite`로 나눈다(§1.3). 감정표현 `청혼`은 이미 이식됐다(`socialActions.ts`).

## 1. Overview

### 1.1 Background

포트에는 결혼 데이터·명령이 없다. 입력란 동사 `결혼`·`사랑말`·`이혼`·`초대`는 동사 행만 있고 handler가 없다(`client/commandLine/oracleVerbTable.ts:252-257`, passthrough). 기혼 상태를 읽는 착용 게이트는 `married: false` 고정이다(`server/items/wearActor.ts:10·23`, [`items-equipment.md`](../../specs/items-equipment.md) E6 보류 필드).

#### 1.1.1 원본 자료 구조

| 항목 | 원본 | 비고 |
|---|---|---|
| 기혼 | 플래그 PMARRI(60, `mtype.h:405`) | 플레이어 파일에 저장된다 |
| 청혼 대기 | 플래그 PRDMAR(61, `mtype.h:406`) + `key[2] = "m" + 상대 이름` | 청혼한 쪽에만 켜진다. 상대 이름을 같은 칸에 적는다 |
| 이혼 신청 | 플래그 PRDDIV(40, `mtype.h:385`) | 신청한 쪽에만 켜진다 |
| 배우자 이름 | `key[2]`(`char key[3][20]`, `mstruct.h:115`)에 `"m" + 이름` | 몬스터 키워드 배열을 플레이어에서 재사용한다. 성혼 때 수락자의 칸을 덮어쓰고, 청혼자의 칸은 청혼 때 이미 수락자 이름이다(`:1186-1187·1217-1218`) |
| 결혼식장 | 방 플래그 RMARRI(41, `mtype.h:342`) | 기준 월드에서 방 3299 `예식장` 하나(출구 `밖`→3, `물품판매소`→3297, `금으로 된 문`→11) |
| 나이 | `18 + lasttime[LT_HOURS].interval / 86400` | 포트 `ageFromPlayedSeconds(playedSeconds)` |
| 결혼 전용 방어구 | 물건 플래그 OMARRI(45, `mtype.h:521`) | 기준 월드에서 559 `다이아몬드 결혼반지`(type 5 ARMOR) 하나 |
| 이혼 비용 | 없다 | 결혼·이혼 모두 돈·경험치를 다루지 않는다 |
| (4c-2) 집 번호 | `daily[DL_MARRI].max`(`mtype.h:153` "결혼식 번호"), DM `*set <이름> sp <번호>`(`dm3.c:292-296`) | 결혼과 무관하게 운영자가 준다. RONMAR(40) 방 `special`과 대조. 기준 월드 RONMAR 방 105개(special 0~127) |
| (4c-2) 초대 명단 | `player/invite/invite_<집 번호>` — 한글 이름 최대 10줄, `0` 줄이 끝 | 이동·`go` 게이트와 초대 명령이 읽는다 |

#### 1.1.2 결혼 `marriage`(command11.c:1112-1228)

한 명령이 청혼과 성혼을 겸한다. 같은 판정 사슬을 지나 마지막에 상대의 청혼 대기 상태로 갈린다.

| # | 줄 | 판정·동작 | 문구 |
|---|---|---|---|
| M1 | :1129-1132 | 현재 방이 RMARRI가 아님 | 이곳은 결혼식장이 아닙니다. |
| M2 | :1134-1137 | 본인 나이 < 25 | 당신은 결혼할 수 있는 나이가 아닙니다. |
| M3 | :1138-1142 | 본인 PRDMAR — 청혼을 취소한다(인자·대상과 무관) | 결혼 신청을 취소합니다. |
| M4 | :1143-1146 | 본인 PMARRI | 당신은 이미 결혼했잖아요! |
| M5 | :1148-1151 | 인자 없음 | 누구와 결혼을 하시려고요? |
| M6 | :1153-1158 | `find_who` 실패, 대상 PDMINV, 본인 PBLIND, 대상 PINVIS이고 본인 PDINVI 없음 | 그런 사람을 찾을 수가 없군요. |
| M7 | :1160-1163 | 둘 다 PMALES | 남자끼리 결혼하시려고요? |
| M8 | :1164-1167 | 둘 다 PMALES 아님 | 여자끼리 결혼하시려고요? |
| M9 | :1169-1172 | 대상 나이 < 25 | 그사람은 아직 결혼할 나이가 되지 않았습니다. |
| M10 | :1173-1176 | 대상 PMARRI | 그사람은 이미 결혼한 사람입니다. |
| M11 | :1178-1192 | 대상 PRDMAR 없음 → 본인 PRDMAR + `key[2]` = 대상 | 본인 `당신은 %s님에게 결혼을 신청하였습니다.`, 대상(청록) `%s님이 당신에게 결혼을 신청합니다.` |
| M12 | :1201-1220 | 대상 PRDMAR이고 대상 `key[2]`가 내 이름 → 둘 다 PRDMAR 해제·PMARRI | 본인 `당신은 %s님의 결혼신청을 받아들입니다.`(끝 `\n`), 대상 `%s님이 당신의 결혼신청을 받아들였습니다.`, 전체(`broadcast_all`) `### %s님과 %s님이 결혼을 하였습니다.`(청혼자, 수락자 순) |
| M13 | :1221-1226 | 대상 PRDMAR이고 상대가 다른 사람 | 그사람은 다른 사람과 결혼을 준비중입니다. |

- 자기 자신을 지목하면 M7 또는 M8에 걸린다(성별이 같다).
- 청혼자는 결혼식장에 있어야 하지만, 수락 때 청혼자의 위치는 보지 않는다. 수락자만 결혼식장에 있으면 된다.
- 청혼 대기 중에는 다른 누구와도 성혼할 수 없다(M3이 먼저 취소한다). 그래서 청혼자가 성혼 사이에 다른 사람과 결혼하는 경로가 없다.
- 은신을 풀지 않는다. 문구의 이름은 모두 `%s`(가리지 않는다).

#### 1.1.3 사랑말 `m_send`(command11.c:1235-1274)

| # | 줄 | 판정·동작 | 문구 |
|---|---|---|---|
| S1 | :1246-1249 | PMARRI 아님 | 당신은 결혼하지 않았습니다. |
| S2 | :1251-1256 | 배우자(`key[2]` 이름) `find_who` 실패. 가시성은 보지 않는다 | 당신의 배우자는 지금 이용중이 아닙니다. |
| S3 | :1258-1263 | 본문이 빔(`cut_command`), 255바이트 절단 | 무슨 말을 전하시려고요? |
| S4 | :1264-1269 | 발신 확인 — PLECHO면 반향, 아니면 전달 확인 | `당신은 %M에게 "%s"라고 이야기합니다.` / `%s님에게 말을 전달하였습니다.` |
| S5 | :1271-1272 | 배우자(파랑 34) | `%M%j 당신에게 "%s"라고 이야기합니다.` |

침묵(PSILNC)·실명·이야기 듣기 거부(PIGNOR)·듣기거부 목록을 보지 않는다. 이야기(`command4.c:456-466`)는 침묵을 보고, 수신 문구는 색(빨강 31)만 다르다. 운영자 도청(`broadcast_eaves`)도 없다.

#### 1.1.4 이혼 `divorce`(command11.c:1279-1339)

| # | 줄 | 판정·동작 | 문구 |
|---|---|---|---|
| V1 | :1289-1293 | PRDMAR이고 PMARRI 아님 — 청혼 취소(어디서나) | 결혼 신청을 취소합니다. |
| V2 | :1294-1297 | PMARRI 아님 | 당신은 결혼하지 않았습니다. |
| V3 | :1298-1302 | 본인 PRDDIV — 이혼 신청 취소 | 이혼 신청을 취소합니다. |
| V4 | :1304-1312 | 배우자 `find_who` 실패 + 플레이어 파일 없음(`load_ply < 0`) → 본인 PMARRI·`key[2]` 해제 | 당신의 배우자는 존재하지 않습니다. |
| V5 | :1313-1315 | 배우자 미접속(파일 있음) | 당신의 배우자가 현재 접속중이지 않습니다. |
| V6 | :1318-1324 | 배우자 PRDDIV 없음 → 본인 PRDDIV | 본인 `당신은 당신의 배우자에게 이혼신청을 하였습니다.`, 배우자(청록) `%s님이 당신에게 이혼신청을 하였습니다.` |
| V7 | :1325-1337 | 배우자 PRDDIV → 둘 다 PRDMAR·PMARRI·PRDDIV 해제 | 본인 `당신은 %s님의 이혼신청을 받아들입니다.`, 배우자 `%s님이 당신의 이혼신청을 받아들였습니다.`, 전체(`broadcast`, **잡담 듣기 거부 PNOBRD 제외**) `### %s님과 %s님이 이혼을 하였습니다.`(수락자, 신청자 순) |

- 방·나이·비용 판정이 없다. 배우자가 접속해 있어야 하고(V5), 원본은 오프라인 배우자를 바꾸지 않는다.
- V7은 `key[2]`를 지우지 않는다(PMARRI만 끈다). 다음 청혼이 덮어쓴다.
- V5 경로의 `load_ply`는 읽은 구조체를 풀지 않는다(메모리 누수).

#### 1.1.5 기혼 상태 소비처

| 소비처 | 원본 | 포트 현황 |
|---|---|---|
| 방어구 착용 OMARRI | `command3.c:105-109`(입어), `:329-333`(모두 입어는 조용히 건너뜀) | `items/wear.ts:280`·`equipAll.ts:69-70` 게이트 있음, `wearActor.ts` `married: false` 고정 |
| 봐 기혼자 줄 | `command2.c:178-181`(자신·사람), `:240-243`(사람) — `%s는 %s님과 결혼한 기혼자입니다.`(대명사 PMALES로 `그`/`그녀`), 보는 줄 바로 뒤·묘사 앞 | `ws/handlers/infoLook.ts`·`client/components/describeLookEvent.ts`에 없음 |
| 천리안 사생활 | `magic7.c:361-364` `그 사람의 사생활은 엿볼 수가 없습니다.` | 천리안 미이식(`items/itemSpell.ts:5`) — 범위 밖 |
| 순간이동 추적 | `magic5.c:413-418` | 원본에서 주석 처리 — 동작 없음 |
| DM 상태 표시 | `dm2.c:386` | 범위 밖 |

#### 1.1.6 포트 현황 (develop 713817e8)

| 항목 | 위치 | 상태 |
|---|---|---|
| 나이 | `shared/progression/playTime.ts` `ageFromPlayedSeconds`·`VOTING_AGE`(배럴 `export *`, `shared/index.ts:112`) | 있음 |
| 캐릭터 선택 필드 선례 | `shared/schema/character.ts:228` `playedSeconds` — `EXPECTED_KEYS`(`markCharacterDirty.test.ts:574`)만 1줄 늘었다(커밋 e43e8f98) | — |
| 저장 | write-behind `$set` flush만 있고 `$unset`이 없다(`save-policy.md`) — 지우기는 키 삭제가 아니라 `null` 대입(`family` 선례) | — |
| 이름 유일성 | `characters` `{name:1}` unique(삭제 문서 포함, `characterRepository.ts:63`) — 이름은 재사용되지 않는다 | — |
| 이름 조회 | `mailStore.findActiveByName`(삭제 제외, 라이브 묶음 `mailStore`) | 재사용(D11) |
| 대상 찾기 | `info/whoList.ts` `findWhoTarget`(ASCII 대소문자 무시 완전 일치)·`isFoundByWhois`(M6과 같은 네 조건) | 재사용 |
| 수신자 시점 이름 | `ws/handlers/groupSubject.ts` `nameSeenBy` | 재사용 |
| 전 서버 공지 | `ws/worldNotice.ts` `broadcastWorldNotice`(`refuseNoBroadcast`·`exclude`)·`createWorldAnnouncer`(필터 없음) | 재사용 |
| 감정표현 `청혼` | `shared/protocol/socialActions.ts:23·79·123` | 이식 완료 — 범위 밖 |
| RONMAR 게이트 | `world/moveGates.ts:388-406`·`goGates.ts:163` — 집 번호 0 고정, 초대 없음(D4) | 4c-2 |

### 1.2 Purpose

플레이어가 결혼식장에서 `<이름> 결혼`으로 청혼하고 상대가 같은 명령으로 받아 성혼하며, `<말> 사랑말`로 배우자와 말하고, `이혼`으로 신청·수락해 헤어진다. 판정 순서·문구는 원본 그대로다. 기혼 상태는 저장되어 재접속 뒤에도 남고, 결혼반지(OMARRI) 착용과 봐의 기혼자 줄에 반영된다.

### 1.3 Mergeable Unit Check

#### 토픽 4 갈래 상태

| 갈래 | 범위 | 상태 |
|---|---|---|
| 4a follow-group-commands | 따라·내보내·그룹·그룹말 | 완료 — PR #402 (PROTOCOL 72) |
| 4b-1 family-guild-membership | 패거리 데이터·운영 CLI·가입·허가·탈퇴·추방·조회 | 스펙 확정(713817e8), PROTOCOL 74 가정 |
| 4b-2·4b-3 | 패거리말·공지, 선전포고 | 후속 |
| **4c-1 marriage-commands(이 스펙)** | 결혼·이혼·사랑말, 기혼 저장 필드, 착용 게이트·봐 기혼자 줄 | 이 스펙 |
| 4c-2 private-house-invite(분할 제안) | 집 번호 저장·운영 CLI, 초대, RONMAR 이동·`go` 게이트의 집 번호·초대 명단, 접속 재배치(`player.c:115-117`) | 후속 |

#### 분할 근거

원본 요청 범위(결혼·이혼·초대·사랑말)를 한 PR로 묶으면 독립 배포 가능한 목표가 셋 이상이다(결혼 명령, 개인 집 체계, 운영 CLI). 신호 "3개 이상 독립 배포 가능"에 걸리므로 나눈다.

- 초대는 결혼 상태를 읽지 않는다. 판정은 집 번호(`daily[DL_MARRI].max ≠ 0`)와 RONMAR 방뿐이다(`command12.c:345-355`). 집 번호는 운영자가 `*set sp`로 주며 결혼·이혼이 바꾸지 않는다. RONMAR 설명 "결혼한 사람만 갈수 있음"은 이름일 뿐 게이트는 PMARRI를 보지 않는다(`command2.c:534-549`).
- 4c-2는 이동 게이트(`moveGates.ts`·`goGates.ts`, 원본 순서 검증이 끝난 파일)와 접속 배치를 바꿔 되돌림·회귀 검증 범위가 다르다. 집 번호를 운영자가 주므로 운영 CLI(`ops:house`)와 집 번호 저장(패거리 D3처럼 별도 컬렉션 + 동기 게이트용 캐시)이 따라온다.
- 4c-2 결정 초안(후속 스펙의 출발점): 집 문서 `houses { _id: 집 번호, owner: 이름, invited: 한글 이름[≤10] }`(캐릭터 스키마 불변), 동기 게이트용 표 캐시(패거리 `familyDirectory` 선례), `ops:house assign|revoke`, 초대 명령 `house:invite{name?}`(목록·추가·삭제 토글, 문구 `command12.c:349-424`), 게이트 20을 "집 번호 일치 또는 초대 명단"으로(`command2.c:534-549`·`command6.c:278-291`), 접속 배치 재배치(`player.c:115-117`). special 0인 RONMAR 방 둘(3439·3445)은 원본처럼 집 번호 0(무소유)에게 열린다.

#### 이 갈래의 목표와 결합 근거

목표는 G1(기혼 저장 필드), G2(결혼), G3(이혼), G4(사랑말), G5(소비처 연결), G6(입력란·표시)이다.

- G1 없이 G2~G5는 저장할 곳이 없다. G2 없이 G3·G4·G5는 기혼자가 생기지 않는다. G3 없이 G2는 되돌릴 수 없는 상태를 만든다(원본도 같은 명령 묶음으로 넣었다). G6 없이 G2~G4는 입력란에서 닿을 수 없다. 부분 병합이 동작을 깨는 의존 사슬이다.
- 리뷰가 크기를 문제 삼으면 G5의 봐 기혼자 줄(`info:result` 선택 키, 클라이언트 한 줄)만 뗄 수 있다. 착용 게이트는 한 줄 어댑터라 남긴다.

| 기준 | 판정 |
|---|---|
| 독립 배포 | 된다. 캐릭터 선택 필드 1, 명령 3, 이벤트 3, `chat:notice` kind 2, 봐 선택 키 1, 방 플래그 상수 1. 구버전 클라이언트는 `PROTOCOL_VERSION` 불일치로 핸드셰이크에서 막힌다 |
| 독립 되돌림 | 된다. 필드를 모르는 빌드의 strict 스키마가 `spouseName` 키를 거부하므로 PR 본문 되돌림 안내에 "서버를 내린 뒤 `db.characters.updateMany({}, {$unset: {spouseName: ''}})`, 그다음 되돌린 빌드를 띄운다" 한 줄을 적는다(`playedSeconds` 선례) |
| 다른 PR과 독립 | 된다. 병행 `monster-talk-cast`(#401)·`family-guild-membership`과는 프로토콜 번호·`events.ts` 줄 예산·공유 등록 파일 삽입 줄만 겹친다(§3.9). 두 토픽이 먼저 병합되는 것을 가정해 자리를 잡는다 |

## 2. Goals

- **G1** 캐릭터 선택 필드 `spouseName`(배우자 이름, `null` = 미혼)을 더한다. 기혼 판정은 `spouseName`이 문자열인지로 한다(PMARRI 거울). 청혼 대기(PRDMAR)·이혼 신청(PRDDIV)은 저장하지 않고 프로세스 메모리 원장에 둔다(D2).
- **G2** 결혼 M1~M13을 원본 순서·문구로 재현한다. 성혼은 두 사람의 `spouseName`을 같은 동기 구간에서 서로에게 맞추고, 전 서버 공지(필터 없음)로 알린다.
- **G3** 이혼 V1~V7을 원본 순서·문구로 재현한다. 배우자가 삭제됐으면 본인만 해제한다(V4). 이혼 공지는 잡담 듣기 거부자에게 가지 않는다.
- **G4** 사랑말 S1~S5를 재현한다. 수신은 이벤트 로그 채널 `사랑말`로 따로 거를 수 있다.
- **G5** 결혼 전용 방어구 착용 게이트가 실제 기혼 상태를 읽고, 봐가 자신·사람의 기혼자 줄을 보인다.
- **G6** 입력란 `<이름> 결혼`·`결혼`·`이혼`·`<말> 사랑말`이 와이어 명령을 보내고, 정상 줄은 `bad_payload`를 만들지 않는다.

## 3. Architecture

### 3.1 구성 요소

| 계층 | 파일(새 파일, 테스트 포함 모두 400줄 미만) | 역할 |
|---|---|---|
| shared | `protocol/marriageText.ts` | 원문 문구 표 `MARRIAGE_TEXT`(서버 거부·클라이언트 표시의 단일 출처) |
| shared | `protocol/marriageCommands.ts` | 명령 스키마 셋과 묶음 배열 `MARRIAGE_COMMAND_SCHEMAS` |
| shared | `protocol/marriageEvents.ts` | 이벤트 스키마 셋과 묶음 배열 `MARRIAGE_EVENT_SCHEMAS` |
| shared(기존) | `progression/playTime.ts` | 상수 `MARRIAGE_AGE = 25` 1줄(`VOTING_AGE` 선례) |
| shared(기존) | `schema/character.ts` | 선택 필드 `spouseName` |
| server domain | `marriage/marriageLedger.ts` | `createMarriageLedger()` — 청혼 대기·이혼 신청 원장(§3.3) |
| server domain | `marriage/marriageRules.ts` | 순수 `isMarried`·`judgeMarry`·`judgeDivorce`·`judgeMarriageSay` — 문자열 없이 판정 결과만 |
| server ws | `ws/marriageDeps.ts` | `assembleMarriageDeps(castDeps, combatRegistry, mailStore)` — 원장 1개 생성, 공지 송신기, 이름 조회 |
| server ws | `ws/marriageRegistration.ts` | `registerMarriageHandlers(registry, deps)` — 라우터는 이 한 줄만 부른다(4c-2도 여기에 행을 더한다) |
| server ws | `ws/handlers/marriageMarry.ts`·`marriageDivorce.ts`·`marriageSay.ts` | 결혼 / 이혼 / 사랑말 |
| server ws | `ws/handlers/marriageCommit.ts` | `commitSpouse(deps, live, spouseName)` — 전투상태 hp·mp 되쓰기 → 등록 → 마킹 1회 |
| server(기존) | `world/roomFlags.ts` | 상수 `RMARRI = 41` |
| server(기존) | `items/wearActor.ts` | `married: isMarried(character)` |
| server(기존) | `ws/handlers/infoLook.ts` | 자신·사람 갈래에 `spouse` 선택 키 |
| client | `commandLine/interpretMarriageCommand.ts` | 입력란 해석 `interpretMarriageCommand`·`interpretMarriageSay`, `MARRIAGE_LOCAL_REJECT` |
| client | `components/describeMarriageEvent.ts` | 표시 문구 |

### 3.2 저장 — `spouseName`

```text
characters.spouseName?: string(1..CHARACTER_NAME_MAX) | null   // 키 부재·null = 미혼
```

- 원본 `key[2]`의 `"m" + 이름`을 이름 그대로 둔다. 이름은 삭제 문서를 포함해 유일하고 바뀌지 않으므로 배우자를 가리키기에 충분하다(D1).
- 스칼라라 `snapshotCharacter`의 복사 목록을 고치지 않는다. `markCharacterDirty.test.ts` `EXPECTED_KEYS`에 `'spouseName'` 1줄(`'spells'` 뒤, 정렬 순서)을 더한다. `SNAPSHOT_KEYS`(`reconnectRevert.testutil.ts:123`)는 시드가 싣는 키만 대조하므로 바뀌지 않는다. `characterPatchSchema`(`repo/characterSchemas.ts:27`)는 `characterSchema.partial()`이라 자동으로 따라온다.
- 해제는 `null` 대입이다(`$unset` 경로가 없다). `schemaVersion`·backfill을 바꾸지 않는다.
- 쓰는 곳은 결혼 성혼(두 사람), 이혼 수락(두 사람), 이혼 V4(본인)뿐이고 모두 **라이브 캐릭터**다. 오프라인 문서를 쓰지 않으므로 라이브 사본의 `$set` flush와 경쟁하지 않는다([`save-policy.md`](../../specs/save-policy.md), 패거리 D3과 같은 이유).
- `isMarried(c) = typeof c.spouseName === 'string'`(server `marriage/marriageRules.ts`).

### 3.3 청혼·이혼 신청 원장 — `marriage/marriageLedger.ts`

```ts
interface MarriageLedger {
  proposalOf(characterId): string | undefined      // 청혼 상대 characterId (PRDMAR + key[2])
  propose(characterId, targetId): void
  cancelProposal(characterId): boolean              // 있었으면 true
  hasDivorceRequest(characterId): boolean           // PRDDIV
  requestDivorce(characterId): void
  cancelDivorce(characterId): boolean
  clear(characterId): void                          // 청혼·이혼 신청 모두 해제
}
```

- 프로세스 메모리 Map·Set이고 키는 캐릭터 id다. **세션 종료에 지우지 않는다** — 원본 PRDMAR·PRDDIV는 저장 플래그라 재접속 뒤에도 남는다. 재접속은 같은 프로세스 안에서 그대로 이어지고, 서버 재시작에만 사라진다(알려진 차이, D2).
- 청혼 상대는 이름이 아니라 id로 적는다. 수락 판정(M12)은 "대상의 청혼 상대 id = 내 id"다. 이름이 유일·불변이라 원본 `strcmp(ply->name, key[2]+1)`과 같은 결과다.
- `assembleMarriageDeps`가 1개 만들어 세 핸들러가 같은 참조를 쓴다. 세션 수명주기 훅이 없으므로 `plugin.ts`·`worldNoticeWiring.ts`·`liveWorldWiring.ts`를 건드리지 않는다.

### 3.4 서버 흐름

공통: `resolveLiveScope`(라이브·방 없으면 `error{internal}`) → 행위자 flags 1회 합성 → 판정 → 적용. 거부는 `MARRIAGE_TEXT` 원문의 `error{rule_rejected}` 1건이고 `id`를 반향한다. 은신을 풀지 않는다. 결과 이벤트는 상태 이벤트라 correlationId를 싣지 않는다(follow-group 선례).

**결혼 `marriage:marry{target}`** — 전 구간 동기(await 없음)라 레인이 필요 없다.

1. 대상 해석: `target !== ''`이면 `findWhoTarget(liveRegistry.list(), target)`(유예 중 포함)과 대상 flags 합성. 해석은 부수효과가 없어 판정 전에 해도 순서가 바뀌지 않는다.
2. `judgeMarry({ roomFlags, actor: { age, male, married, flags }, target?: { id, age, male, married, flags }, ledger 조회 })` → M1·M2 → M3(청혼 있으면 `cancelProposal`, `marriage:result{proposalCancelled}`) → M4 → M5(`target === ''`) → M6(`!target || !isFoundByWhois(actorFlags, targetFlags)`) → M7·M8(`gender === MALE`) → M9·M10 → M11/M12/M13.
3. M11: `ledger.propose(actor, target)` → 대상 `marriage:notice{proposalReceived, name}` → 본인 `marriage:result{proposed, name}`.
4. M12: `ledger.clear` 두 사람 → `commitSpouse(행위자, 대상 이름)`·`commitSpouse(대상, 행위자 이름)` → 대상 `marriage:notice{proposalAccepted, name}` → `announce(chat:notice{married, first: 청혼자, second: 수락자}, exclude 행위자)` → 본인 반환 `[marriage:result{accepted, name}, chat:notice{married}]`(원본 순서: 본인 → 상대 → 전체).

**이혼 `marriage:divorce`**

1. `judgeDivorce` → V1(청혼 취소, 위치·나이 무관) → V2 → V3(`cancelDivorce`) → 배우자 해석: `findWhoTarget(live, spouseName)`(가시성 안 봄).
2. 배우자가 라이브에 있고 그 `spouseName`이 내 이름이면 V6/V7. **라이브 배우자의 `spouseName`이 내 이름이 아니면** V4로 본다(불일치 복구, D6).
3. 배우자가 라이브에 없으면 `findActiveByName(spouseName)`을 await한다. await 뒤 라이브를 다시 읽고 **1단계부터 동기로 재판정**한다(조회 결과는 "존재함/없음" 입력으로만 쓴다). 없음 → V4: `commitSpouse(본인, null)`, `marriage:result{spouseGone}`. 있음 → V5 거부.
4. V6: `requestDivorce(본인)` → 배우자 `marriage:notice{divorceReceived, name}` → 본인 `marriage:result{divorceRequested}`.
5. V7: `ledger.clear` 두 사람 → `commitSpouse` 두 사람 `null` → 배우자 `marriage:notice{divorceAccepted, name}` → `broadcastWorldNotice(…, { refuseNoBroadcast: true, exclude: 행위자 })` → 본인 반환 `[marriage:result{divorced, name}, (본인 noBroadcast가 아니면) chat:notice{divorced, first: 수락자, second: 신청자}]`.

**사랑말 `marriage:say{text}`**

1. S1(미혼) → S2(`findWhoTarget(live, spouseName)`, 가시성 안 봄, 연결 없음·유예 중이면 송신만 사라진다) → S3(`normalizeChatText(text) === ''`).
2. 배우자에게 `marriage:said{direction:'received', name: <배우자가 보는 행위자 이름>, text}`, 본인 반환 `marriage:said{direction:'sent', name: <행위자가 보는 배우자 이름>, text}`. 이름은 `nameSeenBy(subject, observerId, observerFlags)`(대상 먼저, 관찰자 나중) 시그니처로 구한다.
3. 침묵·실명·이야기 듣기 거부·듣기거부 목록을 보지 않는다(D7).

**`commitSpouse`**: 등록 전투상태가 있으면 `applyVitals`로 현재 hp·mp를 얹은 문서에 `spouseName`을 대입해 `liveRegistry`에 등록하고 `markCharacterDirty` 1회(누적 접속 시간 `tick` 선례 — 되쓰지 않으면 낡은 문서 hp가 저장된다). 전투상태 재조립은 하지 않는다(`spouseName`은 전투 입력이 아니다).

**소비처**

- `toWearActor`의 Pick에 `'spouseName'`을 더하고 `married: isMarried(character)`. 이혼해도 이미 입은 결혼반지는 벗기지 않는다(원본도 착용 시점에만 본다).
- `infoLook.ts` `selfResult`·`playerResult`: 기혼이면 `spouse: character.spouseName`을 싣는다(미혼은 키 없음). 몬스터 갈래는 싣지 않는다.

### 3.5 와이어 (PROTOCOL = 병합 직전 develop + 1)

메시지 형태는 이 절이 기준이고 번호 이력은 [`transport-protocol.md`](../../specs/transport-protocol.md)에 둔다. 스키마는 모두 strict다.

```text
marriage:marry    { target: string(0..CHARACTER_NAME_MAX), id? }   // '' 허용 — M1~M4가 M5보다 먼저
marriage:divorce  { id? }
marriage:say      { text: string(0..CHAT_TEXT_MAX), id? }          // '' 허용 — S1·S2가 S3보다 먼저

marriage:result   { result: { kind: 'proposed', name } | { kind: 'proposalCancelled' }
                    | { kind: 'accepted', name } | { kind: 'divorceRequested' }
                    | { kind: 'divorceCancelled' } | { kind: 'divorced', name } | { kind: 'spouseGone' } }
marriage:notice   { notice: { kind: 'proposalReceived', name } | { kind: 'proposalAccepted', name }
                    | { kind: 'divorceReceived', name } | { kind: 'divorceAccepted', name } }
marriage:said     { direction: 'sent' | 'received', name: characterName | null, text }   // null = 가려진 이름
chat:notice kind  married { first, second } · divorced { first, second }
info:result look  creature.spouse?: characterName                                         // 선택 키, 미혼·몬스터는 없음
```

- `name`은 `characterNameSchema`(이름 금지 문자 refine), `text`는 채팅 본문 스키마(`CHAT_TEXT_MAX`, 금지 문자 refine)를 쓴다.
- `result.kind`·`notice.kind`는 판별 union이라 4c-2가 variant를 더할 수 있다.
- `marriage:result`는 transient 오류를 해제하고 `marriage:notice`·`marriage:said`는 해제하지 않는다. 셋 모두 전투 로그 대상이 아니다. 스트림 채널은 `marriage:said` → `marriage`(라벨 `사랑말`), 나머지 → `game`이다.
- 등록: `marriageCommands.ts`·`marriageEvents.ts`가 묶음 배열(`as const` 튜플)을 내보내고 `commands.ts`·`events.ts`는 import 1줄과 펼침 1줄(끝 주석)만 더한다(D12).
- `chat:notice`의 새 kind는 `chatEvents.ts`에 더한다(그 파일 머리말 "토픽 4가 kind를 더해도 바깥 variant·분류표는 그대로다").
- `spouse`는 선택 키라 기존 봐 픽스처·빌더가 그대로 통과한다(`title` 선택 키 v65 선례).

### 3.6 문구 — `MARRIAGE_TEXT`

`n`은 이름, `m`은 이름 또는 `누군가`, `t`는 본문이다. 원문 띄어쓰기를 그대로 둔다. 색(청록·파랑)은 옮기지 않는다.

| 키 | 문구 | 원본 |
|---|---|---|
| `notWeddingHall` | 이곳은 결혼식장이 아닙니다. | command11.c:1130 |
| `tooYoung` | 당신은 결혼할 수 있는 나이가 아닙니다. | :1135 |
| `proposalCancelled` | 결혼 신청을 취소합니다. | :1139·:1290 |
| `alreadyMarried` | 당신은 이미 결혼했잖아요! | :1144 |
| `noTarget` | 누구와 결혼을 하시려고요? | :1149 |
| `notFound` | 그런 사람을 찾을 수가 없군요. | :1156 |
| `bothMale`·`bothFemale` | 남자끼리 결혼하시려고요? · 여자끼리 결혼하시려고요? | :1161·:1165 |
| `targetTooYoung` | 그사람은 아직 결혼할 나이가 되지 않았습니다. | :1170 |
| `targetMarried` | 그사람은 이미 결혼한 사람입니다. | :1174 |
| `proposed(n)` | 당신은 ${n}님에게 결혼을 신청하였습니다. | :1179 |
| `proposalReceived(n)` | ${n}님이 당신에게 결혼을 신청합니다. | :1188-1189 |
| `accepted(n)` | 당신은 ${n}님의 결혼신청을 받아들입니다. | :1204 |
| `proposalAccepted(n)` | ${n}님이 당신의 결혼신청을 받아들였습니다. | :1205-1206 |
| `marriedNotice(a, b)` | ### ${a}님과 ${b}님이 결혼을 하였습니다. | :1214 |
| `targetEngaged` | 그사람은 다른 사람과 결혼을 준비중입니다. | :1223 |
| `notMarried` | 당신은 결혼하지 않았습니다. | :1247·:1295 |
| `spouseAway` | 당신의 배우자는 지금 이용중이 아닙니다. | :1254 |
| `sayEmpty` | 무슨 말을 전하시려고요? | :1261 |
| `saidSent(m, t)` | 당신은 ${m}에게 "${t}"라고 이야기합니다. | :1265 |
| `saidReceived(m, t)` | ${m}이(가) 당신에게 "${t}"라고 이야기합니다. | :1271 |
| `divorceCancelled` | 이혼 신청을 취소합니다. | :1299 |
| `spouseGone` | 당신의 배우자는 존재하지 않습니다. | :1309 |
| `spouseOffline` | 당신의 배우자가 현재 접속중이지 않습니다. | :1314 |
| `divorceRequested` | 당신은 당신의 배우자에게 이혼신청을 하였습니다. | :1319 |
| `divorceReceived(n)` | ${n}님이 당신에게 이혼신청을 하였습니다. | :1321-1322 |
| `divorced(n)` | 당신은 ${n}님의 이혼신청을 받아들입니다. | :1326 |
| `divorceAccepted(n)` | ${n}님이 당신의 이혼신청을 받아들였습니다. | :1327-1328 |
| `divorcedNotice(a, b)` | ### ${a}님과 ${b}님이 이혼을 하였습니다. | :1335-1336 |
| `spouseLine(p, n)` | ${p}는 ${n}님과 결혼한 기혼자입니다. | command2.c:179·:241 |
| (착용 거부) | 기존 `married-only` 문구 그대로 | command3.c:107 |

`%M%j`("1")는 이야기 수신 문구 선례대로 `이(가)`로 그린다(`describeChatEvent.ts:33`).

### 3.7 입력란·표시

| 입력 | 결과 |
|---|---|
| `<이름> 결혼`(첫 인자만, 서수는 보지 않는다) | `marriage:marry{target}` |
| `결혼` | `marriage:marry{target: ''}` — 서버가 M1~M5 순서로 판정한다 |
| `이혼`(인자는 보지 않는다) | `marriage:divorce` |
| `<말> 사랑말` | `marriage:say{text}` — 동사 앞 원문(`chatHeadOf`), 빈 본문도 보낸다 |
| `CHAT_TEXT_MAX`를 넘는 사랑말 | 로컬 거부 "너무 깁니다."(그룹말 선례, 원본 255바이트 절단 대신) |
| `CHARACTER_NAME_MAX`를 넘는 결혼 대상 | 로컬 거부 `notFound`(서버도 찾지 못한다) |

- 해석 진입: `interpretCommandLine`의 `HANDLERS`에 `marriage`·`divorce` 행, `handlerName === 'm_send'` 분기 1줄(`gtalk` 선례).
- 표시: `describeMarriageEvent`가 `MARRIAGE_TEXT`로 그린다. `describeSocialEvent`에 `married`·`divorced` case. `describeLookEvent`는 첫 줄(`봅니다`) 바로 뒤에 `spouse`가 있으면 `spouseLine(그|그녀, spouse)`를 넣는다(원본 :178 위치).
- 채널: `streamChannel.ts`의 `CHAT_STREAM_CHANNELS`에 `{ id: 'marriage', label: '사랑말' }`(그룹말 뒤), `'marriage:said': 'marriage'`. `ChannelFilter.tsx`는 표를 따라 그리므로 고치지 않는다. 저장된 숨김 집합에 없는 새 채널은 보임으로 시작한다.

### 3.8 원본과의 알려진 차이

| 차이 | 원본 | 포트 |
|---|---|---|
| 청혼·이혼 신청 수명 | 플레이어 파일 플래그라 재부팅에도 남는다 | 프로세스 메모리 원장. 재접속에는 남고 서버 재시작에 사라진다(D2) |
| 배우자 저장 | 몬스터 키워드 칸 `key[2]`에 `"m"+이름`, 이혼 뒤에도 남는다 | `spouseName`, 이혼 때 `null` |
| 라이브 배우자 불일치 | 상대가 나를 배우자로 보지 않아도 이혼 신청만 오가고 풀 수 없다 | V4처럼 본인만 해제한다(D6) |
| 사랑말 발신 확인 | PLECHO면 반향, 아니면 `%s님에게 말을 전달하였습니다.` | 반향 문구 고정(이야기 선례 — 새 캐릭터는 PLECHO가 켜진 채 만들어지고 포트는 반향 설정을 옮기지 않는다) |
| 사랑말 길이 | 255바이트 절단 | 상한 초과는 로컬 거부 |
| 색 | 청혼·이혼 신청 통지 청록, 사랑말 파랑 | 색 없음, 사랑말은 채널로 구분 |
| 수락 문구 끝 줄바꿈 | `받아들입니다.\n`(빈 줄) | 빈 줄을 그리지 않는다 |
| 성혼·이혼 공지의 본인 | 전체 방송에 포함 | 본인 응답에 실어 같은 순서로 받는다(이혼은 본인 잡담 듣기 거부면 싣지 않는다) |
| V5의 `load_ply` | 구조체를 풀지 않는다 | 이름 조회만 한다 |
| 영문 이름 | `find_who`가 그대로 비교 | `findWhoTarget`의 ASCII 대소문자 무시 |
| 끊긴 배우자 | `find_who`가 찾는다 | 라이브 레지스트리(유예 중 포함)로 찾고 송신은 사라진다(패거리 D9 선례) |

### 3.9 공유 파일 자리·동결·줄 수

**삽입 자리**: 같은 #37 계열인 **패거리(family) 항목 바로 뒤**다. 패거리(`family-guild-membership`)가 group 항목 바로 뒤에 들어가므로 결혼은 그 다음이다. 패거리가 아직 병합되지 않았으면 group 항목 바로 뒤(패거리가 들어갈 자리 다음)로 잡고, 패거리가 나중에 병합되며 생기는 충돌은 "패거리 → 결혼" 순서로 둘 다 남긴다. 병행 `monster-talk-cast`(#401)는 대화(talk) 근처라 자리가 떨어진다. 행 번호는 develop 713817e8 실측(패거리 미병합)이고 착수 때 다시 잰다.

| 파일 | 이 토픽 자리 |
|---|---|
| `packages/shared/src/protocol/commands.ts` | import `familyCommands` 뒤(현재 `groupCommands` :20 뒤) 1줄, union의 패거리 펼침 줄 뒤(현재 `groupCommands.groupSayCommandSchema,` :766 뒤) 펼침 1줄 |
| `packages/shared/src/protocol/events.ts` | import `familyEvents` 뒤(현재 `groupEvents` :60 뒤) 1줄, union의 패거리 펼침 줄 뒤(현재 `groupEvents.groupNoticeEventSchema,` :760 뒤) 펼침 1줄 |
| `packages/shared/src/protocol/index.ts` | 패거리 export 블록 뒤(현재 `} from './groupEvents.js'` :419 뒤) export 블록 셋(문구·명령·이벤트) |
| `packages/shared/src/protocol/chatEvents.ts` | 패거리 kind(`familyJoined`·`familyLeft`) 뒤(현재 `statUpgrade` :192-195 뒤) kind 2 |
| `packages/shared/src/protocol/infoEvents.ts` | 봐 생물 `equipment`(:146-148) 뒤 `spouse` 선택 키 + 주석 |
| `packages/shared/src/protocol/version.ts` | 이력 문단 끝 + `PROTOCOL_VERSION`(:112) |
| `packages/shared/src/progression/playTime.ts` | `VOTING_AGE`(:13) 뒤 2줄 |
| `packages/shared/src/schema/character.ts` | `playedSeconds`(:228) 뒤 주석 2 + 1줄 |
| `packages/server/src/world/roomFlags.ts` | `RONMAR`(파일 끝) 뒤 주석 1 + 1줄 |
| `packages/server/src/world/markCharacterDirty.test.ts` | `EXPECTED_KEYS`의 `'spells',` 뒤 1줄 |
| `packages/server/src/items/wearActor.ts` | import 1줄, Pick·`married`·머리 주석 |
| `packages/server/src/ws/handlers/infoLook.ts` | `selfResult`·`playerResult` 끝 펼침 1줄씩 + 도우미 |
| `packages/server/src/ws/router.ts` | import 패거리 뒤(현재 `GroupHandlerDeps` :73 뒤) 2줄, 필드 패거리 뒤(현재 `group?` :239-240 뒤) 주석 1 + 1줄, 등록 패거리 줄 뒤(현재 `group` 블록 :461-466 뒤) `if (deps?.marriage !== undefined) registerMarriageHandlers(registry, deps.marriage)` 1줄 |
| `packages/server/src/ws/commandRegistryDeps.ts` | import 패거리 뒤(현재 `assembleGroupDeps` :30 뒤) 1줄, 패거리 블록 뒤(현재 `group:` :153-158 뒤) `marriage: assembleMarriageDeps(wiring.castDeps, wiring.attackDeps.combatRegistry, wiring.mailStore),` 1줄. Pick은 그대로(`castDeps`·`attackDeps`·`mailStore`가 이미 있다) |
| `packages/client/src/commandLine/interpretCommandLine.ts` | import 패거리 뒤(현재 `interpretGroupCommand` :32 뒤) 1줄, `HANDLERS`의 `group` 행(:144) 뒤 2행, `gtalk` 분기(:178) 뒤 `m_send` 분기 1줄 |
| `packages/client/src/components/describeEvent.ts` | import 패거리 뒤(현재 `describeGroupEvent` :175 뒤) 1줄, 패거리 분기 뒤(현재 `groupText` 분기 :307-308 뒤) 2줄 |
| `packages/client/src/components/describeSocialEvent.ts` | 패거리 kind case 뒤(현재 `statUpgrade` :80 뒤) case 2 |
| `packages/client/src/components/describeLookEvent.ts` | `describeCreature` 첫 줄 뒤 1~2줄 + 문구 import |
| `packages/client/src/components/streamChannel.ts` | `group` 채널(:19) 뒤 1행, `'group:said'`(:48) 뒤 1행, `case 'group:said':`(:73) 뒤 `case 'marriage:said':` 분기(Prettier 기준 2행) |
| `packages/client/src/components/combatLogFilter.ts`·`transport/errorLifetime.ts` | 패거리 행 뒤(현재 `'group:notice'` :205·:273 뒤) 주석 1 + 3행 |

**동결 파일(merge-base 대비 diff 0)**: `packages/server/src/world/moveGates.ts`·`goGates.ts`·`recall.ts`·`hexFlags.ts`(RONMAR 게이트는 4c-2), `packages/server/src/ws/plugin.ts`(749줄)·`worldNoticeWiring.ts`·`followGroupWiring.ts`·`mailNoticeWiring.ts`·`playTimeWiring.ts`·`liveWorldWiring.ts`·`liveWorldWiringBundle.ts`·`sessionLifecycle.ts`·`fsm/**`, `packages/server/src/index.ts`(새 저장소·컬렉션 없음), `packages/server/src/ws/reconnectRevert.testutil.ts`(`SNAPSHOT_KEYS`)·`reconnectRevert.regression.test.ts`, `packages/server/src/world/markCharacterDirty.ts`(스칼라라 복사 목록 불변), `packages/server/src/repo/**`(`characterPatchSchema`는 파생), `packages/server/src/save/**`, `packages/server/src/character/personalityFlags.ts`·`flags.ts`, `packages/server/src/items/wear.ts`·`equipAll.ts`·`flags.ts`, `packages/server/src/group/**`·`family/**`·`vote/**`, `packages/server/src/combat/**`, `packages/server/src/mail/**`(`MailStore` 타입만 import), `packages/server/src/ws/handlers/tell.ts`·`groupTalk.ts`·`groupSubject.ts`·`statUpgrade.ts`, `packages/server/src/ws/worldNotice.ts`, `packages/server/src/info/whoList.ts`, `packages/shared/src/protocol/chatText.ts`·`socialActions.ts`·`groupEvents.ts`·`mailEvents.ts`(우편 대체 규칙이 발동하면 `mailEvents.ts`만 예외 — 아래), `packages/port/**`, `data/world/**`, `packages/client/src/commandLine/oracleVerbTable.ts`(동사 행이 이미 있다)·`tokenizeCommandLine.ts`·`resolveVerb.ts`·`composer.ts`(대화형 단계 없음), `packages/client/src/components/ChannelFilter.tsx`·`legacyPad.ts`·`EventLog.tsx`(여러 줄 이벤트 없음), `docs/specs/save-policy.md`·`play-time-age.md` 본문(나이 소비자 표의 결혼 행 상태 칸만 갱신).

키 가드 전수 검증: `grep -rn "EXPECTED_KEYS\|SNAPSHOT_KEYS" packages --include='*.ts'` → 정의는 `markCharacterDirty.test.ts:574`·`reconnectRevert.testutil.ts:123` 둘뿐이다. 앞쪽만 `'spouseName'` 1줄이 늘고, 뒤쪽은 시드가 키를 싣지 않아 그대로다. `grep -rln "'playedSeconds'" packages --include='*.ts'`의 다른 결과(투표 규칙·누적 원장·물약 테스트)는 캐릭터 키 목록이 아니다.

**기존 파일 줄 수 상한**(B = merge-base 줄 수. 괄호 안은 develop 713817e8 실측과 패거리 병합 뒤 예상, 코드 상한 800):

| 파일 | B (실측 → 패거리 뒤) | 상한 |
|---|---|---|
| `packages/shared/src/protocol/events.ts` | 798 → 800 | B + 2. 넘으면 아래 우편 묶음 대체로 B − 3 |
| `packages/shared/src/protocol/commands.ts` | 786 → 788 | B + 2 |
| `packages/shared/src/protocol/index.ts` | 482 → 512 | B + 25 |
| `packages/shared/src/protocol/chatEvents.ts` | 197 → 209 | B + 12 |
| `packages/shared/src/protocol/infoEvents.ts` | 229 → 232 | B + 3 |
| `packages/shared/src/protocol/version.ts` | 112 → 116 | B + 4 |
| `packages/shared/src/protocol/version.test.ts`·`index.test.ts` | — | B + 0(숫자만) |
| `packages/shared/src/progression/playTime.ts` | 26 | B + 2 |
| `packages/shared/src/schema/character.ts` | 231 | B + 3 |
| `packages/server/src/world/roomFlags.ts` | — | B + 3 |
| `packages/server/src/world/markCharacterDirty.test.ts` | — | B + 1 |
| `packages/server/src/items/wearActor.ts` | 39 | B + 3 |
| `packages/server/src/ws/handlers/infoLook.ts` | 315 | B + 10 |
| `packages/server/src/ws/router.ts` | 601 → 606 | B + 5 |
| `packages/server/src/ws/commandRegistryDeps.ts` | 161 → 166 | B + 3 |
| `packages/client/src/commandLine/interpretCommandLine.ts` | 187 → 190 | B + 4 |
| `packages/client/src/components/describeEvent.ts` | 754 → 757 | B + 3 |
| `packages/client/src/components/describeSocialEvent.ts` | 89 → 99 | B + 8 |
| `packages/client/src/components/describeLookEvent.ts` | 181 | B + 4 |
| `packages/client/src/components/streamChannel.ts` | 96 | B + 4 |
| `packages/client/src/components/combatLogFilter.ts`·`transport/errorLifetime.ts` | 218 → 224 · 301 → 307 | B + 4 |
| `packages/client/src/components/combatLogFilter.test.ts`·`transport/errorLifetime.test.ts`·`streamChannel.test.ts` | — | B + 12 |
| `docs/specs/transport-protocol.md` | 971 → 972 | B + 2(상단 행 1, 결정 표 행 1) |
| `docs/specs/command-line-verbs.md` | 199 → 207 | B + 5 |
| `docs/specs/persistence.md` | 223 | B + 1 |
| `docs/specs/social-chat.md`·`social-chat-ui.md` | — | B + 2 · B + 1 |
| `docs/specs/items-equipment.md` | 610 | B + 0(두 줄 수정) |
| `docs/specs/info-commands.md` | 402 → 404 | B + 1 |
| `docs/glossary.md` | 178 → 183 | B + 4 |

- **`events.ts` 예산과 우편 묶음 대체**: 패거리 병합 뒤 800줄이라 이 토픽의 +2가 상한을 넘는다. 그러면 이 토픽이 우편 이벤트 5행과 주석(현재 :749-754, 6줄)을 `mailEvents.ts`의 묶음 배열 `MAIL_EVENT_SCHEMAS`(`as const`, 다섯 스키마 순서 그대로) 펼침 1줄(끝 주석 포함)로 바꿔 5줄을 되찾는다 — 800 + 2 − 5 = 797. union 구성원과 순서가 같아 와이어·테스트가 바뀌지 않는다(패거리 스펙 §3.10 규칙, `git show 713817e8:docs/topics/family-guild-membership/spec.md`). `mailEvents.ts`(42줄)에는 배열 export 몇 줄만 더한다. 우편 묶음이 이미 다른 토픽에 의해 대체돼 있으면 같은 규칙을 게시판 이벤트 6행과 주석(`boardEvents.BOARD_EVENT_SCHEMAS`, 7줄 → 1줄)에 적용한다. 패거리가 아직 병합되지 않았으면 798 + 2 = 800이라 대체하지 않는다.
- `commands.ts`는 788 + 2 = 790이라 대체가 필요 없다. 넘치면 같은 규칙을 우편 명령에 적용한다.
- 새 이벤트 셋·명령 셋은 개별 행으로 넣지 않는다(묶음 배열, D12). 4c-2는 묶음 배열에 원소를 더하므로 `commands.ts`·`events.ts`·`router.ts`를 다시 고치지 않는다.

**기존 테스트 파일 수정 예외** — 버전 숫자(`version.test.ts` 이름·단언, `index.test.ts`), `EXPECTED_KEYS` 1줄, 이벤트 타입 전수 표(`combatLogFilter.test.ts` `EXPECTED`·`FIXTURES`, `streamChannel.test.ts` `EXPECTED`와 채널 목록, `errorLifetime.test.ts` 갱신·비갱신 목록), `wearActor.test.ts`의 "married는 항상 false" 단언(기혼·미혼 두 케이스로 교체), 우편 묶음 대체가 발동하면 `mailEvents` 관련 단언 없음(구성원 불변). 수정한 파일과 사유를 PR 본문에 적는다.

**프로토콜 번호**: 병합 직전 develop + 1이다(지금 develop 73. #401과 패거리가 둘 다 먼저 병합되면 76). 늦게 병합되는 쪽이 develop을 병합한 뒤 develop + 1로 다시 매긴다 — `transport-protocol.md` 상단 "직전 bump" 행은 맨 앞 단어만 "그 전 bump"로 바꾸고 새 "직전 bump" 행을 그 위에 더하며 아래 이력은 보존하고, `version.ts` 이력은 앞선 문단을 남기고 새 문단을 더한다. 숫자는 `version.ts`·`version.test.ts`·`index.test.ts`·`transport-protocol.md`(상단 행·결정 표 행)를 함께 고친다.

**병행 토픽과 겹치는 지점**

| 파일 | #401 monster-talk-cast | 패거리 4b-1 | 이 토픽 | 처리 |
|---|---|---|---|---|
| 번호 4종 | 74 가정 | 74 가정 | develop + 1 | 위 재번호 규칙 |
| `events.ts`·`commands.ts` | 건드리지 않음(그 스펙 §3.9 동결) | group 뒤 펼침 1줄씩 | 패거리 뒤 펼침 1줄씩 + 필요 시 우편 대체 | 위 예산 규칙 |
| `chatEvents.ts`·`describeSocialEvent.ts` | 없음 | kind 2 | 패거리 kind 뒤 kind 2 | 충돌 나면 패거리 → 결혼 순서로 둘 다 남긴다 |
| `index.ts`·`describeEvent.ts`·`router.ts`·`commandRegistryDeps.ts`·`interpretCommandLine.ts`·`combatLogFilter.ts`(.test)·`errorLifetime.ts`(.test) | talk 근처 또는 없음 | group 뒤 | 패거리 뒤 | 같음 |
| `infoEvents.ts` | 없음 | who `familyName` | 봐 `spouse` | 자리가 떨어진다 |
| `shared/schema/**` | 없음 | 동결 | `character.ts` 1필드 | 패거리가 건드리지 않아 충돌 없음 |
| `docs/specs/command-line-verbs.md` passthrough 표(:155) | 없음 | 패거리 일곱 handler 삭제 | `marriage`·`divorce`·`m_send` 삭제(`invite`·`family_talk`·`family_news`·`call_war`는 남김) | 같은 행을 고치므로 나중 쪽이 남은 목록으로 다시 쓴다 |

### 3.10 테스트 계획

- **원본 줄 번호 대조 표**: `marriage/marriageRules.test.ts`가 M1~M13·V1~V7·S1~S3을 행마다 한 케이스로 고정한다. 각 판정은 선행 판정을 모두 통과하는 입력으로 검증한다(다층 가드 원칙 — 예: M9는 결혼식장·나이 25 이상·청혼 대기 없음·미혼·대상 있음·가시·이성인 입력). 경계: 나이 24세 마지막 초(`7×86400 − 1`)와 25세 첫 초(`7×86400`), 자기 자신 지목(M7·M8), 성별 키 부재 = 여성.
- **문구**: `protocol/marriageText.test.ts`가 원문과 줄 번호를 대조한다. `describeMarriageEvent.test.ts`·`describeSocialEvent` 테스트·`describeLookEvent.test.ts`가 표시를 고정한다(기혼자 줄 위치는 첫 줄 바로 뒤, 대명사 `그`/`그녀`).
- **원장**: `marriage/marriageLedger.test.ts` — 청혼·취소·이혼 신청·`clear`, 같은 id 재청혼 덮어쓰기.
- **property**:
  - `marriageRules.property.test.ts` — 임의 두 캐릭터에서 성혼 판정이 나오면 이성·둘 다 25세 이상·둘 다 미혼·행위자 청혼 대기 없음이 성립한다. `judgeDivorce` V7이 나오면 상대가 이혼 신청 상태다.
  - `marriageSequence.property.test.ts`(모델 기반, fast-check `commands`) — N명(3~6)의 무작위 결혼·이혼·사랑말·재접속 순서에서 불변식: 기혼 관계는 대칭(`a.spouseName = b.name ⇔ b.spouseName = a.name`, V4 경로 제외 시), 비반사, 한 사람당 많아야 한 배우자, 원장 청혼은 미혼자에게만 있다.
  - `interpretMarriageCommand.property.test.ts` — 정상 입력란 줄은 명령 스키마를 통과한다.
- **핸들러**: `marriageMarry.test.ts`(성혼 순서: 본인 결과 → 상대 통지 → 공지, 공지 제외·포함, `commitSpouse`가 전투상태 hp를 되쓴다), `marriageDivorce.test.ts`(V4 await 뒤 재판정 — 조회 중 배우자가 접속하면 V6로, 조회 중 본인이 이미 해제됐으면 V2로; 라이브 불일치 복구; V7 공지가 `noBroadcast` 수신자·본인을 거른다), `marriageSay.test.ts`(가림 `nameSeenBy`, 침묵·듣기 거부 무시, 빈 본문 정규화).
- **소비처**: `wearActor.test.ts`(기혼 → `married: true`), `items/equip.wear.test.ts`에 기혼 캐릭터의 OMARRI 착용 1케이스, `infoLook` 테스트(기혼 자신·기혼 사람에 `spouse`, 미혼·몬스터는 키 없음).
- **스키마**: `schema/character.spouseName.test.ts`(선택·null·상한·금지 문자 없음 검증은 이름과 같은 길이 규칙), `protocol/marriageCommands.test.ts`·`marriageEvents.test.ts`·`marriageWire.test.ts`(묶음 배열이 union에 있고 우편 대체가 발동해도 union 구성원이 같다).
- **조립**: `router.marriage.test.ts`(묶음이 없으면 미등록 `unknown_type`, 세 핸들러가 같은 원장 참조), `marriageDeps.test.ts`(`mailStore` 없으면 `undefined`).
- **실소켓 통합**(`buildMongoSocketApp`, follow-group 선례):
  - `marriageLiveWorld.integration.test.ts` — 시드: A(남, `playedSeconds` 604800, 방 3299), B(여, 같은 값, 방 3299), C(남, 0초, `noBroadcast`), D(여, 0초). A `B 결혼` → B `proposalReceived` → B `A 결혼` → A `proposalAccepted`, 전원 `married`(C 포함) → B가 A를 `봐` → 기혼자 줄 → A `안녕 사랑말` → B `marriage:said{received}` → A가 결혼반지(559) `입어` 성공, D는 `married-only` 거부 → 연결 종료·재접속 뒤 `spouseName` 유지(실 Mongo flush) → A `이혼` → B `divorceReceived` → B `이혼` → 둘 다 미혼, D는 `divorced`를 받고 C는 받지 않는다.
  - `marriageDivorceGone.integration.test.ts` — A의 `spouseName`이 삭제 캐릭터 이름인 시드 → A `이혼` → `spouseGone`, 저장 문서 `spouseName: null`. 같은 테스트에서 존재하는 오프라인 배우자는 `spouseOffline` 거부.
  - 나이 거부: D `A 결혼`(결혼식장 안) → `tooYoung`.
- **e2e**: Playwright는 더하지 않는다. 대화형 단계가 없고 입력란 해석은 단위·property로, 왕복은 실소켓 통합으로 고정한다.
- 골든 fixture는 두지 않는다(새 수식 없음).

### 3.11 기준 문서

`docs/specs/marriage.md`(새 기준 문서)가 상세를 소유한다. 4c-2는 같은 문서에 절을 더하지 않고 `docs/specs/private-house.md`를 따로 둔다(결혼 상태와 무관한 체계). 다른 문서는 링크와 한 줄만 둔다.

| 문서 | 바꿀 곳 |
|---|---|
| `transport-protocol.md` | 상단 bump 행(재번호 규칙), 결정 표 "프로토콜: N−1 → N (#37)" 행, 상세 링크 |
| `command-line-verbs.md` | 동사 행 셋(`marriage`·`divorce`·`m_send`), passthrough 표 #37 행에서 세 handler 삭제 |
| `persistence.md` | 캐릭터 필드 표에 `spouseName` 행(되돌리기 `$unset` 안내 포함) |
| `play-time-age.md` | "나이를 읽는 곳" 결혼 행 상태 칸을 [`marriage.md`](marriage.md) 링크로 |
| `items-equipment.md` | `wearActor.ts` 행(:40)과 E6 보류 문장(:604)의 "늘 미혼"을 "`spouseName`으로 판정"으로 |
| `info-commands.md` | 봐 생물 결과의 `spouse` 선택 키 1줄 |
| `social-chat.md`·`social-chat-ui.md` | `chat:notice` kind 표 두 행(`married` `broadcast_all`, `divorced` `broadcast`), 채널 표 `사랑말` 행 |
| `character-flags.md` | PMARRI(60)·PRDMAR(61)·PRDDIV(40) 대응 1줄(저장 필드·원장 링크) |
| `glossary.md` | 결혼·배우자·사랑말·결혼식장 행. `이혼`(divorce)과 기술 `이혼대법`(charm)을 구분하는 주석 |

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| D0 범위·분할 | 4c-1은 결혼·이혼·사랑말과 착용·봐 소비처. 초대·개인 집은 4c-2 `private-house-invite` | 초대는 PMARRI를 읽지 않고 운영자가 준 집 번호로만 동작한다. 이동 게이트·접속 배치·운영 CLI가 따라와 되돌림·검증 범위가 다르다. 묶으면 독립 배포 목표가 셋 이상이다 |
| D1 저장 스키마 | 캐릭터 선택 필드 `spouseName: string \| null`(스칼라, 키 부재 = 미혼). 기혼 = 문자열 여부 | 동기 소비처(착용 게이트·봐)가 라이브 캐릭터에서 바로 읽는다. 쓰는 경로가 모두 라이브 캐릭터라 패거리 D3의 flush 경쟁이 없다. 이름은 유일·불변이라 id를 따로 둘 필요가 없다. 스칼라라 `EXPECTED_KEYS` 1줄 외 스냅샷 코드가 바뀌지 않는다(`playedSeconds` 선례) |
| D2 청혼·이혼 신청 상태 | 저장하지 않고 프로세스 메모리 원장(캐릭터 id 키). 세션 종료에 지우지 않고 재시작에 사라진다 | 두 상태를 읽는 곳은 결혼·이혼 명령뿐이다. 저장 필드 둘을 더하면 키 가드·스냅샷·persistence 표가 함께 움직인다. 세션 종료 훅이 없어 `plugin.ts`·`worldNoticeWiring.ts`를 건드리지 않는다. 재접속 지속은 원본(저장 플래그)과 같고, 재시작 소실은 다시 청혼하면 되는 작은 차이다 |
| D3 판정 순서·문구 | M1~M13·V1~V7·S1~S5 원본 그대로. 나이는 `ageFromPlayedSeconds`·`MARRIAGE_AGE = 25`, 면제 없음(투표의 INVINCIBLE 면제와 다르다). 성별은 `gender === MALE`(키 부재 = 여성) | 원본 줄 번호 대조 표로 고정한다. 원본 결혼에 class 면제가 없다 |
| D4 성혼 원자성 | 판정부터 두 사람 `commitSpouse`·원장 해제까지 한 동기 구간, 레인 없음 | await가 없으면 Node 단일 스레드에서 경쟁이 없다. 쓰기는 write-behind 마킹뿐이다 |
| D5 대상 찾기 | 결혼 대상은 `findWhoTarget` + `isFoundByWhois`(M6 네 조건과 같다). 사랑말·이혼의 배우자는 가시성 없이 이름으로 찾는다. 유예 중 포함 | 원본 `find_who` 호출부마다 가시성 검사가 다르다(패거리 D9 선례) |
| D6 오프라인 배우자 이혼 | 원본처럼 거부(V5). 삭제된 배우자(V4)와 라이브 배우자의 `spouseName`이 내 이름이 아닌 경우만 본인 해제. 오프라인 문서는 쓰지 않는다 | 원본은 오프라인 배우자를 바꾸지 않는다. 불일치 복구는 원본에서 영영 풀 수 없던 상태(부분 flush 뒤 크래시 등)를 본인 쓰기만으로 푼다 |
| D7 사랑말 필터 | 침묵·실명·이야기 듣기 거부·듣기거부 목록을 보지 않는다. 발신 확인은 반향 문구 고정 | 원본 `m_send`에 검사가 없고 배우자 전용 통로라 의도로 본다. 반향은 이야기 선례(transport-protocol 결정 "에코 문구") |
| D8 비용 | 결혼·이혼 모두 비용 없음 | 원본에 없다 |
| D9 착용 게이트 | `toWearActor`가 `isMarried`를 읽는다. 이혼 때 입은 결혼반지를 벗기지 않는다 | 원본은 착용 시점에만 본다(`command3.c:105`). 게이트 본체(`wear.ts`)는 이미 원본 순서다 |
| D10 봐 기혼자 줄 | `info:result` 봐 생물에 선택 키 `spouse`, 자신·사람만. 클라이언트가 첫 줄 뒤에 그린다 | 원본 :178은 자신 갈래도 지난다. 선택 키라 기존 픽스처·빌더가 그대로 통과한다(v65 `title` 선례) |
| D11 이름 조회 출처 | V4·V5의 존재 확인은 라이브 묶음 `mailStore.findActiveByName`을 좁힌 타입(`Pick<MailStore, 'findActiveByName'>`)으로 쓴다. `mailStore`가 없으면 결혼 묶음 전체가 없다 | 새 묶음 필드를 더하면 `liveWorldWiringBundle.ts`·`liveWorldWiring.ts`·`index.ts`를 고쳐야 한다. 같은 조회가 이미 우편·메모 저장소에 있다 |
| D12 와이어·등록 | 명령 `marriage:marry`·`divorce`·`say`, 이벤트 `marriage:result`·`notice`·`said`(kind 판별 union), 전 서버 공지는 `chat:notice` kind `married`·`divorced`. `commands.ts`·`events.ts`는 묶음 배열 펼침 1줄씩, 라우터는 `registerMarriageHandlers` 1줄. `events.ts`가 넘치면 우편 묶음 대체 | follow-group·패거리 선례. 이벤트 수와 `events.ts` 줄을 줄이고 4c-2가 variant·배열 원소만 더하게 한다. `events.ts`는 패거리 뒤 800줄이다 |
| D13 공지 필터 | 성혼 `married`는 필터 없음(`broadcast_all`), 이혼 `divorced`는 잡담 듣기 거부자 제외(`broadcast`). 본인 몫은 응답에 실어 순서를 지킨다 | 원본이 두 함수를 다르게 쓴다(`io.c:895-909·926-940`). 본인 응답 선례는 향상 공지(stat-upgrade D16) |
| D14 채널 | 사랑말은 이벤트 로그 채널 `사랑말`(id `marriage`)로 따로 둔다 | 그룹말 D15 선례 — 이야기와 묶으면 한쪽만 끌 수 없다 |
| D15 입력란 | `결혼`·`사랑말`은 빈 인자도 보낸다. 로컬 거부는 상한 초과뿐 | 기혼·결혼식장·나이 판정이 서버 몫이라 원본 순서를 지키려면 보내야 한다(`pfinger`·그룹말 선례) |
| D16 동결·줄 수 | §3.9 동결 목록, 새 파일 400줄 미만, 800줄 근접 파일(`events.ts` 800·`commands.ts` 788·`describeEvent.ts` 757·`plugin.ts` 749)은 표의 상한만 | 병행 토픽과 줄 충돌·상한 초과를 막는다. `plugin.ts`는 건드리지 않는다 |
| D17 테스트 | 원본 줄 번호 대조 표 + property(판정·모델 기반 순서·입력란) + 실소켓·실 Mongo 통합 둘. e2e·골든 없음 | 상태 전이와 저장이 핵심이라 모델 기반 순서 property와 재접속 통합이 회귀를 잡는다 |
| D18 기준 문서 | `docs/specs/marriage.md` 새 문서, 4c-2는 `private-house.md` | 결혼 상태와 개인 집은 서로 읽지 않는다 |

## 5. Non-goals

- 초대(`invite`)와 개인 집 체계 — 집 번호(`daily[DL_MARRI]`, DM `*set sp`), 초대 명단 파일, RONMAR 이동·`go` 게이트의 집 번호·초대 판정(`command2.c:534-549`, `command6.c:278-291`), 접속 재배치(`player.c:115-117`). 후속 4c-2 `private-house-invite`. 기존 `marriageGate`(집 번호 0 고정)는 그대로 둔다.
- 감정표현 `청혼`(`action.c:154-157`) — 이미 이식됐다.
- 천리안의 기혼자 사생활 거부(`magic7.c:361-364`) — 천리안 자체가 미이식이다. 이식할 때 `isMarried`를 쓴다.
- DM 상태 표시(`dm2.c:386·544`), 운영자 도청, DM 물건 키 편집이 DM 자신의 `key[2]`를 덮어쓰는 결함(`dm4.c:662`).
- 결혼 기록 열람·결혼 기념일·배우자 순간이동 같은 원본에 없는 기능.
- 캐릭터 삭제(자살) 때 배우자 쪽 정리 — 원본도 하지 않는다. 남은 배우자는 V4로 푼다.
- 원본 `player/marriage/<이름>` 파일(주석 처리된 옛 저장 방식) 변환.
- 은신이동 `sneak`(`command10.c:17`, 명령표에서 주석 처리)의 RONMAR 게이트.

## 6. Open Questions

모두 결정으로 닫았다.

| # | 질문 | 결정 | 근거 |
|---|---|---|---|
| Q1 | 배우자를 어디에 저장할까 | 캐릭터 선택 필드 `spouseName`(D1) | 동기 소비처, 라이브 쓰기만 있음, 이름 유일·불변 |
| Q2 | 청혼·이혼 신청을 저장할까 | 프로세스 메모리 원장(D2) | 읽는 곳이 명령뿐, 키 가드·스냅샷 영향 회피 |
| Q3 | 오프라인 배우자와 이혼 | 원본처럼 거부, 삭제·불일치만 본인 해제(D6) | 오프라인 문서 쓰기 금지(flush 경쟁) |
| Q4 | 사랑말이 듣기 거부·침묵을 볼까 | 보지 않는다(D7) | 원본에 검사가 없다 |
| Q5 | 초대를 같이 넣을까 | 4c-2로 나눈다(D0) | 결혼 상태와 무관, 독립 배포 목표 셋 이상 |
| Q6 | 이혼 비용 | 없다(D8) | 원본 확인 |
| Q7 | `events.ts` 800줄 | 묶음 배열 + 우편 묶음 대체(D12, §3.9) | 패거리 병합 뒤 800줄 |
| Q8 | 기혼자 줄 와이어 | 봐 결과 선택 키(D10) | 픽스처 영향 최소 |
| Q9 | 결혼식장 데이터 | 기준 월드 3299 `예식장` 하나, 데이터 변경 없음. 상수 `RMARRI = 41`만 더한다 | `data/world/rooms.json` 실측(RMARRI 1개, RONMAR 105개) |
| Q10 | 공지 본인 포함 방식 | 본인 응답에 실음(D13) | 향상 공지 선례, 결과 → 공지 순서 유지 |
| Q11 | 프로토콜 번호 | 병합 직전 develop + 1, 늦게 병합되는 쪽이 재번호(§3.9) | #401·패거리가 74를 가정한다 |

## 7. Related Documents

- 원본: `legacy/muhan/src/command11.c:1108-1339`·`command2.c:60-84·165-185·228-246·534-549`·`command3.c:98-112·322-335`·`command6.c:278-291`·`command12.c:337-427`·`player.c:110-117`·`magic7.c:319-364`·`io.c:895-940`·`mtype.h:153·341-342·385·391·405-406·521`·`mstruct.h:115`·`global.c:398·433-438`
- 이슈: #37(에픽, 2026-12-22 결정 코멘트 — "결혼 나이(25세)는 #347 투표 토픽이 더하는 누적 접속 시간 필드를 재사용한다", "결혼은 나이 필드 병합 뒤"), PR #400(누적 접속 시간·나이, 병합됨), PR #402(추종·그룹), #401(병행 몬스터 대화 주문)
- 병행 스펙: `docs/topics/family-guild-membership/spec.md`(713817e8, §3.10 삽입 자리·우편 묶음 대체 규칙), `docs/topics/monster-talk-cast/spec.md`(be776104)
- [`play-time-age.md`](../../specs/play-time-age.md) — 나이 함수·`playedSeconds`
- [`follow-group.md`](../../specs/follow-group.md) — 와이어·채널·실소켓 통합 선례
- [`save-policy.md`](../../specs/save-policy.md)·[`persistence.md`](../../specs/persistence.md) — `$set` flush, 캐릭터 필드 표
- [`items-equipment.md`](../../specs/items-equipment.md) — 착용 게이트 ⑤ 결혼
- [`info-commands.md`](../../specs/info-commands.md) — 봐 결과
- [`social-chat.md`](../../specs/social-chat.md)·[`social-chat-ui.md`](../../specs/social-chat-ui.md) — `chat:notice`, 채널 필터
- [`movement-rooms.md`](../../specs/movement-rooms.md) — 게이트 20 RONMAR(4c-2)
- [`transport-protocol.md`](../../specs/transport-protocol.md)·[`command-line-verbs.md`](../../specs/command-line-verbs.md)
