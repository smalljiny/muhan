# 명령 입력란 말하기 Spec

**Status**: Draft
**Date**: 2026-12-21
**Author**: mario
**Issue**: #351

> **Scope**: 명령 입력란(`CommandInput`)에 친 말하기 줄 — 끝 글자가 공백·`.`·`!`·`?`인 줄과, 마지막 단어가 `말`·`"`·`'`인 줄 — 을 원본 판정대로 방 말하기 와이어 `chat:message{channel:'say'}`로 보낸다. 지금은 두 경우 모두 `passthrough`(`debug:echo`)로 끝난다. 와이어·서버 판정(빈 본문·침묵·은신 해제)은 말 입력란(`SayInput`)이 이미 쓰는 것을 그대로 타므로 클라이언트만 바뀌고 `PROTOCOL_VERSION`은 그대로다(D1·D12). 줄임말·대기열·composer·`!` 반복의 처리 순서는 바꾸지 않는다(D6~D8). `SayInput`은 남긴다(D9).

## 1. Overview

### 1.1 Background

원본은 말하기를 별도 입력 모드 없이 명령 줄 하나로 처리한다. 줄을 토크나이즈하기 **전에** 끝 글자를 보고 공백·`.`·`!`·`?`면 동사를 `말`로 정하고(`parse`), `say`가 소문자화 전 원문(`fullstr`)을 본문으로 쓴다. 끝 글자 규칙에 걸리지 않는 줄은 마지막 단어가 동사이고, 그 동사가 `말`·`"`·`'`이면 마지막 공백 앞 원문이 본문이다(SOV — `안녕 "`이지 `"안녕`이 아니다).

포트의 토크나이저(`tokenizeCommandLine.ts`)는 이 끝 글자 판정을 이미 옮겼지만, 해석 진입점(`interpretCommandLine.ts:128`)이 말하기 동사를 `passthrough`로 돌려 `debug:echo`가 나간다. `"`·`'` 동사는 `say` handler로 풀리지만 `HANDLERS`에 행이 없어 역시 `passthrough`다. 방 말하기는 별도 폼 `SayInput` → `WsClient.say` → `chat:message{channel:'say'}` 경로만 있다. command-line-core-verbs 스펙 점검이 이 빈 곳을 찾아 #351로 등록했다(`docs/specs/command-line-verbs.md` §남는 passthrough 동사의 `#351` 행).

#### 1.1.1 원본 판정 표

원본 위치는 `legacy/muhan/src/`의 파일과 줄이다(EUC-KR, `iconv -f euc-kr -t utf-8 -c`로 읽음).

| 단계 | 원본 | 동작 |
|---|---|---|
| 줄 읽기 | `io.c:787-800` | CR·LF에서 줄을 끊는다. 앞뒤 공백을 다듬지 않는다 — 끝 공백이 그대로 `command`에 넘어간다 |
| `!` 반복 | `command1.c:447-453` | `!` 단독은 직전 명령, `!…`는 직전 명령 + 나머지로 바꾼다 |
| 원문 보존 | `command1.c:460-462` | `fullstr`에 원문(최대 255바이트, `mstruct.h:89`)을 복사한 **뒤** `lowercize`·`parse` |
| 말하기 판정 | `command1.c:516-520` | 끝 글자가 `' '`·`'.'`·`'!'`·`'?'`면 `str[0] = "말"`. 동사 분리(`:521-527`)보다 먼저다 |
| 동사 분리 | `command1.c:521-527` | 그 밖은 마지막 공백 뒤 단어가 동사 |
| 줄임말 우선 | `command1.c:468-469` | `alias_cmd`가 `process_cmd`보다 먼저. 줄임말 이름은 `str[0]`과 비교(`alias.c:107`) — 말하기 줄이면 `"말"`과 비교한다 |
| 펼친 조각 | `io.c:771-779`, `alias.c:112-123` | 줄임말 본문만 `;`로 나눈다. 조각은 `parse` → `process_cmd`로 바로 가고 줄임말을 다시 보지 않는다. 사용자 줄은 `;`로 나누지 않는다 |
| 동사 해석 | `command1.c:596-610`, `:838-850` | 정확 일치 우선, 없으면 입력이 접두인 첫 항목(`str_compare`) |
| 명령표 | `global.c:254-256` | `{ "말", 4, say }`, `{ "\"", 4, say }`, `{ "'", 4, say }` |
| 본문 — 말하기 줄 | `command2.c:650-652` | `fullstr`의 끝 글자가 말하기 끝 글자면 `index = len` — 본문은 줄 전체(끝 글자·앞뒤 공백·대소문자 포함) |
| 본문 — 동사 줄 | `command2.c:653-659` | 아니면 마지막 공백에서 잘라 그 앞이 본문. 공백이 없으면 `index = -1` |
| 빈 본문 | `command2.c:663-666` | `index == -1` 또는 본문 길이 0 → `뭘 말하고 싶으세요?` |
| 침묵 | `command2.c:667-670` | PSILNC → `말을 해 보았지만 이 방 밖의 사람들은 들리지 않는듯 하군요.` |
| 은신 해제·출력 | `command2.c:672-680` | PHIDDN 해제, PLECHO면 `당신은 "%s"라고 말합니다.`(아니면 `예. 좋습니다.`), 방에 `%M%j "%s"라고 말합니다.` |

#### 1.1.2 포트 현황 (develop `f2246ba9`, `PROTOCOL_VERSION` 53)

| 위치 | 현재 동작 |
|---|---|
| `packages/client/src/commandLine/tokenizeCommandLine.ts:38-41,80-82` | `isSpeech`(비공개)가 끝 글자 판정, 말하기 줄은 `{ verb: '말', args: [{ word: 소문자화한 줄 }] }` |
| `packages/client/src/commandLine/interpretCommandLine.ts:126-135` | `!` 시작 → passthrough, `parsed.verb === SPEECH_VERB` → passthrough, 그 뒤 감정표현 → 줄임말 → 채팅 → `HANDLERS` |
| `packages/client/src/commandLine/oracleVerbTable.ts:81-83` | `말`·`"`·`'` → `say` (`HANDLERS`에 `say` 없음 → passthrough) |
| `packages/client/src/commandLine/interpretChatCommand.ts` | 잡담·외쳐·표현·얘기·대답 동사를 동사 앞 원문(`chatHeadOf`)으로 해석, 빈 본문·상한 초과는 `CHAT_LOCAL_REJECT`로 로컬 거부. 머리 주석이 "말하기 채널은 기존 echo 경로(passthrough)에 남는다(#194 범위)"라고 적는다 |
| `packages/client/src/commandLine/useCommandQueue.ts`·`commandQueue.ts`·`expandAlias.ts` | 입력란 줄 → 대기열 → 차례가 오면 `expandAlias`(토크나이저 동사로 이름 비교, 말하기 줄이면 `말`) → `runCommandLine` → `interpretCommandLine`. 원본 순서와 같다 |
| `packages/client/src/App.tsx:247-253` | composer 활성 중 입력란 줄은 대기열·해석을 거치지 않고 `composer.submitLine`으로 간다 |
| `packages/client/src/components/SayInput.tsx`, `WsClient.say` | 별도 폼에서 `chat:message{channel:'say', text: 초안}`. `maxLength = CHAT_TEXT_MAX`, 빈 초안은 막는다 |
| `shared/src/protocol/chatCommands.ts:25-30` | `chat:message{channel: 'say'\|'yell'\|'pose', text: string(1..512), id?}` |
| `server/src/ws/handlers/chat.ts` | `normalizeChatText`(제어·서식 문자 제거, 앞뒤 공백 제거) → 빈 본문이면 `rule_rejected` `뭘 말하고 싶으세요?` → PSILNC면 침묵 문구 → 은신 해제 → 방 전달(`chat:said`). 원본 `command2.c:663-672` 순서 |

### 1.2 Purpose

명령 입력란에서 원본처럼 말할 수 있게 한다. `안녕하세요.`·`뭐해?`·`안녕 말`·`반가워 "`가 방 말하기로 나가고, 서버의 기존 say 판정·전파·로그 표시를 그대로 탄다. 줄임말 본문의 말하기 조각(`인사` = `안녕하세요.;북`)도 같은 경로로 말한다.

### 1.3 분할 결과 (Mergeable Unit Check)

| 기준 | 판정 |
|---|---|
| Independently deployable | 예 — 클라이언트만 바뀐다. 와이어·서버 판정은 `SayInput`이 이미 쓰고 있다 |
| Independently revertible | 예 — 되돌리면 말하기 줄이 `debug:echo`로 돌아갈 뿐 서버·저장에 흔적이 없다 |
| Independent of other PRs | 예 — 병행 room-bulletin-boards와 공유 파일은 `interpretCommandLine.ts` 하나이고 서로 다른 줄을 고친다(§3.6) |
| Coupling Rationale | 해당 없음 — 두 목표(G1·G2)는 같은 `say` handler 갈래의 두 본문 규칙이다 |

## 2. Goals

1. **G1 말하기 줄.** 끝 글자가 공백·`.`·`!`·`?`인 줄(`!`로 시작하지 않음)을 `chat:message{channel:'say', text: 줄.trim()}`로 보낸다. 끝 글자는 본문에 남는다(D3).
2. **G2 말 동사.** 마지막 단어가 `say` handler로 풀리는 줄(`말`·`"`·`'`)을 `chat:message{channel:'say', text: 동사 앞 원문}`으로 보낸다. 본문이 비면 `뭘 말하고 싶으세요?`, 상한을 넘으면 `너무 깁니다.`로 송신 없이 로컬 거부한다(D4·D5).

## 3. Architecture

### 3.1 구성 요소

줄 수 기준(B)은 develop `f2246ba9`의 `wc -l`이다.

| 파일 (새 = 새 파일) | B | 상한 | 변경 |
|---|---|---|---|
| `packages/client/src/commandLine/tokenizeCommandLine.ts` | 96 | B + 2 | `isSpeech`를 export한다(판정 단일 출처, D10). 동작 무변경 |
| `packages/client/src/commandLine/interpretCommandLine.ts` | 136 | B + 4 | `:128`의 `SPEECH_VERB` passthrough 줄을 `say` 갈래로 바꾼다(§3.2). `interpretChatCommand.js` import 블록(`:10-14`)에 `interpretSayCommand`, `tokenizeCommandLine.js` import(`:31`)에 `isSpeech`. 머리 주석 `:2` 갱신. **`HANDLERS` Map 리터럴(`:37-108`)은 diff 0** |
| `packages/client/src/commandLine/interpretChatCommand.ts` | 110 | B + 20 | `CHAT_LOCAL_REJECT.sayEmpty = '뭘 말하고 싶으세요?'`(`// command2.c:664`), `interpretSayCommand(text)` export, 머리 주석의 "말하기 채널은 passthrough" 줄 교체 |
| 새 `packages/client/src/commandLine/interpretCommandLine.say.test.ts` | — | < 250 | 원본 대조 표 테스트(§3.3, 행마다 `// <파일>:<줄>`) |
| 새 `packages/client/src/commandLine/interpretCommandLine.say.property.test.ts` | — | < 150 | fast-check property(§3.4) |
| 새 `packages/client/src/App.say.test.tsx` | — | < 250 | App 통합(§3.4) |
| `packages/client/src/commandLine/interpretCommandLine.test.ts` | 107 | B + 2 | passthrough 표의 `'사과 버려.'`·`'사과 버려 '`·`'사과 버려?'` 세 행을 지우고 머리 주석 `:1`의 "말하기" 단어를 뺀다(세 입력은 새 say 표 테스트로 옮긴다) |
| `packages/client/src/commandLine/interpretChatCommand.test.ts` | 88 | B + 4 | `:82-87` "말하기 줄은 passthrough" 블록을 say 명령 기대로 바꾼다(`안녕 잡담 ` → `'안녕 잡담'`, `안녕.` → `'안녕.'`, `철수 안녕 얘기?` → `'철수 안녕 얘기?'`) |
| `packages/client/src/commandLine/interpretAliasCommand.test.ts` | 92 | B + 2 | `:89-91` `줄.` 기대를 `chat:message{say, '줄.'}`로 |
| `packages/client/src/commandLine/interpretSocialAction.test.ts` | 72 | B + 2 | `:54-56` `웃어.` 기대를 `chat:message{say, '웃어.'}`로 |
| `packages/client/src/commandLine/interpretCommandLine.property.test.ts` | 145 | B + 0 | `:70` 주석의 "말하기 끝 글자는 passthrough라"를 "말하기 끝 글자는 say 갈래라"로 바꾸는 한 줄 교체만. 허용 거부 집합은 `CHAT_LOCAL_REJECT`를 이미 포함하므로 손대지 않는다 |
| `docs/specs/command-line-verbs.md` | 147 | B + 45 | §말하기 절 추가, §개요 판정 순서 문장, §남는 passthrough 표의 `#351` 행 삭제, Decisions 행 |
| `docs/specs/items-equipment.md` | 610 | B + 1 | `:550` 토크나이저 문단 "(말하기, passthrough)" → "(말하기, 방 말하기 — command-line-verbs.md §말하기)", `:552` "핸들러가 없는 동사·해석 못 한 동사·말하기와 첫 글자가 !인 줄은 passthrough다." 문장에서 "말하기와"를 빼고 말하기 갈래를 적는다 |
| `docs/specs/transport-protocol.md` | 905 | B + 2 | `:351` 입력란 채팅 문장에 `말`·`"`·`'`·말하기 줄과 `뭘 말하고 싶으세요?` 추가 |
| `docs/specs/transport-shell.md` | 164 | B + 1 | `:29` `CommandInput` 분기 설명에 "채팅·말하기는 `chat:*`" 보강 |
| `docs/specs/command-aliases.md` | 231 | B + 2 | `:168` 조각 해석 문단에 "말하기 조각은 방 말하기" 한 문장 |

새 파일은 테스트 포함 각각 400줄 미만이다.

### 3.2 해석 흐름

`interpretCommandLine`의 판정 순서(반복 `!` → 말하기 → 감정표현 → 줄임말 → 채팅 → `HANDLERS`)는 그대로이고, "말하기" 단계의 결과만 passthrough에서 `say` 갈래로 바뀐다(D2).

```
line
 ├─ line.startsWith('!')                          → passthrough (D8, 그대로)
 ├─ tokenizeCommandLine(line) → resolveVerbEntry(verb)
 ├─ entry.handler === 'say'                       → interpretSayCommand(body)
 │     body = isSpeech(line) ? line.trim()        (말하기 줄: 토크나이저 동사 '말' → say)
 │                           : chatHeadOf(line)   (동사 줄: 말 · " · ')
 ├─ entry.handler === 'action' / 'ply_aliases' / 채팅 / HANDLERS  (그대로)
```

`interpretSayCommand(text)`:

| 조건 | 결과 |
|---|---|
| `text === ''` | reject `CHAT_LOCAL_REJECT.sayEmpty` (`뭘 말하고 싶으세요?`) |
| `chat:message.text` 스키마(1~`CHAT_TEXT_MAX` UTF-16) 불통과 | reject `CHAT_LOCAL_REJECT.tooLong` (`너무 깁니다.`) |
| 그 밖 | `command({ type: 'chat:message', channel: 'say', text })` |

- 말하기 줄은 토크나이저가 동사 `말`을 돌려주고 `resolveVerbEntry('말')`이 정확 일치로 `say` 항목을 고르므로, 끝 글자 판정과 `말` 동사가 같은 갈래로 모인다. `"`·`'`도 정확 일치다. `say` 항목의 접두가 되는 다른 입력은 없다(세 항목 모두 한 글자).
- 본문은 원문에서 뽑는다 — 토크나이저 결과는 ASCII 소문자화돼 있어 쓰지 않는다(원본도 `fullstr`을 쓴다, `command1.c:460`).
- 서버는 `normalizeChatText`로 다시 정규화하고 빈 본문·침묵·은신 해제를 원본 순서로 판정한다(바꾸지 않음).

### 3.3 원본 대조 표

`interpretCommandLine.say.test.ts`의 표 행이다. 기대값의 `say(t)`는 `{ kind: 'command', command: { type: 'chat:message', channel: 'say', text: t } }`.

| 입력 | 원본 근거 | 원본 결과 | 포트 기대 |
|---|---|---|---|
| `안녕하세요.` | `command1.c:517`, `command2.c:651` | `"안녕하세요."` | `say('안녕하세요.')` |
| `뭐해?` / `와!` | 같음 | 끝 글자 포함 | `say('뭐해?')` / `say('와!')` |
| `안녕 ` | `command1.c:517`, `command2.c:651` | `"안녕 "` | `say('안녕')` (trim, 서버도 trim) |
| `Hello World.` | `command1.c:460`, `command2.c:674` | 대소문자 보존 | `say('Hello World.')` |
| `북.` | `command1.c:517` (동사 분리 전) | 이동 아님, 말하기 | `say('북.')` |
| `쥐 공격 ` | 같음 | 공격 아님, 말하기 | `say('쥐 공격')` (D11) |
| `웃어.` | 같음 | 감정표현 아님 | `say('웃어.')` |
| `안녕 잡담 ` | 같음 | 잡담 아님 | `say('안녕 잡담')` |
| `.` | `command2.c:651` | `"."` | `say('.')` |
| `안녕하세요 말` | `command2.c:653-659` | `"안녕하세요"` | `say('안녕하세요')` |
| `안녕 하세요 "` | `global.c:255`, `command2.c:653-659` | `"안녕 하세요"` | `say('안녕 하세요')` |
| `반가워 '` | `global.c:256` | `"반가워"` | `say('반가워')` |
| `HELLO 말` | `command1.c:460` | `"HELLO"` | `say('HELLO')` |
| `안녕. 말` | `command2.c:653-659` | `"안녕."` | `say('안녕.')` |
| `말` / `"` / `'` | `command2.c:663-664` (`index == -1`) | `뭘 말하고 싶으세요?` | reject `sayEmpty` |
| ` 말` | `command2.c:663-664` (길이 0) | 같음 | reject `sayEmpty` |
| `  말` | `command2.c:655-656` | `" "`을 방송 | reject `sayEmpty` (§3.7 차이) |
| ` ` (공백 하나) | `command2.c:651` | `" "`을 방송 | reject `sayEmpty` (§3.7 차이) |
| `가`×513 + `.` | `mstruct.h:89`, `command2.c:661` | 255바이트로 잘라 말함 | reject `tooLong` (D5) |
| `가`×512 + ` 말` | — | — | `say('가'×512)` (상한 경계) |
| `안녕;북.` | `alias.c:112-123` (줄임말 본문만 분할) | 한 발화 | `say('안녕;북.')` |
| `!안녕.` | `command1.c:449-453` | 직전 명령 반복 | passthrough (D8) |
| `"안녕` | `command1.c:612-616` | `이런 명령어는 없네요.` | passthrough (현행 유지) |
| `말해` | `command1.c:838-850` (입력이 더 길어 불일치) | 없는 명령 | passthrough (현행 유지) |

### 3.4 테스트 전략

- **원본 대조 표 테스트**(`interpretCommandLine.say.test.ts`): §3.3 전 행. 행마다 `// <파일>:<줄>` 주석.
- **경계**: 끝 글자 넷 각각, 공백만(` `·`   `), 말하기 끝 글자 + 다른 동사(`북.`·`쥐 공격 `·`웃어.`·`안녕 잡담 `·`철수 안녕 얘기?`·`줄.`) — 모두 말하기가 이긴다, 빈 본문(`말`·`"`·`'`·` 말`), 상한 512·513 UTF-16(서로게이트 쌍 `😀` 포함 한 행), 탭이 섞인 `안녕\t말`(탭은 공백이 아니므로 동사 `안녕\t말` → passthrough).
- **property**(`interpretCommandLine.say.property.test.ts`, fast-check):
  1. 임의 `fc.fullUnicodeString()` 본문 + 끝 글자 `' '|'.'|'!'|'?'`, `!`로 시작하지 않는 줄 → 결과는 `say(line.trim())`이거나 reject `{sayEmpty, tooLong}` — passthrough가 아니다.
  2. 임의 머리 + `' '` + `말|"|'`, 말하기 끝 글자로 끝나지 않는 줄 → `say(chatHeadOf 상당)` 또는 위 두 거부.
  3. 두 생성기 모두 `command`면 `clientCommandSchema.safeParse` 성공 — 서버가 같은 스키마로 검증하므로 정상 입력에서 `bad_payload`가 나지 않는다.
  4. 기존 `interpretCommandLine.property.test.ts`(임의 문자열·아이템·채팅 문장)는 무수정으로 통과한다 — 새 거부 문구 `sayEmpty`가 `CHAT_LOCAL_REJECT`에 들어가 허용 집합에 자동 포함된다.
- **App 통합**(`packages/client/src/App.say.test.tsx`, `packages/client/src/test/appHarness.testutil.ts` 사용):
  1. 입력란 `안녕하세요.` 제출 프레임이 `말 입력`(`SayInput`) `안녕하세요.` 제출 프레임과 같다(`{type:'chat:message', channel:'say', text:'안녕하세요.'}`).
  2. `안녕 말` → `text: '안녕'`. `말` → 프레임 없음, 오류 배너 `뭘 말하고 싶으세요?`.
  3. 줄임말 `인사` = `안녕하세요.;북`: `인사` 제출 → `chat:message` 즉시, `world:move{북}` 100ms 뒤(가짜 타이머).
  4. 이름이 `말`인 줄임말이 있으면 말하기 줄이 줄임말로 펼쳐진다(원본 `alias.c:107`과 같음).
  5. composer 활성(우편 쓰기 허락 이벤트 수신 뒤) 중 `안녕.` → `chat:message`를 보내지 않고 편지 줄이 된다.
- 서버·shared 테스트는 바뀌지 않는다.

### 3.5 바꾸지 않는 것

`packages/shared/**`(와이어·`version.ts`), `packages/server/**`, `App.tsx`, `components/CommandInput.tsx`·`components/SayInput.tsx`, `transport/wsClient.ts`, `commandLine/` 의 `oracleVerbTable.ts`·`resolveVerb.ts`·`expandAlias.ts`·`commandQueue.ts`·`useCommandQueue.ts`·`composer.ts`·`composerMail.ts`·`useComposer.ts`·다른 `interpret*Command.ts`, `components/describe*.ts`, `e2e/`, `legacy/muhan`, `data/world`, `packages/port`. §3.1 허용 목록 밖 기존 테스트 파일은 diff 0이다.

### 3.6 병행 토픽 경계 (room-bulletin-boards)

room-bulletin-boards(구현 중, `PROTOCOL_VERSION` 54 예정)는 `interpretCommandLine.ts`에 import 1줄(`interpretMailCommand` import `:21` 바로 뒤)과 `HANDLERS`의 `['postdelete', …]` 행(`:107`) 바로 뒤 3행을 더하고, `composer.ts`에 board 갈래를 더하며 `App.tsx`·`CommandInput.tsx`·`tokenizeCommandLine.ts`·`useComposer.ts`를 동결한다.

- 이 토픽은 `interpretCommandLine.ts`의 머리 주석(`:1-6`), `interpretChatCommand.js` import 블록(`:10-14`), `tokenizeCommandLine.js` import(`:31`), 말하기 줄(`:128`)만 고친다. 게시판의 두 자리와 hunk가 겹치지 않는다.
- `composer.ts`·`App.tsx`·`CommandInput.tsx`·`useComposer.ts`는 건드리지 않는다(D7·D9).
- `tokenizeCommandLine.ts`는 `isSpeech` export 한 줄만 바꾼다. 게시판의 동결 검사는 merge-base 기준이므로, 이 토픽이 먼저 병합되면 게시판 브랜치가 develop을 병합한 뒤 기준이 옮겨져 걸리지 않는다. 게시판이 먼저 병합돼도 충돌하지 않는다.
- 와이어를 바꾸지 않으므로 `PROTOCOL_VERSION` 재번호 충돌이 없다.

### 3.7 원본과의 차이

- **공백만 남는 본문**: 원본은 `  말`·` `(공백만인 줄)에서 공백 한 칸을 방에 말한다(`command2.c:651,655`). 포트 서버는 본문을 정규화해 빈 본문으로 거부하므로, 입력란은 trim 뒤 빈 본문을 같은 문구(`뭘 말하고 싶으세요?`)로 로컬 거부한다.
- **앞뒤 공백**: 원본은 `안녕 `의 끝 공백까지 본문에 넣는다. 포트는 trim해서 보낸다 — 서버도 trim하므로 보이는 결과는 같다.
- **상한**: 원본은 `fullstr` 255바이트에서 조용히 자른다. 포트는 와이어 상한(512 UTF-16)을 넘으면 자르지 않고 `너무 깁니다.`로 거부한다(채팅 동사 선례, transport-protocol.md 입력란 채팅 문장).
- **화자 확인 문구**: 원본 `당신은 "<본문>"라고 말합니다.`·`예. 좋습니다.`(PLECHO)는 포트에서 서버가 돌려준 `chat:said`의 `[말]` 로그 행으로 보인다 — 기존 `SayInput` 경로와 같고 이 토픽이 바꾸지 않는다.
- **composer 열리기 전 틈**: 원본은 편지 쓰기 명령이 입력 함수(`io->fn`)를 같은 루프에서 바꾸므로 다음 줄이 곧장 편지 줄이다. 포트 composer는 서버의 쓰기 허락 이벤트로 열리므로, 그 사이에 친 `.`·`안녕.`은 말하기로 나간다(지금은 `debug:echo`로 나간다). composer 흐름은 이 토픽 범위가 아니다(D7).

## 4. Decisions

| Item | Decision | Rationale |
|---|---|---|
| D1 와이어 | 입력란 말하기는 `SayInput`과 같은 `chat:message{channel:'say', text}`를 보낸다. 새 명령·필드를 만들지 않는다 | 서버 `chat` 핸들러가 원본 `say` 판정 순서(빈 본문 → PSILNC → 은신 해제 → 전달, `command2.c:663-680`)를 이미 구현했고 `SayInput`이 쓰고 있다. 같은 프레임이면 결과·로그 표시가 두 경로에서 같다 |
| D2 판정 위치 | 끝 글자 판정은 토크나이저의 기존 판정(줄 전체, 동사 분리 전)을 그대로 쓰고, 해석 진입점의 "말하기" 단계(`:128`)를 `say` handler 갈래로 바꾼다. 말하기 줄(동사 `말`)과 `말`·`"`·`'` 동사 줄이 이 한 갈래로 모인다. `HANDLERS`에 `say` 행을 넣지 않는다 | 원본은 `parse`가 토크나이즈 전에 끝 글자를 보고(`command1.c:516-520`) 동사 표의 `say`로 보낸다(`global.c:254-256`). 판정 순서에서 말하기가 감정표현·채팅보다 앞이어야 `웃어.`·`안녕 잡담 `이 말하기가 된다. `HANDLERS` 핸들러는 `parsed`만 받아 원문 본문을 쓸 수 없고, 병행 토픽의 `HANDLERS` 자리와 겹치지 않는다 |
| D3 본문 | 말하기 줄은 줄 전체를 trim한 값(끝 글자 포함), 동사 줄은 `chatHeadOf(line)`(마지막 공백 앞, 앞뒤 공백 제거)을 본문으로 쓴다. 둘 다 소문자화 전 원문이다 | 원본은 말하기 줄에서 `index = len`이라 끝 글자까지 본문이고(`command2.c:651-652`), 동사 줄은 마지막 공백 앞이다(`:653-659`). 둘 다 `fullstr`(소문자화 전, `command1.c:460`)이다. trim은 서버 `normalizeChatText`와 같은 결과이고 채팅 동사의 `chatHeadOf` 선례와 맞는다 |
| D4 빈 본문 | 본문이 `''`이면 `뭘 말하고 싶으세요?`로 송신 없이 로컬 거부한다. 문구는 `CHAT_LOCAL_REJECT.sayEmpty`에 둔다 | 와이어 `text`는 `min(1)`이라 빈 본문을 보내면 `bad_payload`다(#264 D6 관례). 문구는 원본 `command2.c:664`이고 서버 `ROOM_CHAT_MESSAGES.sayEmpty`와 같다. `CHAT_LOCAL_REJECT`에 두면 기존 property 허용 집합에 자동으로 들어간다 |
| D5 상한 | 본문이 `chat:message.text` 스키마(512 UTF-16)를 넘으면 자르지 않고 `너무 깁니다.`(`CHAT_LOCAL_REJECT.tooLong`)로 거부한다 | 채팅 동사 입력란의 기존 규칙(상한 초과는 송신 없이 거부, shared 스키마로 판정)과 같다. 잘라 보내면 사용자가 모르는 사이 말이 바뀐다 |
| D6 줄임말·대기열 순서 | 바꾸지 않는다. 입력란 줄 → 대기열 → `expandAlias`(이름 비교는 토크나이저 동사, 말하기 줄이면 `말`) → 조각마다 `interpretCommandLine`. 사용자 줄은 `;`로 나누지 않는다 | 원본은 `alias_cmd`가 `process_cmd`보다 먼저이고(`command1.c:469`) 말하기 줄의 `str[0]`이 `"말"`이라 이름 `말`인 줄임말이 말하기를 가로챈다(`alias.c:107`). 줄임말 본문만 `;`로 나누고(`alias.c:112-123`) 펼친 조각은 `parse`로 말하기 판정을 다시 받는다(`io.c:773-778`). 포트가 이미 이 순서다(command-aliases.md §3.4·D11·D12) |
| D7 composer 우선 | composer 활성 중 입력란 줄은 지금처럼 composer가 가져간다 — 말하기 판정을 하지 않는다 | 원본은 편지 작성 중 입력 함수가 편집기로 바뀌어 `command`·`parse`를 타지 않는다. `.`은 편지 끝 표시라 말하기로 새면 안 된다. `App.tsx` 분기를 그대로 둔다 |
| D8 `!` 줄 | `!`로 시작하는 줄은 끝 글자와 무관하게 passthrough 그대로다 | 포트에 `!` 반복이 없다(command-aliases D9). 원본은 반복을 펼친 뒤 판정하므로(`command1.c:447-462`) 펼치지 않은 줄을 말하기로 보내면 원본과 다른 본문이 나간다 |
| D9 `SayInput` | 남긴다. 동작·위치를 바꾸지 않는다 | 제거는 #62 화면 정리의 결정이고 `App.tsx`·`world-view.md` 배치·기존 테스트를 함께 바꿔야 한다. `App.tsx`는 병행 room-bulletin-boards가 동결한 파일이다. 남겨도 두 경로가 같은 프레임을 보내므로 결과가 갈리지 않는다. `SayInput`은 끝 글자 판정·줄임말 없이 초안 전체를 말하는 직송 경로로 남는다 |
| D10 모듈 배치 | `interpretSayCommand(text)`와 `sayEmpty` 문구는 `interpretChatCommand.ts`에, 본문 선택(말하기 줄/동사 줄)은 `interpretCommandLine.ts`에 둔다. 끝 글자 판정은 `tokenizeCommandLine.ts`의 `isSpeech`를 export해 함께 쓴다 | 말하기는 채팅 동사와 같은 본문 스키마·거부 문구 표를 쓴다. `chatHeadOf`가 진입점에 있으므로 본문 선택도 진입점에 둔다. 끝 글자 집합을 두 곳에 두면 한쪽만 바뀔 수 있다 |
| D11 끝 공백 줄 | 끝이 공백인 줄도 말하기다. 입력란은 줄을 trim하지 않는다 | 원본 그대로다(`io.c:787-800`은 공백을 다듬지 않고 `command1.c:517`이 `' '`를 말하기 끝 글자로 본다). 줄임말 조각 규칙(command-aliases §3.4 "끝이 공백인 조각은 말하기가 된다")도 이 판정에 기대고 있다 |
| D12 와이어·서버 무변경 | shared·server·`PROTOCOL_VERSION`을 바꾸지 않는다 | D1. 클라이언트만 배포·되돌림하면 된다 |
| D13 병행 토픽 경계 | `interpretCommandLine.ts`는 머리 주석·import 두 자리·`:128`만 고치고 `HANDLERS` 리터럴은 diff 0. `composer.ts`·`App.tsx`·`CommandInput.tsx`·`useComposer.ts`는 무변경 | room-bulletin-boards가 `HANDLERS` mail 행 뒤·mail import 뒤를 쓰고 composer·`App.tsx`를 동결한다(§3.6). hunk가 겹치지 않아 병합 순서와 무관하다 |
| D14 기준 문서 | 규칙은 `command-line-verbs.md`에 §말하기 절로 두고 남는 passthrough 표에서 `#351` 행을 지운다. `items-equipment.md`·`transport-protocol.md`·`transport-shell.md`·`command-aliases.md`는 한두 줄만 고친다 | `command-line-verbs.md`가 입력란 동사 규칙과 passthrough 진행 대조(#206)를 한 곳에 모은 문서다. 다른 문서의 "말하기는 passthrough" 문장이 남으면 서로 어긋난다 |

## 5. Non-goals

- **`SayInput` 제거·입력란 통합 UI** — #62 화면 정리(D9).
- **`!` 반복** — command-aliases D9 범위 밖 그대로(D8).
- **composer 열림 시점** — 쓰기 허락 이벤트 전에 친 줄이 해석되는 틈(§3.7)은 우편·게시판 composer 흐름의 문제다.
- **서버 말하기 판정·문구·표시** — 빈 본문·침묵·은신 해제·`chat:said` 로그 행(`[말]`)과 원본 화자 확인 문구(`당신은 "…"라고 말합니다.`)의 차이는 바꾸지 않는다.
- **원본 앞머리 `"`·`'` 형식**(`"안녕`) — 원본에도 없는 형식이라 passthrough 그대로다.
- **모르는 동사 문구**(`이런 명령어는 없네요.`)·passthrough의 `debug:echo` 경로 자체.
- **다른 passthrough 동사** — command-line-verbs.md §남는 passthrough 동사의 다른 행.

## 6. Open Questions

남은 미결 질문은 없다. 이슈의 세 질문 — 말하기 줄을 `chat:message{say}`로 보낼지(D1), 줄임말·대기열을 거치는지(D6), `SayInput`을 남길지(D9) — 는 결정 표에서 정했다.

## 7. Related Documents

- 기준 문서: `docs/specs/command-line-verbs.md`(§개요 판정 순서·§남는 passthrough 동사), `docs/specs/items-equipment.md`(§텍스트 입력 토크나이저), `docs/specs/command-aliases.md`(§3.4 줄임말 해석·D9·D11·D12), `docs/specs/transport-protocol.md`(`chat:message`·입력란 채팅 로컬 거부), `docs/specs/freechat-permission-seam.md`(방 채널 판정 순서), `docs/specs/transport-shell.md`(`CommandInput`·`SayInput`), `docs/specs/world-view.md`(`SayInput` 배치), `docs/specs/mail.md`(composer)
- 병행 토픽: `docs/topics/room-bulletin-boards/implementation-plan.md`(공유 파일 경계, Story 8·9)
- 선례 스펙: `git show b69c55da:docs/topics/command-line-core-verbs/spec.md`
- 원본: `legacy/muhan/src/io.c:771-812`, `command1.c:447-470,505-580,589-635,838-850`, `alias.c:97-131`, `global.c:254-256`, `command2.c:639-685`, `mstruct.h:89`
- 이슈: #351, #62, #342, #206, #37
