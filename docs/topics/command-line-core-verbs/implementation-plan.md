# Implementation Plan: command-line-core-verbs

## Overview

이 계획은 이슈 #342를 닫는다. 명령 입력란(`CommandInput`)에 친 줄 가운데 서버 와이어 명령이 이미 있는데도 해석 핸들러 표(`HANDLERS`)에 항목이 없어 passthrough(`debug:echo`)로 끝나던 동사 아홉 개 — 이동(방향어·방 고유 출구어 45항목)·공격·주문·배워/연마·수련·도망·숨어/숨겨·잠력격발·소지품 — 를 원본 판정대로 기존 와이어 명령(`world:move`·`combat:attack`·`progress:cast`·`progress:study`·`progress:train`·`combat:flee`·`world:hide`·`combat:upDmg`·`inventory:list`)으로 보낸다. 클라이언트만 바뀌고 shared·server·`PROTOCOL_VERSION`은 그대로다(D15). 로컬 거부는 와이어가 받지 못하는 입력(필수 인자 없음·서수 1~99 밖)뿐이고 원본 문구를 쓴다(D9). 연마 성공 이벤트 `progress:studied`는 JSON 덤프 대신 원문 첫 문장으로 그린다(D11). 건강·점수·정보는 #349로 뗀 비목표다(D1·D12). 순서는 다음과 같다.

1. 이동(`move`) — 원본 정규화(D3)와 `HANDLERS` 첫 행, 줄임말 대기열 통합 테스트(D14).
2. 인자 있는 동사(`attack`·`cast`·`study`) — 새 `interpretCoreVerbCommand.ts`와 로컬 거부 문구 표 `CORE_VERB_LOCAL_REJECT`.
3. 인자 없는 동사(`train`·`flee`·`hide`·`up_dmg`·`inventory`) — 같은 모듈에 더한다.
4. 연마 성공 문장(`progress:studied`) — `describeTeachEvent`에 갈래를 더한다.
5. 기준 문서(D16).

Story 순서의 근거:
- 이동을 먼저 둔다. `move`는 기존 `interpretMovementCommand.ts`에 더하는 것이라(D2) 새 모듈 없이 `HANDLERS` 한 행으로 끝나고, 줄임말 조각(`북;북;동`) 통합 테스트가 이 Story에서 바로 RED→GREEN이 된다.
- 인자 있는 동사(Story 2)가 새 모듈과 로컬 거부 표를 만든다. 기존 property 테스트의 허용 거부 집합 갱신(D17)은 거부 문구가 처음 생기는 이 Story에 둔다.
- 인자 없는 동사(Story 3)는 Story 2의 모듈에 handler 갈래만 더한다. `수련`의 정확 일치 우선(`수련장` 접두보다 앞섬) 단언은 `train`이 붙는 이 Story에서 한다.
- 연마 성공 문장(Story 4)은 해석과 독립이지만, 입력란이 연마의 유일한 경로가 되는 Story 2 뒤에 둔다.
- 각 Story는 RED(현재 passthrough·JSON 폴백이라 실패) → GREEN이 성립한다. 새 테스트 파일(property·App)은 Story 1에서 만들고 Story 2·3이 같은 파일에 케이스를 더한다(이 토픽이 만든 파일이라 기존 테스트 수정 제한 대상이 아니다).

## Spec Reference
> Based on: `docs/topics/command-line-core-verbs/spec.md` (develop `b69c55da`, 결정 D1~D17, Open Questions 없음). 줄 수 기준은 스펙 §3.1의 develop `c2f310c6` 값이며, 착수 시점 값(B)은 T1.1이 다시 잰다. 병행 토픽 경계는 `docs/topics/post-office-mail/implementation-plan.md`(공통 지침, T7.4·T9.x)를 참고했다.

## Implementation Prerequisites

| Prerequisite | PR | Status |
|---|---|---|
| melee-attack-skills(#206)의 `['kick', …]` 행이 develop `interpretCommandLine.ts`에 있음 | #339 | merged |
| command-aliases 대기열(`useCommandQueue`·`commandQueue.ts`)이 develop에 있음 | #337 | merged |

- **병행 토픽과의 경계(D13)**: 함께 바꾸는 공유 파일은 `interpretCommandLine.ts` 하나이고 항목 추가만 한다.
  - 이 토픽: import 1줄(`interpretChatCommand` import 블록 바로 뒤), `HANDLERS`의 `['kick', …]` 행 **바로 뒤** 9행(`move`·`attack`·`cast`·`study`·`train`·`flee`·`hide`·`up_dmg`·`inventory` 순), 머리 주석 1줄(기존 머리 주석 4줄 바로 뒤).
  - post-office-mail(구현 중): `['ignore', …]` 행(표 끝) 뒤 3행, import 1줄(`interpretItemUseCommand` 뒤), `CommandInput.tsx`·`App.tsx`·`describeEvent.ts`.
  - turn-cooldown-skills(스펙 리뷰 중): `['meditate', …]` 행 뒤.
  - 이 토픽은 `CommandInput.tsx`·`App.tsx`·`describeEvent.ts`를 바꾸지 않는다. 어느 쪽이 먼저 병합돼도 다른 쪽은 develop 병합만으로 해소된다. 와이어를 바꾸지 않으므로 프로토콜 재번호에 끼지 않는다.

## 공통 지침 (모든 Story)

- **기준 커밋**: 아래 명령의 `BASE`는 `BASE=$(git merge-base origin/develop HEAD)`다. develop을 병합하면 다시 계산한다.
- **클라이언트만 바뀐다(D15)**: 각 Story 커밋 전에 `git diff --exit-code --name-only "$BASE" -- packages/shared packages/server`가 exit 0이고 출력이 없다. `PROTOCOL_VERSION`이 무변경임을 `git diff --exit-code "$BASE" -- packages/shared/src/protocol/version.ts`(exit 0)로 따로 확인한다.
- **무변경 파일 diff 0** (스펙 §3.5): 각 Story 커밋 전에 다음 명령이 exit 0이고 출력이 없다.
  ```bash
  git diff --exit-code --name-only "$BASE" -- packages/client/src/commandLine/oracleVerbTable.ts packages/client/src/commandLine/tokenizeCommandLine.ts packages/client/src/commandLine/resolveVerb.ts packages/client/src/commandLine/argForms.ts packages/client/src/commandLine/expandAlias.ts packages/client/src/commandLine/commandQueue.ts packages/client/src/commandLine/useCommandQueue.ts packages/client/src/commandLine/types.ts packages/client/src/commandLine/interpretAccountCommand.ts packages/client/src/commandLine/interpretAliasCommand.ts packages/client/src/commandLine/interpretBankCommand.ts packages/client/src/commandLine/interpretChatCommand.ts packages/client/src/commandLine/interpretDoorCommand.ts packages/client/src/commandLine/interpretEquipCommand.ts packages/client/src/commandLine/interpretInfoCommand.ts packages/client/src/commandLine/interpretItemCommand.ts packages/client/src/commandLine/interpretItemUseCommand.ts packages/client/src/commandLine/interpretMeleeSkillCommand.ts packages/client/src/commandLine/interpretMerchantCommand.ts packages/client/src/commandLine/interpretShopCommand.ts packages/client/src/commandLine/interpretSkillCommand.ts packages/client/src/commandLine/interpretSocialAction.ts packages/client/src/commandLine/interpretTeachCommand.ts packages/client/src/commandLine/interpretWhoCommand.ts packages/client/src/App.tsx packages/client/src/components/CommandInput.tsx packages/client/src/components/describeEvent.ts packages/client/src/components/ActionBar.tsx packages/client/src/components/RoomPanel.tsx packages/client/src/components/CastForm.tsx packages/client/src/components/InventoryPanel.tsx packages/client/src/transport/wsClient.ts legacy/muhan data/world packages/port
  ```
- **`interpretCommandLine.ts`는 추가만** (D13): 모든 Story 끝에서 `git diff -U0 "$BASE" -- packages/client/src/commandLine/interpretCommandLine.ts | grep -cE '^-[^-]'`가 `0`을 출력한다. 추가 줄 수(`grep -cE '^\+[^+]'`)는 Story 1 = 1, Story 2 = 6, Story 3 이후 = 11이다. Story 3 이후 `grep -nE -A9 "^  \['kick'," packages/client/src/commandLine/interpretCommandLine.ts`의 다음 9줄이 차례로 `['move'`·`['attack'`·`['cast'`·`['study'`·`['train'`·`['flee'`·`['hide'`·`['up_dmg'`·`['inventory'`로 시작한다(Story 1·2는 그때까지 더한 행만 같은 순서로).
- **줄 수 상한**: T1.1에서 다음 명령의 값을 파일별 기준값 B로 Story 1 보고서에 적는다.
  ```bash
  wc -l packages/client/src/commandLine/interpretCommandLine.ts packages/client/src/commandLine/interpretMovementCommand.ts packages/client/src/components/describeTeachEvent.ts packages/client/src/commandLine/interpretCommandLine.test.ts packages/client/src/commandLine/interpretCommandLine.property.test.ts packages/client/src/components/describeTeachEvent.test.ts docs/specs/items-equipment.md
  ```
  - 모든 Story 끝에서: `interpretCommandLine.ts` ≤ B + 11, `interpretMovementCommand.ts` ≤ B + 45, `describeTeachEvent.ts` ≤ B + 10, `interpretCommandLine.test.ts` ≤ B + 0, `interpretCommandLine.property.test.ts` ≤ B + 3, `describeTeachEvent.test.ts` ≤ B + 12, `items-equipment.md` ≤ B + 2.
  - 새 파일: `interpretCoreVerbCommand.ts` ≤ 150줄, `docs/specs/command-line-verbs.md` ≤ 300줄, 새 테스트 파일은 각각 400줄 미만이다.
  - 이 토픽이 바꾸거나 만드는 모든 파일은 800줄 미만이다: `git diff --name-only --diff-filter=AM "$BASE" | xargs wc -l`의 파일별 값이 모두 800 미만이다.
  - Story 보고서마다 바뀐 파일의 값을 적는다. develop을 병합해 B가 바뀌면 병합 직후 값을 새 B로 보고서에 적는다.
- **기존 테스트 파일 원칙** (D17): 기존 테스트 파일은 아래 허용 목록의 파일만, 적힌 사유로만 바꾼다. 커밋 직전 `git diff --diff-filter=M --name-only "$BASE" -- '*.test.ts' '*.test.tsx'`의 출력이 그 Story까지의 누적 허용 목록의 부분집합이다. 이 토픽이 만든 새 테스트 파일은 `A`로 나와 이 판정에 걸리지 않는다. 허용 목록 안 파일은 Story 보고서에 `파일 | 바꾼 줄 수 | 사유` 표로 남긴다.
  - `interpretCommandLine.test.ts` — passthrough 표의 `['북'],`(Story 1)·`['주문'],`·`['화염 주문'],`(Story 2) 세 행을 여전히 passthrough인 `['건강'],`·`['정보'],`·`['문 가'],`로 교체. 줄 수 증감 0.
  - `interpretCommandLine.property.test.ts` — 허용 거부 판정에 `CORE_VERB_LOCAL_REJECT`를 더하는 3줄(import·Set·OR 절)(Story 2). 삭제 줄 0.
  - `describeTeachEvent.test.ts` — `cases` 배열에 `progress:studied` 행 추가(Story 4). 삭제 줄 0.
- **prettier는 바꾼 줄만**: 기존 파일 전체에 prettier를 적용하지 않는다(`prettier --write <기존 파일>` 금지). 편집 훅이 포맷한 결과도 `git diff -U0 <file>`로 확인하고, 손대지 않은 영역에 hunk가 생겼으면 되돌린다. 새 파일은 전체 포맷해도 된다.
- **입력 예시는 SOV**: 마지막 단어가 동사다(`쥐 공격`, `화염 철수 주문`, `비법서 연마`, `빨리 북`).
- **grep은 `-E`**: 완료 기준과 Task의 grep은 `grep -nE`(또는 `-rnE`, `-cE`)로 쓴다. 도구에 넘기는 glob은 작은따옴표로 감싼다. 0건을 기대하는 기준은 exit 1과 빈 출력을 함께 확인한다.
- **원본 대조 표 테스트**: 원문 문구·판정을 단언하는 표 테스트는 행마다 `// <파일>:<줄>` 주석(예: `// command5.c:60`, `// magic1.c:1036`, `// global.c:214`)을 두고 기대값을 리터럴로 적는다(구현 상수를 import해 기대값을 만들지 않는다 — property의 허용 집합만 예외). 원문은 다음 출력에서 옮기고, 쓴 구간을 해당 Story 보고서에 붙인다. 스펙 §1.1.1의 줄 범위 안에서 문구가 있는 정확한 줄을 이 출력으로 확정하고, 스펙 줄 번호와 다르면 보고서에 적는다.
  ```bash
  iconv -f euc-kr -t utf-8 -c legacy/muhan/src/global.c | sed -n '203,320p'
  iconv -f euc-kr -t utf-8 -c legacy/muhan/src/command2.c | sed -n '284,360p'
  iconv -f euc-kr -t utf-8 -c legacy/muhan/src/command5.c | sed -n '36,87p'
  iconv -f euc-kr -t utf-8 -c legacy/muhan/src/command5.c | sed -n '741,835p'
  iconv -f euc-kr -t utf-8 -c legacy/muhan/src/magic1.c | sed -n '23,115p'
  iconv -f euc-kr -t utf-8 -c legacy/muhan/src/magic1.c | sed -n '259,342p'
  iconv -f euc-kr -t utf-8 -c legacy/muhan/src/magic1.c | sed -n '880,1040p'
  ```
- **경계 테스트**(다층 guard 원칙): 서수 범위 밖 거부는 인자가 있는 입력에서 서수 `0`·`1`·`99`·`100`(과 `-1`·안전 정수 초과)으로, 인자 없음 거부는 인자 0개 입력(동사만, 동사 값만 있는 `3 공격`)으로 확인한다. 서버가 판정할 입력(없는 대상 이름, 모르는 주문 이름, 출구 없는 방향, 비전투 도망)은 로컬 거부가 아니라 명령으로 나가는지 본다.
- **검증 명령**: 각 Story 끝에서 `pnpm --filter client test`·`pnpm --filter client type-check`·`pnpm --filter client lint`가 exit 0이다. shared는 바꾸지 않으므로 shared 빌드는 착수 시 한 번(`pnpm --filter shared build`)이면 된다.
- **커밋 메시지**: 한국어. 본문 끝에 `Closes #342`를 둔다.

## Story List

### [x] Story 1: 입력란 이동 동사를 원본 정규화대로 world:move로 보낸다
- **Type**: tdd
- **Goal**: `move` handler로 풀리는 입력(방향어·숫자·자모·PUA·방 고유 출구어 45항목과 그 접두)을 입력한 동사 문자열 그대로 원본 정규화(D3)를 거쳐 `world:move{direction}`으로 보내고, 줄임말 대기열을 탄 이동이 조각마다 간격을 두고 나가게 한다(G1, D2·D3·D14).
- **Tasks**:
  - [x] T1.1 — Record baselines and confirm the parallel-topic boundary
    - 공통 지침의 `wc -l` 결과(B)와 `BASE`(`git merge-base origin/develop HEAD`) 값을 Story 1 보고서에 적는다.
    - `grep -nE "^  \['(kick|meditate|ignore)'," packages/client/src/commandLine/interpretCommandLine.ts`로 세 앵커 행 위치를, `grep -nE "postsend|interpretMail" packages/client/src/commandLine/interpretCommandLine.ts`로 post-office-mail 병합 여부를 보고서에 적는다. `['kick', …]` 행이 없으면 멈추고 알린다.
    - 공통 지침의 iconv 출력 중 `global.c:203-248`·`command2.c:284-360`을 보고서에 붙이고, 정규화 7갈래(`command2.c:338-345`)의 정확한 줄을 확정한다.
  - [x] T1.2 — Write failing move-normalization and dispatch tests
    - 새 `commandLine/interpretCommandLine.move.test.ts`:
      - 표 테스트(행마다 `// global.c:<줄>`, 정규화 행은 `// command2.c:<줄>`도): `ORACLE_VERB_TABLE`의 `move` 45항목(고유 43개 — `북동`·`남서`가 두 번 나온다)의 고유 입력 43개를 리터럴 기대값과 대조한다. 정규화 19개 — `8`·`ㅂ`·`'\uE9AA＂'`→`북`, `2`·`ㄴ`·`'\uE9A5＂'`→`남`, `6`·`ㄷ`·`'\uE9A6＂'`→`동`, `4`·`ㅅ`·`'\uE9AC＂'`→`서`, `9`·`ㅇ`·`'\uE9AE＂'`→`위`, `3`·`ㅁ`·`'\uE9A9＂'`→`밑`, `나가`→`밖`. 나머지 24개(`나가는길`·`광장`·`향로`·`수련장`·`현감에게`·`면회허가`·`반하도인`·`월광반`·`반야바라밀`·`북`·`남`·`동`·`서`·`북동`·`ㅂㄷ`·`북서`·`남서`·`ㅂㅅ`·`남동`·`ㄴㄷ`·`ㄴㅅ`·`위`·`밑`·`밖`)는 입력 그대로. 결과는 `{ kind: 'command', command: { type: 'world:move', direction } }`(toStrictEqual).
      - 표 키 집합 = `new Set(ORACLE_VERB_TABLE.filter((e) => e.handler === 'move').map((e) => e.verb))`이고 원 항목 수가 45임을 단언한다(표 드리프트 차단).
      - 대각 줄임 유지(D3): `ㅂㄷ`·`ㅂㅅ`·`ㄴㄷ`·`ㄴㅅ` → direction이 입력 그대로(`command2.c:328-337` 주석 처리 근거 주석).
      - 정규화 순수 함수 `normalizeMove` 직접 단언: 숫자는 첫 글자 판정 — `normalizeMove('24')`→`남`, `normalizeMove('8x')`→`북`; 자모·PUA·`나가`는 정확 일치 — `normalizeMove('ㅂㄷ')`→`ㅂㄷ`, `normalizeMove('나가는길')`→`나가는길`, `normalizeMove('\uE9AA＂x')`→`'\uE9AA＂x'`.
      - 접두 입력(`command2.c:302` — 고른 표 항목이 아니라 입력 문자열): `resolveVerb('수')`·`resolveVerb('반')`·`resolveVerb('광')`·`resolveVerb('나')`가 `'move'`임을 먼저 단언한 뒤 direction이 각각 `'수'`·`'반'`·`'광'`·`'나'`다.
      - 인자 무시: `빨리 북`·`철수 2 북`·`a b c d ㄴ` → 인자 없는 입력과 같은 명령.
      - 서버 판정 입력: 출구가 없을 법한 `향로`·`반야바라밀`도 로컬 거부 없이 `world:move`다.
    - 새 `commandLine/interpretCommandLine.coreVerbs.property.test.ts`(fast-check): `move` 고유 입력 43개를 동사로, 한글·ASCII·숫자·`#`·`-`·긴 문자열(`'가'.repeat(600)`)·이모지 단어 0~6개를 앞에 붙인 문장에서 (1) 던지지 않는다, (2) `command`는 `clientCommandSchema.safeParse` 성공, (4) `command`면 `type === 'world:move'`이고 `direction` 길이 1~32, `move` 문장은 `reject`가 나오지 않는다. `numRuns` 2000.
    - 새 `App.coreVerbs.test.tsx`(`App.aliases.test.tsx`의 가짜 시계·`renderWithAliases`·`sentFrames` 관용구):
      - 입력란 `북{Enter}` 송신 프레임이 `world:room`(exits에 `북` 포함)을 받은 뒤 `RoomPanel` `북` 버튼 클릭 프레임과 같다(둘 다 `{ type: 'world:move', direction: '북' }`).
      - 줄임말 `{ name: 'ㄱ', body: '북;북;동' }`에서 `ㄱ{Enter}` → 즉시 `world:move 북`, 100ms 뒤 두 번째 `북`, 200ms 뒤 `동`(각 시점의 누적 프레임을 단언, command-aliases D12).
      - 이름이 동사와 같은 줄임말이 이긴다(`command1.c:469`): `{ name: '북', body: '남' }`에서 `북{Enter}` → `{ type: 'world:move', direction: '남' }` 하나.
  - [x] T1.3 — Add move handler and normalizeMove to interpretMovementCommand.ts
    - `MovementHandler`에 `'move'`를 더하고 `export function normalizeMove(verb: string): string`을 둔다. 숫자 `2`·`4`·`6`·`8`·`3`·`9`는 `verb[0] ===` 판정, 자모·PUA·`나가`는 `===` 정확 일치, 그 밖은 그대로. PUA 6종(`\uE9AA＂`·`\uE9A5＂`·`\uE9A6＂`·`\uE9AC＂`·`\uE9AE＂`·`\uE9A9＂`)은 `oracleVerbTable.ts`와 같은 코드 포인트(`'\uE9A5＂'` 등)로 적고 줄마다 원본 바이트 주석(`// command2.c:<줄> 원본 바이트 c9 a5 a3 a2`)을 단다.
    - `switch`에 `case 'move': return command({ type: 'world:move', direction: normalizeMove(parsed.verb) })`. 인자는 읽지 않는다.
    - 머리 주석에 `move`(입력 동사 그대로, `command2.c:302·338-345`, 대각 줄임 미정규화, 로컬 거부 없음)를 더한다. 기존 함수·`MOVEMENT_LOCAL_REJECT`는 바꾸지 않는다.
  - [x] T1.4 — Register the move row after the kick row in HANDLERS
    - `['kick', …]` 행 바로 뒤에 `['move', (parsed) => interpretMovementCommand('move', parsed)],` 한 줄. 그 밖의 줄은 바꾸지 않는다.
  - [x] T1.5 — Replace the 북 passthrough row in interpretCommandLine.test.ts
    - passthrough 표의 `['북'],`을 `['건강'],`으로 교체한다(D17). 다른 줄은 바꾸지 않는다.
- **Completion Criteria**:
  - [x] `pnpm --filter client test`가 exit 0이고 T1.2의 새 케이스가 통과한다
  - [x] 이동 표 — `grep -cE "// global\.c:[0-9]+" packages/client/src/commandLine/interpretCommandLine.move.test.ts`가 43 이상이고 `grep -cE "// command2\.c:3[0-9]{2}" packages/client/src/commandLine/interpretCommandLine.move.test.ts`가 7 이상이다
  - [x] 대각 줄임 유지 — `interpretCommandLine.move.test.ts`에 `ㅂㄷ`·`ㅂㅅ`·`ㄴㄷ`·`ㄴㅅ`가 입력 그대로인 케이스와 `normalizeMove('24')`·`normalizeMove('나가는길')` 케이스가 있다(Story 보고서에 케이스 이름 목록)
  - [x] 줄임말 대기열 — `App.coreVerbs.test.tsx`의 `북;북;동` 0/100/200ms 케이스와 줄임말 `북` 우선 케이스가 통과한다
  - [x] `interpretCommandLine.ts` 추가 줄 1·삭제 줄 0, 추가 줄이 `['kick', …]` 행 바로 다음 줄이다(공통 지침 명령)
  - [x] `git diff -U0 "$BASE" -- packages/client/src/commandLine/interpretCommandLine.test.ts | grep -E '^[-+][^-+]'`의 출력이 `-    ['북'],`·`+    ['건강'],` 두 줄이다
  - [x] 기존 테스트 파일 — `git diff --diff-filter=M --name-only "$BASE" -- '*.test.ts' '*.test.tsx'`의 출력이 `packages/client/src/commandLine/interpretCommandLine.test.ts`뿐이다
  - [x] 공통 지침의 shared·server diff 0, `version.ts` diff 0, 무변경 파일 diff 0 명령이 모두 exit 0이고 출력이 없다
  - [x] 줄 수 — `interpretMovementCommand.ts` ≤ B + 45, `interpretCommandLine.ts` ≤ B + 11, `interpretCommandLine.test.ts` ≤ B + 0, 새 테스트 파일 각각 400줄 미만
  - [x] `pnpm --filter client type-check`·`pnpm --filter client lint`가 exit 0이다
  - [x] Story 1 보고서에 B·`BASE`·앵커 행 위치·post-office-mail 병합 여부·iconv 구간이 있다
- **Done**: 6dac1058b4c8fa34856237b9b454e7aaf595dd00
- **Commit**: `feat(client): 입력란 이동 동사를 원본 정규화대로 world:move로 보낸다`
  ```
  방향어·숫자·자모·PUA·방 고유 출구어로 풀리는 입력을 입력한 동사 그대로
  command2.c:338-345 순서로 정규화해 world:move로 보낸다. 숫자는 첫 글자,
  자모·PUA·나가는 정확 일치로 판정해 대각 줄임(ㅂㄷ 등)은 그대로 남는다.
  인자는 버리고 로컬 거부는 없다 — 출구·전투 판정은 서버가 한다.

  Closes #342
  ```

### [x] Story 2: 입력란 공격·주문·배워/연마 동사를 인자 해석해 보낸다
- **Type**: tdd
- **Goal**: 새 `interpretCoreVerbCommand.ts`가 `attack`·`cast`·`study`를 SOV 인자 해석으로 `combat:attack`·`progress:cast`·`progress:study`로 보내고, 필수 인자 없음·서수 범위 밖만 `CORE_VERB_LOCAL_REJECT`의 원문으로 로컬 거부한다(G2, D4·D5·D6·D9·D10).
- **Tasks**:
  - [x] T2.1 — Write failing table tests for attack, cast and study
    - 새 `commandLine/interpretCoreVerbCommand.test.ts`(행마다 `// <파일>:<줄>`, 기대값 리터럴, `interpretCommandLine` 경유):
      - 공격(`command5.c:59-80`): 동사 변형 `공격`·`공`·`쳐`·`때려`와 접두 `때`(먼저 `resolveVerb('때') === 'attack'` 단언). 인자 0(`공격`·`3 공격`) → reject "누구를 공격하시려구요?"(`command5.c:60`). `쥐 공격` → `{type:'combat:attack', target:'쥐'}`, `쥐 1 공격` → 서수 생략, `쥐 2 공격` → `ordinal: 2`, `쥐 99 공격` → `ordinal: 99`, `쥐 0`·`쥐 100`·`쥐 -1`·`쥐 100000000000000000000 공격` → reject "그런건 여기 없습니다."(`command5.c:80`). 둘째 이후 인자 버림: `쥐 고양이 공격` → `target:'쥐'`만. 33자 이름 → 32자로 절단. 없는 대상 이름(`없는놈 공격`)은 명령으로 나간다.
      - 주문(`magic1.c:33-70·894·1025-1036`): 인자 0(`주문`) → reject "어떤 주술을 펼치실겁니까?"(`magic1.c:34`). 인자 1 `화염 주문` → `{type:'progress:cast', spell:'화염'}`(대상 필드 없음), `화염 0 주문`·`화염 100 주문` → 주문 이름 서수는 버려 같은 명령. 인자 2 `화염 쥐 주문` → `{spell:'화염', target:'쥐'}`, `화염 쥐 2 주문` → `ordinal: 2`, `화염 쥐 99 주문` → `ordinal: 99`, `화염 쥐 0`·`화염 쥐 100 주문` → reject "그런 것은 여기에 존재하지 않습니다."(`magic1.c:1036`). 셋째 이후 버림. 33자 주문 이름 → 32자. 모르는 주문 이름(`모르는주문 주문`)은 명령으로 나간다.
      - 배워·연마(`magic1.c:268-296`): 동사 `배워`·`연마`와 접두 `배`·`연`(각각 `resolveVerb` 단언). 인자 0 → reject "무엇을 연마하실려고요?"(`magic1.c:269`). `비법서 연마` → `{type:'progress:study', target:'비법서'}`, 서수 1 생략·2·99 싣기, 서수 0·100·-1 → reject "그런 것을 소지하고 있지 않습니다."(`magic1.c:296`). 둘째 이후 버림.
      - `verbValue`(동사 값, 원본 `val[0]`)를 읽지 않는다: `3 공격`·`3 주문`·`3 연마`는 인자 0개라 각각 인자 없음 거부다.
    - `interpretCommandLine.coreVerbs.property.test.ts`에 G2 동사 변형(`공격`·`공`·`쳐`·`때려`·`주문`·`배워`·`연마`) 문장 arbitrary를 더하고 (3) `reject`면 문구가 `Object.values(CORE_VERB_LOCAL_REJECT)` 안에 있다를 단언한다.
    - `App.coreVerbs.test.tsx`에 `화염 주문{Enter}` 프레임이 `CastForm` 자기 대상 송신 프레임(`App.test.tsx`의 주문 폼 케이스 관용구로 자기 대상 선택 후 `주문` 버튼)과 같고 `{ type: 'progress:cast', spell: '화염' }`임을, `공격{Enter}`는 프레임 없이 오류 배너에 "누구를 공격하시려구요?"가 보임을 더한다.
  - [x] T2.2 — Implement interpretCoreVerbCommand.ts for attack, cast and study
    - `export type CoreVerbHandler = 'attack' | 'cast' | 'study'`, `export const CORE_VERB_LOCAL_REJECT`(스펙 §3.3 키 6개, 항목마다 `// <파일>:<줄>`), `export function interpretCoreVerbCommand(handler, parsed)`.
    - 공격·연마: 첫 인자 `toArgNameForm`, null이면 범위 밖 문구. 주문: 첫 인자 `truncateTarget(word)`(서수 버림), 둘째 인자 `toArgNameForm` → `{ spell, ...nameForm }`, 둘째 인자가 없으면 `{ type: 'progress:cast', spell }`.
    - 머리 주석: 원본 위치, 로컬 거부 두 경우(D9)와 알려진 차이(공격 class 0·대기, 주문 실명·벙어리·주문 이름 판정이 원본에서 먼저), 이름 지목과 버튼 id 지목의 차이(D10).
  - [x] T2.3 — Register attack, cast and study rows and the import in interpretCommandLine.ts
    - `interpretChatCommand` import 블록 바로 뒤에 `import { interpretCoreVerbCommand } from './interpretCoreVerbCommand.js'` 한 줄.
    - `['move', …]` 행 바로 뒤에 `['attack', …]`·`['cast', …]`·`['study', …]` 세 줄(`(parsed) => interpretCoreVerbCommand('<handler>', parsed)`).
    - 기존 머리 주석 4줄 바로 뒤에 한 줄: `// 핵심 동사(이동·공격·주문·연마·수련·도망·숨어·잠력격발·소지품)는 버튼과 같은 와이어 명령으로 보낸다(command-line-core-verbs).`
  - [x] T2.4 — Update the existing passthrough rows and property reject set
    - `interpretCommandLine.test.ts`: `['주문'],` → `['정보'],`, `['화염 주문'],` → `['문 가'],`.
    - `interpretCommandLine.property.test.ts`: `import { CORE_VERB_LOCAL_REJECT } from './interpretCoreVerbCommand.js'` 1줄, `const CORE_VERB_REJECT_MESSAGES: ReadonlySet<string> = new Set(Object.values(CORE_VERB_LOCAL_REJECT))` 1줄, `assertWellFormed`의 OR 체인에 `CORE_VERB_REJECT_MESSAGES.has(result.message) ||` 1줄. 기존 줄은 바꾸지 않는다.
- **Completion Criteria**:
  - [x] `pnpm --filter client test`가 exit 0이고 T2.1의 새 케이스가 통과한다
  - [x] 원본 대조 — `grep -cE "// (command5|magic1)\.c:[0-9]+" packages/client/src/commandLine/interpretCoreVerbCommand.test.ts`가 6 이상이고, 세 거부 문구 리터럴(`누구를 공격하시려구요\?`·`어떤 주술을 펼치실겁니까\?`·`무엇을 연마하실려고요\?`)이 각각 1회 이상 나온다(`grep -cE`)
  - [x] 경계 — 공격·주문 대상·연마 각각에 서수 0·1·99·100 케이스와 인자 없음 케이스가 있다(Story 보고서에 케이스 이름 목록)
  - [x] 서버 판정 입력 — `없는놈 공격`·`모르는주문 주문`이 `kind: 'command'`인 케이스가 통과한다
  - [x] `grep -cE "// (command5|magic1)\.c:[0-9]+" packages/client/src/commandLine/interpretCoreVerbCommand.ts`가 6 이상이다(거부 표 항목 주석)
  - [x] `interpretCommandLine.ts` 누적 추가 줄 6·삭제 줄 0, `['kick'` 다음 4줄이 `['move'`·`['attack'`·`['cast'`·`['study'` 순이다
  - [x] `git diff -U0 "$BASE" -- packages/client/src/commandLine/interpretCommandLine.test.ts | grep -cE '^-[^-]'`가 3이고 삭제 줄이 `['북'],`·`['주문'],`·`['화염 주문'],`뿐이다
  - [x] `git diff -U0 "$BASE" -- packages/client/src/commandLine/interpretCommandLine.property.test.ts`의 삭제 줄 수(`grep -cE '^-[^-]'`)가 0, 추가 줄 수(`grep -cE '^\+[^+]'`)가 3 이하이고 추가 줄이 모두 `CORE_VERB`를 포함한다
  - [x] 기존 테스트 파일 — `git diff --diff-filter=M --name-only "$BASE" -- '*.test.ts' '*.test.tsx'`의 출력이 `interpretCommandLine.test.ts`·`interpretCommandLine.property.test.ts`의 부분집합이다
  - [x] 공통 지침의 shared·server diff 0, `version.ts` diff 0, 무변경 파일 diff 0 명령이 모두 exit 0이고 출력이 없다
  - [x] 줄 수 — `interpretCoreVerbCommand.ts` ≤ 150, `interpretCommandLine.property.test.ts` ≤ B + 3, 새 테스트 파일 각각 400줄 미만
  - [x] `pnpm --filter client type-check`·`pnpm --filter client lint`가 exit 0이다
- **Done**: 0d01a6e5535faf5eb8dfe7bb063042808ce1e093
- **Commit**: `feat(client): 입력란 공격·주문·배워/연마 동사를 인자 해석해 보낸다`
  ```
  공격·주문·배워/연마를 SOV 인자 해석으로 combat:attack·progress:cast·
  progress:study로 보낸다. 주문은 첫 인자가 주문 이름, 둘째 인자가 대상이고
  대상이 없으면 자기 대상 프레임과 같다. 와이어가 받지 못하는 입력(필수 인자
  없음·서수 1~99 밖)만 원본 문구로 로컬 거부하고 나머지는 서버가 판정한다.

  Closes #342
  ```

### [x] Story 3: 입력란 수련·도망·숨어·잠력격발·소지품 동사를 명령으로 보낸다
- **Type**: tdd
- **Goal**: `train`·`flee`·`up_dmg`·`inventory`는 인자를 버리고 `progress:train`·`combat:flee`·`combat:upDmg`·`inventory:list`를, `hide`는 인자가 없을 때만 `world:hide`를 보내고 인자가 있으면 passthrough로 둔다(G3, D7·D8).
- **Tasks**:
  - [x] T3.1 — Write failing tests for train, flee, hide, up_dmg and inventory
    - `interpretCoreVerbCommand.test.ts`에 더한다(행마다 원본 위치 주석):
      - `수련`(`command7.c:529`) → `{type:'progress:train'}`, `도망`·`도`(`command7.c:19`) → `{type:'combat:flee'}`, `잠력격발`(`command9.c:202`) → `{type:'combat:upDmg'}`, `소지품`·접두 `소`(`command2.c:1193`, `resolveVerb('소') === 'inventory'` 단언) → `{type:'inventory:list'}`. 각 동사에 인자 0개·여러 개(`철수 2 사과 수련` 등) 모두 같은 명령.
      - 정확 일치 우선: `resolveVerb('수련') === 'train'`이고 `interpretCommandLine('수련')`이 `progress:train`이다(표에서 `수련장`(move)이 앞서도, `command1.c:589-634`). 대조로 `수`는 Story 1대로 `world:move{direction:'수'}`.
      - 숨어·숨겨(`command5.c:765`): `숨어`·`숨겨`·접두 `숨` 인자 0 → `{type:'world:hide'}`, `사과 숨겨`·`사과 2 숨어` → `{ kind: 'passthrough' }`(`command5.c:798-832` 물건 숨기기 미이식).
      - 비전투 도망 등 서버 판정은 명령으로 나간다(인자 없는 동사는 로컬 거부가 없다).
    - `interpretCommandLine.coreVerbs.property.test.ts`에 G3 동사(`수련`·`도망`·`도`·`숨어`·`숨겨`·`잠력격발`·`소지품`) 문장을 더하고, 이 동사들은 `reject`가 나오지 않음을 단언한다.
    - `App.coreVerbs.test.tsx`에 `소지품`·`수련`·`도망`·`숨어`·`잠력격발` 입력란 제출 프레임이 각 `ActionBar` 버튼 클릭 프레임과 같음을 더한다. 버튼이 활성인 상태는 `App.test.tsx`의 해당 버튼 케이스(도망·숨어·잠력격발 활성 조건)와 같은 이벤트로 만든다.
  - [x] T3.2 — Add train, flee, hide, up_dmg and inventory branches to interpretCoreVerbCommand
    - `CoreVerbHandler`에 `'train' | 'flee' | 'hide' | 'up_dmg' | 'inventory'`를 더하고 `switch` 갈래를 둔다. `hide`는 `parsed.args.length === 0`이면 `world:hide`, 아니면 `{ kind: 'passthrough' }`(types.ts의 기존 형태를 쓴다).
    - 머리 주석에 인자 없는 동사(원본 함수가 `cmnd` 인자를 읽지 않음)와 D8(물건 숨기기 미이식, passthrough 유지)을 더한다.
  - [x] T3.3 — Register the five argument-free rows after the study row
    - `['study', …]` 행 바로 뒤에 `['train', …]`·`['flee', …]`·`['hide', …]`·`['up_dmg', …]`·`['inventory', …]` 다섯 줄.
- **Completion Criteria**:
  - [x] `pnpm --filter client test`가 exit 0이고 T3.1의 새 케이스가 통과한다
  - [x] 원본 대조 — `grep -cE "// (command7|command9|command2|command5)\.c:[0-9]+" packages/client/src/commandLine/interpretCoreVerbCommand.test.ts`가 Story 2 끝 값보다 5 이상 늘었다(Story 보고서에 전후 값)
  - [x] 숨어 분기 — `사과 숨겨`·`사과 2 숨어`가 passthrough, `숨어`·`숨겨`가 `world:hide`인 케이스가 통과한다
  - [x] 정확 일치 우선 — `수련` → `progress:train`, `수` → `world:move{direction:'수'}` 케이스가 통과한다
  - [x] App 송신 프레임 — `App.coreVerbs.test.tsx`의 다섯 버튼 대조 케이스가 통과한다
  - [x] `interpretCommandLine.ts` 누적 추가 줄 11·삭제 줄 0, `grep -nE -A9 "^  \['kick'," packages/client/src/commandLine/interpretCommandLine.ts`의 다음 9줄이 `move`·`attack`·`cast`·`study`·`train`·`flee`·`hide`·`up_dmg`·`inventory` 순이다
  - [x] `grep -nE "'(health|info)'" packages/client/src/commandLine/interpretCommandLine.ts`가 exit 1이고 출력이 없다(D1·D12 — 건강·정보는 passthrough 유지)
  - [x] 기존 테스트 파일 — `git diff --diff-filter=M --name-only "$BASE" -- '*.test.ts' '*.test.tsx'`의 출력이 `interpretCommandLine.test.ts`·`interpretCommandLine.property.test.ts`의 부분집합이다
  - [x] 공통 지침의 shared·server diff 0, `version.ts` diff 0, 무변경 파일 diff 0 명령이 모두 exit 0이고 출력이 없다
  - [x] 줄 수 — `interpretCoreVerbCommand.ts` ≤ 150, `interpretCommandLine.ts` ≤ B + 11, 새 테스트 파일 각각 400줄 미만
  - [x] `pnpm --filter client type-check`·`pnpm --filter client lint`가 exit 0이다
- **Done**: 452d2bae1113d78fc1c25ae8576702e7be8a92a5
- **Commit**: `feat(client): 입력란 수련·도망·숨어·잠력격발·소지품 동사를 명령으로 보낸다`
  ```
  수련·도망·잠력격발·소지품은 인자를 버리고 행동 막대 버튼과 같은 명령을
  보낸다. 숨어·숨겨는 인자가 없을 때만 world:hide를 보내고, 인자가 있으면
  이식되지 않은 물건 숨기기 분기라 지금처럼 원문을 그대로 넘긴다.

  Closes #342
  ```

### [x] Story 4: 연마 성공 이벤트를 원문 첫 문장으로 그린다
- **Type**: tdd
- **Goal**: `describeTeachEvent`에 `progress:studied` 갈래를 더해 `magic1.c:330` 첫 문장(`%s` = `spellName`, `\n` 조각은 공백 하나로 잇기)을 그리고, `describeEvent`의 JSON 폴백을 벗어나게 한다(G3, D11).
- **Tasks**:
  - [x] T4.1 — Write a failing progress:studied row in describeTeachEvent.test.ts
    - 공통 지침의 `magic1.c:259-342` iconv 출력에서 `:330` 첫 문장을 확정해 보고서에 붙인다.
    - `cases` 배열 끝에 `// magic1.c:330` 주석과 함께 `['progress:studied', { type: 'progress:studied', spellNo: 7, spellName: '화염구', spells: <16개 0 배열>, consumedObjectId: 'obj-1' }, '<원문 첫 문장 리터럴, %s=화염구>']` 한 행을 더한다. 기존 `it.each(cases)` 두 블록(직접 호출·`describeEvent` 위임)이 이 행을 함께 돈다. 둘째 문장(`:332`)은 기대값에 없다.
  - [x] T4.2 — Add the progress:studied branch to describeTeachEvent
    - `case 'progress:studied': return …`(원문 첫 문장, `spellName` 보간). `spells`·`consumedObjectId`는 읽지 않는다.
    - 머리 주석 첫 줄을 "전수·연마 결과 이벤트"로 바꾸고, 변환 규칙 목록에 `progress:studied(:330)` 항목과 둘째 문장(`:332`)을 그리지 않는 이유(비법서 이름이 이벤트에 없고, 실으려면 와이어 변경이 필요 — D15)를 더한다. 둘째 문장 원문은 주석에도 옮기지 않고 줄 번호로만 가리킨다.
- **Completion Criteria**:
  - [x] `pnpm --filter client test`가 exit 0이고 `describeTeachEvent.test.ts`의 `progress:studied` 행이 직접 호출·`describeEvent` 위임 두 블록 모두에서 통과한다
  - [x] `grep -cE "// magic1\.c:330" packages/client/src/components/describeTeachEvent.test.ts`가 1 이상이다
  - [x] 둘째 문장 미표시 — `grep -nE "연마를 마치자" packages/client/src/components/describeTeachEvent.ts`가 exit 1이고 출력이 없다
  - [x] `git diff -U0 "$BASE" -- packages/client/src/components/describeTeachEvent.test.ts | grep -cE '^-[^-]'`가 0이다
  - [x] `describeEvent.ts` 무변경 — `git diff --exit-code "$BASE" -- packages/client/src/components/describeEvent.ts`가 exit 0이다
  - [x] 기존 테스트 파일 — `git diff --diff-filter=M --name-only "$BASE" -- '*.test.ts' '*.test.tsx'`의 출력이 `interpretCommandLine.test.ts`·`interpretCommandLine.property.test.ts`·`describeTeachEvent.test.ts`의 부분집합이다
  - [x] 공통 지침의 shared·server diff 0, `version.ts` diff 0, 무변경 파일 diff 0 명령이 모두 exit 0이고 출력이 없다
  - [x] 줄 수 — `describeTeachEvent.ts` ≤ B + 10, `describeTeachEvent.test.ts` ≤ B + 12
  - [x] `pnpm --filter client type-check`·`pnpm --filter client lint`가 exit 0이다
- **Done**: aae0afb4341087fc3f8d47b2f7e0829318c83ff1
- **Commit**: `feat(client): 연마 성공 이벤트를 원문 첫 문장으로 그린다`
  ```
  progress:studied를 JSON 덤프 대신 magic1.c:330 첫 문장으로 로그에 그린다.
  둘째 문장은 비법서 이름이 이벤트에 없어 그리지 않는다. 입력란이 연마의
  유일한 경로가 되어 결과 문장이 필요하다.

  Closes #342
  ```

### [ ] Story 5: 입력란 핵심 동사 기준 문서
- **Type**: config
- **Goal**: 새 `docs/specs/command-line-verbs.md`에 동사별 매핑·로컬 거부 표·원본과의 차이·남는 passthrough 목록을 두고, `items-equipment.md` §텍스트 입력 모듈 표에 두 모듈 행과 링크를 더한다(D16).
- **Tasks**:
  - [ ] T5.1 — Write docs/specs/command-line-verbs.md
    - 절: 개요(범위 아홉 동사, 클라이언트만 바뀜·와이어 무변경 D15, 해석 흐름 위치), 동사별 매핑(스펙 §3.2 표 — handler·원본 위치·인자·결과, 버튼 경로 대조 D10), 이동 정규화(D3 표 — 숫자 첫 글자·자모/PUA/`나가` 정확 일치·대각 줄임 유지·입력 동사 그대로), 로컬 거부 표(§3.3 키·문구·원본 위치), 원본과의 차이(D3 접두 입력, D8 물건 숨기기 passthrough, D9 거부 순서 차이, D10 이름 지목, D11 연마 둘째 문장 생략), 줄임말 대기열과의 관계(D14), 남는 passthrough 동사 목록과 배정 이슈(스펙 §5 표 그대로), 관련 문서.
    - 원본 줄 번호는 Story 1~4 보고서에서 확정한 값으로 쓴다.
  - [ ] T5.2 — Add two module rows with links to items-equipment.md
    - §텍스트 입력의 모듈 표에 `interpretMovementCommand.ts`(이동 확장·`move` 정규화)와 `interpretCoreVerbCommand.ts`(공격·주문·연마·수련·도망·숨어·잠력격발·소지품, `CORE_VERB_LOCAL_REJECT`) 두 행을 더하고 각 행에 `[command-line-verbs.md](command-line-verbs.md)` 링크를 둔다. 다른 줄은 바꾸지 않는다.
- **Completion Criteria**:
  - [ ] `test -f docs/specs/command-line-verbs.md`가 exit 0이고 `wc -l < docs/specs/command-line-verbs.md`가 300 이하다
  - [ ] `grep -cE "CORE_VERB_LOCAL_REJECT|world:move|combat:attack|progress:cast|progress:study|progress:train|combat:flee|world:hide|combat:upDmg|inventory:list" docs/specs/command-line-verbs.md`가 10 이상이다
  - [ ] 로컬 거부 문구 6개(`누구를 공격하시려구요\?`·`그런건 여기 없습니다\.`·`어떤 주술을 펼치실겁니까\?`·`그런 것은 여기에 존재하지 않습니다\.`·`무엇을 연마하실려고요\?`·`그런 것을 소지하고 있지 않습니다\.`)가 각각 `grep -cE`로 1 이상이다
  - [ ] 남는 passthrough 목록 — `grep -cE "#34[3-9]|#350|#351|#37" docs/specs/command-line-verbs.md`가 10 이상이다
  - [ ] `git diff -U0 "$BASE" -- docs/specs/items-equipment.md | grep -cE '^-[^-]'`가 0이고 `grep -cE '^\+[^+]'`가 2이며, 추가 두 줄이 모두 `command-line-verbs.md`를 포함한다
  - [ ] 줄 수 — `items-equipment.md` ≤ B + 2
  - [ ] 공통 지침의 shared·server diff 0, `version.ts` diff 0, 무변경 파일 diff 0 명령이 모두 exit 0이고 출력이 없다
  - [ ] 문서만 바뀜 — 커밋 직전 `git diff --exit-code --name-only HEAD -- packages`가 exit 0이고 출력이 없다(이 Story의 작업 트리·스테이징 변경에 코드가 없다)
- **Commit**: `docs(specs): 입력란 핵심 동사 기준 문서를 추가한다`
  ```
  입력란 핵심 동사 아홉 개의 와이어 매핑, 이동 정규화, 로컬 거부 문구 표,
  원본과의 차이, 남는 passthrough 동사와 배정 이슈를 command-line-verbs.md에
  정리하고 items-equipment.md 명령 입력란 모듈 표에서 링크한다.

  Closes #342
  ```
