# 줄임말(줄임말·줄) 연결 Spec

**Status**: Draft
**Date**: 2026-12-21
**Author**: mario
**Issue**: #206 (partial)

> **Scope**: 에픽 #206 "E14: 명령 어휘 이식"의 하위 항목 "줄임말 — 줄임말·줄"이다. 플레이어가 명령 묶음을 짧은 이름으로 정의·목록·삭제하고(`줄임말`·`줄`), 입력란에 그 이름을 동사로 치면 정의한 명령들이 `$*`·`$N` 인자 치환을 거쳐 `;` 순서대로 실행되게 한다. 원본처럼 캐릭터마다 저장하고, 치환은 클라이언트 입력 해석 단계에서 한다(D1·D2). 와이어에 명령 3개·이벤트 1개를 더하므로 프로토콜 버전을 병합 직전 develop+1로 올린다(D5). 원본이 같은 파일에 저장하는 칭호(`칭호`·`칭호삭제`), `!` 직전 명령 반복, 자유 모드 파서는 범위 밖이다(§5).

## 1. Overview

### 1.1 Background

**포트에는 줄임말이 없다.** 클라이언트 동사 표(`packages/client/src/commandLine/oracleVerbTable.ts:189-190`)에 `줄임말`·`줄` → `ply_aliases`가 있지만 해석 핸들러 표(`commandLine/interpretCommandLine.ts:30-81`의 `HANDLERS`)에 항목이 없어 `debug:echo`로 간다(passthrough — 입력 해석 진입점 머리 주석의 D5). 캐릭터 문서(`packages/shared/src/schema/character.ts`)에도 줄임말 필드가 없다. 기준 문서 `docs/specs/items-equipment.md:576`은 "`alias_cmd`·`!` 반복과 '이런 명령어는 없네요' 안내는 하지 않는다(#206)"고 이 토픽으로 넘겼다.

**명령 테이블** (`legacy/muhan/src/global.c`, EUC-KR — `iconv -f euc-kr -t utf-8 -c`):

| 동사 | 줄 | cmdno | 함수 |
|---|---|---|---|
| `줄임말`·`줄` | :367-368 | 82 | `ply_aliases` (`alias.c:153-228`) |
| (참고) `칭호`·`칭호삭제` | :371-372 | 84 | `set_title`·`clear_title` (`alias.c:322-370`) — 같은 저장 파일을 쓰지만 이 토픽 밖 |

**원본 자료 구조** (`alias.c:10-23`, `mextern.h:91-97`):

| 항목 | 줄 | 값 |
|---|---|---|
| 항목 형태 `Alias_Cmd` | alias.c:10-13 | `alias[16]`, `process[256]` |
| 최대 개수 `MAX_ALIAS` | alias.c:15 | 50 |
| 한 줄임말이 펼치는 명령 수 `MAX_ALIAS_BUF` | mextern.h:92 | 64 |
| 실행 대기열 `alias_buf[fd][64][256]`·`alias_buf_pos`·`alias_buf_num` | alias.c:21-23 | 접속(fd)별 |
| 명령 구조체 `cmd` | mstruct.h:87-92 | `fullstr[256]`, `str[COMMANDMAX=7][25]` |

#### 1.1.1 오라클 판정 표

**정의·목록·삭제** — `ply_aliases` (`alias.c:153-228`). `cmnd->str[0]`은 마지막 단어(동사), `str[1]`은 첫 인자, `num`은 동사 포함 문자열 항목 수다(`command1.c:505-580` parse — 숫자 조각은 직전 항목의 서수가 되어 `num`에 세지 않는다).

| 순서 | 줄 | 조건 | 결과 |
|---|---|---|---|
| 1 | :162-174 | `num == 1` (인자 없음) | 비었으면 "설정된 줄임말이 없습니다.", 아니면 "줄임말:\n" + 항목마다 `"  %-14s: %s\n"`(이름, 본문), 정의 순서 |
| 2 | :175-177 | `str[1]`이 `숫자`(EUC-KR 4바이트)로 시작하고 그 뒤가 있음 | 이름에서 `숫자`를 뗀다(k=4). 숫자 조각은 서수로 빠지므로 숫자 이름을 만드는 우회로다 |
| 3 | :178-193 | `num == 2` (인자 1개) | **삭제**: 이름이 같은 항목을 지우고 뒤 항목을 당긴다 → 즉시 파일 저장 → "줄임말이 삭제되었습니다." / 없으면 "그 이름으로 설정된 줄임말이 없습니다." |
| 4 | :196-199 | (정의) 이름이 `~!` | "그 코드로는 줄임말로 설정할 수 없습니다." (`~!`는 파일 구분자) |
| 5 | :200-203 | 이름 > 14바이트 | "줄임말의 길이가 너무 깁니다." |
| 6 | :204-209 | 같은 이름이 있음 | "그 줄임말은 이미 설정되어 있습니다." |
| 7 | :211-215 | `cut_command(fullstr)`(마지막 공백 위치) > 70 — 즉 "이름 본문" 바이트 길이 > 70 | "줄임말의 전체적 길이가 너무 깁니다." |
| 8 | :217-223 | — | 본문 = `fullstr`(소문자화 전 원문)의 첫 공백 뒤 ~ 마지막 공백 앞, 뒤 공백 제거 |
| 9 | :224-226, :138-141 | 50개가 차 있음 | `add_alias`가 "더이상 줄임말을 설정할 수 없습니다."를 내고 실패. 그래도 `save_alias`는 부른다(내용 변화 없음) |
| 10 | :224-226 | 그 밖 | 끝에 붙인다 → "줄임말이 설정되었습니다." → 즉시 파일 저장 |

- 이름은 parse를 거친 `str[1]`이라 ASCII 소문자이고 20바이트에서 잘린 값이다(`command1.c:461` lowercize, :558·:565 `strncpy(..., 20)`). 본문은 `fullstr` 원문이라 대소문자·숫자·`#`·단어 수를 보존한다.
- 첫 단어가 숫자면 동사의 서수가 되어 `str[1]`이 둘째 단어가 된다. 이때 이름은 둘째 단어인데 본문(첫 공백 뒤)에는 그 이름이 섞인다. 본문이 숫자 하나뿐이면(`ㄱ 2 줄`) `num == 2`라 삭제로 간다. 모두 parse 규칙의 부산물이다.
- 판정에 은신 해제·전투·침묵 같은 상태 게이트가 없다. 도력·시간 비용도 없다.

**저장** — 캐릭터 파일과 **별도 파일** `PLAYERPATH/alias/<이름>` (`alias.c:30-83` 읽기, `:230-257` 쓰기).

| 항목 | 줄 | 내용 |
|---|---|---|
| 형식 | :243-254 | 이름 줄, 본문 줄을 번갈아 쓰고 `~!`, 칭호 한 줄(있으면), `~!` |
| 읽기 시점 | command1.c:182(기존 캐릭터), :393(새 캐릭터) | 로그인 때 `init_alias`, 최대 50개까지 읽는다 |
| 쓰기 시점 | alias.c:186·226 | 정의·삭제마다 즉시 전체를 다시 쓴다(칭호 변경도 같은 파일, :342·:367) |
| 해제 | io.c:832 | 접속 종료 때 `close_alias`가 메모리만 비운다 |
| 자살 | command5.c:710-713 | 파일을 `suic/<이름>.alias`로 옮긴다 — 같은 이름 새 캐릭터는 빈 목록으로 시작 |

**치환 위치** — 입력 줄 처리 `command()` (`command1.c:415-494`).

| 순서 | 줄 | 동작 |
|---|---|---|
| 1 | :447-453 | `!` 직전 명령 반복을 먼저 펼친다 |
| 2 | :460-462 | `fullstr`에 원문 복사 → lowercize → parse |
| 3 | :469 | `alias_cmd`가 **명령표 해석(`process_cmd`)보다 먼저** `str[0]`(동사)을 줄임말 이름과 완전 일치로 비교한다. 일치하면 펼쳐서 대기열에 넣고 `process_cmd`를 부르지 않는다. 없으면(4000) `process_cmd` |

`alias_cmd`(`alias.c:97-131`)는 첫 일치 항목 하나만 쓴다. 말하기 줄(끝이 공백·`.`·`!`·`?`)은 parse가 `str[0]`을 "말"로 두므로(`command1.c:516-519`) 이름이 "말"인 줄임말이 모든 말하기를 가로챈다. 줄임말 이름은 `줄`·`줄임말`을 포함한 내장 동사를 가린다.

**인자 치환** — `command_separate` (`alias.c:269-320`).

| 토큰 | 줄 | 값 |
|---|---|---|
| 인자 머리 | :279 | 호출 줄 `fullstr`(원문)을 마지막 공백에서 자른 앞부분. 공백이 없으면 빈 문자열(`cut_command`, command1.c:670-685) |
| `$*` | :298-302 | 인자 머리 전체 |
| `$1`…`$16` | :282-290, :303-311 | 인자 머리를 공백으로 나눈 N번째 단어. 단어가 모자라면 빈 문자열 |
| `$0`·`$17` 이상 | :309 | 버린다(`$`와 숫자 모두) |
| `$` 뒤가 숫자·`*`가 아님 | :303-309 | `$`만 버리고 뒤 글자는 남긴다 |
| 그 밖 글자 | :313-316 | 그대로 |
| 상한 | :295, :299 | 결과 255바이트에서 멈춘다 |

**분할·실행** — `alias_cmd`(`alias.c:110-125`)와 `handle_commands`(`io.c:754-781`).

| 항목 | 줄 | 동작 |
|---|---|---|
| 분할 | alias.c:112-123 | 치환 결과를 `;`로 나눠 최대 64개 저장. 빈 조각(`a;;b`)도 한 칸을 차지하고, 끝의 `;` 뒤는 버린다 |
| 실행 시점 | io.c:771-781 | 메인 루프 한 바퀴에 한 개씩, 입력 상태가 `command`일 때만. 줄바꿈을 찍고 `parse` → **`process_cmd` 직접 호출** |
| 재귀 방지 | io.c:777-778 | 펼친 줄은 `alias_cmd`를 거치지 않는다 — 줄임말 안의 줄임말은 펼쳐지지 않는다 |
| 입력 보류 | io.c:780 | 대기열이 남아 있으면 그 바퀴는 사용자 입력을 읽지 않는다(`continue`) — 사용자가 친 줄은 대기열 뒤로 밀린다 |
| 소문자화 | io.c:775-776 | 펼친 줄은 lowercize하지 않는다(ASCII 대문자 동사는 명령표에 맞지 않는다) |
| 직전 명령 | — | 펼친 줄은 `lastcommand`에 기록하지 않는다 |
| 루프 주기 | io.c:199-207, :229-230 | `select` 대기 75ms — 한가할 때 초당 약 13줄 |

빈 조각은 `parse("")`가 `num = 0`이라 아무것도 하지 않고 한 바퀴만 쓴다. 공백만 있거나 끝이 공백인 조각은 말하기가 된다(`북 ;남`의 첫 조각 `북 `).

#### 1.1.2 포트 현황

| 영역 | 위치 | 상태 |
|---|---|---|
| 입력 해석 진입점 | `client/src/commandLine/interpretCommandLine.ts` (106줄) | `line → CommandLineInterpretation` 순수 함수. `!` 줄·말하기·핸들러 없는 동사는 passthrough. 채팅 동사는 동사 앞 원문(`chatHeadOf`)을 넘긴다(chat-channels-and-tell D20) |
| 토크나이저 | `client/src/commandLine/tokenizeCommandLine.ts` | 원본 lowercize·parse 이식, SOV(마지막 단어가 동사), 숫자 조각은 직전 항목의 서수, `#`도 구분자 |
| 동사 해석 | `client/src/commandLine/resolveVerb.ts` | 표 순서 정확 일치 → 첫 접두 일치 |
| 제출 경로 | `client/src/App.tsx:87-102` `submitCommandLine` | 해석 결과대로 `client.send`·`rejectLocally`·`sendEcho` 즉시 호출. 대기열·간격 없음 |
| 서버 입력 | `server/src/ws/router.ts` | 구조화 명령만 받는다. 텍스트 줄을 해석하는 코드가 서버에 없다(`debug:echo`는 반향뿐) |
| 영속 | `shared/src/schema/character.ts` (211줄) | 줄임말 필드 없음. 선택 필드는 backfill·`schemaVersion` 없이 더한다(hidden D2, selfBuffs 선례) |
| 스냅샷 복사 | `server/src/world/markCharacterDirty.ts` (260줄) | 가변 컨테이너를 필드별로 복사. `markCharacterDirty.test.ts:587`이 스키마 키 전체 목록을 고정한다 |
| 설정 핸들러 선례 | `server/src/ws/handlers/options.ts` | 라이브 `register` → `markCharacterDirty` 1회(#198 D6). deps `OptionsHandlerDeps{liveRegistry, markCharacterDirty}` |
| 원본 저장 파일 | `legacy/muhan/player/` | `family`·`marriage`·`README`뿐, `alias/` 없음. 포트는 플레이어 세이브를 가져오지 않는다 |
| 인바운드 유량 | `docs/specs/ws-rate-limit.md` | 연결당 버스트 20·초당 10 리필(env 조정 가능). 초과 프레임은 폐기 |

### 1.2 Purpose

원본 사용자가 가장 많이 쓰던 편의 기능을 원본 판정·문구·상한대로 옮긴다. 텍스트 해석이 클라이언트에 있는 포트 구조에 맞게 치환은 클라이언트가 하고, 정의는 서버의 캐릭터 문서에 저장해 기기와 재접속을 넘어 유지한다. 펼친 명령은 사용자가 직접 친 줄과 똑같이 입력 해석·서버 검증을 거치므로 줄임말이 권한을 늘리지 않는다.

### 1.3 결합 근거와 분할 (Mergeable Unit Check)

목표는 저장(G1)·정의 명령(G2)·치환 실행(G3) 세 개다. 저장 없이 정의만 있으면 접속을 끊을 때 사라지고, 치환 없이 정의만 있으면 쓸모가 없으며, 정의 없이 치환만 있으면 표가 늘 비어 검증할 수 없다. 세 목표가 의존 사슬이라 한 PR로 둔다. 와이어 추가는 명령 3개·이벤트 1개, 새 파일 중심이며 범위는 작다.

| 기준 | 판정 |
|---|---|
| 독립 배포 | 이 PR만으로 동작한다. 기존 명령 해석은 줄임말 표가 비면 바뀌지 않는다 |
| 독립 되돌림 | 되돌리면 `줄`이 다시 passthrough가 된다. 저장된 `aliases` 필드는 선택 필드라 남아도 읽기에 해가 없다(strictObject라 되돌린 스키마는 그 키를 거부한다 — OQ6) |
| 다른 PR 비의존 | 병행 토픽 social-actions-and-world-notices와 파일이 겹친다(§3.9). 착수 조건 D17 |

## 2. Goals

- **G1 저장**: 캐릭터 문서에 순서 있는 줄임말 목록 `aliases`(최대 50개, `{name, body}`)를 선택 필드로 두고, 정의·삭제를 라이브 `register` → `markCharacterDirty`로 확정한다. 재접속·재시작 뒤에도 남는다.
- **G2 정의·목록·삭제**: `줄`·`줄임말` 입력을 원본 갈래(인자 0개 목록, 1개 삭제, 2개 이상 정의)와 판정 순서·문구·상한(이름 14바이트, "이름 본문" 70바이트, 50개)으로 처리한다. `숫자` 접두를 지원한다.
- **G3 치환 실행**: 입력란 줄의 동사가 줄임말 이름과 완전 일치하면 본문을 `$*`·`$1`…`$16`로 치환하고 `;`로 나눠(최대 64개, 255바이트) 한 줄씩 기존 입력 해석에 넘긴다. 펼친 줄은 다시 펼치지 않고, 사용자가 친 줄은 대기열 뒤에서 기다린다.

## 3. Architecture

### 3.1 구성 요소

| 패키지 | 파일 | 역할 |
|---|---|---|
| shared | 새 `protocol/aliasCommands.ts` | `alias:list`·`alias:define`·`alias:delete` 스키마, 상한 상수 `ALIAS_MAX_COUNT=50`·`ALIAS_NAME_MAX_BYTES=14`·`ALIAS_LINE_MAX_BYTES=70`·`ALIAS_EXPANDED_MAX_BYTES=255`·`ALIAS_SEGMENT_MAX=64` |
| shared | 새 `protocol/aliasEvents.ts` | `alias:table` 이벤트 스키마 |
| shared | 새 `naming/legacyByteWidth.ts` | 원본 바이트 폭(ASCII 1, 그 밖 2) — 상한 판정의 단일 출처(D7) |
| shared | `schema/character.ts` | `aliases` 선택 필드 |
| server | 새 `ws/handlers/aliases.ts` | 세 명령 핸들러(목록·정의·삭제 판정, 확정) |
| server | `ws/router.ts` | 기존 `deps.options` 블록에 세 명령 등록(D20) |
| server | `world/markCharacterDirty.ts` | `aliases` 배열·엔트리 복사 |
| client | 새 `commandLine/interpretAliasCommand.ts` | `줄`·`줄임말` 해석 — 갈래·이름·본문 추출, 로컬 거부(D6·D8) |
| client | 새 `commandLine/expandAlias.ts` | 순수 치환: 이름 일치 → `$` 치환 → 255바이트 → `;` 분할(D9·D10) |
| client | 새 `commandLine/commandQueue.ts` | 순수 대기열 상태(펼친 줄·사용자 줄, 다음 실행 시각)(D12) |
| client | 새 `transport/aliasState.ts` | `alias:table` → 줄임말 표 갱신 리듀서 |
| client | 새 `components/describeAliasEvent.ts` | 목록·설정·삭제 문구 |
| client | `interpretCommandLine.ts`·`App.tsx`·`wsClient.ts`·`EventLog.tsx`·`describeEvent.ts`·`errorLifetime.ts`·`combatLogFilter.ts` | 연결·표시·망라 표 행 |

### 3.2 와이어 계약 (프로토콜 develop+1 예정)

| 방향 | 타입 | 페이로드 | 비고 |
|---|---|---|---|
| C→S | `alias:list` | `{ purpose: 'show' \| 'sync', id? }` | `show`는 `줄` 무인자, `sync`는 진입·재개 직후 클라이언트가 보내는 표 동기화(D3) |
| C→S | `alias:define` | `{ name, body, id? }` | `name`: 1~14바이트, 공백·`#` 없음, `~!` 아님, 이름 금지 문자 없음. `body`: 1~256자, 본문 금지 문자 없음(D18). 70바이트 판정은 핸들러(D6) |
| C→S | `alias:delete` | `{ name, id? }` | `name`: 1~64자, 이름 금지 문자 없음 |
| S→C | `alias:table` | `{ reason: 'sync' \| 'list' \| 'set' \| 'deleted', entries: {name, body}[] (≤50) }` | 표 전체를 늘 싣는다. 상태 이벤트라 correlationId 없음 |
| S→C | `error{code:'rule_rejected', message}` | 원문 문구 | 중복·70바이트 초과·50개 초과·삭제 대상 없음(D4) |

상한·금지 문자 위반은 스키마 단계 `bad_payload`다. 정상 클라이언트는 로컬 거부로 이런 프레임을 보내지 않는다.

### 3.3 정의·목록·삭제 흐름

클라이언트 `interpretCommandLine`이 동사 해석 결과가 `ply_aliases`면 `interpretAliasCommand(parsed, line)`로 보낸다(채팅 갈래처럼 원문이 필요하다).

1. 인자 수 = `parsed.args.length`. 0 → `alias:list{purpose:'show'}`.
2. 이름 = `args[0].word`(토크나이저 소문자). `숫자`로 시작하고 더 길면 `숫자`를 뗀다.
3. 인자 1개 → `alias:delete{name}`.
4. 2개 이상(정의): 이름이 `~!`면 로컬 거부 "그 코드로는 줄임말로 설정할 수 없습니다." → 이름 폭 > 14면 로컬 거부 "줄임말의 길이가 너무 깁니다." → 본문 = 원문 줄(앞뒤 공백 제거)의 마지막 공백 앞부분에서 첫 공백 뒤(앞뒤 공백 제거). 본문이 256자를 넘으면 로컬 거부 "줄임말의 전체적 길이가 너무 깁니다." → `alias:define{name, body}`.

서버 `ws/handlers/aliases.ts`(라이브 미등록이면 `error{internal}`, options 선례):

- `alias:list` → `alias:table{reason: purpose==='sync' ? 'sync' : 'list', entries}`.
- `alias:define` → 같은 이름 있음: "그 줄임말은 이미 설정되어 있습니다." → `폭(name) + 1 + 폭(body) > 70`: "줄임말의 전체적 길이가 너무 깁니다." → 50개: "더이상 줄임말을 설정할 수 없습니다." → 끝에 붙여 확정 → `alias:table{reason:'set'}`.
- `alias:delete` → 없음: "그 이름으로 설정된 줄임말이 없습니다." → 지우고 확정(순서 유지) → `alias:table{reason:'deleted'}`.

표시(`describeAliasEvent`): `list`는 비었으면 "설정된 줄임말이 없습니다.", 아니면 "줄임말:" 다음 줄부터 항목마다 `"  " + padLegacy(name, 14) + ": " + body`(여러 줄, `EventLog`의 `MULTILINE_EVENT_TYPES`에 추가). `set` → "줄임말이 설정되었습니다.", `deleted` → "줄임말이 삭제되었습니다.", `sync` → 로그 줄 없음(null).

SOV 예시: `줄` 목록, `공 $1 때려 줄` → 이름 `공`, 본문 `$1 때려`, `공 줄` → `공` 삭제, `숫자1 북;북 줄` → 이름 `1`, `ㅈ $* 잡담 줄` → 이름 `ㅈ`, 본문 `$* 잡담`.

### 3.4 치환·실행 흐름

```
CommandInput 제출 → commandQueue.enqueueTyped(line)
   └ 대기열 처리(한 번에 한 줄)
       ├ 사용자 줄: line이 '!'로 시작하지 않으면 expandAlias(aliases, line)
       │     ├ 일치 → 펼친 조각들을 대기열 맨 앞에 넣는다(사용자 줄은 소비)
       │     └ 불일치 → interpretCommandLine(line)
       └ 펼친 조각: expandAlias를 건너뛰고 interpretCommandLine(segment)
             └ command → client.send / reject → rejectLocally / passthrough → sendEcho(segment)
```

`expandAlias(table, line)`(순수):

1. `tokenizeCommandLine(line).verb`(소문자, 말하기면 `말`)과 이름이 완전 일치하는 첫 항목을 찾는다. 없으면 null.
2. 인자 머리 = `line`을 마지막 `' '`에서 자른 앞부분(공백이 없으면 `''`), 앞뒤 공백 제거. 단어 = 인자 머리를 `' '`로 나눈 비지 않은 조각.
3. 본문을 왼쪽부터 읽는다: `$*` → 인자 머리, `$` + 숫자열 → 1~16이면 그 단어(없으면 `''`), 그 밖 숫자면 `$`·숫자 모두 버림, `$` 뒤가 숫자·`*`가 아니면 `$`만 버림, 그 밖 글자는 그대로.
4. 결과를 원본 바이트 폭 255 이하가 되도록 글자 경계에서 자른다.
5. `;`로 나눈다. 앞에서 64개까지만 남기고, 빈 문자열 조각은 뺀다. 조각의 공백은 다듬지 않는다(끝 공백 조각은 말하기 — 원본과 같다).

예: `ㅈ` = `$* 잡담`일 때 `Hello World ㅈ` → `Hello World 잡담` → 채팅 갈래가 원문 머리 `Hello World`로 `chat:global{channel:'broadcast'}`를 만든다. `공` = `$1 때려`일 때 `고블린 공` → `고블린 때려`.

대기열(`commandQueue.ts` 순수 상태 + `App.tsx`의 타이머): 대기열이 비어 있을 때 들어온 사용자 줄은 즉시 처리한다. 펼친 조각은 첫 조각을 즉시, 다음 조각부터 100ms 간격으로 처리한다(D12). 대기열이 남아 있는 동안 친 사용자 줄은 뒤에 붙어 차례가 오면 줄임말 검사부터 받는다. 연결 상태가 `ready`가 아니게 되거나 세션 단계가 `entered`·`resumed`를 벗어나면 대기열을 비운다. 행동 막대·방 패널 버튼·말하기 입력란은 대기열을 거치지 않는다.

### 3.5 감정표현·채팅 원문 전달과의 순서

줄임말 검사는 입력 해석보다 **앞**이다(원본 `alias_cmd` → `process_cmd`). 순서는 다음과 같다.

1. 사용자 줄의 동사가 줄임말 이름이면 펼친다 — 감정표현 동사(`웃어` 등)·채팅 동사(`잡담` 등)·`줄` 자체라도 줄임말이 이긴다.
2. 펼친 조각 하나하나를 **원문 줄**로 `interpretCommandLine`에 넘긴다. 따라서 조각 안의 채팅 동사는 chat-channels-and-tell D20대로 조각의 동사 앞 원문(`chatHeadOf(segment)`)을 본문으로 쓰고, 감정표현 동사는 social-actions-and-world-notices의 `action` 갈래(`interpretSocialAction(entry, parsed, chatHeadOf(segment))`)가 조각을 해석한다.
3. 치환 값(`$*`·`$N`)은 호출 줄의 원문에서 오므로 대소문자·숫자·기호가 살아 있다. 원본도 `fullstr`(원문)에서 읽는다.

### 3.6 진입 동기화

`WsClient`가 `session:entered`·`session:resumed`를 받으면 `alias:list{purpose:'sync'}`를 한 번 보낸다. `alias:table`을 받을 때마다 스냅샷의 `aliases`를 그 `entries`로 통째로 바꾼다(`aliasState.ts`). 진입 시 `aliases`는 빈 배열로 초기화한다 — 다른 캐릭터의 표가 남지 않는다. 동기화 응답 전 짧은 구간에 친 줄은 펼쳐지지 않는다(받아들인다). 서버 진입 뷰(`liveWorldEntry.ts`)와 세션 FSM은 바꾸지 않는다(D3).

### 3.7 저장 영향

- `characterSchema.aliases = z.array(z.strictObject({ name, body })).max(50).optional()`. 키 부재 = 빈 목록. 모두 지우면 `[]`를 대입한다($set만 쓰는 flush, hidden D3 선례).
- backfill·`schemaVersion` 변경 없음. 기존 문서는 그대로 읽힌다.
- `snapshotCharacter`가 값이 있으면 배열과 각 엔트리를 새 참조로 복사한다(`aliases.map(e => ({ ...e }))`). 핸들러는 늘 새 배열로 바꾸지만 복사 계약은 쓰기 방식과 무관하게 지킨다(dailyUses 선례).
- 확정은 options 선례대로 라이브 `register` → `markCharacterDirty` 1회(write-behind). 원본은 정의·삭제마다 파일을 즉시 썼지만 포트의 모든 문서 쓰기 정책을 따른다(D14).
- 원본 별도 파일(`alias/<이름>`)을 옮겨 올 데이터가 저장소에 없고 포트는 플레이어 세이브를 가져오지 않으므로 마이그레이션은 없다(OQ5).
- 캐릭터 soft-delete는 문서째 남지만 같은 이름 새 캐릭터는 새 문서라 빈 목록으로 시작한다(원본 자살 이동과 같은 결과).

### 3.8 바꾸지 않는 것

`oracleVerbTable.ts`(동사 표는 이미 `ply_aliases`를 가진다), `tokenizeCommandLine.ts`, `resolveVerb.ts`, 서버 진입 뷰·세션 FSM·`liveWorldWiring.ts`(deps는 기존 `options` 재사용), 인바운드 유량 제한, 칭호.

### 3.9 파일 상한·병행 토픽

**줄 수 계획** (develop `4b4318f7` 기준 `wc -l`, 상한 800):

| 파일 | 현재 | 변경 | 예상 |
|---|---|---|---|
| `shared/src/protocol/commands.ts` | 675 | import 1 + 주석 1 + union 3 | 680 |
| `shared/src/protocol/events.ts` | 697 | import 1 + 주석 1 + union 1 | 700 |
| `shared/src/protocol/index.ts` | 178 | export 블록 2개 | ~190 |
| `shared/src/schema/character.ts` | 211 | 필드 + 주석 | ~216 |
| `server/src/ws/router.ts` | 438 | import 1 + options 블록 3 | ~442 |
| `server/src/world/markCharacterDirty.ts` | 260 | 복사 2 + 머리 주석 2 | ~264 |
| `client/src/commandLine/interpretCommandLine.ts` | 106 | import 1 + 갈래 1 | ~108 |
| `client/src/App.tsx` | 244 | 대기열 연결(타이머 effect) | ~265 |
| `client/src/transport/wsClient.ts` | 608 | `aliases` 스냅샷 필드·sync 송신·리듀서 위임 | ~625 |
| `client/src/components/describeEvent.ts` | 692 | import 1 + 위임 2 | 695 |
| `client/src/components/EventLog.tsx` | 97 | `MULTILINE_EVENT_TYPES` 1 | 98 |
| `client/src/transport/errorLifetime.ts` | 219 | 행 1 | 220 |
| `client/src/components/combatLogFilter.ts` | 140 | 행 1 | 141 |
| `docs/specs/transport-protocol.md` | 890 | 버전 줄·bump 문단·이력·링크 | ~898 |

`describeEvent.ts`(692)·`events.ts`(697)·`commands.ts`(675)·`plugin.ts`(747, 무변경)는 상한 근접이다. 새 로직은 모두 새 파일(각 400줄 미만)에 두고 기존 파일에는 등록·위임만 남긴다.

**병행 토픽 social-actions-and-world-notices와의 겹침** (worktree `muhan.worktrees/social-actions-and-world-notices`, 계획 `docs/topics/social-actions-and-world-notices/implementation-plan.md`, Story 2까지 완료, `PROTOCOL_VERSION` 49 예정):

| 파일 | 소셜 토픽 | 이 토픽 | 충돌 |
|---|---|---|---|
| `protocol/commands.ts` | 채팅 블록의 `chatEmoteCommandSchema` import·union 줄을 `chatActionCommandSchema`로 교체(줄 수 불변) | 계정 블록(`:657`) 뒤에 줄임말 블록, import 한 줄 | 다른 hunk |
| `protocol/events.ts` | 채팅 블록 끝에 `chatActedEventSchema`·`chatNoticeEventSchema` | 계정 이벤트 블록(`:517`) 뒤 | 다른 hunk |
| `protocol/index.ts` | 채팅 export 블록 교체, `socialActions.js` 블록 추가 | 계정 export 뒤 블록 | 인접 가능, 텍스트 병합 |
| `version.ts`·`version.test.ts`·`index.test.ts`·`transport-protocol.md` | 49로 bump | develop+1로 bump | **반드시 충돌** — D5 재번호 |
| `ws/router.ts` | `chat:emote` 줄 삭제, import, `deps.cast` 블록에 `chat:action` | import, `deps.options` 블록에 3줄 | 다른 블록 |
| `commandLine/interpretCommandLine.ts` | `resolveVerb` → `resolveVerbEntry`, `isChatHandler` 앞 `action` 갈래, import 2 | import 1, 채팅 갈래 근처 `ply_aliases` 갈래 1 | **같은 함수 본문 인접** — D17 |
| `transport/errorLifetime.ts`·`components/combatLogFilter.ts` | `chat:*` 행 근처 2행 | `character:options` 행 근처 1행 | 다른 hunk |
| `docs/glossary.md` | 감정표현·전 서버 공지 항목 | 줄임말 항목 | 인접 가능 |
| `components/describeEvent.ts`·`oracleVerbTable.ts` | 동결(diff 0) | `describeEvent.ts` 위임 2줄 / 동사 표 무변경 | 소셜 병합 뒤면 무관 |
| `App.tsx`·`wsClient.ts`·`EventLog.tsx`·`character.ts`·`markCharacterDirty.ts` | 무변경 | 변경 | 없음 |

### 3.10 테스트 전략

- **shared**: 새 `aliasCommands.test.ts`·`aliasEvents.test.ts` — 이름 14바이트 경계(한글 7자 통과·8자 거부, ASCII 14·15), `~!`·공백·`#`·금지 문자 거부, 본문 256자 경계, `entries` 51개 거부, 모르는 키 거부. `legacyByteWidth.test.ts`. `character.test.ts`는 기존 단언을 바꾸지 않고 새 파일에서 `aliases` 부재·빈 배열·50개·51개 거부를 본다.
- **client 순수**: `expandAlias.test.ts` — 표 대응(`$*`, `$1`·`$16`·`$17`·`$0`, 단어 부족, `$a` → `a`, 끝 `$` 버림, 255바이트 절단, `;` 분할·64개 상한·빈 조각 제외·끝 공백 조각 유지, 말하기 줄의 `말` 이름 일치, 대문자 동사 소문자 일치). `expandAlias.property.test.ts`(fast-check) — 조각 수 ≤ 64, 조각 폭 합 ≤ 255, 표가 비면 늘 null. `interpretAliasCommand.test.ts`(`interpretCommandLine` 경유, SOV) — `줄`·`줄임말`·접두 `줄임`, 삭제·정의 갈래, `숫자1` 접두, `1 북 줄`이 `북` 삭제, `ㄱ 2 줄`이 삭제, 로컬 거부 순서(`~!` → 14바이트), 본문 원문 보존(`Kim 2 #x 때려`). `commandQueue.test.ts`(가짜 시계) — 첫 조각 즉시·이후 100ms, 사용자 줄이 대기열 뒤에서 줄임말 검사, 펼친 줄 재귀 없음, 비우기 조건.
- **client 연결**: `wsClient.aliases.test.ts` — `session:entered`·`resumed`에서 `alias:list{purpose:'sync'}` 1회, `alias:table`로 표 교체, 진입 시 초기화. `describeAliasEvent.test.ts` — 목록 정렬 폭(`padLegacy`), 빈 목록, `sync`는 null. 망라 표 `errorLifetime.ts`·`combatLogFilter.ts`는 컴파일러가 행을 강제한다(행 추가는 같은 커밋).
- **server**: `aliases.test.ts` — 판정 순서(중복 → 70바이트 → 50개), 순서 유지 삭제, 거부 시 확정 없음, 성공 시 `register` → `markCharacterDirty` 1회, 라이브 미등록 `internal`. `router.aliases.test.ts` — `deps.options` 유무에 따른 등록. `markCharacterDirty.test.ts:587`의 `EXPECTED_KEYS`에 `aliases`를 더한다(허용 목록 변경, 사유: 새 스키마 키). 별칭 없음 복사 테스트는 새 파일.
- **통합**: 실소켓 라이브 월드 테스트 1개 — 정의 → `alias:table{set}` → 저장 flush → 재로그인 → sync 응답에 같은 표.
- 기존 테스트 파일은 `markCharacterDirty.test.ts`(키 목록)와 망라 표 타입 때문에 바뀌어야 하는 파일만 바꾸고, 계획 단계에서 허용 목록으로 적는다.

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| D1 치환 위치 | 클라이언트 입력 해석 단계에서 한다. 서버는 펼친 결과로 만들어진 구조화 명령만 받는다 | 원본은 서버의 `command()`에서 `process_cmd` 직전에 펼친다. 포트에서 그 자리(텍스트 → 명령 해석)는 클라이언트 `interpretCommandLine`이고 서버에는 텍스트 파서가 없다. 서버에서 펼치려면 파서를 서버로 옮기거나 원문 줄을 보내야 한다. 클라이언트에서 펼치면 와이어 비용은 사용자가 같은 줄들을 직접 친 것과 같고, 각 명령은 서버 스키마·규칙 검증을 그대로 받아 권한이 늘지 않는다 |
| D2 저장 위치 | 서버 캐릭터 문서의 선택 필드 `aliases`(순서 있는 `{name, body}` 배열). 브라우저 저장소는 쓰지 않는다 | 원본은 캐릭터 이름별 서버 파일이다. 서버에 두면 다른 기기·브라우저 초기화·재접속에도 유지된다. 별도 컬렉션은 50개 × 짧은 문자열에 비해 과하고 캐릭터 문서 쓰기 경로(write-behind)를 그대로 쓸 수 있다 |
| D3 동기화 | 클라이언트가 진입·재개 직후 `alias:list{purpose:'sync'}`로 당겨 온다. 정의·삭제 응답은 표 전체를 싣는다 | 서버 진입 뷰는 `character:stats`가 마지막 프레임이라는 계약과 기존 진입 프레임 순서 테스트가 있다. 세션 FSM은 병행 토픽들이 동결한다. 당겨 오기는 그 계약을 건드리지 않는다. 응답에 표 전체를 실어 캐시가 서버와 어긋날 틈을 없앤다 |
| D4 와이어 | 명령 `alias:list{purpose}`·`alias:define{name, body}`·`alias:delete{name}`, 이벤트 `alias:table{reason, entries}`. 거부는 `error{rule_rejected}` 원문 | 성공 결과는 모두 "표가 이렇게 되었다"라 이벤트 하나로 충분하다. 거부 네 가지는 문구만 다르고 상태가 없어 기존 규칙 거부 코드를 쓴다(chat-channels-and-tell D19) |
| D5 프로토콜 번호 | 병합 직전 develop의 `PROTOCOL_VERSION` + 1(지금 48, 소셜 토픽이 먼저 병합하면 50). 나중에 병합하는 쪽이 develop을 병합한 뒤 자기 값을 다시 매긴다(`version.ts`·`version.test.ts`·`index.test.ts`·`transport-protocol.md`·스키마 테스트 단언) | 새 명령·이벤트를 모르는 상대와 섞이면 `unknown_type`·스키마 실패가 난다. #310·#324·#331·#333의 재번호 방식과 같다 |
| D6 판정 분담과 순서 | 클라이언트: `~!` → 이름 14바이트(로컬 거부). 서버: 중복 → "이름 본문" 70바이트 → 50개. 서버 스키마는 클라이언트 몫도 다시 막는다 | 원본 순서(:196-226)를 지킨다. 중복은 서버 표가 진실이라 서버가 보고, 70바이트를 중복 뒤에 판정하려면 서버가 봐야 한다. 앞 두 개는 표 없이 판정되고 중복보다 앞이라 로컬 거부로 와이어를 아낀다 |
| D7 바이트 단위 | 모든 상한(14·70·255)을 원본 바이트 폭(ASCII 1, 그 밖 2)으로 잰다. shared `legacyByteWidth`가 단일 출처다 | 원본 상한은 EUC-KR 바이트다. 한글 7자·ASCII 14자 같은 체감 상한을 그대로 두려면 바이트로 재야 한다. 클라이언트 `legacyPad.ts`의 폭 규칙과 같다. 글자 수로 바꾸면 한글 이름 상한이 두 배가 된다 |
| D8 갈래·이름·본문 | 갈래는 토크나이저 인자 수(0 목록·1 삭제·2+ 정의), 이름은 `args[0].word`(소문자, `숫자` 접두 제거), 본문은 원문 줄의 동사 앞 부분에서 첫 공백 뒤(앞뒤 공백 제거) | 원본이 `num`·`str[1]`·`fullstr`로 가른다. 토크나이저가 parse를 옮겼으므로 숫자 첫 단어·숫자만 있는 본문 같은 부산물도 같은 결과가 난다. 본문 앞 공백 여러 개·앞 공백 줄의 차이는 표시에만 영향이 있어 다듬는다 |
| D9 이름 일치 | 사용자 줄의 토크나이저 동사와 완전 일치하는 첫 항목. 내장 동사 해석보다 먼저다. 말하기 줄의 동사 `말`도 대상이다. `!`로 시작하는 줄은 검사하지 않는다 | 원본 `alias_cmd`(:106-107)가 `process_cmd`보다 먼저 `str[0]`을 `strcmp`한다. `!` 반복은 포트에 없어(입력 해석 D5) 그 줄은 지금처럼 passthrough로 둔다 |
| D10 치환 규칙 | §3.4의 `$*`·`$1`~`$16`·버림 규칙, 255바이트, `;` 분할 64개, 빈 조각 제외, 조각 공백 보존 | `command_separate`·`alias_cmd` 그대로다. 빈 조각은 원본에서도 아무 명령이 되지 않으므로 보내지 않는다(간격 한 칸만 차이). 끝 공백 조각이 말하기가 되는 것은 원본 parse 규칙이라 지킨다 |
| D11 재귀 없음 | 펼친 조각은 줄임말 검사를 건너뛴다 | 원본은 펼친 줄을 `process_cmd`로 바로 보낸다(io.c:777-778). 자기참조·상호참조 무한 루프가 구조적으로 없다 |
| D12 실행 간격 | 펼친 조각은 첫 조각 즉시, 이후 100ms마다 하나. 남은 동안 사용자 줄은 뒤에서 기다리고, 연결·세션 단계가 바뀌면 대기열을 비운다 | 원본은 75ms 루프 한 바퀴에 하나씩 실행하고 그동안 입력을 읽지 않는다. 인바운드 유량 기본값(버스트 20, 초당 10)에서 64개를 한꺼번에 보내면 뒤쪽이 폐기된다. 100ms는 기본 리필률과 같아 버스트 토큰을 소모하지 않고 원본 속도에 가깝다 |
| D13 감정표현·채팅과의 순서 | 줄임말 검사 → 조각마다 원문 줄로 `interpretCommandLine` → (감정표현 `action` 갈래 / 채팅 원문 머리 D20 / 핸들러 표) | 원본 순서(`alias_cmd` → `process_cmd` → 각 함수가 `fullstr` 읽기)와 같다. 조각을 원문 줄로 넘기면 D20과 소셜 토픽의 부사 원문 규칙이 손대지 않고 적용된다 |
| D14 저장 정책 | 라이브 `register` → `markCharacterDirty` 1회, write-behind. 선택 필드, backfill·`schemaVersion` 없음 | options 핸들러(#198 D6) 선례다. 원본의 즉시 파일 쓰기와 달리 저장 지연(최대 flush 주기)이 있지만 다른 모든 캐릭터 변경과 같은 내구성이다. 선택 필드라 기존 문서가 그대로 읽힌다(hidden D2) |
| D15 목록 표시 | "줄임말:" + 항목마다 `"  " + padLegacy(name, 14) + ": " + body`, 비면 "설정된 줄임말이 없습니다." | 원본 `"  %-14s: %s\n"`(:170). 폭 계산은 기존 `legacyPad.ts`를 쓴다 |
| D16 칭호 분리 | 칭호(`칭호`·`칭호삭제`)는 이식하지 않는다. `aliases`와 별개 필드가 될 것이다 | 원본이 같은 파일에 둔 것은 저장 편의일 뿐 판정이 독립이다. 칭호는 표시(`title_ply`·ANSI 색)까지 걸려 범위가 다르다 |
| D17 착수 조건 | social-actions-and-world-notices의 클라이언트 해석 Story(2a, `interpretCommandLine.ts` 변경)가 develop에 병합된 뒤 토픽 브랜치를 만든다. 늦어지면 먼저 시작하되 `interpretCommandLine.ts`의 갈래 줄을 소셜 `action` 갈래 **뒤**, `isChatHandler` 갈래 **앞**에 둔다 | 같은 함수 본문의 인접 줄을 두 토픽이 바꾼다. 먼저 병합된 쪽 위에 올리면 충돌이 없다. `ply_aliases`는 감정표현·채팅 handler와 겹치지 않아 갈래 순서가 동작에 영향이 없다 |
| D18 문자 위생 | 서버 스키마가 이름에 이름 금지 문자(`containsForbiddenNameChars`), 본문에 본문 금지 문자(`containsForbiddenChatChars`)를 거부한다 | 목록은 다른 사람에게 보이지 않지만 펼친 조각이 채팅 본문이 될 수 있다. 저장 단계에서 막으면 표시·전파 경로가 깨끗한 값만 본다 |
| D19 `~!` 거부 | 원본 문구로 계속 거부한다 | 포트 저장은 파일 구분자가 없어 필요가 없지만 원본 사용자에게 보이는 규칙이고 비용이 없다 |
| D20 서버 deps | 새 deps 없이 기존 `OptionsHandlerDeps`(`liveRegistry`·`markCharacterDirty`)를 받아 `router.ts`의 `deps.options` 블록에 등록한다 | 필요한 seam이 같다. `liveWorldWiring.ts`·`commandRegistryDeps.ts`(병행 토픽 동결·변경 대상)를 건드리지 않는다 |

## 5. Non-goals

- 칭호(`칭호`·`칭호삭제`)와 그 표시 — D16.
- `!` 직전 명령 반복과 반복 줄의 줄임말 적용 — 입력 해석 D5의 범위 밖 상태를 유지한다.
- 서버 측 치환, 원문 텍스트 명령 와이어.
- 행동 막대·방 패널 버튼·말하기 입력란에 대한 줄임말 적용.
- 원본 `alias/` 파일 가져오기 — 데이터가 없다(OQ5).
- 한글 동사-후치 자유 텍스트 파서(자유 모드) — #206의 다른 하위 항목.
- 줄임말 실행 중단 명령, 펼친 줄 표시 줄바꿈(원본 `print("\n")`) 재현.
- 관리자(DM)가 다른 캐릭터의 줄임말을 보거나 고치는 기능.

## 6. Open Questions

- **OQ1 진입 직후 명령 수락**: 클라이언트가 `session:entered`를 받자마자 보낸 `alias:list`를 라우터가 세션 `live` 상태로 받는지(진입 뷰 프레임 송신과의 순서), `session:resumed` 뒤에도 같은지 계획 단계에서 `sessionFsm.ts`·라우터 게이트로 확인한다. 거부되면 첫 `character:stats` 수신 시점으로 옮긴다.
- **OQ2 간격과 유량 env**: `WS_MSG_RATE_REFILL_PER_SEC`를 운영에서 10 아래로 낮추면 100ms 간격 실행이 `rate_limited`에 걸릴 수 있다. 기본값을 전제로 하고 고정 상수로 둘지, `system:hello`에 리필률을 실을지 계획 단계에서 정한다(기본: 고정 상수).
- **OQ3 `줄`·`줄임말` 가림**: 두 이름을 모두 줄임말로 정의하면 원본처럼 사용자가 스스로 지울 수 없다. 기본은 원본대로 허용이다. 두 동사를 줄임말 검사에서 빼는 대안은 원본과 달라진다.
- **OQ4 대문자 동사**: 원본은 펼친 줄을 소문자화하지 않아 ASCII 대문자 동사가 명령표에 맞지 않지만, 포트 토크나이저는 늘 소문자화한다. 차이를 받아들이는 것이 기본이다(사용자에게 유리하고 원본 결함 재현 이득이 없음).
- **OQ5 원본 데이터**: 저장소 `legacy/muhan/player/`에는 `alias/`가 없다. 운영 원본 세이브를 가져오는 계획이 생기면 그 토픽이 `alias/<이름>` 형식(이름·본문 번갈아, `~!` 구분)을 변환한다.
- **OQ6 되돌림과 strictObject**: 이 PR을 되돌리면 `aliases`가 저장된 문서를 되돌린 `characterSchema`(strictObject)가 거부한다. 되돌림 시 필드 제거 스크립트가 필요한지, 스키마 로드 경로가 모르는 키를 어떻게 다루는지(`repo/characterSchemas.ts`) 계획 단계에서 확인한다.
- **OQ7 동결 파일 목록**: 이 토픽이 바꾸는 `describeEvent.ts`·`EventLog.tsx`·`wsClient.ts`·`App.tsx`·`markCharacterDirty.ts`가 착수 시점의 다른 병행 토픽 동결 목록에 있는지 확인한다.
- **OQ8 로컬 거부 범위**: §3.2는 상한·금지 문자 위반 프레임을 정상 클라이언트가 보내지 않는다고 하지만 §3.3의 로컬 거부는 `~!`·이름 14바이트·본문 256자만 열거한다. 이름·본문 금지 문자와 `alias:delete` 64자 초과를 `interpretAliasCommand`가 문구와 함께 로컬 거부할지, `WsClient.send`의 스키마 검증에 맡길지 계획에서 정한다.
- **OQ9 `#` 구분자 정의 입력**: `tokenizeCommandLine`이 `#`도 구분자로 쓰므로 `ㄱ#때려 줄`은 인자 2개로 정의 갈래에 들어가지만, 동사 앞 원문에 공백이 없어 "첫 공백 뒤" 본문 추출이 비게 된다. 공백이 없을 때 로컬 거부할지 다른 경계로 나눌지 계획에서 정한다.
- **OQ10 대기 사용자 줄의 실행 시점**: 펼친 조각 실행 중 쌓인 사용자 줄이 마지막 조각 직후 즉시 실행되는지 100ms 뒤에 실행되는지 계획과 테스트 기준에서 고정한다.

## 7. Related Documents

- `docs/specs/transport-protocol.md` — 와이어 계약·`PROTOCOL_VERSION`·재번호 이력
- `docs/specs/ws-rate-limit.md` — 인바운드 유량 상한(D12)
- `docs/specs/save-policy.md`·`docs/specs/persistence.md` — write-behind·스냅샷 복사 계약(D14)
- `docs/specs/account-character.md` — 설정·해제 명령(#328) 선례
- `docs/specs/items-equipment.md:576` — `alias_cmd`를 #206으로 넘긴 기록
- `docs/specs/character-flags.md` — 선택 필드·끄기 대입 관례
- `docs/glossary.md` — 용어(줄임말 항목 추가 예정)
- 병행 토픽 계획 `docs/topics/social-actions-and-world-notices/implementation-plan.md`(worktree) — §3.9 겹침
- 선례 스펙 `git show 1275d318:docs/topics/chat-channels-and-tell/spec.md` — D19·D20
- 원본: `legacy/muhan/src/alias.c`, `command1.c:415-580`, `io.c:754-781`, `global.c:367-368`, `mextern.h:91-97`
