# 명명·기억 — 물건 이름 짓기와 초인의 돌 장소 기억 Spec

**Status**: Draft
**Date**: 2026-12-21
**Author**: @mario
**Issue**: #346 (partial)

> **Scope**: 이슈 #346 "성장·개인 설정 명령" 여덟 동사 가운데 **`명명`(원본 `chg_name`, `legacy/muhan/src/command8.c:1021-1103`)과 `기억`(원본 `moon_set`, `command8.c:1105-1147`)** 두 동사만 옮긴다. 두 명령은 캐릭터가 아니라 **소지품 물건 하나**를 바꾼다. 명명은 OCNAME(43) 비트가 있는 물건의 이름을 사용자가 친 문자열로 바꾸고 OCNAME을 지우고 ONAMED(47)를 켠다. 기억은 값(`value`)이 1001인 물건(실데이터에서는 초인의 돌 640뿐)에 지금 방의 번호·이름을 새긴다 — `value` = 방 번호, `description` = "<방 이름>의 광경이 어른거립니다.", `keys[1]` = 방 이름. 기존 `마셔`의 초인의 돌 이동(`itemUseSpecialPotion.ts`, 원본 `magic1.c:577-581`)이 이 `value`를 목적지로 읽는다. 바뀌는 필드는 모두 소유 문서 v2(`objectSchemaV2`)에 이미 있어 **캐릭터·물건 저장 스키마를 바꾸지 않는다**(D2). 영속은 상점 수리와 같은 "제자리 교체 + `markObjectDirty` 1회"다(D8). `PROTOCOL_VERSION`은 브랜치 merge-base의 develop 값 + 1이다(D13). 기준 문서는 이슈 #346 전체가 쓸 새 `docs/specs/growth-personal-commands.md`다(D15). 나머지 여섯 동사(향상·직업전환·칭호·칭호삭제·묘사·메모)는 §1.3의 후속 토픽으로 넘긴다.

## 1. Overview

### 1.1 Background

**동사는 클라이언트 동사 표에만 있다.** `packages/client/src/commandLine/oracleVerbTable.ts:206`에 `명명`→`chg_name`, `:255`에 `기억`→`moon_set`이 있고 `interpretCommandLine.ts`의 `HANDLERS`에 두 handler 행이 없어 passthrough(`debug:echo`)로 간다. `docs/specs/command-line-verbs.md` 남는 passthrough 표의 #346 행이 여덟 handler를 이 이슈에 배정했다. 서버 핸들러·와이어 명령이 없다.

**명령 테이블**(`legacy/muhan/src/global.c`, EUC-KR — `iconv -f euc-kr -t utf-8 -c`): `{ "명명", 95, chg_name }`(:384), `{ "기억", 153, moon_set }`(:436). 다른 동사가 두 함수를 가리키지 않는다.

**이슈 본문과 다른 점.** 이슈는 명명을 "이름 유일성·금지 문자(`containsForbiddenNameChars`)" 대상, 즉 캐릭터 이름 바꾸기로 적었지만 원본 `chg_name`은 머리 주석("물건의 이름을 바꾸는 루틴", :1019)대로 **소지품 물건의 이름**을 바꾼다. 캐릭터 이름 유일성은 이 명령과 관계없다. 금지 문자 규칙은 물건 이름에도 적용한다(D5). 기억도 캐릭터 필드가 아니라 물건 필드를 바꾼다.

#### 1.1.1 원본 판정 표 — 명명(`chg_name`, command8.c:1021-1103)

입력은 SOV다: `<물건> [#] <이름> 명명`. `cmnd->fullstr`은 소문자화 전 원문 줄(255바이트, `command1.c:460`)이고, `cut_command`(`command1.c:670-685`)가 마지막 공백 자리에 NUL을 넣어 동사를 떼어 낸다.

| # | 단계 | 줄 | 판정·동작 | 원문 |
|---|---|---|---|---|
| N1 | 인자 수 | :1036-1040 | `cmnd->num < 3`(동사 + 인자 2개 미만) | "어떤 물건을 무슨 이름으로 바꾸고 싶으세요?" + " <물건> [#] <이름> 명명" (같은 줄) |
| N2 | 원문 다시 읽기 | :1043-1049 | 앞 공백 → 첫 단어 → 공백을 건너뛴다(`isspace`) | — |
| N3 | 서수 | :1051-1053 | 파서의 `val[1]`을 버리고 1로 둔 뒤, 둘째 단어 첫 글자가 ASCII 숫자면 `atoi`로 읽는다 | — |
| N4 | 대상 해석 | :1055-1063 | `find_obj(first_obj, str[1], val[1])` — 미착용 소지품만, 이름은 파서의 소문자화된 `str[1]` | "그런 물건은 없어요." |
| N5 | 비활성 코드 | :1065-1072 | ONEWEV "이벤트" 기록 갈래는 주석 처리 | — |
| N6 | OCNAME 검사 | :1073-1077 | `!F_ISSET(obj, OCNAME)` | "명명 할수 있는 물건이 아닙니다." |
| N7 | 이름 시작 | :1080-1083 | 숫자를 건너뛰고(서수가 아니었어도 첫 글자가 숫자면) 공백을 건너뛴다 | — |
| N8 | 빈 이름 | :1086-1089 | 남은 문자열이 비면 **문구 없이** 끝난다 | — |
| N9 | 이름 쓰기 | :1093-1094 | `strncpy(name, …, 80)` + `name[79]=0` — 79바이트에서 조용히 자른다(한글 반쪽 바이트가 남을 수 있다) | — |
| N10 | 플래그 | :1095·:1099 | `F_CLR(OCNAME)`, `F_SET(ONAMED)` | — |
| N11 | 본인 | :1096-1098 | `"\n이름 "` + `"명명 되었습니다.\n"` | "이름 명명 되었습니다." |
| N12 | 방 | :1100 | `broadcast_rom(fd, …)` — 본인 제외 | "%M이 자신의 물건에 이름을 명명합니다." |

- 직업·레벨·실명·은신·전투·대기 검사가 없고 은신(PHIDDN)을 풀지 않는다.
- 이름 문자 검사가 없다(괄호·제어문자·색 코드 그대로). 이름 끝 공백은 남는다(마지막 공백이 동사 구분이라 그 앞 공백만).
- 서수는 원문의 둘째 단어에서만 읽는다. `검#2 새이름 명명`은 파서가 `검`(서수 2)·`새이름`으로 나누지만 원문 첫 단어가 `검#2`라 서수는 1이다. `검 3검 명명`은 서수 3, 이름 `검`이다.
- 물건 위치는 그대로다(이름순 재삽입 없음). 다시 접속하면 `add_obj_crt` 이름순으로 다시 놓인다.
- ONAMED는 `교환`(원본 `trade`, `command10.c:709-712` "교역할 수 있는 물건이 아닙니다.")만 읽는다. 교환은 포트에 없다(#343 남는 passthrough).

#### 1.1.2 원본 판정 표 — 기억(`moon_set`, command8.c:1105-1147)

입력: `<물건> [#] 기억`(사용법 문구의 `<이름>`은 읽지 않는다).

| # | 단계 | 줄 | 판정·동작 | 원문 |
|---|---|---|---|---|
| M1 | 인자 수 | :1114-1118 | `cmnd->num < 2` | "무엇에 이곳의 위치를 기억시키실껀가요?" + " <물건> [#] <이름> 기억" |
| M2 | 대상 해석 | :1120-1125 | `find_obj(first_obj, str[1], val[1])` — 파서 서수 | "그런 물건은 없어요." |
| M3 | 광장 | :1127-1130 | `ply_ptr->rom_num == 1001` | "광장에선 기억을 시킬 수 없습니다." |
| M4 | 빈 돌 | :1132-1135 | `obj->value != 1001` | "그것은 이미 어떤 장소를 기억하고 있습니다." |
| M5 | 방 | :1137-1138 | 두 줄, 본인 제외. 둘째 줄은 `%M` 뒤에 조사·공백이 없다 | "%M이 초인의 돌에 이곳의 장소를 기억시킵니다." / "%M초인의 돌이 갑자기 밝은 빛을 내다 다시 투명해 집니다." |
| M6 | 본인 | :1139-1140 | 두 줄 | "당신은 초인의 돌에 이곳의 장소를 기억시킵니다." / "초인의 돌이 갑자기 밝은 빛을 내다 다시 투명해 집니다." |
| M7 | 새김 | :1142-1144 | `description` = "%s의 광경이 어른거립니다.", `key[1]` = 방 이름, `value` = 방 번호 | — |

- 물건 종류·이름·OSPECI를 보지 않는다 — `value`가 1001이면 무엇이든 새긴다. 문구는 늘 "초인의 돌"이다.
- 직업·실명·은신·대기·방 플래그(RNOTEL 등) 검사가 없다. 순간이동 금지 방도 기억시킬 수 있다.
- `key[1]`은 `char key[3][20]`의 한 칸이라 19바이트를 넘는 방 이름은 `key[2]`와 그 뒤 필드로 넘친다. `description`(80바이트)은 방 이름이 57바이트일 때 1바이트 넘친다.
- `value`는 상점 판매가이기도 하다(`sell`). 기억 뒤 돌의 판매가는 방 번호가 된다.
- 기억 뒤 `key[1]`이 `돌`에서 방 이름으로 바뀌므로 `돌`로는 더 이상 지목되지 않는다(이름 `초인의 돌`·`key[0]` `초인`으로 지목).

#### 1.1.3 실데이터 (`data/world/objects.json` 709개, `rooms.json` 2341방)

- OCNAME 템플릿 14개: 531 쥐는물건, 599 칵테일, 600 케이크, 850 경로 지팡이, 905~914 몸·팔·다리·목·손·머리·발·손가락·얼굴보호대·방패. ONAMED 템플릿 0개.
- `value == 1001` 템플릿은 640 초인의 돌 하나다(type 6, OSPECI, pdice 5, keys `["초인","돌"]`, description "돌에 광장의 모습이 어른거립니다.").
- 방 사물함·보관함에 내장된 돌 21개 가운데 5개는 이미 기억된 돌이다 — 예: value 3630, description "갈림길의 광경이 어른거립니다.", keys `["초인","갈림길"]`; value 2527, "은 행의 광경이 어른거립니다.", keys `["초인","은 행"]`. M7 형식과 일치한다.
- 방 1001은 "광장"이다. 이름이 19바이트를 넘는 방은 321개, 가장 긴 이름은 57바이트다.

#### 1.1.4 포트 현황 (develop f608bb4e, `PROTOCOL_VERSION` 61)

- 소유 문서 v2(`packages/shared/src/schema/object.ts` `objectSchemaV2`)는 `name`·`description`·`keys`·`value`·`flags`를 모두 인스턴스에 싣는다. 저장 스키마는 `name`·`description`에 길이·문자 검사가 없다(#338 교훈과 맞다).
- 초인의 돌 이동은 이식됐다 — `packages/server/src/ws/handlers/itemUseSpecialPotion.ts`(pdice 5, `value` 방으로 `relocateOccupant`, hilevel/lolevel만 본다). 실데이터 가드 `itemUseSpecialPotion.realData.test.ts`가 데이터 속 돌의 목적지를 고정한다.
- 미착용 소지품 해석은 `items/drop.ts` `resolveUnwornTarget`(원본 `find_obj(first_obj)`), 제자리 교체는 `items/containerContents.ts` `replaceById`, 저장 가능 검사는 `handlers/itemHandlerCommon.ts` `isStorableObject`, 소지품 델타는 `inventory:updated`다 — 상점 수리(`shopTrade.ts` `prepareRepair`·`applyRepair`)가 같은 조합을 쓴다.
- 비트 상수: `items/flags.ts`·`world/hexFlags.ts`에 OCNAME(43)·ONAMED(47)이 없다. 광장 번호는 `world/recall.ts` `RECALL_ROOM_ID`, 돌 값 1001은 `items/get.ts`의 모듈 내부 `STONE_VALUE`에 있다.
- 금지 문자 규칙은 `packages/shared/src/protocol/chatText.ts`(`containsForbiddenNameChars`·`stripForbiddenChatChars`), 원본 바이트 폭은 `packages/shared/src/naming/legacyByteWidth.ts`(`legacyByteWidth`·`truncateLegacyBytes`)다.

### 1.2 Purpose

입력란 `명명`·`기억`이 원본 판정 순서·문구대로 동작하고, 바뀐 물건이 저장돼 재접속 뒤에도 남으며, 기억시킨 돌을 `마셔`로 먹으면 그 방으로 가게 한다. #346의 나머지 동사는 스키마·와이어 결정이 커서 후속 토픽으로 나눈다.

### 1.3 Mergeable Unit Check

#### 분할 판단

#346의 여덟 동사는 바꾸는 대상과 저장 계층이 다섯 갈래로 갈린다. 이슈의 두 갈래 안(성장 / 표시 문자열)은 명명·기억을 캐릭터 표시 문자열로 보았지만 원본으로 보면 둘은 물건 명령이다.

| 갈래 | 동사 | 바꾸는 것 | 스키마 | 와이어 |
|---|---|---|---|---|
| A 물건 새김(이 토픽) | 명명, 기억 | 소유 물건 문서 `name`·`flags`·`description`·`keys`·`value` | 변경 없음 | 새 명령 2·이벤트 4 |
| B 직업전환 | 직업전환 | 캐릭터 `class`·`experience`·`level` | 변경 없음(기존 필드) | 새 명령 + 예/아니오 확인(composer) |
| C 향상 | 향상 | 최대 체력·도력 영구 가산, 능력치, 경험치·금화 | **필요** — 포트 `hpMax`·`mpMax`는 class·level 닫힌 식(`shared/src/stats/derived.ts` `computeHpMax`)이라 가산분을 담을 필드가 없다 | 새 명령 + 전 서버 공지(`chat:notice` 새 kind) |
| D 칭호·묘사 | 칭호, 칭호삭제, 묘사 | 캐릭터 표시 문자열 두 개(원본 칭호는 `alias/<이름>` 파일, 묘사는 `creature.description[80]`) | 선택 필드 추가 | 새 명령 + 누구·사용자검색·건강·정보에 칭호 필드(묘사는 봐·건강 `description` 자리가 이미 있다, info-commands H-D6·L-D4) |
| E 메모 | 메모 | **다른 캐릭터**에게 남기는 한 줄 쪽지(원본 `player/fal/<이름>` 파일, 다음 접속 때 노란색으로 보이고 지워진다, `player.c:243-248`) | 새 컬렉션(우편 선례) | 새 명령 + 입장 때 표시 이벤트 |

목표가 다섯 갈래이고 각 갈래가 독립 배포 가능하므로 분할 신호에 닿는다. 첫 토픽은 **스키마 변경이 없고 캐릭터 문서를 건드리지 않는 A**다 — 병행 토픽(peek-steal-skills #344)과 스키마 버전을 다투지 않고, 실데이터로 원본 결과(1.1.3)를 대조할 수 있다.

#### 이 토픽(A)의 병합 단위

| 기준 | 판정 |
|---|---|
| 독립 배포 | 된다. 새 명령 두 개와 이벤트 네 개를 더할 뿐이고 기존 명령의 동작을 바꾸지 않는다. 구버전 클라이언트는 `PROTOCOL_VERSION` 불일치로 핸드셰이크에서 막힌다 |
| 독립 되돌림 | 된다. 되돌리면 두 동사가 passthrough로 돌아간다. 이미 바뀐 물건 문서는 저장 스키마 안의 값이라 그대로 읽힌다 |
| 다른 PR과 독립 | 된다. peek-steal-skills(#344)와 공유 파일 삽입 자리가 변경되지 않은 줄 둘 이상 떨어져 있다(§3.8). 겹치는 것은 `PROTOCOL_VERSION` 숫자(D13)와 `command-line-verbs.md` 남는 표의 이웃 행(#344 행 수정 ↔ #346 행 수정)뿐이고 나중에 병합하는 쪽이 푼다 |
| 결합 근거 | 목표는 둘(명명·기억)이라 분할 신호에 닿지 않는다. 두 명령은 같은 대상 해석(미착용 소지품), 같은 제자리 교체·`markObjectDirty` 1회, 같은 관찰자 통지 형태, 같은 deps 묶음·라우터 등록을 쓴다. 나누면 프로토콜 재번호·공유 파일 삽입이 두 번 생긴다 |

#### 후속 토픽과 먼저 정할 점

| 순서 권장 | 토픽 이름(안) | 동사 | 먼저 정할 점 |
|---|---|---|---|
| 2 | `class-change-command` | 직업전환 | ① 원본은 `hpmax`를 저장값으로 두고 `down_level`로 레벨마다 깎지만 포트 최대치는 class·level 닫힌 식이라 직업이 바뀌면 최대치가 새 직업 식으로 다시 계산된다 — 이 차이를 받아들일지. ② 수련장 직업 비트 해석(`RTRAIN+1..3`, `command7.c:1131-1135`)을 `progression/train.ts`의 역순 서브매칭과 같은 헬퍼로 쓸지. ③ 확인 `예/아니오`(PREADI)를 composer 갈래로 옮기고 확정 명령에서 게이트(실명·수련장·직업·경험치 10만)를 다시 볼지(smithy-forge D4 선례). ④ 패거리 명단 `edit_member`(PFAMIL)는 패거리 미이식이라 생략할지 |
| 3 | `title-description-commands` | 칭호, 칭호삭제, 묘사 | ① 캐릭터 선택 필드 `title`·`description`(키 부재 = 없음, 끄기는 `null`/`''` 대입 — character.ts `hidden` D3 선례)로 두고 `schemaVersion`을 올리지 않을지(성격 플래그 D2 선례). ② 칭호 색 코드 `{빨 노 파 하 보 녹 흰}`·`}`(`alias.c:373-447` `ansi_title`)를 웹에서 색으로 그릴지 지울지, 누구 목록의 35바이트 절단(`title_cut_index`, `alias.c:426-429`). ③ 길이: 칭호는 동사를 뗀 원문 78바이트(`alias.c:336`), 묘사는 동사를 포함한 원문 31바이트(`command12.c:487`)이고 저장값 끝에 공백 하나를 붙인다(`:493`). ④ #338 교훈대로 저장 스키마는 길이·구조만 보고 금지 문자는 와이어 단계에서 지운다. ⑤ 칭호 표시 필드를 누구·사용자검색·건강·정보 이벤트에 더하는 와이어 변경. ⑥ 두 줄 이상 입력이 아니므로 composer를 쓰지 않는다 |
| 4 | `player-memo-notes` | 메모 | ① 받는 사람이 접속 중이 아니어도 쌓이므로 우편처럼 새 컬렉션에 즉시 단일 문서 쓰기(save-policy 우편 행)로 둘지. ② 받는 사람 존재 판정(원본은 파일 존재, `command12.c:99-106`)을 캐릭터 저장소 이름 조회로. ③ 다음 입장 때 한 번 보이고 지우기(`player.c:243-248`) — 입장 흐름 어디에서 보낼지. ④ 원본은 같은 파일에 접속 시도 기록(`misc.c:603-630` `log_fl`)도 쌓는다 — 이식하지 않을지. ⑤ 80바이트 상한(`command12.c:110`)과 시각 머리줄(`ctime`) 형식. composer는 쓰지 않는다(한 줄) |
| 5 | `caretaker-stat-boost` | 향상 | ① 최대 체력·도력 영구 가산을 담을 필드 — 선택 필드(키 부재 = 0)로 두고 `computeHpMax`·`computeMpMax` 소비처 전부가 더하게 할지, `schemaVersion`을 올려 backfill 0으로 시딩할지. 소비처가 많아 범위가 가장 크다. ② 능력치 상한 44(`command11.c:1012` 등)와 무작위 체력 4/도력 3. ③ 주사위 4·4·(잠력격발 아니면)4(`:1100-1102`) — 포트는 `PlayerCombatState` 변환 담당(`prestige.ts` 머리말). ④ 전 서버 공지 "### %s님의 능력치가 향상이 되었습니다!"(`:1103`)를 `chat:notice` 새 kind로 |

- C(향상)와 D(칭호·묘사)는 둘 다 `packages/shared/src/schema/character.ts`에 필드를 더하므로 동시에 진행하지 않거나 삽입 자리를 미리 나눈다. 선택 필드 추가는 `schemaVersion`을 올리지 않는 선례(성격 플래그 D2·줄임말)가 있어 버전 경쟁은 C가 버전을 올리기로 할 때만 생긴다.
- B·E는 캐릭터 스키마를 바꾸지 않는다.

## 2. Goals

- **G1 명명**: `<물건> [#] <이름> 명명`이 1.1.1 표 순서·문구대로 동작한다. 성공하면 물건 이름이 바뀌고 OCNAME이 꺼지고 ONAMED가 켜지며, 본인 소지품이 갱신되고 같은 방 관찰자가 통지를 받는다.
- **G2 기억**: `<물건> [#] 기억`이 1.1.2 표 순서·문구대로 동작한다. 성공하면 물건의 `value`·`description`·`keys[1]`이 지금 방으로 바뀌고, 그 물건을 `마셔`로 먹으면 기존 초인의 돌 경로가 그 방으로 옮긴다.
- **G3 영속**: 바뀐 물건 문서가 write-behind로 저장돼 재접속 뒤에도 남는다. 캐릭터 문서·저장 스키마는 바뀌지 않는다.
- **G4 와이어·입력란·표시**: 명령 `item:rename`·`item:remember`, 이벤트 `item:renamed`·`item:renameObserved`·`item:remembered`·`item:rememberObserved`를 새 파일 두 개에 두고 `PROTOCOL_VERSION`을 merge-base develop + 1로 올린다. 입력란 두 동사와 표시 문구를 더한다.
- **G5 기준 문서**: 새 `docs/specs/growth-personal-commands.md`에 두 명령 절과 §후속 자리(§1.3 표)를 두고 `transport-protocol.md`·`command-line-verbs.md`·`save-policy.md`를 고친다.

## 3. Architecture

### 3.1 구성 요소

| 구성 요소 | 위치 (새 파일 줄 수 상한) | 내용 |
|---|---|---|
| 명령 스키마·문구 표·이름 규칙 | 새 `packages/shared/src/protocol/renameRememberCommands.ts`(< 110) | `itemRenameCommandSchema`·`itemRememberCommandSchema`, `ITEM_RENAME_MAX_BYTES`(79), `RENAME_REMEMBER_TEXT`(원문 문구 단일 출처) |
| 이벤트 스키마 | 새 `packages/shared/src/protocol/renameRememberEvents.ts`(< 70) | 이벤트 4개(§3.2) |
| 이름 금지 문자 지우기 | `packages/shared/src/protocol/chatText.ts` | `stripForbiddenNameChars`(이름 금지 집합을 지우기만 한다) |
| 순수 판정·새김 | 새 `packages/server/src/items/renameRemember.ts`(< 170) | `OCNAME`(43)·`ONAMED`(47)·`STONE_BLANK_VALUE`(1001)·`PLAZA_ROOM_ID`(1001), `judgeRename`·`renameObject`·`judgeRemember`·`rememberRoom` |
| deps 조립 | 새 `packages/server/src/ws/renameRememberDeps.ts`(< 70) | `assembleRenameRememberDeps(itemDeps)` — 아이템 명령 seam 참조 그대로 |
| 핸들러 | 새 `packages/server/src/ws/handlers/renameRemember.ts`(< 220) | `createRenameRememberHandler` — 두 타입을 한 팩토리가 가른다(forge 선례) |
| 등록 | `router.ts` `renameRemember?` 필드, `commandRegistryDeps.ts` 조립 1줄 | — |
| 입력란 | 새 `packages/client/src/commandLine/interpretRenameRememberCommand.ts`(< 130) | `interpretRenameCommand(parsed, line)`·`interpretRememberCommand(parsed)`, 원문 재해석 `parseRenameLine` |
| 표시 | 새 `packages/client/src/components/describeRenameRememberEvent.ts`(< 60) | 이벤트 4개 문구 |
| 기준 문서 | 새 `docs/specs/growth-personal-commands.md`(< 260) | D15 |

### 3.2 와이어

```text
// renameRememberCommands.ts — targetOrdinalPayloadSchema(이름 1..32자, 서수 1..99·생략 = 1)를 쓴다
item:rename   { target, ordinal?, name, id? }
    // name: legacyByteWidth(name) ≤ 79 이고 containsForbiddenNameChars(name) === false. 빈 문자열 허용(D6)
item:remember { target, ordinal?, id? }

// renameRememberEvents.ts — 상태 이벤트라 correlationId 없음
item:renamed          {}                               // 본인
item:renameObserved   { actor: occupantRef }           // 같은 방 관찰자(본인 제외)
item:remembered       {}                               // 본인
item:rememberObserved { actor: occupantRef }           // 같은 방 관찰자(본인 제외)
```

- 판정 거부는 `error{rule_rejected, 원문, correlationId: id}` 1건이다. 바뀐 물건은 본인 `inventory:updated{items:[view]}`가 알린다(수리 선례).
- 본인 응답 순서: `inventory:updated` → `item:renamed` | `item:remembered`. 관찰자 통지는 본인 반환 전에 보낸다(incinerate 선례).
- 분류 표: `CLEARS_TRANSIENT_ERROR`는 `item:renamed`·`item:remembered` true, 두 관찰 이벤트 false. `COMBAT_LOG_TYPES`는 넷 모두 false.
- **번호**: `PROTOCOL_VERSION` = 브랜치 merge-base의 develop 값 + 1. develop이 앞서면 develop을 병합한 뒤 develop + 1로 다시 매긴다. 숫자는 `version.ts`·`version.test.ts`·`index.test.ts`·`transport-protocol.md`에만 쓴다(이 스펙·기준 문서·`events.ts` 주석에는 쓰지 않는다).

### 3.3 서버 흐름 — `item:rename`

deps는 아이템 명령 seam의 `liveRegistry`·`resolveRoom`·`now`·`logger`·`resolveCharacterName`·`resolveActorFlags`·`sendToRoom`·`markObjectDirty`를 참조 그대로 싣는다. `rng`·`releaseStealth`·대기 저장소는 없다(D11).

| 단계 | 동작 | 원본 |
|---|---|---|
| 0 | narrow → `now` → `resolveLiveScope`(라이브·방이 없으면 `error{internal}`) | — |
| 1 | `resolveUnwornTarget(inventory, {kind:'name', query: target, ordinal}, composeCharacterFlags(character, now))` 없음 → "그런 물건은 없어요." | :1055-1063 |
| 2 | `!F_ISSET(object.flags, OCNAME)` → "명명 할수 있는 물건이 아닙니다." | :1073-1077 |
| 3 | `name === ''` → 응답 없음(`undefined`), 상태 불변 | :1086-1089 |
| 4 | `renameObject(object, name)` = `{...object, name, flags: F_SET(F_CLR(flags, OCNAME), ONAMED)}` → `isStorableObject` 실패면 로그 + `error{internal, '이름을 바꾼 물건을 저장할 수 없습니다'}`(상태 불변) | :1093-1099 |
| 5 | 한 동기 블록: `register({...live, inventory: replaceById(inventory, updated)})` → `markObjectDirty(updated)` | — |
| 6 | 관찰자 `item:renameObserved{actor}` — 본인 제외, 투명 행위자를 못 보는 관찰자 건너뜀(`actorObservedFor`), 이름이 해석되지 않으면 생략, 전송은 격리(`isolateCall`) | :1100 |
| 7 | 본인 `[inventory:updated{items:[toInventoryItemView(updated)]}, item:renamed]` | :1096-1098 |

- 이름은 와이어가 이미 검증한 값을 그대로 쓴다(서버가 자르거나 다듬지 않는다).
- 위치는 `replaceById`로 제자리다(N 표 아래 주, 원본과 같다). 재접속하면 이름순으로 다시 놓인다.
- 은신을 풀지 않고 `world:room`을 보내지 않는다.

### 3.4 서버 흐름 — `item:remember`

| 단계 | 동작 | 원본 |
|---|---|---|
| 0 | `item:rename` 0단계와 같다 | — |
| 1 | `resolveUnwornTarget` 없음 → "그런 물건은 없어요." | :1120-1125 |
| 2 | `room.roomId === PLAZA_ROOM_ID(1001)` → "광장에선 기억을 시킬 수 없습니다." | :1127-1130 |
| 3 | `object.value !== STONE_BLANK_VALUE(1001)` → "그것은 이미 어떤 장소를 기억하고 있습니다." | :1132-1135 |
| 4 | `rememberRoom(object, room)` = `{...object, value: room.roomId, description: \`${room.name}의 광경이 어른거립니다.\`, keys: [keys[0] ?? '', room.name, ...keys.slice(2)]}` → `isStorableObject` 실패면 로그 + `error{internal, '장소를 기억시킨 물건을 저장할 수 없습니다'}` | :1142-1144 |
| 5 | 한 동기 블록: `register`(`replaceById`) → `markObjectDirty(updated)` | — |
| 6 | 관찰자 `item:rememberObserved{actor}`(3.3 6단계와 같은 규칙) | :1137-1138 |
| 7 | 본인 `[inventory:updated{items:[view]}, item:remembered]` | :1139-1140 |

- 방 이름·`description`을 자르지 않는다(D10). `keys[2]` 이후는 그대로 둔다.
- 물건 종류·OSPECI를 보지 않는다(D9). 돌을 먹는 쪽(`itemUseSpecialPotion.ts`)은 바꾸지 않는다.

### 3.5 마킹 순서

두 명령 모두 `markObjectDirty(바뀐 문서)` 1회다. 캐릭터 마킹·툼스톤이 없고 문서 한 건 write라 중간 상태가 없다(줘 — 물건 D7 선례). 등록과 마킹은 한 동기 블록에서 한다. `save-policy.md` 마킹 순서 표에 "명명·기억(#346)" 행을 더한다.

### 3.6 입력란

**`interpretRenameCommand(parsed, line)`** — `interpretCommandLine`이 `handlerName === 'chg_name'`일 때 원문 줄과 함께 부른다(원본이 `fullstr`을 다시 읽으므로 `HANDLERS` 행이 아니라 `ply_aliases` 갈래처럼 진입점 분기 1줄).

| 순서 | 판정 | 결과 |
|---|---|---|
| 1 | `parsed.args.length < 2`(원본 `num < 3`) | 로컬 거부 "어떤 물건을 무슨 이름으로 바꾸고 싶으세요? <물건> [#] <이름> 명명" |
| 2 | `parseRenameLine(line)` — 마지막 `' '` 앞부분에서 앞 공백·첫 단어·공백을 건너뛰고(C `isspace`), ASCII 숫자로 시작하면 숫자 열을 서수로(없으면 1) 읽고 숫자·공백을 건너뛴 나머지를 이름으로 | `{ordinal, rawName}` |
| 3 | 서수가 1~99 밖 | 로컬 거부 "그런 물건은 없어요." |
| 4 | 이름 = `truncateLegacyBytes(stripForbiddenNameChars(rawName), 79)` | — |
| 5 | 그 밖 | `item:rename{target: truncateTarget(args[0].word), ordinal?(1이면 생략), name}` — `name`이 빈 문자열이어도 보낸다(D6) |

- 대상 이름은 토크나이저의 첫 인자(소문자화된 단어), 서수는 원문 재해석 값이다(N3). 토크나이저의 첫 인자 서수는 버린다.
- 이름은 소문자화 전 원문이고 안쪽·끝 공백을 그대로 둔다.

**`interpretRememberCommand(parsed)`** — `HANDLERS` `['moon_set', …]` 1행.

| 판정 | 결과 |
|---|---|
| 인자 0개(원본 `num < 2`) | 로컬 거부 "무엇에 이곳의 위치를 기억시키실껀가요? <물건> [#] <이름> 기억" |
| `toArgNameForm(args[0])`이 null(서수 범위 밖) | 로컬 거부 "그런 물건은 없어요." |
| 그 밖 | `item:remember{target, ordinal?}`. 둘째 이후 인자는 버린다 |

로컬 거부는 원본에서 대상 해석보다 앞서는 인자 수 판정과 와이어가 받지 못하는 서수뿐이다(#264 D6·#272 P6 관례).

### 3.7 표시 (`describeRenameRememberEvent.ts`)

원문의 앞뒤 `\n`은 버리고, 한 이벤트의 두 줄은 공백 하나로 잇는다(incinerate 선례 — 버리기 제물 문구). `<행위자>`는 `<이름>님`이다(원본 `%M`).

| 이벤트 | 문구 |
|---|---|
| `item:renamed` | `이름 명명 되었습니다.` |
| `item:renameObserved` | `<이름>님이 자신의 물건에 이름을 명명합니다.` |
| `item:remembered` | `당신은 초인의 돌에 이곳의 장소를 기억시킵니다. 초인의 돌이 갑자기 밝은 빛을 내다 다시 투명해 집니다.` |
| `item:rememberObserved` | `<이름>님이 초인의 돌에 이곳의 장소를 기억시킵니다. <이름>님초인의 돌이 갑자기 밝은 빛을 내다 다시 투명해 집니다.` |

문구의 단일 출처는 shared `RENAME_REMEMBER_TEXT`(거부·사용법·본인 문구, 관찰 문구의 고정 부분)다. 관찰 둘째 줄의 붙은 이름은 원문 그대로다(D12).

### 3.8 공유 파일 자리·동결·줄 수

이 토픽은 아래 자리에 항목 추가만 한다(수정으로 적은 줄 제외). 모든 자리는 peek-steal-skills(#344)의 삽입 지점(검색·추적 항목 바로 뒤, `commands.ts`는 `aliasCommands` import 뒤)과 변경되지 않은 줄 둘 이상 떨어져 있다. 행 번호는 develop f608bb4e 기준이다.

| 파일 | 이 토픽 자리 | #344 자리 |
|---|---|---|
| `packages/shared/src/protocol/commands.ts` | import: `import { forgeMakeCommandSchema, forgeOpenCommandSchema } …`(:25) 바로 뒤 1줄. union: `forgeMakeCommandSchema,`(:561) 바로 뒤 주석 1줄 + 2줄 | import `aliasCommands`(:17) 뒤, union `worldTrackCommandSchema,`(:346) 뒤 |
| `packages/shared/src/protocol/events.ts` | import: `import * as forgeEvents …`(:56) 바로 뒤 1줄. union: `forgeEvents.forgeObservedEventSchema,`(:625) 바로 뒤 주석 1줄 + 4줄 | import `searchTrackEvents`(:44) 뒤, union `worldTrackObservedEventSchema,`(:507) 뒤, `unveilCauseSchema` 주석(:155-156) |
| `packages/shared/src/protocol/index.ts` | `} from './forgeEvents.js'`(:222) 바로 뒤 새 export 블록 2개 | `searchTrackEvents.js` 블록(:54) 뒤 |
| `packages/shared/src/protocol/version.ts` | `PROTOCOL_VERSION` 수정 1줄 + 이력 주석 | 같은 줄(번호 경합, D13) |
| `packages/shared/src/protocol/chatText.ts` | 파일 끝 `containsForbiddenNameChars`(:60-62) 뒤 전역 정규식 1줄 + 함수 | 건드리지 않음 |
| `packages/server/src/ws/router.ts` | import: `import type { ForgeHandlerDeps } …`(:49) 바로 뒤 2줄. 필드: `readonly forge?`(:171) 바로 뒤 주석 + 필드. 등록: `forge:make` 등록 블록(:319-323) 바로 뒤 새 `if (deps?.renameRemember …)` 블록 | import `createTrackHandler`(:41) 뒤, 필드 `searchTrack?`(:163) 뒤, 등록 `world:track` 블록(:306-309) 뒤 |
| `packages/server/src/ws/commandRegistryDeps.ts` | import: `assembleForgeDeps`(:10) 바로 뒤. 조립: `forge: …`(:108) 바로 뒤 | import `assembleSearchTrackDeps`(:20) 뒤, 조립 `searchTrack:`(:117) 뒤 |
| `packages/client/src/commandLine/interpretCommandLine.ts` | import: `interpretTeachCommand`(:36) 바로 뒤 1줄. 분기: `if (handlerName === 'ply_aliases') …`(:156) 바로 뒤 1줄. `HANDLERS`: `['del_board', …]`(:130) 바로 뒤 1행 | import `interpretSearchTrackCommand`(:31) 뒤, `HANDLERS` `['track', …]`(:115) 뒤 |
| `packages/client/src/components/describeEvent.ts` | import: `describeForgeEvent`(:161) 바로 뒤. 분기: `if (forgeText …) return …`(:257) 바로 뒤 2줄 | import `describeSearchTrackEvent`(:169) 뒤, 분기 :273 뒤 |
| `packages/client/src/transport/errorLifetime.ts` | `'forge:observed': false,`(:78) 바로 뒤 주석 1줄 + 4행 | `'world:tracked'`(:105) 뒤, `'world:trackObserved'`(:168) 뒤 |
| `packages/client/src/components/combatLogFilter.ts` | `'forge:observed': false,`(:143) 바로 뒤 주석 1줄 + 4행 | `'world:trackObserved'`(:84) 뒤 |

**동결 파일(merge-base 대비 diff 0)**: `packages/shared/src/schema/character.ts`, `object.ts`, `packages/server/src/repo/characterBackfill.ts`, `packages/server/src/items/flags.ts`, `drop.ts`, `containerContents.ts`, `get.ts`, `inventoryOrder.ts`, `toOwnedObject.ts`, `packages/server/src/world/hexFlags.ts`(#344가 고친다), `recall.ts`, `tryMove.ts`, `roomTargetResolvers.ts`, `packages/server/src/ws/handlers/itemUseSpecialPotion.ts`·`itemUseSpecialPotion.realData.test.ts`, `itemHandlerCommon.ts`, `shopTrade.ts`, `inventoryView.ts`, `observerBroadcast.ts`, `itemCommandDeps.ts`, `liveWorldWiring.ts`, `liveWorldWiringBundle.ts`, `plugin.ts`, `packages/server/src/save/**`, `packages/shared/src/naming/legacyByteWidth.ts`, `protocol/payloads.ts`, `occupantRef.ts`, `inventoryItemView.ts`, `packages/client/src/commandLine/oracleVerbTable.ts`, `argForms.ts`, `tokenizeCommandLine.ts`, `composer*.ts`, `useComposer.ts`, `packages/client/src/transport/wsClient.ts`, `inventoryState.ts`, `packages/client/src/components/EventLog.tsx`, #344의 새 파일 전부(`peekSteal*`), `data/world/**`.

기존 테스트 파일 수정은 버전 숫자 단언(`version.test.ts`·`index.test.ts`), 이벤트 타입을 망라하는 표 테스트(`errorLifetime.test.ts`·`combatLogFilter.test.ts` — `combatLogFilter.test.ts`는 `EXPECTED` 행과 `FIXTURES` 견본이 함께 필요하다), `chatText.test.ts`의 새 함수 `describe` 블록 추가만 허용하고, 수정한 파일과 사유를 PR 본문에 적는다.

**기존 파일 줄 수 상한**(B = merge-base 줄 수, 착수 때 다시 잰다. 아래 B는 develop f608bb4e 값, 코드 상한 800):

| 파일 | B | 상한 |
|---|---|---|
| `packages/shared/src/protocol/commands.ts` | 743 | B + 4 |
| `packages/shared/src/protocol/events.ts` | 747 | B + 6 |
| `packages/shared/src/protocol/index.ts` | 336 | B + 24 |
| `packages/shared/src/protocol/version.ts` | 70 | B + 4 |
| `packages/shared/src/protocol/chatText.ts` | 62 | B + 10 |
| `packages/shared/src/protocol/chatText.test.ts` | 196 | B + 30 |
| `packages/server/src/ws/router.ts` | 513 | B + 10 |
| `packages/server/src/ws/commandRegistryDeps.ts` | 133 | B + 2 |
| `packages/client/src/commandLine/interpretCommandLine.ts` | 160 | B + 3 |
| `packages/client/src/components/describeEvent.ts` | 721 | B + 3 |
| `packages/client/src/transport/errorLifetime.ts` | 260 | B + 5 |
| `packages/client/src/components/combatLogFilter.ts` | 178 | B + 5 |
| `packages/client/src/transport/errorLifetime.test.ts` | 231 | B + 6 |
| `packages/client/src/components/combatLogFilter.test.ts` | 591 | B + 30 |
| `packages/shared/src/protocol/version.test.ts`·`index.test.ts` | 13·129 | B + 0(숫자 수정) |
| `docs/specs/transport-protocol.md` | 931 | B + 8 |
| `docs/specs/command-line-verbs.md` | 186 | B + 3 |
| `docs/specs/save-policy.md` | 326 | B + 1 |

#344와 합친 최대치(`commands.ts` 751, `events.ts` 761, `describeEvent.ts` 727)도 800 아래다. 새 파일은 모두 400줄 미만이다(§3.1 상한).

### 3.9 원본과의 알려진 차이

| 차이 | 원본 | 포트 |
|---|---|---|
| 이름 길이 | `strncpy` 79바이트, 한글 반쪽 바이트가 남을 수 있다 | `truncateLegacyBytes(…, 79)` — 넘치는 글자는 통째로 버린다 |
| 이름 문자 | 검사 없음 | 입력란이 이름 금지 집합(`containsForbiddenNameChars`)을 지우고 와이어 스키마가 다시 막는다(D5). 저장 스키마는 바꾸지 않는다 |
| 빈 이름 판정 위치 | 대상·OCNAME 판정 뒤 무응답 | 같다(빈 이름도 송신, 서버 3단계 무응답). 금지 문자만 있던 이름도 빈 이름이 된다 |
| 서수 0·100 이상 | `find_obj`에 그대로 넘긴다 | 와이어 범위 밖이라 "그런 물건은 없어요."로 로컬 거부 |
| `key[1]` 넘침 | 19바이트를 넘는 방 이름(실데이터 321방)이 `key[2]`·이후 필드로 넘친다 | `keys[1]`에 방 이름 전체, `keys[2]` 이후 불변 |
| `description` 넘침 | 57바이트 방 이름에서 1바이트 넘친다 | 자르지 않는다 |
| 투명 행위자 관찰 | 못 보는 사람에게 `누군가` | 투명 행위자를 못 보는 관찰자는 건너뛴다(#259 D1) |
| 이름 표시 | `%M`(볼 수 있는 투명 사람 `(*)`) | `님`만, `(*)` 표지 없음 |
| 줄바꿈 | 문구마다 `\n` | 한 이벤트 두 줄은 공백 하나로 잇는다 |
| 즉시 반영 | 라이브 구조체 직접 변경, 주기 저장 | write-behind `markObjectDirty` 1회 |

### 3.10 테스트 계획

**원본 줄 번호 대조 표**(`it.each`, 행마다 원본 줄을 이름에 넣는다):

| 행 | 원본 | 입력·상태 | 기대 |
|---|---|---|---|
| N1 | :1036-1040 | `명명`, `검 명명`, `검 2 명명` | 로컬 거부 사용법 문구 |
| N3 | :1051-1053 | `검 2 새이름 명명`, `검#2 새이름 명명`, `검 3검 명명`, `검 007 x 명명` | 서수 2 / 1(이름 `새이름`) / 3(이름 `검`) / 7 |
| N4 | :1059-1063 | 없는 이름, 착용 중인 물건, 서수 초과 | "그런 물건은 없어요." |
| N6 | :1073-1077 | OCNAME 없는 물건 | "명명 할수 있는 물건이 아닙니다.", 상태·마킹 0 |
| N8 | :1086-1089 | `name: ''`(OCNAME 있음) | 응답 없음, register·마킹·방 전송 0회 |
| N9 | :1093-1094 | 80바이트 이상 이름, 한글 경계 | 79바이트 안, 글자 통째 |
| N10 | :1095·:1099 | 성공 | OCNAME 0·ONAMED 1, 다른 비트 불변 |
| N11·N12 | :1096-1100 | 성공 | 본인 두 이벤트 순서, 관찰자 1건(본인 제외) |
| M1 | :1114-1118 | `기억` | 로컬 거부 사용법 문구 |
| M2 | :1122-1125 | 없는 이름 | "그런 물건은 없어요." |
| M3 | :1127-1130 | 방 1001에서 빈 돌 | "광장에선 기억을 시킬 수 없습니다." — 광장 판정이 빈 돌 판정보다 먼저 |
| M4 | :1132-1135 | value ≠ 1001(기억된 돌, 일반 물건) | "그것은 이미 어떤 장소를 기억하고 있습니다." |
| M5·M6 | :1137-1140 | 성공 | 본인·관찰자 문구(붙은 이름 포함) |
| M7 | :1142-1144 | 방 3630 "갈림길"에서 빈 돌 | value 3630, description "갈림길의 광경이 어른거립니다.", keys `["초인","갈림길"]` — 실데이터 기억된 돌(1.1.3)과 같은 값 |

**경계**: 이름 폭 78·79·80바이트(ASCII·한글·혼합), 서수 1·99·100·0, 방 이름 19·20·57바이트, `keys` 길이 0·1·2·3인 물건(기억), 같은 이름 물건 여럿 중 서수로 고르기, 투명 행위자·DM 투명 관찰자, 은신 중 행위자(은신 유지).

**fast-check property**:
- shared: 임의 유니코드 문자열에 대해 `itemRenameCommandSchema`는 `legacyByteWidth ≤ 79 ∧ ¬containsForbiddenNameChars`일 때만 받는다. `stripForbiddenNameChars(s)`는 늘 `containsForbiddenNameChars === false`이고 멱등이다.
- client: 임의의 `<단어> [숫자] <이름> 명명` 줄에 대해 결과는 허용 거부 문구 집합(사용법·"그런 물건은 없어요.") 안이거나 `clientCommandSchema`를 통과하는 `item:rename`이고, 그 `name`·`ordinal`은 원문 재해석 참조 모델과 같다. `기억` 줄도 같은 형태로.
- server: 임의 소지품·지목에 대해 성공이면 대상 문서 하나만 바뀌고(명명: `name`과 비트 43·47만, 기억: `value`·`description`·`keys[1]`만) 다른 문서는 참조까지 같으며 `markObjectDirty` 1회, 거부면 register·마킹·방 전송 0회.

**실데이터**(`renameRemember.realData.test.ts`): OCNAME 템플릿 14개 목록 고정, `value == 1001` 템플릿이 640 하나, 방 1001 "광장" 존재, 방 사물함의 기억된 돌 5개가 `rememberRoom(빈 돌, 그 방)`과 같은 값.

**마킹 순서**(`renameRememberMarkOrder.test.ts`): 두 명령 모두 register 다음 `markObjectDirty` 1회, 캐릭터 마킹 0회.

**실소켓 통합**(`renameRememberLiveWorld.integration.test.ts`, Mongo 하네스 `mongoSocketHarness.testutil.ts` — 동결, 인자 변경 없음): ① 칵테일(599)을 명명 → 소켓 이벤트 순서, 관찰자 통지 → 연결을 닫고 저장 문서에서 이름·OCNAME·ONAMED 확인 → 재접속 소지품 이름 확인. ② 빈 돌을 방 R에서 기억 → 저장 문서 value·description·keys → 같은 돌을 `마셔`로 먹으면 R로 이동(`world:room` R). ③ 광장 거부가 저장 문서를 바꾸지 않는다.

**라우터·deps**: `router.renameRemember.test.ts`(필드가 있을 때만 두 타입 등록), `renameRememberDeps.test.ts`(참조 그대로).

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| D1 범위·분할 | #346을 다섯 갈래로 나누고 이 토픽은 명명·기억만 옮긴다. 나머지는 §1.3 후속 토픽 표 | 여덟 동사가 물건 문서·캐릭터 필드·새 컬렉션·최대치 식으로 저장 계층이 갈린다. 명명·기억은 스키마 변경이 없어 병행 토픽과 버전을 다투지 않는다 |
| D2 스키마 | 캐릭터·물건 저장 스키마를 바꾸지 않는다. `schemaVersion` 불변, backfill 없음 | 바뀌는 `name`·`flags`·`description`·`keys`·`value`는 모두 소유 문서 v2 필드다(제련 D8 선례) |
| D3 와이어 | 새 명령 `item:rename{target, ordinal?, name, id?}`·`item:remember{target, ordinal?, id?}`와 이벤트 `item:renamed`·`item:renameObserved`·`item:remembered`·`item:rememberObserved`를 새 파일 두 개(`renameRememberCommands.ts`·`renameRememberEvents.ts`)에 둔다 | `commands.ts`·`events.ts`가 800줄 상한에 가깝다(incinerate·forge 선례). 지목은 기존 `targetOrdinalPayloadSchema`를 쓴다 |
| D4 서수·이름 해석 위치 | 클라이언트가 원문 줄을 원본(:1043-1083)대로 다시 읽어 서수·이름을 정하고, 대상 이름은 토크나이저 첫 인자를 쓴다. 서버는 와이어 값만 판정한다 | 원본은 파서 서수를 버리고 원문에서 다시 읽는다. 원문 줄은 클라이언트에만 있다. 서버에 원문을 보내면 동사 분리 규칙이 두 곳에 생긴다 |
| D5 이름 문자 규칙 | 입력란이 이름 금지 집합(`containsForbiddenNameChars`, 본문 금지 집합 + ZWNJ·ZWJ)을 지우고(새 `stripForbiddenNameChars`) 79바이트로 자른다. 와이어 스키마가 같은 규칙으로 다시 막고, 저장 스키마는 바꾸지 않는다. 괄호·색 코드는 막지 않는다 | 물건 이름은 관찰자 문구·소지품 목록에 그대로 나와 양방향·보이지 않는 문자가 표시를 속일 수 있다. #338 교훈대로 저장 스키마는 구조·길이만 본다. 원본에 없는 괄호 규칙(제련 이름 규칙)은 들이지 않는다 |
| D6 빈 이름 | 빈 이름도 송신하고 서버가 대상·OCNAME 판정 뒤 응답 없이 끝낸다. 와이어 `name`은 빈 문자열을 허용한다. 응답 없음은 핸들러가 `undefined`를 돌려 표현한다(`itemHandlerCommon.ts`의 `HandlerResult`는 `undefined`를 포함하지 않으므로 반환 타입은 `CommandHandler`의 `HandlerResult \| undefined`) | 원본은 빈 이름을 대상·OCNAME 판정 뒤에 본다(:1086). 클라이언트에서 끊으면 없는 물건·명명 불가 물건 문구가 사라진다. 응답 없음 결과 종류를 입력란에 새로 만들지 않아도 된다 |
| D7 이름 상한 | 원본 바이트 폭(`legacyByteWidth`) 79, 넘치는 글자는 통째로 버린다. 상수 `ITEM_RENAME_MAX_BYTES` 하나를 입력란·스키마가 함께 쓴다 | 원본 `strncpy(…, 80)` + `name[79]=0`. 한글 반쪽 바이트는 웹에서 표현할 수 없다(줄임말·제련 폭 규칙 선례) |
| D8 영속 | 제자리 교체(`replaceById`) + `markObjectDirty` 1회. 등록 전에 `isStorableObject`로 막는다 | 상점 수리와 같은 조합이다. 문서 한 건 write라 중간 상태가 없다(줘 D7) |
| D9 기억 대상 판정 | 원본처럼 `value === 1001`만 본다(종류·OSPECI·이름 검사 없음). 방 플래그(RNOTEL 등)도 보지 않는다 | 원본 판정 그대로다. 실데이터에서 1001 값 템플릿은 돌 하나다. 먹을 때 입장 게이트를 보지 않는 것도 원본과 같다(`itemUseSpecialPotion.ts` 머리말) |
| D10 기억 새김 형식 | `description` = `<방 이름>의 광경이 어른거립니다.`, `keys[1]` = 방 이름 전체, `value` = 방 번호. 자르지 않고 `keys[2]` 이후는 그대로 둔다. `keys`가 2개 미만이면 `keys[0]`을 `''`로 채운다 | 원본 `sprintf` 넘침(19바이트 `key[1]`, 80바이트 `description`)은 메모리 손상이라 재현 대상이 아니다. 실데이터의 기억된 돌 5개가 이 형식이다 |
| D11 무작위·대기·은신 | `rng`·대기 저장소·`releaseStealth`를 싣지 않는다. 실명·직업·전투 검사도 없다 | 원본에 없다 |
| D12 문구 | 원문 그대로 둔다 — 관찰 둘째 줄의 붙은 이름(`<이름>님초인의 돌이…`), 늘 "초인의 돌"인 문구, 사용법의 `<이름>` 포함. 두 줄은 공백 하나로 잇는다 | 완료 기준이 "원본 판정·문구"다. 줄 잇기는 incinerate 선례 |
| D13 번호 | `PROTOCOL_VERSION` = merge-base develop + 1. develop이 앞서면 develop + 1로 다시 매긴다. peek-steal-skills(#344)와 같은 수를 다투며 나중에 병합하는 쪽이 재번호한다 | 줘·태워·검색 추적·제련과 같은 규칙 |
| D14 관찰자 | 본인 제외, 투명 행위자를 못 보는 관찰자 건너뜀, 이름이 해석되지 않으면 생략, 전송 격리. 은신(PHIDDN) 행위자도 통지한다 | 원본 `broadcast_rom`은 은신을 보지 않는다. 투명 처리는 #259 D1 선례 |
| D15 기준 문서 | 새 `docs/specs/growth-personal-commands.md`를 #346 전체의 기준 문서로 만들고 명명·기억 절과 §후속 자리(§1.3 표)를 둔다. 후속 토픽은 이 문서에 절을 더한다 | 이슈 하나에 기준 문서 하나(thief-search-skills D15 선례). 물건 문서(`items-equipment.md`)에 두면 후속 캐릭터 명령이 다른 문서로 흩어진다 |
| D16 공유 파일 자리 | §3.8 표 — 제련(#345) 항목 바로 뒤를 쓰고, 입력란은 `ply_aliases` 분기 뒤·`HANDLERS` 끝을 쓴다 | #344 자리(검색·추적 항목 바로 뒤, `aliasCommands` import 뒤)와 변경되지 않은 줄 둘 이상 간격이다 |
| D17 composer | 쓰지 않는다 | 두 명령 모두 한 줄 입력이다. 후속 묘사·메모도 원본이 한 줄(31·80바이트)이라 composer 대상이 아니다. 직업전환 확인만 composer 후보다 |

## 5. Non-goals

- 향상·직업전환·칭호·칭호삭제·묘사·메모(§1.3 후속 토픽).
- 캐릭터 이름 바꾸기(원본에 없다)와 이름 유일성.
- ONAMED 소비처 `교환`(`trade`, `command10.c:709`) — #343 남는 passthrough. 이식할 때 ONAMED 거부를 넣는다(기준 문서 §후속 자리에 적는다).
- 초인의 돌 생성(`update_moonstone`, `update.c:728-748` — 무작위 방에 돌 떨어뜨리기·전 서버 공지)과 돌 줍기 제한 변경. 줍기 제한(`items/get.ts`)은 이미 있다.
- 돌 먹기 경로(`itemUseSpecialPotion.ts`)의 입장 게이트 추가 — 원본에 없다.
- 이름 정렬 재삽입, 메뉴·버튼 UI(#62), DM 투명 `(*)` 표지, 비활성 ONEWEV "이벤트" 기록 코드(:1065-1072).

## 6. Open Questions

없음. 작성 중 나온 질문은 결정으로 닫았다.

- 명명이 캐릭터 이름인가 물건 이름인가 → 물건(원본 머리 주석 :1019와 본문). D1·§1.1.
- 금지 문자 규칙을 물건 이름에도 적용하는가 → 적용한다, 와이어 단계에서만(D5).
- 빈 이름을 클라이언트에서 끊는가 → 끊지 않는다(D6).
- 기억이 돌인지 확인하는가 → 원본처럼 `value`만 본다(D9).
- `key[1]`·`description` 넘침을 재현하는가 → 하지 않는다(D10).
- 기준 문서를 어디에 두는가 → 새 문서(D15).

## 7. Related Documents

- 원본: `legacy/muhan/src/command8.c:1015-1147`(`chg_name`·`moon_set`), `command1.c:460·670-690`(`fullstr`·`cut_command`), `global.c:384·436`, `mtype.h:519·523`(OCNAME·ONAMED), `magic1.c:540-600`(돌 먹기), `command10.c:709-712`(ONAMED 교환 거부), `update.c:728-748`(돌 생성)
- 후속 토픽 원본: `command11.c:942-1105`(향상), `command7.c:1111-1196`(직업전환), `alias.c:322-370·373-447`(칭호·색 코드), `command12.c:84-140`(메모)·`:463-498`(묘사), `player.c:243-248`(메모 표시), `command2.c:184-191`·`room.c:635-667`·`command4.c:106`(묘사 표시)
- [`docs/specs/smithy-forge.md`](../../docs/specs/smithy-forge.md) — 새 도메인 명령·관찰자·`isStorableObject` 선례, 이름 폭 규칙
- [`docs/specs/item-burn-appraise.md`](../../docs/specs/item-burn-appraise.md) — 미착용 소지품 지목, 두 줄 잇기
- [`docs/specs/thief-search-skills.md`](../../docs/specs/thief-search-skills.md) — 이슈 하나 기준 문서 하나, 공유 파일 자리 표 형식
- [`docs/specs/save-policy.md`](../../docs/specs/save-policy.md) — 마킹 순서 표(상점 수리·줘 행)
- [`docs/specs/transport-protocol.md`](../../docs/specs/transport-protocol.md) — 와이어 명령·번호
- [`docs/specs/command-line-verbs.md`](../../docs/specs/command-line-verbs.md) — 남는 passthrough 표
- [`docs/specs/info-commands.md`](../../docs/specs/info-commands.md) — H-D6·L-D4(묘사 자리), 칭호 표(후속 D 갈래)
- [`docs/specs/mail.md`](../../docs/specs/mail.md) §composer — composer 계약(이 토픽은 쓰지 않는다)
- [`docs/specs/name-matching.md`](../../docs/specs/name-matching.md) — `name` + `keys[0..2]` 접두 매칭(기억 뒤 `keys[1]` 변화)
- 이슈 #346, #304(이름 금지 문자 후속), #338(저장 스키마와 와이어 위생 분리), #344(병행 토픽 peek-steal-skills)
