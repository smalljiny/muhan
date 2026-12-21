# Implementation Plan: command-line-say

## Overview

이 계획은 이슈 #351(#62 하위)을 닫는다. 명령 입력란(`CommandInput`)에 친 말하기 줄 — 끝 글자가 공백·`.`·`!`·`?`인 줄과 마지막 단어가 `말`·`"`·`'`인 줄 — 을 원본 판정(`command1.c:516-520`, `command2.c:650-666`)대로 방 말하기 와이어 `chat:message{channel:'say'}`로 보낸다. 지금은 두 경우 모두 `passthrough`(`debug:echo`)로 끝난다. 와이어와 서버 판정(빈 본문·침묵·은신 해제)은 말 입력란(`SayInput`)이 이미 쓰는 경로를 그대로 타므로 클라이언트 세 파일(`tokenizeCommandLine.ts`·`interpretChatCommand.ts`·`interpretCommandLine.ts`)만 바뀌고 `PROTOCOL_VERSION`은 그대로다(D1·D12). 줄임말·대기열·composer·`!` 반복의 처리 순서는 바꾸지 않고(D6~D8), `SayInput`은 남긴다(D9). 순서는 다음과 같다.

1. 해석 갈래 구현과 원본 대조 표 테스트(동작 변경과 기존 테스트 기대값 갱신을 한 커밋에 둔다).
2. fast-check property(말하기 줄·말 동사 줄이 passthrough가 아니고, 명령이면 와이어 스키마를 통과한다).
3. App 통합 테스트(`SayInput`과 같은 프레임, 줄임말 가로채기·조각, composer 우선, `;` 미분할).
4. 기준 문서.

Story 순서의 근거:
- Story 1이 동작을 바꾸는 순간 기존 단언 다섯 곳(스펙 §3.1 허용 목록)이 깨지므로 구현·새 표 테스트·기존 기대값 갱신을 한 커밋에 묶는다.
- Story 2·3은 Story 1의 공개 동작만 쓰는 테스트 Story다. 이미 구현된 동작이라 RED를 보이려면 say 갈래를 잠시 되돌려 새 테스트가 실패하는지 확인한다(각 Story의 Task에 절차를 둔다).
- 문서(Story 4)는 구현이 확정된 뒤에 둔다.

## Spec Reference
> Based on: `docs/topics/command-line-say/spec.md` (develop `c543eb06` 확정, 결정 D1~D14, Open Questions 없음)
>
> 스펙의 줄 번호·줄 수(B)는 develop `f2246ba9`(`PROTOCOL_VERSION` 53) 기준이다. `c543eb06`은 스펙 커밋만 더해 코드·`docs/specs/` 줄 번호가 같다. 각 Task 첫 단계에서 `grep -nE`로 위치를 다시 찾는다.

## Implementation Prerequisites

| Prerequisite | PR | Status |
|---|---|---|
| command-line-core-verbs(#342) — `HANDLERS` 핵심 동사 행, `docs/specs/command-line-verbs.md` §남는 passthrough 동사 | #352 | merged |
| command-aliases(#206) — 명령 대기열·`expandAlias`(이름 비교는 토크나이저 동사) | #337 | merged |
| chat-channels-and-tell — `interpretChatCommand.ts`·`CHAT_LOCAL_REJECT`·`chatHeadOf` | — | merged |
| post-office-mail(#37 3a) — composer, `App.mail.test.tsx`의 쓰기 허락 흐름 | #353 | merged |

- **병행 토픽 경계(D13, 스펙 §3.6)**:
  - room-bulletin-boards(구현 중): `interpretCommandLine.ts`의 `interpretMailCommand` import 줄 바로 뒤 import 1줄과 `HANDLERS`의 `['postdelete', …]` 행 바로 뒤 3행, `composer.ts` 게시판 갈래, `App.tsx`·`CommandInput.tsx`·`tokenizeCommandLine.ts`·`useComposer.ts` 동결. 문서는 `items-equipment.md:531`·`:554`, `command-line-verbs.md` 남는 passthrough 표의 `room-bulletin-boards` 행.
  - exit-prefix-go-command(스펙 리뷰 중): `HANDLERS`의 `['move', …]` 행 바로 뒤 1행, `interpretCommandLine.test.ts:87`(`'사과 가'`) 단언, `command-line-verbs.md` 남는 passthrough 표의 `#350` 행.
  - 이 토픽의 자리: `interpretCommandLine.ts`의 머리 주석(`:1-6`), `interpretChatCommand.js` import 블록(`:10-14`), `tokenizeCommandLine.js` import(`:31`), 말하기 줄(`:128`)과 그 갈래가 옮겨 갈 `handlerName` 계산 줄(`:130`) 바로 뒤 한 자리. `HANDLERS` 리터럴(`:37-108`)은 diff 0. `App.tsx`·`useComposer.ts`·`composer.ts`·`SayInput.tsx`·`CommandInput.tsx`는 무변경.
  - 문서 인접 hunk: `command-line-verbs.md`의 `#350` 행(:111, exit-prefix-go-command가 지움)과 `#351` 행(:112, 이 토픽이 지움)이 붙어 있어 나중에 병합하는 쪽에 텍스트 충돌이 날 수 있다. 충돌하면 두 행을 모두 지운 결과로 푼다. `items-equipment.md`는 이 토픽 `:550`·`:552`, 게시판 `:554`로 사이에 변경 없는 줄(`:553`)이 있다.

## 공통 지침 (모든 Story)

- **기준 커밋**: `BASE=$(git merge-base origin/develop HEAD)`. develop을 병합하면 다시 계산한다.
- **와이어·서버 무변경(D12)**: 각 Story 커밋 전에 다음 두 명령이 exit 0이고 출력이 없다.
  ```bash
  git diff --exit-code --name-only "$BASE" -- packages/shared packages/server
  git diff --exit-code "$BASE" -- packages/shared/src/protocol/version.ts
  ```
- **동결 파일 diff 0(스펙 §3.5·D13)**: 각 Story 커밋 전에 다음 명령이 exit 0이고 출력이 없다.
  ```bash
  git diff --exit-code --name-only "$BASE" -- packages/client/src/App.tsx packages/client/src/components packages/client/src/transport packages/client/src/commandLine/oracleVerbTable.ts packages/client/src/commandLine/resolveVerb.ts packages/client/src/commandLine/expandAlias.ts packages/client/src/commandLine/commandQueue.ts packages/client/src/commandLine/useCommandQueue.ts packages/client/src/commandLine/composer.ts packages/client/src/commandLine/composerMail.ts packages/client/src/commandLine/useComposer.ts packages/client/e2e legacy/muhan data/world packages/port
  ```
- **바뀌는 경로 허용 목록**: 스테이징(`git add`) 뒤 다음 명령이 exit 1이고 출력이 없다(허용 목록 밖 경로가 하나도 없다 — 다른 `interpret*Command.ts`도 여기서 걸린다). 각 Story가 실제로 더하는 경로는 Story 본문에 적는다.
  ```bash
  git diff --name-only "$BASE" | grep -vE '^(packages/client/src/commandLine/(tokenizeCommandLine|interpretCommandLine|interpretChatCommand)\.ts|packages/client/src/commandLine/interpretCommandLine\.say(\.property)?\.test\.ts|packages/client/src/App\.say\.test\.tsx|packages/client/src/commandLine/(interpretCommandLine|interpretChatCommand|interpretAliasCommand|interpretSocialAction|interpretCommandLine\.property)\.test\.ts|docs/specs/(command-line-verbs|items-equipment|transport-protocol|transport-shell|command-aliases)\.md|docs/topics/command-line-say/.*)$'
  ```
- **`HANDLERS` 리터럴 diff 0(D13)**: 각 Story 커밋 전에 다음 명령이 exit 0이고 출력이 없다.
  ```bash
  diff <(git show "$BASE":packages/client/src/commandLine/interpretCommandLine.ts | sed -n '/^const HANDLERS/,/^])/p') <(sed -n '/^const HANDLERS/,/^])/p' packages/client/src/commandLine/interpretCommandLine.ts)
  ```
- **`interpretCommandLine.ts` 지운·바꾼 줄**: 지운 줄은 머리 주석 `:2`, import `:31`, 말하기 줄 `:128`뿐이다. 다음 첫 명령은 3 이하를 출력하고, 둘째 명령은 exit 1이고 출력이 없다.
  ```bash
  git diff -U0 "$BASE" -- packages/client/src/commandLine/interpretCommandLine.ts | grep -cE '^-[^-]'
  git diff -U0 "$BASE" -- packages/client/src/commandLine/interpretCommandLine.ts | grep -E '^-[^-]' | grep -vE '말하기|SPEECH_VERB'
  ```
- **기존 테스트 파일 원칙**: 기존 테스트 파일은 스펙 §3.1 허용 목록 다섯 파일(`interpretCommandLine.test.ts`·`interpretChatCommand.test.ts`·`interpretAliasCommand.test.ts`·`interpretSocialAction.test.ts`·`interpretCommandLine.property.test.ts`)만, 적힌 사유로만, Story 1에서만 바꾼다. 판정은 BASE 기준이다 — 커밋 직전 다음 출력이 허용 목록의 부분집합이다.
  ```bash
  git diff --diff-filter=M --name-only "$BASE" -- '*.test.ts' '*.test.tsx' '*.testutil.ts'
  ```
  Story 2~4에서는 같은 명령의 출력이 Story 1 직후와 같고, `git diff --diff-filter=M --name-only HEAD -- '*.test.ts' '*.test.tsx' '*.testutil.ts'`(그 Story 안의 기존 테스트 수정)의 출력이 없다. 허용 목록 안 파일은 Story 1 보고서에 `파일 | 바꾼 줄 수 | 사유` 표로 남긴다.
- **상한 근접 파일 줄 수(스펙 §3.1)**: T1.1에서 다음 명령의 값을 파일별 기준값 B로 Story 1 보고서에 적는다.
  ```bash
  wc -l packages/client/src/commandLine/tokenizeCommandLine.ts packages/client/src/commandLine/interpretCommandLine.ts packages/client/src/commandLine/interpretChatCommand.ts packages/client/src/commandLine/interpretCommandLine.test.ts packages/client/src/commandLine/interpretChatCommand.test.ts packages/client/src/commandLine/interpretAliasCommand.test.ts packages/client/src/commandLine/interpretSocialAction.test.ts packages/client/src/commandLine/interpretCommandLine.property.test.ts docs/specs/command-line-verbs.md docs/specs/items-equipment.md docs/specs/transport-protocol.md docs/specs/transport-shell.md docs/specs/command-aliases.md
  ```
  - 참고값(`f2246ba9`): `tokenizeCommandLine.ts` 96, `interpretCommandLine.ts` 136, `interpretChatCommand.ts` 110, `interpretCommandLine.test.ts` 107, `interpretChatCommand.test.ts` 88, `interpretAliasCommand.test.ts` 92, `interpretSocialAction.test.ts` 72, `interpretCommandLine.property.test.ts` 145, `command-line-verbs.md` 147, `items-equipment.md` 610, `transport-protocol.md` 905, `transport-shell.md` 164, `command-aliases.md` 231.
  - 모든 Story 끝에서: `tokenizeCommandLine.ts` ≤ B + 2, `interpretCommandLine.ts` ≤ B + 4, `interpretChatCommand.ts` ≤ B + 20, `interpretCommandLine.test.ts` ≤ B + 2, `interpretChatCommand.test.ts` ≤ B + 4, `interpretAliasCommand.test.ts` ≤ B + 2, `interpretSocialAction.test.ts` ≤ B + 2, `interpretCommandLine.property.test.ts` = B, `command-line-verbs.md` ≤ B + 45, `items-equipment.md` ≤ B + 1, `transport-protocol.md` ≤ B + 2, `transport-shell.md` ≤ B + 1, `command-aliases.md` ≤ B + 2.
  - 이 토픽이 바꾸는 모든 파일은 800줄 미만이다. 예외: 이미 800을 넘은 `transport-protocol.md`(905)는 위 증분 상한만 적용한다.
  - **새 파일은 테스트 포함 각각 400줄 미만**이고, 스펙 상한을 따른다: `interpretCommandLine.say.test.ts` < 250, `interpretCommandLine.say.property.test.ts` < 150, `App.say.test.tsx` < 250. 점검: `git diff --name-only --diff-filter=A "$BASE" | grep -vE '^docs/topics/' | xargs wc -l`의 각 값이 400 미만이다.
  - Story 보고서마다 바뀐 파일의 값을 적는다. develop을 병합해 B가 바뀌면(예: room-bulletin-boards가 먼저 병합돼 `interpretCommandLine.ts`가 늘어남) 병합 직후 값을 새 B로 적는다.
- **prettier는 바꾼 줄만**: 기존 파일 전체에 prettier를 적용하지 않는다(`prettier --write <기존 파일>` 금지). 편집 훅이 포맷한 결과도 `git diff -U0 <file>`로 확인하고, 손대지 않은 영역에 hunk가 생겼으면 되돌린다. 새 파일은 전체 포맷해도 된다(`printWidth` 100).
- **grep은 `-E`**: 완료 기준과 Task의 grep은 `grep -nE`·`-rnE`·`-cE`로 쓴다. 도구에 넘기는 glob은 작은따옴표로 감싼다. 0건을 기대하는 기준은 exit 1과 빈 출력을 함께 확인한다.
- **원본 대조 표 테스트**: 원문 판정·문구를 단언하는 표 테스트는 행마다 원본 위치(`// command1.c:<줄>`·`// command2.c:<줄>`·`// global.c:<줄>`·`// alias.c:<줄>`·`// io.c:<줄>`·`// mstruct.h:<줄>` 주석)를 두고 기대값을 리터럴로 적는다(구현 상수 `CHAT_LOCAL_REJECT`를 import해 기대값을 만들지 않는다). 원문은 다음 출력에서 옮기고, 쓴 구간을 Story 1 보고서에 붙인다.
  ```bash
  iconv -f euc-kr -t utf-8 -c legacy/muhan/src/command1.c | sed -n '445,470p;505,530p;589,616p;838,850p'
  iconv -f euc-kr -t utf-8 -c legacy/muhan/src/command2.c | sed -n '639,685p'
  iconv -f euc-kr -t utf-8 -c legacy/muhan/src/global.c | sed -n '254,256p'
  iconv -f euc-kr -t utf-8 -c legacy/muhan/src/alias.c | sed -n '97,131p'
  iconv -f euc-kr -t utf-8 -c legacy/muhan/src/io.c | sed -n '771,812p'
  iconv -f euc-kr -t utf-8 -c legacy/muhan/src/mstruct.h | sed -n '89p'
  ```
- **테스트 실행**: 파일 단위는 `pnpm --filter client exec vitest run <파일…>`, 전체는 `pnpm --filter client test`·`pnpm --filter client type-check`·`pnpm --filter client lint`.
- **커밋 메시지**: 한국어, 본문 끝에 `Closes #351`을 둔다.

## Story List

### [x] Story 1: 입력란 말하기 갈래와 원본 대조 표 테스트
- **Type**: tdd
- **Goal**: 말하기 줄(끝 글자 공백·`.`·`!`·`?`)과 `말`·`"`·`'` 동사 줄을 해석 진입점의 한 `say` 갈래로 모아 `chat:message{channel:'say'}`로 보내고, 빈 본문·상한 초과를 송신 없이 로컬 거부한다(G1·G2, D2~D5·D8·D10·D11).
- **Tasks**:
  - [x] T1.1 — Record line baselines, oracle excerpts, and parallel-topic overlap
    - 공통 지침의 `wc -l` 결과(B)를 Story 1 보고서에 적는다.
    - 공통 지침의 iconv 출력에서 스펙 §1.1.1 표의 줄(`command1.c:449-453·460-462·516-520·521-527·838-850`, `command2.c:650-666`, `global.c:254-256`, `alias.c:107·112-123`, `mstruct.h:89`)을 확인해 보고서에 붙인다. 스펙 줄 번호와 다르면 실제 줄로 적고 표 테스트 주석도 실제 줄을 쓴다.
    - `ls docs/topics`와 `git worktree list`로 진행 중 토픽을 찾아, 각 계획·스펙의 동결 목록에 이 토픽이 바꾸는 파일(공통 지침 허용 목록)이 있는지 `파일 | 토픽 | 그쪽 처리 | 이 토픽 처리` 표로 적는다. room-bulletin-boards의 `tokenizeCommandLine.ts` 동결은 merge-base 기준이라 걸리지 않는다고(스펙 §3.6) 적는다. 그 밖의 겹침이 있으면 멈추고 알린다.
  - [x] T1.2 — Write failing oracle table tests in interpretCommandLine.say.test.ts
    - 새 `packages/client/src/commandLine/interpretCommandLine.say.test.ts`(< 250). 기대값 헬퍼 `say(t)` = `{ kind: 'command', command: { type: 'chat:message', channel: 'say', text: t } }`, 거부 기대값은 리터럴 `{ kind: 'reject', message: '뭘 말하고 싶으세요?' }`(`// command2.c:664`)·`'너무 깁니다.'`(`// 포트 문구 — 채팅 동사 상한 거부 선례`).
    - 스펙 §3.3 표의 모든 행을 `it.each` 표로, 원본 근거가 있는 행마다 `// <파일>:<줄>` 주석: `안녕하세요.`·`뭐해?`·`와!`·`안녕 `(→ `'안녕'`)·`Hello World.`·`북.`·`쥐 공격 `·`웃어.`·`안녕 잡담 `·`.`·`안녕하세요 말`·`안녕 하세요 "`·`반가워 '`·`HELLO 말`·`안녕. 말`·`말`·`"`·`'`·` 말`·`  말`·` `·`가`×513 + `.`·`가`×512 + ` 말`(원본 근거 없음, `// 포트 상한 경계`)·`안녕;북.`·`!안녕.`(passthrough)·`"안녕`(passthrough)·`말해`(passthrough).
    - 경계(스펙 §3.4) 추가 행:
      - 끝 글자 넷 각각을 같은 본문으로: `안녕 `·`안녕.`·`안녕!`·`안녕?`.
      - 공백만: ` `·`   ` → `sayEmpty`.
      - 명령과 같은 동사로 끝나는 말하기 줄 — 말하기가 이긴다: `북.`·`쥐 공격 `·`웃어.`·`안녕 잡담 `·`철수 안녕 얘기?`·`줄.`·`사과 버려.`·`사과 버려 `·`사과 버려?`(마지막 셋은 `interpretCommandLine.test.ts`에서 옮겨 온 입력).
      - 빈 본문: `말`·`"`·`'`·` 말` → `sayEmpty`.
      - 상한 512·513(UTF-16): 말하기 줄 `'가'.repeat(511) + '.'` → say(512자), `'가'.repeat(512) + '.'` → `tooLong`; 동사 줄 `'가'.repeat(512) + ' 말'` → say, `'가'.repeat(513) + ' 말'` → `tooLong`; 서로게이트 쌍 `'😀'.repeat(256) + ' 말'` → say(UTF-16 512), `'😀'.repeat(256) + '가 말'` → `tooLong`.
      - 탭: `'안녕\t말'` → passthrough(탭은 동사 분리 공백이 아니다).
    - `pnpm --filter client exec vitest run src/commandLine/interpretCommandLine.say.test.ts`가 say 기대 행에서 실패함(RED)을 확인한다.
  - [x] T1.3 — Export isSpeech from tokenizeCommandLine without behavior change
    - `function isSpeech` → `export function isSpeech`(D10, 판정 단일 출처). `SPEECH_VERB` 주석(`:18`)의 "해석 진입점이 passthrough 판정에 쓴다"를 현재 쓰임(말하기 줄의 동사)으로 한 줄 교체한다. 줄 수 증가 ≤ 2, 그 밖 줄 diff 0.
  - [x] T1.4 — Add sayEmpty and interpretSayCommand to interpretChatCommand.ts
    - `CHAT_LOCAL_REJECT`에 `sayEmpty: '뭘 말하고 싶으세요?'`를 더하고 같은 줄 또는 바로 위 주석에 `// command2.c:664`.
    - 상한 스키마는 `chatMessageCommandSchema.shape.text`를 쓴다(스펙 §3.2 "`chat:message.text` 스키마"). shared import 블록에 `chatMessageCommandSchema`를 더한다.
    - `export function interpretSayCommand(text: string): CommandLineInterpretation`: `''` → reject `sayEmpty`, 스키마 불통과 → reject `tooLong`, 그 밖 → `command({ type: 'chat:message', channel: 'say', text })`. 던지지 않는다.
    - 머리 주석 `:8` "말하기 채널은 기존 echo 경로(passthrough)에 남는다(#194 범위)"를 "말하기(말·\"·'·말하기 줄)는 진입점이 본문을 골라 `interpretSayCommand`로 넘긴다" 취지의 줄로 교체한다.
  - [x] T1.5 — Route say handler lines to interpretSayCommand in interpretCommandLine
    - `:128` `if (parsed.verb === SPEECH_VERB) return PASSTHROUGH`를 지우고, `handlerName` 계산 줄(`:130`) 바로 뒤에 `say` 갈래를 둔다: `entry?.handler === 'say'`이면 `interpretSayCommand(isSpeech(line) ? line.trim() : chatHeadOf(line))`. 감정표현(`action`) 판정보다 앞이다(D2 판정 순서 유지). `HANDLERS`에 `say` 행을 넣지 않는다.
    - import: `:10-14` 블록에 `interpretSayCommand`를 더하고, `:31`의 `SPEECH_VERB`를 `isSpeech`로 바꾼다.
    - 머리 주석 `:2`에서 "말하기·"를 빼고, 말하기 갈래 한 줄(원본 `command1.c:516-520`·`command2.c:650-659`, 본문은 소문자화 전 원문)을 `:1-6` 안에 더한다. `:3-6` 기존 줄은 바꾸지 않는다.
    - 줄 수 ≤ B + 4. `printWidth` 100을 넘는 갈래 줄은 prettier가 `if (…)\n    return …` 두 줄로 접는다.
  - [x] T1.6 — Update allowlisted existing tests to the say expectations
    - `interpretCommandLine.test.ts`: passthrough 표의 `'사과 버려.'`·`'사과 버려 '`·`'사과 버려?'` 세 행을 지우고 머리 주석 `:1`의 "말하기·"를 뺀다. 그 밖 줄 diff 0(`:87` `'사과 가'`는 exit-prefix-go-command 몫이라 손대지 않는다).
    - `interpretChatCommand.test.ts:82-87`: 제목을 say 명령 기대로 바꾸고 `['안녕 잡담 ', '안녕 잡담']`·`['안녕.', '안녕.']`·`['철수 안녕 얘기?', '철수 안녕 얘기?']` → `{ kind: 'command', command: { type: 'chat:message', channel: 'say', text } }`.
    - `interpretAliasCommand.test.ts:89-91`: `줄.` 기대를 `chat:message{say, '줄.'}`로.
    - `interpretSocialAction.test.ts:54-56`: `웃어.` 기대를 `chat:message{say, '웃어.'}`로.
    - `interpretCommandLine.property.test.ts:70`: 주석 "말하기 끝 글자는 passthrough라"를 "말하기 끝 글자는 say 갈래라"로 바꾸는 한 줄 교체만. 허용 거부 집합(`CHAT_REJECT_MESSAGES`)은 손대지 않는다(`sayEmpty`가 `CHAT_LOCAL_REJECT`에 들어가 자동 포함).
    - Story 보고서에 `파일 | 바꾼 줄 수 | 사유` 표를 적는다.
  - [x] T1.7 — Run client tests, type-check, and lint
- **Completion Criteria**:
  - [x] `pnpm --filter client exec vitest run src/commandLine/interpretCommandLine.say.test.ts`가 통과한다(스펙 §3.3 모든 행 + §3.4 경계 행).
  - [x] `grep -cE '// (command1|command2|global|alias|io)\.c:[0-9]|// mstruct\.h:[0-9]' packages/client/src/commandLine/interpretCommandLine.say.test.ts`가 20 이상을 출력한다(§3.3 표의 원본 근거 행마다 주석, 한 줄에 여러 입력을 묶은 행은 한 번으로 센다).
  - [x] `grep -nE "import .*CHAT_LOCAL_REJECT" packages/client/src/commandLine/interpretCommandLine.say.test.ts`가 exit 1이고 출력이 없다(기대값은 리터럴).
  - [x] `grep -nE "^export function isSpeech" packages/client/src/commandLine/tokenizeCommandLine.ts`가 한 줄을 출력하고, `pnpm --filter client exec vitest run src/commandLine/tokenizeCommandLine.test.ts`가 무수정으로 통과한다(토크나이저 동작 무변경).
  - [x] `grep -nE "sayEmpty: '뭘 말하고 싶으세요\?'" packages/client/src/commandLine/interpretChatCommand.ts`가 한 줄을 출력한다.
  - [x] `grep -nE "passthrough" packages/client/src/commandLine/interpretChatCommand.ts`가 exit 1이고 출력이 없다(머리 주석 교체).
  - [x] `grep -nE "SPEECH_VERB" packages/client/src/commandLine/interpretCommandLine.ts`가 exit 1이고 출력이 없다.
  - [x] 허용 목록 다섯 기존 테스트 파일이 통과한다: `pnpm --filter client exec vitest run src/commandLine/interpretCommandLine.test.ts src/commandLine/interpretChatCommand.test.ts src/commandLine/interpretAliasCommand.test.ts src/commandLine/interpretSocialAction.test.ts src/commandLine/interpretCommandLine.property.test.ts`.
  - [x] `git diff -U0 "$BASE" -- packages/client/src/commandLine/interpretCommandLine.property.test.ts | grep -cE '^[-+][^-+]'`가 2를 출력한다(주석 한 줄 교체만, 허용 거부 집합 무수정).
  - [x] 공통 지침의 와이어·서버 무변경, 동결 파일 diff 0, 바뀌는 경로 허용 목록, `HANDLERS` 리터럴 diff 0, `interpretCommandLine.ts` 지운 줄 검사가 모두 기대대로다.
  - [x] 기존 테스트 수정이 허용 목록 다섯 파일의 부분집합이다(공통 지침 명령).
  - [x] 상한: `tokenizeCommandLine.ts` ≤ B + 2, `interpretCommandLine.ts` ≤ B + 4, `interpretChatCommand.ts` ≤ B + 20, `interpretCommandLine.test.ts` ≤ B + 2, `interpretChatCommand.test.ts` ≤ B + 4, `interpretAliasCommand.test.ts` ≤ B + 2, `interpretSocialAction.test.ts` ≤ B + 2, `interpretCommandLine.property.test.ts` = B, `interpretCommandLine.say.test.ts` < 250(`wc -l`).
  - [x] 바꾼 기존 파일에 손대지 않은 영역의 hunk가 없다(`git diff -U0 "$BASE" -- <각 기존 파일>`로 확인, prettier 전체 적용 없음).
  - [x] `pnpm --filter client test`, `pnpm --filter client type-check`, `pnpm --filter client lint`가 통과한다.
- **Done**: 320a96052f5ff323f146f3c9fa7c01675f3175dc
- **Commit**: `feat(client): 명령 입력란 말하기 줄과 말 동사를 방 말하기로 보낸다`
  ```
  끝 글자가 공백·마침표·느낌표·물음표인 줄과 마지막 단어가 말·"·'인 줄을
  passthrough 대신 chat:message{channel:'say'}로 보낸다. 말하기 줄은 줄 전체를
  trim한 원문, 동사 줄은 동사 앞 원문이 본문이다(command2.c:650-659).
  빈 본문은 "뭘 말하고 싶으세요?", 와이어 상한 초과는 "너무 깁니다."로 송신 없이
  거부한다. 와이어·서버·PROTOCOL_VERSION은 바뀌지 않는다.

  Closes #351
  ```

### [x] Story 2: 입력란 말하기 fast-check property
- **Type**: tdd
- **Goal**: 임의 본문의 말하기 줄과 말 동사 줄이 passthrough로 새지 않고, 명령이면 와이어 스키마를 통과해 서버에서 `bad_payload`가 나지 않음을 property로 고정한다(스펙 §3.4 property 1~4).
- **Tasks**:
  - [x] T2.1 — Write say properties in interpretCommandLine.say.property.test.ts
    - 새 `packages/client/src/commandLine/interpretCommandLine.say.property.test.ts`(< 150), fast-check.
    - 생성기 A(말하기 줄): `fc.fullUnicodeString()` 본문 + `fc.constantFrom(' ', '.', '!', '?')` 끝 글자, `!`로 시작하는 줄은 `filter`로 뺀다. 긴 본문 행(`'가'.repeat(600)` 등)을 `fc.oneof`로 섞어 상한 거부 갈래도 밟는다.
    - 생성기 B(말 동사 줄): 임의 머리(`fc.fullUnicodeString()`, 긴 본문 포함) + `' '` + `fc.constantFrom('말', '"', "'")`, `!`로 시작하는 줄과 말하기 끝 글자로 끝나는 줄은 뺀다.
    - property 1: A의 결과는 `{ kind: 'command', command: { type: 'chat:message', channel: 'say', text: line.trim() } }`이거나 reject `'뭘 말하고 싶으세요?'`·`'너무 깁니다.'` 중 하나다 — `kind !== 'passthrough'`.
    - property 2: B의 결과는 같은 형태이고 `text`는 테스트 안 헬퍼(trim → 마지막 `' '` 앞 → trim, 공백이 없으면 `''`)로 계산한 머리와 같다. 거부 집합은 위 두 문구.
    - property 3: A·B 모두 `command`면 `clientCommandSchema.safeParse(result.command).success`가 참이다(정상 입력에서 `bad_payload` 없음).
    - 거부 문구는 리터럴로 적는다(`CHAT_LOCAL_REJECT` import 금지).
  - [x] T2.2 — Prove the properties fail when the say branch is reverted
    - `interpretCommandLine.ts`의 say 갈래 줄을 잠시 `return PASSTHROUGH`로 바꿔 property 1·2가 실패함을 확인하고(실패 반례를 Story 보고서에 적는다) 되돌린다. 되돌린 뒤 `git diff --exit-code HEAD -- packages/client/src/commandLine/interpretCommandLine.ts`가 exit 0이다.
  - [x] T2.3 — Confirm the existing property file still passes unmodified
    - property 4: `interpretCommandLine.property.test.ts`는 Story 1의 주석 한 줄 외에 바꾸지 않고 통과한다.
- **Completion Criteria**:
  - [x] `pnpm --filter client exec vitest run src/commandLine/interpretCommandLine.say.property.test.ts`가 통과한다.
  - [x] T2.2의 되돌림 실험에서 property 1·2가 실패했다는 기록(반례 포함)이 Story 보고서에 있고, `git diff --exit-code HEAD -- packages/client/src/commandLine/interpretCommandLine.ts`가 exit 0이다.
  - [x] `grep -nE "clientCommandSchema\.safeParse" packages/client/src/commandLine/interpretCommandLine.say.property.test.ts`가 출력이 있다(property 3).
  - [x] `grep -nE "import .*CHAT_LOCAL_REJECT" packages/client/src/commandLine/interpretCommandLine.say.property.test.ts`가 exit 1이고 출력이 없다.
  - [x] `pnpm --filter client exec vitest run src/commandLine/interpretCommandLine.property.test.ts`가 통과하고, `git diff --exit-code HEAD -- packages/client/src/commandLine/interpretCommandLine.property.test.ts`가 exit 0이다(property 4, 이 Story에서 무수정).
  - [x] `wc -l packages/client/src/commandLine/interpretCommandLine.say.property.test.ts` < 150.
  - [x] 공통 지침의 와이어·서버 무변경, 동결 파일 diff 0, 바뀌는 경로 허용 목록, `HANDLERS` 리터럴 diff 0 검사가 기대대로이고, `git diff --diff-filter=M --name-only HEAD -- '*.test.ts' '*.test.tsx' '*.testutil.ts'`의 출력이 없다.
  - [x] `pnpm --filter client test`, `pnpm --filter client type-check`, `pnpm --filter client lint`가 통과한다.
- **Done**: af8626e781aa5e4ee2dfedb3e4adcd49c8050132
- **Commit**: `test(client): 입력란 말하기 해석의 fast-check property를 더한다`
  ```
  임의 본문의 말하기 줄과 말·"·' 동사 줄이 passthrough로 새지 않고, 명령이면
  clientCommandSchema를 통과해 서버에서 bad_payload가 나지 않음을 고정한다.

  Closes #351
  ```

### [x] Story 3: 입력란 말하기 App 통합 테스트
- **Type**: tdd
- **Goal**: 입력란 말하기가 `SayInput`과 같은 프레임을 보내고, 줄임말 가로채기·조각 간격·composer 우선·`;` 미분할이 원본 순서대로임을 App 수준에서 고정한다(스펙 §3.4 App 통합 1~5, D6·D7·D9).
- **Tasks**:
  - [x] T3.1 — Write App.say.test.tsx integration scenarios
    - 새 `packages/client/src/App.say.test.tsx`(< 250). `packages/client/src/test/appHarness.testutil.ts`(`makeFakeSocket`·`driveToEntered`·`emit`)를 쓰고, 렌더 헬퍼·가짜 시계·`asyncWrapper` 처리는 `App.aliases.test.tsx`·`App.mail.test.tsx`와 같은 형태로 둔다(`alias:table{reason:'sync', entries}` 수신 뒤 `send.mockClear()`).
    - 1: 입력란(`getByLabelText('명령')`)에 `안녕하세요.`를 제출한 프레임과 말 입력란(`getByLabelText('말 입력')`)에 같은 초안 `안녕하세요.`를 제출한 프레임이 같고, 둘 다 `{ type: 'chat:message', channel: 'say', text: '안녕하세요.' }`다.
    - 2: `안녕 말` → `[{ type: 'chat:message', channel: 'say', text: '안녕' }]`. `말` → 프레임 없음, `getByRole('alert')`가 `뭘 말하고 싶으세요?`를 보인다.
    - 3: 줄임말 `{ name: '인사', body: '안녕하세요.;북' }`, `인사` 제출 → 즉시 `chat:message{say, '안녕하세요.'}` 하나, `advance(100)` 뒤 `{ type: 'world:move', direction: '북' }`이 더해진다.
    - 4: 줄임말 `{ name: '말', body: '북' }`이 있으면 `안녕.` 제출이 `chat:message` 없이 `world:move{북}`를 보낸다(원본 `alias.c:107`).
    - 5: `철수 편지보내기` 제출 → `mail:composing{recipient:'철수'}` 수신 뒤 `안녕.` 제출은 `chat:message`를 보내지 않고 편지 줄이 된다(`철수에게 편지를 쓰는 중 (1/40줄)`), 이어서 `.` 제출이 `mail:send{lines:['안녕.']}` 하나를 보낸다.
    - 6: `;` 미분할 — 사용자 줄 `안녕;북.` 제출 → `chat:message{say, '안녕;북.'}` 하나, `advance(1000)` 뒤에도 `world:move`가 없다(원본은 줄임말 본문만 분할, `alias.c:112-123`).
  - [x] T3.2 — Prove scenarios fail when the say branch is reverted
    - Story 2 T2.2와 같은 방법으로 say 갈래를 잠시 `return PASSTHROUGH`로 바꿔 시나리오 1·2·3·6이 실패함을 확인하고(4·5는 갈래와 무관하게 통과할 수 있다 — 결과를 그대로 적는다) 되돌린다.
- **Completion Criteria**:
  - [x] `pnpm --filter client exec vitest run src/App.say.test.tsx`가 통과하고 시나리오 1~6이 모두 있다(`grep -cE "^\s+it\(" packages/client/src/App.say.test.tsx`가 6 이상).
  - [x] T3.2 되돌림 실험 결과(시나리오별 통과·실패)가 Story 보고서에 있고, `git diff --exit-code HEAD -- packages/client/src/commandLine/interpretCommandLine.ts`가 exit 0이다.
  - [x] `git diff --exit-code "$BASE" -- packages/client/src/App.tsx packages/client/src/components/SayInput.tsx packages/client/src/commandLine/useComposer.ts packages/client/src/commandLine/composer.ts`가 exit 0이다(D7·D9·D13).
  - [x] `wc -l packages/client/src/App.say.test.tsx` < 250.
  - [x] 공통 지침의 와이어·서버 무변경, 동결 파일 diff 0, 바뀌는 경로 허용 목록, `HANDLERS` 리터럴 diff 0 검사가 기대대로이고, `git diff --diff-filter=M --name-only HEAD -- '*.test.ts' '*.test.tsx' '*.testutil.ts'`의 출력이 없다(`appHarness.testutil.ts` 무수정).
  - [x] `pnpm --filter client test`, `pnpm --filter client type-check`, `pnpm --filter client lint`가 통과한다.
- **Done**: 9c28cc734df0eb925994025209affc65189578fd
- **Commit**: `test(client): 입력란 말하기의 App 통합 테스트를 더한다`
  ```
  입력란 말하기가 말 입력란과 같은 chat:message 프레임을 보내고, 이름이 말인
  줄임말의 가로채기, 줄임말 조각 간격, 편지 작성 중 우선, 사용자 줄의 ; 미분할이
  원본 순서대로임을 확인한다.

  Closes #351
  ```

### [ ] Story 4: 입력란 말하기 기준 문서
- **Type**: config
- **Goal**: 입력란 말하기 규칙을 `command-line-verbs.md` §말하기 절에 두고, 다른 기준 문서의 "말하기는 passthrough" 문장을 고쳐 서로 어긋나지 않게 한다(D14).
- **Tasks**:
  - [ ] T4.1 — Add the 말하기 section and decisions to command-line-verbs.md
    - §개요의 판정 순서 문장(`:9`)에 "말하기 단계는 `say` 갈래(`interpretSayCommand`)로 간다"를 덧붙인다.
    - 새 §말하기 절(§줄임말 대기열과의 관계 앞): 줄 종류 표(말하기 줄 / `말`·`"`·`'` 동사 줄 / `!` 줄 / `"안녕`·`말해`), 본문 규칙(trim한 줄 전체·동사 앞 원문, 소문자화 전 원문), 로컬 거부(`뭘 말하고 싶으세요?`·`너무 깁니다.`), 원본 위치(`command1.c:516-520`, `command2.c:650-666`, `global.c:254-256`), 줄임말·composer·`SayInput`과의 관계(D6·D7·D9), 원본과의 차이(스펙 §3.7 다섯 항목).
    - §남는 passthrough 동사 표에서 `#351 입력란 말하기` 행을 지운다.
    - Decisions 표에 스펙 D1~D11 가운데 이 문서에 남길 결정(와이어 재사용·판정 위치·본문·빈 본문·상한·줄임말 순서·composer 우선·`!` 줄·`SayInput` 유지·끝 공백 줄) 행을 더한다.
    - 원본 목록 줄(`:127`)에 `command2.c:639-685`, `global.c:254-256`을 더한다. 증가 ≤ 45줄.
  - [ ] T4.2 — Update items-equipment, transport, and alias specs one line each
    - `items-equipment.md:550` "(말하기, passthrough)" → "(말하기, 방 말하기 — [command-line-verbs.md](command-line-verbs.md) §말하기)".
    - `items-equipment.md:552` 끝 문장 "핸들러가 없는 동사·해석 못 한 동사·말하기와 첫 글자가 `!`인 줄은 passthrough다."에서 "말하기와"를 빼고 말하기는 방 말하기로 간다는 문구를 같은 문단에 둔다. 증가 ≤ 1줄.
    - `transport-protocol.md:351` 입력란 채팅 문장에 `말`·`"`·`'`·말하기 줄(→ `chat:message{say}`)과 `뭘 말하고 싶으세요?`를 더한다. 증가 ≤ 2줄.
    - `transport-shell.md:29` `CommandInput` 분기 설명에 "채팅·말하기는 `chat:*`"를 보강한다. 증가 ≤ 1줄.
    - `command-aliases.md:168` 조각 해석 문단에 "말하기 조각은 방 말하기(`chat:message{say}`)다" 한 문장. 증가 ≤ 2줄.
- **Completion Criteria**:
  - [ ] `grep -nE "^## 말하기" docs/specs/command-line-verbs.md`가 한 줄을 출력한다.
  - [ ] `grep -nE "#351" docs/specs/command-line-verbs.md`가 exit 1이고 출력이 없다.
  - [ ] `grep -nE "뭘 말하고 싶으세요\?" docs/specs/command-line-verbs.md docs/specs/transport-protocol.md`가 두 파일 모두에서 출력이 있다.
  - [ ] `grep -nE "말하기, passthrough|말하기와 첫 글자" docs/specs/items-equipment.md`가 exit 1이고 출력이 없다.
  - [ ] `grep -nE "말하기" docs/specs/transport-shell.md docs/specs/command-aliases.md`가 두 파일 모두에서 출력이 있다.
  - [ ] 상한: `command-line-verbs.md` ≤ B + 45, `items-equipment.md` ≤ B + 1, `transport-protocol.md` ≤ B + 2, `transport-shell.md` ≤ B + 1, `command-aliases.md` ≤ B + 2(`wc -l`). `transport-protocol.md`를 뺀 나머지는 800줄 미만이다.
  - [ ] `git diff --name-only "$BASE" -- docs/specs`가 위 다섯 파일만 출력한다.
  - [ ] 공통 지침의 와이어·서버 무변경, 동결 파일 diff 0, 바뀌는 경로 허용 목록 검사가 기대대로이고, `git diff --name-only HEAD -- packages`의 출력이 없다(이 Story는 코드 무변경).
- **Commit**: `docs(specs): 입력란 말하기 규칙을 기준 문서에 옮긴다`
  ```
  command-line-verbs.md에 말하기 절(줄 종류·본문·로컬 거부·원본과의 차이)과
  결정을 더하고 남는 passthrough 표에서 #351 행을 지운다. items-equipment·
  transport-protocol·transport-shell·command-aliases의 "말하기는 passthrough"
  문장을 방 말하기로 고친다.

  Closes #351
  ```

## Planner Notes

1. **say 갈래 줄의 위치**: 스펙 §3.2는 `entry.handler === 'say'`로 판정하는데 `entry`는 `:129`에서 계산된다. 그래서 `:128`을 지우고 갈래를 `:130` 바로 뒤에 둔다(hunk `:128-131`). D13의 "`:128`만 고친다"와 같은 자리이고 `HANDLERS` 리터럴·병행 토픽 자리와 겹치지 않는다.
2. **기존 테스트 허용 목록은 다섯 파일**: 스펙 §3.1 표는 기존 테스트 다섯 파일을 적는다. 다섯째인 `interpretCommandLine.property.test.ts`는 주석 한 줄 교체(B + 0)뿐이다. 판정은 BASE(merge-base) 기준이다.
3. **800줄 규칙의 예외**: `transport-protocol.md`는 이미 905줄이라 스펙의 증분 상한(B + 2)만 적용한다(room-bulletin-boards 계획 선례).
4. **`tokenizeCommandLine.ts` 주석 한 줄**: `isSpeech` export와 함께, 바뀐 쓰임과 맞지 않게 되는 `SPEECH_VERB` 주석(`:18` "해석 진입점이 passthrough 판정에 쓴다")을 한 줄 교체한다. 줄 수는 늘지 않고 B + 2 안이다.
5. **상한 스키마**: `interpretSayCommand`는 `chatMessageCommandSchema.shape.text`로 판정한다. 기존 `TEXT_SCHEMA`(`chatGlobalCommandSchema.shape.text`)와 상한은 같지만(`chatText`) 스펙 §3.2가 `chat:message.text`를 지목한다.
6. **테스트 전용 Story의 RED**: Story 2·3은 Story 1 구현 뒤에 오므로 say 갈래를 잠시 되돌려 새 테스트가 실패하는지 확인한 뒤 원복한다.
7. **App 통합 시나리오 6(`;` 미분할)**: 스펙 §3.4 App 목록에는 없고 §3.3 표 행(`안녕;북.`)에만 있다. 호출자 요구에 따라 App 수준에서도 고정한다.
8. **문서 인접 hunk**: `command-line-verbs.md`의 `#350`(exit-prefix-go-command)·`#351`(이 토픽) 행이 붙어 있어 나중에 병합하는 쪽에 텍스트 충돌이 날 수 있다. 충돌하면 두 행을 모두 지운 결과로 푼다.
