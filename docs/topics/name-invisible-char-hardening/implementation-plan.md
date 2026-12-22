# Implementation Plan: name-invisible-char-hardening

## Overview
이름 금지 집합(`containsForbiddenNameChars`·`stripForbiddenNameChars`)에 `Default_Ignorable_Code_Point` 전체(17개 범위 열거)와 U+2800을 더하고, 채팅 본문은 지우는 집합을 그대로 둔 채 빈 판정만 넓힌다(G1·G2). 같은 Story에서 줄임말 캐릭터 문서 저장 스키마가 이름 금지 문자 검사를 하지 않게 분리해(G4), 집합 확장으로 캐릭터 문서 로드가 깨지지 않게 한다. 다음 Story는 명명 입력란이 지우고 자른 뒤 공백만 남은 이름을 `''`로 보내고 와이어가 공백만 있는 이름을 막게 하며(G3), 입력란→와이어 property(G5)와 실소켓 통합 테스트를 더한다. 마지막 Story는 `PROTOCOL_VERSION`을 병합 직전 develop + 1로 올리고 기준 문서를 갱신한다(G6). 원본(EUC-KR)에는 이번에 막는 문자가 없어 모두 포트 고유 방어다.

## Spec Reference
> Based on: `docs/topics/name-invisible-char-hardening/spec.md` (커밋 38df22ff)
> 결정 기록: `docs/topics/name-invisible-char-hardening/spec-decisions.md`

## Prerequisites

모든 Story가 같은 검사 틀을 쓴다. 명령은 저장소 루트에서 zsh로 실행한다. `<LOCAL>`은 `docs/_local/topics/name-invisible-char-hardening`이다.

### P-0 기준점과 추가 줄
- 착수 때 한 번: `MB=$(git merge-base origin/develop HEAD)` — 이후 모든 diff 검사의 기준이다(P-M에서만 다시 잰다).
- 추가 줄 함수: `added() { git diff -U0 "$MB" -- "$@" | grep -E '^\+[^+]'; }`
- 새 파일은 만든 직후 `git add -N <경로>`로 intent-to-add 해 `git diff "$MB"`에 잡히게 한다.

### P-L 줄 수 상한
- B는 `$MB`에서 잰다: 각 대상 파일에 `printf '%s %s\n' <파일> "$(git show "$MB:<파일>" | wc -l | tr -d ' ')"`를 실행해 `<LOCAL>/line-baseline.txt`에 적는다(대상: 아래 표 9개 파일).
- 상한은 스펙 §3.8 표 그대로이고, 단 하나 `chatText.test.ts`만 B로 둔다(아래 "스펙과 다르게 판단한 점" 1).

| 파일 | B(566142bd 실측) | 상한 |
|---|---|---|
| `packages/shared/src/protocol/chatText.ts` | 71 | B + 24 |
| `packages/shared/src/protocol/aliasCommands.ts` | 112 | B + 10 |
| `packages/shared/src/protocol/renameRememberCommands.ts` | 63 | B + 3 |
| `packages/client/src/commandLine/interpretRenameRememberCommand.ts` | 83 | B + 4 |
| `packages/server/src/ws/fsm/sessionDeciders.ts` | 279 | B + 1 |
| `packages/shared/src/protocol/version.ts` | 88 | B + 4 |
| `packages/shared/src/protocol/chatText.test.ts` | 226 | B |
| `packages/shared/src/protocol/version.test.ts` | 13 | B |
| `packages/shared/src/protocol/index.test.ts` | 129 | B |

- 검사: 각 파일 `wc -l < <파일>` ≤ 상한. 새 파일은 800줄 이하.

### P-A 추가 전용
- 기존 파일은 추가만 한다. `git diff --numstat "$MB"`의 둘째 열(삭제 수)이 0이 아닌 파일은 아래 예외 표의 파일뿐이고, 삭제 수는 표의 상한 이하다. 검사: `git diff --numstat "$MB" | awk '$2 > 0 {print $2, $3}'`의 각 줄을 표와 대조한다.

| 파일 | 기대 삭제 상한 | 바뀌는 줄(파일을 읽어 산정) | Story |
|---|---|---|---|
| `packages/shared/src/protocol/chatText.ts` | 11 | 머리 주석 :4–8(집합 설명), :25 JOINER 주석, :30 `FORBIDDEN_NAME_RE`, :31–32 빈 본문 주석·`BLANK_BODY_RE`, :59 `containsForbiddenNameChars` 문서 주석, :66 `stripForbiddenNameChars` 문서 주석 | 1 |
| `packages/shared/src/protocol/aliasCommands.ts` | 6 | :15 D18 주석, :68 이름 문서 주석, :69 `export const aliasNameSchema = z`(→ 저장 이름 스키마 선언), :80 `.refine(...NO_FORBIDDEN_NAME_CHARS)`(→ `aliasNameSchema` 파생으로 이동), :89–90 `aliasEntrySchema` 주석·정의 | 1 |
| `packages/server/src/ws/fsm/sessionDeciders.ts` | 1 | :141 머리 주석 집합 설명 | 1 |
| `packages/shared/src/protocol/chatText.test.ts` | 1 | :199 하단 import(상단 import 블록으로 이동) | 1 |
| `packages/shared/src/protocol/renameRememberCommands.ts` | 2 | :42 스키마 문서 주석, :51 `name` refine | 2 |
| `packages/client/src/commandLine/interpretRenameRememberCommand.ts` | 3 | :61 함수 문서 주석("비어도 보낸다"), :72 `const name = …`(→ `cut` + 공백 판정 2줄), 머리 주석 1줄 | 2 |
| `packages/shared/src/protocol/renameRememberCommands.property.test.ts` | 2 | :8–9 수락 규칙 주석 중 1줄, :16 `expected` 참조 모델 | 2 |
| `packages/client/src/commandLine/interpretRenameRememberCommand.property.test.ts` | 1 | :30 `normalizeName` 참조 모델 | 2 |
| `packages/shared/src/protocol/version.ts` | 1 | :88 `PROTOCOL_VERSION` | 3 |
| `packages/shared/src/protocol/version.test.ts` | 2 | :5 테스트 이름, :6 단언 | 3 |
| `packages/shared/src/protocol/index.test.ts` | 1 | :97 번호 단언 | 3 |
| `docs/specs/transport-protocol.md` | 4 | :31 현재 번호, :33 "직전 bump" → "그 전 bump"(맨 앞 단어만), :365 본문 빈 판정 문장, :368 이름 금지 문자 규칙 | 3 |
| `docs/specs/auth-session.md` | 1 | :66 생성 이름 금지 문자 설명 | 3 |
| `docs/specs/growth-personal-commands.md` | 4 | :102 와이어 주석, :126 입력란 4단계, :139·:157 빈 이름 행 | 3 |
| `docs/specs/command-aliases.md` | 1 | D18 문자 위생 행 | 3 |
| `docs/specs/persistence.md` | 1 | :53 `aliases` 엔트리 설명 | 3 |

- 줄 번호는 `$MB` 기준이다. 착수 때 해당 줄이 표의 내용과 다르면 내용 기준으로 찾고, 삭제 수 상한은 그대로 둔다.

### P-F 동결 (merge-base 대비 diff 0)
- 검사: `git diff --exit-code "$MB" -- <경로들>`이 출력 없이 exit 0. 경로(모두 실제 존재 확인함):
  - `packages/shared/src/schema` (`schema/character.ts` 포함 — **`git diff --exit-code "$MB" -- packages/shared/src/schema/character.ts`를 Story마다 따로 실행**)
  - `packages/shared/src/protocol/commands.ts` `events.ts` `index.ts` `chatEvents.ts` `skillEvents.ts` `boardEvents.ts` `aliasEvents.ts` `mailCommands.ts` `memoCommands.ts` `memoEvents.ts` `titleDescriptionCommands.ts` `forgeCommands.ts` `boardCommands.ts` `payloads.ts`
  - `packages/shared/src/naming`
  - `packages/server/src/ws/handlers` `packages/server/src/ws/router.ts` `packages/server/src/ws/commandRegistryDeps.ts` `packages/server/src/ws/roomChannelPortAssembly.ts` `packages/server/src/ws/mongoSocketHarness.testutil.ts` `packages/server/src/ws/wsTestClient.testutil.ts`
  - `packages/server/src/items` `packages/server/src/character` `packages/server/src/memo` `packages/server/src/board` `packages/server/src/mail` `packages/server/src/chat` `packages/server/src/repo`
  - `packages/client/src/commandLine/interpretTitleDescriptionCommand.ts` `interpretAliasCommand.ts` `interpretMailCommand.ts` `interpretMemoCommand.ts` `interpretCommandLine.ts` `tokenizeCommandLine.ts`, 그리고 `packages/client/src/commandLine/composer*.ts`(셸이 펼치게 따옴표 없이 쓰되, 실행 전 `ls packages/client/src/commandLine/composer*.ts`가 파일을 나열하는지 확인)
  - `packages/client/src/components` `packages/client/src/transport` `data` `legacy`
- 착수 때 위 경로 중 하나라도 `git ls-tree "$MB" -- <경로>`가 빈 출력이면 그 경로를 목록에서 빼고 Story 보고서에 적는다.

### P-G grep 검사
- `added` 줄에만 `grep -E`를 건다. 일치가 없어야 하는 검사의 합격 조건은 "출력 0줄, exit 1"이다. 도구에 넘기는 glob은 모두 작은따옴표로 감싼다.
- 공통: `added packages | grep -E 'console\.log|\bany\b|@ts-ignore|eslint-disable'`는 출력 0, exit 1.

### P-T 기존 테스트 수정 허용 목록
스펙 §3.8 예외 + 실제 파일 확인 결과. 아래 밖의 기존 테스트 파일은 고치지 않는다.

| 파일 | 허용 수정 | 근거 |
|---|---|---|
| `packages/shared/src/protocol/version.test.ts` | :5 이름·:6 단언 2줄 | 스펙 §3.8 |
| `packages/shared/src/protocol/index.test.ts` | :97 1줄 | 스펙 §3.8 |
| `packages/shared/src/protocol/chatText.test.ts` | :199 import 삭제 + 상단 import 블록(:3–7)에 `stripForbiddenNameChars,` 1줄 추가. 단언 수정 없음 | 스펙 §3.8, #378-2 |
| `packages/shared/src/protocol/renameRememberCommands.property.test.ts` | :16 `expected`에 `&& (name === '' \|\| name.trim() !== '')` 추가, 주석 1줄 | **planner 추가** — 참조 모델이 G3 이전 와이어 규칙(`' '` 수락)을 그대로 적었다. fc `binary` 문자열이 `' '`·`'\u3000'` 한 글자를 내면 결정적으로 어긋난다 |
| `packages/client/src/commandLine/interpretRenameRememberCommand.property.test.ts` | :29–31 `normalizeName`이 자른 결과가 `trim() === ''`이면 `''`를 돌려주게 1줄 수정 + 1줄 추가 | **planner 추가** — 참조 모델이 G3 이전 입력란 규칙이다. `nameUnit`에 `' '`·`'\t'`·`'\u200D'`가 있어 공백만 이름이 자주 생성된다 |

확인 결과 깨지지 않는 기존 테스트(수정 대상 아님):
- `chatText.test.ts` — 이름 금지 단언은 표의 문자가 계속 금지라 통과, false 사례(`가람`·`가 람`·`''`)는 새 집합 밖, property는 `containsForbiddenNameChars`·`normalizeChatText` 호출로 판정하고 :192 빈 결과 단언(`^[\s\u200C\u200D]*$` 아님)은 새 빈 판정이 더 넓어 계속 성립한다.
- `aliasCommands.test.ts` — 정의(:111–112)·삭제(:158–159) 이름 금지 거부 단언은 와이어가 계속 막아 통과.
- `aliasEvents.test.ts`·`aliasWire.test.ts` — `alias:table` 엔트리 사례에 금지 문자가 없다.
- `packages/shared/src/schema/character.aliases.test.ts` — 이름 금지 문자 거부 단언이 없다(본문 제어문자 거부 :71–74는 본문 스키마 불변으로 통과).
- `titleDescriptionCommands.property.test.ts:32`·`interpretTitleDescriptionCommand.property.test.ts:72`·`createNameRule.cross.test.ts:102`·`devSeedSessionAuth.test.ts:67·77` — 기대값을 함수 호출로 계산한다.
- `interpretRenameRememberCommand.test.ts:116–124` — 기대 `name`이 `''` 또는 보이는 글자가 있어 G3 뒤에도 같다.

### P-X 목록 밖 테스트가 깨질 때
- P-T 목록 밖의 기존 테스트가 실패하면 고치지 않는다. 커밋하지 않고 멈춰, 실패한 테스트 이름·단언·입력을 보고한다.

### P-V 프로토콜 번호 재번호 (Story 3, 병행 토픽 `stat-upgrade-purchase`)
- 기본 번호는 병합 직전 develop + 1(지금 67)이다. `stat-upgrade-purchase`(#346 향상)도 67을 쓰므로 나중에 병합하는 쪽이 develop을 병합한 뒤 68로 다시 매긴다.
- 재번호 때 바꾸는 곳:
  - `docs/specs/transport-protocol.md` 상단 bump 목록: 기존 "직전 bump" 행은 맨 앞 단어만 `- 그 전 bump`로 바꾸고 나머지 원문은 그대로 둔다. 새 `- 직전 bump(… → …)` 행을 그 위에 더한다. :31 현재 번호를 맞춘다.
  - 같은 문서 변경 이력 목록(:888 `65→66` 뒤): 기존 줄을 보존하고 새 줄을 끝에 더한다.
  - `packages/shared/src/protocol/version.ts`: 이력 주석 문단을 끝에 더하고(기존 문단 보존) `PROTOCOL_VERSION`을 맞춘다.
  - `version.test.ts` 테스트 이름·단언 2줄(기대 삭제 2), `index.test.ts:97` 번호 단언 1줄.

### P-B bump 행 세 줄 검사
- 상단 bump 행 수: `grep -cE '^- (직전|그 전) bump' docs/specs/transport-protocol.md`가 `git show "$MB:docs/specs/transport-protocol.md" | grep -cE '^- (직전|그 전) bump'` + 1과 같다.
- `grep -c '^- 직전 bump' docs/specs/transport-protocol.md`가 `1`.
- 둘째 bump 행이 MB의 직전 행 단어만 바꾼 원문이다: `diff <(grep -E '^- (직전|그 전) bump' docs/specs/transport-protocol.md | sed -n 2p) <(git show "$MB:docs/specs/transport-protocol.md" | grep -m1 '^- 직전 bump' | sed 's/^- 직전 bump/- 그 전 bump/')`가 출력 없이 exit 0.

### P-M develop 병합
- develop 병합은 Story 경계(작업 트리가 깨끗할 때)에서만 한다: `git fetch origin && git merge --no-commit origin/develop` → 충돌 해결 → 병합 커밋. 병합 뒤 `MB`를 다시 재고 P-L의 B를 `line-baseline.txt`에 다시 적는다. Story 진행 도중에는 병합하지 않는다.

## Story List

### [x] Story 1: 이름 금지 집합 확장·본문 빈 판정 확장·줄임말 저장 스키마 분리
- **Type**: tdd
- **Goal**: 이름 금지 집합에 DI 전체(열거)와 U+2800을 더하고 본문 빈 판정을 넓히되, 줄임말 캐릭터 문서 저장은 이름 구조·길이만 보게 해 기존 문서 로드를 지킨다(G1·G2·G4).
- **Tasks**:
  - [x] T1.1 — Record merge-base, line baseline, and add new test files with git add -N
    - P-0·P-L. `<LOCAL>/line-baseline.txt` 작성
  - [x] T1.2 — Write chatText.invisible.test.ts code point table and drift tests (RED)
    - 새 `packages/shared/src/protocol/chatText.invisible.test.ts`, 스펙 §3.10 "코드 포인트 표" 전부: 대표 문자 20개(U+034F … U+2800) `it.each` — `containsForbiddenNameChars` 앞·가운데·뒤 true, `stripForbiddenNameChars` 제거, `containsForbiddenChatChars` false, `normalizeChatText` 단독 `''`·`가`와 함께면 문자 보존
    - 비 ASCII 공백 U+3000·U+00A0·U+2007·U+202F: 이름 false, 본문 단독 `''`
    - 이모지 결합 보존: `❤️`(U+2764 U+FE0F), `👨‍👩‍👧`, 잉글랜드 깃발(U+1F3F4 + 태그 + U+E007F)
    - 드리프트: U+0000–U+10FFFF(서로게이트 제외) 전수로 "열거 DI 클래스 일치 ⇔ `/\p{Default_Ignorable_Code_Point}/u` 일치". 열거 클래스는 export하지 않으므로 테스트는 "`containsForbiddenNameChars(ch)` ⇔ (DI ∨ `\p{Cc}` ∨ U+2028·U+2029 ∨ U+2800)"로 단언한다
    - property: `containsForbiddenChatChars(s) ⇒ containsForbiddenNameChars(s)`, `stripForbiddenNameChars` 결과에 금지 문자 없음·멱등(새 코드 포인트를 섞은 arbitrary)
  - [x] T1.3 — Write aliasCommands.stored.test.ts storage vs define tests (RED)
    - 새 `packages/shared/src/protocol/aliasCommands.stored.test.ts`: `characterSchema`가 이름 `a\uFE0F` 줄임말을 가진 문서를 받고 `aliasDefineCommandSchema`는 같은 이름을 거부. 공백·`#`·`~!`·15바이트 이름은 저장에서도 거부
    - `aliasDeleteCommandSchema`는 `a\uFE0F`를 거부(기존 `NO_FORBIDDEN_NAME_CHARS` 유지, 스펙 D9)
  - [x] T1.4 — Write createNameRule.invisible.test.ts and worldNames.forbidden.test.ts
    - 새 `packages/server/src/ws/fsm/createNameRule.invisible.test.ts`: `가\u2800`·`가\uFE0F`·`\u{E0041}가` 생성 거부 + `chat:said.speakerName` 거부(교차 일치, `createNameRule.cross.test.ts` 선례), `가\u3000나`는 둘 다 통과
    - 새 `packages/server/src/world/worldNames.forbidden.test.ts`: `data/world` 생물·물건 이름과 개발 시드 이름에 이름 금지 문자 0건(월드 적재는 `worldRuntime.test.ts`·`spawn.test.ts`의 `data/world` 읽기 선례를 따른다). 지금 0건을 고정하는 가드라 RED가 아니어도 된다
  - [x] T1.5 — Extend chatText.ts name set and blank-body regex with enumerated DI
    - `DEFAULT_IGNORABLE_CLASS`(17개 범위 이스케이프 열거, 주석에 "Unicode 17.0 DerivedCoreProperties `Default_Ignorable_Code_Point`"·드리프트 테스트로 갱신), `BRAILLE_BLANK = '\\u2800'`
    - `FORBIDDEN_NAME_RE` = `[\p{Cc}${REMOVABLE_CLASS}${JOINER_CLASS}${DEFAULT_IGNORABLE_CLASS}${BRAILLE_BLANK}]`(u), `BLANK_BODY_RE` = `^[\s${JOINER_CLASS}${DEFAULT_IGNORABLE_CLASS}${BRAILLE_BLANK}]*$`
    - `REMOVABLE_RE`·`FORBIDDEN_CHAT_RE`·`FORBIDDEN_CHAT_GLOBAL_RE`·`CONTROL_RUN_RE` 불변. `FORBIDDEN_NAME_GLOBAL_RE`는 `FORBIDDEN_NAME_RE` 파생이라 별도 갱신 없음. 함수 시그니처·export 불변, 머리 주석·함수 문서 주석 갱신
  - [x] T1.6 — Split stored alias name schema from wire name schema in aliasCommands.ts
    - 내부 `storedAliasNameSchema`(1자 이상·폭 14·공백·`#` 없음·`~!` 아님), `aliasNameSchema = storedAliasNameSchema.refine(...NO_FORBIDDEN_NAME_CHARS)`
    - `aliasEntrySchema = { name: storedAliasNameSchema, body: aliasBodySchema }`(export 이름 유지), `aliasDefineCommandSchema = aliasEntrySchema.extend({ name: aliasNameSchema, type, id })`
    - `aliasDeleteCommandSchema`는 그대로(`NO_FORBIDDEN_NAME_CHARS` 유지). :15 D18 주석 갱신
  - [x] T1.7 — Update createNameSchema header comment in sessionDeciders.ts
    - :141 한 줄만(집합 설명에 "Default_Ignorable 전체·점자 빈칸")
  - [x] T1.8 — Move chatText.test.ts bottom import into the top import block
    - :199 삭제, :3–7 블록에 `stripForbiddenNameChars,` 1줄 추가. 단언 수정 없음
  - [x] T1.9 — Run tests and P-L/P-A/P-F/P-G checks
- **Completion Criteria**:
  - [x] `pnpm --filter shared exec vitest run src/protocol/chatText.invisible.test.ts src/protocol/aliasCommands.stored.test.ts`가 통과하고, T1.5·T1.6 적용 전 실행에서 실패했다(RED 기록을 Story 보고서에 남김)
  - [x] `pnpm --filter server exec vitest run src/ws/fsm/createNameRule.invisible.test.ts src/world/worldNames.forbidden.test.ts` 통과
  - [x] `pnpm --filter shared test`·`pnpm --filter server test`·`pnpm --filter client test` 통과(P-X: 목록 밖 기존 테스트 실패 시 커밋 없이 멈춤)
  - [x] 기존 `chatText.test.ts`·`aliasCommands.test.ts`·`aliasEvents.test.ts`·`aliasWire.test.ts`·`packages/shared/src/schema/character.aliases.test.ts` 단언 무수정 통과(`git diff "$MB" -- <파일>`에서 `chatText.test.ts`만 import 이동 2줄, 나머지는 출력 없음)
  - [x] `git diff --exit-code "$MB" -- packages/shared/src/schema/character.ts` 출력 없이 exit 0
  - [x] P-F 동결 경로 전체 `git diff --exit-code "$MB" -- …` exit 0
  - [x] P-A: `git diff --numstat "$MB"` 삭제 열 > 0인 파일이 `chatText.ts`(≤11)·`aliasCommands.ts`(≤6)·`sessionDeciders.ts`(≤1)·`chatText.test.ts`(=1)뿐
  - [x] P-L: `chatText.ts` ≤ B+24, `aliasCommands.ts` ≤ B+10, `sessionDeciders.ts` ≤ B+1, `chatText.test.ts` ≤ B
  - [x] `added packages/shared/src/protocol/chatText.ts | grep -E 'Default_Ignorable_Code_Point\}'`가 주석 줄만 낸다(정규식 본문에 `\p{Default_Ignorable_Code_Point}` 속성 이스케이프 없음 — D2): `added packages/shared/src/protocol/chatText.ts | grep -E "new RegExp.*Default_Ignorable"` 출력 0, exit 1
  - [x] `added packages/shared/src/protocol/chatText.ts | grep -E 'REMOVABLE_CLASS =|FORBIDDEN_CHAT_CLASS =|CONTROL_RUN_RE ='` 출력 0, exit 1(본문 집합 불변)
  - [x] `pnpm type-check`와 `pnpm lint` 통과(루트 스크립트 이름 `type-check`·`lint`)
  - [x] P-G 공통 grep 출력 0, exit 1
- **Done**: c5abcc6a449fe329eb3c627346bb9428305cf0a2
- **Commit**: `feat(shared): 이름 금지 집합에 보이지 않는 문자와 점자 빈칸을 더한다`
  ```
  이름 금지 집합에 Default_Ignorable_Code_Point 전체(17개 범위 열거)와
  U+2800을 더하고, 채팅 본문은 지우는 집합을 그대로 둔 채 이 문자들과
  공백만 남은 본문을 빈 본문으로 본다. 열거가 실행 엔진의 유니코드 속성과
  어긋나면 드리프트 테스트가 알린다.

  캐릭터 문서 줄임말 저장 스키마는 이름의 구조·길이만 보고, 이름 금지
  문자 검사는 alias:define·alias:delete 와이어가 계속 한다. 집합이
  넓어져도 기존 캐릭터 문서가 로드된다.

  Refs #304
  Refs #378
  Refs #384
  ```

### [x] Story 2: 명명 공백 이름 경로와 입력란→와이어 property
- **Type**: tdd
- **Goal**: 명명 입력란이 금지 문자를 지우고 79바이트로 자른 뒤 공백만 남으면 `name: ''`로 보내고, 와이어 `item:rename.name`은 `''` 또는 공백 아닌 글자가 있는 이름만 받는다(G3). 이름 계열 입력란 줄 전체가 `bad_payload`를 만들지 않음을 property로 고정한다(G5).
- **Tasks**:
  - [x] T2.1 — Write renameRememberCommands.blank.test.ts wire tests (RED)
    - 새 `packages/shared/src/protocol/renameRememberCommands.blank.test.ts`: `{name:' '}`·`{name:'\u3000'}`·`{name:'\u2800'}` 거부, `''`·`'가 '` 통과
  - [x] T2.2 — Write interpretRenameBlank.test.ts input field tests (RED)
    - 새 `packages/client/src/commandLine/interpretRenameBlank.test.ts`: `검 \u200E  명명`·`검 \u3000 명명`·`검 \u2800 명명`·`검 \uFE0F 명명` → `name: ''`, `\u200E` + 공백 80 + `가`(자른 뒤 판정) → `''`, `검 새 이름 명명` → `'새 이름'`
  - [x] T2.3 — Write nameInvisibleChars.property.test.ts input-to-wire property
    - 새 `packages/client/src/commandLine/nameInvisibleChars.property.test.ts`(각 500회): 글자 풀 한글·ASCII·공백·탭·`#`·숫자 + U+2800·U+FE0F·U+E0041·U+034F·U+3000·U+200E·U+200D·U+0007·짝 없는 서로게이트, `fc.fullUnicodeString`
    - 명명·칭호·묘사·줄임말 정의/삭제·우편·메모 줄을 `interpretCommandLine`에 넣어 명령이면 `clientCommandSchema.safeParse` 성공
    - 명명 결과 `name`은 `''`이거나 `trim() !== ''`이고 `containsForbiddenNameChars` false
  - [x] T2.4 — Write nameInvisibleLiveWorld.integration.test.ts live socket tests
    - 새 `packages/server/src/ws/nameInvisibleLiveWorld.integration.test.ts`(`renameRememberLiveWorld.integration.test.ts` 선례, `mongoSocketHarness.testutil.ts`·`wsTestClient.testutil.ts` 무수정)
    - ① 같은 방 A·B, A `chat:message{text:'\u2800\uFE0F'}` 뒤 `chat:message{text:'안녕'}` → B의 첫 `chat:said.text`가 `'안녕'`
    - ② A 원시 프레임 `item:rename{name:' '}` → `error{bad_payload}`, 저장 문서 물건 이름 불변. 이어 `item:rename{name:''}` → 응답 없음·이름 불변
  - [x] T2.5 — Add blank-name refine to itemRenameCommandSchema
    - :51 refine에 `&& (n === '' || n.trim() !== '')`, :42 주석에 "공백만 있는 이름은 받지 않는다"
  - [x] T2.6 — Send empty name when the cut rename name is blank
    - :72 → `const cut = truncateLegacyBytes(stripForbiddenNameChars(rawName), ITEM_RENAME_MAX_BYTES)` + `const name = cut.trim() === '' ? '' : cut`. :61 문서 주석 갱신. 앞·안쪽·끝 공백은 보이는 글자가 있으면 보존
  - [x] T2.7 — Update two rename property reference models for blank names (P-T)
    - `renameRememberCommands.property.test.ts:16` `expected`에 `&& (name === '' || name.trim() !== '')`
    - `interpretRenameRememberCommand.property.test.ts:30` `normalizeName`: 자른 결과가 `trim() === ''`이면 `''`
    - 두 파일과 사유를 PR 본문 기록용으로 Story 보고서에 적는다
  - [x] T2.8 — Run tests and P-L/P-A/P-F/P-G checks
- **Completion Criteria**:
  - [x] `pnpm --filter shared exec vitest run src/protocol/renameRememberCommands.blank.test.ts`와 `pnpm --filter client exec vitest run src/commandLine/interpretRenameBlank.test.ts`가 통과하고, T2.5·T2.6 적용 전 실패했다(RED 기록)
  - [x] `pnpm --filter client exec vitest run src/commandLine/nameInvisibleChars.property.test.ts` 통과
  - [x] `pnpm --filter server exec vitest run src/ws/nameInvisibleLiveWorld.integration.test.ts` 통과
  - [x] `pnpm --filter shared test`·`pnpm --filter client test`·`pnpm --filter server test` 통과. 기존 `interpretRenameRememberCommand.test.ts` 무수정 통과(`git diff --exit-code "$MB" -- packages/client/src/commandLine/interpretRenameRememberCommand.test.ts` exit 0). P-X 적용
  - [x] P-T 밖 기존 테스트 무수정: `git diff --numstat "$MB" -- 'packages/**/*.test.ts'`에서 새 파일이 아닌 항목이 `chatText.test.ts`·`renameRememberCommands.property.test.ts`(삭제 ≤2)·`interpretRenameRememberCommand.property.test.ts`(삭제 ≤1)뿐
  - [x] `git diff --exit-code "$MB" -- packages/shared/src/schema/character.ts` 출력 없이 exit 0, P-F 전체 exit 0(`packages/server/src/items`·`ws/handlers`·`mongoSocketHarness.testutil.ts`·`wsTestClient.testutil.ts` 포함)
  - [x] P-A: 이번 Story에서 삭제 열 > 0으로 새로 생긴 파일이 `renameRememberCommands.ts`(≤2)·`interpretRenameRememberCommand.ts`(≤3)·두 property 테스트뿐
  - [x] P-L: `renameRememberCommands.ts` ≤ B+3, `interpretRenameRememberCommand.ts` ≤ B+4
  - [x] `added packages/client/src/commandLine/interpretRenameRememberCommand.ts | grep -E "trim\(\) === ''"` 1줄 이상 출력
  - [x] typecheck·lint 통과, P-G 공통 grep 출력 0, exit 1
- **Done**: 3c9373213e5eb95ee7d9417f92beed07ac5af59c
- **Commit**: `fix(client): 공백만 남는 물건 이름을 빈 이름으로 보낸다`
  ```
  명명 입력란은 이름 금지 문자를 지우고 79바이트로 자른 뒤 공백만 남으면
  빈 이름으로 보내 조용히 끝나게 한다. item:rename 와이어는 빈 이름이나
  공백 아닌 글자가 있는 이름만 받는다.

  이름 금지 집합에 짝 없는 서로게이트도 더한다. 두 반쪽 사이의 금지 문자만
  지우면 붙어서 새 금지 문자가 되어 입력란 줄이 bad_payload가 됐다.

  이름 계열 입력란 줄(명명·칭호·묘사·줄임말·우편·메모)이 새 금지 문자를
  섞어도 와이어 스키마를 통과하는지 property로 확인하고, 빈 채팅 본문과
  공백 물건 이름을 실소켓으로 확인한다. 기존 명명 property 테스트 두 곳의
  참조 모델을 공백 이름 규칙에 맞췄다.

  Refs #304
  Refs #378
  Refs #384
  ```

### [ ] Story 3: 프로토콜 버전 올림과 기준 문서 갱신
- **Type**: tdd
- **Goal**: `PROTOCOL_VERSION`을 병합 직전 develop + 1로 올리고 기준 문서 5개를 이 토픽 결정에 맞춘다(G6).
- **Tasks**:
  - [ ] T3.1 — Update version.test.ts and index.test.ts expected version (RED)
    - `version.test.ts:5-6` 이름·단언, `index.test.ts:97` 단언을 develop + 1(지금 67, P-V 재번호 시 68)로
  - [ ] T3.2 — Bump PROTOCOL_VERSION and append history paragraph in version.ts
    - 66 문단 뒤에 새 문단(이름 금지 집합 확장으로 아웃바운드·인바운드 refine이 좁아지고 `alias:table` 이름 검사가 빠져 넓어짐, `item:rename` 공백 이름 거부, 병합 직전 develop + 1·앞서면 다시 매김). 기존 문단 보존
  - [ ] T3.3 — Update transport-protocol.md version, bump rows, history, and decisions
    - :31 번호, :33 맨 앞 단어만 "그 전 bump" + 그 위 새 "직전 bump" 행, :365 본문 빈 판정 문장, :368 이름 금지 문자 규칙(집합 정의·열거 근거·드리프트 테스트), 변경 이력 :888 뒤 새 줄, Decisions 표 끝에 D1·D2·D3·D4·D11 대응 행
  - [ ] T3.4 — Update auth-session, growth-personal-commands, command-aliases, persistence docs
    - `auth-session.md:66` 생성 이름 금지 문자 설명
    - `growth-personal-commands.md` :102 와이어 주석, :126 입력란 4단계(자른 뒤 공백만이면 `''`), :139·:157 빈 이름 행, 칭호 Decisions에 D8(연속 공백 원본 유지) 1행
    - `command-aliases.md` :52 정의 행은 변경 없음 확인, D18 행(저장은 구조·길이, 정의·삭제 명령이 이름 검사)
    - `persistence.md:53` `aliases` 엔트리 설명
  - [ ] T3.5 — Run full tests and P-B/P-L/P-A/P-F checks
- **Completion Criteria**:
  - [ ] T3.2 전 `pnpm --filter shared exec vitest run src/protocol/version.test.ts src/protocol/index.test.ts` 실패, 뒤 통과
  - [ ] `pnpm test` 전체 통과(P-X 적용), typecheck·lint 통과
  - [ ] `grep -c 'PROTOCOL_VERSION = 6[78]$' packages/shared/src/protocol/version.ts`가 `1`이고 그 값이 `git show "$MB:packages/shared/src/protocol/version.ts" | grep -oE 'PROTOCOL_VERSION = [0-9]+'` 값 + 1
  - [ ] P-B 세 검사 모두 통과(bump 행 수 = MB + 1, `^- 직전 bump` 1개, 둘째 행 = MB 직전 행의 단어만 바꾼 원문)
  - [ ] 변경 이력 목록: `git show "$MB:docs/specs/transport-protocol.md" | grep -E '^  - [0-9]+→[0-9]+:'`의 모든 줄이 현재 파일에 그대로 있다(`grep -Fxf`로 대조, 누락 0줄)
  - [ ] version.ts 이력: MB의 `^ \* [0-9]+ — ` 문단 머리 줄이 모두 그대로 남는다(같은 `grep -Fxf` 대조)
  - [ ] P-A: 이번 Story의 삭제 열 > 0 파일이 `version.ts`(=1)·`version.test.ts`(=2)·`index.test.ts`(=1)·`transport-protocol.md`(≤4)·`auth-session.md`(≤1)·`growth-personal-commands.md`(≤4)·`command-aliases.md`(≤1)·`persistence.md`(≤1)뿐
  - [ ] P-L: `version.ts` ≤ B+4, `version.test.ts` ≤ B, `index.test.ts` ≤ B
  - [ ] `git diff --exit-code "$MB" -- packages/shared/src/schema/character.ts` 출력 없이 exit 0, P-F 전체 exit 0
  - [ ] 커밋 제목·본문에 버전 숫자가 없다: 커밋 메시지에 `grep -E '\b6[6-9]\b'` 출력 0, exit 1
- **Commit**: `chore(shared): 이름 위생 강화에 맞춰 프로토콜 버전을 올린다`
  ```
  이름 금지 집합 확장으로 이름을 싣는 아웃바운드·인바운드 refine이
  좁아지고, alias:table 이름 검사가 빠져 넓어지며, item:rename이 공백만
  있는 이름을 거부한다. 구버전과 섞이면 프레임 거부가 생겨 번호를 병합
  직전 develop + 1로 올린다.

  기준 문서에 이름 금지 집합 정의(Default_Ignorable 열거·점자 빈칸),
  본문 빈 판정, 명명 공백 이름, 줄임말 저장 검사 분리, 칭호 연속 공백
  원본 유지 결정을 반영한다.

  Refs #304
  Refs #378
  Refs #384
  ```

## Follow-up Candidates
- `aliasDeleteCommandSchema` 삭제 경로 완화 후속 검토 — 이번에는 스펙대로 기존 `NO_FORBIDDEN_NAME_CHARS`를 유지한다. 이 토픽 전에 저장된(실데이터 0) 금지 문자 이름 줄임말은 `alias:table`로 본인에게 보이지만 삭제 명령이 와이어에서 막힌다. 삭제 이름을 느슨하게 받을지는 후속으로 본다.
- #304-1 저장된 캐릭터 이름 재점검, #304-2 송출 때 화자 이름 재검증(D12).
- 제련 이름의 이름 집합 적용(D14), 줄임말 본문 저장 분리(#338).
- #378-3~5 테스트 정리, #384 표시 3·4와 문서·주석 4건.

## 스펙과 다르게 판단한 점
1. `chatText.test.ts` 줄 수 상한을 스펙의 B − 1 대신 **B**로 둔다. 상단 import 블록은 이름마다 한 줄인 여러 줄 형식이라 `stripForbiddenNameChars`를 합치면 1줄 추가가 되고(:199 1줄 삭제와 상쇄), Prettier 훅도 같은 형식을 낸다. 삭제 수는 1로 고정한다.
2. P-T에 `renameRememberCommands.property.test.ts`·`interpretRenameRememberCommand.property.test.ts` 두 파일을 더한다. 둘 다 G3 이전 규칙을 참조 모델로 적은 기존 property 테스트라, 공백만 이름을 생성하면 G3 구현과 결정적으로 어긋난다(스펙 §3.8의 "옛 규칙을 문자 그대로 고정한 단언" 예외에 해당한다고 판단). 각 참조 모델 1줄(주석 포함 ≤2줄) 수정으로 한정하고 PR 본문에 적는다.
3. 드리프트 테스트는 열거 상수가 export되지 않으므로(새 export 없음, D6) `containsForbiddenNameChars` 판정과 "DI ∨ `\p{Cc}` ∨ U+2028·U+2029 ∨ U+2800"의 일치로 단언한다. 같은 성질(열거 DI = 속성 DI)을 공개 함수로 확인한다.
4. G4(줄임말 저장 분리)를 G1과 같은 Story 1에 둔다. 스펙 §1.3이 G4를 G1의 안전 조건으로 보므로, 각 Story 커밋이 캐릭터 문서 로드를 깨지 않게 하려는 것이다. 기준 문서 갱신은 버전 bump와 함께 Story 3에 모은다.
5. (구현 중) 이름 금지 집합에 짝 없는 서로게이트(`\p{Cs}`)를 더한다. `\uDB40\u200E\uDC41`에서 U+200E만 지우면 두 반쪽이 붙어 U+E0041이 되고, 명명·칭호·묘사·우편·메모 줄이 `bad_payload`를 만들어 G5가 깨진다. 단일 출처 `chatText.ts` 한 곳이라 동결 파일은 바뀌지 않는다. Story 2에서 처리한다.
6. (구현 중) `worldNames.forbidden.test.ts`는 "0건" 대신 "제어문자를 뺀 0건 + 제어문자가 든 기존 생물 이름 두 개 고정"으로 단언한다. `data/world` 원본 이름에 U+0008·ANSI 색 코드가 이미 있고 `data`는 동결이다.
7. (구현 중) 기준 문서 정정 3줄을 더한다: `command-aliases.md:66`(저장 엔트리 검증 설명), `transport-protocol.md:161`(`item:rename` 공백 이름 거부), `command-line-verbs.md:27`(공백만 남으면 빈 이름). 삭제 상한은 각각 2·5·1이 된다.
