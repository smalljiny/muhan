# 방 게시판

> 방 바닥의 게시판 아이템 — `게시판`(목록)·`써`·`<번호> 읽어`·`게시판 <번호> 글삭제`(지운 글은 되살리지 않는다)와 `봐`의 게시판 분기, 제목과 본문을 쓰는 글쓰기 칸. 에픽 #37 "E7: 소셜·채널"의 세 번째 토픽을 둘로 나눈 뒤쪽(3b)이다. 오라클 `board.c`(`look_board`·`list_board`·`writeboard`·`write_board`·`read_board`·`del_board`)·`magic1.c:364-373`(`readscroll`의 게시판 분기)·`command2.c:88-115`(`look`의 게시판 분기) 이식. 와이어(`board:*`)는 아래 [§와이어](#와이어)다. 우편과 composer 공통 계약은 [`mail.md`](mail.md)다.

## 개요

원본은 게시판마다 디렉토리 하나에 256바이트 고정 레코드 색인(`board_index`)과 글마다 본문 파일(`board.<번호>`)을 두고, 글 등록 때 플레이어 이름을 넣은 셸 명령(`system("mv -f …")`)을 실행했다. 포트는 글 하나를 `boardPosts` 문서 하나로 즉시 삽입하고, 번호는 게시판별 원자 카운터로 발급한다. 이름이 파일 경로·셸 명령에 닿지 않는다(전역 불변식 6). 판정 순서·문구·권한(올린이 또는 DM)은 원본 그대로이되, 지운 글은 되살리지 못한다(아래 [§원본과의 알려진 차이](#원본과의-알려진-차이)). 원본에 없던 상한(글 100줄·줄 255바이트·목록 100행)과 직렬 레인을 더했다.

게시판은 방 바닥 아이템(`special` 4 = SP_BOARD, `type` 100~120 — 방 3339 하나는 `special` 7)이다. 기준 월드에는 게시판 23개가 21개 방에 있다(방 3328과 3349에 둘씩). 게시판 키는 아이템 `type`이라 같은 type이면 어느 방이든 같은 게시판이다(`board.c:33-57` `board_dir`: 100 info, 101~115 family1~15, 116 family, 120 user).

**범위 밖**(다른 토픽·후속):

- 패거리 공지(`패거리공지`, 접속 때 패거리 공지) — [`family-guild.md`](family-guild.md)가 맡는다.
- 패거리 방 진입 제한(RONFML 등) — 토픽 4. 게시판 코드는 원본에도 권한을 보지 않는다. type 101~116 게시판도 방에 들어간 누구나 읽고 쓴다.
- 글 수정·검색·쪽 넘기기, 오래된 글 보관 정책, 게시판당 글 수 상한.
- 보내지 못한 초안의 보존(#62).
- 원본 게시판 데이터 변환 — 저장소에 데이터가 없다(`legacy/muhan`에 `board/*`·`board_index` 없음). 새 컬렉션은 빈 상태로 시작한다.

## 구조

| 계층 | 파일 | 역할 |
|---|---|---|
| shared | `packages/shared/src/protocol/boardCommands.ts` | 상한 상수, `BOARD_TYPES`, 원문 문구 표 `BOARD_TEXT`, 제목·줄 스키마(폭과 금지 문자 검사는 우편과 함께 쓰는 `legacyText.ts`), 명령 5종 |
| shared | `packages/shared/src/protocol/boardEvents.ts` | 목록 행·이벤트 6종 스키마 |
| server repo | `packages/server/src/repo/boardRepository.ts` | 글 문서 경계 스키마, `init`·`allocateNumber`·`insertPost`·`listPosts`·`findPost`·`readAndCount`·`deletePost` |
| server domain | `packages/server/src/board/boardStore.ts` | `BoardStore` 계약(타입만) — 부팅은 `BoardRepository`를 그대로 싣는다 |
| server domain | `packages/server/src/board/boardGates.ts` | 순수 동기 게이트(게시판 아이템 찾기·type 검사·글삭제 사용법·DM 판정). 방 뷰의 시설(`world/roomView.ts`, [`world-view.md`](world-view.md))도 `resolveBoard`로 `board`를 정하고, 클라이언트는 그것으로 `게시판`과 `써` 버튼을 둔다([`transport-shell.md`](transport-shell.md)의 "시설의 명령") |
| server domain | `packages/server/src/board/boardService.ts` | 저장소가 필요한 단계(목록·확정·읽기·글삭제)와 송출 정규화 |
| server ws | `packages/server/src/ws/handlers/board.ts`·`packages/server/src/ws/boardDeps.ts` | 핸들러, 게시판 전용 직렬 레인 조립 |
| server ws | `packages/server/src/ws/handlers/infoLook.ts`·`packages/server/src/ws/infoDeps.ts` | `봐`의 게시판 분기(`startBoardListing` 호출), `InfoHandlerDeps.board?` |
| server ws | `packages/server/src/ws/liveWorldWiringBundle.ts`·`packages/server/src/ws/liveWorldWiring.ts`·`packages/server/src/ws/commandRegistryDeps.ts`·`packages/server/src/ws/router.ts` | `boardStore` 패스스루와 명령 등록 |
| server boot | `packages/server/src/index.ts` | `BoardRepository` 생성·`init()`·묶음 필드 |
| client | `packages/client/src/commandLine/interpretBoardCommand.ts`·`packages/client/src/commandLine/interpretItemUseCommand.ts`·`packages/client/src/commandLine/interpretCommandLine.ts` | 입력란 해석, `<번호> 읽어` 분기, 동사 표 3행 |
| client | `packages/client/src/commandLine/composer.ts`·`packages/client/src/commandLine/composerBoard.ts` | composer 시작 표 행, 게시글의 시작 상태와 보낼 명령. 글쓰기 칸은 [`transport-shell.md`](transport-shell.md#글쓰기-칸) |
| client | `packages/client/src/components/describeBoardEvent.ts`·`packages/client/src/components/describeEvent.ts` | 빈 목록·결과·관찰자 문구(위임) |
| client | `packages/client/src/components/logTable.ts`·`packages/client/src/components/LogTableView.tsx`·`packages/client/src/components/seoulDate.ts` | 목록과 글의 표, 서울 시각 |
| client | `packages/client/src/transport/errorLifetime.ts`·`packages/client/src/components/combatLogFilter.ts` | 일시 오류 해제 표·전투 탭 분류표의 board 행 |

## 동작

### 판정 표

원문은 EUC-KR(`iconv -f euc-kr -t utf-8 -c`)이고 문구는 앞뒤 `\n`을 뺐다. 거부는 모두 `error{rule_rejected, 원문}`이며 `id`를 반향한다. 게시판 아이템은 방 바닥에서 키워드 `"게시판"`의 첫 일치(`resolveRoomItem`, 시야 게이트 포함)다. 목록·쓰기·읽기는 `special`을 보지 않고, 글삭제(`board.c:411`)와 `봐`(`command2.c:111`)만 `special == 4`를 요구한다.

| 명령 | 순서 | 원본 줄 | 조건 | 결과 | 처리 위치 |
|---|---|---|---|---|---|
| `board:list` | 1 | `board.c:77-83` | 키워드 일치 아이템 없음 | "이곳에는 게시판이 없습니다." | 동기 게이트 |
| | 2 | `board.c:105` | — | 방의 다른 사람에게 `board:observed{list}` | 동기 |
| | 3 | `board.c:109-117` | 아이템 `type`이 표 밖 | "잘못된 게시판입니다." | 동기 게이트 |
| | 4 | `board.c:141-161` | — | `board:listing`(최신 100행, 삭제 글은 DM에게만) | 레인 |
| `board:compose` | 1 | `board.c:187-193` | 일치 아이템 없음 | "이곳에는 게시판이 없습니다." | 동기 게이트 |
| | 2 | `board.c:218` | — | `board:observed{write}` | 동기 |
| | 3 | `board.c:222-230` | `type`이 표 밖 | "잘못된 게시판입니다." | 동기 게이트 |
| | 4 | `board.c:248-252` | — | `board:composing` — 클라이언트가 글쓰기 칸을 연다 | 동기 응답 |
| `board:post` | 1 | `board.c:187-230` | 방에 게시판 없음·`type` 표 밖(시작과 같은 게이트) | 시작과 같은 문구. 글은 저장하지 않는다 | 동기 게이트 |
| | 2 | 포트 판정 | 발급한 번호가 999999를 넘음 | "이 게시판에는 더 이상 글을 쓸 수 없습니다."(포트 문구). 글은 저장하지 않고 번호 카운터는 되돌리지 않는다 | 레인 |
| | 3 | `board.c:284-309` | — | 삽입 뒤 `board:posted` — "게시물이 등록되었습니다." | 레인 |
| `board:read` | 1 | `magic1.c:364-372` | 일치 아이템 없음 | "무엇을 읽습니까?" | 동기 게이트 |
| | 2 | `board.c:334-342` | `type`이 표 밖 | "잘못된 게시판입니다." | 동기 게이트 |
| | 3 | `board.c:350-355` | 글이 없음 | "범위에 벗어나는 게시물입니다." | 레인 |
| | 4 | `board.c:359-363` | `readnum < 0`이고 DM이 아님 | "삭제된 게시물입니다." | 레인 |
| | 5 | `board.c:364-365` | — | `board:observed{read}`(방이 그대로일 때만) | 레인 |
| | 6 | `board.c:367-386` | — | `board:article`. 읽는 이 ≠ 올린이면 조회수를 원자 갱신하고 갱신 **전** 값을 보인다 | 레인 |
| `board:delete` | 1 | `board.c:402-406` | 글 번호 1이고 DM이 아님 | "사용법: 게시판 <번호> 글삭제" | 동기 게이트 |
| | 2 | `board.c:408-414` | 일치 아이템 없음 또는 `special ≠ 4` | "이곳에는 게시판이 없습니다." | 동기 게이트 |
| | 3 | `board.c:416-425` | `type`이 표 밖 | "잘못된 게시판입니다." | 동기 게이트 |
| | 4 | `board.c:433-436` | 글이 없음 | "범위에 벗어나는 게시물입니다." | 레인 |
| | 5 | `board.c:440-444` | 올린이 ≠ 행위자이고 DM이 아님 | "당신에게는 삭제할 권한이 없습니다." | 레인 |
| | 6 | 포트 판정(원본은 되살린다, `board.c:450-452`) | `readnum < 0`(올린이와 DM 모두) | "삭제된 게시물입니다." | 레인 |
| | 7 | `board.c:445-449` | — | 지운 뒤 `board:deleted` — "게시물이 삭제되었습니다."(관찰자 통지 없음) | 레인 |
| `봐` | — | `command2.c:88-115` | 소지품·착용·방 바닥 어디서 찾았든 `special == 4` | `board:observed{list}` → type 검사 → `board:listing` (키워드 첫 일치가 아니라 `봐`가 찾은 아이템의 `type`을 쓴다) | 동기 + 레인 |

- **DM 판정**은 `class >= DM(12)`이다(SUB_DM 11 제외). 올린이 비교는 이름이 아니라 캐릭터 `_id`다(이름은 unique 인덱스로 재사용되지 않아 같은 결과를 더 단단히 낸다).
- **번호 1은 읽을 수 없다.** `1 읽어`는 서수가 없는 `읽어`와 같아 `item:read`로 간다(원본도 같다). 비-DM의 `게시판 1 글삭제`는 사용법으로 거부된다. 번호는 2부터 발급되어(아래 저장) 읽을 수 없는 글이 생기지 않는다.
- 방 3339의 `special` 7 게시판은 목록·쓰기·읽기는 되고 글삭제·`봐` 분기는 되지 않는다(원본 비대칭 그대로).
- 확정(`board:post`)은 시작과 같은 게시판 해석을 다시 탄다. 원시 클라이언트가 시작을 건너뛰어도, 쓰는 동안 방을 옮겼어도 그때 있는 방으로 판정한다. 게시판이 없으면 거부하고 글은 저장되지 않으며, 있으면 그 방의 게시판에 올라간다. 서버는 줄 편집 상태를 갖지 않는다. 관찰자 통지는 `board:compose`를 처리할 때마다 나가고 확정 때는 없다.
- 원본의 파일 실패 문구("인덱스화일을 읽을수 없습니다."·"화일을 생성할 수 없습니다.")는 파일이 없으므로 옮기지 않는다. 저장소 오류는 아래 핸들러 규칙이 맡는다.

### 핸들러와 레인

핸들러는 라우터의 동기 `CommandHandler` 계약을 지킨다(우편 `ws/handlers/mail.ts`와 같은 prepare → settle → submit 구조). settle과 submit은 공통 단계 `packages/server/src/ws/handlers/laneSteps.ts`를 쓴다([`bank-items.md`](bank-items.md) §레인 핸들러의 공통 단계). 게시판 레인은 `createLoggedLane`(`packages/server/src/ws/loggedLane.ts`)으로 만든다. 안쪽은 은행 레인이고 인스턴스는 따로 둔다. 상한은 진행 1 + 대기 4다. 명령 경로와 `봐` 경로가 같은 레인 인스턴스를 쓴다(`commandRegistryDeps.ts`가 `assembleBoardDeps`를 한 번만 부른다).

1. 레인이 비어 있으면 동기 게이트를 그 자리에서 판정한다. 거부는 반환값이고 레인에 넣지 않는다. 통과하면 저장소 단계를 레인에 넣고 `undefined`를 돌려준다. 결과는 정착 시점에 `sendToCharacter`로 보낸다.
2. 레인이 바쁘면 동기 단계째로 대기열에 넣는다. 차례가 오면 그때 상태(라이브·방)로 다시 판정하고 거부도 `sendToCharacter`로 보낸다. 차례가 왔을 때 라이브가 없으면(세션 종료) 아무것도 하지 않는다.
3. 대기열이 차면 "게시판 일을 보고 있습니다. 잠시 후 다시 하세요."를 동기로 돌려준다.
4. **`board:compose`는 저장소가 필요 없어 레인을 타지 않고** 레인이 바빠도 동기로 답한다. 그 밖의 명령은 레인이 바쁘면 동기 단계째 대기열로 간다.
5. 저장소 오류는 error 로그 + `error{internal}`이다. 로그에는 글 제목·본문을 싣지 않는다(행위자 id와 명령 type만).

레인은 `써`·`.` 직후의 `게시판`이 등록 전 목록을 보지 않게 하고, 연달아 친 명령의 순서를 지킨다.

### 관찰자 통지

행위자를 뺀 같은 방 점유자에게 `board:observed`를 `actorObservedFor`로 보낸다 — 투명 행위자는 감지 못하는 관찰자에게 보내지 않는다(원본은 "누군가"로 보낸다). 듣기거부·잡담듣기는 보지 않는다. 행위자 이름은 송출 정규화를 거치고, 지운 뒤 비면 통지를 생략한다. 송신 실패는 로그만 남기고 본인 응답을 막지 않는다.

- 목록·쓰기 시작은 type 검사 **앞**에서 통지한다(원본 순서). 읽기는 저장소 조회 뒤 통지한다.
- **방 재확인**: 읽기 통지는 저장소 조회 뒤 통지 시점에, 대기열에 들어간 `봐` 목록 통지는 차례가 왔을 때 방이 처음 판정한 방과 같은지 다시 확인하고, 다르면 통지만 생략한다(목록·글 응답은 그대로 보낸다). 대기 사이에 방을 옮긴 행위자가 옛 방에 통지를 보내지 않게 한다.
- 읽기에서 통지는 글 조회 뒤에 나가므로, 조회와 조회수 갱신 사이에 다른 캐릭터가 글을 지우는 경합에서는 통지가 먼저 나간 채 거부될 수 있다(드문 경로).

### 읽기와 삭제 경합

`findPost`로 조회한 뒤 서비스(`readBoardPost`·`deleteBoardPost`)가 글 존재·삭제·권한을 갱신 **전**에 판정한다. 판정과 갱신 사이에 다른 캐릭터(다른 레인)가 글을 지울 수 있으므로, 읽기는 지운 글도 셀지를 `readAndCount`에 반드시 넘긴다(`includeDeleted`, DM만 true). 비-DM이면 `readnum`이 0 이상이라는 조건이 갱신 필터에 들어가, 거부된 읽기는 조회수를 바꾸지 않는다.

| 읽는 이 | 갱신할 때의 글 | 답 | 조회수 |
|---|---|---|---|
| 비-DM | 지워지지 않음 | 글 | +1 |
| 비-DM | 지워졌거나 문서가 없음 | "삭제된 게시물입니다." | 그대로 |
| DM | 있음(지운 글 포함) | 글 | 지운 글이면 −1, 아니면 +1 |
| DM | 문서가 없음 | "범위에 벗어나는 게시물입니다." | — |

- 비-DM에게는 지워진 글과 사라진 문서를 가르지 않는다. 서버에는 글 문서를 지우는 코드가 없어 운영자가 DB에서 직접 지운 때만 사라지고, 둘을 가르려고 한 번 더 읽지 않는다.
- 올린이가 제 글을 읽으면 `readAndCount`를 부르지 않는다.
- 글삭제의 `deletePost`는 `readnum`이 0 이상이라는 조건을 갱신 필터에 넣는다. 조회와 갱신 사이에 다른 사람이 같은 글을 지웠으면 null을 받아 "삭제된 게시물입니다."로 답하고 저장된 값은 그대로다. 사라진 문서와 가르지 않는다. 동시에 두 번 지워도 하나만 성공하고 글은 지워진 채다.

### `봐` 분기

`infoLook.ts`는 소지품(착용 포함) → 방 바닥 순으로 찾은 아이템이 `special == 4`이고 `InfoHandlerDeps.board`가 있으면 `judgeLookItem` 대신 `startBoardListing`을 부른다. 순수 판정은 `boardGates`·`boardService`에, 레인 제출·관찰자 통지는 핸들러 파일(`board.ts`)에 있고 `infoLook.ts`는 호출만 한다.

- 비동기 응답은 빈 배열 `[]`로 돌려 `runLook`의 `??` 연쇄가 다음 단계(생물 찾기)로 넘어가지 않게 한다. 거부(type 표 밖)는 레인이 비었을 때 반환값이고, 대기열이 차면 busy 문구다.
- 레인이 바쁘면 명령 경로처럼 동기 단계째 대기열에 넣고, 차례에 같은 아이템으로 다시 판정한다. 방이 바뀌었으면 관찰자 통지만 생략한다.
- `info:query{look}`에 `info:result` 대신 `board:listing`으로 답하지만 클라이언트 전제는 깨지지 않는다. `info:result`를 읽는 곳은 로그 문구·상태 색·오류 해제 분류뿐이고 `board:listing`도 오류 해제 동작이 같다.
- `board`가 주입되지 않은 조립이나 `special` 7 게시판은 기존 일반 묘사(info-commands L-D3)로 간다.

## 저장

| 컬렉션 | 문서 | 인덱스 | 쓰기 |
|---|---|---|---|
| `boardPosts` | `{_id: '<board>:<number>', schemaVersion: 1, board, number, authorId, authorName, postedAt: Date, lineCount, readnum, title, lines: string[]}` | `{board:1, number:-1}` unique | `insertOne`, 파이프라인 `findOneAndUpdate`(조회수·삭제), 즉시 await |
| `boardCounters` | `{_id: <board>, seq: int}` | `_id` | `findOneAndUpdate({_id}, {$inc:{seq:1}}, {upsert, returnDocument:'after'})` |

- **번호 = `seq + 1`.** `$inc` upsert의 첫 결과는 1이므로 `seq`를 "발급한 개수"로 두고 번호를 `seq + 1`로 써서 첫 번호 2를 내면서 단일 원자 연산을 유지한다. 삽입 실패로 번호가 비면 그대로 둔다. `BOARD_NUMBER_MAX`를 넘은 번호는 `insertPost`의 경계 스키마가 거부한다.
- **`readnum`** 한 필드가 조회수와 삭제 표시를 겸한다(원본 그대로). 음수 = 삭제됨. 조회수 갱신은 `readnum < 0`이면 −1, 아니면 +1(`returnDocument: 'before'`)이고, 비-DM의 읽기는 `readnum ≥ 0`인 글만 맞춘다. 삭제는 `readnum ≥ 0`인 글만 맞춰 0이면 −1, 아니면 **부호를 뒤집는다**(`board.c:445-446`, `returnDocument: 'after'`). 0은 −1, 5는 −5가 된다. 음수를 0 이상으로 되돌리는 쓰기는 없다.
- `lineCount`는 실제 줄 수다(원본 +1 결함은 옮기지 않는다). 문서 스키마가 `lineCount == lines.length`와 `_id == '<board>:<number>'`를 확인한다.
- `SaveEngine`·`DirtyTracker`·`markCharacterDirty`를 거치지 않는다(즉시 단일 문서 쓰기 — [`save-policy.md`](save-policy.md)). Character 문서는 바뀌지 않고 `schema/character.ts`도 그대로다.
- 모든 쓰기는 경계 Zod 스키마(서버 전용 `boardPostDocSchema`, `boardRepository.ts` 안)로 검증한 뒤 한다(`mailRepository` 관례). 스키마는 strict이고 제목은 1~40바이트, 줄은 255바이트 이하, 줄 수 100 이하, `authorName`은 1~40자다.
- **저장 스키마는 금지 문자를 검사하지 않는다.** 제목·줄·올린이 이름 모두 구조와 길이만 본다(#338). 와이어 금지 집합을 넓혀도 이미 저장된 문서의 로드가 깨지지 않게 하기 위해서다. 금지 문자 정규화는 송출 단계가 한다(아래 와이어).
- 필터에는 서버가 만든 값만 넣는다. `board`는 `BOARD_TYPES` 안의 정수, `number`는 1~999999 정수로 DB 호출 전에 검증하고, `_id` 필터 문자열은 둘로 서버가 조립한다([`persistence.md`](persistence.md) 제약사항의 operator 주입 경로 없음). 이름은 파일 경로·셸 명령에 닿지 않는다.
- 컬렉션 둘·인덱스 하나가 새로 생긴다. Character·objects·roomStates·bankAccounts·`mails`는 바뀌지 않는다.
- **되돌림**: 되돌린 빌드는 새 컬렉션을 읽지 않는다. `봐` 분기를 되돌리면 일반 묘사로 돌아간다. 데이터는 남고 다시 배포하면 이어진다. 정리가 필요하면 `db.boardPosts.drop()`·`db.boardCounters.drop()`.
- 캐릭터 soft-delete 뒤에도 그 캐릭터의 글은 남는다(올린이 이름은 문서에 저장되어 있다). 보관 정책은 범위 밖이다.

## 와이어

와이어 버전의 지금 값과 올리는 방법은 [`transport-protocol.md`](transport-protocol.md)가 정한다. 게시판 명령과 이벤트를 더하며 올린 기록은 [`protocol-history.md`](protocol-history.md)의 `53 → 54`에 있다.

**상한**(`protocol/boardCommands.ts`):

| 상수 | 값 | 뜻 |
|---|---|---|
| `BOARD_TITLE_MAX_BYTES` | 40 | 제목 최대 원본 바이트 폭(`title[40]`, `board.c:262`) |
| `BOARD_LINE_MAX_BYTES` | 255 | 줄 최대 원본 바이트 폭(원본은 상한 없음) |
| `BOARD_MAX_LINES` | 100 | 글 하나의 최대 줄 수(원본은 상한 없음) |
| `BOARD_LIST_LIMIT` | 100 | 목록 한 번에 보내는 최신 글 수(원본은 20행씩 쪽 넘김) |
| `BOARD_NUMBER_MAX` | 999999 | 글 번호 상한(와이어·저장 범위 검사, 등록 상한) |

바이트 폭은 `legacyByteWidth` — ASCII 1·그 밖 2, 한글 20자 = 40바이트다. 글 하나의 최대치(100줄 × 255바이트)와 목록 100행은 아웃바운드 상한 `WS_MAX_BUFFERED_BYTES`(1MB) 안에 든다.

**명령**(모두 `id?` 선택, strict):

| 명령 | 필드 |
|---|---|
| `board:list`·`board:compose` | 없음 |
| `board:post` | `title: string`(1~40바이트), `lines: string[]`(0~100개, 줄마다 0~255바이트, 빈 줄 허용). 제목·줄은 본문 금지 문자 거부 |
| `board:read` | `number: int`(2~999999) |
| `board:delete` | `number: int`(1~999999) |

**이벤트**(상태 통지라 `correlationId`가 없다, strict):

| 이벤트 | 필드 | 클라이언트 문구 |
|---|---|---|
| `board:listing` | `entries: {number, author, postedAt(epoch ms), lineCount, readnum, title}[]`(0~100행, 최신순) | 로그 안의 표. 0행이면 "등록된 게시물이 없습니다." |
| `board:composing` | — | 글쓰기 칸을 연다. 로그에는 줄을 남기지 않는다 |
| `board:posted` | — | "게시물이 등록되었습니다." |
| `board:article` | 행 필드 + `lines`(0~100줄) | 로그 안의 표 |
| `board:deleted` | — | "게시물이 삭제되었습니다." |
| `board:observed` | `actor`(1~40자), `action: 'list' \| 'write' \| 'read'` | "<이름>님이 게시판을 봅니다." / "…게시판에 글을 씁니다." / "…게시판의 글을 읽습니다." |

**송출 정규화(#338·#356).** 이벤트 스키마는 금지 문자를 거부하지만 저장 문서는 검사하지 않으므로, 서버는 저장된 값을 그대로 싣지 않는다. 제목·줄은 `stripForbiddenChatChars`로 금지 문자를 지우고(앞뒤 공백 보존) `truncateLegacyBytes`로 40·255바이트에서 자른다. 올린이 이름·관찰자 행위자 이름은 코드 포인트마다 이름 금지 문자를 거르고 40자에서 자른다(서로게이트 쌍은 반으로 자르지 않는다). 그래서 이벤트의 `author`는 0~40자, 이벤트 `title`은 0~40바이트를 허용한다(명령 `board:post.title`은 1~40바이트 그대로). 저장 때는 와이어 위생 규칙을 쓰지 않으므로 이 단계가 이벤트 스키마 통과를 보장한다. 관찰자 행위자 이름이 지운 뒤 비면 통지를 생략한다.

`postedAt`은 epoch ms 정수다(`mail:letters.sentAt` 선례).

### 주입 경로

`LiveWorldWiringBundle.boardStore?`가 `LiveWorldWiring`으로 그대로 넘어가 `commandRegistryDeps.ts`의 `assembleBoardDeps`가 읽는다(우편 `mailStore?`·`objectTemplates` 패스스루 선례). 필드가 없으면 `board:*`가 등록되지 않아 `unknown_type`으로 답하고 `봐`는 일반 묘사로 간다. 조립 결과 `board`는 `GameCommandDeps.board?`(명령 등록)와 `InfoHandlerDeps.board?`(`봐` 분기) 둘에 같은 객체로 들어가 레인 인스턴스를 나눈다. 부팅(`index.ts`)은 `BoardRepository`를 만들어 `init()`하고 묶음에 싣는다. `registerWebsocket` 인자를 늘리지 않으므로 `plugin.ts`·`sessionFsm.ts`는 바뀌지 않는다.

## 클라이언트

### 입력 해석 (`interpretBoardCommand`)

SOV — 동사는 마지막 단어다. 동사 표는 이미 `게시판`·`써`·`글삭제`를 가지므로 `oracleVerbTable.ts`·토크나이저는 바뀌지 않는다.

| 입력 | 결과 |
|---|---|
| `게시판`·`써` (인자 무시) | `board:list` / `board:compose` |
| `3 읽어` (인자 없음, 동사 서수 ≥ 2) | `board:read{number: 3}`. 999999 초과는 로컬 거부 "범위에 벗어나는 게시물입니다." |
| `읽어`·`1 읽어` | 기존 `item:read{}`(원본과 같이 #1은 읽기 경로가 없다) |
| `게시판 5 글삭제` | `board:delete{number: 5}` |
| `글삭제`, `책 3 글삭제` | 로컬 거부 "사용법: 게시판 <번호> 글삭제" (첫 인자가 `게시판`이 아님) |
| `게시판 글삭제`·`게시판 1 글삭제` | `board:delete{number: 1}` (서버가 클래스로 사용법 거부 또는 DM 처리) |
| `게시판 0 글삭제`, 999999 초과 | 로컬 거부 "범위에 벗어나는 게시물입니다." (와이어 `number ≥ 1`이 `bad_payload`로 거부하는 값과 같은 문구로 맞춘다) |

번호는 첫 인자의 서수다. 정수가 아니거나(Infinity 포함) 범위 밖이면 송신하지 않는다.

### 표시 (`logTable`, `describeBoardEvent`)

목록과 글은 로그 안의 표로 그리고, 나머지는 원문 그대로 앞뒤 줄바꿈만 버린 한 줄이다. 표의 누르기, 다음 글, 한계는 [`transport-shell.md`](transport-shell.md#로그-안의-표)에 있다.

- **목록**: 제목 `게시판`, 덧붙이는 말 `글 <n>개`. 줄마다 번호와 제목, `<월>/<일> · <줄수>줄 · 조회 <n>`, 올린이를 둔다. 줄을 누르면 `<번호> 읽어`, 아래의 버튼을 누르면 `써`를 친 것과 같다. 글이 없으면 `등록된 게시물이 없습니다.` 한 줄이다.
- **글**: 제목은 번호와 글의 제목이고, 덧붙이는 말은 올린이, 올린 때, 줄 수, 조회다. 본문은 줄바꿈과 공백을 지키고 긴 줄은 접는다. 조회는 증가 **전** 값이다. 아래에 다음 글의 `<번호> 읽어`와 `게시판`을 둔다.
- 삭제된 글(음수 `readnum`, DM에게만 보임)은 조회 대신 `삭제됨`으로 적는다.
- 날짜는 모두 `Asia/Seoul`로 그리고 연도는 네 자리다(저장은 UTC `Date`).
- **관찰자 문구 3종**은 `describeBoardEvent.ts`의 `OBSERVED_TEXT`에 있다(원문 `%M이`는 클라이언트 관례대로 "<이름>님이").
- 원본 쪽 넘기기 안내("다음 게시물을 계속 보시려면…")·"게시물을 그만 봅니다."는 목록을 한 번에 최대 100행 보내므로 옮기지 않는다.

### 게시글 쓰기

composer 공통 계약(시작 이벤트 표, 활성 중 별칭·대기열 우회, 끊김 초기화, 대기열 규칙)은 [`mail.md`](mail.md) §composer 계약이, 글쓰기 칸의 규칙은 [`transport-shell.md`](transport-shell.md#글쓰기-칸)이 기준이다. 게시글은 편지와 같은 초안 상태이고 제목 칸이 더 있다.

**상태 전이**(`composerBoard.ts`, 원본 `write_board`):

| 상태 | 일어난 일 | 동작 |
|---|---|---|
| idle | `board:composing` 수신 | `board`. 글쓰기 칸이 열리고 초점은 제목에 있다 |
| `board` | 올리기 | `board:post{title, lines}` 송신 effect, 곧바로 idle |
| `board` | 그만두기 버튼, 또는 `!!`만 있는 마지막 줄에서 Enter | log effect "게시물 작성을 취소합니다.", idle(쓰던 글 버림) |
| `board` | `board:composing`이 또 옴 | 무시한다. 쓰던 제목과 글, 초점이 그대로다 |
| 어느 상태든 | 그 밖의 새 시작 이벤트·연결 끊김·세션 단계·캐릭터 변경 | 공통 규칙(mail.md)대로 덮거나 idle |

- 제목과 본문은 금지 문자를 지우고 보내며 앞뒤 공백은 남긴다. 255바이트를 넘는 줄은 다음 줄로 나눈다. 40바이트를 넘는 제목, 빈 제목, 빈 글, 100줄을 넘는 글은 보내지 않고 까닭을 보인다.
- 글은 `써`를 친 방이 아니라 서버가 `board:post`를 처리할 때 그 사람이 있는 방의 게시판에 올라간다. 쓰는 동안 게시판이 있는 다른 방으로 옮겨졌으면 그 방의 게시판이다. 서버는 `board:compose`를 몇 번 받았는지 기억하지 않는다.
- 첫 허락이 오기 전에 `써`를 거듭 누르고 열린 칸을 바로 닫으면, 늦게 온 허락이 빈 칸을 다시 연다.
- 원본의 작성 안내 두 줄(`BOARD_TEXT.composeGuide`·`composeCancelGuide`)은 칸의 규칙과 맞지 않아 내지 않는다.

## 제약사항

- **확정 거부 때 초안은 없다**(OQ2·3a OQ4). 쓰는 동안 이동하거나 게시판이 사라져 확정이 거부되면 쓴 글을 버린다. composer는 보내는 것과 동시에 idle이 되고 거부의 까닭만 로그에 남는다. 초안 보존은 #62와 함께 정한다.
- **게시판당 글 수 상한은 없다**(OQ1). 목록은 최신 100행까지이고 더 오래된 글은 `<번호> 읽어`로만 읽는다. 쪽 넘기기는 #62 몫이다.
- 번호 발급과 삽입은 두 번의 호출이다. 삽입이 실패하면 그 번호는 빈다 — 빈 번호는 "범위에 벗어나는 게시물입니다."로 답한다.
- 글 본문·제목은 로그에 싣지 않는다. 저장소 오류 로그에는 행위자 id와 명령 type만 남는다.
- 올린이 이름은 글 문서에 복사해 저장한다. 올린 캐릭터가 지워져도 글은 읽힌다.
- 인바운드 유량 상한(초당 10, [`ws-rate-limit.md`](ws-rate-limit.md))이 한 캐릭터의 반복을 묶는다.

## 원본과의 알려진 차이

- **셸 인젝션 제거**: 원본은 글 등록이 플레이어 이름을 셸 명령에 넣어 `system("mv -f …")`로 실행했다(`board.c:289-292`). 포트는 문서 삽입이라 이름이 경로·명령에 닿지 않는다.
- **원자 번호·첫 번호 2**: 원본은 레코드 수 + 1로 번호를 매겨 동시 쓰기에서 경쟁했다. 포트는 원자 카운터로 발급하고 첫 번호가 2다. 원본 운영 절차(글 하나를 쓰고 1번을 지워 읽을 수 없는 #1을 없앰, `docs/board_make`)를 처음부터 얻는다.
- **줄 수 +1·19xx년·PNOBRD 덮어쓰기·핸들 누수 미이식**: 저장 줄 수는 실제 줄 수(원본은 +1, `board_pos`가 1에서 시작), 연도는 네 자리(원본 `"19%d년"`은 2000년 이후 "19126년"), `look_board`·`writeboard`가 PNOBRD(잡담듣기 거부 비트)를 켰다 끄는 동작은 옮기지 않고(사용자 설정을 꺼 버리는 결함), 범위 검사 실패 경로의 색인 핸들 누수도 옮기지 않는다. `readnum`의 부호로 삭제를 나타내는 규칙은 의도된 인코딩이라 지킨다.
- **쪽 넘기기 대신 최신 100행**: 원본은 20행씩 쪽을 넘기며 상한이 없었다. 포트는 한 번에 최신 100행을 보내고 쪽 안내 문구를 옮기지 않는다.
- **투명 행위자 통지 생략**: 원본은 투명한 행위자를 "누군가"로 알린다. 포트는 감지 못하는 관찰자에게는 통지를 보내지 않는다(#259 D1).
- **파일 실패 문구 미이식**: "인덱스화일을 읽을수 없습니다."·"화일을 생성할 수 없습니다."는 파일이 없어 옮기지 않는다.
- **상한 추가**: 원본에는 글 줄 수·줄 길이 상한이 없었다. 포트는 100줄·255바이트를 둔다.
- **금지 문자와 절단**: 원본은 줄을 그대로 저장했다. 포트는 클라이언트가 금지 문자를 지우고 255바이트를 넘는 줄을 다음 줄로 나눠 보내며, 서버는 스키마로 검증하고 송출 때 한 번 더 정규화한다.
- **끝내는 줄과 빈 제목**: 원본은 `.`이나 `!!`로 시작하는 줄이면 끝내고, 제목이 비면 취소한다. 포트는 그 글자만 있는 마지막 줄에서만 끝낸다. 버튼으로 올리면 마지막 `.` 줄은 빼고 `!!`는 본문으로 보낸다. 제목이나 글이 비면 보내지 않고 까닭을 보인다.
- **직렬 레인**: 원본은 명령을 하나씩 처리했다. 포트는 비동기 저장소 때문에 캐릭터별 레인으로 같은 순서를 보장하고, 가득 차면 거부한다.
- **읽기 경합**: 읽기 통지가 조회수 갱신 앞에 나가 경합 시 통지만 나가고 거부될 수 있다(위 관찰자 통지).
- **지운 글을 되살리지 않는다(#361)**: 원본의 글삭제는 `readnum`의 부호를 뒤집는 토글이라, 지운 글에 한 번 더 하면 "삭제된 게시물을 복구하였습니다."와 함께 되살아난다(`board.c:445-452`). 지운 사람을 적지 않아 올린이가 DM이 지운 글도 되살릴 수 있었다. 포트의 글삭제는 지우기만 한다. 올린이도 DM도 되살리지 못하고, 이미 지운 글에는 "삭제된 게시물입니다."로 답한다. 되살리는 명령은 없다. 글 문서는 남아 있어 필요하면 운영자가 데이터베이스에서 고친다.
- **작성량 무제한과 번호의 끝(#361)**: 게시판당 글 수와 캐릭터별 작성 간격은 제한하지 않는다(인바운드 유량 상한만 걸린다). 발급한 번호가 `BOARD_NUMBER_MAX`(999999)를 넘으면 저장하지 않고 `error{rule_rejected}` "이 게시판에는 더 이상 글을 쓸 수 없습니다."(포트 문구)로 답한다. 그 게시판에는 더 쓸 수 없다. `써`는 번호를 보지 않아 글쓰기 칸이 열리고, 거부는 올릴 때 나온다. `insertPost`의 경계 스키마는 마지막 방어로 남아 있다.

## 관련 문서

- **오라클**: `legacy/muhan/src/board.c:18-457`, `magic1.c:352-373`, `command2.c:88-115`, `global.c:249,310,381-383`, `mtype.h:556`, `legacy/muhan/docs/board_make`
- **영속**: [persistence.md](persistence.md)(리포지토리·operator 주입 경로 없음) · [save-policy.md](save-policy.md)(저장 경로 표 — 게시판은 SaveEngine 밖 즉시 쓰기)
- **와이어**: [transport-protocol.md](transport-protocol.md) · [ws-resource-guard.md](ws-resource-guard.md)(아웃바운드 상한) · [ws-rate-limit.md](ws-rate-limit.md)
- **형제 시스템**: [mail.md](mail.md)(composer 공통 계약·저장소 주입·직렬 레인 선례) · [social-chat.md](social-chat.md) · [bank-items.md](bank-items.md) · [command-aliases.md](command-aliases.md)(대기열·`legacyByteWidth`)
- **정보 명령**: [info-commands.md](info-commands.md)(`봐`·L-D3) · [items-equipment.md](items-equipment.md)(`읽어` 동사)
- **이름 규칙**: [name-matching.md](name-matching.md)

## Decisions

| Decision | Rationale |
|---|---|
| D1 범위: 게시판 4경로(목록·쓰기·읽기·글삭제)·`봐` 분기·게시글 쓰기. 패거리 공지·패거리 방 진입 제한은 토픽 4 | 우편·게시판이 각각 혼자 배포된다. composer·저장소 주입 경로는 저장 계층이 단순한 3a가 먼저 만들고 이 토픽은 제목 단계와 취소 줄만 더한다. 패거리 공지는 패거리 번호·두목 판정 없이는 권한을 지어내야 한다 |
| D2 저장 단위: 글 하나 = `boardPosts` 문서 하나, 키는 아이템 `type`. `readnum` 부호 규칙을 원본 그대로 한 필드에 둔다 | 같은 type이면 어느 방이든 같은 게시판인 원본 모델(`board_dir`)을 지킨다. `deleted` 플래그로 나누면 DM 조회 값이 원본과 달라지고 상태 조합이 늘어난다. 셸 인젝션을 문서 삽입으로 없애 전역 불변식 6을 지킨다 |
| D3 번호 발급: `boardCounters` 원자 `$inc`, 번호 = `seq + 1`, 첫 번호 2 | 원본 레코드 수 + 1은 동시 쓰기에서 경쟁한다. #1은 원본에서도 읽을 수 없어 처음부터 발급하지 않는다. `$inc` upsert의 첫 결과가 1이라 `seq + 1`로 단일 원자 연산을 유지한다 |
| D4 게시판 판별: 목록·쓰기·읽기는 키워드 `"게시판"` 첫 일치, 글삭제·`봐`만 `special == 4`, type 표 밖은 "잘못된 게시판입니다." | 원본 판별을 방 3339 비대칭까지 그대로 옮긴다. 세 번째 이름 규칙을 만들지 않는다(name-matching 비통합 원칙) |
| D5 시작·확정 두 단계: `board:compose`가 해석·통지·type 검사를 먼저 보고 `board:post`가 게시판을 다시 해석한다 | 원본은 본문을 쓰기 전에 판정한다. 서버는 줄 편집 상태가 없고 확정 게이트가 존재를 지킨다. 3a D4와 같은 형태다 |
| D6 권한: 글삭제는 올린이(캐릭터 `_id`) 또는 DM. 비-DM의 번호 1은 사용법 거부. 삭제 글 목록·읽기는 DM만 | 원본 `class < DM` 판정(SUB_DM 제외)과 올린이 이름 비교다. 이름은 재사용되지 않아 `_id` 비교가 같은 결과를 더 단단히 낸다 |
| D7 관찰자 통지: 목록·쓰기 시작·읽기에서 행위자를 뺀 방 점유자에게 `board:observed`, 투명 행위자는 감지 못하는 관찰자에게 보내지 않는다. 글삭제는 통지 없음 | 원본 `broadcast_rom` 위치 그대로다. 투명 처리는 포트 관례(#259 D1)다 |
| D8 `봐` 분기: `infoLook`이 찾은 아이템이 `special == 4`면 그 아이템의 type으로 목록·통지를 보낸다(`info:result` 대신 `board:listing`) | `command2.c:111` 그대로다. L-D3의 "게시판은 #37"을 닫는다 |
| D9 게시글 쓰기: composer의 시작 이벤트 표에 행을 더한다. `!!`는 로컬 취소, `.`은 `board:post` 송신 | 끝내는 글자가 원본 `write_board`와 같다. composer를 따로 만들면 입력란 모드가 둘이 되어 대기열 앞 자리를 두고 겨룬다 |
| 게시글을 쓰는 중에 또 온 `board:composing`은 무시한다(#559) | 추천의 `써`는 허락이 올 때까지 제자리에 남아 거듭 눌리기 쉽고, 늦게 온 둘째 허락이 쓰던 글을 지웠다. 게시글의 허락에는 내용이 없어 무시해도 잃는 것이 없다. 편지의 허락은 받는 사람이 다를 수 있어 전처럼 덮는다. 누름을 막는 것으로는 연결이 느려 천천히 다시 누른 것을 막지 못한다 |
| D10 상한·정규화: 제목 40바이트, 글 100줄, 줄 255바이트, 목록 100행. 제목·줄은 금지 문자를 제거한다. 긴 줄은 바이트 폭에서 나누고, 긴 제목은 보내지 않는다. 빈 줄 허용. 서버는 검증만 한다 | 원본은 제목 `title[40]`만 있다. 글 최대치와 목록 100행은 아웃바운드 상한 안에 든다. `normalizeChatText`는 들여쓰기를 지우므로 쓰지 않는다 |
| D11 저장소 주입: 묶음 선택 필드 `boardStore?`를 `LiveWorldWiring`으로 그대로 넘긴다. `plugin.ts`·`sessionFsm.ts`는 바꾸지 않는다 | 3a D8·`objectTemplates` 선례다. `registerWebsocket` 인자를 늘리면 `plugin.ts`가 750줄 상한을 넘는다. 필드가 없으면 명령이 등록되지 않아 되돌림이 단순하다 |
| D12 시각: 저장은 UTC `Date`, 표시는 클라이언트가 `Asia/Seoul`, 연도는 네 자리 | 원본은 서버 현지 시각이다. 고정 시간대는 테스트를 결정적으로 만든다. `"19%d년"`은 값 결함이다 |
| D13 원본 값 결함: 줄 수 +1, 19xx년, PNOBRD 덮어쓰기, 핸들 누수는 옮기지 않는다. 문구는 원문 그대로다 | 문구는 콘텐츠지만 이 넷은 화면 값·사용자 설정·자원을 망가뜨리는 결함이다. `readnum`의 부호로 삭제를 나타내는 규칙은 의도된 인코딩이라 지킨다 |
| D14 프로토콜 번호: 기준 develop 값 + 1. 병합 직전 develop이 앞서면 병합 뒤 develop + 1로 다시 매긴다 | 새 명령·이벤트는 하위 호환이 아니라 클라이언트·서버가 같은 union을 가져야 한다. develop이 turn-cooldown-skills로 53을 먼저 가져가 54로 다시 매겼다 |
| D16 문서 배치: 상세는 이 문서, `transport-protocol.md`에는 버전·이력·링크만 | `transport-protocol.md`는 이미 상한을 넘었다 |
| OQ1 상한 숫자: 글 100줄·줄 255바이트·목록 100행을 두고 게시판당 글 수 상한은 두지 않는다 | 원본에 상한이 없어 디스크를 무한히 채울 수 있다. 글 수와 작성 빈도는 운영 정책으로 제한하지 않는다(#361). 인바운드 유량 상한은 그대로 걸린다 |
| OQ2 확정 실패 때 초안: 버린다(3a OQ4와 같다) | 서버가 무상태 확정이라 거부 응답과 초안을 잇는 상관 상태가 composer에 생긴다. #62와 함께 정한다 |
| OQ3 `봐` 응답 형태: `board:listing`으로 답한다 | `info:result`를 읽는 클라이언트 지점은 로그 문구·상태 색·오류 해제 분류뿐이고 버튼 줄·패널은 읽지 않는다. `board:listing`도 오류 해제 분류가 true라 동작이 같다 |
| OQ4 `postedAt` 타입: epoch ms 정수 | 3a `mail:letters.sentAt` 선례다 |
| OQ5 클라이언트 입력 경계: 금지 문자를 지운 뒤 빈 제목은 보내지 않고, `게시판 <번호> 글삭제`의 999999 초과·1 미만 번호는 로컬 거부 | 스키마 거부(`bad_payload`)를 정상 입력에서 피한다. 음수·0도 와이어 `number ≥ 1`이 거부하므로 같은 문구로 맞춘다 |
| OQ6 `봐` 비동기 연결: `InfoHandlerDeps`에 `board?: BoardHandlerDeps` 하나를 더한다 | `boardStore?`·`sendToCharacter` 두 필드 대신 게시판 deps 묶음을 그대로 넣어 명령 경로와 `봐` 경로가 같은 레인 인스턴스를 쓴다. `infoCommand.ts`는 바뀌지 않는다 |
| 저장소 계약 파일: `board/boardStore.ts`에 `BoardStore` 인터페이스를 둔다 | 3a가 `MailStore`를 두어 묶음 파일이 타입만 가져가게 한 관례다. 부팅은 `BoardRepository`를 그대로 싣는다(이름 조회가 없어 합성 함수가 필요 없다) |
| 저장소 메서드 `findPost`: 조회 → 판정 → 원자 갱신 순서 | 읽기의 "삭제된 게시물"·글삭제의 권한 판정을 갱신 전에 해야 한다. 원본의 판정 순서와 통지, 올린이의 예외도 갱신 전의 글을 본다 |
| 읽기의 지운 글 조건은 조회수 갱신의 필터에 넣는다 | 판정과 쓰기 사이에 틈이 없어, 거부된 읽기가 조회수를 바꾸지 않는다 |
| 읽기의 조회수 갱신에 트랜잭션을 쓰지 않는다 | 문서 하나를 바꾸는 요청 하나면 된다 |
| 직렬 레인: 은행 레인을 재사용하고 `board:compose`는 레인을 타지 않는다. 포화 문구는 포트 문구 `BOARD_TEXT.busy` | `써`·`.` 직후의 `게시판`이 등록 전 목록을 보지 않게 한다. 쓰기 시작은 저장소가 필요 없다 |
| `봐` 분기 연결 지점: `ws/handlers/board.ts`의 `startBoardListing` | 목록 경로는 레인·송신기를 쓰는 ws 계층 일이다. 순수 판정은 `boardGates`·`boardService`에, `infoLook.ts`는 호출만 한다 |
| 송출 정규화를 올린이·관찰자 이름까지 대칭으로 한다(#338·#356) | 저장 스키마는 이름도 길이만 본다. 송출 때 이름 금지 문자를 지우고 40자로 자른다. 지운 뒤 비면 관찰자 통지를 생략한다 |
| 지운 글은 올린이와 DM 모두 되살리지 못한다(#361) | 운영 정책이다. 지운 사람을 적지 않아도 운영자의 조치가 지켜진다 |
| 이미 지운 글의 글삭제는 "삭제된 게시물입니다."로 답한다(#361) | 읽기에 이미 쓰는 원문이다. 권한이 없는 사람에게는 권한 문구가 먼저다 |
| `board:deleted`에 `restored`를 두지 않는다(#361) | 늘 거짓인 필드를 남기면 되살릴 수 있는 것으로 읽힌다. 클라이언트와 서버는 함께 배포한다 |
| 번호를 다 쓴 게시판에는 까닭만 알린다(#361) | 게시판 하나에 글이 백만에 가까워야 닿는다. 번호 체계를 바꿀 만한 일이 아니다 |
