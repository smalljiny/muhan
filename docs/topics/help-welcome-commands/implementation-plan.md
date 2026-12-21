# Implementation Plan: help-welcome-commands

## Overview

이슈 #347의 첫 부분으로 입력란 `도움말`·`?`(원본 `help`, command4.c:118-203)와 `환영`(원본 `welcome`, command4.c:212-225)을 옮긴다. 원본 도움말 디렉터리 `legacy/muhan/help/`를 의존성 없는 CommonJS 변환기 `packages/port/convertHelp.js`로 UTF-8 자원 `data/help/help.json`에 옮겨 커밋하고, 서버가 그 자원에서 문서 한 편을 골라 `info:result{action:'help'|'welcome', lines}`로 돌려준다. 와이어는 기존 `info:query` 유니온에 action 둘을 더하고 `PROTOCOL_VERSION`을 BASE_V + 1(계획 작성 시점 develop 58 기준 59)로 올린다. 명령 주제는 클라이언트가 기존 동사 해석(`resolveVerbEntry`)으로 고른 handler를 함께 보내고, 서버가 shared `HELP_COMMAND_NO`(handler → 원본 cmdno)로 문서를 고른다. 진행 순서는 자원 변환 → 와이어 계약(+클라이언트 표시 폴백) → 서버 로더 → 판정 순수 함수 → 핸들러·분기 연결 → 실소켓 통합 → 입력란 → 기준 문서다. 커밋마다 build·type-check·lint·test가 통과하도록, `info:result` 유니온에 결과를 넣는 Story 2에서 `describeInfoEvent`의 `help`·`welcome` 분기도 함께 더한다(마지막 줄이 `describeWhois(event)` 폴백이라 유니온만 넓히면 타입 오류가 난다). 공유 파일에는 스펙 §3.1·§3.7이 정한 자리에 항목을 더하기만 하고, composer·events.ts 등 병행 토픽 자리는 건드리지 않는다.

## Spec Reference

> Based on: `docs/topics/help-welcome-commands/spec.md` (develop 901b479d 확정, Open Questions 없음)

## Prerequisites

이 절은 모든 Story가 공유하는 변수·검사 명령·예외 목록이다. 셸은 zsh 기준이다. 도구에 넘기는 glob과 git pathspec glob은 모두 작은따옴표로 감싼다. grep은 늘 `-E`를 쓴다. 0건을 기대하는 grep 검사는 "exit 1, 출력 없음"이 통과다.

### P1. 공통 변수

```bash
MB=$(git merge-base origin/develop HEAD)
BASE_V=$(git show "$MB:packages/shared/src/protocol/version.ts" | grep -E '^export const PROTOCOL_VERSION' | grep -oE '[0-9]+')
echo "$MB $BASE_V"   # 계획 작성 시점 기대값: BASE_V = 58 → 이 토픽 값 59
```

- 이 계획에서 이 토픽의 번호는 모두 `BASE_V + 1`로 적는다. 완료 기준은 숫자 대신 `$((BASE_V + 1))`로 대조한다.
- 버전 숫자는 `packages/shared/src/protocol/version.ts`(상수·이력 주석), `version.test.ts`·`index.test.ts`(단언), `docs/specs/transport-protocol.md`(상단 상수 줄·직전 bump 문장·하단 버전 이력 요약)에만 둔다. 다른 문서(`help-welcome.md`·`info-commands.md`·`command-line-verbs.md`)와 코드 주석(variant 주석·머리말 등)에는 `(vNN)`·`vNN` 표기를 쓰지 않는다. 커밋 제목에도 버전 숫자를 쓰지 않는다.

### P2. 재번호 절차 (병행 토픽이 먼저 병합된 경우)

search-track-skills(#344 일부, PR 직전, 59 예정)와 smithy-forge-commands(#345, 계획 중)가 같은 번호를 다툰다(스펙 D11). 이 토픽보다 먼저 develop에 병합된 쪽이 있으면, 이 브랜치에 develop을 병합한 뒤 `develop 값 + 1`로 다시 매긴다. 고칠 곳은 다음이 전부다.

| 파일 | 고칠 곳 |
|---|---|
| `packages/shared/src/protocol/version.ts` | `export const PROTOCOL_VERSION = …` 상수 줄, 이 토픽 이력 항목의 번호와 "병합 직전 develop 값(…) + 1"의 숫자. 먼저 병합된 토픽의 이력 항목은 그대로 보존하고 이 토픽 항목을 그 아래(상수 줄 위 주석 끝)로 옮긴다 |
| `packages/shared/src/protocol/version.test.ts` | 테스트 제목의 숫자와 `toBe(…)` |
| `packages/shared/src/protocol/index.test.ts` | `expect(PROTOCOL_VERSION).toBe(…)`(현재 :97) |
| `docs/specs/transport-protocol.md` | 상단 `PROTOCOL_VERSION = …` 줄(현재 :31), 이 토픽의 "직전 bump(… → …, 프로토콜 v…)" 문장과 그 아래로 밀린 "그 전 bump" 문장의 순서, 하단 버전 이력 요약의 `…→…` 행(현재 :860 다음) |

- 재번호 뒤 `git diff "$MB" -- packages docs/specs | grep -E '^\+[^+]' | grep -nE 'PROTOCOL_VERSION = [0-9]+|toBe\([0-9]+\)|프로토콜 v[0-9]+|[0-9]+→[0-9]+'`로 남은 옛 번호가 없는지 본다.
- 병합 충돌은 `version.ts`·`version.test.ts`·`index.test.ts`·`transport-protocol.md`에서만 예상된다. 양쪽 항목을 모두 보존한다. `commands.ts`·`index.ts`·`interpretCommandLine.ts`는 병행 토픽과 다른 자리를 쓰므로(스펙 §3.7 병행 토픽 자리 표) 충돌이 나면 양쪽 항목을 모두 남긴다.
- 재번호 뒤 P5의 B를 새 merge-base에서 다시 재서 `line-baseline.txt`를 고쳐 쓴다.

### P3. 공유 파일 추가 전용 검사

아래 파일은 줄을 더하기만 한다. 파일마다 `git diff --numstat "$MB" -- <파일>`의 **둘째 열(삭제 수)이 `0`**이어야 한다. (`grep '^-[^-]'` 방식은 마크다운 목록 줄 `- …` 삭제를 세지 못하므로 쓰지 않는다.)

```bash
for f in \
  packages/shared/src/protocol/commands.ts \
  packages/shared/src/protocol/infoEvents.ts \
  packages/shared/src/protocol/index.ts \
  packages/server/src/ws/handlers/infoCommand.ts \
  packages/client/src/commandLine/interpretCommandLine.ts \
  packages/client/src/components/describeInfoEvent.ts \
  docs/specs/info-commands.md \
  docs/specs/command-line-verbs.md; do
  git diff --numstat "$MB" -- "$f" | awk -v f="$f" '$2 != 0 { print "DELETED " f ": " $2 }'
done
```

출력 없음이 통과다(아직 바꾸지 않은 파일은 numstat 줄이 없어 출력이 없다).

PostToolUse 훅이 `.ts` 편집 뒤 파일 전체에 Prettier를 걸 수 있다. 이 검사에서 삭제가 생기면 바꾼 줄 밖의 포맷 변경을 되돌린다. 기존 파일 전체에 prettier를 수동으로 돌리지 않는다(새 파일은 전체 포맷해도 된다).

### P4. 기존 줄 변경 예외 목록 (이 목록 밖의 기존 줄은 바꾸거나 지우지 않는다)

| 파일 | 바뀌는 기존 줄 | numstat 삭제 수 | 근거 |
|---|---|---|---|
| `packages/shared/src/protocol/version.ts` | `export const PROTOCOL_VERSION = 58` 상수 줄 1개 | 1 | D11 |
| `packages/shared/src/protocol/version.test.ts` | 테스트 제목 줄과 `toBe(58)` 줄 | 2 | D11(값만, B+0) |
| `packages/shared/src/protocol/index.test.ts` | `expect(PROTOCOL_VERSION).toBe(58)` 줄(:97) | 1 | D11(값만, B+0) |
| `docs/specs/transport-protocol.md` | 상단 `**\`version.ts\`** — \`PROTOCOL_VERSION = 58\`` 줄(:31), 현재 "직전 bump(57 → 58 …)" 문장(:33)의 `직전`→`그 전` | 2 | 버전 상수 표기(호출 지시의 상단 두 줄 예외) |

### P5. 줄 수 기준값과 상한

Story 1 시작 때(첫 편집 전) merge-base에서 실측한 B를 `docs/_local/topics/help-welcome-commands/line-baseline.txt`에 `<경로> <B> <N>` 형식으로 한 줄씩 기록한다. 스펙 표의 B(2812e34a 참고값)는 쓰지 않는다.

```bash
mkdir -p docs/_local/topics/help-welcome-commands
OUT=docs/_local/topics/help-welcome-commands/line-baseline.txt
: > "$OUT"
rec() { printf '%s %s %s\n' "$1" "$(git show "$MB:$1" | wc -l | tr -d ' ')" "$2" >> "$OUT"; }
rec packages/shared/src/protocol/commands.ts 16
rec packages/shared/src/protocol/infoEvents.ts 4
rec packages/shared/src/protocol/index.ts 8
rec packages/shared/src/protocol/version.ts 4
rec packages/shared/src/protocol/version.test.ts 0
rec packages/shared/src/protocol/index.test.ts 0
rec packages/server/src/ws/handlers/infoCommand.ts 8
rec packages/client/src/commandLine/interpretCommandLine.ts 3
rec packages/client/src/components/describeInfoEvent.ts 3
rec docs/specs/info-commands.md 5
rec docs/specs/transport-protocol.md 4
rec docs/specs/command-line-verbs.md 1
```

상한 검사(각 Story 완료 기준에서 쓴다):

```bash
while read -r f b n; do
  cur=$(wc -l < "$f" | tr -d ' ')
  [ "$cur" -le $((b + n)) ] || echo "OVER $f $cur > $((b + n))"
done < docs/_local/topics/help-welcome-commands/line-baseline.txt
```

출력 없음이 통과다.

- 모든 파일은 800줄 미만이다. B가 이미 800 이상인 파일(`docs/specs/transport-protocol.md`)은 B+N만 지킨다.
- **새 파일**(테스트 포함, 생성물 `data/help/help.json` 제외)은 모두 400줄 미만이고, 스펙 §3.1·§3.7의 개별 상한을 지킨다.

| 새 파일 | 상한(미만) |
|---|---|
| `packages/port/convertHelp.js` | 150 |
| `packages/port/convertHelp.test.js` | 250 |
| `packages/shared/src/protocol/helpDocs.ts` | 250 |
| `packages/shared/src/protocol/helpDocs.test.ts` | 200 |
| `packages/server/src/help/helpCorpus.ts` | 100 |
| `packages/server/src/help/helpCorpus.test.ts` | 150 |
| `packages/server/src/help/helpLookup.ts` | 150 |
| `packages/server/src/help/helpLookup.test.ts` | 350 |
| `packages/server/src/help/helpLookup.property.test.ts` | 150 |
| `packages/server/src/ws/handlers/infoHelp.ts` | 80 |
| `packages/server/src/ws/handlers/infoCommand.help.test.ts` | 200 |
| `packages/server/src/ws/infoHelpLiveWorld.integration.test.ts` | 250 |
| `packages/client/src/commandLine/interpretHelpCommand.ts` | 60 |
| `packages/client/src/commandLine/interpretHelpCommand.test.ts` | 200 |
| `packages/client/src/commandLine/interpretCommandLine.help.property.test.ts` | 150 |
| `packages/client/src/commandLine/helpCommandNo.crosscheck.test.ts` | 80 |
| `packages/client/src/components/describeInfoEvent.help.test.ts` | 100 |
| `docs/specs/help-welcome.md` | 250 |

### P6. 동결 파일 검사

```bash
git diff --exit-code "$MB" -- \
  packages/client/src/commandLine/oracleVerbTable.ts packages/client/src/commandLine/resolveVerb.ts \
  packages/client/src/commandLine/tokenizeCommandLine.ts packages/client/src/commandLine/interpretInfoCommand.ts \
  packages/client/src/commandLine/argForms.ts packages/client/src/commandLine/composer.ts \
  packages/client/src/components/EventLog.tsx packages/client/src/components/describeWhoEvent.ts \
  packages/client/src/components/describeStatusSheet.ts packages/client/src/transport/errorLifetime.ts \
  packages/client/src/components/combatLogFilter.ts packages/shared/src/protocol/events.ts \
  packages/shared/src/magic/catalog.ts packages/shared/src/naming/matchSpellName.ts \
  packages/server/src/ws/infoDeps.ts packages/server/src/ws/liveWorldWiring.ts \
  packages/server/src/ws/commandRegistryDeps.ts packages/server/src/ws/router.ts \
  packages/server/src/index.ts packages/server/src/info/messages.ts \
  packages/port/convertWorld.js data/world legacy/muhan \
  'packages/server/src/ws/handlers/infoCommand.*.test.ts' ':(exclude)packages/server/src/ws/handlers/infoCommand.help.test.ts' \
  'packages/client/src/components/describeInfoEvent*.test.ts' ':(exclude)packages/client/src/components/describeInfoEvent.help.test.ts' \
  'packages/client/src/commandLine/interpretCommandLine*.test.ts' ':(exclude)packages/client/src/commandLine/interpretCommandLine.help.property.test.ts'
```

- exit 0, 출력 없음이 통과다.
- 앞 줄들은 스펙 §3.7 동결 목록이다. 마지막 세 glob 줄은 기존 테스트 파일 수정 금지(P7)를 동결 검사에 함께 묶은 계획 판단이며, 이 토픽이 새로 만드는 `infoCommand.help.test.ts`·`describeInfoEvent.help.test.ts`·`interpretCommandLine.help.property.test.ts`가 같은 glob에 걸리므로 `:(exclude)`로 뺀다.

### P7. 기존 테스트 파일 수정 허용 목록

기존 테스트 파일은 `packages/shared/src/protocol/version.test.ts`·`packages/shared/src/protocol/index.test.ts`의 버전 숫자 단언만 고친다(스펙 §3.7 B+0). 그 밖의 기존 테스트가 이 토픽 변경으로 실패하면 고치지 않고 멈춰 보고한다.

```bash
git diff --name-only --diff-filter=M "$MB" -- '*.test.ts' '*.test.js' '*.test.tsx'
```

출력이 `packages/shared/src/protocol/index.test.ts`·`packages/shared/src/protocol/version.test.ts` 두 줄 이하(Story 2 이후 정확히 두 줄)여야 한다.

### P8. 추가 줄 한정 grep

문구·표기 부재 검사는 `git diff "$MB"`의 추가 줄(`^\+[^+]`)로 한정한다. 버전 표기 검사:

```bash
git diff "$MB" -- packages docs/specs \
  ':(exclude)packages/shared/src/protocol/version.ts' \
  ':(exclude)packages/shared/src/protocol/version.test.ts' \
  ':(exclude)packages/shared/src/protocol/index.test.ts' \
  ':(exclude)docs/specs/transport-protocol.md' \
  | grep -E '^\+[^+]' | grep -nE '\(v[0-9]+\)|\bv[0-9]{2}\b|PROTOCOL_VERSION = [0-9]'
```

exit 1, 출력 없음이 통과다.

### P9. 원본 확인 방법

원본은 EUC-KR이다. `iconv -f euc-kr -t utf-8 -c legacy/muhan/src/<file>`로 읽는다. `HELP_COMMAND_NO`는 `global.c:203-557` cmdlist의 `{ "<이름>", <cmdno>, <handler> }`에서 만든다.

## Story List

### [x] Story 1: 원본 도움말 문서를 UTF-8 자원으로 변환
- **Type**: tdd
- **Goal**: `packages/port/convertHelp.js`가 `legacy/muhan/help/`의 도달 가능 문서를 `data/help/help.json`(스펙 §3.2 형식)으로 결정적으로 옮기고, 생성물을 커밋한다(G1).
- **Tasks**:
  - [x] T1.1 — Record merge-base line baselines in line-baseline.txt
    - P1의 `MB`·`BASE_V`를 구하고 P5 블록으로 12개 파일을 기록한다. 첫 편집 전에 한다.
  - [x] T1.2 — Write failing convertHelp tests for counts, CR, tabs, and determinism
    - `node:test` + `node:assert/strict`, CommonJS(`require`). 기존 `convertWorld.test.js`처럼 `path.join(__dirname, '../../legacy/muhan/help')`.
    - 단언: 문서 수 `commands` 145·`spellDocs` 53·단일 문서 4(`welcome`·`index`·`spells`·`policy`), 줄 수 `welcome` 121·`commands['120']` 147, `help.137`·`138`·`139`·`143`에서 온 줄에 `\r` 없음, 탭을 가진 줄이 남아 있음(107개 파일 탭 보존 — 최소 1개 문서에 `\t` 포함), 어떤 줄에도 U+FFFD 없음, 모든 줄 ≤ 200자·모든 문서 ≤ 200줄(shared `HELP_LINE_LENGTH_MAX`·`HELP_LINES_MAX`와 같은 값을 주석으로 밝힌 상수 — CommonJS 패키지라 TS를 import하지 않는다), 범위 밖 파일(`dmhelp`·`welcome.sav`·`help109.bak` 등) 내용이 들어가지 않음(키 집합이 정확히 `generatedFrom`·`encoding`·`welcome`·`index`·`spells`·`policy`·`commands`·`spellDocs`), `commands`·`spellDocs` 키가 숫자 오름차순.
    - 결정성: 같은 디렉터리를 두 번 변환한 문자열이 바이트 단위로 같다. 커밋본 일치: 변환 결과 = `fs.readFileSync('data/help/help.json', 'utf8')`.
    - 임시 디렉터리 픽스처(`fs.mkdtempSync(os.tmpdir())`)로 CR·마지막 빈 조각 처리, 잘못된 EUC-KR 바이트에서 변환이 throw하는지 본다.
  - [x] T1.3 — Implement convertHelp.js with fatal EUC-KR decoding and fixed key order
    - `new TextDecoder('euc-kr', { fatal: true })`, `\r` 전부 제거 → `\n` 분할 → 마지막 빈 조각 하나 버림, 탭·줄 끝 공백·빈 줄 보존.
    - 대상: `welcome`·`helpfile`·`spellfile`·`policy`와 `^help\.[0-9]+$`·`^spell\.[0-9]+$`만. 출력 `JSON.stringify(value, null, 2) + '\n'`.
    - `module.exports = { convertHelp }`(문자열 반환) + `require.main === module`일 때 CLI(`node packages/port/convertHelp.js [helpDir] [outFile]`, 기본 `legacy/muhan/help` → `data/help/help.json`, 저장소 루트 기준). `require`는 `node:` 내장 모듈만.
  - [x] T1.4 — Generate data/help/help.json and commit it with the converter
    - `node packages/port/convertHelp.js`로 생성. `packages/port`·`data`는 `.prettierignore` 대상이라 포맷하지 않는다.
- **Completion Criteria**:
  - [x] `docs/_local/topics/help-welcome-commands/line-baseline.txt`가 12줄이고 각 줄이 `<경로> <정수> <정수>` 형식이다(`wc -l` 출력 12, `grep -cvE '^[^ ]+ [0-9]+ [0-9]+$'`가 0 출력·exit 1).
  - [x] `pnpm --filter @muhan/port test` exit 0, `convertHelp.test.js`의 T1.2 단언이 모두 통과한다.
  - [x] `node packages/port/convertHelp.js && git diff --exit-code -- data/help/help.json` exit 0(재생성 결과 = 커밋본).
  - [x] `grep -nE "require\(" packages/port/convertHelp.js | grep -vE "require\('node:[a-z/]+'\)"` exit 1, 출력 없음(의존성 없음).
  - [x] `grep -cE '^(import|export) ' packages/port/convertHelp.js` 출력 0, exit 1(CommonJS — 일치 없음).
  - [x] `pnpm --filter @muhan/port lint` exit 0.
  - [x] 새 파일 상한: `convertHelp.js` < 150, `convertHelp.test.js` < 250(`wc -l`).
  - [x] P6 동결 검사 exit 0(`packages/port/convertWorld.js`·`data/world`·`legacy/muhan` 불변 포함).
- **Done**: 511ca9125279c5fa41723a98d2d9909e5b4bdff2
- **Commit**: `feat(port): 원본 도움말 문서를 UTF-8 자원으로 옮기는 변환기를 더한다`
  ```
  legacy/muhan/help의 목차·주술 목차·정책·환영과 help.N 145개·spell.N 53개를
  EUC-KR에서 UTF-8로 옮겨 data/help/help.json을 만든다. CR만 지우고 탭·빈 줄은
  보존하며, 다시 만든 결과가 커밋본과 같은지 테스트로 지킨다.

  Refs #347
  Refs #206
  ```

### [x] Story 2: 도움말·환영 와이어 계약, 명령 번호 표, 결과 표시
- **Type**: tdd
- **Goal**: `info:query` action `help`·`welcome`과 `info:result` 결과 둘, `HELP_COMMAND_NO`를 shared에 두고 `PROTOCOL_VERSION`을 BASE_V + 1로 올리며, 클라이언트 표시를 같은 커밋에서 맞춰 type-check를 통과시킨다(G2, G4 표시).
- **Tasks**:
  - [x] T2.1 — Write failing helpDocs tests for schemas, limits, and cmdno samples
    - `packages/shared/src/protocol/helpDocs.test.ts`: `clientCommandSchema`가 `{type:'info:query', action:'help', topic:'', handler:null}`·`{…, topic:'말', handler:'say', id:'q1'}`·`{type:'info:query', action:'welcome'}`을 받고, 추가 키(`target`)·`topic` 33자·`handler` 빈 문자열·`handler` 33자·welcome에 `topic`을 거부한다.
    - `serverEventSchema`가 `{type:'info:result', action:'help'|'welcome', lines:[…]}`을 받고, 줄 201개·201자 줄·추가 키를 거부한다.
    - 대표 값 고정(행마다 `// global.c:<줄>` 주석): `help` 14·`welcome` 61·`talk` 56·`vote` 79·`pfinger` 80·`family_talk` 148·`special` −2. 키 수 175.
  - [x] T2.2 — Add HELP_COMMAND_NO and help/welcome result schemas in helpDocs.ts
    - 스펙 §3.3 코드 그대로: `HELP_LINES_MAX = 200`, `HELP_LINE_LENGTH_MAX = 200`, `helpResultSchema`·`welcomeResultSchema`(strict), `HELP_COMMAND_NO: Readonly<Record<string, number>>` 키당 1줄.
    - global.c cmdlist에서 handler마다 cmdno를 뽑을 때 한 handler가 서로 다른 cmdno를 둘 이상 가지면 멈추고 보고한다(스펙은 handler → cmdno가 하나라고 전제한다).
  - [x] T2.3 — Add help and welcome variants right after the info variant in commands.ts
    - `info:query` 유니온의 `action: z.literal('info')` variant 바로 뒤에 주석 2줄 + strict variant 둘(스펙 §3.3). 새 import 없음(`COMMAND_TARGET_MAX` 기존).
  - [x] T2.4 — Register results in infoEvents.ts and export helpDocs from the barrel
    - `infoEvents.ts`: import 1줄을 `appraiseEvents.js` import 바로 뒤, 머리말 1줄, 유니온 `infoSheetResultSchema,` 바로 뒤 `helpResultSchema,`·`welcomeResultSchema,` 두 줄.
    - `index.ts`: `} from '../naming/characterLabels.js'` 바로 뒤에 `export { HELP_COMMAND_NO, HELP_LINES_MAX, HELP_LINE_LENGTH_MAX, helpResultSchema, welcomeResultSchema } from './helpDocs.js'` 여러 줄 블록(B+8 이내).
  - [x] T2.5 — Add help/welcome branch before health in describeInfoEvent with a test
    - 머리말 1줄 + `health` 분기 앞에 `if (event.action === 'help' || event.action === 'welcome') return event.lines.join('\n')` 1줄(B+3 이내).
    - `describeInfoEvent.help.test.ts`: 탭·줄 끝 공백·빈 줄이 보존된 `\n` 연결, welcome도 같은 규칙, 빈 `lines`는 빈 문자열.
  - [x] T2.6 — Add crosscheck test between ORACLE_VERB_TABLE handlers and HELP_COMMAND_NO
    - `packages/client/src/commandLine/helpCommandNo.crosscheck.test.ts`: `new Set(ORACLE_VERB_TABLE.map((e) => e.handler))`와 `new Set(Object.keys(HELP_COMMAND_NO))`가 같다(`shared/protocol`에서 import).
  - [x] T2.7 — Bump PROTOCOL_VERSION to BASE_V + 1 with history comment and tests
    - `version.ts`: 이력 주석 끝에 이 토픽 항목(빈 줄 포함 B+4 이내 — `info:query` action help·welcome과 `info:result` 결과 둘, 판별 union variant 추가로 구버전 거부, 병합 직전 develop 값 + 1이며 앞서면 다시 매김(D11)) + 상수 줄 교체.
    - `version.test.ts` 제목·`toBe`, `index.test.ts` :97 `toBe`만 바꾼다.
- **Completion Criteria**:
  - [x] `pnpm turbo run build type-check lint test --filter=shared --filter=client --filter=server` exit 0.
  - [x] T2.1 단언(수락 3종·거부 5종·결과 거부 3종·대표 cmdno 7개·키 수 175)이 `helpDocs.test.ts`에서 통과한다.
  - [x] `helpCommandNo.crosscheck.test.ts`가 통과한다(동사 표 handler 집합 = `HELP_COMMAND_NO` 키 집합).
  - [x] `describeInfoEvent.help.test.ts`가 통과한다.
  - [x] `grep -E '^export const PROTOCOL_VERSION = ' packages/shared/src/protocol/version.ts` 출력이 `export const PROTOCOL_VERSION = $((BASE_V + 1))`와 같다.
  - [x] 자리: `grep -nE "action: z.literal\('(info|help|welcome)'\)" packages/shared/src/protocol/commands.ts`의 줄 번호가 info < help < welcome 순서로 연속 구간(사이에 다른 action 없음)이다. `grep -nE -A2 '^  infoSheetResultSchema,' packages/shared/src/protocol/infoEvents.ts`가 바로 다음 두 줄로 `helpResultSchema,`·`welcomeResultSchema,`를 보인다. `grep -nE -A1 "from '../naming/characterLabels.js'" packages/shared/src/protocol/index.ts`의 다음 줄이 `export {`이고 그 블록이 `from './helpDocs.js'`로 끝난다.
  - [x] P3 추가 전용 검사 출력 없음(이 Story에서 바뀐 `commands.ts`·`infoEvents.ts`·`index.ts`·`describeInfoEvent.ts`).
  - [x] P4 예외의 numstat 삭제 수: `version.ts` 1, `version.test.ts` 2, `index.test.ts` 1(`git diff --numstat "$MB" -- <파일>` 둘째 열).
  - [x] P5 상한 검사 출력 없음, 새 파일 `helpDocs.ts` < 250·`helpDocs.test.ts` < 200·`helpCommandNo.crosscheck.test.ts` < 80·`describeInfoEvent.help.test.ts` < 100.
  - [x] P6 동결 검사 exit 0(`events.ts`·`errorLifetime.ts`·`combatLogFilter.ts`·`EventLog.tsx` 불변 — 새 이벤트 type 없음).
  - [x] P7 수정된 기존 테스트가 `index.test.ts`·`version.test.ts` 두 개뿐이다.
  - [x] P8 버전 표기 검사 exit 1, 출력 없음.
- **Done**: 011376fdd2e091685bb740886914979f0a1720c1
- **Commit**: `feat(shared): 도움말·환영 정보 명령 와이어 계약과 명령 번호 표를 더한다`
  ```
  info:query에 action help·welcome을, info:result에 줄 배열 결과 둘을 더하고
  원본 cmdlist의 handler→cmdno 표 HELP_COMMAND_NO를 helpDocs.ts에 둔다.
  판별 유니온 action 추가로 구버전이 거부하므로 프로토콜 버전을 올린다.
  클라이언트는 두 결과를 줄바꿈으로 이은 한 행으로 그리고, 동사 표의 handler
  집합과 번호 표 키 집합이 같은지 교차 검사한다.

  Refs #347
  Refs #206
  ```

### [x] Story 3: 서버 도움말 자원 로더
- **Type**: tdd
- **Goal**: `packages/server/src/help/helpCorpus.ts`가 `data/help/help.json`을 zod 경계 스키마로 검증해 읽고, 첫 요청 때 한 번 읽은 결과를 보관한다(D13).
- **Tasks**:
  - [x] T3.1 — Write failing helpCorpus tests for the committed file and bad inputs
    - 커밋본이 경계 스키마를 통과하고 `welcome.length` 121·`Object.keys(commands).length` 145·`Object.keys(spellDocs).length` 53이다.
    - 임시 파일로: 파일 없음 → throw, JSON 문법 오류 → throw, 추가 최상위 키 → throw, 문서 키가 10진 숫자 문자열이 아님 → throw, 줄 수 `HELP_LINES_MAX` 초과·줄 길이 `HELP_LINE_LENGTH_MAX` 초과 → throw.
    - `defaultHelpCorpus()`를 두 번 부르면 같은 객체(`toBe`)다.
  - [x] T3.2 — Implement loadHelpCorpus with a strict zod boundary schema
    - 스키마: `generatedFrom`·`encoding` 문자열, `welcome`·`index`·`spells`·`policy` 줄 배열, `commands`·`spellDocs`는 `z.record(z.string().regex(/^[0-9]+$/), lines)`. 줄 배열 상한은 shared `HELP_LINES_MAX`·`HELP_LINE_LENGTH_MAX`를 import해 쓴다.
    - `loadHelpCorpus(path = DEFAULT_HELP_PATH)` — `readFileSync` + `JSON.parse` + `parse`. 기본 경로는 `worldLoader.ts` 선례대로 모듈 위치 기준 `resolve(HERE, '../../../../data/help/help.json')`(src·tsx 실행 모두 저장소 루트).
  - [x] T3.3 — Add lazily cached defaultHelpCorpus that caches only success
    - 성공한 결과만 모듈 변수에 보관한다. 실패는 보관하지 않고 throw를 호출자에게 넘긴다(호출자가 `error{internal}`과 로그를 맡는다 — Story 5).
- **Completion Criteria**:
  - [x] `pnpm --filter server test -- src/help/helpCorpus.test.ts` exit 0, T3.1 단언이 모두 통과한다.
  - [x] `pnpm --filter server type-check`·`pnpm --filter server lint` exit 0.
  - [x] 새 파일 상한: `helpCorpus.ts` < 100, `helpCorpus.test.ts` < 150.
  - [x] `git diff "$MB" -- packages/server/src/help/helpCorpus.ts | grep -E '^\+[^+]' | grep -nE 'legacy/muhan|euc-kr'` exit 1, 출력 없음(런타임에 EUC-KR 원본을 읽지 않는다, D4). 새 파일은 아직 추적되지 않았으면 `git add -N packages/server/src/help/helpCorpus.ts` 뒤에 본다.
  - [x] P6 동결 검사 exit 0(`infoDeps.ts`·`liveWorldWiring.ts`·`commandRegistryDeps.ts`·`packages/server/src/index.ts` 불변 — 기동 경로 변경 없음, D13).
  - [x] P7 수정된 기존 테스트가 `index.test.ts`·`version.test.ts` 두 개뿐이다.
- **Done**: 5206fcb031f98a0d08fed87e69f0b505c0e087ee
- **Commit**: `feat(server): 도움말 자원을 검증해 한 번만 읽는 로더를 더한다`
  ```
  data/help/help.json을 경계 스키마로 검증해 읽고, 첫 요청 때 읽은 결과를
  보관한다. 기동 경로와 조립 모듈은 바꾸지 않는다.

  Refs #347
  Refs #206
  ```

### [x] Story 4: 도움말 주제 판정 순수 함수
- **Type**: tdd
- **Goal**: `packages/server/src/help/helpLookup.ts`의 `resolveHelpDoc(corpus, topic, handler)`가 스펙 §3.4 순서(목차 → 주술 → 정책 → 명령 → 주술 문서 → 없음)로 문서 또는 원문 거부를 돌려준다(G3 판정).
- **Tasks**:
  - [x] T4.1 — Write failing oracle table tests with command4.c line comments
    - `helpLookup.test.ts` 대조 표, 행마다 `// command4.c:<줄>` 또는 `// misc.c:347` 주석. 커밋된 자원을 `loadHelpCorpus()`로 읽어 기대 줄 배열과 비교한다.
    - H1 `''` → `index`(c4:129-133). H2 `주술` → `spells`(c4:134-138). H3 `정책` → `policy`(c4:140-144). 순서 2·3은 `handler`를 임의 값(`'say'`·`'__proto__'`·null)으로 주어도 결과 불변. 순서 1은 `handler`를 읽지 않는다(`topic ''` + `handler 'say'` → `index`).
    - H4·H5(c4:146-165): `말`/`say` → `commands['4']`, 완전 일치 우선 `수련`/`train` → `commands['46']`, 첫 접두 `수`/`move` → `commands['1']`, `?`/`help` → `commands['14']`, DM 명령 목록 문서 `*도움말`/`dm_help` → `commands['143']`, 명령 우선 `추적`/`track` → `commands['21']`(주술 `spell.20`에 닿지 않음).
    - 문서 없는 cmdno 10개 전부(13·31·78·93·129·147·152·153·154·−2 — handler 이름은 `HELP_COMMAND_NO`·global.c에서 찾는다) → 거부 "화일을 읽을 수 없습니다."(misc.c:347).
    - 알 수 없는 handler(`'nope'`)·`'__proto__'`·`'constructor'`·`'toString'` → 같은 거부(`Object.hasOwn` 가드).
    - H7·H10(c4:172-187·200-202): 주술 완전 일치 `회복` → `spellDocs['0']`, 첫 접두(`SPELL_CATALOG` 순서에서 처음 맞는 주술 — 접두가 둘 이상인 주제를 하나 골라 첫 번째 주술 문서임을 단언), 문서 없는 주술 47(`백치술`)·54(`봉합구`) → "화일을 읽을 수 없습니다.".
    - H8(c4:189-192) 일치 없음(`handler null`, 주술 접두도 아닌 주제) → "그 명령어에 대한 도움말은 없습니다.".
    - `matchHelpSpell` 단독: 완전 일치가 앞선 접두를 이김, 모호해도 거부하지 않고 첫 접두를 고름(H9 주석 처리, D8).
  - [x] T4.2 — Implement HELP_MESSAGES and matchHelpSpell over SPELL_CATALOG
    - `HELP_MESSAGES = { noFile: '화일을 읽을 수 없습니다.', noTopic: '그 명령어에 대한 도움말은 없습니다.' } as const`. `info/messages.ts`는 쓰지 않는다(동결).
    - `matchHelpSpell(topic)`: `SPELL_CATALOG` 순서로 `koreanName === topic`이면 즉시, 아니면 `koreanName.startsWith(topic)`인 첫 항목. `matchSpellName` 재사용 안 함.
  - [x] T4.3 — Implement resolveHelpDoc in spec order with hasOwn guards
    - 반환 `{ ok: true; lines: readonly string[] } | { ok: false; message: string }`. `HELP_COMMAND_NO`·`corpus.commands`·`corpus.spellDocs` 읽기는 모두 `Object.hasOwn` 가드 뒤에 한다(security.md).
- **Completion Criteria**:
  - [x] `pnpm --filter server test -- src/help/helpLookup.test.ts` exit 0, T4.1의 모든 행이 통과한다.
  - [x] `grep -cE '// (command4\.c|misc\.c):[0-9]' packages/server/src/help/helpLookup.test.ts` 출력이 15 이상이다(H1-H5·H7·H8·H10·misc.c:347 행이 모두 원본 줄 주석을 가진다).
  - [x] 문서 없는 cmdno 10개가 각각 독립 행으로 있다: 테스트 표의 cmdno 열(또는 handler 열)이 13·31·78·93·129·147·152·153·154·−2를 모두 포함한다(리뷰에서 표를 대조).
  - [x] `pnpm --filter server type-check`·`pnpm --filter server lint` exit 0.
  - [x] 새 파일 상한: `helpLookup.ts` < 150, `helpLookup.test.ts` < 350.
  - [x] P6 동결 검사 exit 0(`info/messages.ts`·`catalog.ts`·`matchSpellName.ts` 불변).
  - [x] P7 수정된 기존 테스트가 `index.test.ts`·`version.test.ts` 두 개뿐이다.
- **Done**: 366cf641e4e94ad0f40b1f3cef297ca4c48ac23e
- **Commit**: `feat(server): 도움말 주제를 원본 순서로 고르는 판정을 더한다`
  ```
  빈 주제·주술·정책·명령 handler·주술 이름 순서로 문서를 고르고, 문서가 없거나
  주제가 맞지 않으면 원본 문구로 거부한다. 번호 표와 자원 읽기는 hasOwn으로
  가드한다.

  Refs #347
  Refs #206
  ```

### [x] Story 5: 도움말·환영 핸들러와 정보 분기 연결
- **Type**: tdd
- **Goal**: `infoHelp.ts`의 `runHelp`·`runWelcome`이 결과 1건 또는 원문 거부·내부 오류를 조립하고, `createInfoHandler`의 `case 'info'` 뒤에 두 action을 연결한다(G3).
- **Tasks**:
  - [x] T5.1 — Write failing handler tests for results, rejections, and internal errors
    - `infoCommand.help.test.ts`(기존 `infoCommand.sheet.test.ts`의 deps 스텁 방식): `createInfoHandler`로 help 빈 주제 → `{type:'info:result', action:'help', lines: index}`(상관 키 없음), welcome → `lines` 121줄, 없는 주제 + `id:'h1'` → `error{code:'rule_rejected', message:'그 명령어에 대한 도움말은 없습니다.', correlationId:'h1'}`, 문서 없는 handler → "화일을 읽을 수 없습니다.", 라이브 없음 → `error{internal}`.
    - `runHelp`·`runWelcome`에 throw하는 로더를 넘기면 `error{internal, correlationId: id}`이고 `deps.logger.error`가 1회 불린다.
    - 상태 불변: 호출 전후 라이브 캐릭터 객체가 같은 값이다(마킹·rng·송신 없음).
  - [x] T5.2 — Implement runHelp and runWelcome with an injectable corpus loader
    - `runHelp(deps, command, loadCorpus = defaultHelpCorpus)`·`runWelcome(deps, command, loadCorpus = defaultHelpCorpus)`. 로더 throw → `deps.logger.error` + 기존 internal 오류 형태(`itemHandlerCommon`·`resolveLiveScope`와 같은 모양). 거부는 기존 `ruleRejected(message, command.id)`.
  - [x] T5.3 — Wire help and welcome cases right after the info case in infoCommand.ts
    - import 1줄을 `runWho` import 바로 뒤, `case 'info':` 분기 바로 뒤에 `case 'help'`·`case 'welcome'`(각 2줄), 머리말 단계 2줄. B+8 이내, 추가만.
  - [x] T5.4 — Add server property test for arbitrary topic and handler
    - `helpLookup.property.test.ts`(fast-check): `topic` = `fc.string({ maxLength: 32 })` ∪ 주술·동사 이름 표본, `handler` = `fc.constantFrom(null, '__proto__', 'constructor', 'toString', 'say', 'help', 'special')` ∪ `fc.string({ minLength: 1, maxLength: 32 })`. `runHelp` 응답이 `serverEventSchema.safeParse` 성공이고, `type`이 `info:result`이거나 `error{code:'rule_rejected'}`이며 그 message가 `HELP_MESSAGES` 두 값 중 하나다. throw 없음.
- **Completion Criteria**:
  - [x] `pnpm --filter server test -- src/ws/handlers/infoCommand.help.test.ts src/help/helpLookup.property.test.ts` exit 0, T5.1·T5.4 단언이 통과한다.
  - [x] 기존 정보 명령 테스트(`infoCommand.compare|status|time|who|sheet|appraise.test.ts`)가 수정 없이 통과한다(`pnpm --filter server test -- src/ws/handlers` exit 0, P6의 `infoCommand.*.test.ts` glob 불변).
  - [x] `grep -nE -A4 "case 'info':" packages/server/src/ws/handlers/infoCommand.ts`가 `runInfoSheet` 반환 바로 뒤에 `case 'help':`·`case 'welcome':`를 보인다.
  - [x] P3 추가 전용 검사 출력 없음(`infoCommand.ts` 삭제 0), P5 상한 검사 출력 없음(`infoCommand.ts` ≤ B+8).
  - [x] 새 파일 상한: `infoHelp.ts` < 80, `infoCommand.help.test.ts` < 200, `helpLookup.property.test.ts` < 150.
  - [x] P6 동결 검사 exit 0(`infoDeps.ts`·`router.ts`·`commandRegistryDeps.ts` 불변 — 새 deps 없음).
  - [x] P7 수정된 기존 테스트가 `index.test.ts`·`version.test.ts` 두 개뿐이다.
  - [x] `pnpm --filter server type-check`·`pnpm --filter server lint` exit 0.
- **Done**: 2b9192c8390e53042346c0145797a3468a19994b
- **Commit**: `feat(server): 정보 명령에 도움말·환영 처리를 연결한다`
  ```
  info:query help·welcome을 받아 고른 문서를 줄 배열 결과 1건으로 돌려주고,
  원문 거부는 명령 id를 반향한다. 자원을 읽지 못하면 내부 오류로 답하고
  로그를 남긴다. 임의 주제·handler에도 계약을 벗어난 응답이 없음을
  property 테스트로 지킨다.

  Refs #347
  Refs #206
  ```

### [x] Story 6: 도움말·환영 실소켓 통합 테스트
- **Type**: tdd
- **Goal**: 실제 소켓으로 진입한 세션에서 목차·명령 문서·주술 문서·거부·환영 프레임이 계약대로 오가는지 확인한다(G3 통합).
- **Tasks**:
  - [x] T6.1 — Add live-socket integration test for help and welcome frames
    - `packages/server/src/ws/infoHelpLiveWorld.integration.test.ts` — `infoSheetLiveWorld.integration.test.ts`의 `buildApp`·injectWS·진입 절차를 따른다.
    - 프레임: help `topic ''` → `lines` = 커밋본 `index`, help `topic '말' handler 'say'` → `commands['4']`, help `topic '회복' handler null` → `spellDocs['0']`, help `topic '없는주제' handler null id 'x1'` → `error{rule_rejected, '그 명령어에 대한 도움말은 없습니다.', correlationId 'x1'}`, welcome → `welcome` 121줄. 각 응답이 `serverEventSchema`를 통과한다.
- **Completion Criteria**:
  - [x] `pnpm --filter server test -- src/ws/infoHelpLiveWorld.integration.test.ts` exit 0, 다섯 프레임 단언이 모두 통과한다.
  - [x] 새 파일 상한: `infoHelpLiveWorld.integration.test.ts` < 250.
  - [x] 커밋 전 `git status --porcelain -- packages data docs/specs` 출력이 `?? packages/server/src/ws/infoHelpLiveWorld.integration.test.ts` 한 줄뿐이다(이 Story는 테스트 파일 하나만 더한다).
  - [x] P6 동결 검사 exit 0, P7 수정된 기존 테스트가 두 개뿐이다.
- **Done**: eefb141183cba02d77ee4c3a0a256c86f31c5f5e
- **Commit**: `test(server): 도움말·환영 실소켓 통합 테스트를 더한다`
  ```
  실제 소켓으로 진입한 세션에서 목차·명령 문서·주술 문서·없는 주제 거부·
  환영 프레임의 응답을 확인한다.

  Refs #347
  Refs #206
  ```

### [x] Story 7: 입력란 도움말·?·환영 해석
- **Type**: tdd
- **Goal**: 입력란 `도움말`·`<주제> 도움말`·`환영`이 passthrough 대신 `info:query` help·welcome 프레임을 만든다(G4 입력, 스펙 §3.5).
- **Tasks**:
  - [x] T7.1 — Write failing interpretHelpCommand table tests per spec §3.5
    - `interpretHelpCommand.test.ts`(입력은 SOV — 주제가 앞, 동사가 끝). `interpretCommandLine`을 통해 단언한다.
    - `도움말`·`3 도움말` → `{type:'info:query', action:'help', topic:'', handler:null}`(c4:129, 동사 값 무시).
    - `말 도움말` → `topic '말', handler 'say'`. `말 2 사과 도움말` → 서수·둘째 인자 버림, 같은 결과. `수련 도움말` → `handler 'train'`, `수 도움말` → `handler 'move'`. `? 도움말` → `topic '?', handler 'help'`. `*도움말 도움말` → `handler 'dm_help'`. `회복 도움말` → `handler null`(동사 표에 없음 — 서버가 주술로 고른다). 33자 이상 단어 → `truncateTarget`으로 32자.
    - `환영`·`사과 환영` → `{type:'info:query', action:'welcome'}`(인자 무시).
    - `?` 단독 줄과 `사과 ?` → help 프레임이 아니다(`interpretCommandLine('?')`가 `interpretSayCommand('?')`와 같은 결과, 말하기 — 스펙 §3.5·Non-goals).
  - [x] T7.2 — Implement interpretHelpCommand with resolveVerbEntry handler lookup
    - `interpretHelpCommand(handler: 'help' | 'welcome', parsed)`. help: `parsed.args[0]`이 없으면 빈 주제·null, 있으면 `truncateTarget(word)`와 `resolveVerbEntry(topic)?.handler ?? null`. 로컬 거부 없음.
  - [x] T7.3 — Register help and welcome rows right after the info row in HANDLERS
    - import 1줄을 `interpretInfoCommand` import 바로 뒤, `['info', …]` 행 바로 뒤에 `['help', …]`·`['welcome', …]` 2행. B+3 이내, 추가만.
  - [x] T7.4 — Add property test that help and welcome lines yield valid frames
    - `interpretCommandLine.help.property.test.ts`: 공백·`#` 없고 `!`로 시작하지 않는 임의 단어 0~3개와 서수(1..99) 조합 뒤에 `도움말`·`환영`을 붙인 줄이 `kind: 'command'`이고 `clientCommandSchema.safeParse` 성공(`bad_payload` 없음), action이 각각 help·welcome이다.
- **Completion Criteria**:
  - [x] `pnpm --filter client test -- src/commandLine/interpretHelpCommand.test.ts src/commandLine/interpretCommandLine.help.property.test.ts src/commandLine/helpCommandNo.crosscheck.test.ts` exit 0, T7.1·T7.4 단언이 통과한다.
  - [x] `grep -nE -A2 "\['info', " packages/client/src/commandLine/interpretCommandLine.ts`가 바로 다음 두 줄로 `['help', …]`·`['welcome', …]`를 보이고, `grep -nE -A1 "from './interpretInfoCommand.js'" packages/client/src/commandLine/interpretCommandLine.ts`의 다음 줄이 `interpretHelpCommand` import다.
  - [x] P3 추가 전용 검사 출력 없음(`interpretCommandLine.ts` 삭제 0), P5 상한 검사 출력 없음.
  - [x] 새 파일 상한: `interpretHelpCommand.ts` < 60, `interpretHelpCommand.test.ts` < 200, `interpretCommandLine.help.property.test.ts` < 150.
  - [x] P6 동결 검사 exit 0(`oracleVerbTable.ts`·`resolveVerb.ts`·`tokenizeCommandLine.ts`·`interpretInfoCommand.ts`·`argForms.ts`·`composer.ts`·기존 `interpretCommandLine*.test.ts` 불변).
  - [x] P7 수정된 기존 테스트가 두 개뿐이다.
  - [x] `pnpm --filter client type-check`·`pnpm --filter client lint` exit 0.
- **Done**: 1fef0ec166683e475319275e18fd02180b358442
- **Commit**: `feat(client): 입력란 도움말·?·환영을 정보 명령으로 보낸다`
  ```
  도움말은 첫 인자를 주제로, 동사 표로 고른 handler를 함께 보내고 환영은 인자를
  읽지 않는다. ?만 친 줄은 원본처럼 말하기로 남는다.

  Refs #347
  Refs #206
  ```

### [ ] Story 8: 도움말·환영 기준 문서와 관련 문서 갱신
- **Type**: config
- **Goal**: 새 기준 문서 `docs/specs/help-welcome.md`가 판정·자원·와이어 상세를 소유하고, `info-commands.md`·`transport-protocol.md`·`command-line-verbs.md`는 스펙이 정한 줄 수 안에서 요약·링크만 더한다(D12).
- **Tasks**:
  - [ ] T8.1 — Write docs/specs/help-welcome.md owning judgment, resource, and wire
    - 절: 개요, 모듈 표(스펙 §3.1의 새 파일·변경 파일), 자원 형식·변환(§3.2), 와이어(§3.3 — 버전 숫자 없이 "프로토콜 버전은 transport-protocol.md 참조"), 판정 순서 표(§3.4)·입력란 표(§3.5)·표시(§3.6), 원본과의 알려진 차이(§3.8), 결정(스펙 D1-D13 가운데 구현에 남는 것), 관련 문서 링크. 버전 숫자를 쓰지 않는다.
  - [ ] T8.2 — Add help/welcome summary lines and a link to info-commands.md
    - 추가만, B+5 이내: 개요 목록에 감정 줄(:12) 다음 1줄(도움말·환영은 help-welcome.md가 소유), 와이어 요약 코드 블록에 `info:query { action: 'help', topic, handler|null, id? }`·`info:query { action: 'welcome', id? }` 2줄과 `info:result { action: 'help'|'welcome', lines: string[≤200] }` 1줄, 관련 문서에 링크 1줄. `(vNN)` 표기 없음.
  - [ ] T8.3 — Update transport-protocol.md constant, bump note, wire line, and history
    - :31 상수를 BASE_V + 1로, 새 "직전 bump(BASE_V → BASE_V + 1, 프로토콜 v…)" 문장을 :33 앞에 1줄 추가하고 기존 :33의 `직전`을 `그 전`으로(P4 예외 2줄), `info:query` 목록(:203 다음)에 help·welcome 명령과 `info:result` 결과를 한 줄로 설명하는 하위 항목 1줄(버전 표기 없이 help-welcome.md 링크), 하단 버전 이력 요약(:860 다음)에 `BASE_V→BASE_V + 1` 행 1줄. 합계 B+4.
  - [ ] T8.4 — Add a #347 progress line to command-line-verbs.md
    - §남는 passthrough 동사의 표 아래 문단(:142 근처)에 1줄 추가: #347 가운데 `help`(도움말·?)·`welcome`(환영)은 help-welcome.md가 더했고 `talk`·`vote`·`pfinger`가 남는다. 기존 #347 표 행은 바꾸지 않는다(B+1, 추가만).
  - [ ] T8.5 — Run the full verification gate and final guard checks
    - 루트에서 `pnpm build`·`pnpm type-check`·`pnpm lint`·`pnpm test`와 P3·P4·P5·P6·P7·P8 전부.
- **Completion Criteria**:
  - [ ] `docs/specs/help-welcome.md`가 있고 < 250줄이며, `grep -nE '\(v[0-9]+\)|\bv[0-9]{2}\b|PROTOCOL_VERSION = [0-9]' docs/specs/help-welcome.md` exit 1, 출력 없음.
  - [ ] `help-welcome.md`가 스펙 §3.4 판정 순서 6행, 거부 문구 두 개("화일을 읽을 수 없습니다."·"그 명령어에 대한 도움말은 없습니다."), 자원 경로 `data/help/help.json`과 변환 명령 `node packages/port/convertHelp.js`를 담는다(`grep -cE '화일을 읽을 수 없습니다\.|그 명령어에 대한 도움말은 없습니다\.|data/help/help\.json|convertHelp\.js' docs/specs/help-welcome.md` 출력 4 이상).
  - [ ] `grep -E 'PROTOCOL_VERSION = [0-9]+' docs/specs/transport-protocol.md | head -1`의 숫자가 `$((BASE_V + 1))`이고, `git diff "$MB" -- docs/specs/transport-protocol.md | grep -E '^\+[^+]' | grep -cE "action: 'help'|help-welcome\.md"` 출력이 1 이상이다.
  - [ ] P3 추가 전용 검사 출력 없음(`info-commands.md`·`command-line-verbs.md` 삭제 0), `git diff --numstat "$MB" -- docs/specs/transport-protocol.md` 삭제 열 2(P4).
  - [ ] P5 상한 검사 출력 없음(`info-commands.md` ≤ B+5, `transport-protocol.md` ≤ B+4, `command-line-verbs.md` ≤ B+1).
  - [ ] P8 버전 표기 검사 exit 1, 출력 없음(`info-commands.md`·`command-line-verbs.md`·`help-welcome.md` 추가 줄에 버전 숫자 없음).
  - [ ] `pnpm build && pnpm type-check && pnpm lint && pnpm test` exit 0.
  - [ ] P6 동결 검사 exit 0, P7 수정된 기존 테스트가 `index.test.ts`·`version.test.ts` 두 개뿐이다.
  - [ ] `node packages/port/convertHelp.js && git diff --exit-code -- data/help/help.json` exit 0(최종 재생성 일치).
- **Commit**: `docs(specs): 도움말·환영 기준 문서를 더하고 관련 문서를 잇는다`
  ```
  help-welcome.md가 도움말 주제 판정 순서·자원 형식·와이어를 소유하고,
  정보 명령·전송 프로토콜·명령 줄 동사 문서에는 요약과 링크만 더한다.

  Refs #347
  Refs #206
  ```
