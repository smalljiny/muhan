# 이름 보이지 않는 문자 막기 — 이름 금지 집합 확장과 공백만 남는 이름 경로 Spec

**Status**: Draft
**Date**: 2026-12-22
**Author**: @mario
**Issue**: #304 (partial)

> **Scope**: #304 "채팅 텍스트 정규화 후속 2"의 3번(보이지 않는 문자 추가)과 여기에 이어진 #378의 공백만 남는 물건 이름 경로, #384의 표시·사칭 2건(칭호 연속 공백, 이름 금지 집합에 빠진 보이지 않는 문자)을 처리한다. 이름 금지 집합(`containsForbiddenNameChars`·`stripForbiddenNameChars`)에 `Default_Ignorable_Code_Point` 전체(열거)와 U+2800(점자 빈칸)을 더하고(D1·D2), 채팅 본문은 지우는 집합을 그대로 두고 빈 판정만 넓힌다(D4). 명명은 금지 문자를 지운 뒤 공백만 남으면 빈 이름으로 보내고 와이어가 공백만 있는 이름을 막는다(D7). 이름 금지 집합이 넓어지면 캐릭터 문서 로드가 깨지는 줄임말 저장 스키마는 이름의 금지 문자 검사를 와이어 정의 명령으로 옮긴다(D9, #338 교훈). 칭호 연속 공백은 원본대로 둔다(D8). #304의 1번(저장된 이름 재점검)·2번(송출 때 화자 이름 재검증)은 후속으로 남긴다(D12). `PROTOCOL_VERSION`은 병합 직전 develop + 1이다(D11). 원본은 EUC-KR(KS X 1001) 바이트라 이번에 막는 문자가 없다 — **포트 고유 방어**다(§1.1.3).

## 1. Overview

### 1.1 Background

#### 1.1.1 이슈 항목

| 이슈 | 항목 | 이 토픽 |
|---|---|---|
| #304-1 | 저장된 이름 재점검(운영 배포 #208·#209 전 처리 방침) | 후속(D12) |
| #304-2 | 송출 때 `speakerName` 재검증 | 후속(D12) |
| #304-3 | U+2800 같은 보이지 않는 문자를 빈 판정·이름 금지 집합에 넣을지 | **처리**(D1~D5) |
| #378-1 | `검 \u200E  명명`·`검 \u3000 명명`이 `item:rename{name:' '}`으로 통과 | **처리**(D7) |
| #378-2 | `chatText.test.ts:199` 하단 import를 상단으로 합친다 | **처리** — 같은 파일을 건드리므로 1줄 이동만 한다 |
| #378-3~5 | `renameRemember.property.test.ts`·`renameRemember.testutil.ts`·`renameRemember.test.ts` 테스트 정리 | 범위 밖(§5) |
| #384 표시 1 | 칭호의 긴 공백으로 누구 목록 열 흉내 | **결정으로 닫는다**(D8 — 원본 유지) |
| #384 표시 2 | 이름 금지 집합에 U+2800 등이 빠졌다(채팅·명명에도 해당) | **처리**(D1·D2) |
| #384 표시 3·4 | 칭호·묘사 확인 줄 공백 보존, 색 코드만 있는 칭호 | 범위 밖(§5) |
| #384 문서·주석 4건 | `info-commands.md`·주석·원본 인용 정정 | 범위 밖(§5, 순수 문서·주석 정정) |
| #338 MEDIUM | 캐릭터 저장 스키마가 와이어 위생 규칙(`aliasEntrySchema`)을 쓴다 | **이름 쪽만 처리**(D9) — 이 토픽이 그 이슈가 경고한 "금지 집합 넓히기"다 |

#### 1.1.2 포트 현황 (develop 566142bd, `PROTOCOL_VERSION` 66)

`packages/shared/src/protocol/chatText.ts`(71줄)가 금지 문자의 단일 출처다.

| 집합 | 정의 | 쓰는 곳 |
|---|---|---|
| 본문 금지 집합 | `\p{Cc}` + `\p{Bidi_Control}` + U+2028·U+2029 + U+00AD·U+180E·U+200B·U+2060–U+2064·U+FEFF + U+115F·U+1160·U+3164·U+FFA0 | `containsForbiddenChatChars`·`stripForbiddenChatChars`·`normalizeChatText` ① |
| 이름 금지 집합 | 본문 금지 집합 + ZWNJ(U+200C)·ZWJ(U+200D) | `containsForbiddenNameChars`·`stripForbiddenNameChars` |
| 빈 본문 | `^[\s\u200C\u200D]*$` | `normalizeChatText` ④ |

이름 금지 집합을 쓰는 곳 전부(grep, 테스트 제외):

| 경로 | 파일 | 방향 | 입력란 처리 |
|---|---|---|---|
| 캐릭터 생성 이름 | `packages/server/src/ws/fsm/sessionDeciders.ts:147` `createNameSchema` | 세션 응답(거부 `session_state`) | 없음 — 서버가 거부 |
| 채팅 화자·이야기·듣기거부·감정표현·공지 이름 | `packages/shared/src/protocol/chatEvents.ts:32` `characterNameSchema` | 아웃바운드 | — |
| 기술 행위자 이름 | `packages/shared/src/protocol/skillEvents.ts:29` | 아웃바운드 | — |
| 게시판 작성자·행위자 | `packages/shared/src/protocol/boardEvents.ts:30` | 아웃바운드 | 서버 `normalizeBoardName`(`board/boardService.ts:63`)이 송출 때 지운다 |
| 줄임말 이름(정의·삭제·표) | `packages/shared/src/protocol/aliasCommands.ts:63-80·105-110` | 인바운드·아웃바운드·**캐릭터 문서** | `interpretAliasCommand.ts:35·56` 로컬 거부 |
| 우편 받는 사람 | `packages/shared/src/protocol/mailCommands.ts:75` | 인바운드 | `interpretMailCommand.ts:17` 글자마다 지움 |
| 메모 받는 사람 | `memoCommands.ts`(= 우편 스키마) | 인바운드 | `interpretMemoCommand.ts:23` 글자마다 지움 |
| 칭호·묘사 | `packages/shared/src/protocol/titleDescriptionCommands.ts:51-54` | 인바운드·아웃바운드(`info:result`·`character:title`) | `interpretTitleDescriptionCommand.ts:32` 지운 뒤 공백만이면 `''` / 서버 송출 `character/titleDescription.ts:37·43`가 다시 지움 |
| 물건 이름(명명) | `packages/shared/src/protocol/renameRememberCommands.ts:51` | 인바운드 | `interpretRenameRememberCommand.ts:72` 지우기만 — **공백만 남아도 보낸다(#378)** |

본문 금지 집합(`containsForbiddenChatChars`·`stripForbiddenChatChars`·`normalizeChatText`)을 쓰는 곳: 채팅·외침·잡담·이야기·감정표현 부사(서버 정규화), `chat:said.text`·`target` 아웃바운드 refine, 메모 본문, 우편 줄, 게시판 제목·줄, 줄임말 본문, 제련 이름(`forgeCommands.ts:103`, `composerForge.ts:98`), 생물 이름(`chatEvents.ts:139` `creatureNameSchema`).

**새로 막을 문자의 현재 판정** — 아래는 지금 이름 금지 집합 밖이다(Node 24.22, ICU 78.3, Unicode 17.0 실측).

| 문자 | 속성 | 지금 이름 | 지금 빈 본문 | `String.prototype.trim` |
|---|---|---|---|---|
| U+2800 점자 빈칸 | So, DI 아님, White_Space 아님 | 통과 | 아님(본문 `⠀`이 빈 줄로 전달) | 남김 |
| U+FE00–U+FE0F 변이 선택자 | DI | 통과 | 아님 | 남김 |
| U+E0000–U+E0FFF 태그·변이 선택자 보충 | DI | 통과 | 아님 | 남김 |
| U+034F CGJ, U+17B4·U+17B5, U+180B–U+180D·U+180F, U+2065, U+206A–U+206F, U+FFF0–U+FFF8, U+1BCA0–U+1BCA3, U+1D173–U+1D17A | DI | 통과 | 아님 | 남김 |
| U+3000 이데오그래픽 공백, U+00A0, U+2000–U+200A, U+202F, U+205F, U+1680 | White_Space | 통과 | 빈 본문(`\s`) | 지움 |

`\p{Default_Ignorable_Code_Point}`(이하 DI) 전체는 `U+00AD U+034F U+061C U+115F–U+1160 U+17B4–U+17B5 U+180B–U+180F U+200B–U+200F U+202A–U+202E U+2060–U+206F U+3164 U+FE00–U+FE0F U+FEFF U+FFA0 U+FFF0–U+FFF8 U+1BCA0–U+1BCA3 U+1D173–U+1D17A U+E0000–U+E0FFF`다(Node 실측). 지금 이름 금지 집합 중 DI가 아닌 것은 `\p{Cc}`와 U+2028·U+2029뿐이다 — DI를 더하면 기존 열거 문자(양방향 서식·폭 0·한글 채움·ZWNJ·ZWJ)는 모두 DI에 포함된다.

#### 1.1.3 원본 — EUC-KR에 있는 문자와 없는 문자

원본은 EUC-KR(KS X 1001) 바이트 문자열이고 이름·칭호·물건 이름에 문자 검사가 없다. `iconv -t euc-kr` 실측:

| 문자 | KS X 1001 | 원본에서 |
|---|---|---|
| U+3000 | **있음**(`A1A1` 전각 공백) | 칭호·물건 이름에 들어갈 수 있다. C `isspace`는 `A1A1`을 공백으로 보지 않는다 |
| U+3164 | **있음**(`A4D4` 한글 채움) | #296이 이미 금지했다 |
| U+2800, 변이 선택자, 태그, 그 밖의 DI, U+00A0·U+2000대 공백 | 없음 | 원본에 나타날 수 없다 |

그래서 이번에 더하는 문자(DI·U+2800)는 원본에 없는 **포트 고유 방어**다. U+3000은 원본에도 있는 문자라 금지하지 않는다(D3).

#### 1.1.4 저장 데이터

- `data/world/**`·`data/help/**`(2347파일)·개발 시드에서 DI·U+2800·비 ASCII 공백 0건(Node 스캔). 포트 변환기(`packages/port`)는 플레이어 파일을 변환하지 않는다 — 원본 이름이 들어올 경로가 없다.
- 운영 배포 전(#208·#209)이라 지킬 실데이터가 없다. #296 결정(시드 가드 테스트로 대신, CI에 MongoDB 접근 없음)을 따른다.
- **저장 스키마가 이름 금지 집합을 쓰는 곳은 한 곳이다**: 캐릭터 문서 `aliases`(`schema/character.ts:211`)가 와이어 `aliasEntrySchema`(`aliasCommands.ts:90`)를 그대로 쓴다. `characterRepository.ts`가 조회마다 strict parse하므로 금지 집합을 넓히면 그 문자를 이름에 담은 줄임말이 있는 캐릭터가 로드되지 않는다(#338). 나머지 저장 스키마(칭호·묘사 `storedTitleSchema`·`storedDescriptionSchema`, 메모 `memoDocSchema`, 게시판 `boardPostDocSchema`, 우편)는 구조·길이만 본다.
- 저장된 캐릭터 이름이 새 집합에 걸리면, 그 이름을 싣는 아웃바운드 이벤트(`chat:said.speakerName` 등 §1.1.2 표의 아웃바운드 행)를 클라이언트 `wsClient.ts:448` `safeParse`가 버린다. 새 이름은 생성 경로가 막고, 기존 이름 처리는 #304-1·2(D12)다.

### 1.2 Purpose

다른 플레이어 화면에 실리는 이름(캐릭터·줄임말·칭호·묘사·받는 사람·물건 이름)에 보이지 않는 문자와 점자 빈칸이 들어가지 못하게 하고, 보이는 글자 없이 공백만 남는 물건 이름이 와이어를 통과하지 못하게 한다. 정상 입력란 줄은 여전히 `bad_payload`를 만들지 않는다.

### 1.3 Mergeable Unit Check

#### 목표와 결합 근거

목표는 넷이다 — G1 이름 금지 집합 확장, G2 채팅 본문 빈 판정 확장, G3 명명 공백 이름 경로, G4 줄임말 저장 스키마 분리. G1·G2·G3은 따로 배포할 수 있어 분할 신호에 닿는다. 한 단위로 둔다.

| 분할 안 | 판단 |
|---|---|
| G3(명명)만 먼저 | 와이어 refine이 좁아져 `PROTOCOL_VERSION`을 올린다. G1도 올리므로 나누면 번호·`transport-protocol.md` 이력·`version.test.ts`를 두 번 고친다. 병행 `stat-upgrade-purchase`(67)와 번호 경합도 두 번 생긴다 |
| G2(본문 빈 판정)를 뗀다 | 와이어 변경 없는 `chatText.ts` 한 줄이다. 같은 파일·같은 코드 포인트 표 테스트를 쓴다. 떼면 표를 두 번 만든다 |
| G4를 뗀다 | 뗄 수 없다. G1만 병합하면 금지 문자를 담은 줄임말 이름을 가진 캐릭터 문서가 로드되지 않는다(§1.1.4). G1의 안전 조건이다 |

| 기준 | 판정 |
|---|---|
| 독립 배포 | 된다. 새 명령·이벤트·필드가 없다. 구버전 클라이언트는 `PROTOCOL_VERSION` 불일치로 핸드셰이크에서 막힌다 |
| 독립 되돌림 | 된다. 되돌린 빌드의 `aliasEntrySchema`는 다시 이름 금지 검사를 하지만 옛 집합이라 이 토픽 기간에 저장된 줄임말 이름(새 집합으로 정의 명령이 막았으므로 옛 집합 위반도 없다)은 그대로 로드된다. 데이터 마이그레이션 없음 |
| 다른 PR과 독립 | 된다. 병행 `stat-upgrade-purchase`(#346 향상)와 겹치는 것은 `PROTOCOL_VERSION` 숫자와 그 이력 줄뿐이다(§3.8). `schema/character.ts`·`commands.ts`·`events.ts`·`router.ts`·`interpretCommandLine.ts`는 이 토픽이 건드리지 않는다 |

## 2. Goals

- G1 이름 금지 집합 = 지금 집합 ∪ DI 전체(열거) ∪ U+2800. `containsForbiddenNameChars`·`stripForbiddenNameChars`를 쓰는 모든 경로(§1.1.2 표 9행)가 함수 교체 없이 새 집합을 따른다.
- G2 채팅 본문은 지우는 집합을 바꾸지 않는다. 공백·DI·U+2800만 남은 본문은 빈 본문이라 전달하지 않는다(채팅·외침·잡담·이야기·감정표현 부사·메모 본문).
- G3 명명: 입력란이 금지 문자를 지우고 79바이트로 자른 뒤 공백만 남으면 `name: ''`(조용히 끝남)로 보낸다. 와이어 `item:rename.name`은 `''` 또는 공백 아닌 글자가 있는 문자열만 받는다.
- G4 줄임말 캐릭터 문서 저장은 이름의 구조·길이만 보고, 이름 금지 문자 검사는 `alias:define`·`alias:delete` 와이어가 한다.
- G5 "정상 입력 `bad_payload` 없음": 어떤 입력란 줄이든 입력란 해석이 낸 명령은 와이어 스키마를 통과한다(fast-check, 새 코드 포인트 포함).
- G6 `PROTOCOL_VERSION`을 병합 직전 develop + 1로 올리고 기준 문서(`transport-protocol.md`·`auth-session.md`·`growth-personal-commands.md`·`command-aliases.md`·`persistence.md`)를 갱신한다.

## 3. Architecture

### 3.1 코드 포인트 표 (단일 출처 `chatText.ts`)

| 묶음 | 코드 포인트 | 본문 지움 | 본문 빈 판정 | 이름 금지 | 변경 |
|---|---|---|---|---|---|
| 제어문자 | `\p{Cc}` | 공백 하나로 접음 | — | 금지 | 없음 |
| 양방향 서식 | `\p{Bidi_Control}` | 지움 | 빈 문자 | 금지 | 없음 |
| 줄·문단 구분자 | U+2028·U+2029 | 지움 | 빈 문자 | 금지 | 없음 |
| 폭 0 서식·한글 채움(#296 열거) | U+00AD·U+180E·U+200B·U+2060–U+2064·U+FEFF·U+115F·U+1160·U+3164·U+FFA0 | 지움 | 빈 문자 | 금지 | 없음 |
| ZWNJ·ZWJ | U+200C·U+200D | 남김 | 빈 문자 | 금지 | 없음 |
| **그 밖의 DI** | U+034F·U+17B4–U+17B5·U+180B–U+180D·U+180F·U+2065·U+206A–U+206F·U+FE00–U+FE0F·U+FFF0–U+FFF8·U+1BCA0–U+1BCA3·U+1D173–U+1D17A·U+E0000–U+E0FFF | 남김 | **빈 문자**(새) | **금지**(새) | G1·G2 |
| **점자 빈칸** | U+2800 | 남김 | **빈 문자**(새) | **금지**(새) | G1·G2 |
| **짝 없는 서로게이트** | `\p{Cs}` | 남김 | — | **금지**(새, 구현 중 추가) | G1·G5 — 두 반쪽 사이의 금지 문자만 지우면 붙어서 U+E0041 같은 금지 문자가 새로 생긴다 |
| 비 ASCII 공백 | U+00A0·U+1680·U+2000–U+200A·U+202F·U+205F·U+3000 | 남김 | 빈 문자(`\s`, 지금과 같음) | 허용(지금과 같음) | 없음(D3) |

### 3.2 `chatText.ts` 변경

- `DEFAULT_IGNORABLE_CLASS` 상수 — §1.1.2의 DI 범위 17개를 `\\u`·`\\u{…}` 이스케이프로 **열거**한다(D2). 주석에 "Unicode 17.0 DerivedCoreProperties `Default_Ignorable_Code_Point`"와 갱신 방법(드리프트 테스트가 알린다)을 적는다.
- `BRAILLE_BLANK = '\\u2800'`.
- `FORBIDDEN_NAME_RE` = `[\p{Cc}${REMOVABLE_CLASS}${JOINER_CLASS}${DEFAULT_IGNORABLE_CLASS}${BRAILLE_BLANK}]`(u 플래그). 기존 열거와 DI가 겹쳐도 문자 클래스라 결과가 같다. 기존 항목을 지우지 않는다 — 본문 집합 ⊂ 이름 집합을 정의로 드러낸다.
- `BLANK_BODY_RE` = `^[\s${JOINER_CLASS}${DEFAULT_IGNORABLE_CLASS}${BRAILLE_BLANK}]*$`.
- `REMOVABLE_RE`·`FORBIDDEN_CHAT_RE`·`CONTROL_RUN_RE`는 그대로다(본문 지움·본문 금지 불변, D4).
- 함수 시그니처·export 이름은 그대로다. 새 export 없음. 머리 주석의 집합 설명을 갱신한다.

### 3.3 공백만 남는 경로 점검표

"공백만"은 금지 문자를 지운 뒤 `String.prototype.trim()`이 `''`를 내는 값이다(JS `trim`은 White_Space 전체와 U+FEFF를 지운다). 이름 금지 문자 검사를 통과한 문자열에 남을 수 있는 공백은 U+0020과 비 ASCII 공백이고, `trim`이 둘 다 지우므로 와이어 refine `trim() !== ''`과 입력란 `trim() === ''`이 같은 판정을 낸다.

| 경로 | 지금 | 새 집합 뒤 | 처리 |
|---|---|---|---|
| 캐릭터 생성 이름 | refine(금지) → `trim` → `min(1)` | DI·U+2800 이름 거부, 공백만 이름은 `min(1)`이 거부 | 변경 없음(함수 교체로 따라감) |
| 채팅·외침·잡담·이야기 본문 | `normalizeChatText` ④ 빈 본문 → 전달 안 함 | DI·U+2800만 남은 본문도 빈 본문 | G2(§3.2) |
| 감정표현 부사 | `resolveModifier` 빈 → `undefined` | 같음 | 변경 없음(따라감) |
| 메모 본문 | 입력란·서버 `normalizeChatText`, 서버 빈 → "빈 메모" 거부 | 같음 | 변경 없음(따라감). 와이어 `memoTextSchema`는 `''` 허용이라 `bad_payload` 없음 |
| 메모·우편 받는 사람 | 입력란이 글자마다 지움, 메모는 빈 → 로컬 "그런 사용자는 없습니다.", 우편은 빈 → 받는 사람 없는 `mail:compose` | 같음 | 변경 없음(따라감) |
| 줄임말 이름 | `\s`·`#` 금지, 금지 문자 로컬 거부 | DI·U+2800 로컬 거부 | 저장 분리만(G4, §3.5) |
| 칭호·묘사 | 입력란 지운 뒤 공백만 → 칭호 보기·묘사 지우기, 와이어 `trim() !== ''` | 같음 | 변경 없음(따라감) |
| **물건 이름(명명)** | 지우기만, 공백만 남아도 보냄 → 와이어 통과 `item:rename{name:' '}` | 같음 | **G3(§3.6)** |
| 우편 줄·게시판 제목·줄 | 본문 금지 문자만 지움, 빈 줄 허용(편지 빈 줄은 정상) | 변경 없음 | 범위 밖 — 본문 집합 불변 |
| 줄임말 본문 | 본문 금지 문자, 공백만 본문은 원시 프레임만(#338 LOW) | 변경 없음 | 범위 밖 |
| 제련 이름 | 본문 금지 문자 지움, 폭 4~ 검사, 공백 허용(원본도 공백 허용) | 변경 없음 | 범위 밖(§5, 후속 후보) |
| 게시판 작성자 송출 | `normalizeBoardName`이 글자마다 지움, 비면 통지 생략 | 같음 | 변경 없음(따라감) |
| 칭호·묘사 송출 | `emittedTitle`·`emittedDescription`이 지움, 칭호 공백만 → 키 없음 | 같음 | 변경 없음(따라감) |

### 3.4 서버 흐름

서버 핸들러 코드는 바뀌지 않는다. 채팅 핸들러(`handlers/chat.ts:54·90`, `globalChat.ts:62`, `tell.ts:106`, `chat/socialAction.ts:76·82`)와 `memo/memoService.ts:58·81`은 `normalizeChatText`를 이미 부르므로 G2를 그대로 따른다. `createNameSchema`(`sessionDeciders.ts:147`)는 머리 주석(:141 "보이지 않는 문자") 범위 설명 1줄만 고친다.

### 3.5 줄임말 저장 스키마 분리 (`aliasCommands.ts`)

- `aliasNameSchema`(와이어 이름) — 지금 그대로(폭·공백·`#`·`~!`·이름 금지 문자).
- 새 내부 상수 `storedAliasNameSchema` — `aliasNameSchema`에서 이름 금지 문자 refine만 뺀 것(1자 이상·폭 14·공백·`#` 없음·`~!` 아님). 구분자 검사는 줄임말 펼치기 구조라 남긴다.
- `aliasEntrySchema`(캐릭터 문서 `aliases`·`alias:table.entries`) = `{ name: storedAliasNameSchema, body: aliasBodySchema }`. export 이름을 바꾸지 않아 `schema/character.ts`·`aliasEvents.ts`는 diff 0이다.
- `aliasDefineCommandSchema` = `aliasEntrySchema.extend({ name: aliasNameSchema, type, id })` — 정의 명령은 이름 금지 문자를 계속 막는다.
- 본문(`aliasBodySchema`)은 본문 집합이 바뀌지 않으므로 그대로 둔다(D9).
- `alias:table`이 저장값을 그대로 실으므로, 저장 문서에 금지 문자 이름이 있으면(이 토픽 전 저장분, 실데이터 0) 본인에게만 그 이름이 보인다. 줄임말 이름은 다른 사람 화면에 실리지 않는다.

### 3.6 명명 (G3)

**입력란** `interpretRenameRememberCommand.ts:72`:

```ts
const cut = truncateLegacyBytes(stripForbiddenNameChars(rawName), ITEM_RENAME_MAX_BYTES)
const name = cut.trim() === '' ? '' : cut
```

- 자른 **뒤** 판정한다. `\u200E` + 공백 80개 + `가`는 지우면 공백 80개 + `가`, 79바이트로 자르면 공백만 남는다.
- 앞·안쪽·끝 공백은 보이는 글자가 있으면 그대로 둔다(원본 N7 "안쪽·끝 공백 보존" 연장). `검 \u200E 가 명명`은 `parseRenameLine`이 `rawName = '\u200E 가'`를 내고(C `isspace`가 아닌 U+200E에서 건너뛰기가 멈춘다) 지우면 `' 가'`라 앞 공백이 남는다. 원본에는 금지 문자가 없어 이런 줄이 생기지 않으므로 앞 공백은 자르지 않는다.

**와이어** `renameRememberCommands.ts:51` refine에 `&& (n === '' || n.trim() !== '')`를 더한다. 주석 "빈 이름은 받는다(D6)"에 "공백만 있는 이름은 받지 않는다"를 더한다.

**서버** `handlers/renameRemember.ts`·`items/renameRemember.ts`는 바뀌지 않는다. `name: ''`은 지금처럼 대상·OCNAME 판정 뒤 조용히 끝난다(item-rename D6).

### 3.7 프로토콜 번호

`transport-protocol.md` 관행과 #296 선례(36 → 37: 필드 형태는 그대로지만 아웃바운드 refine이 좁아져 구버전 서버 프레임을 신버전 클라가 거부)로 판단한다.

| 변경 | 방향 | 호환 |
|---|---|---|
| 이름 금지 집합 확장 — `chat:said.speakerName`·`chat:told`·`chat:tellSent`·`chat:ignoreList`·`chat:ignoreChanged`·`chat:acted`·`chat:notice`·`skill:*` 행위자·`board:*` 작성자·`info:result` 칭호·`character:title` | 아웃바운드 좁아짐 | 구버전 서버 프레임을 신버전 클라가 거부할 수 있다 |
| 같은 확장 — `alias:define`·`alias:delete`·`mail:compose`·`memo:write` 받는 사람·`character:setTitle`·`character:setDescription`·`item:rename` | 인바운드 좁아짐 | 구버전 클라 프레임이 `bad_payload` |
| `item:rename.name` 공백만 거부 | 인바운드 좁아짐 | 같음 |
| `alias:table.entries[].name` 금지 문자 검사 없음 | 아웃바운드 넓어짐 | 신버전 서버 프레임을 구버전 클라가 거부할 수 있다 |

→ **bump한다**(D11). 번호는 병합 직전 develop + 1이다. 지금 develop 66이므로 67이고, 병행 `stat-upgrade-purchase`가 67로 먼저 병합하면 이 토픽은 develop을 병합한 뒤 68로 다시 매긴다. 다시 매길 때 `transport-protocol.md` 상단의 "직전 bump" 행은 단어만 "그 전 bump"로 바꾸고 새 "직전 bump" 행을 위에 더한다(덮어쓰지 않는다). 변경 이력 목록도 상대 행을 보존하고 새 행을 끝에 더한다. `version.ts` 이력 주석도 같은 규칙이다.

### 3.8 공유 파일 자리·동결·줄 수

**병행 토픽 `stat-upgrade-purchase`(#346 향상)와 겹치는 지점** — 그 토픽은 캐릭터 스키마·progression·새 와이어 명령을 더한다.

| 파일 | 이 토픽 | `stat-upgrade-purchase` 예상 | 충돌 처리 |
|---|---|---|---|
| `packages/shared/src/protocol/version.ts` | `PROTOCOL_VERSION` 1줄 + 이력 주석 1문단 | 같은 줄 + 이력 주석 | 나중 병합 쪽이 재번호, 두 이력 문단 모두 남김 |
| `packages/shared/src/protocol/version.test.ts`(:5-6) | 이름·단언 2줄 | 같은 2줄 | 나중 병합 쪽이 숫자만 맞춘다 |
| `packages/shared/src/protocol/index.test.ts`(:97) | 1줄 | 같은 줄 | 같음 |
| `docs/specs/transport-protocol.md` :31(현재 번호)·:33(직전 bump)·변경 이력 목록 끝(:858 뒤)·Decisions 표 끝 | 행 추가·단어 치환 | 같은 자리 | §3.7 규칙 |
| `docs/specs/persistence.md` 캐릭터 표 `aliases` 행(:53) | 설명 수정 1행 | 캐릭터 표에 새 필드 행을 더할 가능성 | 서로 다른 행 — 인접하면 둘 다 남긴다 |
| `docs/specs/growth-personal-commands.md` 명명 절(:126·:139·:157) | 행 수정 | 향상 절 추가(문서 끝 쪽) | 자리 다름 |
| `packages/shared/src/schema/character.ts`, `commands.ts`, `events.ts`, `index.ts`, `packages/server/src/ws/router.ts`, `client/.../interpretCommandLine.ts`·`describeEvent.ts` | **건드리지 않음** | 바꿈 | 충돌 없음 |

**바뀌는 파일**

| 파일 | 변경 |
|---|---|
| `packages/shared/src/protocol/chatText.ts` | §3.2 |
| `packages/shared/src/protocol/aliasCommands.ts` | §3.5 |
| `packages/shared/src/protocol/renameRememberCommands.ts` | §3.6 와이어 refine 1줄 + 주석 |
| `packages/client/src/commandLine/interpretRenameRememberCommand.ts` | §3.6 입력란 2줄 + 머리 주석 |
| `packages/server/src/ws/fsm/sessionDeciders.ts` | 주석 1줄만(§3.4) |
| `packages/shared/src/protocol/version.ts` | §3.7 |
| 새 테스트 파일 | §3.10 |
| 기준 문서 | §7 |

**동결 파일(merge-base 대비 diff 0)**: `packages/shared/src/schema/**`, `packages/shared/src/protocol/commands.ts`·`events.ts`·`index.ts`·`chatEvents.ts`·`skillEvents.ts`·`boardEvents.ts`·`aliasEvents.ts`·`mailCommands.ts`·`memoCommands.ts`·`memoEvents.ts`·`titleDescriptionCommands.ts`·`forgeCommands.ts`·`boardCommands.ts`·`payloads.ts`, `packages/shared/src/naming/**`, `packages/server/src/ws/handlers/**`, `packages/server/src/ws/router.ts`·`commandRegistryDeps.ts`·`roomChannelPortAssembly.ts`, `packages/server/src/items/**`, `packages/server/src/character/**`, `packages/server/src/memo/**`·`board/**`·`mail/**`·`chat/**`, `packages/server/src/repo/**`, `packages/client/src/commandLine/interpretTitleDescriptionCommand.ts`·`interpretAliasCommand.ts`·`interpretMailCommand.ts`·`interpretMemoCommand.ts`·`interpretCommandLine.ts`·`composer*.ts`·`tokenizeCommandLine.ts`, `packages/client/src/components/**`, `packages/client/src/transport/**`, `data/**`, `legacy/**`.

**기존 테스트 파일 수정 예외** — 아래만 허용하고, 수정한 파일과 사유를 PR 본문에 적는다.
- 버전 숫자: `version.test.ts`(:5-6 이름·단언 2줄), `index.test.ts`(:97 1줄).
- `chatText.test.ts`: :199 import를 :3-7 import 블록에 합친다(#378-2, 1줄 삭제 + 1줄 수정). 단언은 고치지 않는다.
- 그 밖의 기존 테스트는 고치지 않는다. 새 판정 단언은 새 테스트 파일에 둔다. 기존 테스트는 판정을 `containsForbiddenNameChars` 호출로 계산하거나(`titleDescriptionCommands.property.test.ts:33`·`chatText.test.ts:212`) 새 코드 포인트를 쓰지 않으므로 그대로 통과해야 한다. RED 실행에서 기존 테스트가 깨지면 구현을 의심하고, 테스트가 옛 집합을 문자 그대로 고정한 경우에만 그 단언 1개를 고치고 PR 본문에 적는다.

**기존 파일 줄 수 상한**(B = merge-base 줄 수, 착수 때 다시 잰다. 아래 B는 develop 566142bd 실측, 코드 상한 800)

| 파일 | B | 상한 |
|---|---|---|
| `packages/shared/src/protocol/chatText.ts` | 71 | B + 24 |
| `packages/shared/src/protocol/aliasCommands.ts` | 112 | B + 10 |
| `packages/shared/src/protocol/renameRememberCommands.ts` | 63 | B + 3 |
| `packages/client/src/commandLine/interpretRenameRememberCommand.ts` | 83 | B + 4 |
| `packages/server/src/ws/fsm/sessionDeciders.ts` | 279 | B + 1 |
| `packages/shared/src/protocol/version.ts` | 88 | B + 4 |
| `packages/shared/src/protocol/chatText.test.ts` | 226 | B − 1 |
| `packages/shared/src/protocol/version.test.ts` | 13 | B |
| `packages/shared/src/protocol/index.test.ts` | 129 | B |

### 3.9 원본과의 알려진 차이

| 항목 | 원본 | 포트 | 근거 |
|---|---|---|---|
| 물건 이름 `검 　 명명`(전각 공백 `A1A1`만) | 이름이 `　`로 바뀐다(`isspace`가 `A1A1`을 공백으로 보지 않음) | 빈 이름 — 응답 없이 끝난다 | 보이는 글자 없는 물건 이름을 만들지 않는다(D7). 원본에서도 쓸모없는 입력이다 |
| DI·U+2800 문자 | EUC-KR에 없다 | 이름에서 금지, 본문에서 남기되 빈 판정 | 포트 고유 방어 |
| 칭호 연속 공백 | 그대로 저장·표시 | 같다(D8) | — |

### 3.10 테스트 계획

**코드 포인트 표**(새 `packages/shared/src/protocol/chatText.invisible.test.ts`)
- §3.1 표의 각 묶음 대표 문자(새 묶음은 범위 양 끝과 가운데: U+034F, U+17B4, U+180B, U+180F, U+2065, U+206A, U+206F, U+FE00, U+FE0F, U+FFF0, U+FFF8, U+1BCA0, U+1D173, U+1D17A, U+E0000, U+E0001, U+E007F, U+E0100, U+E0FFF, U+2800)를 `it.each`로: `containsForbiddenNameChars` 앞·가운데·뒤 true, `stripForbiddenNameChars` 제거, `containsForbiddenChatChars` false(본문 불변), `normalizeChatText`는 그 문자만이면 `''`, `가`와 함께면 문자를 남긴다.
- 비 ASCII 공백(U+3000·U+00A0·U+2007·U+202F)은 이름 false(D3), 본문 그것만이면 `''`(지금과 같음).
- 이모지 결합 본문 보존: `❤️`(U+2764 U+FE0F), `👨‍👩‍👧`, 잉글랜드 깃발(U+1F3F4 + 태그 + U+E007F)은 `normalizeChatText`가 그대로 돌려준다.
- **드리프트**: U+0000–U+10FFFF(서로게이트 제외) 전수로 "열거한 DI 클래스 일치 ⇔ `/\p{Default_Ignorable_Code_Point}/u` 일치"를 단언한다. 실행 엔진의 Unicode 버전이 바뀌어 DI가 달라지면 이 테스트가 알린다(D2).
- property: 임의 문자열에서 `containsForbiddenChatChars(s) ⇒ containsForbiddenNameChars(s)`(본문 집합 ⊂ 이름 집합). `stripForbiddenNameChars` 결과는 금지 문자가 없고 멱등이다(새 코드 포인트를 섞은 arbitrary).

**입력란 → 와이어 property**(새 `packages/client/src/commandLine/nameInvisibleChars.property.test.ts`, fast-check, 각 500회)
- 글자 풀: 한글·ASCII·공백·탭·`#`·숫자 + U+2800·U+FE0F·U+E0041·U+034F·U+3000·U+200E·U+200D·U+0007·짝 없는 서로게이트, `fc.fullUnicodeString`.
- 명명(`<물건> [n] <이름> 명명`)·칭호·묘사·줄임말 정의/삭제·우편·메모 줄을 `interpretCommandLine`에 넣어, 결과가 명령이면 `clientCommandSchema.safeParse` 성공(G5).
- 명명 결과 `name`은 `''`이거나 `trim() !== ''`이고 이름 금지 문자가 없다.

**명명 단위**(새 `packages/client/src/commandLine/interpretRenameBlank.test.ts`): `검 \u200E  명명`·`검 \u3000 명명`·`검 \u2800 명명`·`검 \uFE0F 명명` → `name: ''`. `\u200E` + 공백 80 + `가` → `name: ''`(자른 뒤 판정). `검 새 이름 명명` → `'새 이름'`(회귀).

**와이어 단위**(새 `packages/shared/src/protocol/renameRememberCommands.blank.test.ts`): `item:rename{name:' '}`·`{name:'\u3000'}` 거부, `''`·`'가 '` 통과, `'\u2800'` 거부.

**줄임말 저장**(새 `packages/shared/src/protocol/aliasCommands.stored.test.ts`): `characterSchema`가 이름 `a\uFE0F`인 줄임말을 가진 문서를 받고, `aliasDefineCommandSchema`는 같은 이름을 거부한다. 공백·`#`·`~!`·15바이트 이름은 저장에서도 거부(구조 검사 유지).

**생성 이름**(새 `packages/server/src/ws/fsm/createNameRule.invisible.test.ts`): `가\u2800`·`가\uFE0F`·`\u{E0041}가` → 생성 거부, `chat:said.speakerName`도 거부(교차 일치). `가\u3000나`는 둘 다 통과(D3).

**데이터 가드**(새 `packages/server/src/world/worldNames.forbidden.test.ts`): `data/world`의 생물·물건 이름과 개발 시드 이름에 이름 금지 문자가 없다(지금 0건을 고정 — 생물 이름은 `skill:*` 행위자 이름 refine을 탄다).

**실소켓 통합**(새 `packages/server/src/ws/nameInvisibleLiveWorld.integration.test.ts`, `mongoSocketHarness.testutil.ts`·`wsTestClient.testutil.ts` 동결, `renameRememberLiveWorld.integration.test.ts` 선례)
1. 같은 방 A·B. A가 `chat:message{text:'\u2800\uFE0F'}` 다음 `chat:message{text:'안녕'}` → B가 받는 첫 `chat:said`의 `text`가 `'안녕'`이다(첫 발화는 전달되지 않음).
2. A가 원시 프레임 `item:rename{name:' '}` → `error{bad_payload}`, 저장 문서의 물건 이름 그대로. 이어서 `item:rename{name:''}` → 응답 없음·이름 그대로.

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| D1 이름 금지 집합에 더할 문자 | DI 전체 + U+2800 | DI는 "글꼴이 지원하지 않아도 보이지 않게 그리라"고 유니코드가 정한 집합이라 이름에 들어갈 이유가 없다. 변이 선택자·태그는 이름을 겉보기로 같게 만들어 사칭 판별(대소문자 무시 완전 일치)을 피한다. U+2800은 DI가 아니지만(So) 빈칸으로 그려지고 `trim`·`\s`를 통과하는 대표 문자라 #304·#384가 직접 꼽았다 |
| D2 속성 vs 열거 | DI는 범위 17개를 이스케이프로 열거하고, 드리프트 테스트가 `\p{Default_Ignorable_Code_Point}`와의 일치를 Node에서 단언한다 | 클라이언트(브라우저)와 서버(Node)가 같은 소스를 쓰지만 정규식 엔진의 Unicode 버전이 다를 수 있다. 속성으로 쓰면 엔진마다 판정이 달라 입력란은 통과·서버는 거부(`bad_payload`)가 생길 수 있다. 열거하면 모든 엔진이 같은 판정을 낸다. `\p{Bidi_Control}`은 유니코드 안정성 정책상 고정 집합이라 그대로 둔다 |
| D3 U+3000·비 ASCII 공백 | 이름에서 금지하지 않는다. 빈 판정에서는 지금처럼 공백으로 센다 | 공백이라 `trim`·`\s`가 이미 처리하고 보이지 않는 글자로 빈 판정을 속이지 못한다. U+3000은 KS X 1001 `A1A1`로 원본에도 있는 문자다. 이름 안쪽 ASCII 공백을 이미 허용하므로 전각 공백만 막을 근거가 없다. 금지하면 칭호 안쪽 전각 공백이 지워져 단어가 붙는다 |
| D4 본문(자유 텍스트) 적용 차이 | 본문 지움·본문 금지 집합은 바꾸지 않는다. 빈 판정만 DI·U+2800으로 넓힌다 | 변이 선택자(❤️)·ZWJ 결합·태그 깃발·몽골 문자 변이 선택자는 정상 본문에 쓰인다. 지우면 깨진다. 화자 위조(줄바꿈·양방향)는 #237·#296이 이미 막았다. 남은 위험은 보이는 글자 없는 빈 줄 하나라 빈 판정이 막는다. 와이어 refine이 그대로라 본문 계약 변경이 없다 |
| D5 빈 판정 정의 | 본문: 공백(`\s`)·ZWNJ·ZWJ·DI·U+2800만이면 빈 본문. 이름 계열: 이름 금지 문자를 지운 뒤 `trim() === ''` | 이름 계열은 지운 뒤 남을 수 있는 것이 공백뿐이라 `trim`이 정확하다. 칭호·묘사가 이미 쓰는 규칙이라 같은 모양을 명명에 적용한다 |
| D6 함수 구성 | 새 export를 만들지 않고 기존 네 함수의 집합만 바꾼다 | 이름 금지 집합을 쓰는 9경로가 함수 교체 없이 따라온다. 입력란과 와이어가 같은 함수를 쓰는 단일 출처가 유지된다 |
| D7 명명 공백 이름 | 입력란은 지우고 자른 뒤 공백만이면 `''`로 보낸다. 와이어는 `''` 또는 공백 아닌 글자가 있는 이름만 받는다 | 와이어만 막으면 정상 입력란 줄이 `bad_payload`가 된다(#378). `''`은 원본 판정 순서(대상·OCNAME 뒤 무응답, item-rename D6)를 지킨다. 자른 뒤 판정해야 폭 절단이 공백만 남기는 경우도 막는다 |
| D8 칭호 연속 공백(#384) | 정규화하지 않는다. 원본처럼 앞·안쪽·끝 공백을 그대로 저장·표시한다 | 원본 T3이 원문 그대로 저장한다. 누구 상세는 35바이트에서 자르고(R6) 줄바꿈이 금지라 한 사람 행 끝을 넘지 못한다 — 다른 행을 만들 수 없다. 보이지 않는 문자로 폭을 숨기는 경로는 D1이 막는다. 공백만 칭호는 이미 보기로 바뀐다 |
| D9 줄임말 저장 스키마 | 저장·`alias:table`은 이름 구조·길이만, 이름 금지 검사는 `alias:define`·`alias:delete`가 한다. 본문은 그대로 | 이름 금지 집합을 넓히면 그 문자를 이름에 담은 줄임말이 있는 문서가 로드되지 않는다(#338). `aliasEntrySchema` export를 유지해 `schema/character.ts` diff 0 — 병행 향상 토픽과 겹치지 않는다. 줄임말 이름은 본인에게만 보인다. 본문 집합은 바뀌지 않아 본문 분리는 #338에 남긴다 |
| D10 저장된 기존 데이터 | 마이그레이션·backfill 없음. 데이터 가드 테스트로 월드·시드 0건을 고정한다 | 운영 배포 전이라 실데이터가 없다(#296 결정). 칭호·묘사·메모·게시판·우편 저장 스키마는 구조·길이만이라 영향이 없다. 줄임말은 D9로 막는다 |
| D11 프로토콜 | bump한다. 번호는 병합 직전 develop + 1(지금 67). `stat-upgrade-purchase`가 먼저 병합하면 68로 다시 매기고, "직전 bump" 행은 단어만 바꾸고 새 행을 더한다 | 아웃바운드 이름 refine이 좁아지고(#296 36→37 선례) 인바운드 refine도 좁아지며 `alias:table`은 넓어진다. 어느 방향이든 구버전과 섞이면 프레임 거부가 생긴다 |
| D12 #304-1·2 | 후속으로 남긴다. `**Issue**`는 `#304 (partial)`, PR은 `Refs #304` | 저장 이름의 처리 방침(거부·정규화·이름 변경 요구)은 운영 배포(#208·#209) 절차와 함께 정해야 한다. 지금 실데이터가 0이라 송출 재검증의 실익이 없다. 송출 재검증만 먼저 하면 "이름 해석 실패 → 발화 묵살" 같은 방침을 1번 없이 정하게 된다. 확장으로 위험 문자가 늘어난 점은 #304에 덧붙인다 |
| D13 #378·#384 상태 | `Refs #378`·`Refs #384`. #378은 테스트 정리 3건·#384는 표시 2건과 문서 4건이 남아 닫지 않는다. PR 본문에 처리한 항목을 적는다 | 범위 밖 항목이 남는다 |
| D14 제련 이름 | 본문 집합 그대로 둔다(후속 후보) | 원본은 공백을 허용하고, 물건 이름은 판정에 쓰이지 않아 사칭 경로가 없다(#378 외부 리뷰 판단과 같다). 이름 집합으로 바꾸면 `composerForge.ts`·`forgeCommands.ts`가 늘어 17:00 일정에 맞지 않는다 |

## 5. Non-goals

- #304-1 저장된 캐릭터 이름 재점검, #304-2 송출 때 화자 이름 재검증(D12).
- 동형 문자(라틴·키릴 혼용 등) 사칭, 결합 문자 남용(자고 문자), 사용자 영역(PUA) 문자.
- 채팅 본문·우편 줄·게시판·줄임말 본문의 지움 집합 변경(D4), 줄임말 본문 저장 분리(#338).
- 제련 이름의 이름 집합 적용(D14).
- 칭호 연속 공백 정규화(D8), 칭호·묘사 확인 줄의 `EventLog` 공백 보존, 색 코드만 있는 칭호(#384 표시 3·4).
- #378 테스트 정리 3건(`renameRemember.property.test.ts`·`renameRemember.testutil.ts`·`renameRemember.test.ts` — 동결한 서버 테스트), #384 문서·주석 정정 4건.
- 캐릭터 생성 이름의 안쪽 공백 허용 여부(지금 규칙 유지).

## 6. Open Questions

모두 닫았다.

| # | 질문 | 결정 |
|---|---|---|
| Q1 | `\p{Cf}`처럼 DI도 너무 넓어 정상 이름을 깨지 않나 | 깨지 않는다. DI는 `U+0600` 같은 보이는 서식 문자를 포함하지 않고(#296이 `\p{Cf}`를 거절한 이유), 이름에 정상적으로 쓰이는 DI는 ZWNJ·ZWJ뿐인데 이미 금지돼 있다. 한국어 이름에는 해당 없음 |
| Q2 | 몽골 문자 변이 선택자(U+180B–U+180F)를 이름에서 막으면 몽골 이름이 깨지나 | 이름에서는 막는다. 포트 사용자는 한국어 MUD 사용자이고, U+180E는 #296이 이미 막았다. 본문에서는 남긴다(D4) |
| Q3 | 브라우저 엔진이 `u` 플래그 `\u{E0000}` 범위를 지원하나 | ES2015 `u` 플래그 코드 포인트 이스케이프라 지원 브라우저(Vite 빌드 대상) 모두 지원한다. 속성 이스케이프가 아니라 Unicode 데이터 버전과 무관하다(D2) |
| Q4 | 칭호·묘사 입력란·서버 송출 코드는 고치지 않아도 되나 | 된다. `stripForbiddenNameChars` 뒤 `trim` 판정이라 새 집합을 그대로 따른다. property 테스트가 확인한다(§3.10) |
| Q5 | 본문 빈 판정 확장이 메모 와이어에 `bad_payload`를 만드나 | 만들지 않는다. `memoTextSchema`는 `''`을 받고 서버가 "빈 메모"로 거부한다. 채팅 `chat:message`는 서버가 정규화 뒤 버린다 |
| Q6 | 줄임말 저장 분리를 `schema/character.ts` 쪽 새 스키마로 할까 | 하지 않는다. `aliasEntrySchema` 자체를 저장 모양으로 바꾸고 정의 명령만 이름 검사를 더하면 `character.ts` diff 0이라 병행 향상 토픽과 겹치지 않는다(D9) |

## 7. Related Documents

- 기준 문서(갱신 대상)
  - `docs/specs/transport-protocol.md` — :31 현재 번호, :33 직전 bump 행, :365 본문 정규화(빈 판정 문장), :368 이름 금지 문자 규칙(집합 정의·열거 근거), 변경 이력 목록 끝, Decisions 표(D1·D2·D3·D4·D11 행).
  - `docs/specs/auth-session.md:66` — 생성 이름 금지 문자 설명.
  - `docs/specs/growth-personal-commands.md` — 명명 절 :126(입력란 4단계), :139·:157(빈 이름 행), 와이어 :102 주석, 칭호 Decisions(D8 연속 공백 원본 유지 1행).
  - `docs/specs/command-aliases.md` — :52 정의 행(변경 없음 확인), D18 문자 위생 행(저장은 구조·길이, 정의 명령이 이름 검사).
  - `docs/specs/persistence.md:53` — `aliases` 엔트리 설명.
- 이전 스펙: #237(채팅 본문 정규화, v36), #296(PR #300, 금지 집합 확장 v37), item-rename-stone-memory(PR #377, D5~D7), title-description-commands(PR #383, D3·D4), offline-memo-notes(PR #385).
- 이슈: #304, #378, #384, #338, #208·#209(운영 배포).
- 구현 단일 출처: `packages/shared/src/protocol/chatText.ts`, 원본 바이트 폭 `packages/shared/src/naming/legacyByteWidth.ts`.
- 용어: `docs/glossary.md`(새 용어 없음 — "이름 금지 문자"·"본문 금지 문자"·"보이지 않는 문자"는 기준 문서 기존 표기를 따른다).
