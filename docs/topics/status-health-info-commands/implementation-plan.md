# Implementation Plan: status-health-info-commands

## Overview

입력란 동사 `건강`·`점수`(원본 `health`, `legacy/muhan/src/command4.c:30-108`)와 `정보`(원본 `info`·`info_2`, `command4.c:234-384`)를 옮긴다(이슈 #349, 에픽 #206). 와이어는 기존 `info:query`에 `action:'health'`·`'info'`를, `info:result`에 같은 이름의 결과 variant 둘을 더한다. 서버는 값만 싣고 클라이언트가 원본 printf 형식으로 그린다. 순서는 의존 사슬을 따른다. 표시용 경험치 목표 함수(Story 1) → 명령 variant·결과 스키마·`PROTOCOL_VERSION`(Story 2) → 결과 유니온 등록과 클라이언트 표시(Story 3) → 서버 판정 순수 함수(Story 4) → 건강 핸들러(Story 5) → 정보 핸들러·실소켓 통합(Story 6) → 입력란(Story 7) → 기준 문서(Story 8). 토픽은 PR 하나로 내고 Story 하나가 커밋 하나다. 모든 Story는 커밋 단독으로 `pnpm type-check`·`pnpm lint`·`pnpm test`를 통과한다. 원본 문구는 EUC-KR이므로 구현자는 `iconv -f euc-kr -t utf-8 -c legacy/muhan/src/command4.c | sed -n '<a>,<b>p'`로 대조한다.

### 목표·결정 추적표

| 스펙 항목 | 구현 Story |
|---|---|
| G1 와이어(명령 variant·결과 스키마·번호) | 2(명령·스키마·번호), 3(`info:result` 유니온 등록) |
| G2 서버 투영 | 4(판정 순수 함수), 5(건강), 6(정보) |
| G3 클라이언트(입력란·표시) | 3(표시), 7(입력란) |
| 완료 기준 — 원본 대조 표 테스트 | 3 |
| 완료 기준 — 상태 표지 조합·0값·경계 | 3(표시), 4(판정), 5·6(핸들러) |
| 완료 기준 — 입력란 property(`bad_payload` 없음) | 7 |
| 완료 기준 — 서버 property(`serverEventSchema`) | 5(건강), 6(정보) |
| 완료 기준 — 실소켓 통합 1개 | 6 |
| 완료 기준 — 동결 파일 diff 0 | 모든 Story(F1) |
| D1 `info:query` action 확장 | 2 |
| D2 값은 서버·문구는 클라이언트 | 3, 4 |
| D3 `spells` 정렬 이름 배열 | 2(스키마), 4(`knownSpellNames`), 3(표시) |
| D4 페이지 넘김 없음 | 3 |
| D5 스키마에 없는 값(묘사 `''`·숙련 0·접속시간 줄 없음·임무 0 갈래 고정) | 5·6(서버 값), 3(표시) |
| D6 `description` 필드 | 2, 5 |
| D7 최면 출처 `combatRegistry` | 4(`statusMarkers`), 5(deps) |
| D8 값 출처 단일화 | 5, 6 |
| D9 `neededExpForDisplay` | 1 |
| D10 와이어 번호 `BASE_V + 1` | 2, 8, Prerequisites |
| D11 `HANDLERS` `whois` 뒤 2행 | 7 |
| D12 passthrough 테스트 행 | 7 |
| D13 `HEALTH_MESSAGES` 위치 | 4 |
| D14 병행 토픽 경계 | 모든 Story(F2) |
| D15 기준 문서 | 8 |
| D16 골든 fixture 없음 | 3·4·5·6·7(표·경계·property·통합으로 고정) |

### 사전 결정 (플랜)

- **P1 Story 순서와 타입 검사** — 클라이언트 `describeInfoEvent.ts`의 마지막 줄 `return describeWhois(event)`는 `info:result` 유니온에 action이 늘면 타입 오류가 난다. 그래서 `infoEvents.ts` 유니온 등록은 표시(`describeStatusSheet.ts`)와 같은 Story 3에 둔다. `info:query` 명령 variant 추가(Story 2)는 서버 `createInfoHandler`의 `switch`가 빠진 case를 `undefined`로 흘려도 타입 오류가 없다(`tsconfig.base.json`에 `noImplicitReturns` 없음, 반환 타입이 `HandlerResult | undefined`). Story 2~4 사이에 서버가 새 action에 `undefined`를 돌려주는 중간 상태가 있으나 클라이언트가 보내는 경로(Story 7)가 아직 없다.
- **P2 서버 핸들러 시그니처** — `infoSheetCommand.ts`는 `infoCommand.ts`를 import하지 않는다(순환 방지). `runHealth(deps, live, now, command)`·`runInfoSheet(deps, live, now, command)`로 `runWho` 선례와 같은 모양이다. 라우터 모듈도 import하지 않는다(`HandlerResult`는 `itemHandlerCommon.ts`).
- **P3 조립 함수 분리** — `infoSheetCommand.ts`는 deps에서 값을 모으는 부분(`runHealth`·`runInfoSheet`)과 모은 값으로 결과를 만드는 순수 조립 함수(`buildHealthResult(sources)`·`buildInfoSheetResult(sources)`)를 나눠 export한다. `sources`는 `{ character, flags, charmed, hpMax, mpMax, defense, weight, itemCount }`(정보만 `weight`·`itemCount` 사용)다. 서버 property 테스트(스펙 §3.8)는 조립 함수를 직접 부른다.
- **P4 최면 판정 위치** — `statusMarkers(flags, charmedUntil, now)`가 `charmedUntil !== undefined && charmedUntil !== 0 && charmedUntil >= now`로 판정한다(`charmList.ts` `isPlayerCharmRefused`와 같은 만료 규칙, D7). 핸들러는 `deps.combatRegistry.get(<행위자 characterId>)?.charmedUntil`만 넘긴다.
- **P5 번호를 코드 주석에 쓰지 않는다** — `PROTOCOL_VERSION` 숫자는 `version.ts`의 상수·이력 주석과 두 테스트, 문서에만 둔다. `commands.ts`·`infoSheetEvents.ts`·`infoEvents.ts` 주석에는 `(vNN)`을 쓰지 않는다. 재번호 때 고칠 곳을 Prerequisites 목록으로 한정한다.
- **P6 기준값 B** — B는 브랜치 merge-base의 줄 수다(스펙 §3.6). merge-base는 develop을 병합하기 전까지 바뀌지 않으므로 언제든 다시 계산할 수 있지만, Story 1 시작 때 한 번 계산해 Story 1 보고서와 커밋 본문에 표로 남긴다(Prerequisites의 B 명령).
- **P7 테스트 파일 크기 대비** — `infoCommand.sheet.test.ts`(건강·정보 핸들러, < 400)가 Story 6에서 400줄에 닿으면 정보 쪽 케이스를 새 `packages/server/src/ws/handlers/infoSheetCommand.test.ts`로 옮긴다(동결 glob `infoCommand.*.test.ts`에 걸리지 않는 이름).
- **P8 기존 파일 포맷** — 기존 파일에 prettier를 파일 전체로 돌리지 않는다. 바꾼 줄만 저장소 스타일(작은따옴표·세미콜론 없음·2칸)에 맞춘다. 새 파일은 prettier를 적용해도 된다. PostToolUse 훅이 기존 파일 전체를 포맷하면 바꾸지 않은 줄의 변경을 되돌린다(F2 삭제 0 검사가 잡는다).
- **P9 Story 안에서 다시 고치는 줄** — Story 5가 더한 줄(예: `infoCommand.ts`의 `infoSheetCommand.js` import)을 Story 6이 고치는 것은 BASE 대비로는 여전히 추가 줄이라 F2 삭제 0을 깨지 않는다. 기존(BASE) 줄은 어느 Story도 고치지 않는다(허용 목록 예외만).

## Spec Reference
> Based on: `docs/topics/status-health-info-commands/spec.md` (develop e5e18da3, D1~D16, Open Questions 없음)

## Prerequisites

- **브랜치**: develop e5e18da3(스펙 확정 커밋) 이후에서 토픽 브랜치를 만든다. 이 시점 develop `PROTOCOL_VERSION`은 55이고 exit-prefix-go-command(#350)의 `'문 가'` passthrough 행 삭제가 이미 들어 있어 D12 충돌은 없다.
- **공통 셸 변수** (각 Story 검증 전에 같은 셸에서 정의한다):
  ```bash
  BASE=$(git merge-base HEAD origin/develop)
  BASE_V=$(git show "$BASE:packages/shared/src/protocol/version.ts" | grep -oE 'PROTOCOL_VERSION = [0-9]+' | grep -oE '[0-9]+$')
  echo "$BASE $BASE_V"   # 지금 develop에서 시작하면 BASE_V=55, 목표 56
  ```
- **B 명령** (Story 1 시작 때 실행해 결과 표를 남긴다):
  ```bash
  for f in packages/shared/src/protocol/commands.ts packages/shared/src/protocol/infoEvents.ts packages/shared/src/protocol/version.ts packages/shared/src/progression/expCurve.ts packages/shared/src/index.ts packages/server/src/ws/handlers/infoCommand.ts packages/server/src/ws/infoDeps.ts packages/server/src/ws/handlers/infoCommand.testutil.ts packages/client/src/commandLine/interpretInfoCommand.ts packages/client/src/commandLine/interpretCommandLine.ts packages/client/src/commandLine/interpretCommandLine.test.ts packages/client/src/components/describeInfoEvent.ts docs/specs/info-commands.md docs/specs/command-line-verbs.md docs/specs/transport-protocol.md; do printf '%s %s\n' "$(git show "$BASE:$f" | wc -l | tr -d ' ')" "$f"; done
  ```
  상한(스펙 §3.6): commands.ts B+14, infoEvents.ts B+4, version.ts B+4, expCurve.ts B+18, index.ts B+1, infoCommand.ts B+8, infoDeps.ts B+4, infoCommand.testutil.ts B+1, interpretInfoCommand.ts B+8, interpretCommandLine.ts B+2, interpretCommandLine.test.ts B−1, describeInfoEvent.ts B+5, info-commands.md B+80, command-line-verbs.md B+3, transport-protocol.md B+5. 코드 파일은 모두 800줄 미만, 새 파일은 테스트 포함 400줄 미만(개별 목표는 스펙 §3.6·§3.8). `transport-protocol.md`는 B가 이미 800줄을 넘으므로(develop 08e1e8b1 기준 908) B+5 상한만 지킨다.
- **F1 동결 파일 검사** (모든 Story의 완료 기준에서 쓴다. 종료 코드 0, 출력 없음이 통과):
  ```bash
  git diff --exit-code "$BASE" -- \
    packages/server/src/ws/plugin.ts packages/server/src/ws/router.ts packages/server/src/ws/commandRegistryDeps.ts \
    packages/server/src/ws/liveWorldWiring.ts packages/server/src/ws/liveWorldWiringBundle.ts \
    packages/server/src/ws/handlers/combatHandlerDeps.ts packages/server/src/ws/handlers/infoLook.ts \
    packages/server/src/ws/handlers/infoWhoCommand.ts packages/server/src/info/messages.ts packages/server/src/info/lookMessages.ts \
    packages/server/src/character/flags.ts packages/server/src/combat/buildStatContext.ts \
    packages/server/src/combat/selfBuffModifiers.ts packages/server/src/combat/charmList.ts \
    packages/server/src/items/carryState.ts packages/server/src/magic/mprofic.ts packages/server/src/repo/characterBackfill.ts \
    packages/shared/src/schema/character.ts packages/shared/src/protocol/events.ts packages/shared/src/protocol/index.ts \
    packages/shared/src/naming/characterLabels.ts packages/shared/src/magic/catalog.ts \
    packages/client/src/components/describeEvent.ts packages/client/src/components/EventLog.tsx \
    packages/client/src/components/legacyPad.ts packages/client/src/components/describeWhoEvent.ts \
    packages/client/src/transport/errorLifetime.ts packages/client/src/transport/wsClient.ts \
    packages/client/src/components/combatLogFilter.ts packages/client/src/commandLine/oracleVerbTable.ts \
    packages/client/src/commandLine/tokenizeCommandLine.ts packages/client/src/commandLine/resolveVerb.ts \
    packages/client/src/commandLine/argForms.ts packages/client/src/commandLine/interpretCommandLine.property.test.ts \
    'packages/server/src/ws/handlers/infoCommand.*.test.ts' \
    ':!packages/server/src/ws/handlers/infoCommand.sheet.test.ts' \
    'packages/server/src/ws/handlers/infoLook*.test.ts' \
    packages/server/src/ws/infoLiveWorld.integration.test.ts packages/server/src/ws/infoWhoLiveWorld.integration.test.ts \
    packages/shared/src/protocol/commands.info.test.ts packages/shared/src/protocol/infoEvents.test.ts \
    packages/shared/src/progression/expCurve.test.ts packages/client/src/components/describeInfoEvent.test.ts \
    packages/client/src/commandLine/interpretInfoCommand.test.ts \
    legacy/muhan data/world packages/port
  ```
  `infoCommand.*.test.ts` glob은 이 토픽의 새 파일 `infoCommand.sheet.test.ts`도 잡으므로 `:!` 제외 pathspec으로 뺀다. 모든 glob은 작은따옴표로 감싸 zsh가 펼치지 않고 git이 해석하게 한다.
- **F2 공유 파일 추가 전용 검사** (병행 토픽 item-give-command와의 경계, D14):
  ```bash
  for f in packages/shared/src/protocol/commands.ts packages/shared/src/protocol/infoEvents.ts packages/shared/src/index.ts packages/client/src/commandLine/interpretCommandLine.ts; do printf '%s %s\n' "$(git diff "$BASE" -- "$f" | grep -cE '^-[^-]')" "$f"; done
  ```
  각 파일의 삭제 줄 수가 `0`이다. 예외: `packages/shared/src/protocol/version.ts`는 상수 줄 1줄만 삭제(`git diff "$BASE" -- packages/shared/src/protocol/version.ts | grep -cE '^-[^-]'` 출력 `1`), `interpretCommandLine.test.ts`는 2줄 삭제·1줄 추가(D12).
- **병행 토픽 자리**: item-give-command는 `commands.ts`의 `bankCommandSchema,` 뒤, `HANDLERS`의 `['drop', …]` 뒤, `events.ts`의 `itemConsumedEventSchema,` 뒤, `protocol/index.ts`의 `bankEvents` 블록 뒤를 쓴다. 이 토픽은 `commands.ts` `info:query` 유니온의 `whois` strictObject 바로 뒤, `infoEvents.ts` `whoisResultSchema,` 바로 뒤, `HANDLERS` `['whois', …]` 바로 뒤, `shared/src/index.ts` `expCurve.js` export 줄 바로 뒤만 쓴다. `events.ts`·`protocol/index.ts`는 동결이다.
- **재번호(D10)**: item-give-command(56 예정)가 먼저 develop에 병합되면 이 브랜치는 develop을 병합한 뒤 `PROTOCOL_VERSION`을 병합 직전 develop 값 + 1로 다시 매긴다. 고칠 곳:
  - `packages/shared/src/protocol/version.ts` — 상수, 이력 주석의 이 토픽 문단 번호와 "병합 직전 develop 값(N)" 숫자. 상대 토픽 문단은 보존하고 이 토픽 문단을 그 뒤에 둔다.
  - `packages/shared/src/protocol/version.test.ts` — 테스트 제목의 숫자와 `toBe(N)` 두 곳.
  - `packages/shared/src/protocol/index.test.ts` — `expect(PROTOCOL_VERSION).toBe(N)` 1곳.
  - `docs/specs/transport-protocol.md` — `version.ts` 문단의 `PROTOCOL_VERSION = N`, 직전 bump 문단(앞 토픽 bump는 "그 전 bump"로 밀기), bump 이력 목록의 이 토픽 줄.
  - `docs/specs/info-commands.md` — 와이어 계약 요약·H-D 결정 행의 번호.
  - 재번호 뒤 Story 2·8의 번호 완료 기준을 새 `BASE_V`(develop 병합 뒤 `git merge-base`가 바뀐다)로 다시 대조한다. 상한 B도 새 merge-base로 다시 계산한다.

## Story List

### [x] Story 1: 건강·정보 화면용 경험치 목표 함수를 더한다
- **Type**: tdd
- **Goal**: `expCurve.ts`에 원본 `health`·`info`의 `level < MAXALVL` 비교를 따르는 `neededExpForDisplay(level)`를 더하고 shared 배럴로 노출한다(D9, 스펙 §3.3). 기존 `neededExp`는 바꾸지 않는다.
- **Tasks**:
  - [x] T1.1 — Record baseline line counts B for every capped file
    - Prerequisites의 B 명령 출력 표를 Story 1 보고서에 남기고 커밋 본문에도 적는다.
  - [x] T1.2 — Write failing display exp tests in expCurve.display.test.ts
    - 새 `packages/shared/src/progression/expCurve.display.test.ts`(< 100). 레벨 1·127·128·129·200에서 원본 식 `level < 128 ? needed_exp[level-1] : needed_exp[126] + (level-127)*5000000`(command4.c:80-83·246-249)과 같은지 리터럴로 단언한다(128 → 105,000,000, 129 → 110,000,000).
    - 128에서만 `neededExp`와 다르고(105,000,000 대 190,000,000) 1·127·129·200에서는 같음을 단언한다.
    - level < 1 방어 동작은 `neededExp`와 같게(`needed_exp[0]`) 단언한다.
  - [x] T1.3 — Implement neededExpForDisplay in expCurve.ts
    - `neededExp` 아래에 둔다. 기존 상수 `LINEAR_STEP`·`LINEAR_PIVOT_INDEX`를 재사용한다. JSDoc에 원본 줄(command4.c:80-83·246-249)과 수련(`command7.c:590`, `<=`)과의 차이를 적는다.
    - 파일 머리 주석·기존 함수 줄은 바꾸지 않는다.
  - [x] T1.4 — Export neededExpForDisplay from shared index right after expCurve line
    - `packages/shared/src/index.ts`의 `export { neededExp, expToLevel } from './progression/expCurve.js'` 줄 바로 뒤에 `export { neededExpForDisplay } from './progression/expCurve.js'` 1줄을 더한다. 기존 줄은 바꾸지 않는다.
- **Completion Criteria**:
  - [x] `pnpm --filter shared exec vitest run src/progression` 통과. `expCurve.display.test.ts`에 레벨 128 값 105000000과 `neededExp(128)`과의 차이 단언이 있다
  - [x] 기존 `expCurve.test.ts`가 수정 없이 통과한다(`git diff --exit-code "$BASE" -- packages/shared/src/progression/expCurve.test.ts` 종료 코드 0, `neededExp` 보존)
  - [x] `git diff "$BASE" -- packages/shared/src/progression/expCurve.ts | grep -cE '^-[^-]'` 출력 `0`(기존 줄 보존), 줄 수 B+18 이하
  - [x] `packages/shared/src/index.ts` 줄 수가 B+1이고 F2에서 삭제 0
  - [x] T1.1의 B 표가 Story 1 보고서와 커밋 본문에 있다
  - [x] F1 종료 코드 0
  - [x] `pnpm type-check`·`pnpm lint`·`pnpm test` 통과
- **Done**: 0244127f41525d5f0b5abddfbcf9e2d284cd04c6
- **Commit**: `feat(shared): 건강·정보 화면용 경험치 목표 함수를 더한다`
  ```
  원본 health·info는 레벨 128 미만만 표를 읽어 수련의 목표치와 레벨 128에서
  값이 다르다(105,000,000 대 190,000,000). 기존 neededExp는 그대로 두고
  neededExpForDisplay를 새로 둔다.

  상한 기준값 B(merge-base 줄 수): <B 명령 출력 표>

  Refs #206
  ```

### [x] Story 2: 정보 질의에 건강·정보 action과 결과 스키마를 더한다
- **Type**: tdd
- **Goal**: `info:query`에 strict variant `action:'health'`·`'info'`(`id?`만)를 더하고, 결과 스키마 `healthResultSchema`·`infoSheetResultSchema`·`activeEffectSchema`를 새 `infoSheetEvents.ts`에 두며, `PROTOCOL_VERSION`을 `BASE_V + 1`로 올린다(G1·D1·D6·D10, 스펙 §3.2). 결과의 `info:result` 유니온 등록은 Story 3이 한다(P1).
- **Tasks**:
  - [x] T2.1 — Write failing schema tests in infoSheetEvents.test.ts
    - 새 `packages/shared/src/protocol/infoSheetEvents.test.ts`(< 300).
    - 명령: `clientCommandSchema.safeParse({type:'info:query', action:'health'})`·`{…, id:'q1'}`·`action:'info'` 통과, `target`·`ordinal`·`long` 같은 알 수 없는 키 거부(strict).
    - 결과: 두 스키마 최소형 통과, 음수 `hpCurrent`·`gold`·`expValue` 거부, `stats`·`weaponProficiency`·`realmProficiency` 튜플 길이 틀림 거부, `effects`의 열거 밖 값 거부, `effects` 15개 거부, `spells` 빈 문자열 이름 거부, `spells` 57개 거부, `expLabel` 열거 밖 거부, `alignmentBand` 열거 밖 거부.
    - `activeEffectSchema.options`가 원본 순서(command4.c:355-368) 14개 키 리터럴 배열과 같음을 단언한다.
  - [x] T2.2 — Add health and info strict variants after whois in info:query union
    - `packages/shared/src/protocol/commands.ts` `info:query` 유니온 안 `whois` strictObject 바로 뒤에 두 variant와 주석 1~2줄(원본 `health` command4.c:30, `info` command4.c:234, 인자를 읽지 않아 `id?`만 둔다). 번호 표기 없음(P5).
    - 유니온 머리 주석(:402 부근)은 바꾸지 않는다.
  - [x] T2.3 — Create infoSheetEvents.ts with result schemas and activeEffectSchema
    - 새 `packages/shared/src/protocol/infoSheetEvents.ts`(< 150). 스펙 §3.2 코드 블록 그대로. 머리 주석에 `info:result`의 action 판별 유니온에 `infoEvents.ts`가 등록한다는 것, 상관 키 없음, 문구는 클라이언트가 그린다는 것을 적는다.
    - `HealthResult`·`InfoSheetResult`·`ActiveEffect` 타입을 `z.infer`로 export한다.
  - [x] T2.4 — Bump PROTOCOL_VERSION to BASE_V + 1 with history comment
    - `packages/shared/src/protocol/version.ts`: 상수를 `BASE_V + 1`로, 닫는 ` */` 바로 앞에 이력 문단(빈 줄 + 3줄 안팎: 토픽 이름, `info:query` action `health`·`info`와 `info:result` 결과 둘, "병합 직전 develop 값(BASE_V) + 1, develop이 앞서면 develop + 1로 다시 매긴다(D10)").
    - `version.test.ts`의 제목 숫자와 `toBe` 숫자, `index.test.ts:97`의 `toBe` 숫자를 바꾼다. 다른 줄은 바꾸지 않는다.
- **Completion Criteria**:
  - [x] `pnpm --filter shared exec vitest run src/protocol` 통과. `infoSheetEvents.test.ts`에 명령 strict 거부·결과 거부 케이스와 `activeEffectSchema` 순서 단언이 있다
  - [x] `grep -oE 'PROTOCOL_VERSION = [0-9]+' packages/shared/src/protocol/version.ts`의 숫자가 `$((BASE_V + 1))`과 같다
  - [x] `git diff "$BASE" -- packages/shared/src/protocol/version.test.ts packages/shared/src/protocol/index.test.ts | grep -cE '^-[^-]'` 출력 `3`(version.test.ts 제목·기대값 2줄, index.test.ts 기대값 1줄)
  - [x] 기존 `commands.info.test.ts`·`infoEvents.test.ts`가 수정 없이 통과한다(F1에 포함, 기존 정보 명령 동작 보존)
  - [x] `commands.ts` B+14 이하·`version.ts` B+4 이하, F2에서 `commands.ts` 삭제 0·`version.ts` 삭제 1
  - [x] `grep -nE "z\.literal\('(whois|health|info)'\)|bankCommandSchema," packages/shared/src/protocol/commands.ts`에서 `health`·`info` 줄이 `whois` 줄보다 뒤이고 `bankCommandSchema,` 줄보다 앞이다
  - [x] `infoSheetEvents.ts` 150줄 미만, `infoSheetEvents.test.ts` 300줄 미만
  - [x] F1 종료 코드 0
  - [x] `pnpm type-check`·`pnpm lint`·`pnpm test` 통과
- **Done**: c2e6dd23bf98b09e65deb517899b83dd6094d3de
- **Commit**: `feat(shared): 정보 질의에 건강·정보 action과 결과 스키마를 더한다`
  ```
  info:query 판별 유니온에 인자 없는 health·info variant를 더하고 결과 스키마
  둘(건강·정보)과 현재 주문 효과 열거를 새 infoSheetEvents.ts에 둔다.
  판별 유니온 variant 추가로 구버전이 거부하므로 PROTOCOL_VERSION을
  merge-base develop 값 + 1로 올린다.

  Refs #206
  ```

### [x] Story 3: 건강·정보 결과를 원본 출력 형식으로 그린다
- **Type**: tdd
- **Goal**: 두 결과를 `info:result` 유니온에 등록하고, 클라이언트 `describeStatusSheet.ts`가 원본 printf 형식(스펙 §3.4)으로 한 로그 행을 그린다(G1 등록·G3 표시·D2·D4·D5).
- **Tasks**:
  - [x] T3.1 — Generate oracle expected lines with iconv for health and info
    - `iconv -f euc-kr -t utf-8 -c legacy/muhan/src/command4.c | sed -n '30,108p'`·`sed -n '234,384p'`로 printf 원문(공백·괄호·`%`)을 옮긴다. 고정 입력 하나씩으로 기대 줄 리터럴을 만든다(원문 형식 그대로).
  - [x] T3.2 — Write failing oracle table tests in describeStatusSheet.test.ts
    - 새 `packages/client/src/components/describeStatusSheet.test.ts`(< 400). 행마다 `// command4.c:<줄>` 주석.
    - 건강 4줄(H2·H3·H5-H9, :50-106)과 정보 23줄(I4-I6·I8-I13·I15-I17, §3.4 표 1~23행)을 전체 문자열로 대조한다. 정보 기대 문자열에 접속시간 줄과 `[엔터]` 프롬프트 줄이 없음을 따로 단언한다(D4·D5).
    - `ACTIVE_EFFECT_LABELS` 14개 순서·문구(`은둔감지`·`주문감지` 원문 라벨, command4.c:355-368) 단언.
    - 경계: 표지 0·1·5개(이어진 표지 사이 공백 둘), 초인 `[향상치]`, 0값(hp `0/0`·돈 0·경험치 0·숙련 0 → ` 0%`·110 → `110%`), 16자 넘는 `hp/hpmax`(채움 없이 그대로), 음수 방어력, 성향 세 구간과 good의 끝 공백·`악`/`선` 조합, 주문·효과 빈 배열 `없음.`, 주문 1개(`주문: 회복.`), 범위 밖 직업·종족 코드(`?`, 칭호 빈 문자열).
  - [x] T3.3 — Register health and info results in info:result union
    - `packages/shared/src/protocol/infoEvents.ts`: import 1줄(`./infoSheetEvents.js`), 유니온 `whoisResultSchema,` 바로 뒤에 `healthResultSchema,`·`infoSheetResultSchema,`, 머리 주석에 1줄(건강·정보 결과는 `infoSheetEvents.ts`). 다른 줄은 바꾸지 않는다.
    - `infoSheetEvents.test.ts`에 두 결과 최소형이 `serverEventSchema.safeParse`를 통과하는 케이스를 더한다.
  - [x] T3.4 — Implement describeHealth and describeInfoSheet in describeStatusSheet.ts
    - 새 `packages/client/src/components/describeStatusSheet.ts`(< 250). 줄 배열을 `\n`으로 잇는다. `%-Nd`·ASCII `%-Ns`는 `padEnd`, `%2d`는 `padStart`, 직업 `%-20s`만 `padLegacy(classLabel, 20)`. 줄 끝 채움 공백을 지우지 않는다.
    - 칭호·직업·종족은 `shared/protocol` 배럴의 `levelTitle`·`classLabel`·`raceLabel`. 성향 문구 `alstr` 세 문자열(앞 공백, good 끝 공백 포함, command4.c:251-256), 표지 문구(:52-79), 효과 라벨 표, 임무 고정 문구(:379)를 원본 줄 번호 주석과 함께 상수로 둔다. ANSI 색 없음.
    - 타입은 `Extract<ServerEvent, { type: 'info:result'; action: 'health' }>`·`'info'`로 얻는다(shared 패키지 exports가 deep import를 막는다).
  - [x] T3.5 — Delegate health and info actions in describeInfoEvent before who branch
    - `packages/client/src/components/describeInfoEvent.ts`: import 1줄, `if (event.action === 'who')` 앞에 `health`·`info` 분기 2줄. 머리 주석 1줄 이내. 기존 줄은 바꾸지 않는다.
- **Completion Criteria**:
  - [x] `pnpm --filter client exec vitest run src/components/describeStatusSheet.test.ts` 통과. 건강 4줄·정보 23줄 전체 문자열 대조와 각 행의 `// command4.c:` 주석이 있다(`grep -cE '// command4\.c:[0-9]+' packages/client/src/components/describeStatusSheet.test.ts` 출력 20 이상)
  - [x] T3.2의 경계 케이스(표지 0·1·5개, 초인, 0값, 16자 초과, 음수 방어력, 성향 세 구간, 빈 주문·효과, 주문 1개, 범위 밖 코드)가 각각 `it`/`it.each` 행으로 있고 통과한다
  - [x] `infoSheetEvents.test.ts`에 두 결과의 `serverEventSchema` 통과 케이스가 있고 통과한다
  - [x] 기존 `describeInfoEvent.test.ts`가 수정 없이 통과한다(F1, 기존 정보 결과 표시 보존)
  - [x] `infoEvents.ts` B+4 이하·`describeInfoEvent.ts` B+5 이하, F2에서 `infoEvents.ts` 삭제 0, `git diff "$BASE" -- packages/client/src/components/describeInfoEvent.ts | grep -cE '^-[^-]'` 출력 `0`
  - [x] `describeStatusSheet.ts` 250줄 미만, `describeStatusSheet.test.ts` 400줄 미만
  - [x] F1 종료 코드 0(`describeEvent.ts`·`EventLog.tsx`·`legacyPad.ts` 무변경)
  - [x] `pnpm type-check`·`pnpm lint`·`pnpm test` 통과
- **Done**: e41cacbda782abf1485aeaa327f90412e67e1284
- **Commit**: `feat(client): 건강·정보 결과를 원본 출력 형식으로 그린다`
  ```
  건강·정보 결과를 info:result 판별 유니온에 등록하고 클라이언트가 원본 printf
  형식(공백·괄호·EUC-KR 폭 채움)으로 한 로그 행을 그린다. 정보는 두 화면을
  한 행에 그리고 페이지 넘김 프롬프트와 접속시간 줄은 그리지 않는다.

  Refs #206
  ```

### [x] Story 4: 건강·정보 판정 순수 함수를 더한다
- **Type**: tdd
- **Goal**: 서버 `info/statusSheet.ts`에 경험치 게이지·성향 구간·현재 효과 목록·아는 주문 정렬·상태 표지 판정과 실명 거부 원문을 순수 함수로 둔다(G2·D2·D3·D7·D13).
- **Tasks**:
  - [x] T4.1 — Write failing pure function tests in statusSheet.test.ts
    - 새 `packages/server/src/info/statusSheet.test.ts`(< 300).
    - `alignmentBand` −101→evil, −100→neutral, 100→neutral, 101→good(command4.c:251-256).
    - `healthExpGauge`: 초인(class 10) 경험치 1억 미만 → `{label:'advance', value:0}`, 1억 초과분, 일반 목표 초과 → `{label:'goal', value:0}`, 레벨 128 목표가 105,000,000 기준(command4.c:80-102).
    - `activeEffectsFromFlags`: 14비트 각각 한 개씩, 전부 켰을 때 원본 순서, 효과 아닌 비트(PHIDDN 등)는 무시.
    - `knownSpellNames`: 빈 store → `[]`, 0번·55번, 56번 이상 비트 무시, 56개 전부 — T4.2 리터럴과 대조, 카탈로그 0-55 이름의 모든 글자가 `가`-`힣`임을 단언.
    - `statusMarkers`: PHIDDN·PPOISN·PSILNC·PDISEA 각각, 최면 `charmedUntil` undefined·0·과거·now·미래(P4).
    - `HEALTH_MESSAGES.blind === '당신은 눈이 멀어 있습니다!'`(command4.c:44).
  - [x] T4.2 — Build EUC-KR sorted literal of all 56 spell names with iconv
    - 카탈로그 0-55 `koreanName`을 한 줄씩 뽑아 `iconv -f utf-8 -t euc-kr | LC_ALL=C sort | iconv -f euc-kr -t utf-8`로 정렬한 결과를 테스트 리터럴로 옮긴다. 생성 명령을 테스트 주석에 적는다.
  - [x] T4.3 — Implement statusSheet.ts with HEALTH_MESSAGES and judgment functions
    - 새 `packages/server/src/info/statusSheet.ts`(< 200). `HEALTH_MESSAGES`·`healthExpGauge(class, level, experience)`·`alignmentBand(alignment)`·`activeEffectsFromFlags(flags)`·`knownSpellNames(spells)`·`statusMarkers(flags, charmedUntil, now)`.
    - 효과 비트 표는 `world/hexFlags.ts`의 `PBLESS`…`PSSHLD` 14개를 원본 순서(command4.c:355-368)로 두고 키는 `ActiveEffect` 열거와 같다. 경험치 목표는 shared `neededExpForDisplay`, 초인 판정은 `combat/constants.ts` `CARETAKER`.
    - 정렬은 shared `compareEucKr`를 쓰거나 기본 정렬을 쓰되 T4.1의 56개 대조가 기준이다. `info/messages.ts`는 쓰지 않는다(D13).
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/info/statusSheet.test.ts` 통과. 성향 경계 4값, 초인·일반 게이지, 14비트 순서, 56개 정렬 리터럴 대조, `가`-`힣` 전제, 최면 5경우, `HEALTH_MESSAGES.blind` 원문 단언이 있다
  - [x] `grep -nE 'info/messages|\./messages\.js' packages/server/src/info/statusSheet.ts` 종료 코드 1, 출력 없음
  - [x] `statusSheet.ts` 200줄 미만, `statusSheet.test.ts` 300줄 미만
  - [x] F1 종료 코드 0(`info/messages.ts`·`charmList.ts`·`flags.ts` 무변경)
  - [x] `pnpm type-check`·`pnpm lint`·`pnpm test` 통과
- **Done**: 80f8dd6014fb260d9ce723beadd0ac6661b073e6
- **Commit**: `feat(server): 건강·정보 판정 순수 함수를 더한다`
  ```
  경험치 목표·향상치, 성향 구간, 현재 주문 효과 14개의 원본 순서, 아는 주문의
  EUC-KR 바이트 순 정렬, 상태 표지(최면은 전투상태 만료 시각)를 판정하는
  순수 함수와 실명 거부 원문을 info/statusSheet.ts에 둔다.

  Refs #206
  ```

### [x] Story 5: 건강 명령 핸들러를 연결한다
- **Type**: tdd
- **Goal**: `info:query{action:'health'}`가 실명이면 원문으로 거부하고, 그 밖에는 라이브 캐릭터 값으로 건강 결과 1건을 돌려준다(G2·D5·D6·D7·D8, 스펙 §3.3 건강 단계).
- **Tasks**:
  - [x] T5.1 — Add combatRegistry to InfoHandlerDeps and test harness
    - `packages/server/src/ws/infoDeps.ts`: Pick 목록에 `| 'combatRegistry'` 1줄, `assembleInfoDeps` 반환 객체에 `combatRegistry: castDeps.combatRegistry` 1줄. 시그니처 불변, 머리 주석 1줄(최면 판정용 전투상태, 시전 deps 같은 인스턴스).
    - `infoCommand.testutil.ts`의 `infoDeps` 객체에 `combatRegistry: h.deps.combatRegistry` 1줄.
  - [x] T5.2 — Write failing health handler tests in infoCommand.sheet.test.ts
    - 새 `packages/server/src/ws/handlers/infoCommand.sheet.test.ts`(< 400, `setupInfo` 사용, `../../character/flags.js` 부분 mock 선언 — testutil 머리 주석 규칙).
    - 실명 → `ruleError('당신은 눈이 멀어 있습니다!')`만(다른 이벤트 없음, `correlationId: 'q1'`).
    - 표지: 중독·벙어리·질병·은신은 캐릭터 상태 필드로, 최면은 `combatRegistry`에 등록한 전투상태 `charmedUntil` 0·과거·현재·미래와 전투상태 없음.
    - 잠력격발 중 `hpMax`·`mpMax` +100, 착용 방어구와 `PPROTE`가 든 `defense`(`100 - computeAc`), 초인 `expLabel:'advance'`, `description: ''`.
    - 라이브 해석 실패(`roomless`) → `error{internal}`.
  - [x] T5.3 — Implement runHealth and buildHealthResult in infoSheetCommand.ts
    - 새 `packages/server/src/ws/handlers/infoSheetCommand.ts`(< 220). P2·P3 모양. `composeCharacterFlags` → `PBLIND`면 `ruleRejected(HEALTH_MESSAGES.blind, command.id)` → `resolveEffectiveHpMax/MpMax(character, now)`, `computeAc(buildStatContext(live, flags))`, `statusMarkers`, `healthExpGauge`로 `sources`를 모아 `buildHealthResult`.
    - 마킹·rng·송신 없음(상태 불변).
  - [x] T5.4 — Add health case to createInfoHandler switch
    - `infoCommand.ts`: import 1줄, `switch`에 `case 'health': return runHealth(deps, scope.live, now, command)`, 머리 단계 목록에 1줄. 기존 줄은 바꾸지 않는다.
  - [x] T5.5 — Add server property test for buildHealthResult schema validity
    - 새 `packages/server/src/info/statusSheet.property.test.ts`(< 200). fast-check로 hp·mp(0 이상)·경험치·레벨(1 이상)·직업·성향(−1000..1000)·flags 비트 조합·`charmed`·`defense`를 만들어 `buildHealthResult` 결과가 `serverEventSchema.safeParse`를 통과함을 단언한다. 캐릭터는 `world/characterFixtures.testutil.ts` `makeCharacter`에 덮어쓴다.
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/ws/handlers/infoCommand.sheet.test.ts src/info/statusSheet.property.test.ts` 통과. 실명 거부(다른 이벤트 없음)·표지 5종·최면 5경우·잠력격발 +100·방어력·초인·`description: ''`·`internal` 케이스가 있다
  - [x] 기존 `infoCommand.*.test.ts`·`infoLook*.test.ts`·`infoLiveWorld.integration.test.ts`·`infoWhoLiveWorld.integration.test.ts`가 수정 없이 통과한다(F1, 기존 정보 명령 보존)
  - [x] `infoCommand.ts` B+8 이하·`infoDeps.ts` B+4 이하·`infoCommand.testutil.ts` B+1, 세 파일 각각 `git diff "$BASE" -- <file> | grep -cE '^-[^-]'` 출력 `0`
  - [x] F1 종료 코드 0(`commandRegistryDeps.ts`·`liveWorldWiring*.ts`·`combatHandlerDeps.ts`·`router.ts`·`plugin.ts` 무변경)
  - [x] `grep -nE "from '\.\./router\.js'|from '\./infoCommand\.js'" packages/server/src/ws/handlers/infoSheetCommand.ts` 종료 코드 1, 출력 없음
  - [x] `infoSheetCommand.ts` 220줄 미만, `infoCommand.sheet.test.ts`·`statusSheet.property.test.ts` 각각 400·200줄 미만
  - [x] `pnpm type-check`·`pnpm lint`·`pnpm test` 통과
- **Done**: e0e54f9caa7577d42d65c4376aed6c4dac3ea2e7
- **Commit**: `feat(server): 건강 명령이 자기 상태 값을 돌려준다`
  ```
  info:query health가 실명이면 원문으로 거부하고, 그 밖에는 유효 hp·mp 최대치,
  방어력, 상태 표지(최면은 전투상태), 목표치·향상치, 돈, 빈 묘사를 담은 결과
  1건을 돌려준다. 정보 명령 deps에 시전 deps의 전투상태 레지스트리를 더한다.

  Refs #206
  ```

### [x] Story 6: 정보 명령 핸들러를 연결하고 실소켓으로 확인한다
- **Type**: tdd
- **Goal**: `info:query{action:'info'}`가 실명 검사 없이 정보 결과 1건을 돌려주고, 실소켓 통합 테스트 하나가 두 action과 실명 거부를 확인한다(G2·D3·D5·D8, 스펙 §3.3 정보 단계·§3.8).
- **Tasks**:
  - [x] T6.1 — Write failing info handler tests in infoCommand.sheet.test.ts
    - 같은 파일에 정보 케이스를 더한다(400줄에 닿으면 P7).
    - 실명이어도 결과, 자기 강화 기술 중 유효 능력치(`effectiveStatFromFlags`), 보따리 내용물이 든 `itemCount`(착용 수 + `purchaseInvCount`), `OWTLES` 무게 제외, realm 값의 `realmProficiency`, `weaponProficiency` 다섯 칸 0, `spells` 정렬, `effects` 원본 순서, 초인도 `expRemaining`이 목표치 식, `chaos`·`alignmentBand`.
  - [x] T6.2 — Implement runInfoSheet and buildInfoSheetResult in infoSheetCommand.ts
    - 값 출처는 스펙 §3.3 표: `carryState(live, flags).weightCarried`, 착용 수 + `purchaseInvCount(live.inventory)`, `mprofic(class, realm, 1..4)`, `UNPERSISTED_PROFICIENCY` × 5, `knownSpellNames`, `activeEffectsFromFlags`, `alignmentBand`, `neededExpForDisplay`.
  - [x] T6.3 — Add info case to createInfoHandler switch
    - `infoCommand.ts`: `switch`에 `case 'info': return runInfoSheet(deps, scope.live, now, command)` 1줄, Story 5가 더한 `infoSheetCommand.js` import 줄에 `runInfoSheet`를 더한다(P9 — BASE 대비 추가 줄). BASE 줄 삭제 0 유지.
  - [x] T6.4 — Extend property test to buildInfoSheetResult
    - `statusSheet.property.test.ts`에 임의 경험치·레벨·직업·종족·성향·주문 store(16바이트)·flags·무게·개수에서 `buildInfoSheetResult` 결과가 `serverEventSchema`를 통과하는 property를 더한다.
  - [x] T6.5 — Write real socket integration test for health, info and blind rejection
    - 새 `packages/server/src/ws/infoSheetLiveWorld.integration.test.ts`(< 300, `infoLiveWorld.integration.test.ts` 모양). 주문 둘을 알고 보호 버프(`PPROTE`)가 걸린 캐릭터가 `info:query{action:'health'}` → 이름·hp·`defense`, `{action:'info', id}` → `spells` 정렬·`effects`·`itemCount`, 실명 상태로 `{action:'health', id}` → `error{rule_rejected, '당신은 눈이 멀어 있습니다!', correlationId}`.
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/ws/handlers/infoCommand.sheet.test.ts src/info/statusSheet.property.test.ts src/ws/infoSheetLiveWorld.integration.test.ts` 통과(P7로 옮겼으면 `src/ws/handlers/infoSheetCommand.test.ts`도)
  - [x] T6.1 케이스(실명이어도 결과·유효 능력치·`itemCount`·`OWTLES`·`realmProficiency`·숙련 0·정렬·효과 순서·초인 목표치·성향)가 각각 있다
  - [x] 통합 테스트에 두 action 결과와 실명 거부 `correlationId` 반향 단언이 있다
  - [x] `infoCommand.ts` 누적 B+8 이하, `git diff "$BASE" -- packages/server/src/ws/handlers/infoCommand.ts | grep -cE '^-[^-]'` 출력 `0`
  - [x] `infoSheetCommand.ts` 220줄 미만, 새 테스트 파일 각각 스펙 상한(400·200·300) 미만
  - [x] F1 종료 코드 0(`buildStatContext.ts`·`carryState.ts`·`mprofic.ts`·`selfBuffModifiers.ts` 무변경)
  - [x] `pnpm type-check`·`pnpm lint`·`pnpm test` 통과
- **Done**: 52862ae0772579f6e525f2ca1a1239cb4aee73e3
- **Commit**: `feat(server): 정보 명령이 능력치·숙련·주문 값을 돌려준다`
  ```
  info:query info가 이름·레벨·직업·종족·성향, 유효 능력치, hp·mp, 경험치와
  남은 목표치, 돈, 방어력, 소지 무게·개수, 무기·주술 숙련, 정렬한 아는 주문,
  현재 주문 효과를 결과 1건으로 돌려준다. 실소켓 통합 테스트로 두 action과
  건강의 실명 거부를 확인한다.

  Refs #206
  ```

### [x] Story 7: 입력란 건강·점수·정보를 정보 질의로 보낸다
- **Type**: tdd
- **Goal**: `HANDLERS`에 `health`·`info`를 더해 인자를 모두 버리고 고정 프레임 `{type:'info:query', action}`을 보낸다(G3·D11·D12, 스펙 §3.5).
- **Tasks**:
  - [x] T7.1 — Write failing input tests in interpretInfoCommand.sheet.test.ts
    - 새 `packages/client/src/commandLine/interpretInfoCommand.sheet.test.ts`(< 100). `interpretCommandLine` 기준 표: `건강`·`점수`·`사과 3 건강`·`건`→`health`, `정보`·`아무거나 정보`·`정`→`info`. 모두 `{kind:'command', command:{type:'info:query', action}}`과 `toStrictEqual`.
    - 입력은 SOV다 — 마지막 단어가 동사(`tokenizeCommandLine.ts` `splitVerb`). 스펙 §3.5의 `정보 아무거나`는 동사가 `아무거나`가 되므로 `아무거나 정보`로 쓴다.
  - [x] T7.2 — Replace passthrough rows for 정보 and 건강 in interpretCommandLine.test.ts
    - `['정보'],` 행을 `['*정보'],`로 바꾸고 `['건강'],` 행을 지운다(D12). 다른 줄은 바꾸지 않는다.
  - [x] T7.3 — Add health and info branches to interpretInfoCommand
    - `InfoHandler`에 `'health' | 'info'`, `TARGETED_SPECS`의 `Exclude`에 두 값, `prt_time` 분기 근처에 `health`·`info` 분기 2줄. 머리 주석 1~2줄(원본 두 함수는 인자를 읽지 않는다, command4.c:30·234). 로컬 거부 없음.
  - [x] T7.4 — Add health and info rows right after whois in HANDLERS
    - `interpretCommandLine.ts` `['whois', …]` 행 바로 뒤에 `['health', (parsed) => interpretInfoCommand('health', parsed)]`·`['info', …]` 2행. import·다른 행 무변경.
  - [x] T7.5 — Add property test that sheet verbs always build schema-valid frames
    - 새 `packages/client/src/commandLine/interpretCommandLine.sheet.property.test.ts`(< 80). 임의 인자 조각(공백 없음, `!`로 시작하지 않음) 0~3개 + `건강`/`점수`/`정보`로 끝나는 줄의 결과가 늘 `kind:'command'`이고 `clientCommandSchema.safeParse` 성공이며 고정 프레임과 같다.
- **Completion Criteria**:
  - [x] `pnpm --filter client exec vitest run src/commandLine` 통과. `interpretInfoCommand.sheet.test.ts`에 `사과 3 건강`·`아무거나 정보`·`건`·`정` 행이 있다
  - [x] `git diff "$BASE" -- packages/client/src/commandLine/interpretCommandLine.test.ts | grep -cE '^-[^-]'` 출력 `2`, `grep -cE '^\+[^+]'` 출력 `1`, 줄 수 B−1, `'*정보'` passthrough 행이 통과한다
  - [x] 기존 `interpretInfoCommand.test.ts`·`interpretCommandLine.property.test.ts`가 수정 없이 통과한다(F1, 기존 정보 동사 해석 보존)
  - [x] `interpretCommandLine.ts` B+2, F2 삭제 0, `grep -nE "\['(whois|health|info)'" packages/client/src/commandLine/interpretCommandLine.ts`의 세 줄 번호가 연속이다
  - [x] `interpretInfoCommand.ts` B+8 이하
  - [x] 새 테스트 파일 각각 100·80줄 미만
  - [x] F1 종료 코드 0(`oracleVerbTable.ts`·`resolveVerb.ts`·`tokenizeCommandLine.ts`·`argForms.ts` 무변경)
  - [x] `pnpm type-check`·`pnpm lint`·`pnpm test` 통과
- **Done**: 0fa33d22f39c1a636ed8eb78af7da581b50c1e14
- **Commit**: `feat(client): 입력란 건강·점수·정보를 정보 질의로 보낸다`
  ```
  건강·점수는 info:query health, 정보는 info:query info로 보내고 인자는 모두
  버린다(원본 두 함수가 인자를 읽지 않는다). passthrough 표의 정보 행은 DM
  명령 *정보로 바꾸고 건강 행은 지운다.

  Refs #206
  ```

### [ ] Story 8: 건강·점수·정보 명령을 기준 문서에 반영한다
- **Type**: config
- **Goal**: 기존 `docs/specs/info-commands.md`에 건강·정보 절을 더하고 `command-line-verbs.md`·`transport-protocol.md`에 이관 결과와 와이어 번호를 반영한다(D15·D10).
- **Tasks**:
  - [ ] T8.1 — Add health and info sections to info-commands.md
    - `docs/specs/info-commands.md`에 "건강·점수 (`health`)"·"정보 (`info`)" 절(값 표 §3.3, 줄 형식 표 §3.4, 원본과의 차이 표 §3.7), 모듈 표 4행(`infoSheetEvents.ts`·`info/statusSheet.ts`·`infoSheetCommand.ts`·`describeStatusSheet.ts`), 와이어 계약 요약 4줄(명령 2·결과 2, `BASE_V + 1`), H-D 결정 행(스펙 D1~D16 중 유효한 것), 제목·Scope 줄에 두 명령. 토픽 폴더 경로는 링크하지 않는다(PR 병합 뒤 사라진다).
  - [ ] T8.2 — Update command-line-verbs.md for the #349 handover
    - 남는 passthrough 표의 #349 행(:137)을 지우고, 범위 줄(:7)과 Decisions 행(:158·:169)의 "#349로 떼어"·"`HANDLERS`에 넣지 않는다" 문장에 이관 결과 1문장씩(`HANDLERS` `health`·`info`, 기준은 info-commands.md). 줄 수 B+3 이하.
  - [ ] T8.3 — Update transport-protocol.md contract lines and bump history
    - `info:query` 절에 1줄, `info:result` 절의 action 목록과 1줄, `version.ts` 문단의 번호, 직전 bump 문단(지금 직전인 v55 문단은 "그 전 bump"로), bump 이력 목록 1줄. 줄 수 B+5 이하.
- **Completion Criteria**:
  - [ ] `grep -nE 'neededExpForDisplay|infoSheetEvents|describeStatusSheet' docs/specs/info-commands.md`가 모듈 표·값 표에서 나오고, `grep -nE '^#+ .*(건강|정보 \()' docs/specs/info-commands.md`가 두 절 제목을 찾는다
  - [ ] `grep -nE '^\| #349 ' docs/specs/command-line-verbs.md` 종료 코드 1, 출력 없음(passthrough 표 행 삭제)
  - [ ] `grep -oE 'PROTOCOL_VERSION = [0-9]+' docs/specs/transport-protocol.md`의 숫자가 `$((BASE_V + 1))`과 같고, bump 이력 목록에 `BASE_V→BASE_V+1` 줄이 있다
  - [ ] 줄 수: `info-commands.md` B+80 이하이고 800줄 미만, `command-line-verbs.md` B+3 이하, `transport-protocol.md` B+5 이하(B가 이미 800줄 초과라 상한만 지킨다)
  - [ ] `grep -rnE 'docs/topics/status-health-info-commands' docs/specs` 종료 코드 1, 출력 없음
  - [ ] F1 종료 코드 0, `pnpm test` 통과(문서 변경만)
- **Commit**: `docs(specs): 건강·점수·정보 명령을 기준 문서에 반영한다`
  ```
  info-commands.md에 건강·정보의 값 표·줄 형식·원본과의 차이·결정을 더하고,
  command-line-verbs.md의 남는 passthrough 표에서 #349 행을 지우며,
  transport-protocol.md에 계약 줄과 프로토콜 번호 이력을 더한다.

  Refs #206
  Closes #349
  ```
