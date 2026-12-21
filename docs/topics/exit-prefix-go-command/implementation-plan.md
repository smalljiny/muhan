# Implementation Plan: exit-prefix-go-command

## Overview

이 계획은 에픽 #206 "명령 어휘 이식"에서 아무 이슈도 맡지 않던 동사 `가`·`들어가`(원본 `go`, `global.c:297-298`)를 옮겨 이슈 #350을 닫는다. 입력란의 `<출구> 가`·`<출구> 들어가`·`<출구> <서수> 가`가 원본 `find_ext`(`room.c:736-761`)의 접두·서수 출구 해석과 원본 `go`(`command6.c:76-356`)의 판정 순서·문구대로 동작해, 방향어가 아닌 출구(`문`·`입구`·`승강기` 등 280종)를 텍스트로 지날 수 있게 한다. 서버는 기존 통합 이동 경로(`tryMove`)·출구 해석(`findExit`)·게이트 함수(`moveGates.ts`)를 재사용하고, `go` 전용 순서(무소지가 성별 앞)·문구(마침표 보존, `hilevel + 1`)·공격 대기 단계(13b)만 더한다. 와이어는 명령 `world:go{exit?, exitOrdinal?, id?}` 하나를 더하고 이벤트는 더하지 않으며, `PROTOCOL_VERSION`을 merge-base develop 값(BASE_V) + 1로 한 번 올린다(D13). 방향 이동(`world:move`)과 문 명령의 동작은 바꾸지 않는다. 순서는 다음과 같다.

1. shared 와이어(`world:go` 스키마·union 등록·프로토콜 번호).
2. 서버 `go` 게이트 문구 표와 게이트 배열(`goGates.ts`).
3. `tryMove`의 출구 확정 뒤 단계를 프로필 함수로 분리(동작 불변 리팩터).
4. `go` 이동 프로필과 공격 대기 단계(13b).
5. `world:go` 핸들러(사전 단계·응답 조립 재사용).
6. 라우터 등록과 실소켓 통합.
7. 클라이언트 입력란 해석(`가`·`들어가`).
8. 기준 문서.

Story 순서의 근거:
- 와이어(Story 1)를 먼저 두면 서버 핸들러(Story 5)가 `Extract<ClientCommand, {type:'world:go'}>`로 좁힐 수 있다. Story 1~5 사이 서버는 `world:go`를 `unknown_type`으로 답하지만 클라이언트가 아직 보내지 않는다(배포 단위는 PR).
- 게이트 문구 표(Story 2)는 `moveGates.ts`의 export 함수만 쓰는 순수 모듈이라 `tryMove`와 무관하게 먼저 고정한다. 조건 동치 property로 판정식이 한 벌임을 이 Story에서 검증한다.
- `tryMove` 분리(Story 3)를 대기 단계 추가(Story 4)와 나눠, 리팩터 커밋에서는 기존 이동 테스트가 수정 없이 통과하는 것만으로 동작 불변을 증명하고, 새 동작은 다음 커밋에서 새 테스트로 고정한다.
- 핸들러(Story 5)를 등록(Story 6)과 나눠, 등록 즉시 실소켓 통합 테스트로 관통을 검증한다.
- 클라이언트(Story 7)는 서버가 `world:go`를 받은 뒤에 보내기 시작한다.

## Spec Reference
> Based on: `docs/topics/exit-prefix-go-command/spec.md` (develop `fac50f2f` 확정, 결정 D1~D16, Open Questions 없음)
>
> 코드 대조 기준: develop `fac50f2f`(`PROTOCOL_VERSION` 53). `tryMove.ts` 410줄, `move.ts` 323줄, `moveGates.ts` 485줄, `router.ts` 466줄(`world:move` 등록 :227-229), `interpretCommandLine.ts` 136줄(`['move', …]` 행 :89), `interpretMovementCommand.ts` 65줄, `movementCommands.ts` 42줄, `commands.ts` 690줄(import :19, `pushCommandSchema,` :679), `protocol/index.ts` 240줄(`} from './movementCommands.js'` :135), `version.ts` 40줄.

## Implementation Prerequisites

| Prerequisite | PR | Status |
|---|---|---|
| turn-cooldown-skills(#348) 병합 — `PROTOCOL_VERSION` 53, `quitGate.ts` OQ1의 `nextAttackAt` writer 목록 | #355 | merged (`f2246ba9`) |
| post-office-mail(#37 3a) 병합 — 공유 파일의 3a 우편 항목(병행 토픽 자리 기준) | #353 | merged |
| command-line-core-verbs(#342) 병합 — `HANDLERS`의 `['move', …]` 행, `command-line-verbs.md` 남는 passthrough 표 | #352 | merged |
| 문 명령(#272) — `findExit`(`find_ext` 이식) | — | merged |

- **병행 토픽 room-bulletin-boards**(#37 3b, 구현 중, `PROTOCOL_VERSION` 54 예정): 공유 파일에서 3a 우편 항목 바로 뒤를 쓴다. 이 토픽의 자리(모두 이동 항목 바로 뒤, 항목 추가만·삭제 0):
  - `protocol/commands.ts`: import는 `import { prepareCommandSchema, pushCommandSchema, recallCommandSchema } from './movementCommands.js'` 줄 바로 뒤 새 줄 1개. union은 `pushCommandSchema,` 줄 바로 뒤 주석 1줄 + `goCommandSchema,` 1줄. room-bulletin-boards는 `mailCommands.*` 뒤.
  - `protocol/index.ts`: `} from './movementCommands.js'` export 블록 바로 뒤 새 export 줄. room-bulletin-boards는 파일 끝.
  - `ws/router.ts`: import는 `import { createMoveHandler, type MoveHandlerDeps } from './handlers/move.js'` 줄 바로 뒤, 등록은 `registry.set('world:move', createMoveHandler(deps.move))` 줄 바로 뒤(같은 `if (deps?.move !== undefined)` 블록 안). room-bulletin-boards는 mail import·필드·블록 뒤.
  - `commandLine/interpretCommandLine.ts`: `HANDLERS`의 `['move', (parsed) => interpretMovementCommand('move', parsed)],` 행 바로 뒤 1행. import는 바꾸지 않는다(같은 `interpretMovementCommand`). room-bulletin-boards는 import(`interpretMailCommand` 뒤)와 `['postdelete', …]` 뒤.
  - `version.ts`: 번호 줄은 두 토픽이 함께 바꾼다 — 나중에 병합하는 쪽이 D13 재번호로 해소한다.
  - `docs/specs/command-line-verbs.md`: 남는 passthrough 표에서 이 토픽은 `#350` 행, room-bulletin-boards는 `#37` 행을 지운다. 두 행이 인접하면 병합 때 텍스트 충돌이 날 수 있으니 두 삭제를 모두 반영해 해소한다.
  - `events.ts`·`errorLifetime.ts`·`combatLogFilter.ts`·`describeEvent.ts`·`commandRegistryDeps.ts`·`liveWorldWiring*.ts`는 이 토픽이 바꾸지 않는다(새 이벤트·deps 없음).
- **병행 토픽 command-line-say**(계획 중, 클라이언트만): `interpretCommandLine.ts`의 머리 주석·import·`if (parsed.verb === SPEECH_VERB) return PASSTHROUGH` 줄(:128)을 바꾼다. 이 토픽은 그 세 자리를 건드리지 않고 `HANDLERS` 행 1개만 더한다.
- **프로토콜 번호(D13)**: `PROTOCOL_VERSION` = BASE_V + 1(이 문서 시점 develop 53 → 54 예정). 완료 기준은 숫자를 직접 쓰지 않고 공통 지침의 계산식으로 대조한다. room-bulletin-boards가 먼저 병합되면(develop이 54) develop을 병합한 뒤 develop 값 + 1로 다시 매긴다. 고칠 곳:
  - `packages/shared/src/protocol/version.ts` — 값을 develop + 1로, 이력 주석은 develop 쪽 문단과 이 토픽 문단을 둘 다 남기고 이 토픽 문단의 "병합 직전 develop 값(N)"을 새 값으로.
  - `packages/shared/src/protocol/version.test.ts`·`index.test.ts` — `toBe(...)` 단언.
  - `docs/specs/transport-protocol.md` — 버전 줄, "직전 bump" 줄(develop 쪽 bump 줄과 둘 다 유지), `world:go` 명령 줄의 `v<N>`.
  - `docs/specs/movement-rooms.md` — `world:go` 절의 버전 표기.
  - 그리고 `grep -rnE "toBe\($BASE_V\)" packages/shared/src/protocol --include='*.test.ts'`가 찾는 단언.
  - 병합 뒤 `BASE`·`BASE_V`를 다시 계산하고, 상한 근접 파일의 B를 병합 직후 값으로 다시 적는다.
- 이 계획의 줄 번호·줄 수는 develop `fac50f2f` 기준 참고값이다. 각 Task 첫 단계에서 `grep -nE`로 위치를 다시 찾는다.

## 공통 지침 (모든 Story)

- **shared 빌드 먼저**: shared를 바꾼 Story에서는 server·client 테스트·타입 검사 전에 `pnpm --filter shared build`를 실행한다.
- **prettier는 바꾼 줄만**: 기존 파일 전체에 prettier를 적용하지 않는다(`prettier --write <기존 파일>` 금지). 편집 훅이 포맷한 결과도 `git diff -U0 <file>`로 확인하고, 손대지 않은 영역에 hunk가 생겼으면 되돌린다. 새 파일은 전체 포맷해도 된다.
- **입력 예시는 SOV**: 마지막 단어가 동사다 — `문 가`, `문 2 들어가`, `승강기 가`, `가`.
- **grep은 `-E`**: 완료 기준과 Task의 grep은 `grep -nE`·`-rnE`·`-cE`로 쓴다. 도구에 넘기는 glob은 작은따옴표로 감싼다(`--include='*.ts'`, `-- '*.test.ts'`). 0건을 기대하는 기준은 exit 1과 빈 출력을 함께 확인한다.
- **기준 커밋**: `BASE=$(git merge-base origin/develop HEAD)`. develop을 병합하면 다시 계산한다.
- **프로토콜 번호 대조**:
  ```bash
  BASE_V=$(git show "$BASE":packages/shared/src/protocol/version.ts | grep -oE 'PROTOCOL_VERSION = [0-9]+' | grep -oE '[0-9]+$')
  CUR_V=$(grep -oE 'PROTOCOL_VERSION = [0-9]+' packages/shared/src/protocol/version.ts | grep -oE '[0-9]+$')
  ```
  모든 Story 끝에서 `test "$CUR_V" -eq "$((BASE_V + 1))"`가 exit 0이다(Story 1이 올린다).
- **동결 파일 diff 0** (스펙 §3.6): 각 Story 커밋 전에 다음 명령이 exit 0이고 출력이 없다.
  ```bash
  git diff --exit-code --name-only "$BASE" -- packages/server/src/ws/plugin.ts packages/server/src/ws/assembleDeathSeams.ts packages/server/src/ws/fsm/sessionFsm.ts packages/server/src/ws/commandRegistryDeps.ts packages/server/src/ws/liveWorldWiring.ts packages/server/src/ws/liveWorldWiringBundle.ts packages/server/src/ws/moveWiring.ts packages/server/src/world/moveGates.ts packages/server/src/world/findExit.ts packages/server/src/world/climb.ts packages/server/src/world/stealth.ts packages/server/src/world/presence.ts packages/server/src/ws/presenceBroadcaster.ts packages/server/src/ws/castGates.ts packages/shared/src/protocol/events.ts packages/client/src/commandLine/oracleVerbTable.ts packages/client/src/commandLine/tokenizeCommandLine.ts packages/client/src/commandLine/resolveVerb.ts packages/client/src/commandLine/argForms.ts packages/client/src/components/describeEvent.ts packages/client/src/components/RoomPanel.tsx packages/client/src/transport/errorLifetime.ts packages/client/src/transport/wsClient.ts packages/client/src/components/combatLogFilter.ts legacy/muhan data/world packages/port
  ```
  기존 이동 테스트는 새 파일(`tryMove.go.test.ts` 등)이 같은 glob에 걸리므로 수정·삭제만 본다 — 다음 명령이 exit 0이고 출력이 없다.
  ```bash
  git diff --exit-code --name-only --diff-filter=MDR "$BASE" -- 'packages/server/src/world/tryMove*.test.ts' 'packages/server/src/world/moveGates*.test.ts' 'packages/server/src/ws/handlers/move*.test.ts'
  ```
  `plugin.ts`는 748줄로 상한 750에 붙어 있다 — 이 토픽은 한 줄도 더하지 않는다(D10·D14).
- **공유 파일은 항목 추가만**: 각 Story 끝에서 다음 명령이 0을 출력한다(지운·바꾼 줄 없음). `version.ts`·`docs/` 파일과 이 토픽 소유 파일(`tryMove.ts`·`move.ts`·`movementCommands.ts`·`interpretMovementCommand.ts`)은 이 검사에서 뺀다.
  ```bash
  git diff -U0 "$BASE" -- packages/shared/src/protocol/commands.ts packages/shared/src/protocol/index.ts packages/server/src/ws/router.ts packages/client/src/commandLine/interpretCommandLine.ts | grep -cE '^-[^-]'
  ```
- **상한 근접 파일 줄 수** (스펙 §3.6): T1.1에서 다음 명령의 값을 파일별 기준값 B로 Story 1 보고서에 적는다.
  ```bash
  wc -l packages/shared/src/protocol/commands.ts packages/shared/src/protocol/index.ts packages/shared/src/protocol/version.ts packages/shared/src/protocol/movementCommands.ts packages/server/src/ws/router.ts packages/server/src/ws/handlers/move.ts packages/server/src/world/tryMove.ts packages/server/src/ws/plugin.ts packages/client/src/commandLine/interpretCommandLine.ts packages/client/src/commandLine/interpretMovementCommand.ts docs/specs/movement-rooms.md docs/specs/command-line-verbs.md docs/specs/transport-protocol.md docs/specs/live-world-foundation.md
  ```
  - 참고값(`fac50f2f`): `commands.ts` 690, `protocol/index.ts` 240, `version.ts` 40, `movementCommands.ts` 42, `router.ts` 466, `move.ts` 323, `tryMove.ts` 410, `plugin.ts` 748, `interpretCommandLine.ts` 136, `interpretMovementCommand.ts` 65, `movement-rooms.md` 448, `command-line-verbs.md` 147, `transport-protocol.md` 905, `live-world-foundation.md` 234.
  - 모든 Story 끝에서: `commands.ts` ≤ B + 3, `protocol/index.ts` ≤ B + 4, `version.ts` ≤ B + 4, `movementCommands.ts` < 100, `router.ts` ≤ B + 2, `move.ts` ≤ B + 10, `tryMove.ts` ≤ B + 60 그리고 < 480, `plugin.ts` = B, `interpretCommandLine.ts` ≤ B + 1, `interpretMovementCommand.ts` < 120, `movement-rooms.md` ≤ B + 45, `command-line-verbs.md` ≤ B + 6, `transport-protocol.md` ≤ B + 3, `live-world-foundation.md` ≤ B + 1.
  - 이 토픽이 바꾸는 모든 파일은 800줄 미만이다(이미 800을 넘은 `transport-protocol.md`는 위 증분 상한만 적용).
  - **새 파일은 테스트·testutil 포함 각각 400줄 미만**이다. 새 구현 파일 상한: `world/goGates.ts` < 200, `ws/handlers/go.ts` < 250. 실소켓 통합 테스트 < 300. 테스트가 400줄에 가까워지면 관점별 파일로 나눈다.
  - 새 파일 점검: `git diff --name-only --diff-filter=A "$BASE" | xargs wc -l`의 각 값이 400 미만이다.
  - Story 보고서마다 바뀐 파일의 값을 적는다. develop을 병합해 B가 바뀌면 병합 직후 값을 새 B로 적는다.
- **기존 테스트 파일 원칙**: 기존 테스트 파일은 그 Story의 "허용 목록"에 적힌 파일만, 적힌 사유로만 바꾼다. 커밋 직전 `git diff --diff-filter=M --name-only HEAD -- '*.test.ts' '*.test.tsx' '*.testutil.ts'`의 출력이 그 Story 허용 목록의 부분집합이다(허용 목록이 없으면 출력이 없다). 허용 목록 안 파일은 Story 보고서에 `파일 | 바꾼 줄 수 | 사유` 표로 남긴다. 기존 testutil은 import만 하고 바꾸지 않는다.
- **원본 대조 표 테스트**: 원문 문구·판정 순서를 단언하는 표 테스트는 행마다 원본 위치(`// command6.c:<줄>`·`// room.c:<줄>` 주석)를 두고 기대값을 리터럴로 적는다(구현 상수를 import해 기대값을 만들지 않는다). 원문은 다음 출력에서 옮기고, 쓴 구간을 해당 Story 보고서에 붙인다.
  ```bash
  iconv -f euc-kr -t utf-8 -c legacy/muhan/src/command6.c | sed -n '76,356p'
  iconv -f euc-kr -t utf-8 -c legacy/muhan/src/room.c | sed -n '736,761p'
  iconv -f euc-kr -t utf-8 -c legacy/muhan/src/command2.c | sed -n '284,627p'
  ```
- **커밋 메시지**: 본문 끝에 `Refs #206`을 둔다(#206은 에픽이라 `Closes`를 쓰지 않는다). 마지막 Story는 `Closes #350`을 함께 둔다.

## Story List

### [x] Story 1: `world:go` 와이어 명령과 프로토콜 번호
- **Type**: tdd
- **Goal**: shared에 `goCommandSchema`(`exit?`·`exitOrdinal?`·`id?`, `exitOrdinal`은 `exit`가 있을 때만)를 두고 `clientCommandSchema`에 등록하며 `PROTOCOL_VERSION`을 BASE_V + 1로 올린다(G2, D2·D3·D13).
- **Tasks**:
  - [x] T1.1 — Record line baselines, BASE_V, oracle text, and parallel-topic overlap
    - 공통 지침의 `wc -l` 결과(B)와 `BASE_V`를 Story 1 보고서에 적는다.
    - 공통 지침의 iconv 출력에서 스펙 §1.1.2 표 1~29행의 `go` 문구 줄과 `move` 문구 줄을 확정해 보고서에 붙인다(특히 :94-97 인자 없음, :103 출구 없음, :190 낙상 문구, :204-210 대기, :245-249 dangling, :258-263 `hilevel+1`). 스펙 줄 번호와 다르면 실제 줄로 적는다.
    - 병행 토픽 대조: `ls docs/topics`와 `git worktree list`로 진행 중 토픽을 찾고, 각 계획의 동결(diff 0) 목록에 이 토픽이 바꾸는 파일(공통 지침 줄 수 목록 + 새 파일 경로)이 있는지 `파일 | 토픽 | 그쪽 처리 | 이 토픽 처리` 표로 적는다. room-bulletin-boards는 `tryMove.ts`·`move.ts`·`interpretMovementCommand.ts`를 바꾸지 않는다고 확인한다. 겹침이 있으면 멈추고 알린다.
  - [x] T1.2 — Write failing schema tests for world:go in commands.go.test.ts
    - 새 `protocol/commands.go.test.ts`(< 200). 기존 `commands.movement.test.ts`는 바꾸지 않는다.
      - 통과: 최소형 `{type:'world:go'}`, `{exit:'문'}`, `{exit:'문', exitOrdinal: 2, id:'x'}`, 32자 `exit`, `exitOrdinal` 1·99.
      - 거부: 빈 `exit`, 33자 `exit`, `exitOrdinal` 0·100·1.5, `exit` 없는 `exitOrdinal`, 알 수 없는 키(strict).
      - `clientCommandSchema.safeParse`가 위 통과 형태를 받고 `world:go` 아닌 모르는 type을 거부한다(union 등록 확인).
    - `version.test.ts`·`index.test.ts`의 `toBe(BASE_V)` 단언을 `BASE_V + 1` 숫자로 바꾼다(허용 목록).
  - [x] T1.3 — Add goCommandSchema to movementCommands.ts and export it
    - 스펙 §3.2 코드 그대로(`targetOrdinalPayloadSchema.shape.target.optional()`·`.shape.ordinal`, refine `path: ['exitOrdinal']`). `GoCommand` 타입 export.
    - 머리말에 `world:go` 규칙 문단(원본 `go` `command6.c:76-356`, `exit` 접두·`exitOrdinal` 서수, 생략 = 인자 없음 → 서버 "어디로 가고 싶으세요?")을 더한다. 기존 머리말 줄은 바꾸지 않는다.
    - `protocol/index.ts`: `} from './movementCommands.js'` 줄 바로 뒤에 `export { goCommandSchema, type GoCommand } from './movementCommands.js'`(기존 줄 무변경).
  - [x] T1.4 — Register world:go in clientCommandSchema and bump PROTOCOL_VERSION
    - `commands.ts`: 병행 토픽 절의 자리에 import 1줄, `pushCommandSchema,` 바로 뒤 주석 1줄(`// 가·들어가(v<BASE_V+1>, exit-prefix-go-command D2) — 규칙은 movementCommands.ts 머리말.`) + `goCommandSchema,`.
    - `version.ts`: 53 문단 뒤에 빈 줄 + `<BASE_V+1> — exit-prefix-go-command: …` 문단(명령 `world:go` 하나, 판별 union variant 추가로 구버전이 거부, 병합 직전 develop 값 + 1, D13)을 3줄 이하로 더하고 번호 줄을 BASE_V + 1로 바꾼다.
- **허용 목록**: `packages/shared/src/protocol/version.test.ts`(버전 단언 1줄), `packages/shared/src/protocol/index.test.ts`(버전 단언 1줄).
- **Completion Criteria**:
  - [x] `pnpm --filter shared exec vitest run src/protocol`가 exit 0이다.
  - [x] `pnpm --filter shared build` 뒤 `pnpm --filter server exec tsc --noEmit`·`pnpm --filter client exec tsc --noEmit`이 exit 0이다.
  - [x] `test "$CUR_V" -eq "$((BASE_V + 1))"`가 exit 0이다.
  - [x] `grep -rnE "toBe\($BASE_V\)" packages/shared/src/protocol --include='*.test.ts'`가 exit 1이고 출력이 없다.
  - [x] `grep -nE "world:(go|move)" packages/shared/src/protocol/events.ts`의 출력이 `$BASE`와 같다(이벤트 무변경 — 공통 지침 동결 검사로 확인).
  - [x] `test "$(wc -l < packages/shared/src/protocol/movementCommands.ts)" -lt 100`이 exit 0이다.
  - [x] 공통 지침의 동결 파일·항목 추가만·줄 수·새 파일 400줄·허용 목록 검사를 모두 통과한다.
  - [x] Story 1 보고서에 B 표·`BASE_V`·원문 구간·병행 토픽 대조 표가 있다.
- **Done**: a2584771cefc2cf4c9a08336dbab71ac72fbc19f
- **Commit**: `feat(shared): 출구 접두·서수 이동 명령 world:go를 더한다`
  ```
  출구 이름 접두(exit)와 서수(exitOrdinal)로 출구를 지목하는 이동 명령
  world:go를 더하고 클라이언트 명령 union에 등록한다. exit 생략은 원본의
  인자 없음이며 exitOrdinal은 exit가 있을 때만 받는다. 판별 union variant
  추가라 프로토콜 번호를 merge-base develop 값 + 1로 올린다.

  Refs #206
  ```

### [x] Story 2: `go` 게이트 문구 표와 게이트 배열
- **Type**: tdd
- **Goal**: 새 `world/goGates.ts`가 `moveGates.ts`의 export 게이트 함수를 감싸 거부 문구만 `go` 원문으로 바꾼 출발 측·목적지 측 게이트 배열(무소지가 성별 앞)과 원문 표 `GO_TEXT`를 둔다(G1, D5·D6·D7).
- **Tasks**:
  - [x] T2.1 — Write failing GO_TEXT table tests with command6.c line refs
    - 새 `world/goGates.test.ts`(< 400). `GO_TEXT` 행마다 `// command6.c:<줄>` 주석과 리터럴 기대값. 대상은 스펙 §1.1.2의 1~13·18~24행이다(15번 공격 대기는 핸들러가 `pleaseWaitMessage`로 조립하므로 Story 4·5 테스트에서 다룬다):
      - `noArgument`(:94-97 "어디로 가고 싶으세요?"), `exitNotFound`(:99-105 "그런 출구는 없습니다."), `silenced`(:107-110), `fighting`(:112-115 — `move`와 마침표만 달라 포함), `locked`(:117-120), `closed`(:121-124), `flyOnly`(:126-129), `nightOnly`(:131-135), `dayOnly`(:137-140), `guard(name)`(:142-157, `이(가)` 병기), `naked`(:159-162), `femaleOnly`(:164-167), `maleOnly`(:169-172), `dangling`(:245-249), `levelMin(lolevel)`(:253-257), `levelMax(hilevel)`(:258-263 — 표시값 `hilevel + 1`), `capacity`(:264-268), `family`(:269-272), `familyOnly`(:273-276), `marriage`(:277-291).
      - `Object.keys(GO_TEXT)` 개수 단언(20).
      - 상한 문구: 방 `hilevel` 10, 레벨 11 → `'그곳으로 갈려면 레벨 11이하여야만 합니다.'`.
  - [x] T2.2 — Write failing gate order and message selection tests
    - 같은 파일 또는 새 `world/goGates.order.test.ts`(< 400):
      - `GO_DEPARTURE_GATE_ORDER`가 `['dangling', '침묵', '전투', 'XLOCKD', 'XCLOSD', '비행', '시간', '경비', '무소지', '성별']`이다. `GO_DESTINATION_GATE_ORDER`가 `MOVE_DESTINATION_GATE_ORDER`와 같다.
      - 각 게이트의 거부 입력에서 `go` 문구가 나온다: 시간(XNGHTO 낮 → `nightOnly`, XDAYON 밤 → `dayOnly`), 성별(XFEMAL 남성 → `femaleOnly`, XMALES 여성·미설정 → `maleOnly`), 레벨(하한 → `levelMin(lolevel)`, 상한 → `levelMax(hilevel)`), 경비(PINVIS 없는 이동자 + MPGUAR 몬스터 → 그 몬스터 이름의 `guard`, 투명 이동자 + MDINVI 몬스터만 막음, class ≥ SUB_DM 통과).
      - 순서 차이 고정: XNAKED + XFEMAL 출구, 남성·소지 무게 > 0 이동자 → `go`는 `naked`, `move`(`evaluateDepartureGates`)는 성별 문구(`// command6.c:159` vs `// command2.c:428`).
      - 통과 입력은 `{ok: true}`이다.
  - [x] T2.3 — Write failing fast-check property for gate verdict equivalence
    - 새 `world/goGates.property.test.ts`(< 300), `numRuns` 2000 이상:
      - 임의 출구 flags(XLOCKD·XCLOSD·XFLYSP·XNGHTO·XDAYON·XPGUAR·XNAKED·XFEMAL·XMALES 조합)·이동자(level·class·flags·gender·carriedWeight·familyId)·출발 방 몬스터·도착 방(undefined 포함, lolevel·hilevel·정원·RFAMIL·RONFML·RONMAR)·시각(0~23)에 대해 `evaluateGoDepartureGates(input).ok === evaluateDepartureGates(input).ok`, `evaluateGoDestinationGates(input).ok === evaluateDestinationGates(input).ok`.
      - 각 이름 게이트 쌍(같은 이름의 `go`·`move` 게이트)도 개별로 `ok`가 같다.
      - 경비 게이트가 거부하면 `go` 문구가 `move` 문구 + `'.'`과 같다(같은 차단 몬스터를 골랐다).
  - [x] T2.4 — Implement goGates.ts wrapping moveGates exports
    - 새 `world/goGates.ts`(< 200). 머리말에 원본 위치(`command6.c:76-356`)와 규칙(판정은 `moveGates.ts`의 원 함수 하나, 거부면 같은 입력으로 `go` 문구를 만든다, 마침표 보존·`이(가)` 병기·`hilevel + 1`, D6·D7)을 적는다.
    - 감싸기 형태: `wrapGate(name, moveGate, goReason)` — `moveGate(input)`이 거부면 `{ok:false, reason: goReason(input)}`, 통과면 그대로. 갈래 선택은 시간 `isTimeBlocked`, 성별 `isFemaleOnlyBlocked`·`isMaleOnlyBlocked`, 레벨은 `levelGate`와 같은 하한 조건(`lolevel > level && class < MOVE_GATE_CLASS.INVINCIBLE`)으로 하한·상한을 고른다. 경비 몬스터 이름은 `guardGate`가 거부한 뒤에만 같은 탐색식(`MPGUAR && (!PINVIS || MDINVI)`의 첫 몬스터)으로 찾는다(T2.3 property가 동일성을 고정).
    - export: `GO_TEXT`, `GO_DEPARTURE_GATE_ORDER`, `GO_DESTINATION_GATE_ORDER`, `evaluateGoDepartureGates`, `evaluateGoDestinationGates`. `moveGates.ts`는 import만 한다(diff 0).
- **허용 목록**: 없음.
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/world/goGates`가 exit 0이다.
  - [x] 원본 대조 주석이 문구 표 행마다 있다 — `grep -cE "// command6\.c:[0-9]" packages/server/src/world/goGates.test.ts`가 20 이상이다.
  - [x] property 테스트가 2000회 이상 돈다 — `grep -nE "numRuns: *[0-9]{4,}" packages/server/src/world/goGates.property.test.ts`가 exit 0이다.
  - [x] `test "$(wc -l < packages/server/src/world/goGates.ts)" -lt 200`이 exit 0이다.
  - [x] 기존 게이트 회귀: `pnpm --filter server exec vitest run src/world/moveGates`가 exit 0이다.
  - [x] `pnpm --filter server exec tsc --noEmit`이 exit 0이다.
  - [x] 공통 지침의 동결 파일·항목 추가만·줄 수·새 파일 400줄·허용 목록 검사를 모두 통과한다.
- **Done**: c84b83a9d46bd4dd361bfcfd8e1656c0b772b28f
- **Commit**: `feat(server): 가·들어가 게이트 문구 표와 판정 순서를 더한다`
  ```
  기존 이동 게이트 함수를 감싸 판정은 그대로 두고 거부 문구만 원본 go
  문구로 바꾼 출발 측·목적지 측 게이트 배열을 둔다. 무소지가 성별보다
  앞이고, 문구는 마침표를 보존하며 레벨 상한 문구는 hilevel + 1을
  표시한다.

  Refs #206
  ```

### [x] Story 3: `tryMove`의 출구 확정 뒤 단계를 프로필 함수로 분리
- **Type**: refactor
- **Goal**: `tryMove`의 3~7단계(도착 방 해석 → 출발 측 게이트 → 등반 → 은신 → 목적지 측 게이트 → 재배치)를 export 함수 `moveThroughExit`로 떼어 이동 프로필(출발·목적지 게이트 평가, 출구 없음 문구, presence mode)을 받게 하고, `tryMove`는 `move` 기본 프로필로 위임해 시그니처·결과·동작이 그대로다(D8, 스펙 §3.5).
- **Tasks**:
  - [x] T3.1 — Run existing move tests to record the pre-refactor baseline
    - `pnpm --filter server exec vitest run src/world/tryMove src/world/moveGates src/ws/handlers/move src/ws/moveFallLiveWorld src/ws/moveWiring`의 통과 수를 Story 3 보고서에 적는다.
  - [x] T3.2 — Extract moveThroughExit and the default move profile in tryMove.ts
    - `MoveProfile` 타입: `evaluateDeparture: (input: MoveGateInput) => MoveGateResult`, `evaluateDestination: (…) => MoveGateResult`, `noExitReason: string`, `mode: TryMoveMode`. (Story 4가 선택 필드 `attackWait`를 더한다.)
    - `moveThroughExit(deps, actor, sourceRoom, exit, profile): TryMoveResult` — 현행 (3)~(7) 본문을 옮긴다. 도달 불가 방어(`targetRoom === undefined`)는 `profile.noExitReason`으로 거부한다. 재배치 ctx는 `{ mode: profile.mode, exit }`.
    - `MOVE_PROFILE_GATES`(현행 `evaluateDepartureGates`·`evaluateDestinationGates`·`'길이 막혀 있습니다'`)와 `tryMove`의 위임: (1)·(2)는 그대로(`NO_EXIT`·`findMoveExit`), 그 뒤 `moveThroughExit(deps, actor, sourceRoom, exit, { ...MOVE_PROFILE_GATES, mode })`.
    - `tryMove`·`findMoveExit`·`relocateOccupant`·`TryMoveResult`·`TryMoveActor`의 export 시그니처는 바꾸지 않는다. 머리말 주석에 분리 문단 2~3줄을 더한다.
  - [x] T3.3 — Add a delegation equivalence test for moveThroughExit
    - 새 `world/tryMove.profile.test.ts`(< 200): 출구가 정해진 같은 입력에서 `moveThroughExit(…, 기본 프로필)`과 `tryMove(…)`가 같은 결과·같은 seam 호출 순서(applyFall·releaseStealth·broadcastLeave·broadcastJoin·onRoomLeft·onRoomEntered)를 낸다 — 통과·출발 측 거부·XCLIMB 낙상·XREPEL 부상 + 목적지 거부 네 경우.
- **허용 목록**: 없음.
- **Completion Criteria**:
  - [x] 기존 이동 테스트가 수정 없이 통과한다 — `pnpm --filter server exec vitest run src/world/tryMove src/world/moveGates src/ws/handlers/move src/ws/moveFallLiveWorld src/ws/moveWiring`가 exit 0이고 통과 수가 T3.1 값 + 새 `tryMove.profile.test.ts` 케이스 수다.
  - [x] 공통 지침의 기존 이동 테스트 수정·삭제 검사(`--diff-filter=MDR`)가 exit 0이고 출력이 없다.
  - [x] `git diff "$BASE" -- packages/server/src/world/tryMove.ts | grep -E '^-export'`가 exit 1이고 출력이 없다(기존 export 선언 줄 무변경).
  - [x] `tryMove.ts` ≤ B + 60 그리고 < 480.
  - [x] `pnpm --filter server exec tsc --noEmit`이 exit 0이다.
  - [x] 공통 지침의 동결 파일·항목 추가만·줄 수·새 파일 400줄·허용 목록 검사를 모두 통과한다.
- **Done**: 5eb59160a7a83d2574f518f0a9ebe1077fb74ebe
- **Commit**: `refactor(server): 이동 경로의 출구 확정 뒤 단계를 프로필 함수로 분리한다`
  ```
  출구가 정해진 뒤의 도착 방 해석·출발 측 게이트·등반·은신·목적지 측
  게이트·재배치를 게이트 묶음과 출구 없음 문구를 받는 함수로 떼어 낸다.
  방향 이동은 기존 게이트 묶음으로 이 함수를 불러 결과와 순서가 그대로다.

  Refs #206
  ```

### [x] Story 4: `go` 이동 프로필과 공격 대기 단계
- **Type**: tdd
- **Goal**: 이동 프로필에 선택 단계 `attackWait`(13b — 등반 뒤·은신 앞, `now < nextAttackAt`이면 `please_wait` 거부)를 더하고, `goGates.ts`에 `go` 프로필 조립 함수를 둔다(G1, D5·D8·D9).
- **Tasks**:
  - [x] T4.1 — Write failing tests for the go profile and attack-wait step
    - 새 `world/tryMove.go.test.ts`(< 400), 행마다 `// command6.c:<줄>` 주석:
      - 대기 중(`now < nextAttackAt`) → `{kind:'rejected', reason: message(ceil(nextAttackAt − now)), stealth:'not-hidden'}`, 은신 rng·`releaseStealth`·재배치 seam이 불리지 않는다(:204-210). 문구 함수는 테스트가 주입한 가짜이며 인자(남은 초)를 단언한다 — 소수 차이 0.4초는 1초로 올림.
      - 경계: `now === nextAttackAt` → 통과(`t < i`만 거부). 전투상태 없음(`nextAttackAt` 0) → 통과.
      - XREPEL 부상 + 대기 거부 → `fall.kind === 'hurt'`가 결과에 남고 `applyFall`이 1회, `stealth: 'not-hidden'`, 은신 rng 미호출.
      - XCLIMB 부상 → `kind:'fell'`, 문구 함수 미호출(대기 단계에 닿지 않는다). 낙상 사망도 같다.
      - 출발 측 순서: XNAKED + XFEMAL 출구에서 `go` 프로필은 `naked` 문구(`GO_TEXT` 리터럴 기대값).
      - 목적지 측: 레벨 상한 `hilevel + 1` 문구, dangling → `'그 방향의 지도가 없습니다.'`.
      - 통과 시 `broadcastLeave` ctx가 `{change:'moved-out', mode:'named', exit}`이고 `broadcastJoin`이 `moved-in`·`named`이다.
      - `attackWait`가 없는 프로필(기본 이동)은 `nextAttackAt`과 무관하게 진행한다.
  - [x] T4.2 — Add the optional attackWait step to moveThroughExit
    - `MoveProfile`에 `attackWait?: { readonly now: number; readonly nextAttackAt: number; readonly message: (seconds: number) => string }`. 등반 단계 직후·은신 단계 앞에서 `now < nextAttackAt`이면 `{ok:false, kind:'rejected', reason: message(Math.ceil(nextAttackAt − now)), stealth:'not-hidden', fall}`. world 계층은 문구를 만들지 않는다(`quitGate`·`trapPrepare` 선례).
  - [x] T4.3 — Add createGoMoveProfile to goGates.ts
    - `createGoMoveProfile(attackWait): MoveProfile` — `evaluateGoDepartureGates`·`evaluateGoDestinationGates`, `noExitReason: GO_TEXT.exitNotFound`, `mode: 'named'`, `attackWait`. `goGates.ts`는 `MoveProfile`을 타입만 import한다.
- **허용 목록**: 없음.
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/world/tryMove src/world/goGates`가 exit 0이다(기존 `tryMove*.test.ts` 무수정 통과 포함).
  - [x] `grep -cE "// command6\.c:[0-9]" packages/server/src/world/tryMove.go.test.ts`가 6 이상이다.
  - [x] `grep -nE "from '\.\./ws/" packages/server/src/world/tryMove.ts packages/server/src/world/goGates.ts`가 exit 1이고 출력이 없다(world → ws import 없음).
  - [x] `tryMove.ts` ≤ B + 60 그리고 < 480, `goGates.ts` < 200.
  - [x] `pnpm --filter server exec tsc --noEmit`이 exit 0이다.
  - [x] 공통 지침의 동결 파일·항목 추가만·줄 수·새 파일 400줄·허용 목록 검사를 모두 통과한다.
- **Done**: 89245a6c8248ab0bf59b76cbad699f30c5e7bbc7
- **Commit**: `feat(server): 가·들어가 이동 프로필에 공격 대기 단계를 더한다`
  ```
  이동 프로필에 선택 단계인 공격 대기를 더한다. 등반 낙상 뒤·은신 굴림
  앞에서 다음 공격 가능 시각 전이면 남은 초로 거부하며, 하강 등반 부상은
  남고 은신은 굴리지 않는다. 가·들어가 프로필은 go 게이트 묶음·문구와
  named 이동 문맥을 쓴다.

  Refs #206
  ```

### [x] Story 5: `world:go` 명령 핸들러
- **Type**: tdd
- **Goal**: 새 `ws/handlers/go.ts` `createGoHandler(deps: MoveHandlerDeps)`가 사전 단계(인자 없음 → 출구 해석 → 전투상태 격리)를 원본 순서로 처리하고 `moveThroughExit`에 `go` 프로필을 넘기며, 응답 조립은 `move.ts`에서 export한 함수를 그대로 쓴다(G1, D4·D9·D10·D12, 스펙 §3.3).
- **Tasks**:
  - [x] T5.1 — Write failing handler tests for exit resolution and pre-steps
    - 새 `ws/handlers/go.test.ts`(< 400), 기존 move 테스트 헬퍼·testutil은 import만:
      - `exit` 없음 → `error{rule_rejected, '어디로 가고 싶으세요?', correlationId: id}`(`// command6.c:94-97`), 상태 변화 없음.
      - 접두: `무` → `문`. 앞선 긴 이름 우선: 방 782 모양 출구(`남서`·`북동`·`남`)에서 `남` → `남서`(`// room.c:749`).
      - 서수: `문`·`문짝` 방에서 `{exit:'문', exitOrdinal:2}` → `문짝`. 앞의 `XINVIS`·`XNOSEE` 출구는 서수를 밀지 않는다(`// room.c:750-756`).
      - `XINVIS`는 합성 flags에 PDINVI가 있을 때만 지목된다(투명 감지 주문 효과 포함). `XSECRT`는 지목된다.
      - 일치 없음·출발 방 없음 → `'그런 출구는 없습니다.'`(`// command6.c:99-105`).
      - 단계 순서: 출구 없음이 침묵보다 앞(PSILNC 이동자 + 없는 출구 → `exitNotFound`, `// command6.c:99` → `:107`).
      - 라이브 엔트리 없음 → `error{internal}`. 전투상태 없음 + 해석한 출구가 등반 판정 출구 → `error{internal}`, 그 밖의 출구는 진행.
  - [x] T5.2 — Write failing handler tests for response order, fall, and wait
    - 새 `ws/handlers/go.response.test.ts`(< 400):
      - 성공 → `world:room`(도착 방, `projectRoomView`), 라이브 `currentRoom` 갱신 → 도착 `trapPrepare` 해제 → 마킹 1회 순서.
      - 공격 대기: 전투상태 `nextAttackAt = now + 3` → `error{rule_rejected, pleaseWaitMessage(3)}`(`'3초동안 기다리세요.'` 리터럴, `// command6.c:204-210`), `nextAttackAt = now` → 통과.
      - XREPEL 부상 + 대기 거부 → `[world:fell{hurt}, character:stats, error]`. XCLIMB 부상 → `[world:fell, character:stats]`. 낙상 사망 → `world:fell{died}` push 후 사망 통지, 반환 없음.
      - 은신 굴림 실패 → `world:stealthFailed`가 `world:room`·`error`보다 먼저.
      - `go` 문구: 잠긴 출구 `'그 출구는 잠겨 있습니다.'`, XNAKED + XFEMAL에서 `'뭘 가지고는 들어갈 수 없습니다.'`.
      - 관찰자 `world:presence`의 `direction`이 출구 전체 이름(`문짝`)이다.
  - [x] T5.3 — Export move.ts response helpers narrowed to commandId
    - `move.ts`: `buildMoveActor`·`moveResponse`·`notifyFallDeath`를 export하고, `moveResponse` ctx의 `command`를 `commandId: string | undefined`로 좁힌다(`createMoveHandler`는 `command.id`를 넘긴다). `isolateMissingCombatState`·`requiresClimbRoll`은 `move` 전용으로 둔다. 동작 불변, ≤ B + 10.
  - [x] T5.4 — Implement createGoHandler in ws/handlers/go.ts
    - 새 `ws/handlers/go.ts`(< 250). 사전 단계는 스펙 §3.3 1~6. `findExit(출발 방, exit, exitOrdinal ?? 1, flags)`. 이동자는 `buildMoveActor`, 프로필은 `createGoMoveProfile({ now, nextAttackAt: state?.nextAttackAt ?? 0, message: pleaseWaitMessage })`(`ws/castGates.ts`는 import만), `moveThroughExit(deps.tryMoveDeps, moveActor, sourceRoom, exit, profile)`. 사망이면 `notifyFallDeath`, 아니면 `moveResponse(deps, { commandId: command.id, … })`.
    - 머리말에 원본 위치·사전 단계 순서·이식하지 않는 단계(추종자·몬스터 추격·추적·함정·`PDMINV`, D1)를 적는다.
- **허용 목록**: 없음.
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/ws/handlers/go src/ws/handlers/move src/world/tryMove`가 exit 0이다(기존 `move*.test.ts` 무수정 통과).
  - [x] `grep -cE "// (command6|room)\.c:[0-9]" packages/server/src/ws/handlers/go.test.ts packages/server/src/ws/handlers/go.response.test.ts`의 합이 8 이상이다.
  - [x] `move.ts` ≤ B + 10, `go.ts` < 250.
  - [x] `pnpm --filter server exec tsc --noEmit`이 exit 0이다.
  - [x] 공통 지침의 동결 파일·항목 추가만·줄 수·새 파일 400줄·허용 목록 검사를 모두 통과한다.
- **Done**: a53931e1207013b581b9354967ba79e2849d91d2
- **Commit**: `feat(server): 출구 접두·서수로 이동하는 world:go 핸들러를 더한다`
  ```
  인자 없음, 출구 접두·서수 해석(투명 출구는 투명 감지가 있을 때만),
  전투상태 확인을 원본 go 순서로 처리하고, 출구가 정해지면 go 프로필로
  통합 이동 경로를 탄다. 성공·거부·낙상·은신 실패 응답은 방향 이동과 같은
  조립 함수를 쓴다.

  Refs #206
  ```

### [x] Story 6: `world:go` 등록과 실소켓 통합
- **Type**: tdd
- **Goal**: 라우터의 `move` 블록에 `world:go`를 등록하고(deps 신설 없음), 실소켓으로 접두·서수 이동과 관찰자 `world:presence`, 거부 상관 키를 검증한다(G1·G2, D10).
- **Tasks**:
  - [x] T6.1 — Write failing router registration test
    - 새 `ws/router.go.test.ts`(< 100): `move` deps가 있으면 `world:go`가 등록되고, 없으면 `world:go`가 `unknown_type`이다.
  - [x] T6.2 — Register world:go next to world:move in router.ts
    - 병행 토픽 절의 자리에 import 1줄과 `registry.set('world:go', createGoHandler(deps.move))` 1줄(≤ B + 2). `commandRegistryDeps.ts`·`liveWorldWiring.ts`·`plugin.ts`는 바꾸지 않는다.
  - [x] T6.3 — Write the live-world socket integration test for world:go
    - 새 `ws/goLiveWorld.integration.test.ts`(< 300). 접속·진입은 `quitLiveWorld.integration.test.ts`의 `buildApp({ liveWorldDeps })` + `injectWS` 모양, 그래프 구성은 `doorLiveWorld.integration.test.ts` 모양(합성 그래프). 기존 testutil은 import만.
      - 방 A에 출구 `문`(→B)·`문짝`(→C), 이동자 X·관찰자 Y가 A에 있다.
      - X `world:go{exit:'문', exitOrdinal:2}` → X가 `world:room`(C)을 받고, Y가 `world:presence{moved-out, direction:'문짝'}`을 받는다.
      - B로 가는 `문`을 잠근 그래프에서 X `world:go{exit:'문', id:'g1'}` → `error{rule_rejected, message:'그 출구는 잠겨 있습니다.', correlationId:'g1'}`, X의 방이 그대로다.
      - 모든 수신 프레임이 `serverEventSchema`를 통과한다.
- **허용 목록**: 없음.
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/ws/router.go src/ws/goLiveWorld src/ws/router`가 exit 0이다.
  - [x] 이동 회귀: `pnpm --filter server exec vitest run src/ws/moveFallLiveWorld src/ws/doorLiveWorld src/ws/handlers/move`가 exit 0이다.
  - [x] `grep -cE "'world:go'" packages/server/src/ws/router.ts`가 1이다.
  - [x] `router.ts` ≤ B + 2, `plugin.ts` = B.
  - [x] `pnpm --filter server exec tsc --noEmit`이 exit 0이다.
  - [x] 공통 지침의 동결 파일·항목 추가만·줄 수·새 파일 400줄·허용 목록 검사를 모두 통과한다.
- **Done**: 7a4738fc8871932f259fe9d451f42ab84de5a2d0
- **Commit**: `feat(server): world:go 명령을 이동 묶음에 등록한다`
  ```
  이동 의존이 있을 때 world:go를 world:move와 같은 의존으로 등록한다.
  의존 조립과 웹소켓 등록 인자는 바꾸지 않는다. 소켓 경로로 서수 지목
  이동과 관찰자 통지, 거부의 상관 키를 확인한다.

  Refs #206
  ```

### [x] Story 7: 입력란 `가`·`들어가` 해석
- **Type**: tdd
- **Goal**: `HANDLERS`에 `go` 행을 더하고 `interpretMovementCommand`의 `go` 갈래가 첫 인자를 `exit`·`exitOrdinal`로 싣게 하며, 와이어 밖 서수만 "그런 출구는 없습니다."로 로컬 거부한다(G3, D11, 스펙 §3.4).
- **Tasks**:
  - [x] T7.1 — Write failing go interpretation table tests
    - 새 `commandLine/interpretMovementCommand.go.test.ts`(< 300), 스펙 §3.4 표 전 행(`가`·`들어가` 각각 같은 결과):
      - `가`·`들어가` → `{type:'world:go'}`.
      - `문 가` → `{type:'world:go', exit:'문'}`. `문 2 들어가` → `{…, exit:'문', exitOrdinal:2}`. `2 문 가` → `{…, exit:'문'}`(`// command1.c:505-580` 동사 값은 버린다).
      - `문 0 가`·`문 100 가`·`문 -1 가` → 로컬 거부 `'그런 출구는 없습니다.'`(리터럴, `// command6.c:103`). `문 99 가` → `exitOrdinal:99`. `문 1 가` → `exitOrdinal` 생략.
      - `문 열쇠 가` → `{…, exit:'문'}`(둘째 인자 버림). 33자 첫 인자 → 32자로 자른 `exit`.
      - 방향어 정규화 없음: `ㄴ 가` → `exit:'ㄴ'`, `2 가` 형태는 토크나이저 결과 그대로(동사 값) → `{type:'world:go'}`.
      - `MOVEMENT_LOCAL_REJECT.goExitNotFound`가 `'그런 출구는 없습니다.'`이다.
    - 새 `commandLine/interpretCommandLine.go.test.ts`(< 200): `interpretCommandLine` 진입점에서 `승강기 가`·`문 2 들어가`가 위 명령이 되고, `동`·`나가`(move 동사)는 여전히 `world:move`다.
    - `interpretCommandLine.test.ts:87`의 `'사과 가'` 기대값을 `{kind:'command', command:{type:'world:go', exit:'사과'}}`로 바꾼다(허용 목록, 단언 1줄).
  - [x] T7.2 — Write failing fast-check property for go lines without bad_payload
    - 새 `commandLine/interpretCommandLine.go.property.test.ts`(< 200), `numRuns` 2000 이상: 임의 인자 조각(한글·숫자·음수·긴 단어·공백) + `가`/`들어가` 줄의 결과가 던지지 않고, 로컬 거부이거나 `command`이면 `clientCommandSchema.safeParse`가 성공하고 `type === 'world:go'`다(`interpretCommandLine.coreVerbs.property.test.ts` 선례).
  - [x] T7.3 — Implement the go branch and add the HANDLERS row
    - `interpretMovementCommand.ts`: `MovementHandler`에 `'go'`, `MOVEMENT_LOCAL_REJECT`에 `goExitNotFound`, `interpretGo(parsed)`(첫 인자 없으면 `{type:'world:go'}`, `toArgNameForm(first)`가 null이면 로컬 거부, 아니면 `target`→`exit`·`ordinal`→`exitOrdinal`), `switch`에 `case 'go'`. 머리 주석에 `가`·`들어가` 문단 2~3줄을 더한다. < 120.
    - `interpretCommandLine.ts`: `['move', …]` 행 바로 뒤 `['go', (parsed) => interpretMovementCommand('go', parsed)],` 1행(≤ B + 1, 머리 주석·import·말하기 줄 무변경).
- **허용 목록**: `packages/client/src/commandLine/interpretCommandLine.test.ts`(`'사과 가'` 단언 1줄 교체 + passthrough 표의 `['문 가']` 행 1줄 삭제, D11 — 둘 다 `가` passthrough를 단언하던 옛 동작), `packages/client/src/commandLine/interpretCommandLine.property.test.ts`(허용 거부 문구 집합에 `MOVEMENT_LOCAL_REJECT` 추가 — `ITEM_VERBS`의 `가` 줄이 이제 서수 밖 로컬 거부를 낼 수 있다). 구현 중 발견해 보정했다.
- **Completion Criteria**:
  - [x] `pnpm --filter client exec vitest run src/commandLine`가 exit 0이다(기존 `interpretMovementCommand.test.ts`·`interpretCommandLine.move.test.ts`·`interpretCommandLine.coreVerbs.property.test.ts` 무수정 통과).
  - [x] `git diff -U0 "$BASE" -- packages/client/src/commandLine/interpretCommandLine.test.ts | grep -cE '^[-+][^-+]'`가 3이다(1줄 교체 + `['문 가']` 행 삭제).
  - [x] `grep -nE "^\s*\['go', " packages/client/src/commandLine/interpretCommandLine.ts`가 1줄을 출력하고, 그 줄 번호가 `['move', …]` 행 번호 + 1이다.
  - [x] property 테스트가 2000회 이상 돈다 — `grep -nE "numRuns: *[0-9]{4,}" packages/client/src/commandLine/interpretCommandLine.go.property.test.ts`가 exit 0이다.
  - [x] `interpretCommandLine.ts` ≤ B + 1, `interpretMovementCommand.ts` < 120.
  - [x] `pnpm --filter client exec tsc --noEmit`이 exit 0이다.
  - [x] 공통 지침의 동결 파일·항목 추가만·줄 수·새 파일 400줄·허용 목록 검사를 모두 통과한다.
- **Done**: 54fe2fdc537ad2ae1a0f6c8d4842c4315e96e7f1
- **Commit**: `feat(client): 가·들어가 입력을 출구 접두·서수 이동으로 해석한다`
  ```
  <출구> 가·<출구> <서수> 들어가 입력의 첫 인자를 world:go의 출구 이름
  접두와 서수로 보낸다. 인자가 없으면 그대로 보내 서버가 원문으로
  거부하고, 와이어가 받지 못하는 서수만 그런 출구는 없습니다로 로컬에서
  거부한다. 방향어 정규화는 하지 않는다.

  Refs #206
  ```

### [ ] Story 8: 기준 문서
- **Type**: config
- **Goal**: 기준 문서 `movement-rooms.md`에 "가·들어가 (`world:go`)" 절과 배치 표·제약사항·Decisions를 더하고, 관련 문서에는 표 행·버전·한 문장만 고친다(D15, 스펙 §3.6 문서 상한).
- **Tasks**:
  - [ ] T8.1 — Add the go section and decisions to movement-rooms.md
    - "가·들어가 (`world:go`)" 절(`### tryMove 통합 이동 경로` 뒤 또는 `### 눌러` 앞): 사전 단계, `go` 판정 표(출발 측·등반·대기 13b·은신·목적지 측, 문구 원문), `move`와의 차이(무소지·성별 순서, 마침표, `hilevel + 1`, 대기 단계), 프로필 분리(`moveThroughExit`·`MoveProfile`), 출구 해석은 `findExit`(접두·서수·PDINVI), 응답·presence(`named`), 와이어 `world:go`와 `PROTOCOL_VERSION` = BASE_V + 1, 재번호 규칙.
    - 컴포넌트 배치 표 2행(`world/goGates.ts`, `ws/handlers/go.ts`).
    - §제약사항: `:383`의 "원본 `go`·`sneak` 안의 등반 사본은 없다" 줄을 `go`는 통합 경로의 등반 단계를 쓴다는 문장으로 고치고, 원본 차이(서수 0, 20바이트 절단 대신 32자, dangling 1b, 등반 본인 문구 마침표, 추종자·추격·추적·함정·`PDMINV` 미이식)를 더한다.
    - Decisions: 스펙 D1~D16 중 유효한 것과 이 계획의 결정(경비 이름 탐색, 프로필 분리 시점).
    - 문서의 `packages/…` 경로는 실제 파일을 가리킨다.
  - [ ] T8.2 — Update linked reference documents with rows, versions, and links
    - `command-line-verbs.md`(≤ B + 6): 남는 passthrough 표의 `| #350 가·들어가 |` 행을 지우고, 동사 매핑에 `가`·`들어가` → `world:go`(첫 인자 접두·서수, 서수 밖 로컬 거부 "그런 출구는 없습니다.") 행을 더한다. 머리 "클라이언트만 바뀐다"는 이 문서가 다룬 아홉 동사에 대한 문장이라 바꾸지 않는다.
    - `transport-protocol.md`(≤ B + 3): 버전 줄을 BASE_V + 1로, "직전 bump" 줄을 새 bump(`world:go` 명령 하나, 판별 union variant 추가, `movement-rooms.md` 링크)로 더하고 기존 52 → 53 줄은 남긴다(표현만 "그 전 bump"로), 명령 목록에 `{ type: 'world:go', exit?: string, exitOrdinal?: int, id?: string }` 1줄(v<BASE_V+1>).
    - `live-world-foundation.md:60`(≤ B + 1): "flee/sneak/named mode를 와이어에 노출하지 않는다" 뒤에 `world:go`가 별도 명령으로 named 이동을 쓴다는 예외 1문장과 `movement-rooms.md` 링크.
- **허용 목록**: 없음.
- **Completion Criteria**:
  - [ ] `grep -nE "world:go" docs/specs/movement-rooms.md docs/specs/command-line-verbs.md docs/specs/transport-protocol.md docs/specs/live-world-foundation.md`가 네 파일 모두에서 출력이 있다.
  - [ ] `grep -nE "^\| #350 가·들어가" docs/specs/command-line-verbs.md`가 exit 1이고 출력이 없다.
  - [ ] `grep -nE "원본 \`go\`·\`sneak\` 안의 등반 사본은 없다" docs/specs/movement-rooms.md`가 exit 1이고 출력이 없다.
  - [ ] 버전 숫자가 `$((BASE_V + 1))`과 같다 — `grep -nE "PROTOCOL_VERSION = $((BASE_V + 1))|v$((BASE_V + 1))" docs/specs/transport-protocol.md`와 `grep -nE "$((BASE_V + 1))" docs/specs/movement-rooms.md`가 각각 출력이 있다.
  - [ ] `movement-rooms.md`의 `packages/…` 경로마다 `test -e`가 성공한다(점검 결과를 Story 보고서에 적는다).
  - [ ] `movement-rooms.md` ≤ B + 45, `command-line-verbs.md` ≤ B + 6, `transport-protocol.md` ≤ B + 3, `live-world-foundation.md` ≤ B + 1, 모두 800줄 미만(`transport-protocol.md` 제외).
  - [ ] 공통 지침의 동결 파일·새 파일 400줄 검사를 통과한다.
- **Commit**: `docs(specs): 가·들어가 출구 접두 이동을 기준 문서에 반영한다`
  ```
  이동 기준 문서에 가·들어가 판정 표·이동 프로필·공격 대기 단계·원본과의
  차이·결정을 더한다. 입력란 동사 문서는 남는 passthrough 표에서 해당
  행을 지우고 매핑을 더하며, 전송 프로토콜·라이브 월드 문서에는 명령
  한 줄·버전·예외 한 문장만 더한다.

  Refs #206
  Closes #350
  ```

## 스펙과 다르게 판단한 점

1. **`tryMove` 분리를 두 Story로 나눈다.** 스펙 §3.1은 분리와 `go` 프로필·대기 단계를 한 변경으로 적었다. 리팩터 커밋(Story 3)에서는 기존 이동 테스트의 무수정 통과만으로 동작 불변을 증명하고, 대기 단계(13b)와 `go` 프로필은 다음 커밋(Story 4)에서 새 테스트로 고정한다. 리팩터 동치를 직접 확인하는 새 테스트 `tryMove.profile.test.ts`를 더한다(스펙 목록 밖).
2. **대기 단계 입력은 `now`·`nextAttackAt`·문구 함수다.** 스펙 §1.1.3·§3.3은 "남은 초와 문구 함수"라고 적었지만, 경계(`now === nextAttackAt`이면 통과)를 `tryMove.go.test.ts`에서 검증하라는 §3.8에 맞추려고 비교를 world 계층 단계 안에 두고 핸들러는 `state?.nextAttackAt ?? 0`과 `pleaseWaitMessage`만 넘긴다. 문구는 여전히 ws 계층이 만든다.
3. **경비 문구의 몬스터 이름은 `guardGate`가 거부한 뒤 같은 탐색식으로 다시 찾는다.** `moveGates.ts`가 동결이라 차단 몬스터 탐색이 export되지 않는다. 판정은 `guardGate` 하나로 하고, 이름만 같은 식으로 찾은 뒤 property 테스트가 "`go` 문구 = `move` 문구 + `.`"을 단언해 두 탐색이 같은 몬스터를 고름을 고정한다.
4. **`GO_TEXT` 항목은 20개다.** §1.1.2의 1~13·18~24행이 20개 문구이며 레벨 하한·상한은 함수 항목이다. 15번 공격 대기는 리뷰 노트대로 `tryMove.go.test.ts`·핸들러 테스트에서 다룬다.
5. **스키마 테스트는 새 `commands.go.test.ts`에 둔다.** 스펙은 `movementCommands.test.ts` 또는 새 파일을 허용했다. 실제 기존 이동 명령 테스트는 `commands.movement.test.ts`이고, 기존 테스트 파일을 바꾸지 않으려고 새 파일을 쓴다.
6. **입력란 `go` 갈래 표 테스트는 기존 `interpretMovementCommand.test.ts`에 더하지 않고 새 `interpretMovementCommand.go.test.ts`에 둔다.** 기존 테스트 파일 수정은 스펙이 허용한 `interpretCommandLine.test.ts:87` 1건으로 한정한다.
7. **실소켓 통합은 `quitLiveWorld.integration.test.ts`의 `buildApp` + `injectWS` 모양을 따른다.** 스펙이 예로 든 `doorLiveWorld.integration.test.ts`는 라우터 `dispatch` 경로라 소켓을 거치지 않는다. 그래프 구성만 문 통합 테스트 모양을 쓴다.
8. **라우터 등록을 핸들러와 다른 Story로 두고 `router.go.test.ts`를 더한다**(스펙 목록 밖). 등록 Story에서 실소켓 통합으로 관통을 바로 검증한다.
9. **핸들러 테스트를 `go.test.ts`(해석·사전 단계)와 `go.response.test.ts`(응답 순서·낙상·대기)로 나눈다.** 스펙은 `go.test.ts` 하나를 적었으나 새 파일 400줄 미만 상한을 지키려고 관점별로 나눈다.
10. **기존 이동 테스트 동결 검사는 수정·삭제만 본다(`--diff-filter=MDR`).** 새 `tryMove.go.test.ts`·`tryMove.profile.test.ts`가 스펙의 동결 glob `tryMove*.test.ts`에 걸리기 때문이다.
11. **`transport-protocol.md`의 기존 "직전 bump" 줄은 지우지 않고 남긴다**(PR #355의 재번호 선례 — 직전·그 전 bump 줄을 함께 유지). 증분 상한 B + 3 안에서 버전 줄 교체, 새 bump 줄, 명령 줄을 더한다.
