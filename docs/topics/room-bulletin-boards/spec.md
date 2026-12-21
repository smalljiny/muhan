# 방 게시판 Spec

**Status**: Draft
**Date**: 2026-12-21
**Author**: mario
**Issue**: #37 (partial)

> **Scope**: 에픽 #37 "E7: 소셜·채널"의 세 번째 토픽을 둘로 나눈 뒤쪽(3b)이다. 방 게시판 물건 — `게시판`(목록)·`써`·`<번호> 읽어`·`게시판 <번호> 글삭제`(삭제·복구)와 `봐`의 게시판 분기 — 을 원본 판정 순서·문구·권한대로 옮기고, 원본의 `system("mv -f …")`(전역 불변식 6)를 글 하나 = 문서 하나(원자 쓰기)로 없앤다. 여러 줄 본문은 3a `post-office-mail`이 만든 줄 모으기 입력(composer)에 게시판 갈래(제목 단계·`!!` 취소)를 더해 받고, 저장소는 3a가 만든 묶음 패스스루 seam에 `boardStore?`를 더해 주입한다. **3a 병합 뒤 착수한다**(D15). 와이어를 바꾸므로 프로토콜 버전을 병합 직전 develop+1로 올린다(D14). 우편은 3a, 패거리 공지(`패거리공지`)·패거리 방 진입 제한은 토픽 4 몫이다(§5).

## 1. Overview

### 1.1 Background

**포트에는 게시판이 없다.** 웹 클라이언트 동사 표(`packages/client/src/commandLine/oracleVerbTable.ts`)에 `써`·`글삭제`·`게시판`(:203-205)이 있으나 해석 핸들러 표(`commandLine/interpretCommandLine.ts:31-82`)에 항목이 없어 모두 passthrough(`debug:echo`)로 간다. `읽어` 단독의 게시판 분기는 `interpretItemUseCommand.ts:4-5`가 "범위 밖(E7)"으로 남겨 지목 없는 `item:read`로 보낸다. `봐`는 게시판 물건을 일반 아이템 묘사로 처리한다(`info-commands.md:298` L-D3 "게시판은 #37").

**콘텐츠는 있다.** 게시판 물건(`special` 4 = SP_BOARD, `type` 100~120)은 기준 월드(`data/world/rooms.json`)의 23개 방에 놓여 있다 — 방 1002·1075(무한대전 게시판, type 100), 1007·3440(관리용 게시판, 120), 패거리 방 3225~3364·3445(패거리 게시판, 101~116). 플래그 `0100060000000000`은 OPERMT(0)·ONOTAK(17)·OSCENE(18)이다. 방 3328·3349에는 같은 type 게시판이 둘씩 있고, 방 3339의 "은영단 게시판"(type 107)만 `special` 7이다. 아이템 템플릿 인덱스는 `type > 14`를 빼므로(`items-equipment.md:75`) 게시판은 방 JSON에 임베드된 바닥 아이템(`ItemInstance`, `type`·`special`·`keys` 보존)으로만 존재한다.

**원본 데이터는 없다.** 원본 게시판 디렉토리(`MUDHOME/board/*`)와 `board_index` 파일은 저장소에 없다. 그래서 포트 변환기(`packages/port`)의 변환 대상이 아니며 새 컬렉션은 빈 상태로 시작한다.

**3a가 만든 것** (이 토픽 착수 시점의 develop): `mails` 우편, 줄 모으기 상태기계 `client/src/commandLine/composer.ts`(시작 이벤트 → 갈래 상태 표, `idle`·`mail` 갈래)와 `useComposer`, 묶음 선택 필드 `mailStore?`의 `liveWorldWiringBundle.ts` → `liveWorldWiring.ts` → `CommandDepsWiring` 패스스루, "저장소가 있을 때만 명령 등록" 패턴, 시작·확정 두 단계 명령 형태(3a D4), `RPOSTO` 상수. command-aliases의 `legacyByteWidth.ts`·명령 대기열도 3a를 거쳐 이미 있다.

**명령 테이블** (`legacy/muhan/src/global.c`, EUC-KR — `iconv -f euc-kr -t utf-8 -c`)

| 명령 | 줄 | cmdno | 함수 |
|---|---|---|---|
| `써` | :381 | 92 | `writeboard` (`board.c:176-202`) → `write_board` (:204-321) |
| `글삭제` | :382 | 93 | `del_board` (`board.c:390-457`) |
| `게시판` | :383 | 94 | `look_board` (`board.c:66-91`) → `list_board` (:94-174) |
| `읽어` | :310 | 40 | `readscroll` (`magic1.c:352-`) — 인자 없고 동사 서수 > 1이면 `read_board` (:364-373 → `board.c:323-388`) |
| `봐` | :249 | 2 | `look` (`command2.c:34-`) — 찾은 물건이 SP_BOARD면 `list_board` (:106-115) |
| `패거리공지` | :441 | 148 | `family_news` (`post.c:287-347`) — 토픽 4로 옮긴다(§1.1.3) |

입력 해석은 첫 토픽과 같다 — 줄 끝 단어가 동사(`str[0]`), 앞 단어가 인자(`str[1]…`), 숫자 조각은 직전 항목의 서수(`val`)다(`command1.c:505-580`). `3 읽어`는 동사 서수 `val[0]=3`, `게시판 5 글삭제`는 `str[1]="게시판"`·`val[1]=5`다. 숫자가 없으면 서수는 1이다.

#### 1.1.1 오라클 판정 표 — 게시판

**판별** — 게시판은 방 물건이다. 목록·쓰기·읽기는 방 바닥에서 키워드 `"게시판"`의 첫 일치 물건(`find_obj(…, "게시판", 1)`, 시야 게이트 포함)을 쓰고 `special`을 보지 않는다. 글삭제(:411)와 `봐`(command2.c:111)만 `special == SP_BOARD`(4, `mtype.h:556`)를 요구한다. 어느 게시판인지는 물건의 `type`이 `board_dir` 표(`board.c:33-57`)로 고른다 — 100 `info`, 101~115 `family1`~`family15`, 116 `family`, 120 `user`. 같은 type의 물건은 어느 방에 있든 같은 게시판이다(`docs/board_make`).

**저장 형식** — 게시판마다 디렉토리 하나. `board_index`는 256바이트 고정 레코드(`BOARD_INDEX` :18-31: `num`, `upload[16]`, 년·월·일·시·분·초, `line`, `readnum`, `title[40]`)의 배열이고 본문은 `board.<번호>`다. 번호는 기존 레코드 수 + 1이다(삭제해도 레코드는 남는다). `readnum < 0`이 "삭제됨"이다. 상한(글 수·줄 수·줄 길이)은 없다.

| 함수 | 순서 | 줄 | 조건 | 결과 |
|---|---|---|---|---|
| `look_board` | 1 | :77-83 | 키워드 일치 물건 없음 | "이곳에는 게시판이 없습니다." |
| | 2 | :85-88 | — | PNOBRD를 켜고 `list_board(0)` 뒤 끈다 |
| `list_board` 0 | 1 | :105-106 | — | 방의 다른 사람에게 "%M이 게시판을 봅니다." |
| | 2 | :109-117 | `type`이 표에 없음 | "잘못된 게시판입니다." |
| | 3 | :119-123 | 색인 파일 열기 실패 | "인덱스화일을 읽을수 없습니다." |
| | 4 | :124-129 | 레코드 없음 | "등록된 게시물이 없습니다." |
| `list_board` 1 | 1 | :135-139 | 입력이 `.` | "게시물을 그만 봅니다." |
| | 2 | :141-161 | — | 머리 " 번호 올린이       날짜  줄수 조회 제목" + `-` 75개, 최신부터 20행: `" %4d %-12s %02d/%02d %4d %4d %-40s"`(번호·올린이·월/일·줄수·조회·제목). class < DM이면 `readnum < 0` 행을 건너뛴다 |
| | 3 | :162-171 | 남은 레코드 있음 | "다음 게시물을 계속 보시려면 [Enter]를, 중단하시려면 [.]을 누르세요." 후 다음 쪽 대기 |
| `writeboard` | 1 | :187-193 | 키워드 일치 물건 없음 | "이곳에는 게시판이 없습니다." |
| `write_board` 0 | 1 | :218-219 | — | 방의 다른 사람에게 "%M이 게시판에 글을 씁니다." |
| | 2 | :222-230 | `type`이 표에 없음 | "잘못된 게시판입니다." |
| | 3 | :232-244 | 색인·임시 파일(`<디렉토리>/<이름>`) 실패 | "인덱스화일을 읽을수 없습니다." / "화일을 생성할 수 없습니다." |
| | 4 | :248-252 | — | 프롬프트 "제목: " |
| `write_board` 1 | 1 | :255-260 | 제목이 빈 줄 | "게시물 작성을 취소합니다." |
| | 2 | :262-272 | — | 제목을 40바이트로 자르고 "게시물을 작성합니다. 끝내시려면 행의 처음에 [.]을 입력하십시요." + "중간에 취소하시려면 행의 처음에 [!!]를 입력하십시요." + 줄 프롬프트 `"%3ld: "`(1부터) |
| `write_board` 2 | 1 | :276-283 | 줄이 `!!`로 시작 | 임시 파일 삭제, "게시물 작성을 취소합니다." |
| | 2 | :284-310 | 줄이 `.`로 시작 | 번호 = 레코드 수 + 1, `system("mv -f <디렉토리>/<이름> <디렉토리>/board.<번호>")`, 레코드(올린이·현지 시각·줄수·`readnum` 0·제목) 추가, "게시물이 등록되었습니다." |
| | 3 | :312-319 | 그 밖 | 줄을 임시 파일에 쓰고(길이 제한 없음) 다음 줄 프롬프트 |
| `readscroll` | — | `magic1.c:364-373` | 인자 없고 `val[0] > 1` | 키워드 일치 물건 없으면 "무엇을 읽습니까?"(끝 줄바꿈 없음), 있으면 `read_board` |
| `read_board` | 1 | :334-342 | `type`이 표에 없음 | "잘못된 게시판입니다." |
| | 2 | :344-348 | 색인 열기 실패 | "인덱스화일을 읽을수 없습니다." |
| | 3 | :350-355 | 번호 < 1 또는 > 레코드 수 | "범위에 벗어나는 게시물입니다." |
| | 4 | :359-363 | `readnum < 0`이고 class < DM | "삭제된 게시물입니다." |
| | 5 | :364-365 | — | 방의 다른 사람에게 "%M이 게시판의 글을 읽습니다." |
| | 6 | :367-374 | — | "번호: %d  올린이: %s  제목: %s" / "올린날: 19%d년 %d월 %d일 %d시 %d분  총줄수: %d  읽은횟수: %d" / `-` 63개 (증가 **전** 값) |
| | 7 | :376-382 | 읽는 이 ≠ 올린이 | `readnum`이 음수면 1 감소, 아니면 1 증가 |
| | 8 | :385-386 | — | 본문 출력(`view_file`) |
| `del_board` | 1 | :402-406 | 인자 없음, `str[1] ≠ "게시판"`, 또는 `val[1] == 1`이고 class < DM | "사용법: 게시판 <번호> 글삭제" |
| | 2 | :408-414 | 키워드 일치 물건 없음 또는 `special ≠ SP_BOARD` | "이곳에는 게시판이 없습니다." |
| | 3 | :416-425 | `type`이 표에 없음 | "잘못된 게시판입니다." |
| | 4 | :427-431 | 색인 열기 실패 | "인덱스화일을 읽을수 없습니다." |
| | 5 | :433-436 | 번호 > 레코드 수 | "범위에 벗어나는 게시물입니다." |
| | 6 | :440-444 | 올린이 ≠ 행위자이고 class < DM | "당신에게는 삭제할 권한이 없습니다." |
| | 7 | :445-452 | — | `readnum = -readnum`, 0이면 −1. 결과가 음수면 "게시물이 삭제되었습니다.", 아니면 "삭제된 게시물을 복구하였습니다." (같은 명령이 복구도 한다, 관찰자 통지 없음) |
| `look` | — | `command2.c:88-115` | 소지품 → 착용 → 방 바닥 순으로 찾은 물건이 SP_BOARD | `list_board(0)`(PNOBRD 토글 없음) |

메모:
- **#1은 읽을 수 없다.** `1 읽어`는 서수가 없는 `읽어`와 같아 `val[0] > 1`에 걸리지 않는다. 비-DM의 `게시판 1 글삭제`도 사용법으로 거부된다(:403). `docs/board_make`는 운영자가 게시판을 만든 뒤 글 하나를 쓰고 1번을 지우라고 안내한다.
- **값 결함**: 저장 줄수는 실제 줄 수 + 1이다(`board_pos`가 1에서 시작해 줄마다 증가, :265·:302·:316). 연도는 `tm_year`를 `"19%d년"`으로 찍어 2000년 이후 "19126년"이 된다(:296·:369). 삭제 시 조회 0은 −1이 되어 복구하면 1이 된다(:446). 범위 검사 실패 경로에서 색인 핸들이 닫히지 않는다(:433-436).
- **PNOBRD 덮어쓰기**: `look_board`·`writeboard`가 PNOBRD(잡담듣기 거부 비트)를 켰다 끈다(:85-88·:195-198). 사용자가 켜 둔 잡담듣기 거부가 게시판을 볼 때마다 꺼진다.
- **셸 인젝션**: 글 등록이 플레이어 이름을 셸 명령 문자열에 넣어 `system()`으로 실행한다(:289-292). 에픽 전역 불변식 6의 대상이다.
- **패거리 게시판 권한은 게시판 코드에 없다.** type 101~116 게시판도 방에 들어간 누구나 읽고 쓴다. 접근 제어는 패거리 방 진입(RONFML 38 등, 방 3225·3322·3339·3364는 38, 방 3314는 아님)이 맡는다. 포트의 RONFML은 지금 `봐` 출구 엿보기 거부에만 쓰인다(`roomFlags.ts:74-75`).
- 방 3339의 `special` 7 게시판은 목록·쓰기·읽기는 되고 글삭제·`봐` 분기는 되지 않는다.

#### 1.1.2 포트 현황 (재사용 지점)

| 필요 | 포트 지점 | 메모 |
|---|---|---|
| 방 바닥 물건 지목 | `world/roomTargetResolvers.ts:265` `resolveRoomItem(room, query, observerFlags, ordinal)` | `isItemTargetable`(OINVIS 시야)·키워드 접두 일치(`matchTarget`). 게시판 키워드 `"게시판"` 첫 일치에 그대로 쓴다 |
| 방 관찰자 통지 | `ws/observerBroadcast.ts:81` `actorObservedFor` | 투명 행위자는 감지 못하는 관찰자에게 보내지 않는다(#259 D1). 원본 `%M` "누군가" 대신 포트 관례를 따른다 |
| `봐` 분기 | `ws/handlers/infoLook.ts` ④ 소지품 → 방 바닥(`resolveRoomItem`) → `judgeLookItem` | 찾은 물건이 SP_BOARD면 목록으로 가는 분기를 더한다 |
| 저장소 주입 | 3a의 `mailStore?` 묶음 패스스루(`liveWorldWiringBundle.ts` → `liveWorldWiring.ts` → `CommandDepsWiring`, 원 선례 `objectTemplates` `liveWorldWiringBundle.ts:79` → `liveWorldWiring.ts:148,537`) | 같은 자리에 `boardStore?`를 더한다. `plugin.ts`(748줄, 상한 750)는 늘리지 않는다 |
| 리포지토리 | `repo/bankRepository.ts`, 3a의 `repo/mailRepository.ts`(생성자 `Db`, `init()` 인덱스, 경계 스키마 검증) | 같은 관례 |
| 줄 모으기 | 3a의 `commandLine/composer.ts`·`useComposer` | 시작 이벤트 → 갈래 상태 표에 `board:composing` 행과 `boardTitle`·`boardBody` 갈래를 더한다 |
| 원본 바이트 폭 | `shared/src/naming/legacyByteWidth.ts`(`legacyByteWidth`·`truncateLegacyBytes`, ASCII 1·그 밖 2) | command-aliases가 더했다 |
| 본문 금지 문자 | `shared/src/protocol/chatText.ts` `containsForbiddenChatChars` | 줄·제목 검증에 쓴다. `normalizeChatText`는 들여쓰기를 지우므로 쓰지 않는다 |
| 고정 폭 서식 | `client/src/components/legacyPad.ts` | 올린이 `%-12s`·제목 `%-40s` |
| DM 판정 | `combat/constants.ts` `DM`(12) | 원본 `class < DM`은 DM만 통과(SUB_DM 11 제외) |

#### 1.1.3 판정

| 항목 | 판정 | 근거 |
|---|---|---|
| 게시판 목록·쓰기·읽기·글삭제·`봐` 분기 | **이 토픽** | §1.1.1 |
| `system()`·파일 경로에 이름 넣기 제거 | **이 토픽**(게시판 몫) | 전역 불변식 6. 저장은 MongoDB 문서이고 이름은 경로·명령 문자열에 닿지 않는다 |
| 줄 모으기 게시판 갈래(제목·`!!` 취소) | **이 토픽** | 3a composer에 갈래를 더한다(D9) |
| 우편 3명령·편지 알림·composer 본체 | **3a `post-office-mail`** | 분할(§1.3) |
| 패거리 공지(`패거리공지`, 접속 때 패거리 공지 출력) | **토픽 4로 이관** | 패거리 번호(`daily[DL_EXPND].max`)·두목(PFMBOS, 에픽 Open Q 5) 판정이 필요하다. 패거리 모델 없이 옮기면 권한을 만들어 내야 한다 |
| 패거리 방 진입 제한 | **범위 밖** | 토픽 4. 게시판 코드에는 원본에도 권한이 없다 |

### 1.2 Purpose

방 게시판에 글을 남기고 읽고 지우게 한다. 원본의 판정 순서·문구·권한을 지키고, 파일·셸 호출이 만든 결함(셸 인젝션, 동시 쓰기 번호 경쟁, 상한 없음, 화면 값 결함)은 문서 단위 원자 쓰기·원자 번호 발급과 상한으로 없앤다.

### 1.3 분할 결과와 선행 의존 (Mergeable Unit Check)

원 스펙(우편과 방 게시판)은 우편(3a)과 게시판(3b)이 각각 혼자 배포할 수 있어 **두 토픽으로 나누기로 했다**(D1). 이 문서는 게시판 몫이다. 공유하는 줄 모으기 입력·저장소 주입 seam은 3a가 먼저 만들고 이 토픽이 재사용한다.

| 순서 | 토픽 | 목표 | 의존 |
|---|---|---|---|
| 3a | `post-office-mail` | 우편 저장, 우편 명령, 편지 알림, 줄 모으기 입력(우편 갈래), 와이어·문서(우편 몫) | command-aliases 병합 |
| 3b | `room-bulletin-boards` (이 문서) | 게시판 저장, 게시판 명령, `봐` 분기, 줄 모으기 게시판 갈래, 와이어·문서(게시판 몫) | **3a 병합**(D15) |

| 기준 | 판정 |
|---|---|
| Independently deployable | 예 — 우편과 무관한 새 명령과 `봐` 분기만 늘어난다 |
| Independently revertible | 예 — `봐` 분기를 되돌리면 L-D3(일반 묘사)로 돌아가고, 새 컬렉션은 되돌린 빌드가 읽지 않는다(§3.7). 3a의 composer·seam은 게시판 갈래·필드만 빠지고 남는다 |
| Independent of other PRs | **아니오** — 3a 병합 뒤 develop에서 브랜치를 만든다(D15). 와이어 번호는 병합 직전 재번호(D14) |
| Coupling Rationale | 해당 없음 — 목표 다섯은 게시판 한 흐름의 의존 사슬이다(저장 없이는 명령이 없고, `봐` 분기는 목록 경로를 쓴다) |

## 2. Goals

1. **G1 게시판 저장.** 새 컬렉션 `boardPosts`(글 하나 = 문서 하나)와 `boardCounters`(게시판별 번호)를 둔다. 번호 발급·조회수·삭제/복구 토글은 단일 원자 갱신이다. `readnum` 부호 규칙은 원본 그대로다. 글 100줄·줄 255바이트·제목 40바이트·목록 100행 상한을 둔다(D2·D3·D10).
2. **G2 게시판 명령.** `board:list`·`board:compose`·`board:post`·`board:read`·`board:delete`가 §1.1.1의 판정 순서·문구·권한(올린이 또는 DM)으로 답하고, 목록·쓰기 시작·읽기는 방 관찰자에게 `board:observed`를 보낸다. `<번호> 읽어`(번호 ≥ 2, 인자 없음)는 `board:read`로 간다(D4·D5·D6·D7).
3. **G3 `봐` 게시판 분기.** `봐`가 찾은 물건이 SP_BOARD면 그 물건의 게시판 목록(`board:listing`)과 관찰자 통지를 보낸다(D8).
4. **G4 줄 모으기 게시판 갈래.** 3a composer에 `board:composing` 시작과 `boardTitle`·`boardBody` 갈래를 더한다. 빈 제목·`!!`로 시작하는 줄이 취소, `.`로 시작하는 줄이 끝이다. 모은 제목·줄은 `board:post` 하나로 보낸다(D9).
5. **G5 와이어·문서.** 게시판 명령·이벤트를 판별 union에 등록하고 `PROTOCOL_VERSION`을 병합 직전 develop+1로 올린다. 상세는 새 `docs/specs/bulletin-boards.md`에 두고 `transport-protocol.md`에는 버전·이력·링크만 더한다(D14·D16).

## 3. Architecture

### 3.1 구성 요소

| 계층 | 파일 (새 = 새 파일) | 역할 |
|---|---|---|
| shared | 새 `protocol/boardCommands.ts`·`protocol/boardEvents.ts` | 상한·원문 문구(`BOARD_TEXT`, `// board.c:<줄>`)·게시판 번호 집합·명령 5종·이벤트 6종 |
| shared | `protocol/commands.ts`·`events.ts`·`index.ts`·`version.ts` | union 등록·배럴·버전 |
| server repo | 새 `repo/boardRepository.ts` | `init()`, `allocateNumber`, `insertPost`, `listPosts`, `readAndCount`, `toggleDeleted` |
| server domain | 새 `board/boardGates.ts`·`board/boardService.ts` | 게시판 물건 해석(키워드·SP_BOARD·type 표)·권한·번호 규칙 |
| server ws | 새 `ws/handlers/board.ts`, 새 `ws/boardDeps.ts` | 핸들러·deps 조립 |
| server ws | `ws/liveWorldWiringBundle.ts`·`ws/liveWorldWiring.ts` | 3a의 `mailStore?` 옆에 선택 필드 `boardStore?` 패스스루(D11) |
| server ws | `ws/commandRegistryDeps.ts`·`ws/router.ts` | `CommandDepsWiring` Pick에 `boardStore`, `GameCommandDeps.board?`, 저장소가 있을 때만 명령 등록(없으면 `unknown_type`) |
| server ws | `ws/handlers/infoLook.ts`·`ws/infoDeps.ts` | `봐` ④에서 SP_BOARD 분기(G3) |
| server boot | `index.ts` | `BoardRepository` 생성·`init()`·묶음 필드 |
| client | 새 `commandLine/interpretBoardCommand.ts`, `interpretCommandLine.ts`(HANDLERS 3행), `interpretItemUseCommand.ts`(`<번호> 읽어`) | SOV 해석 |
| client | `commandLine/composer.ts`(게시판 갈래), `useComposer`(시작 이벤트 연결) | 줄 모으기 게시판 갈래(G4) |
| client | 새 `components/describeBoardEvent.ts`, `describeEvent.ts`·`errorLifetime.ts`·`combatLogFilter.ts` | 문구·분류표 |

### 3.2 와이어 계약 (프로토콜 develop+1 예정)

명령(모두 `id?` 선택, 거부는 `error{rule_rejected, message: 원문}`이 `id`를 반향):

| 명령 | 필드 | 원본 |
|---|---|---|
| `board:list` | — | `look_board` |
| `board:compose` | — | `writeboard` / `write_board` 0 |
| `board:post` | `title: string`(1~40바이트), `lines: string[]`(0~100개, 줄마다 0~255바이트) | `write_board` 확정 |
| `board:read` | `number: int`(2~999999) | `readscroll` → `read_board` |
| `board:delete` | `number: int`(1~999999) | `del_board` |

이벤트(상태 통지, correlationId 없음):

| 이벤트 | 필드 | 클라이언트 문구 |
|---|---|---|
| `board:listing` | `entries: {number, author, postedAt, lineCount, readnum, title}[]`(0~100행, 최신순) | 머리·구분선·행 서식(§1.1.1), 0행이면 "등록된 게시물이 없습니다." |
| `board:composing` | — | 제목 프롬프트, composer(게시판 갈래) 시작 |
| `board:posted` | — | "게시물이 등록되었습니다." |
| `board:article` | `number, author, title, postedAt, lineCount, readnum, lines` | 머리 세 줄(§1.1.1 `read_board` 6) + 본문 |
| `board:deleted` | `restored: boolean` | "게시물이 삭제되었습니다." / "삭제된 게시물을 복구하였습니다." |
| `board:observed` | `actor`(이름), `action: 'list' \| 'write' \| 'read'` | "<이름>님이 게시판을 봅니다." / "…게시판에 글을 씁니다." / "…게시판의 글을 읽습니다." |

`봐`의 게시판 분기는 `info:query{look}`에 `info:result` 대신 `board:listing`으로 답한다(G3, OQ3).

### 3.3 게시판 흐름 (`ws/handlers/board.ts`)

1. **게시판 해석** `resolveBoard(room, observerFlags, {requireSpecial})`: `resolveRoomItem(room, '게시판', flags, 1)` → 없으면 "이곳에는 게시판이 없습니다."(`requireSpecial`이면 `special !== 4`도 같은 문구) → `type`이 `{100…116, 120}` 밖이면 "잘못된 게시판입니다." 게시판 키는 `type`이다.
2. **목록** `board:list`: 해석 실패 문구 → 관찰자 `board:observed{list}` → type 검사 → `listPosts(type, {includeDeleted: class ≥ DM, limit: 100})` → `board:listing`. 원본 순서대로 관찰자 통지가 type 검사보다 앞선다.
3. **쓰기 시작** `board:compose`: 해석 실패 문구 → 관찰자 `board:observed{write}` → type 검사 → `board:composing`.
4. **확정** `board:post`: 게시판을 다시 해석한다(쓰는 동안 이동했을 수 있다 — 실패면 같은 문구, 글은 저장되지 않는다, OQ2). 번호 = `allocateNumber(type)`, 문서 삽입, `board:posted`. 관찰자 통지는 시작 때 한 번뿐이다.
5. **읽기** `board:read{number}`: 해석 실패 "무엇을 읽습니까?"(`readscroll` 문구) → type 검사 → 없는 번호 "범위에 벗어나는 게시물입니다." → `readnum < 0`이고 class < DM "삭제된 게시물입니다." → 관찰자 `board:observed{read}` → 읽는 이가 올린이가 아니면 `readAndCount`(갱신 **전** 문서를 돌려받는 원자 갱신), 맞으면 조회만 → `board:article`(증가 전 `readnum`).
6. **글삭제** `board:delete{number}`: `number == 1`이고 class < DM "사용법: 게시판 <번호> 글삭제" → `requireSpecial` 해석 → type 검사 → 없는 번호 "범위에 벗어나는 게시물입니다." → 올린이 id ≠ 행위자이고 class < DM "당신에게는 삭제할 권한이 없습니다." → `toggleDeleted`(원자) → `board:deleted{restored}`. 관찰자 통지 없음.
7. **관찰자**: 행위자를 뺀 같은 방 점유자에게 `actorObservedFor`로 보낸다(투명 행위자는 감지 못하는 관찰자에게 보내지 않는다). 듣기거부·잡담듣기를 보지 않는다.
8. **저장소 오류**는 `error{internal}`로 답하고 행위자 id와 함께 로그를 남긴다(글 본문은 로그에 넣지 않는다).

원본의 "인덱스화일을 읽을수 없습니다."·"화일을 생성할 수 없습니다."(파일 실패 경로)는 파일이 없으므로 옮기지 않고 저장소 오류 처리로 대신한다.

### 3.4 `봐` 분기 (`ws/handlers/infoLook.ts`)

④에서 소지품 → 방 바닥 순으로 찾은 물건이 `special == 4`면 `judgeLookItem` 대신 그 물건의 `type`으로 §3.3-2와 같은 목록 경로(관찰자 `board:observed{list}` → type 검사 → `board:listing`)를 탄다. 키워드 첫 일치가 아니라 `봐`가 찾은 물건을 쓴다. 분기 로직은 `board/boardService.ts`에 두고 `infoLook.ts`에는 호출만 더한다. `boardStore`가 주입되지 않은 조립에서는 기존 일반 묘사(L-D3)로 간다.

### 3.5 저장 모델

| 컬렉션 | 문서 | 인덱스 | 쓰기 |
|---|---|---|---|
| `boardPosts` | `{_id: '<type>:<number>', schemaVersion: 1, board: int, number: int, authorId, authorName, postedAt: Date, lineCount: int, readnum: int, title, lines: string[]}` | `{board:1, number:-1}` unique | `insertOne`, 파이프라인 `findOneAndUpdate`(조회수·토글) |
| `boardCounters` | `{_id: <type>, seq: int}` | `_id` | `findOneAndUpdate({_id}, {$inc:{seq:1}}, {upsert, returnDocument:'after'})`, 첫 값 2(D3) |

- 모든 쓰기는 경계 Zod 스키마로 검증한 뒤 한다(`bankRepository`·`mailRepository` 관례). 필터 인자 `type`·`number`는 서버가 만든 값만 넘긴다(사용자 문자열이 필터로 가지 않는다 — `persistence.md` §제약사항의 operator 주입 경로 없음).
- 조회수: `[{ $set: { readnum: { $cond: [{ $lt: ['$readnum', 0] }, { $subtract: ['$readnum', 1] }, { $add: ['$readnum', 1] }] } } }]`, `returnDocument: 'before'`.
- 토글: `readnum: $cond(readnum == 0, -1, -readnum)`, `returnDocument: 'after'` — 결과 부호로 `restored`를 정한다.
- `lineCount`는 실제 줄 수다(원본 +1 결함은 옮기지 않는다, D13).
- `SaveEngine`·`DirtyTracker`·`markCharacterDirty`를 거치지 않는다. Character 문서는 바뀌지 않는다.

### 3.6 클라이언트 입력과 문구

**해석** (SOV, 동사는 마지막 단어):

| 입력 | 결과 |
|---|---|
| `게시판` (인자 무시) | `board:list` |
| `써` (인자 무시) | `board:compose` |
| `3 읽어` (인자 없음, 동사 서수 ≥ 2) | `board:read{number: 3}`. 999999 초과는 로컬 거부 "범위에 벗어나는 게시물입니다." |
| `읽어`·`1 읽어` | 기존 `item:read{}` (원본과 같이 #1은 읽기 경로가 없다) |
| `게시판 5 글삭제` | `board:delete{number: 5}` |
| `글삭제`, `책 3 글삭제` | 로컬 거부 "사용법: 게시판 <번호> 글삭제" (`str[1] ≠ "게시판"`, 클래스와 무관한 앞 두 조건) |
| `게시판 글삭제`·`게시판 1 글삭제` | `board:delete{number: 1}` (서버가 클래스로 사용법 거부 또는 DM 처리) |
| `게시판 0 글삭제` | 로컬 거부 "범위에 벗어나는 게시물입니다." |

**줄 모으기 게시판 갈래** — 3a `composer.ts`의 시작 이벤트 → 갈래 상태 표에 아래 행을 더한다. 끊김·세션 단계 변경 때 idle로 돌아가는 공통 규칙, 활성 중 별칭·명령 대기열·해석 우회, 허락 이벤트 전 입력 줄 처리(3a OQ6의 답)는 3a 것을 그대로 쓴다.

| 상태 | 들어온 줄 | 동작 |
|---|---|---|
| idle | `board:composing` 수신 | `boardTitle`, 자리표시 "제목: " |
| `boardTitle` | 빈 줄 | 로컬 "게시물 작성을 취소합니다.", idle |
| `boardTitle` | 그 밖 | 본문 금지 문자 제거, 40바이트로 잘라 제목, 작성 안내 두 줄, `boardBody{lines: []}`, 자리표시 `"  1: "` |
| `boardBody` | `!!`로 시작 | 로컬 "게시물 작성을 취소합니다.", idle |
| `boardBody` | `.`로 시작 | `board:post{title, lines}`, idle |
| `boardBody` | 그 밖 | 본문 금지 문자 제거, 255바이트로 잘라 추가(`truncateLegacyBytes`), 자리표시 `"%3d: "`. 100줄이면 더 받지 않고 로컬 안내 "게시물이 너무 깁니다. 줄 처음에 [.]을 치면 등록합니다."(포트 전용, 3a 우편 안내와 같은 방식) |

**문구** — 원문 그대로, 앞뒤 줄바꿈만 버린다. 날짜: 게시판 목록은 `MM/DD`, 글 머리는 "YYYY년 M월 D일 H시 M분"을 모두 `Asia/Seoul` 시간대로 그린다(D12). 올린이 `%-12s`·제목 `%-40s` 폭은 `legacyPad.ts`로 맞춘다. 삭제된 행(DM에게만 보임)의 조회 칸은 음수 `readnum`을 그대로 찍는다. 관찰자 문구의 "%M이"는 클라이언트 관례대로 "<이름>님이"다. 원본 쪽 넘기기 안내("다음 게시물을 계속 보시려면…")·"게시물을 그만 봅니다."는 목록을 한 번에 최대 100행 보내므로 옮기지 않는다(§5).

### 3.7 저장 영향과 되돌림

- 새 컬렉션 둘(`boardPosts`·`boardCounters`), 새 인덱스 하나(`boardPosts` unique). Character·objects·roomStates·bankAccounts·`mails` 스키마는 바뀌지 않는다.
- 되돌린 빌드는 새 컬렉션을 읽지 않는다. 데이터는 남으며 다시 배포하면 이어진다. 정리가 필요하면 `db.boardPosts.drop()`·`db.boardCounters.drop()`.
- 캐릭터 soft-delete 뒤에도 그 캐릭터의 글은 남는다(올린이 이름은 문서에 저장되어 있다). 보관 정책은 범위 밖이다(§5).

### 3.8 바꾸지 않는 것

`plugin.ts`(748줄)·`sessionFsm.ts`·`assembleDeathSeams.ts`·`save/`·`world/markCharacterDirty.ts`·`shared/src/schema/character.ts`·`oracleVerbTable.ts`·`tokenizeCommandLine.ts`·`resolveVerb.ts`·`legacy/muhan`·`data/world`·`packages/port`. 동사는 이미 표에 있어 토크나이저·동사 표를 바꿀 필요가 없다. 서버 `item:read` 핸들러도 바꾸지 않는다(게시판 분기는 클라이언트 해석에서 `board:read`로 간다). 3a의 우편 파일(`mail/`·`ws/handlers/mail.ts`·`mailNoticeWiring.ts`·`worldNoticeWiring.ts`·`characterRepository.ts`)과 `App.tsx`·`wsClient.ts`의 composer 연결부는 바꾸지 않는다 — `useComposer`가 시작 이벤트 표를 쓰므로 게시판 갈래는 표 행으로만 더한다.

### 3.9 파일 상한·병행 토픽

**줄 수 기준** (develop `725bb2c8`, `wc -l`, 이 토픽이 건드리는 파일): `liveWorldWiring.ts` 566, `liveWorldWiringBundle.ts` 161, `commandRegistryDeps.ts` 113, `router.ts` 439, `infoLook.ts` 304, `infoDeps.ts` 68, `index.ts` 296, `commands.ts` 675, `events.ts` 699, `protocol/index.ts` 190, `version.ts` 22, `interpretCommandLine.ts` 109, `interpretItemUseCommand.ts` 107, `describeEvent.ts` 692, `errorLifetime.ts` 221, `combatLogFilter.ts` 142, `transport-protocol.md` 892(초과), `social-chat.md` 189, `info-commands.md` 318, `items-equipment.md` 608, `persistence.md` 210, `save-policy.md` 319, `glossary.md` 164. 이 값은 command-aliases·3a 이전이다 — 브랜치를 3a 병합 뒤 develop에서 만들므로(D15) 계획 단계에서 그 시점 값으로 다시 잰다. 3a의 증분 상한(`commands.ts` +6, `events.ts` +7, `describeEvent.ts` +3, `liveWorldWiring.ts` +3)과 `composer.ts`(3a 새 파일, 400줄 미만)가 이 위에 얹힌다.

- 증분 상한(계획이 확정): `commands.ts` +7 이하(명령 5종 union 행 + 가져오기), `events.ts` +8 이하(이벤트 6종 union 행 + 가져오기), `describeEvent.ts` +3 이하, `liveWorldWiring.ts` +3 이하(`boardStore` 패스스루), `infoLook.ts` +10 이하(분기 호출만, 로직은 `boardService`), `interpretCommandLine.ts` +3(HANDLERS 3행), `transport-protocol.md` +3 이하(버전·이력·링크만). 원 스펙의 합산 상한(`commands.ts`·`events.ts` 각 +12, `describeEvent.ts` +6, `liveWorldWiring.ts` +6)을 3a와 나눠 쓴다(`events.ts`는 3a +7과 합쳐 +15로 원 상한보다 3줄 많다 — 이벤트 수 11개를 한 줄씩 등록한 몫이며 699 + 15 + 병행 +9 = 723으로 800 미만이다). 병행 토픽 증분(`events.ts` +3·+6, `describeEvent.ts` +3·+5)을 더해도 모두 800 미만이다.
- `composer.ts`는 게시판 갈래를 더한 뒤에도 400줄 미만이다. 새 로직은 새 파일에 두고 새 파일은 각각 400줄 미만이다. `transport-protocol.md`·`combat.md`(925, 초과)에는 상세를 넣지 않는다.

**병행 토픽 겹침**: 이 토픽은 3a 병합 뒤 시작하므로 3a와 겹치지 않는다. 스펙 작성 시점(hub `docs/topics/*/implementation-plan.md`)의 병행 토픽 command-aliases·melee-attack-skills는 3b 착수 전에 병합될 가능성이 높아, 착수 때 hub의 계획 목록으로 겹침을 다시 확인한다. 작성 시점 기준 겹침:

| 파일 | command-aliases | melee-attack-skills | 이 토픽 | 처리 |
|---|---|---|---|---|
| `protocol/commands.ts`·`events.ts`·`index.ts`·`version.ts`(+테스트) | 변경 | 변경 | 변경 | union 끝 행 추가 충돌은 기계적 해소. 버전은 D14 재번호 |
| `ws/router.ts` | 변경 | 변경 | 변경(`board` 블록) | 블록 단위 추가, 충돌 시 나열 병합 |
| `ws/commandRegistryDeps.ts` | 동결 | 변경(+2) | 변경(+2) | 같은 객체 리터럴 — 인접 행 충돌 가능, 기계적 해소 |
| `ws/liveWorldWiring.ts` | 동결 | 동결 | 변경(패스스루) | 두 토픽 모두 손대지 않으므로 텍스트 충돌 없음. 예외 근거는 D11 |
| `ws/handlers/infoLook.ts`·`ws/infoDeps.ts` | — | — | 변경 | 겹침 없음 |
| `ws/plugin.ts`·`fsm/sessionFsm.ts` | 동결 | 동결 | 무변경 | — |
| `repo/` | 동결 | — | 변경(새 `boardRepository.ts`) | 새 파일만, 충돌 없음 |
| `save/`·`world/markCharacterDirty.ts`·`schema/character.ts` | `aliases` 필드 추가 | — | 무변경 | Character 문서를 건드리지 않는다 |
| `commandLine/interpretCommandLine.ts` | 변경(+3) | 변경(+6) | 변경(HANDLERS +3) | 표 행 추가 충돌, 기계적 해소 |
| `commandLine/interpretItemUseCommand.ts` | — | — | 변경(`<번호> 읽어`) | 겹침 없음 |
| `commandLine/oracleVerbTable.ts`·`tokenizeCommandLine.ts`·`resolveVerb.ts` | 동결 | 동결 | 무변경 | — |
| `components/describeEvent.ts`·`transport/errorLifetime.ts`·`components/combatLogFilter.ts` | 변경 | 변경 | 변경 | 망라 표 행 추가 |
| `docs/specs/transport-protocol.md` | +12 이하 | +8 이하 | +3 이하 | 버전 줄은 재번호 때 함께 고친다 |
| `docs/glossary.md` | — | +8 이하 | +1 이하(게시판) | 행 추가 |
| `docs/specs/info-commands.md`·`items-equipment.md` | — | — | 변경(링크) | 겹침 없음 |

### 3.10 테스트 전략

- **shared 스키마**: 상한 경계(제목 40/41바이트, 게시판 줄 255/256바이트, 줄 수 100/101, `number` 1·2·999999·1000000 — `board:read`는 1 거부, `board:delete`는 1 허용), 금지 문자 거부, 모르는 키 거부. 원문 문구 표(`BOARD_TEXT`)는 `// board.c:<줄>` 행마다 리터럴 기대값으로 대조한다.
- **리포지토리**(`mongodb-memory-server`): 인덱스 멱등, 번호 첫 값 2와 동시 발급 유일성(`Promise.all` 10개), 최신순 목록과 `includeDeleted`, 조회수 원자성(동시 증가 10개 → +10), 음수 `readnum` 감소, 토글 0→−1→1, 스키마 위반 삽입 거부.
- **게이트 순서**(다층 guard 원칙): 각 거부는 앞 게이트를 모두 통과하는 입력으로 만든다 — 예: "당신에게는 삭제할 권한이 없습니다."는 SP_BOARD 게시판·표 안 type·존재하는 번호에서, "삭제된 게시물입니다."는 게시판 있음·표 안 type·존재하는 번호에서.
- **핸들러**: 확정 명령이 시작 없이 와도 게이트가 선다, 확정 때 게시판이 없으면 저장하지 않는다, 관찰자 통지 순서(목록: 통지 → type 검사), 투명 행위자 관찰자 제외, `special` 7 게시판의 글삭제 거부·목록 허용, 같은 방 두 게시판의 첫 일치, 자기 글 읽기 조회수 불변, 비-DM의 1번 글삭제 사용법 거부·DM 허용, 빈 번호 "범위에 벗어나는 게시물입니다."
- **`봐` 분기**: SP_BOARD → `board:listing`·관찰자 통지, `special` 7 게시판 → 일반 묘사, 저장소 미주입 → 일반 묘사.
- **통합**(live world): 게시판 쓰기 → 다른 캐릭터 읽기(조회 1) → 작성자 삭제 → 비-DM 목록에서 사라짐 → DM 목록에 음수 → 복구. 같은 type 다른 방 게시판에서 같은 글이 보인다.
- **클라이언트**: 해석 표(§3.6) 전 행, composer 게시판 갈래 전이 표 전 행(3a 우편 갈래 회귀 포함), 문구 렌더(날짜는 고정 시각·`Asia/Seoul`로 결정적, 네 자리 연도), 망라 표 컴파일.

### 3.11 문서

- 새 `docs/specs/bulletin-boards.md`: 판정 표·저장 모델·와이어·결정·원본과의 알려진 차이. composer 계약은 3a의 `mail.md`를 링크하고 게시판 갈래만 적는다.
- `transport-protocol.md`: 버전 줄·이력 한 문단·링크(+3 이하).
- `persistence.md`: 리포지토리 목록에 `BoardRepository`. `save-policy.md`: 3a가 더한 "우편 — 즉시 단일 문서 쓰기" 행에 게시판을 더한다.
- `info-commands.md:298` L-D3·`:310` 비범위 문장, `items-equipment.md:531,552`의 게시판 읽기 문장을 새 문서 링크로 고친다.
- `social-chat.md` 관련 문서에 링크 한 줄. `glossary.md`에 게시판.

## 4. Decisions

| Item | Decision | Rationale |
|---|---|---|
| D1 범위와 분할 | 게시판 4경로(목록·쓰기·읽기·글삭제)·`봐` 분기·composer 게시판 갈래. 원 스펙을 3a(우편)·3b(게시판)로 나눈 뒤쪽이다. 패거리 공지·패거리 방 진입 제한은 토픽 4 | 우편·게시판이 각각 혼자 배포된다(분할 기준). composer·저장소 주입 경로를 처음 만드는 쪽은 저장 계층이 단순한 3a가 맡고, 이 토픽은 제목 단계와 취소 줄만 더한다. 패거리 공지는 패거리 번호·두목 판정(에픽 Open Q 5) 없이는 권한을 지어내야 한다 |
| D2 게시판 저장 단위 | 글 하나 = `boardPosts` 문서 하나, 게시판 키는 물건 `type`. `readnum` 부호 규칙(음수 = 삭제, 0 삭제 → −1, 삭제 글 DM 읽기는 감소)을 원본 그대로 한 필드에 둔다. 이름은 파일 경로·셸 명령에 닿지 않는다 | 같은 type이면 어느 방이든 같은 게시판인 원본 모델(`board_dir`)을 지킨다. 부호 규칙을 `deleted` 플래그로 나누면 복구·DM 조회 값이 원본과 달라지고 상태 조합이 늘어난다. 원본 `system("mv -f …")`(:289-292)의 셸 인젝션을 문서 삽입으로 없애 전역 불변식 6을 지킨다 |
| D3 번호 발급 | `boardCounters` 원자 `$inc`, 첫 번호 2. 삽입 실패로 번호가 비면 그대로 둔다 | 원본은 레코드 수 + 1이지만 동시 쓰기에서 경쟁한다. #1은 원본에서도 읽을 수 없어(§1.1.1 메모) 운영자가 더미 글을 쓰고 지웠다 — 처음부터 1을 발급하지 않으면 같은 결과를 운영 절차 없이 얻는다. 빈 번호는 "범위에 벗어나는 게시물입니다."로 답한다 |
| D4 게시판 판별 | 목록·쓰기·읽기는 키워드 `"게시판"` 첫 일치(`resolveRoomItem`), 글삭제·`봐`만 `special == 4` 요구, type 표 `{100…116, 120}` 밖은 "잘못된 게시판입니다." | 원본 판별을 그대로 옮긴다(방 3339 `special` 7 게시판의 비대칭 포함). 세 번째 이름 규칙을 만들지 않는다(name-matching 비통합 원칙) |
| D5 시작·확정 두 단계 | `board:compose`가 게시판 해석·관찰자 통지·type 검사를 먼저 보고, 확정 명령 `board:post`가 게시판을 다시 해석한다 | 원본은 본문을 쓰기 전에 게시판을 판정한다. 서버는 줄 편집 상태를 갖지 않고(무상태 핸들러), 원시 클라이언트가 시작을 건너뛰어도 확정이 게시판 존재를 지킨다. 3a D4(`mail:compose`·`mail:send`)와 같은 형태다 |
| D6 권한 | 글삭제·복구는 올린이(캐릭터 `_id` 비교) 또는 class == DM. 비-DM의 `number == 1`은 사용법 거부. 삭제 글 목록·읽기는 DM만 | 원본 `class < DM` 판정(SUB_DM 제외)과 올린이 이름 비교(:440)다. 이름은 unique 인덱스로 재사용되지 않으므로 `_id` 비교가 같은 결과를 더 단단히 낸다 |
| D7 관찰자 통지 | 목록·쓰기 시작·읽기에서 행위자를 뺀 방 점유자에게 `board:observed`, `actorObservedFor`로 투명 행위자를 감지 못하는 관찰자에게는 보내지 않는다. 글삭제는 통지 없음 | 원본 `broadcast_rom`(:105·:218·:364) 위치 그대로다. 투명 처리는 포트 관례(#259 D1)다 — 원본은 "누군가"로 보낸다(알려진 차이) |
| D8 `봐` 분기 | `infoLook` ④에서 찾은 물건이 `special == 4`면 그 물건의 type으로 목록·관찰자 통지를 보낸다(`info:result` 대신 `board:listing`) | `command2.c:111` 그대로다. 키워드 첫 일치가 아니라 `봐`가 찾은 물건을 쓴다. L-D3(info-commands)의 "게시판은 #37"을 닫는다. 응답 형태가 클라이언트 전제를 깨지 않는지는 OQ3 |
| D9 composer 게시판 갈래 | 3a `composer.ts`의 시작 이벤트 → 갈래 상태 표에 `board:composing` → `boardTitle`·`boardBody`를 더한다. 빈 제목·`!!`는 로컬 취소, `.`는 `board:post` 송신. 공통 규칙(끊김 초기화, 별칭·대기열 우회, 허락 전 입력 처리)은 3a 것을 쓴다 | 원본 `write_board` 1·2 단계(:255-319) 그대로다. composer를 따로 만들면 입력란 모드가 둘이 되어 대기열 앞 자리를 두고 겨룬다. 3a가 갈래 표 구조로 만들어 둔 자리다 |
| D10 게시판 상한·정규화 | 제목 40바이트, 글 100줄, 줄 255바이트(원본 바이트 폭), 목록 최신 100행. 줄·제목은 본문 금지 문자를 제거하고(앞뒤 공백 보존) 바이트 폭으로 자른다. 빈 줄 허용. 서버는 같은 규칙을 스키마로 검증만 한다 | 원본은 제목 `title[40]`만 있고 줄 수·줄 길이 상한이 없다. 글 하나의 최대치(100줄 × 255바이트)와 목록 100행은 아웃바운드 상한 `WS_MAX_BUFFERED_BYTES`(1MB) 안에 넉넉히 든다. `normalizeChatText`는 들여쓰기를 지운다. 숫자는 OQ1에서 조정할 수 있다 |
| D11 저장소 주입 | 3a가 만든 `LiveWorldWiringBundle` 선택 필드 패스스루에 `boardStore?`를 더하고 `liveWorldWiring.ts`가 `LiveWorldWiring`으로 그대로 넘긴다. `plugin.ts`·`sessionFsm.ts`는 바꾸지 않는다 | 3a D8·`objectTemplates` 선례(#277 P3)와 같다. `registerWebsocket` 인자를 늘리면 `plugin.ts`가 750줄 상한을 넘는다. 필드가 없으면 명령이 등록되지 않고 `봐`는 일반 묘사로 가서(`unknown_type`) 테스트 조립과 되돌림이 단순하다 |
| D12 시각 | 저장은 UTC `Date`, 표시는 클라이언트가 `Asia/Seoul`로 그린다. 게시판 연도는 네 자리로 찍는다 | 원본은 서버 현지 시각(한국)이다. 고정 시간대는 테스트를 결정적으로 만든다. `"19%d년"`은 2000년 이후 "19126년"이 되는 값 결함이다(알려진 차이) |
| D13 원본 값 결함 | 줄수 +1, 19xx년, PNOBRD 덮어쓰기, 핸들 누수는 옮기지 않는다. 문구는 원문 그대로다 | 문구는 콘텐츠지만 이 넷은 화면 값·사용자 설정·자원을 망가뜨리는 결함이다. `readnum` 부호 규칙(0→−1→1)은 결함이 아니라 의도된 토글 인코딩이라 지킨다(D2) |
| D14 프로토콜 번호 | 브랜치 merge-base develop 값 + 1. 병합 직전 develop이 앞서 있으면 develop을 병합한 뒤 develop+1로 다시 매긴다(`version.ts`·`version.test.ts`·`index.test.ts`·`transport-protocol.md`·새 문서·스키마 테스트 단언). 3a와 별도로 한 번 올린다 | 새 명령·이벤트는 하위 호환이지만 클라이언트·서버가 같은 union을 가져야 한다. 3a D11·병행 토픽(command-aliases D5·melee-attack-skills D15)과 같은 재번호 규칙이다 |
| D15 선행 의존 | 3a `post-office-mail` 병합 뒤 develop에서 토픽 브랜치를 만든다. 3a의 composer 모듈·`useComposer`, 묶음 패스스루 seam, 리포지토리 관례 위에 선다(command-aliases의 `legacyByteWidth.ts`·명령 대기열도 3a를 거쳐 있다) | 같은 composer·패스스루 자리를 두 브랜치가 동시에 만들면 같은 파일·같은 행 충돌이 나고 재작업이 생긴다. 3a가 확정한 갈래 표·seam에 행만 더하면 이 토픽의 리뷰 범위가 게시판으로 좁아진다 |
| D16 문서 배치 | 상세는 새 `docs/specs/bulletin-boards.md`, `transport-protocol.md`에는 버전·이력·링크만 | `transport-protocol.md`(892)·`combat.md`(925)는 이미 상한을 넘었다(social-chat D18 선례). 우편은 3a의 `mail.md`에 있다 |

## 5. Non-goals

- 우편 3명령·편지 알림·composer 본체 — 3a `post-office-mail`.
- 패거리 공지(`패거리공지`, 접속 때 패거리 공지 출력 `player.c:234-241`) — 토픽 4 `family-marriage-follow`.
- 패거리 방 진입 제한(RONFML 등) — 토픽 4. 게시판 코드는 원본처럼 권한을 보지 않는다.
- 게시판 글 수정·검색·쪽 넘기기(목록은 최신 100행까지) — 원본에 없거나(수정) #62 UI 몫(쪽 넘기기). 원본의 쪽 넘기기 안내 문구도 옮기지 않는다.
- 오래된 게시글 보관 정책, 게시판당 글 수 상한(OQ1).
- 편집기 UI(여러 줄 텍스트 영역, 미리보기, 초안 보존) — #62.
- 원본 게시판 데이터 변환 — 저장소에 데이터가 없다(§1.1).

## 6. Open Questions

1. **상한 숫자.** 게시판 글 100줄·줄 255바이트·목록 100행은 포트가 정한 값이다. 게시판당 글 수 상한을 둘지 운영 판단이 필요하다.
2. **확정 실패 때 초안.** 쓰는 동안 이동·게시판 소멸로 확정이 거부되면 모은 줄을 버린다. composer가 초안을 남겨 다시 보내게 할지는 3a OQ4의 답을 따르고, 3a에서 정해지지 않았으면 #62와 함께 정한다.
3. **`봐` 응답 형태.** `info:query{look}`에 `board:listing`으로 답하는 것이 클라이언트 `info:result` 전제(행동 막대·패널)를 깨지 않는지 계획 단계에서 확인한다.
4. **`postedAt` 와이어 타입.** `board:listing`·`board:article`의 `postedAt` 표현을 정하지 않았다. 3a `mail:letters.sentAt`·`info:result.realTimeMs` 선례대로 epoch ms 숫자로 계획에서 고정한다(기본안).
5. **클라이언트 입력 경계.** (1) `boardTitle` 상태에서 금지 문자만 든 입력은 제거 뒤 빈 문자열이 되므로 빈 줄과 같이 취소("게시물 작성을 취소합니다.")로 처리해 `board:post.title`(1~40바이트) 스키마 거부를 피한다. (2) `게시판 <번호> 글삭제`의 999999 초과 번호도 `3 읽어`와 같이 로컬 거부("범위에 벗어나는 게시물입니다.")로 해석 표를 맞춘다. 계획에서 둘 다 확정한다.
6. **`봐` 비동기 연결.** `infoLook.ts`(`runLook`)는 동기 `HandlerResult`만 돌려주고 `InfoHandlerDeps`에 `sendToCharacter`가 없다. `InfoHandlerDeps`에 `boardStore?`·`sendToCharacter`를 더해 비동기 조회 뒤 `sendToCharacter`로 `board:listing`을 보내는 구조(은행·3a 우편 선례)로 `infoCommand.ts` 변경 없이 연결할지 계획에서 확정한다.

## 7. Related Documents

- 원 스펙 초안(분할 전): 우편과 방 게시판 Spec (§1.3 분할안)
- 앞 토픽: `post-office-mail` 스펙 (3a), 병합 뒤 `docs/specs/mail.md`
- 첫 토픽 스펙: `git show 1275d318:docs/topics/chat-channels-and-tell/spec.md` (§1.3 E7 분할안)
- 두 번째 토픽 스펙: `git show 6b8d8ec0:docs/topics/social-actions-and-world-notices/spec.md`
- `docs/specs/social-chat.md`
- `docs/specs/persistence.md`, `docs/specs/save-policy.md`, `docs/specs/bank-items.md`(별도 컬렉션·리포지토리 선례)
- `docs/specs/info-commands.md` (L-D3), `docs/specs/items-equipment.md` (읽어 동사), `docs/specs/name-matching.md`
- `docs/specs/transport-protocol.md`, `docs/specs/ws-resource-guard.md`, `docs/specs/ws-rate-limit.md`
- 병행 토픽 계획(작성 시점): `docs/topics/command-aliases/implementation-plan.md`, `docs/topics/melee-attack-skills/implementation-plan.md`
- 원본: `legacy/muhan/src/board.c`, `board.h`, `magic1.c:352-373`, `command2.c:34-115`, `global.c:249,310,381-383,441`, `mtype.h:556`, `legacy/muhan/docs/board_make`
- 이슈: #37, #62, #332, #336
