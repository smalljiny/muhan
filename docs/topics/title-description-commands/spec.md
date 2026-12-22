# 칭호·칭호삭제·묘사 — 내가 고른 칭호와 서 있는 모습 Spec

**Status**: Draft
**Date**: 2026-12-22
**Author**: @mario
**Issue**: #346 (partial)

> **Scope**: 이슈 #346 "성장·개인 설정 명령"의 갈래 D만 옮긴다. 세 동사는 **`칭호`**(원본 `set_title`, `legacy/muhan/src/alias.c:322-351`), **`칭호삭제`**(`clear_title`, `alias.c:353-370`), **`묘사`**(`description`, `command12.c:463-498`)다. 칭호는 직업·레벨로 정해지는 칭호(`lev_title`)를 사용자가 고른 문자열로 덮어쓴다. 묘사는 "당신은 ○○서 있습니다."의 ○○ 자리에 들어가는 짧은 문구다. 캐릭터 문서에 선택 필드 `title`·`description` 두 개를 더하고 `schemaVersion`은 8 그대로 둔다(D2). 칭호는 원본이 칭호를 그리는 네 화면(누구 상세·사용자검색·건강·정보)에 함께 싣는다. 묘사는 이미 와이어에 있는 건강·봐(사람·자신)의 `description` 자리에 서버가 값을 채운다(D9·D10). `PROTOCOL_VERSION`은 merge-base develop + 1이다(D16). 향상·메모는 다루지 않는다(§1.3).

## 1. Overview

### 1.1 Background

**동사는 클라이언트 동사 표에만 있다.** `packages/client/src/commandLine/oracleVerbTable.ts:177`에 `묘사`→`description`, `:193`에 `칭호`→`set_title`, `:194`에 `칭호삭제`→`clear_title`이 있다. `interpretCommandLine.ts`의 `HANDLERS`에 세 handler 행이 없어 passthrough(`debug:echo`)로 간다. `docs/specs/command-line-verbs.md:143`의 남는 passthrough 표 #346 행이 세 handler를 이 이슈에 배정했다. 서버 핸들러·와이어 명령이 없다.

**명령 테이블**(`legacy/muhan/src/global.c`, EUC-KR — `iconv -f euc-kr -t utf-8 -c`): `{ "묘사", 73, description }`(:350), `{ "칭호", 84, set_title }`(:371), `{ "칭호삭제", 84, clear_title }`(:372). 동사 해석은 접두 일치라 `칭`은 `칭호`로, `칭호삭`은 `칭호삭제`로, `묘`는 `묘사`로 풀린다(포트 `resolveVerb.ts`와 같다).

**저장 위치가 둘로 갈린다.** 원본 칭호는 캐릭터 구조체가 아니라 줄임말 파일 `player/alias/<이름>`의 둘째 구획(`~!` 구분자 뒤)에 들어간다(`alias.c:230-255` `save_alias`, 읽기 `:44-83` `init_alias`). 메모리에서는 소켓 번호로 찾는 `ply_titles[fd]`다. 묘사는 캐릭터 구조체 `creature.description[80]`(`mstruct.h:166`)이고 플레이어 파일에 함께 저장된다. 포트는 줄임말을 캐릭터 문서의 선택 필드 `aliases`로 옮기면서 칭호를 별개 필드로 남겨 두었다(command-aliases D16).

**도움말**(`legacy/muhan/help/help.84`): "'누구'명령에서 자신의 칭호를 볼 수 있습니다." "칭호에 색을 넣을 수 있습니다. {빨, {노, {녹, {파, {하, {보, {흰 7가지 색깔이 가능하고 '}'는 원래의 색으로 되돌립니다." 예) `{빨무한{파대전 {노만세~~} 칭호`.

#### 1.1.1 원본 판정 표 — 칭호(`set_title`, alias.c:322-351)

| # | 단계 | 줄 | 판정·동작 | 원문 |
|---|---|---|---|---|
| T1 | 인자 없음 | :329-334 | `cmnd->num < 2`(동사만)이면 지금 칭호를 보여 준다. 칭호를 35바이트에서 자른다(`title_cut_index = 1`) | "당신은 %s %s입니다." (칭호, 이름) |
| T2 | 길이 | :335-337 | `cut_command(fullstr)`가 마지막 공백에 NUL을 넣고 그 앞 길이를 돌려준다. 78바이트를 넘으면 거부 | "칭호가 너무 깁니다." |
| T3 | 저장 | :339-342 | 동사 앞 원문 전부(앞 공백·안쪽 공백·끝 공백 그대로)를 복사하고 `save_alias`로 파일을 즉시 다시 쓴다 | — |
| T4 | 확인 | :343-345 | 새 칭호를 35바이트에서 자른 문구 | "당신은 이제부터 %s %s입니다." |
| T5 | 복원 | :349 | `paste_command`로 원문 줄을 되돌린다 | — |

- 문자 검사가 없다(색 코드·괄호·제어문자 그대로). 실명·전투·직업·레벨 검사가 없다. 방 관찰자 통지가 없다.
- 원문은 `cmnd.fullstr`(`command1.c:460`) — 소문자화 전 줄이고 앞 공백을 지우지 않는다(`lastcommand`만 앞 공백을 지운다, `:455-457`).

#### 1.1.2 원본 판정 표 — 칭호삭제(`clear_title`, alias.c:353-370)

| # | 단계 | 줄 | 판정·동작 | 원문 |
|---|---|---|---|---|
| X1 | 칭호 없음 | :359-363 | `ply_titles[fd] == NULL` | "칭호가 설정되어 있지 않습니다." |
| X2 | 지움 | :364-366 | 해제하고 `save_alias`로 파일을 다시 쓴다(칭호 구획이 빈다) | — |
| X3 | 확인 | :368 | 직업·레벨 칭호로 돌아간 문구. **잘라내기 없음**(`title_cut_index`를 켜지 않는다) | "당신은 이제부터 %s %s입니다." |

- 인자를 읽지 않는다(`칭호삭제 아무거나`도 지운다).

#### 1.1.3 원본 판정 표 — 칭호 표시(`title_ply` player.c:947-962, `ansi_title` alias.c:372-447)

| # | 줄 | 판정·동작 |
|---|---|---|
| R1 | player.c:954-956 | 고른 칭호가 있으면 `ansi_title(보는 사람, 칭호)` — 직업과 무관하게 덮어쓴다(운영자·관리자도) |
| R2 | player.c:958-961 | 없으면 `lev_title[class][titlnum]`(포트 `levelTitle`) — `ansi_title`을 거치지 않아 자르지 않는다 |
| R3 | alias.c:372-387·:402-414 | `{` 다음 두 바이트가 `빨 노 파 하 보 녹 흰` 중 하나면 세 바이트를 먹는다. 보는 사람이 색 설정(PANSIC)이면 ANSI 색, 아니면 **아무것도 내지 않는다** |
| R4 | alias.c:415-419 | 그 밖의 `{`는 `{`를 그대로 내고 **세지 않는다**(잘라내기 판정도 하지 않는다) |
| R5 | alias.c:421-425 | `}`는 PANSIC이면 색 복원, 아니면 아무것도 내지 않는다 |
| R6 | alias.c:426-429 | 잘라내기가 켜져 있으면 센 바이트 `k >= 35`에서 멈추고, `k == 34`인데 다음 글자가 2바이트면 멈춘다(반쪽 글자를 내지 않는다) |

표시 자리(원본에서 칭호가 찍히는 곳 전부):

| 자리 | 줄 | 잘라내기 | 포트 이벤트 |
|---|---|---|---|
| 누구 상세 행 끝 | command5.c:479-481 | 35바이트 | `info:result{action:'who'}` `layout:'wide'` (압축 `compact`에는 칭호 열이 없다, c5:390-414) |
| 사용자검색 `%-20s` | command5.c:527-535 | 없음 | `info:result{action:'whois'}` |
| 건강·점수 첫 줄 `%s : %s (레벨 %d)` | command4.c:50-51 | 없음 | `info:result{action:'health'}` |
| 정보 `[칭  호] %s` | command4.c:262 | 없음 | `info:result{action:'info'}` |
| 칭호·칭호삭제 확인 | alias.c:331·:344·:368 | 칭호 35바이트(T1·T4), 칭호삭제 없음(X3) | 새 이벤트 |
| DM `*정보` | dm2.c:291 | 없음 | 포트에 DM 정보 명령이 없다(범위 밖) |

#### 1.1.4 원본 판정 표 — 묘사(`description`, command12.c:463-498)

| # | 단계 | 줄 | 판정·동작 | 원문 |
|---|---|---|---|---|
| D1 | 동사 떼기 | :470-477 | `len = strlen(fullstr)`를 먼저 잰 뒤 마지막 `' '`를 NUL로 바꾼다 | — |
| D2 | 공백 없음 | :480-485 | 줄에 공백이 없으면(동사만) 묘사를 **지운다** — 길이 판정보다 먼저 | "당신은 서 있습니다." |
| D3 | 길이 | :487-490 | `len > 31` — **동사를 포함한 줄 전체** 바이트 수 | "묘사가 너무 깁니다." |
| D4 | 저장 | :492-495 | 동사 앞 원문 + `" "`(끝 공백 하나를 붙인다) | — |
| D5 | 확인 | :496 | 저장값(끝 공백 포함) 바로 뒤에 `서`가 붙는다 | "당신은 이제부터 %s서 있습니다." |

- 동사가 `묘사`(4바이트)면 몸통은 최대 26바이트(한글 13자), 접두 `묘`(2바이트)면 28바이트다. 저장값은 몸통 + 1바이트다.
- 문자 검사·상태 검사·관찰자 통지가 없다. 지우기 명령이 따로 없고 `묘사`만 치면 지워진다.

묘사 표시 자리:

| 자리 | 줄 | 원문 | 포트 |
|---|---|---|---|
| 봐(사람·자신) | command2.c:189-192·:250-253 | "%s는 %s서 있습니다." (그·그녀, 묘사) | `info:result{action:'look', kind:'creature'}` `description` — 지금 늘 `''`(info-commands L-D4) |
| 건강 마지막 줄 | command4.c:106 | " 당신은 %s서 있습니다." | `info:result{action:'health'}` `description` — 지금 늘 `''`(H-D6) |
| 방 목록 | room.c:634-675 | 묘사보기(PDSCRP 63)가 **켜진** 사람에게만 점유자마다 "%s님이 %s서 있습니다." (꺼져 있으면 "a, b님이 서 있습니다." 한 줄) | 포트 방 목록은 이름만 싣는다. 묘사보기 설정은 이식되지 않았다(설정 목록 D10) |
| DM `*정보` | dm2.c:297 | "설명: %s" | 범위 밖 |

묘사보기는 설정 표(`command5.c:855` 목록, `:904` 키)의 비트이고 기본은 **미설정**이다(목록 문구 `F_ISSET ? " 설정 " : "미설정"`). 원본에서도 남의 묘사는 기본 상태로는 방 목록에 나오지 않고 `봐`로만 보인다.

#### 1.1.5 실데이터

- 저장소에 원본 `player/alias/` 디렉터리가 없다(`legacy/muhan/player/README`만 경로를 적는다) — 칭호 실데이터 0건.
- 원본 플레이어 파일 두 개(`legacy/muhan/player/타/타이`·`테스토스`, 1188바이트 이진 구조체)의 `description`(오프셋 80, 80바이트)은 모두 빈 문자열이다.
- 실데이터 대조 테스트는 두지 않는다(대조할 값이 없다).

#### 1.1.6 포트 현황 (develop 00aafe65, `PROTOCOL_VERSION` 64)

- 캐릭터 스키마 v8(`packages/shared/src/schema/character.ts` 215줄, `CURRENT_CHARACTER_SCHEMA_VERSION = 8` `repo/characterBackfill.ts:17`)은 `z.strictObject`다. 선택 필드를 backfill·버전 변경 없이 더한 선례가 다섯 번 있다 — 성격 플래그(`hidden`·`dmInvisible`·`chaos`·`wimpy`·`family`, character-flags D2), `upDmg`, `selfBuffs`, `trapPrepare`, `aliases`(command-aliases D14). `characterPatchSchema`(`repo/characterSchemas.ts:27`)는 `characterSchema.partial()` 파생이라 따로 고칠 것이 없다.
- 마킹 스냅샷(`world/markCharacterDirty.ts:175-207` `snapshotCharacter`)은 top-level rest spread라 원시값(문자열) 필드가 그대로 실린다. flush는 `$set`만 쓴다(save-policy "optional 키 형태 보존") — 끄기는 키 삭제가 아니라 값 대입이다.
- `characterLabels.ts`의 `levelTitle(class, level)`을 클라이언트 `describeWhoEvent.ts:62·119`·`describeStatusSheet.ts:87·102`가 직접 부른다. 이벤트에 칭호 필드가 없다.
- 건강(`infoSheetEvents.ts:53`)·봐 생물(`infoEvents.ts:134`)에는 `description: z.string()`이 이미 있고, 서버가 `''`를 싣는다(`infoSheetCommand.ts:111`, `infoLook.ts:220·241`). info-commands H-D6은 "묘사 영속 필드·명령(#346)이 번호 없이 서버만 바꾼다"고 정해 두었다. 클라이언트는 `${description}서 있습니다.`로 이미 그린다(`describeLookEvent.ts:132`, `describeStatusSheet.ts:90`).
- 금지 문자 규칙은 `packages/shared/src/protocol/chatText.ts`(`containsForbiddenNameChars`·`stripForbiddenNameChars`), 원본 바이트 폭은 `packages/shared/src/naming/legacyByteWidth.ts`(`legacyByteWidth`·`truncateLegacyBytes`, ASCII 1·그 밖 2)다.
- 명명(#377)의 공백 이름 경로는 #378에 열려 있다 — 금지 문자 + 공백 입력에서 `stripForbiddenNameChars`가 공백만 남겨 와이어가 받는다. 이 토픽은 같은 구멍을 처음부터 막는다(D4).
- 설정·줄임말 핸들러가 `OptionsHandlerDeps`(`liveRegistry`·`markCharacterDirty`, `handlers/options.ts:51-54`)와 "새 문서 register → `markCharacterDirty` 1회" 확정을 쓴다.

### 1.2 Purpose

입력란 `칭호`·`칭호삭제`·`묘사`가 원본 판정 순서·문구대로 동작하고, 바꾼 값이 저장돼 재접속 뒤에도 남으며, 원본이 칭호·묘사를 그리던 화면(누구·사용자검색·건강·정보·봐)에 나타나게 한다.

### 1.3 Mergeable Unit Check

#### #346 갈래 상태

| 갈래 | 동사 | 상태 |
|---|---|---|
| A 명명·기억 | 명명, 기억 | 완료(PR #377) |
| B 직업전환 | 직업전환 | 완료(PR #379) |
| **D 칭호·묘사(이 토픽)** | 칭호, 칭호삭제, 묘사 | 이 스펙 |
| E 메모 | 메모 | 병행 토픽 `offline-memo-notes` — 새 컬렉션, 캐릭터 스키마 불변 |
| C 향상 | 향상 | 미착수 — 이 토픽과 동시 진행 금지(둘 다 `character.ts`) |

#### 목표와 결합 근거

목표는 셋이다 — G1 칭호·칭호삭제 명령, G2 묘사 명령, G3 칭호 표시 연결. "독립 배포 가능한 목표 셋 이상"이라 분할 신호에 닿는다. 그래도 한 단위로 둔다.

| 분할 안 | 판단 |
|---|---|
| G3(칭호 표시)를 후속으로 뗀다 | 칭호가 자기 확인 문구에만 나오고 원본 도움말이 약속한 "'누구'명령에서 자신의 칭호를 볼 수 있습니다."가 깨진다. 기존 `strictObject` 이벤트에 키를 더하는 변경이라 프로토콜 번호를 한 번 더 올려야 한다. 표시 연결의 운영 코드는 서버 네 줄·클라이언트 네 줄·스키마 네 줄 정도다(§3.8) — 나눠서 줄이는 검증 비용보다 재번호·공유 파일 재삽입 비용이 크다 |
| G2(묘사)를 따로 뗀다 | 같은 캐릭터 스키마 자리(두 필드가 이웃), 같은 핸들러 deps·등록 블록, 같은 정규화 규칙, 같은 프로토콜 번호를 쓴다. 표시는 와이어 변경 없이 서버 세 줄이다. 떼면 `character.ts`·`commands.ts`·`events.ts`·`router.ts` 삽입과 번호 경합이 두 번 생긴다 |
| G1만 | 표시 없는 칭호라 사용자 가치가 거의 없다 |

| 기준 | 판정 |
|---|---|
| 독립 배포 | 된다. 새 명령 넷·이벤트 둘을 더하고 기존 네 결과 이벤트에 선택 키를 더한다. 칭호·묘사가 없는 캐릭터의 기존 화면은 그대로다. 구버전 클라이언트는 `PROTOCOL_VERSION` 불일치로 핸드셰이크에서 막힌다 |
| 독립 되돌림 | 된다. 단, 되돌린 빌드의 `characterSchema`(strict)는 모르는 키 `title`·`description`을 거부하므로 배포 **전에** 두 필드를 `$unset`한다(§3.9, command-aliases 되돌림 절차 선례) |
| 다른 PR과 독립 | 된다. `offline-memo-notes`와 공유 파일 삽입 자리가 변경되지 않은 줄 둘 이상 떨어져 있다(§3.8). 겹치는 것은 `PROTOCOL_VERSION` 숫자(D16), `command-line-verbs.md:143` 같은 줄, `growth-personal-commands.md` §후속 표의 이웃 행(D·E 행)뿐이고 나중에 병합하는 쪽이 푼다. `chat-channel-stream-filter`(#62)와는 새 전수 표 행만 겹친다(§3.8) |

## 2. Goals

- G1 `칭호`: 인자 없으면 지금 칭호, 있으면 원본 바이트 폭 78 이하 원문을 칭호로 저장(T1~T4). `칭호삭제`: 없으면 거부, 있으면 지운다(X1~X3). 문구는 원문 그대로다.
- G2 `묘사`: 동사만이면 지운다(D2), 줄 전체 31바이트 초과면 거부(D3), 그 밖은 몸통 + `" "`을 저장(D4·D5).
- G3 칭호가 누구(상세)·사용자검색·건강·정보에, 묘사가 건강·봐(사람·자신)에 원본 형식으로 보인다. 색 코드는 지우고 누구 상세·확인 문구는 35바이트에서 자른다(R3~R6).
- G4 두 값이 캐릭터 문서 선택 필드로 저장돼 재접속·재시작 뒤에도 남는다. `schemaVersion` 8 유지.
- G5 정상 입력란 줄은 `bad_payload`를 만들지 않는다 — 금지 문자만 남는 칭호·묘사도 와이어 앞에서 처리된다(#378 교훈).

## 3. Architecture

### 3.1 구성 요소

| 구성 요소 | 위치 | 새/수정 |
|---|---|---|
| 상한·원문 문구 `TITLE_MAX_BYTES`(78)·`DESCRIPTION_LINE_MAX_BYTES`(31)·`DESCRIPTION_MAX_BYTES`(28)·`TITLE_DESCRIPTION_TEXT`, 명령 스키마 4개, 공유 문자열 스키마 `playerTitleTextSchema` | `packages/shared/src/protocol/titleDescriptionCommands.ts` | 새(< 120줄) |
| 이벤트 스키마 `character:title`·`character:described` | `packages/shared/src/protocol/titleDescriptionEvents.ts` | 새(< 60줄) |
| 칭호 그리기 `TITLE_COLOR_MARKS`·`TITLE_CUT_BYTES`(35)·`renderPlayerTitle(raw, cut)`·`displayTitle(title, class, level, cut)` | `packages/shared/src/naming/playerTitle.ts` | 새(< 90줄) |
| 저장 필드 `title`·`description` | `packages/shared/src/schema/character.ts` | 수정(`aliases` 뒤) |
| 순수 적용·송출 정규화 `setTitle`·`clearTitle`·`setDescription`·`emittedTitle`·`emittedDescription` | `packages/server/src/character/titleDescription.ts` | 새(< 90줄) |
| 핸들러 `createTitleDescriptionHandler(deps: OptionsHandlerDeps)` — 네 타입을 한 팩토리가 가른다 | `packages/server/src/ws/handlers/titleDescription.ts` | 새(< 140줄) |
| 등록 | `router.ts` — `deps.options`가 있을 때 네 타입 등록(새 deps 필드 없음) | 수정 |
| 칭호·묘사 표시 채우기 | `infoWhoCommand.ts`(누구·사용자검색), `infoSheetCommand.ts`(건강·정보), `infoLook.ts`(봐 자신·사람) | 수정(줄 몇 개) |
| 표시 필드 | `infoEvents.ts`(who 접속자·whois `title?`), `infoSheetEvents.ts`(health·info `title?`) | 수정 |
| 입력란 `isTitleDescriptionHandler`·`interpretTitleDescription(handler, parsed, line)` | `packages/client/src/commandLine/interpretTitleDescriptionCommand.ts` | 새(< 120줄) |
| 표시 `describeTitleDescriptionEvent` | `packages/client/src/components/describeTitleDescriptionEvent.ts` | 새(< 50줄) |
| 칭호 열 | `describeWhoEvent.ts`·`describeStatusSheet.ts` — `levelTitle(...)` 자리를 `displayTitle(event.title, …)`로 | 수정 |

### 3.2 저장 필드

```ts
// character.ts — aliases 뒤
// 칭호(선택) — 원본 alias/<이름> 파일의 칭호 구획. 키 부재·'' = 직업·레벨 칭호. 지우기는 키 삭제가 아니라 '' 대입.
title: z.string().max(TITLE_MAX_BYTES, { abort: true }).refine((t) => legacyByteWidth(t) <= TITLE_MAX_BYTES).optional(),
// 묘사(선택) — 원본 creature.description[80]. 끝 공백까지 원본 저장값 그대로. 키 부재·'' = 없음.
description: z.string().max(79, { abort: true }).refine((d) => legacyByteWidth(d) <= 79).optional(),
```

- 저장 스키마는 **길이만** 본다. 금지 문자·색 코드·빈칸 검사를 하지 않는다(#338 — 금지 집합을 넓혀도 기존 문서 로드가 깨지지 않게). 칭호 상한 78은 원본 판정(T2)·파일 읽기(`fgets(buf2,80)` + 줄바꿈 제거), 묘사 상한 79는 원본 필드 `description[80]`이다.
- 상한 상수는 shared `titleDescriptionCommands.ts`에 두고 `character.ts`가 import한다(`aliases`가 `aliasCommands.ts`를 import하는 선례). 묘사 저장 상한 79는 `DESCRIPTION_STORE_MAX_BYTES`로 같은 파일에 둔다.
- 스냅샷 복사·backfill·`schemaVersion`은 바꾸지 않는다(문자열은 rest spread로 실린다).

### 3.3 와이어

```text
character:showTitle      { id? }                       // T1 — 지금 칭호 보기
character:setTitle       { title, id? }                // T3 — title: playerTitleTextSchema
character:clearTitle     { id? }                       // X1~X3
character:setDescription { description, id? }          // '' = 지우기(D2), 그 밖 몸통(끝 공백 없음)

character:title     { change: 'current' | 'set' | 'cleared', name, class, level, title: string | null }
character:described { description }                    // 저장값(끝 공백 포함), '' = 지워짐

info:result who.players[i].title?  · whois.title?  · health.title?  · info.title?   // 고른 칭호 원문, 없으면 키 없음
```

- `playerTitleTextSchema` = 문자열, UTF-16 길이 ≤ 78(`abort`) + 원본 바이트 폭 ≤ 78 + 이름 금지 문자 없음 + 공백 아닌 글자 하나 이상(`trim() !== ''`). 명령 `title`·이벤트 `title`·결과 `title?`이 같은 스키마를 쓴다.
- `setDescription.description` = `''` 또는 (바이트 폭 ≤ 28 + 이름 금지 문자 없음 + 공백 아닌 글자 하나 이상). 28은 원본에서 닿을 수 있는 최대 몸통(31 − 접두 동사 `묘` 2 − 공백 1)이다.
- `character:described.description`과 기존 건강·봐 `description`은 스키마를 바꾸지 않는다(`z.string()`). 봐 생물 결과의 몬스터 묘사와 같은 필드라 좁히면 몬스터 데이터 계약이 함께 좁아진다.
- 거부는 `error{rule_rejected, 원문, correlationId: id}` 1건(X1만 서버 거부). 라이브 미등록은 `error{internal}`(줄임말 선례). 결과 이벤트는 상관 키 없는 본인 상태 이벤트다.
- 클라이언트 분류: `CLEARS_TRANSIENT_ERROR`는 두 이벤트 true, `COMBAT_LOG_TYPES`는 둘 다 false다. 관찰자 이벤트는 없다(원본에 방 통지가 없다).
- `info:result` 변형 넷에 선택 키를 더하고 판별 union variant 둘·명령 넷을 더해 프로토콜 번호를 올린다(D16).

### 3.4 순수 로직

**shared `naming/playerTitle.ts`** — 원본 `ansi_title`을 색 설정 꺼짐(PANSIC 없음)으로 옮긴다.

```text
renderPlayerTitle(raw, cut):
  i = 0, counted = 0, out = ''
  코드 포인트 단위로:
    '{' 다음 글자가 TITLE_COLOR_MARKS(빨 노 파 하 보 녹 흰)  → 두 글자 건너뜀(R3)
    '{' 그 밖                                               → out += '{', 세지 않음(R4)
    '}'                                                     → 건너뜀(R5)
    그 밖 글자 c:
      cut이고 counted >= 35                                 → 멈춤(R6)
      cut이고 counted == 34이고 legacyByteWidth(c) == 2     → 멈춤(R6)
      out += c, counted += legacyByteWidth(c)
displayTitle(title, class, level, cut) = title가 비어 있지 않으면 renderPlayerTitle(title, cut), 아니면 levelTitle(class, level)  // R1·R2
```

예: `{빨무한{파대전 {노만세~~}` → `무한대전 만세~~`. `a`×34 + `한` (cut) → `a`×34. `a`×35 + `{` + `b` (cut) → `a`×35 + `{`.

**server `character/titleDescription.ts`** — 입력 문서를 바꾸지 않고 새 `Character`를 돌려준다.

```text
setTitle(char, title)          → { ...char, title }
clearTitle(char)               → (char.title ?? '') === '' ? { ok:false, reason:'not-set' } : { ok:true, character: { ...char, title: '' } }
setDescription(char, body)     → { ...char, description: body === '' ? '' : body + ' ' }      // D2·D4
emittedTitle(char)             → s = stripForbiddenNameChars(char.title ?? ''); s.trim() === '' ? undefined : s
emittedDescription(char)       → stripForbiddenNameChars(char.description ?? '')
```

송출 정규화(`emitted*`)는 저장 스키마가 금지 문자를 막지 않으므로(#338) 이벤트를 만들 때 한 번 지우는 자리다. 정상 경로에서는 와이어가 이미 막아 값이 그대로다.

### 3.5 서버 흐름 — `createTitleDescriptionHandler`

| 명령 | 단계 | 동작 | 원본 |
|---|---|---|---|
| 공통 | 0 | `liveRegistry.get(actor.characterId)` 없음 → `error{internal}` | — |
| `showTitle` | 1 | `[character:title{change:'current', name, class, level, title: emittedTitle(char) ?? null}]`. register·마킹 없음 | :329-334 |
| `setTitle` | 1 | `updated = setTitle(char, command.title)` → `register({...live, character: updated})` → `markCharacterDirty(updated._id, updated)` 1회 | :339-342 |
| | 2 | `[character:title{change:'set', …, title: emittedTitle(updated) ?? null}]` | :343-345 |
| `clearTitle` | 1 | `clearTitle(char)` 거부 → `error{rule_rejected, "칭호가 설정되어 있지 않습니다."}`, register·마킹 0회 | :359-363 |
| | 2 | register → 마킹 1회 → `[character:title{change:'cleared', …, title: null}]` | :364-368 |
| `setDescription` | 1 | `updated = setDescription(char, command.description)` → register → 마킹 1회 | :481-483·:492-495 |
| | 2 | `[character:described{description: emittedDescription(updated)}]` | :482·:496 |

- 값이 같아도(이미 지워진 묘사를 또 지움) 원본처럼 확정한다. 실명·전투·은신·대기·`now`·`rng`·방 송신을 쓰지 않는다.
- `name`·`class`·`level`은 라이브 문서 값이다(클라이언트가 직업·레벨 칭호를 그린다).

표시 채우기(운영 코드 변경):

| 파일 | 변경 |
|---|---|
| `infoWhoCommand.ts` `runWho` 접속자 객체·`runWhois` 결과 | `...titleField(character)` — `emittedTitle`이 있으면 `{title}`, 없으면 `{}` |
| `infoSheetCommand.ts` `buildHealthResult` | `description: emittedDescription(character)`, `...titleField(character)` |
| `infoSheetCommand.ts` `buildInfoSheetResult` | `...titleField(character)` |
| `infoLook.ts` `selfResult`·`playerResult` | `description: emittedDescription(character)` (몬스터 갈래 불변) |

`titleField`는 `character/titleDescription.ts`에 둔다. 키를 없을 때 만들지 않으므로(`{}`) 기존 픽스처·`toEqual` 단언은 그대로 통과한다.

### 3.6 입력란 (`interpretTitleDescriptionCommand.ts`)

`interpretCommandLine`이 `handlerName`이 `set_title`·`clear_title`·`description`이면 원문 줄과 함께 부른다(명명 `chg_name` 분기와 같은 방식 — 원본이 `fullstr`을 읽는다). 자리는 §3.8.

**칭호**(`set_title`)

| 순서 | 판정 | 결과 | 원본 |
|---|---|---|---|
| 1 | `parsed.args`가 비었음 | `character:showTitle{}` | T1 |
| 2 | `head = line.slice(0, line.lastIndexOf(' '))`, `legacyByteWidth(head) > 78` | 로컬 거부 "칭호가 너무 깁니다." | T2 |
| 3 | `title = stripForbiddenNameChars(head)`, `title.trim() === ''` | `character:showTitle{}` (포트 차이 — 금지 문자만 있던 칭호는 인자 없음과 같다) | — |
| 4 | 그 밖 | `character:setTitle{title}` — 앞·안쪽·끝 공백 보존 | T3 |

**칭호삭제**(`clear_title`) — 인자와 무관하게 `character:clearTitle{}`. 로컬 거부 없음.

**묘사**(`description`)

| 순서 | 판정 | 결과 | 원본 |
|---|---|---|---|
| 1 | 줄에 `' '`가 없음 | `character:setDescription{description:''}` | D2 |
| 2 | `legacyByteWidth(line) > 31` (동사 포함, 금지 문자 지우기 전) | 로컬 거부 "묘사가 너무 깁니다." | D3 |
| 3 | `body = stripForbiddenNameChars(line.slice(0, lastSpace))`, `body.trim() === ''` | `character:setDescription{description:''}` (포트 차이) | — |
| 4 | 그 밖 | `character:setDescription{description: body}` | D4 |

- 원문 줄 끝이 공백·`.`·`!`·`?`이면 토크나이저가 말하기로 풀어 이 해석에 오지 않는다(원본 `parse`와 같다).
- 금지 문자를 지운 뒤 폭은 줄기만 하므로 2·4단계 뒤 와이어 상한을 넘지 않는다. 묘사 몸통은 `31 − 동사 폭 − 1 ≤ 28`이다.
- composer는 쓰지 않는다 — 세 명령 모두 한 줄 입력이다.

### 3.7 표시

**`describeTitleDescriptionEvent.ts`**(원문의 앞뒤 줄바꿈은 버린다, 문구 단일 출처 `TITLE_DESCRIPTION_TEXT`)

| 이벤트 | 문구 |
|---|---|
| `character:title{change:'current'}` | `당신은 ${displayTitle(title, class, level, true)} ${name}입니다.` |
| `character:title{change:'set'}` | `당신은 이제부터 ${displayTitle(title, class, level, true)} ${name}입니다.` |
| `character:title{change:'cleared'}` | `당신은 이제부터 ${displayTitle(null, class, level, false)} ${name}입니다.` |
| `character:described{description:''}` | `당신은 서 있습니다.` |
| `character:described{description}` | `당신은 이제부터 ${description}서 있습니다.` |

**칭호 열** — `describeWhoEvent.ts` `wideRow` 끝 `displayTitle(player.title, player.class, player.level, true)`, `describeWhois` `padLegacy(displayTitle(event.title, …, false), 20)`, `describeStatusSheet.ts` 건강 첫 줄·정보 `[칭  호]`는 `displayTitle(event.title, …, false)`. 압축 누구는 바꾸지 않는다. 묘사 표시는 기존 코드 그대로다(`${description}서 있습니다.`).

### 3.8 공유 파일 자리·동결·줄 수

이 토픽은 직업전환(classChange, #379) 항목 바로 뒤를 쓴다. 병행 `offline-memo-notes`는 명명·기억(renameRemember) 항목 바로 뒤를 쓴다. 행 번호는 develop 00aafe65 실측이고, 아래 모든 자리는 메모 자리와 **변경되지 않은 줄 둘 이상** 떨어져 있다(사이의 불변 줄 수를 적었다).

| 파일 | 이 토픽 자리 | 메모 자리 | 사이 불변 줄 |
|---|---|---|---|
| `packages/shared/src/protocol/commands.ts` | import: `import * as classChangeCommands`(:21) 바로 뒤 1줄. union: 끝 `classChangeCommandSchema,`(:749) 바로 뒤 주석 1 + 4줄 | import `renameRememberCommands`(:28) 뒤, union `itemRenameCommandSchema,`(:569) 뒤 | import :22~:28 7줄(내 줄은 :21과 :22 사이) / union 180줄 |
| `packages/shared/src/protocol/events.ts` | import: `import * as classChangeEvents`(:54) 바로 뒤 1줄. union: `classChangedEventSchema,`(:740) 바로 뒤 주석 1 + 2줄 | import `renameRememberEvents`(:59) 뒤, union `itemRememberObservedEventSchema,`(:640) 뒤 | import :55~:59 5줄 / union 100줄 |
| `packages/shared/src/protocol/index.ts` | 파일 끝 `} from './classChangeEvents.js'`(:388) 뒤 새 export 블록 3개(명령·이벤트·`playerTitle`) | `} from './renameRememberEvents.js'`(:260) 뒤 | 128줄 |
| `packages/shared/src/protocol/version.ts` | `PROTOCOL_VERSION` 1줄 + 이력 주석 | 같은 줄(번호 경합, D16) | — |
| `packages/shared/src/schema/character.ts` | `aliases: …`(:210) 바로 뒤 주석 2 + 필드 2줄(+ import 1줄) | 건드리지 않음 | — |
| `packages/server/src/ws/router.ts` | import: `createClassChangeHandler`(:7) 바로 뒤 1줄. 등록: `classChange` 블록(:267-271) 바로 뒤 `if (deps?.options !== undefined) { … }` 블록(주석 1 + 6줄). 필드 추가 없음 | import :53-54 뒤, 필드 :182 뒤, 등록 블록 :344-348 뒤 | import 45줄 / 등록 72줄 |
| `packages/server/src/ws/commandRegistryDeps.ts` | **건드리지 않음**(deps는 기존 `options`) | `renameRemember:`(:112) 뒤 | — |
| `packages/client/src/commandLine/interpretCommandLine.ts` | import: `interpretCoreVerbCommand`(:17) 바로 뒤 `import * as titleDescription …` 1줄. 분기: 말하기 분기(:159-160) 바로 뒤, `action` 분기(:161) **앞** 2줄 | import `renameRemember`(:38) 뒤, 원문 줄 분기 `chg_name`(:163) 바로 뒤 | import :18~:38 21줄 / 분기 :161~:163 3줄 |
| `packages/client/src/components/describeEvent.ts` | import: `describeClassChangeEvent`(:156) 바로 뒤 1줄. 분기: `classChangeText`(:247-248) 바로 뒤 2줄 | import `describeRenameRememberEvent`(:163) 뒤, 분기 `renameRememberText`(:263-264) 뒤 | import :157~:163 7줄 / 분기 :249~:264 16줄 |
| `packages/client/src/components/combatLogFilter.ts` | `'progress:classChanged': false,`(:130) 바로 뒤 주석 1 + 2행 | `'item:rememberObserved': false,`(:158) 뒤 | 28줄 |
| `packages/client/src/transport/errorLifetime.ts` | `'progress:classChanged': true,`(:48) 바로 뒤 주석 1 + 2행 | `'item:rememberObserved': false,`(:86) 뒤 | 38줄 |
| `packages/client/src/transport/errorLifetime.test.ts` | `CLEARING_TYPES` `'progress:classChanged',`(:38) 바로 뒤 2행 | `'item:remembered',`(:59) 근처·비해제 목록(:165) 근처 | 21줄 |
| `packages/client/src/components/combatLogFilter.test.ts` | `EXPECTED` `'progress:classChanged': false,`(:100) 바로 뒤 2행, `FIXTURES` `'progress:classChanged'`(:495) 바로 뒤 2행(`character:title` 객체는 여러 줄이라 최대 8줄) | `EXPECTED` :126 뒤, `FIXTURES` :570 뒤 | 26줄 / 75줄 |
| `packages/client/src/components/EventLog.tsx` | **건드리지 않음**(두 이벤트 모두 한 줄 문구) | `MULTILINE_EVENT_TYPES` `mail:letters` 뒤 | — |
| `packages/shared/src/protocol/infoEvents.ts`·`infoSheetEvents.ts` | `whoPlayerSchema`·`whoisResultSchema`·`healthResultSchema`·`infoSheetResultSchema`에 `title: playerTitleTextSchema.optional()` 각 1행, 건강 머리 주석 "(D6)" 문장 수정 | 건드리지 않음 | — |
| `packages/server/src/ws/handlers/infoWhoCommand.ts`·`infoSheetCommand.ts`·`infoLook.ts` | §3.5 표시 채우기 | 건드리지 않음 | — |
| `packages/client/src/components/describeWhoEvent.ts`·`describeStatusSheet.ts` | §3.7 칭호 열(import 1줄 + 수정 줄) | 건드리지 않음 | — |

**`chat-channel-stream-filter`(#62)와 겹치는 지점** — 그 토픽은 `App.tsx`·로그 필터를 바꾸고 새 전수 표 테스트 `packages/client/src/…/streamChannel.test.ts`의 `EXPECTED`(이벤트 타입마다 채널)를 만든다. 이 토픽은 `App.tsx`·`EventLog.tsx`를 건드리지 않는다. 겹칠 수 있는 파일은 `combatLogFilter.ts`·`combatLogFilter.test.ts`(분류표를 그 토픽이 고치는 경우)와 `describeEvent.ts`다. 두 토픽 중 **나중에 병합하는 쪽**이 develop을 병합한 뒤 상대 토픽의 전수 표에 자기 새 이벤트(`character:title`·`character:described`)마다 `'<type>': 'game'` 1행을 더한다. 메모 토픽의 새 이벤트도 같은 규칙이다.

**동결 파일(merge-base 대비 diff 0)**: `packages/server/src/repo/characterBackfill.ts`·`characterSchemas.ts`, `packages/server/src/world/markCharacterDirty.ts`·`liveCharacterEntry.ts`, `packages/server/src/ws/commandRegistryDeps.ts`·`liveWorldWiring.ts`·`liveWorldWiringBundle.ts`·`infoDeps.ts`, `packages/server/src/ws/handlers/options.ts`·`aliases.ts`·`infoCommand.ts`·`renameRemember.ts`·`classChange.ts`, `packages/server/src/info/**`, `packages/shared/src/protocol/chatText.ts`·`renameRemember*`·`classChange*`·`aliasCommands.ts`·`payloads.ts`, `packages/shared/src/naming/characterLabels.ts`·`legacyByteWidth.ts`, `packages/client/src/App.tsx`, `packages/client/src/components/EventLog.tsx`·`describeLookEvent.ts`·`legacyPad.ts`, `packages/client/src/commandLine/oracleVerbTable.ts`·`tokenizeCommandLine.ts`·`resolveVerb.ts`·`composer*.ts`·`useComposer.ts`·`interpretRenameRememberCommand.ts`, `packages/client/src/transport/wsClient.ts`, `data/world/**`, `docs/specs/save-policy.md`(D13).

**기존 테스트 파일 수정 예외** — 아래만 허용하고, 수정한 파일과 사유를 PR 본문에 적는다.
- 버전 숫자 단언: `version.test.ts`(:5-6), `index.test.ts`(:97 — :98 `COMMAND_ID_MAX`의 64는 프로토콜 번호가 아니라 고치지 않는다).
- 이벤트 타입 전수 표: `errorLifetime.test.ts` `CLEARING_TYPES`, `combatLogFilter.test.ts` `EXPECTED`·`FIXTURES` 두 표, (병합 순서에 따라) #62의 `streamChannel.test.ts` `EXPECTED`에 새 이벤트마다 `'<type>': 'game'` 1행.
- 그 밖의 기존 테스트는 고치지 않는다. 칭호·묘사 표시 단언은 새 테스트 파일에 둔다(§3.10). 기존 픽스처는 두 필드가 없으므로 결과가 그대로다.

**기존 파일 줄 수 상한**(B = merge-base 줄 수, 착수 때 다시 잰다. 아래 B는 develop 00aafe65 실측, 코드 상한 800):

| 파일 | B | 상한 |
|---|---|---|
| `packages/shared/src/protocol/commands.ts` | 755 | B + 6 |
| `packages/shared/src/protocol/events.ts` | 765 | B + 4 |
| `packages/shared/src/protocol/index.ts` | 388 | B + 24 |
| `packages/shared/src/protocol/version.ts` | 81 | B + 4 |
| `packages/shared/src/protocol/version.test.ts`·`index.test.ts` | 13·129 | B + 0(숫자 수정) |
| `packages/shared/src/protocol/infoEvents.ts` | 226 | B + 4 |
| `packages/shared/src/protocol/infoSheetEvents.ts` | 93 | B + 4 |
| `packages/shared/src/schema/character.ts` | 215 | B + 6 |
| `packages/server/src/ws/router.ts` | 538 | B + 8 |
| `packages/server/src/ws/handlers/infoWhoCommand.ts` | 91 | B + 4 |
| `packages/server/src/ws/handlers/infoSheetCommand.ts` | 184 | B + 4 |
| `packages/server/src/ws/handlers/infoLook.ts` | 314 | B + 2 |
| `packages/client/src/commandLine/interpretCommandLine.ts` | 167 | B + 3 |
| `packages/client/src/components/describeEvent.ts` | 730 | B + 3 |
| `packages/client/src/components/describeWhoEvent.ts` | 121 | B + 3 |
| `packages/client/src/components/describeStatusSheet.ts` | 126 | B + 3 |
| `packages/client/src/components/combatLogFilter.ts` | 193 | B + 3 |
| `packages/client/src/transport/errorLifetime.ts` | 276 | B + 3 |
| `packages/client/src/transport/errorLifetime.test.ts` | 243 | B + 2 |
| `packages/client/src/components/combatLogFilter.test.ts` | 645 | B + 10(`EXPECTED` 2행 + `FIXTURES` 최대 8줄) |
| `docs/specs/transport-protocol.md` | 942 | B + 10 |
| `docs/specs/command-line-verbs.md` | 190 | B + 3 |
| `docs/specs/persistence.md` | 실측 | B + 2 |
| `docs/specs/info-commands.md` | 401 | B + 4 |

800줄에 가까운 `commands.ts`(755)·`events.ts`(765)·`describeEvent.ts`(730)는 본문을 새 파일에 두고 등록 몇 줄만 더한다. 메모 토픽이 같은 파일에 비슷한 수(명령 1~2·이벤트 2~3)를 더해도 `commands.ts` ≈ 766, `events.ts` ≈ 774, `describeEvent.ts` ≈ 736으로 800 아래다. 새 파일은 테스트 파일 포함 모두 400줄 미만이다.

### 3.9 원본과의 알려진 차이

| 차이 | 원본 | 포트 |
|---|---|---|
| 저장 위치·시점 | 칭호는 줄임말 파일을 즉시 다시 쓰고, 묘사는 구조체 주기 저장 | 둘 다 캐릭터 문서 선택 필드, write-behind `markCharacterDirty` 1회 |
| 칭호 문자 | 검사 없음(제어문자 포함 그대로) | 입력란이 이름 금지 집합을 지우고 와이어가 다시 막는다. 저장 스키마는 막지 않고 송출 때 한 번 더 지운다. 색 코드·괄호는 막지 않는다 |
| 금지 문자만 남는 입력 | 그 문자열을 그대로 저장 | 칭호는 인자 없음(T1)처럼 지금 칭호를 보여 주고, 묘사는 지우기(D2)처럼 지운다 |
| 색 | 보는 사람이 색 설정이면 ANSI 색 | 색 설정이 이식되지 않아 늘 색 설정 꺼짐 결과(코드 제거)다. 저장은 코드 포함 원문 |
| 줄 넘김 | 78바이트 넘는 출력 줄을 `delimit`으로 접는다(`io.c:715`) | 웹 로그가 줄을 접는다 |
| 방 목록 묘사 | 묘사보기(PDSCRP) 켠 사람에게 점유자마다 묘사 줄 | 묘사보기 미이식 — 방 목록은 이름만(D9) |
| DM `*정보` | 칭호·묘사 표시 | DM 정보 명령 미이식 |
| 칭호 수명 | 소켓 번호(`ply_titles[fd]`)에 매여 접속 중일 때만 보인다 | 문서 필드라 같다(표시 자리가 모두 접속자 대상) |
| 이름 표기 | 확인 문구 `%s`는 이름 그대로 | 같다(`(*)` 표지 없음) |

**되돌림 절차** — 되돌린 빌드의 strict `characterSchema`는 모르는 키를 거부한다. 배포 **전에** 지운다.

```js
db.characters.updateMany(
  { $or: [{ title: { $exists: true } }, { description: { $exists: true } }] },
  { $unset: { title: '', description: '' } },
)
```

### 3.10 테스트 계획

**원본 줄 번호 대조 표**(`it.each`, 행 이름에 원본 줄을 넣는다 — 입력란·서버 핸들러·표시 각각에서 해당 행):

| 행 | 원본 | 입력·상태 | 기대 |
|---|---|---|---|
| T1 | alias.c:329-334 | `칭호`, 칭호 없음 / 있음 | `showTitle` → "당신은 <직업·레벨 칭호> <이름>입니다." / 35바이트 자른 칭호 |
| T2 | alias.c:335-337 | 동사 앞 78바이트 / 79바이트(한글 39자 + ASCII 1) | 송신 / 로컬 거부 "칭호가 너무 깁니다." |
| T3 | alias.c:339-342 | `  {빨무한 대전  칭호`(앞 공백 둘·끝 공백 하나) | `setTitle{title:'  {빨무한 대전 '}` 그대로, register 1·마킹 1 |
| T4 | alias.c:343-345 | 40바이트 칭호 설정 | "당신은 이제부터 <35바이트> <이름>입니다." |
| X1 | alias.c:359-363 | `칭호삭제`, 칭호 없음(키 부재·`''`) | `rule_rejected` "칭호가 설정되어 있지 않습니다.", register·마킹 0 |
| X2·X3 | alias.c:364-368 | `칭호삭제 아무거나`, 칭호 있음 | 저장 `title: ''`, "당신은 이제부터 <직업·레벨 칭호> <이름>입니다." |
| R1·R2 | player.c:954-961 | 운영자(11)·관리자(12)·범위 밖 직업 + 칭호 있음 / 없음 | 고른 칭호 / `levelTitle` |
| R3~R5 | alias.c:402-425 | 색 일곱 개 각각, `}`, `{x`, 끝의 `{`, `{{빨` | 코드 제거 / `{x` / `{` / `{` |
| R6 | alias.c:426-429 | `a`×36, `a`×34+`한`, `a`×33+`한`, `a`×35+`{`+`b`, `{`×40 (cut) | `a`×35 / `a`×34 / `a`×33+`한` / `a`×35+`{` / `{`×40 |
| P1 | command5.c:479-481 | 상세 누구에 칭호 있는 사람 | 행 끝 35바이트 칭호. 압축 누구는 칭호 없음 |
| P2~P4 | command5.c:534, command4.c:51·262 | 사용자검색·건강·정보 | 자르지 않은 칭호, 사용자검색 `%-20s` 채움 |
| D2 | command12.c:480-485 | `묘사`, 묘사 있음 | `setDescription{''}` → 저장 `''` → "당신은 서 있습니다." |
| D3 | command12.c:487-490 | `<26바이트> 묘사`(31) / `<27바이트> 묘사`(32) / `<28바이트> 묘`(31) | 송신 / 로컬 거부 "묘사가 너무 깁니다." / 송신 |
| D4·D5 | command12.c:492-496 | `웃으며 묘사` | 저장 `'웃으며 '` → "당신은 이제부터 웃으며 서 있습니다." |
| V1 | command2.c:189-192·250-253 | 남이 `봐 <이름>`, 자신 `봐 나` | `description: '웃으며 '` → "그는 웃으며 서 있습니다." |
| V2 | command4.c:106 | 건강 | " 당신은 웃으며 서 있습니다." |

**경계**: 칭호 바이트 폭 78·79, UTF-16 79자 ASCII(폭 79), 공백만·금지 문자만·금지 문자 + 공백(#378 경로) 칭호·묘사, 묘사 줄 폭 31·32, 접두 동사 `묘`·`칭`·`칭호삭`, `칭호삭제` 접두로 풀리는 `칭호삭`, 칭호가 색 코드만(`{빨}` → 빈 문자열 표시), 저장 문서에 금지 문자가 든 칭호(송출 정규화로 지워짐, 지운 뒤 공백뿐이면 키 없음).

**fast-check property**:
- shared `renderPlayerTitle`: 임의 문자열에 대해 ① cut 결과는 비 cut 결과의 접두다, ② 비 cut 결과에 `}`가 없고 `{`+색 글자 쌍이 없다(단 `{{빨` 같은 입력은 앞 `{`가 남는다 — 생성기에서 원본 판정 순서대로 기대값을 따로 계산해 비교), ③ cut 결과에서 남은 `{`를 뺀 바이트 폭 ≤ 35이고 코드 포인트를 반으로 자르지 않는다.
- shared 명령 스키마: `playerTitleTextSchema`를 통과한 값은 폭 ≤ 78·금지 문자 없음·`trim() !== ''`이고, 저장 스키마도 통과한다(와이어 ⊂ 저장).
- client `interpretTitleDescription`: 동사가 `칭호`·`칭호삭제`·`묘사`(접두 포함)로 풀리는 임의 줄(임의 유니코드·금지 문자·공백 섞음)에 대해 결과는 로컬 거부 또는 `clientCommandSchema`를 통과하는 명령이다 — 정상 입력란 줄이 `bad_payload`를 만들지 않는다(G5).
- server 핸들러: 임의 캐릭터·명령에 대해 `showTitle`·거부는 register·마킹 0회, 그 밖은 각각 1회이고 마킹 문서가 register 문서와 같으며, 바뀐 필드는 `title` 또는 `description` 하나뿐이다(나머지는 참조까지 같다).

**마킹 순서**(`titleDescription.markOrder.test.ts`, 실 `DirtyTracker`): register → `markCharacterDirty` 1회, 객체 마킹 0회.

**라우터**(`router.titleDescription.test.ts`): `options` 묶음이 있을 때만 네 타입이 등록되고 같은 핸들러를 쓴다.

**표시 채우기**(새 파일 `infoCommand.titleDescription.test.ts`): 누구 상세·압축·사용자검색·건강·정보·봐(자신·사람)에서 칭호·묘사가 있을 때 키·값, 없을 때 키 없음·`''`.

**실소켓 통합**(`titleDescriptionLiveWorld.integration.test.ts`, `mongoSocketHarness.testutil.ts`·`wsTestClient.testutil.ts` — 동결, `aliasLiveWorld.integration.test.ts` 선례): ① A가 `character:setTitle{'{빨무한}검객'}`·`character:setDescription{'웃으며'}` → 각각 결과 이벤트. ② 같은 방 B의 사용자검색 A → `title: '{빨무한}검객'`, B의 `봐 A` → `description: '웃으며 '`. ③ A의 건강 → 칭호·묘사. ④ A 연결을 닫고 저장 문서의 `title`·`description` 확인 → 재접속 → `character:showTitle` → `change:'current'`·같은 칭호. ⑤ `칭호삭제` → `cleared`, 다시 → `rule_rejected`. ⑥ `setDescription{''}` → 저장 `''`.

**스키마**(`character.titleDescription.test.ts`, `character.aliases.test.ts` 선례): 키 부재·`''`·상한 경계 통과, 폭 79 칭호·80 묘사 거부, 금지 문자가 든 값은 **통과**(#338 — 저장은 길이만), `schemaVersion` 8 문서 그대로 파싱.

**입력란·표시**: `interpretTitleDescriptionCommand.test.ts`(§3.6 표 전부), `describeTitleDescriptionEvent.test.ts`(다섯 문구 원문), `describeWhoEvent.title.test.ts`·`describeStatusSheet.title.test.ts`(새 파일 — 칭호 열, 칭호 없을 때 기존 출력과 같음), `titleDescriptionCommands.test.ts`·`titleDescriptionEvents.test.ts`(strict, 여분 키 거부, 상한), `playerTitle.test.ts`.

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| D1 범위·분할 | 칭호·칭호삭제·묘사와 칭호 표시 연결을 한 토픽으로 한다. 향상·메모는 다루지 않는다 | §1.3 — 표시 연결을 떼면 칭호가 원본 약속("누구에서 볼 수 있다")을 못 지키고 프로토콜 번호·공유 파일 삽입이 두 번 생긴다. 묘사는 같은 스키마 자리·핸들러·번호를 쓴다 |
| D2 저장 필드·스키마 | 캐릭터 문서 선택 필드 `title`·`description`(문자열, 키 부재·`''` = 없음, 지우기는 `''` 대입). `schemaVersion` 8 유지, backfill 없음 | 선택 필드 추가 선례 다섯 번(성격 플래그 D2·`upDmg`·`selfBuffs`·`trapPrepare`·`aliases` D14). 키 부재 문서가 그대로 파싱되고 `characterPatchSchema`는 파생이며 스냅샷은 원시값을 rest spread로 싣는다. flush가 `$set`만 써서 키 삭제로는 지울 수 없다(hidden D3). 칭호를 줄임말 배열에 섞지 않는다(command-aliases D16) |
| D3 저장 검증 | 길이만 — 칭호 바이트 폭 ≤ 78, 묘사 ≤ 79. 금지 문자·색 코드·공백 검사는 저장 스키마에 두지 않는다 | #338 — 금지 집합을 넓혀도 기존 문서 로드가 깨지지 않게. 상한은 원본 판정(T2)·필드 크기(`description[80]`) |
| D4 정규화 | 입력란이 `stripForbiddenNameChars`로 지우고, 와이어가 이름 금지 문자 없음·공백 아닌 글자 하나 이상을 다시 본다. 지운 뒤 공백뿐이면 칭호는 보기(T1), 묘사는 지우기(D2)로 보낸다. 서버는 이벤트를 만들 때 한 번 더 지운다 | 칭호는 누구 목록에서 이름 바로 뒤에 찍혀 사칭 경로가 되므로 본문 집합보다 좁은 이름 집합을 쓴다(명명 D5와 같다). 묘사도 같은 집합으로 규칙을 하나로 둔다. 공백만 남는 값을 와이어 앞에서 처리해 #378의 "정상 입력 `bad_payload`" 구멍을 처음부터 막는다. 송출 정규화는 #338 방향 |
| D5 칭호 길이 | 동사 앞 원문(앞·안쪽·끝 공백 포함)의 원본 바이트 폭 > 78이면 로컬 거부. 금지 문자를 지우기 **전** 폭으로 잰다 | 원본 `cut_command` 반환값이 그 길이다(T2). 원문 줄은 클라이언트에만 있다 |
| D6 묘사 길이·저장값 | 동사를 포함한 줄 전체 폭 > 31이면 로컬 거부. 와이어는 몸통(≤ 28, 끝 공백 없음)을 싣고 서버가 `' '`를 붙여 저장한다 | 원본 D3·D4. 끝 공백까지 원본 저장값이라 기존 표시 코드(`${description}서 있습니다.`)를 바꾸지 않는다. 동사 폭은 서버가 모르므로 와이어 상한은 닿을 수 있는 최대 몸통 28이다 |
| D7 판정 순서·문구 | 칭호: 인자 없음 → 길이 → 저장. 칭호삭제: 없음 거부 → 지움. 묘사: 공백 없음(지움) → 길이 → 저장. 문구는 원문 그대로 — "칭호가 너무 깁니다." "칭호가 설정되어 있지 않습니다." "묘사가 너무 깁니다." "당신은 서 있습니다." "당신은 이제부터 %s서 있습니다." "당신은 [이제부터 ]%s %s입니다." | 완료 기준이 원본 판정·문구다. 묘사 지우기가 길이 판정보다 먼저인 순서도 지킨다 |
| D8 색 코드·잘라내기 | 저장은 코드 포함 원문. 표시는 shared `renderPlayerTitle`이 색 설정 꺼짐 `ansi_title`대로 코드를 지우고, 누구 상세와 칭호·칭호(보기) 확인 문구만 35바이트에서 자른다. 알 수 없는 `{`는 남기고 세지 않는다 | 포트에 색 설정(PANSIC)이 없고 웹은 ANSI를 그리지 않는다(직업전환 "색 없음" 선례). 잘라내기 자리·`{` 셈은 원본 `title_cut_index` 사용처 그대로다. 저장이 원문이라 색을 나중에 그려도 데이터가 남는다 |
| D9 표시 연결 범위 | 칭호: 누구 상세·사용자검색·건강·정보. 묘사: 건강·봐(사람·자신). 방 목록 묘사(묘사보기 PDSCRP)·DM `*정보`는 제외 | 원본 표시 자리 전부 중 포트에 화면이 있는 곳이다(§1.1.3·§1.1.4). 묘사보기는 원본 기본값이 미설정이라 기본 상태에서 남의 묘사는 방 목록에 나오지 않고 `봐`로만 보인다. 설정 비트 이식·방 표시 묶음(`roomViewShape`) 변경까지 넣으면 방 이벤트 계약이 바뀌어 범위가 크다 — 후속(§5) |
| D10 표시 필드 모양 | 기존 네 결과 이벤트에 `title?`(고른 칭호 원문, 없으면 키 없음). 클라이언트가 `displayTitle(title, class, level, cut)`로 그린다. 묘사는 기존 `description` 필드에 서버가 값을 채운다(와이어 변경 없음) | 서버는 값만, 문구는 클라이언트(info-commands W7·D6). 키 부재 = 직업·레벨 칭호라 기존 픽스처·단언이 그대로 통과한다. 묘사 자리는 H-D6·L-D4가 미리 만들어 두었다 |
| D11 와이어 이름 | 명령 `character:showTitle`·`character:setTitle`·`character:clearTitle`·`character:setDescription`, 이벤트 `character:title`(`change` 판별)·`character:described`. 새 파일 `titleDescriptionCommands.ts`·`titleDescriptionEvents.ts` | 캐릭터 문서의 개인 설정이라 `character:setOption`·`clearOption`과 같은 네임스페이스·동사형이다. 세 확인 문구가 칭호·이름·직업·레벨 같은 값을 쓰므로 이벤트 하나에 `change`로 가른다. `commands.ts`·`events.ts`가 800줄 상한에 가깝다 |
| D12 관찰·상태 검사 | 방 관찰자 통지·실명·전투·은신 해제·대기·난수를 쓰지 않는다 | 원본에 없다(§1.1.1~§1.1.4) |
| D13 영속 | 라이브 `register` → `markCharacterDirty` 1회(보기·거부는 0회). 값이 같아도 확정한다. `save-policy.md`는 고치지 않는다 | 설정·줄임말과 같은 캐릭터 한 문서 경로다(command-aliases D14). 캐릭터 1회 마킹은 마킹 순서 표에 따로 행을 두지 않는다(직업전환 D9). 메모 토픽이 같은 표에 행을 더할 수 있어 건드리지 않는다 |
| D14 deps·등록 | 기존 `OptionsHandlerDeps`를 받는 `createTitleDescriptionHandler`를 `router.ts`의 직업전환 블록 바로 뒤에 `deps.options`가 있을 때 등록한다. 새 deps 필드·`commandRegistryDeps.ts` 변경 없음 | 필요한 seam(`liveRegistry`·`markCharacterDirty`)이 같다(줄임말 D20 선례). 공유 파일 변경을 줄인다 |
| D15 입력란 | `set_title`·`clear_title`·`description`을 원문 줄을 받는 분기 하나로 `interpretCommandLine`의 말하기 분기 뒤·`action` 분기 앞(:160과 :161 사이)에 둔다. `HANDLERS` 행은 더하지 않는다 | 원본이 `fullstr`을 읽는다(T2·D3 길이가 원문 기준). 메모의 원문 줄 분기(:163 뒤)와 불변 줄 셋(:161~:163) 간격이다 |
| D16 번호 | `PROTOCOL_VERSION` = merge-base develop + 1(지금 64 + 1). 병행 `offline-memo-notes`도 같은 수를 쓰므로 나중에 병합하는 쪽이 develop을 병합한 뒤 develop + 1로 다시 매긴다. 재번호 때 `transport-protocol.md` 상단 "직전 bump" 행은 맨 앞 단어만 "그 전 bump"로 바꾸고 새 직전 행을 그 위에 더한다(덮어쓰지 않는다). 숫자는 `version.ts`·`version.test.ts`·`index.test.ts`·`transport-protocol.md`에만 쓴다 | 명령·이벤트 variant 추가와 `strictObject` 결과 이벤트의 새 키로 구버전이 거부한다. 앞 토픽들과 같은 규칙이다 |
| D17 공유 파일 자리·줄 수 | §3.8 표. 800줄 근접 파일은 등록만, 본문은 새 파일 | 병행 토픽과 불변 줄 둘 이상 간격, 800줄 상한 |
| D18 기준 문서 | `docs/specs/growth-personal-commands.md`에 `## 칭호·묘사` 절을 `## 직업전환` 절 뒤·`## 후속 자리` 앞에 더하고, §후속 표의 갈래 D 행을 "이식됨 — §칭호·묘사"로 고친다. 3행 머리글("나머지 여섯 동사")과 도입 문단은 **고치지 않는다** — #380의 그 항목은 #346 마지막 토픽(향상)이 한 번에 정리한다. 함께 고치는 문서: `command-line-verbs.md`(:37 직업전환 행 뒤 세 행, :143 남는 표에서 세 handler 제거), `transport-protocol.md`(bump 행), `persistence.md`(`aliases` 행 뒤 두 필드 행), `info-commands.md`(H-D6·L-D4와 "묘사는 빈 문자열·칭호는 늘 직업·레벨 칭호" 문장), `command-aliases.md` D16(칭호가 별개 필드로 이식됨을 한 줄) | 이슈 하나에 기준 문서 하나(item-rename-stone-memory D15). 머리글은 메모 토픽도 손대지 않기로 했고, 두 토픽이 같은 줄을 고치면 충돌만 생긴다. `command-line-verbs.md:143`은 메모 토픽도 같은 줄을 고치므로 나중에 병합하는 쪽이 푼다 |
| D19 composer | 쓰지 않는다 | 세 명령 모두 한 줄 입력이다(원본 PREADI 없음) |
| D20 칭호 표시 직업 무관 | 고른 칭호는 운영자·관리자·범위 밖 직업에서도 `levelTitle`을 덮는다 | 원본 `title_ply` 판정 순서(R1) |

## 5. Non-goals

- 향상(갈래 C)·메모(갈래 E). 명명·기억·직업전환은 이식됨.
- 묘사보기(PDSCRP) 설정과 방 목록의 사람별 묘사 줄(D9) — 설정 표 이식과 `roomViewShape` 변경이 필요하다. 후속 자리에 적는다.
- 칭호 색 그리기와 색·밝은색 설정(PANSIC·PBRIGH)(D8).
- DM `*정보`의 칭호·묘사, 관리자가 남의 칭호·묘사를 고치는 기능.
- 원본 `alias/` 파일·플레이어 파일 가져오기(저장소에 칭호 데이터가 없다).
- `growth-personal-commands.md` 3행 머리글 정리(#380, 향상 토픽), #378의 명명 공백 이름 경로 수정(명명 코드는 동결).
- 이름 금지 집합 확대(#304).
- 행동 막대·메뉴 버튼, 칭호·묘사 편집 UI(#62).

## 6. Open Questions

없음. 작성 중 나온 질문은 결정으로 닫았다.

- 스키마 버전을 올리는가(첫 부분 §1.3 D①) → 올리지 않는다. 선택 필드 선례와 strict 파싱·패치·스냅샷 경로를 확인했다(D2).
- 색 코드를 그리는가 지우는가, 35바이트 절단은 어디서(D②) → 지우고, 원본 `title_cut_index` 자리(누구 상세·칭호 확인)에서만 자른다(D8).
- 길이(D③) → 칭호 78(동사 앞 원문), 묘사 31(줄 전체)·저장값 끝 공백 하나(D5·D6).
- 금지 문자 단계(D④) → 와이어·입력란, 저장은 길이만, 송출 때 한 번 더 지운다(D3·D4).
- 칭호 표시 와이어 변경 범위(D⑤) → 네 결과 이벤트의 선택 키, 표시 연결을 떼는 안보다 함께가 싸다(D1·D10).
- composer(D⑥) → 쓰지 않는다(D19).
- 묘사를 방 목록에도 싣는가 → 싣지 않는다. 원본 기본값에서도 보이지 않는다(D9).
- 공백만 남는 값 → 칭호는 보기, 묘사는 지우기(D4).
- growth 3행 머리글 → 이 토픽에서 고치지 않는다(D18).

## 7. Related Documents

- 원본: `legacy/muhan/src/alias.c:1-100`(`init_alias`·`close_alias`)·`:230-255`(`save_alias`)·`:322-447`(`set_title`·`clear_title`·`color_cmp`·`ansi_title`), `command12.c:463-498`(`description`), `player.c:947-962`(`title_ply`), `command5.c:422-487`(`who`)·`:503-537`(`whois`)·`:845-915`(설정 표 묘사보기), `command4.c:30-106`(`health`)·`:262`(`info`), `command2.c:162-253`(`look` 사람·자신), `room.c:634-675`(방 목록 PDSCRP), `command1.c:440-460·505-580·589-634·670-690`(`fullstr`·`parse`·`process_cmd`·`cut_command`), `io.c:715`(줄 접기), `mstruct.h:166`, `mtype.h:408`(PDSCRP), `global.c:350·371-372`, `legacy/muhan/help/help.84`
- 첫 부분 스펙: `git show b22bf353:docs/topics/item-rename-stone-memory/spec.md` §1.3(갈래 D 먼저 정할 점)
- [`docs/specs/growth-personal-commands.md`](../../docs/specs/growth-personal-commands.md) — 명명·기억·직업전환 절, §후속 자리
- [`docs/specs/info-commands.md`](../../docs/specs/info-commands.md) — 누구·사용자검색·봐·건강·정보, H-D6·L-D4·W7
- [`docs/specs/command-aliases.md`](../../docs/specs/command-aliases.md) — 선택 필드 저장·되돌림 절차·D14·D16·D20
- [`docs/specs/persistence.md`](../../docs/specs/persistence.md)·[`docs/specs/save-policy.md`](../../docs/specs/save-policy.md) — 캐릭터 필드 표, 스냅샷·`$set` 규칙
- [`docs/specs/character-flags.md`](../../docs/specs/character-flags.md) — 선택 필드 D2·D3
- [`docs/specs/transport-protocol.md`](../../docs/specs/transport-protocol.md)·[`docs/specs/command-line-verbs.md`](../../docs/specs/command-line-verbs.md)
- [`docs/specs/mail.md`](../../docs/specs/mail.md) §composer·[`docs/specs/smithy-forge.md`](../../docs/specs/smithy-forge.md) — composer를 쓰지 않는 근거 비교
- 이슈 #346, #304(이름 정규화), #338(저장·와이어 위생 분리), #378(명명 공백 이름), #380(직업전환 후속·머리글), #62(병행 `chat-channel-stream-filter`), 병행 토픽 `offline-memo-notes`
