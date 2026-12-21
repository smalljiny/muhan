# Implementation Plan: item-burn-appraise

## Overview

이슈 #343의 두 번째 부분 토픽으로, 원본 `burn`(command2.c:1692-1754)을 `태워`·`소각` 명령 `item:incinerate`로, 원본 `info_obj`(command3.c:958-1045)를 `감정` 정보 조회 `info:query{action:'appraise'}`로 옮긴다. 와이어(새 명령 1·이벤트 2·정보 action 1·정보 결과 1)와 `PROTOCOL_VERSION` 상향을 먼저 놓고, 서버 순수 판정 → 핸들러·영속(캐릭터 먼저, 툼스톤 나중) → 감정 서버 → 클라이언트 입력란·표시 → 실소켓 통합 → 기준 문서 순으로 쌓는다. 모든 Story 커밋은 각자 build·type-check·lint·test를 통과하고, 공유 파일에는 스펙 §3.6이 정한 자리에 항목 추가만 하며, 동결 파일 diff는 0이다.

## Spec Reference
> Based on: `docs/topics/item-burn-appraise/spec.md` (develop f3218eca, D1~D18, Open Questions 없음)

## Prerequisites

모든 Story가 공유하는 전제와 검사식이다. 각 Story의 Completion Criteria는 이 절의 변수·명령을 그대로 쓴다.

### P-1. merge-base와 버전 상대 표기

- `MB=$(git merge-base HEAD origin/develop)` — 브랜치 merge-base. 아래 모든 diff 검사는 `"$MB"` 기준이다.
- `BASE_V`는 `git show "$MB:packages/shared/src/protocol/version.ts" | grep -oE 'PROTOCOL_VERSION = [0-9]+' | grep -oE '[0-9]+$'`의 값이다. 이 계획 작성 시점 develop(c34d22c1, 줘 병합)은 57이라 이 토픽은 **BASE_V + 1 = 58**이다.
- 버전 숫자는 `packages/shared/src/protocol/version.ts`(상수·이력 주석), `version.test.ts`·`index.test.ts`(단언), 문서(`transport-protocol.md`·`item-burn-appraise.md`)에만 둔다. 다른 코드 주석·커밋 메시지에는 숫자를 쓰지 않는다.
- **재번호 절차**: 병행 토픽 #344 도둑·탐색(스펙 작성 중)이나 다른 와이어 토픽이 먼저 develop에 병합되면, PR 전에 develop을 병합한 뒤 develop 값 + 1로 다시 매긴다. 고칠 곳은 다음 다섯 곳이다.
  1. `packages/shared/src/protocol/version.ts` — `PROTOCOL_VERSION` 상수와 이력 주석의 이 토픽 항목 번호·"병합 직전 develop 값(N)"
  2. `packages/shared/src/protocol/version.test.ts` — 테스트 제목과 `toBe(N)`
  3. `packages/shared/src/protocol/index.test.ts` — `expect(PROTOCOL_VERSION).toBe(N)`
  4. `docs/specs/transport-protocol.md` — 상단 `PROTOCOL_VERSION = N` 줄, "직전 bump(N-1 → N …)" 줄, 명령 행의 `(vN)`, 하단 bump 이력 `- (N-1)→N:` 행
  5. `docs/specs/item-burn-appraise.md` — 와이어 절의 버전 표기
  - 재번호 뒤에는 이 토픽 항목이 이력 주석·하단 이력의 마지막에 오도록 순서도 맞춘다. 충돌하면 양쪽 항목을 모두 보존한다.

### P-2. 줄 수 기준값 B (Story 1 첫 Task에서 한 번 기록)

- 기록 파일: `docs/_local/topics/item-burn-appraise/line-baseline.txt`(git-ignored). 형식은 한 줄에 `<경로> <B>`.
- 기록 명령(zsh, 명시 나열):
  ```bash
  MB=$(git merge-base HEAD origin/develop)
  mkdir -p docs/_local/topics/item-burn-appraise
  for f in \
    packages/shared/src/protocol/commands.ts \
    packages/shared/src/protocol/events.ts \
    packages/shared/src/protocol/infoEvents.ts \
    packages/shared/src/protocol/index.ts \
    packages/shared/src/protocol/version.ts \
    packages/shared/src/protocol/version.test.ts \
    packages/shared/src/protocol/index.test.ts \
    packages/server/src/items/flags.ts \
    packages/server/src/ws/router.ts \
    packages/server/src/ws/commandRegistryDeps.ts \
    packages/server/src/ws/handlers/infoCommand.ts \
    packages/client/src/commandLine/interpretCommandLine.ts \
    packages/client/src/commandLine/interpretInfoCommand.ts \
    packages/client/src/components/describeInfoEvent.ts \
    packages/client/src/components/describeEvent.ts \
    packages/client/src/transport/errorLifetime.ts \
    packages/client/src/components/combatLogFilter.ts \
    packages/client/src/transport/errorLifetime.test.ts \
    packages/client/src/components/combatLogFilter.test.ts \
    docs/specs/command-line-verbs.md \
    docs/specs/transport-protocol.md \
    docs/specs/save-policy.md \
    docs/specs/info-commands.md
  do printf '%s %s\n' "$f" "$(git show "$MB:$f" | wc -l | tr -d ' ')"; done \
    > docs/_local/topics/item-burn-appraise/line-baseline.txt
  ```
- 상한 표(스펙 §3.6, 시험 파일 두 개는 이 계획이 정한 값):

  | 파일 | 상한 |
  |---|---|
  | `commands.ts` | B + 5 |
  | `events.ts` | B + 4 |
  | `infoEvents.ts` | B + 2 |
  | `index.ts` | B + 12 |
  | `version.ts` | B + 4 |
  | `version.test.ts`·`index.test.ts` | B + 0 (숫자 단언 줄 수정만) |
  | `server/src/items/flags.ts` | B + 2 |
  | `router.ts` | B + 9 |
  | `commandRegistryDeps.ts` | B + 2 |
  | `handlers/infoCommand.ts` | B + 4 |
  | `interpretCommandLine.ts` | B + 3 |
  | `interpretInfoCommand.ts` | B + 6 |
  | `describeInfoEvent.ts` | B + 4 |
  | `describeEvent.ts` | B + 3 |
  | `errorLifetime.ts`·`combatLogFilter.ts` | B + 3 |
  | `errorLifetime.test.ts` | B + 2 |
  | `combatLogFilter.test.ts` | B + 12 |
  | `command-line-verbs.md` | B + 3 |
  | `transport-protocol.md` | B + 4 |
  | `save-policy.md` | B + 1 |
  | `info-commands.md` | B + 4 |

- 모든 소스·테스트 파일은 800줄 미만이다. B가 이미 800 이상인 파일은 B + N 상한만 적용한다.
- 새 파일은 테스트 포함 모두 400줄 미만이고, 스펙 §3.1의 개별 상한(예: `incinerateCommands.ts` < 40, `handlers/incinerate.ts` < 220), 실소켓 통합 < 350, 새 기준 문서 < 300을 따른다.
- 상한 검사: `wc -l < <파일>`이 line-baseline.txt의 B + N 이하.

### P-3. 추가만 검사(삭제 0)

- 공유 파일 각각에 `git diff "$MB" -- <파일> | grep -cE '^-[^-]'`가 `0`을 출력하고 exit 1이다(일치 없음 = 정상 통과).
- **예외(기존 줄 수정을 허용하는 줄)**:
  - `packages/shared/src/protocol/version.ts`: `export const PROTOCOL_VERSION = …` 한 줄 → 삭제 줄 수 정확히 1
  - `packages/shared/src/protocol/version.test.ts`: 테스트 제목·`toBe` 두 줄 → 2
  - `packages/shared/src/protocol/index.test.ts`: `toBe` 한 줄 → 1
  - `packages/client/src/commandLine/interpretInfoCommand.ts`: `InfoHandler` 유니온 줄(`'obj_compare' | 'enemy_status' | …`)과 `type TargetedAction = 'compare' | 'status' | 'look'` 줄 → 2 (스펙 §3.1 허용)
  - `docs/specs/transport-protocol.md`: 상단 `PROTOCOL_VERSION = 57` 줄과 "직전 bump" 줄 → 2
  - `docs/specs/command-line-verbs.md`: 남는 passthrough 표 `| #343 물건 명령 |` 행 → 1 (D16)
- 공유 파일에서 Prettier 전체 적용을 하지 않는다. 포맷은 바꾼 줄에만 적용하고, 위 삭제 검사가 이를 확인한다.

### P-4. 동결 파일 검사

- 명시 경로는 `git diff --exit-code "$MB" -- <경로들>`이 exit 0이다.
- 기존 테스트를 glob으로 지정하는 항목은 이 토픽이 같은 glob에 맞는 새 파일(`infoCommand.appraise.test.ts`)을 만들므로 `--diff-filter=DM`으로 수정·삭제만 검사한다. glob pathspec은 작은따옴표로 감싼다.
- 전체 동결 검사 명령(각 Story의 Completion Criteria가 그대로 쓴다):
  ```bash
  git diff --exit-code "$MB" -- \
    packages/server/src/ws/plugin.ts packages/server/src/ws/liveWorldWiring.ts \
    packages/server/src/ws/liveWorldWiringBundle.ts packages/server/src/ws/itemCommandDeps.ts \
    packages/server/src/ws/observerBroadcast.ts packages/server/src/ws/stealthRelease.ts \
    packages/server/src/ws/hideCooldowns.ts packages/server/src/ws/pickCooldowns.ts \
    packages/server/src/ws/castGates.ts packages/server/src/ws/castWiring.ts packages/server/src/ws/infoDeps.ts \
    packages/server/src/ws/handlers/infoLook.ts packages/server/src/ws/handlers/infoSheetCommand.ts \
    packages/server/src/ws/handlers/infoWhoCommand.ts packages/server/src/ws/handlers/shopTrade.ts \
    packages/server/src/ws/handlers/equipCommon.ts packages/server/src/ws/handlers/drop.ts \
    packages/server/src/info/messages.ts packages/server/src/info/compare.ts \
    packages/server/src/info/lookItem.ts packages/server/src/info/statusSheet.ts \
    packages/server/src/items/drop.ts packages/server/src/items/carriedTargetResolver.ts \
    packages/server/src/items/objectPairing.ts packages/server/src/save/markObjectDeleted.ts \
    packages/server/src/combat/constants.ts packages/server/src/combat/dice.ts \
    packages/shared/src/protocol/equipEvents.ts packages/shared/src/protocol/itemEvents.ts \
    packages/shared/src/protocol/infoSheetEvents.ts packages/shared/src/protocol/payloads.ts \
    packages/shared/src/schema/object.ts \
    packages/client/src/commandLine/oracleVerbTable.ts packages/client/src/commandLine/tokenizeCommandLine.ts \
    packages/client/src/commandLine/resolveVerb.ts packages/client/src/commandLine/argForms.ts \
    packages/client/src/commandLine/interpretItemCommand.ts \
    packages/client/src/commandLine/interpretCommandLine.property.test.ts \
    packages/client/src/commandLine/interpretInfoCommand.test.ts \
    packages/client/src/components/describeItemEvent.ts packages/client/src/components/describeEquipEvent.ts \
    packages/client/src/components/describeLookEvent.ts packages/client/src/components/describeStatusSheet.ts \
    packages/client/src/components/EventLog.tsx \
    packages/server/src/ws/itemCommandMarkOrder.test.ts \
    legacy/muhan data/world packages/port
  git diff --exit-code --diff-filter=DM "$MB" -- \
    'packages/*[gG]ive*' \
    'packages/server/src/ws/handlers/infoCommand.*.test.ts' \
    'packages/server/src/ws/handlers/shop*.test.ts' \
    'packages/server/src/ws/handlers/drop*.test.ts'
  ```
  두 명령 모두 exit 0, 출력 없음.

### P-5. 기존 테스트 파일 수정 허용 목록

수정 가능한 기존 테스트 파일은 아래 넷뿐이고, PR 본문에 파일과 사유를 적는다(#349 선례).

| 파일 | 사유 |
|---|---|
| `packages/shared/src/protocol/version.test.ts` | 버전 숫자 단언 |
| `packages/shared/src/protocol/index.test.ts` | 버전 숫자 단언 |
| `packages/client/src/transport/errorLifetime.test.ts` | 이벤트 타입 전체 표에 `item:incinerated`·`item:incinerateObserved` 행 추가(줘·게시판 선례) |
| `packages/client/src/components/combatLogFilter.test.ts` | 이벤트 타입 전체 표·표본 이벤트 맵에 두 이벤트 행 추가(줘·게시판 선례) |

검사: `git diff --name-only --diff-filter=M "$MB" -- '*.test.ts' '*.test.tsx'`의 출력이 위 넷의 부분집합이다.

### P-6. 커밋 공통

- 모든 Story 커밋 본문 마지막 두 줄은 `Refs #343`·`Refs #206`이다. `Closes`·`Fixes`는 쓰지 않는다.
- 커밋마다 `pnpm build && pnpm type-check && pnpm lint && pnpm test`가 통과한다(클라이언트 `Record<ServerEvent['type'], boolean>` 표는 이벤트를 union에 넣는 Story에서 함께 갱신한다).
- grep 검사는 `grep -E`/`grep -cE`를 쓴다.

## Story List

### [x] Story 1: 태워 와이어 스키마와 프로토콜 버전 상향
- **Type**: tdd
- **Goal**: `item:incinerate` 명령과 `item:incinerated`·`item:incinerateObserved` 이벤트를 새 파일에 정의해 union·배럴에 등록하고, `PROTOCOL_VERSION`을 BASE_V + 1로 올리며, 클라이언트 이벤트 분류 표 두 곳을 같은 커밋에서 갱신한다.
- **Tasks**:
  - [x] T1.1 — Record line baseline B for shared files into line-baseline.txt
    - P-2의 기록 명령을 실행한다. 이후 모든 Story가 이 파일을 쓴다.
  - [x] T1.2 — Write failing wire tests in incinerateWire.test.ts
    - 새 `packages/shared/src/protocol/incinerateWire.test.ts`(< 400, `giveWire.test.ts` 모양): `target` 빈 문자열·33자 거부, 32자 통과, `ordinal` 0·100 거부·1·99 통과, 알 수 없는 키 거부(strict), `clientCommandSchema`·`serverEventSchema` 소속, 두 이벤트의 `itemName` 빈 문자열 거부·`jackpot` boolean 필수, `actor`가 `occupantRefShape` strict.
  - [x] T1.3 — Add itemIncinerateCommandSchema in incinerateCommands.ts
    - 새 `packages/shared/src/protocol/incinerateCommands.ts`(< 40): `z.strictObject({ type: z.literal('item:incinerate'), ...targetOrdinalPayloadSchema.shape, id: z.string().optional() })`. 머리말에 지목 규칙(이름 접두·서수 1..99, 전체·id 지목 없음).
  - [x] T1.4 — Add incinerate event schemas in incinerateEvents.ts
    - 새 `packages/shared/src/protocol/incinerateEvents.ts`(< 70): 스펙 §3.2 그대로. 머리말에 응답 순서(`inventory:removed` → `item:incinerated` → `character:stats`, 관찰자 `item:incinerateObserved`)와 correlationId 없음.
  - [x] T1.5 — Register incinerate schemas in commands.ts, events.ts, index.ts
    - `commands.ts`: `import * as boardCommands from './boardCommands.js'` 바로 뒤 import 1줄, `type: z.literal('item:dropGold')` 블록 `}),` 바로 뒤 주석 1줄 + variant 1줄(+3).
    - `events.ts`: `} from './equipEvents.js'` 바로 뒤 import 1줄, `serverEventSchema` 안 `itemBurnedEventSchema,` 바로 뒤 주석 1줄 + 2줄(+4).
    - `index.ts`: `export { itemUseVerbSchema, type ItemUseVerb } from './inventoryItemView.js'` 바로 뒤에 incinerate export 블록 1개(스키마 3개와 추론 타입).
  - [x] T1.6 — Bump PROTOCOL_VERSION to BASE_V + 1 with history comment
    - `version.ts`: 이력 주석 끝에 이 토픽 항목(명령·이벤트 이름, 판별 union variant 추가로 구버전 거부, 병합 직전 develop 값 + 1, 앞서면 다시 매김 D14)과 상수 줄 수정. `version.test.ts`(제목·단언)·`index.test.ts`(단언) 숫자 수정.
  - [x] T1.7 — Add incinerate rows to errorLifetime and combatLogFilter tables
    - `packages/client/src/transport/errorLifetime.ts`·`packages/client/src/components/combatLogFilter.ts`: `'item:burned'` 행 바로 뒤 주석 1줄 + 2행. 값 — `CLEARS_TRANSIENT_ERROR`: `item:incinerated` true·`item:incinerateObserved` false. `COMBAT_LOG_TYPES`: 둘 다 false.
    - `errorLifetime.test.ts`: 해제 목록에 `item:incinerated`, 비해제 목록에 `item:incinerateObserved` 각 1행. `combatLogFilter.test.ts`: 기대 표 2행과 표본 이벤트 맵 2항목.
- **Completion Criteria**:
  - [x] `docs/_local/topics/item-burn-appraise/line-baseline.txt`가 P-2 목록 23개 파일의 `<경로> <B>` 줄을 가진다(`wc -l` 23).
  - [x] `pnpm --filter shared exec vitest run src/protocol/incinerateWire.test.ts src/protocol/version.test.ts src/protocol/index.test.ts` 통과.
  - [x] `pnpm --filter client exec vitest run src/transport/errorLifetime.test.ts src/components/combatLogFilter.test.ts` 통과.
  - [x] `grep -oE 'PROTOCOL_VERSION = [0-9]+' packages/shared/src/protocol/version.ts`의 숫자가 P-1의 BASE_V + 1이다.
  - [x] P-3 삭제 검사: `commands.ts`·`events.ts`·`index.ts`·`errorLifetime.ts`·`combatLogFilter.ts`·`errorLifetime.test.ts`·`combatLogFilter.test.ts`는 `grep -cE '^-[^-]'`가 0 출력·exit 1, `version.ts` 1, `version.test.ts` 2, `index.test.ts` 1.
  - [x] P-2 상한: 이 Story가 바꾼 파일 모두 B + N 이하, 새 파일 두 개가 각 상한(< 40, < 70) 미만, `incinerateWire.test.ts` < 400.
  - [x] `grep -nE '\b5[0-9]\b' packages/shared/src/protocol/incinerateCommands.ts packages/shared/src/protocol/incinerateEvents.ts` exit 1(새 코드 주석에 버전 숫자 없음).
  - [x] P-4 동결 검사 두 명령 exit 0. P-5 수정 테스트 목록 검사 통과.
  - [x] `pnpm build && pnpm type-check && pnpm lint && pnpm test` 통과.
- **Done**: ed7237a6ad08548066d96eccc617995f1f453461
- **Commit**: `feat(shared): 태워 명령·이벤트 와이어를 더하고 프로토콜 버전을 올린다`
  ```
  item:incinerate 명령과 item:incinerated·item:incinerateObserved 이벤트를
  새 파일에 두고 판별 union에 등록한다. 기존 item:burned(착용 소각)는 그대로 둔다.
  구버전이 새 type을 거부하므로 프로토콜 버전을 merge-base 값 + 1로 올리고,
  오류 해제·전투 로그 분류 표에 두 이벤트 행을 더한다.

  Refs #343
  Refs #206
  ```

### [x] Story 2: 감정 와이어와 감정 결과 표시 문구
- **Type**: tdd
- **Goal**: `info:query` action `appraise`와 `info:result{action:'appraise'}` 스키마를 더하고, 클라이언트가 감정 값을 원본 command3.c 줄 형식으로 그리게 해 결과 union 확장과 표시 분기가 한 커밋에서 type-check를 통과하게 한다.
- **Tasks**:
  - [x] T2.1 — Write failing schema tests in appraiseEvents.test.ts
    - 새 `packages/shared/src/protocol/appraiseEvents.test.ts`(< 400): category `weapon`이 아닌데 weaponClass·dice non-null 거부, `weapon`인데 null 거부, armor는 `armor`일 때만 non-null, traits 중복·역순·7개 거부, 6개 순서대로 통과, `info:query{action:'appraise', target:''}` 통과·`target` 33자 거부·`ordinal` 0 거부, `serverEventSchema` 소속.
  - [x] T2.2 — Add appraiseResultSchema and appraiseTraitSchema in appraiseEvents.ts
    - 새 `packages/shared/src/protocol/appraiseEvents.ts`(< 90): 스펙 §3.2 그대로(`infoSheetEvents.ts` 선례). refine은 category↔weaponClass·dice·armor 일치와 traits 엄격 오름차순.
  - [x] T2.3 — Register appraise in commands, infoEvents, and index exports
    - `commands.ts`: info 유니온 `z.strictObject({ action: z.literal('compare'), ...infoTargetShape }),` 바로 뒤 주석 1줄 + 1줄(누적 +5).
    - `infoEvents.ts`: `import { healthResultSchema, infoSheetResultSchema } from './infoSheetEvents.js'` 바로 뒤 import 1줄, `compareResultSchema,` 바로 뒤 1줄(+2).
    - `index.ts`: Story 1 블록 바로 뒤 appraise export 블록(누적 ≤ +12).
  - [x] T2.4 — Write failing describeAppraise tests for every category and trait
    - 새 `packages/client/src/components/describeAppraise.test.ts`(< 400): 각 기대 문자열 옆 `// command3.c:<줄>`. 무기 도·검·봉·창·궁, 보정 0(괄호 없음)·+2(` (+2)`)·-3(` (+-3)`); 방어구 방어력 5 → `방어력: 05`, 15 → `15`, 0 → `00`, -5 → `-05`; 약·주문서·주문걸린 물건·담는 종류·열쇠·광원·모르겠음; `none` → `종류: `(끝 공백 보존); `사용회수 3`(콜론 없음); 특성 없음 → `특성 : 특성 없음.`, 하나 → `특성 : 선한 사람용.`, 여섯 → 원본 strcat 순서 + 끝 `.`; 줄은 `\n`으로 이은 한 문자열.
  - [x] T2.5 — Implement describeAppraise and branch it in describeInfoEvent
    - 새 `packages/client/src/components/describeAppraise.ts`(< 100): 종류 이름 표·`%2.2d`(절댓값 두 자리 0 채움, 음수 `-` 접두)·특성 라벨 표.
    - `describeInfoEvent.ts`: `import { describeLookEvent } from './describeLookEvent'` 바로 뒤 import 1줄, `if (event.action === 'compare') return describeCompare(event)` 바로 뒤 분기 1줄, 머리 주석 1줄(+3 이하 ≤ B+4). 분기를 빼면 `describeWhois(event)` 폴백의 좁힘이 깨져 type-check가 실패하므로 같은 커밋에 둔다.
- **Completion Criteria**:
  - [x] `pnpm --filter shared exec vitest run src/protocol/appraiseEvents.test.ts` 통과.
  - [x] `pnpm --filter client exec vitest run src/components/describeAppraise.test.ts` 통과, 방어력 `05`·`00`·`-05`와 `종류: `(끝 공백) 단언이 있다.
  - [x] `grep -cE '// command3\.c:[0-9]+' packages/client/src/components/describeAppraise.test.ts`가 7 이상.
  - [x] P-3 삭제 검사: `commands.ts`·`infoEvents.ts`·`index.ts`·`describeInfoEvent.ts`가 각각 0 출력·exit 1.
  - [x] P-2 상한: `commands.ts` B+5, `infoEvents.ts` B+2, `index.ts` B+12, `describeInfoEvent.ts` B+4 이하. 새 파일 `appraiseEvents.ts` < 90, `describeAppraise.ts` < 100, 테스트 각 < 400.
  - [x] P-4 동결 검사 두 명령 exit 0(특히 `infoSheetEvents.ts`·`describeLookEvent.ts`·`describeStatusSheet.ts`·`EventLog.tsx`). P-5 검사 통과.
  - [x] `pnpm build && pnpm type-check && pnpm lint && pnpm test` 통과.
- **Done**: ad80dcee887475b7616435b3be8ceda18fb25bc9
- **Commit**: `feat(shared): 감정 정보 조회 action과 결과 스키마·표시 문구를 더한다`
  ```
  info:query에 action appraise를, info:result에 감정 결과(이름·사용회수·종류·
  무기 종류·주사위·방어력·특성)를 더한다. 문구 조립(종류 이름, 방어력 두 자리
  0 채움, 특성 줄)은 클라이언트가 원본 info_obj 형식으로 한다.

  Refs #343
  Refs #206
  ```

### [x] Story 3: 태워 순수 판정·행운 굴림·보상 가산
- **Type**: tdd
- **Goal**: `ONOBUN` 비트와 `items/incinerate.ts`(`INCINERATE_TEXT`·`judgeIncinerate`·`rollJackpot`·`applyIncinerateReward`)를 원본 command2.c 판정·문구 표 테스트와 소멸 대상 property로 고정한다.
- **Tasks**:
  - [x] T3.1 — Write failing table tests in items/incinerate.test.ts
    - 새 `packages/server/src/items/incinerate.test.ts`(< 400): `INCINERATE_TEXT` 행마다 `// command2.c:<줄>` 주석과 리터럴 기대값, `Object.keys(INCINERATE_TEXT).length` 단언. 원문: "무엇을 태우시려구요?"(:1703), "당신은 그런것을 갖고 있지 않습니다."(:1720), "소각할수 없는 아이템입니다."(:1725), "임무 아이템은 태우지 못합니다."(:1730), "이벤트 아이템은 소각할수 없습니다."(:1734).
    - 판정 순서: ONOBUN + 임무 → ONOBUN, 임무 + 이벤트 → 임무.
    - 문턱: class 10(CARETAKER) 임무·이벤트 거부, 11(SUB_DM)·12(DM) 통과, ONOBUN은 12도 거부.
    - `shotscur` 0·-1인 임무·이벤트 물건 통과, 1 거부. 임무 물건이 든 컨테이너 통과(내용물 검사 없음).
  - [x] T3.2 — Write failing jackpot and reward boundary tests
    - 같은 파일: `rollJackpot(t, rng)` — `t=159, roll=100` 참, `t=158, roll=100` 거짓, `t=8, roll=1` 참, `t=9, roll=1..100` 전부 거짓, `rng`가 `(1, 100)` 인자로 정확히 1회 호출(`// command2.c:1745`).
    - `applyIncinerateReward`: 금화 +4·경험치 +1, 행운 +100004·+11(`// command2.c:1742`·`:1748`), `MAX_SAFE_INTEGER - 3`에서 포화(D8), 입력 객체 불변.
  - [x] T3.3 — Add ONOBUN = 48 after OEVENT in items/flags.ts
    - `export const OEVENT = 46` 바로 뒤 주석 1줄(`// mtype.h:524`) + 상수 1줄(B+2).
  - [x] T3.4 — Implement INCINERATE_TEXT, judgeIncinerate, rollJackpot, applyIncinerateReward
    - 새 `packages/server/src/items/incinerate.ts`(< 150). `judgeIncinerate({object, actorClass})`는 ONOBUN → 임무(`questnum && class < SUB_DM && shotscur > 0`) → 이벤트(`ONEWEV && …`) 순. `SUB_DM`은 `combat/constants.ts`에서 import(동결 파일 수정 없음).
  - [x] T3.5 — Add incineration property test over arbitrary objects and classes
    - 새 `packages/server/src/items/incinerate.property.test.ts`(< 400, `itemArbitraries.testutil.ts` 재사용): 임의 물건·class에서 `judgeIncinerate`가 ONOBUN이면 항상 거부, class ≥ SUB_DM이고 ONOBUN 없으면 항상 통과, 보상 차이가 `{4,1}` 또는 `{100004,11}`(포화 전).
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/items/incinerate.test.ts src/items/incinerate.property.test.ts` 통과.
  - [x] `grep -cE '// command2\.c:[0-9]+' packages/server/src/items/incinerate.test.ts`가 9 이상(§1.1.1 1·4~7·9·10행 원문과 행운·보상).
  - [x] 경계 단언 존재: `grep -cE 'SUB_DM|CARETAKER|MAX_SAFE_INTEGER' packages/server/src/items/incinerate.test.ts`가 3 이상.
  - [x] `flags.ts` P-3 삭제 검사 0 출력·exit 1, B+2 이하. `incinerate.ts` < 150, 테스트 각 < 400.
  - [x] P-4 동결 검사 두 명령 exit 0(`combat/constants.ts`·`items/drop.ts` 포함). P-5 검사 통과.
  - [x] `pnpm build && pnpm type-check && pnpm lint && pnpm test` 통과.
- **Done**: 9bf0db21ec8b22e445ab4e18795aa235feed1375
- **Commit**: `feat(server): 태워 판정·행운 굴림·보상 가산 순수 함수를 더한다`
  ```
  원본 burn의 소각 불가·임무·이벤트 게이트(SUB_DM 문턱, shotscur > 0일 때만)와
  행운 식 (벽시계 + 굴림) % 250 == 9, 금화·경험치 보상(상한 포화)을 순수 함수로
  옮기고, 소각 불가 비트 ONOBUN을 비트 카탈로그에 더한다.

  Refs #343
  Refs #206
  ```

### [x] Story 4: 태워 핸들러·deps 조립·라우터 등록과 영속 순서
- **Type**: tdd
- **Goal**: `createIncinerateHandler`가 스펙 §3.3 단계 0~9 순서로 대기·은신 해제·지목·판정·보상·영속·관찰자 통지·본인 응답을 처리하고, `register → markCharacterDirty → markObjectDeleted` 순서를 테스트로 고정한 뒤 라우터에 등록한다.
- **Tasks**:
  - [x] T4.1 — Write failing handler tests in handlers/incinerate.test.ts
    - 새 `packages/server/src/ws/handlers/incinerate.test.ts`(< 400, `itemHandler.testutil.ts` 재사용):
      - 대기: 성공 직후 같은 틱 "2초동안 기다리세요.", +1틱 "1초만 기다리세요.", +2틱 통과, 거부된 시도(물건 없음·ONOBUN)는 대기를 기록하지 않음(`// command2.c:1707`·`:1751`).
      - 은신: 대기 거부면 은신 유지, 물건 없음이면 은신 해제(대기 검사 뒤·물건 찾기 전, `// command2.c:1714`).
      - 지목: 착용품만 이름이 맞으면 "당신은 그런것을 갖고 있지 않습니다.", OINVIS 물건은 PDINVI 없으면 못 찾음, 서수 2.
      - 응답: `[inventory:removed{ids:[_id]}, item:incinerated{itemName, jackpot}, character:stats]` 순서, 거부는 `error{rule_rejected, 원문, correlationId: id}` 1건.
      - 거부 시 `register`·`markCharacterDirty`·`markObjectDeleted`·`sendToRoom` 0회(은신 해제 헬퍼 호출 제외).
      - 관찰자 `item:incinerateObserved{actor, itemName, jackpot}`가 본인 제외로 전송되고 투명 행위자를 못 보는 관찰자는 건너뜀.
      - 행운: 주입 `rng`·`wallClockSec`로 본인·관찰자 `jackpot: true`, 금화 +100004·경험치 +11. 실패 경로에서 `rng` 0회 호출.
  - [x] T4.2 — Write failing mark-order test in incinerateMarkOrder.test.ts
    - 새 `packages/server/src/ws/handlers/incinerateMarkOrder.test.ts`(< 400, `shopMarkOrder.test.ts` 모양): 호출 순서 `register` → `markCharacterDirty(보상 문서)` → `markObjectDeleted(_id)` 고정, 툼스톤 1회, 컨테이너 내용물은 따로 마킹하지 않음, 앞 명령이 같은 objects 키를 대기시켜도 툼스톤이 꼬리로 간다.
  - [x] T4.3 — Implement assembleIncinerateDeps with fresh cooldown store
    - 새 `packages/server/src/ws/incinerateDeps.ts`(< 90): 시전 deps의 `rng`·`wallClockSec`, 아이템 deps의 `liveRegistry`·`resolveRoom`·`now`·`logger`·`resolveCharacterName`·`resolveActorFlags`·`sendToRoom`·`releaseStealth`·`markCharacterDirty`·`markObjectDeleted`를 참조 그대로 싣고 `cooldowns = createHideCooldowns()`만 새로 만든다(D7, `assembleGiveDeps` 선례).
  - [x] T4.4 — Implement createIncinerateHandler following spec §3.3 steps 0-9
    - 새 `packages/server/src/ws/handlers/incinerate.ts`(< 220). 단계 7은 한 동기 블록. 관찰자 통지는 `observerBroadcast.ts`의 실제 시그니처(`actorObservedFor` 또는 `actorObservedForFlags`)를 쓴다. 함수 50줄 이하로 단계별 헬퍼 분리.
  - [x] T4.5 — Add handler property test for removal and untouched references
    - 새 `packages/server/src/ws/handlers/incinerate.property.test.ts`(< 400, `itemArbitraries.testutil.ts`): 임의 소지품·class·명령에서 성공이면 그 `_id`가 라이브 소지품에서 빠지고 다른 항목은 참조까지 그대로, 툼스톤이 그 `_id`로 정확히 1회, 금화·경험치 차이 `{4,1}` 또는 `{100004,11}`. 거부면 라이브 엔트리가 참조까지 그대로(은신 해제 제외).
  - [x] T4.6 — Register incinerate handler in router and commandRegistryDeps
    - `router.ts`: `import type { ShopHandlerDeps } from './shopDeps.js'` 바로 뒤 import 2줄, `shop?` 필드 바로 뒤 주석 + `incinerate?` 필드, `item:shop` 등록 블록 바로 뒤 `if (deps?.incinerate …)` 블록(합계 B+9 이하).
    - `commandRegistryDeps.ts`: `import { assembleMerchantDeps } from './merchantDeps.js'` 바로 뒤 import 1줄, `merchant: assembleMerchantDeps(…)` 줄 바로 뒤 조립 1줄(B+2).
  - [x] T4.7 — Add router.incinerate and incinerateDeps tests
    - 새 `packages/server/src/ws/router.incinerate.test.ts`(`router.give.test.ts` 모양): `incinerate` 묶음이 있을 때만 `item:incinerate` 등록. 새 `packages/server/src/ws/incinerateDeps.test.ts`: 받은 인스턴스를 참조 그대로(`toBe`) 싣고, 대기 저장소는 조립마다 새 인스턴스.
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/ws/handlers/incinerate.test.ts src/ws/handlers/incinerateMarkOrder.test.ts src/ws/handlers/incinerate.property.test.ts src/ws/router.incinerate.test.ts src/ws/incinerateDeps.test.ts` 통과.
  - [x] 마킹 순서 단언 존재: `grep -cE 'markCharacterDirty|markObjectDeleted' packages/server/src/ws/handlers/incinerateMarkOrder.test.ts`가 2 이상이고 순서를 호출 기록 배열로 단언한다.
  - [x] 대기·은신 경계 단언 존재: `grep -cE '2초동안 기다리세요|1초만 기다리세요' packages/server/src/ws/handlers/incinerate.test.ts`가 2 이상.
  - [x] P-3 삭제 검사: `router.ts`·`commandRegistryDeps.ts` 0 출력·exit 1. 상한 `router.ts` B+9, `commandRegistryDeps.ts` B+2 이하.
  - [x] 새 파일 상한: `incinerateDeps.ts` < 90, `handlers/incinerate.ts` < 220, 테스트 각 < 400.
  - [x] P-4 동결 검사 두 명령 exit 0(특히 `liveWorldWiring.ts`·`itemCommandDeps.ts`·`hideCooldowns.ts`·`stealthRelease.ts`·`observerBroadcast.ts`·`shopTrade.ts`·`markObjectDeleted.ts`·`plugin.ts`·`itemCommandMarkOrder.test.ts`). P-5 검사 통과.
  - [x] `pnpm build && pnpm type-check && pnpm lint && pnpm test` 통과.
- **Done**: 6ca3f230d0eb7d08b81108bee0b305d7499afe94
- **Commit**: `feat(server): 태워 명령 핸들러를 등록하고 소각 결과를 영속한다`
  ```
  2초 대기, 은신 해제, 미착용 소지품 지목, 소각 게이트, 보상 가산 뒤 한 동기
  블록에서 라이브 등록 → 캐릭터 마킹 → 물건 툼스톤 순으로 반영한다. 내용물은
  내장 문서라 툼스톤 한 건으로 함께 지운다. 같은 방 관찰자에게는 투명 행위자를
  못 보는 사람을 빼고 통지한다.

  Refs #343
  Refs #206
  ```

### [x] Story 5: 감정 서버 판정과 정보 조회 위임
- **Type**: tdd
- **Goal**: `info/appraise.ts`(`APPRAISE_MESSAGES`·`isAppraiser`·`judgeAppraise`)와 `runAppraise`를 원본 command3.c 판정 순서(직업 → 빈 인자 → 미착용 소지품)로 구현하고 `infoCommand.ts` switch에 위임한다.
- **Tasks**:
  - [x] T5.1 — Write failing appraise judge tests in info/appraise.test.ts
    - 새 `packages/server/src/info/appraise.test.ts`(< 400): `APPRAISE_MESSAGES` 행마다 `// command3.c:<줄>`과 리터럴("도둑만 물건을 감정할수 있습니다."(:971), "무엇을 감정하실려구요?"(:976), "당신은 그런것을 갖고 있지 않습니다."(:985) — 비교의 "그런 것을"과 다름), `Object.keys` 개수 단언.
    - 직업: 8(THIEF)·9(INVINCIBLE)·12 통과, 0~7 거부.
    - type 0..14 전부의 `category`·`weaponClass`(0..4 → sharp·thrust·blunt·pole·missile, 10·14 → `none`), 방어구만 `armor`, 무기만 `dice`.
    - 특성 6비트 순서 조합(ONOMAG·OGOODO·OEVILO·OENCHA·ONOMAL·ONOFEM). D11 동치 증명: EUC-KR 바이트 `"특성 : "` 7, 가장 짧은 항목 `"남성 금지, "` 11 → 항목이 하나 이상이면 > 11.
  - [x] T5.2 — Implement APPRAISE_MESSAGES, isAppraiser, judgeAppraise
    - 새 `packages/server/src/info/appraise.ts`(< 150). 사용회수는 인스턴스 `shotscur`, 이름은 `template.name`. `THIEF`·`INVINCIBLE`은 `combat/constants.ts`에서 import. `info/messages.ts`·`lookItem.ts`는 수정하지 않는다.
  - [x] T5.3 — Write failing handler tests in infoCommand.appraise.test.ts
    - 새 `packages/server/src/ws/handlers/infoCommand.appraise.test.ts`(< 400, `infoCommand.testutil.ts` 재사용): 도둑 아닌 사람의 빈 target → "도둑만…"(직업 검사가 인자 검사보다 먼저), 도둑의 빈 target → "무엇을 감정하실려구요?", 착용품만 이름이 맞으면 "당신은 그런것을 갖고 있지 않습니다.", 서수 2, 성공 `info:result{action:'appraise'}` 1건이 `appraiseResultSchema` 통과, register·마킹·`sendToRoom` 0회, 은신 유지.
  - [x] T5.4 — Implement runAppraise and delegate from infoCommand switch
    - 새 `packages/server/src/ws/handlers/infoAppraise.ts`(< 80) `runAppraise(scene, command)`.
    - `infoCommand.ts`: `import { runLook } from './infoLook.js'` 바로 뒤 import 1줄, `case 'compare':` 두 줄 바로 뒤 `case 'appraise':` 2줄, 머리말 단계 목록 끝 1줄(B+4).
  - [x] T5.5 — Add real-data test validating every ownable template
    - 새 `packages/server/src/info/appraise.realData.test.ts`(< 400): `data/world/objects.json`의 type 0..14 템플릿 전부가 `judgeAppraise` 결과로 `appraiseResultSchema`를 통과한다.
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/info/appraise.test.ts src/info/appraise.realData.test.ts src/ws/handlers/infoCommand.appraise.test.ts` 통과.
  - [x] `grep -cE '// command3\.c:[0-9]+' packages/server/src/info/appraise.test.ts`가 3 이상.
  - [x] 직업 선검사 단언 존재: `grep -cE '도둑만 물건을 감정할수 있습니다' packages/server/src/ws/handlers/infoCommand.appraise.test.ts`가 1 이상.
  - [x] `infoCommand.ts` P-3 삭제 검사 0 출력·exit 1, B+4 이하. 새 파일 `appraise.ts` < 150, `infoAppraise.ts` < 80, 테스트 각 < 400.
  - [x] 기존 `infoCommand.*.test.ts`는 `--diff-filter=DM` 동결 검사로 diff 0(P-4 두 번째 명령 exit 0). P-4 첫 명령도 exit 0. P-5 검사 통과.
  - [x] `pnpm build && pnpm type-check && pnpm lint && pnpm test` 통과.
- **Done**: e6457d413593fd6b5172d9a60eef76fee227f9e7
- **Commit**: `feat(server): 도둑 감정 판정과 정보 조회 위임을 더한다`
  ```
  원본 info_obj 순서대로 직업(도둑 또는 INVINCIBLE 이상)을 인자보다 먼저 보고,
  미착용 소지품 하나의 이름·사용회수·종류·주사위·방어력·특성 값을 info:result로
  보낸다. 상태를 바꾸지 않는 조회이고 관찰자 통지가 없다.

  Refs #343
  Refs #206
  ```

### [x] Story 6: 입력란 해석(태워·소각·감정)과 태워 표시 문구
- **Type**: tdd
- **Goal**: 입력란 `<물건> [n] 태워|소각`과 `<물건> [n] 감정`을 SOV(마지막 단어가 동사) 규칙으로 와이어 명령 또는 로컬 거부로 바꾸고, 두 태워 이벤트의 문구를 그린다.
- **Tasks**:
  - [x] T6.1 — Write failing interpretIncinerateCommand table and property tests
    - 새 `packages/client/src/commandLine/interpretIncinerateCommand.test.ts`(< 400): §3.4 태워 표 전 행(`태워`·`소각` 인자 0개 → "무엇을 태우시려구요?" `// command2.c:1703`, `사과 0 태워` → "당신은 그런것을 갖고 있지 않습니다." `// command2.c:1720`, `사과 태워` → `{type:'item:incinerate', target:'사과'}`, `사과 2 소각` → `ordinal: 2`), 서수 1 생략, 33자 이상 이름 32자 절단, 둘째 이후 인자 버림, `모두 태워` → `target:'모두'`.
    - 새 `interpretIncinerateCommand.property.test.ts`(< 400): 임의 인자 + `태워` 줄은 `INCINERATE_LOCAL_REJECT` 문구이거나 `clientCommandSchema.safeParse` 성공(`bad_payload` 없음).
  - [x] T6.2 — Implement interpretIncinerateCommand and INCINERATE_LOCAL_REJECT
    - 새 `packages/client/src/commandLine/interpretIncinerateCommand.ts`(< 50): 첫 인자만 `toArgNameForm`으로 접는다.
  - [x] T6.3 — Write failing appraise input tests in interpretInfoCommand.appraise.test.ts
    - 새 `packages/client/src/commandLine/interpretInfoCommand.appraise.test.ts`(< 400): `감정` → `{type:'info:query', action:'appraise', target:''}`(로컬 거부 아님), `칼 0 감정` → "당신은 그런것을 갖고 있지 않습니다."(`// command3.c:985`), `칼 감정`·`칼 2 감정` 정상, `칼 감정`이 감정표현 갈래로 가지 않음, 같은 property(임의 인자 + `감정` 줄은 로컬 거부 문구이거나 `safeParse` 성공).
  - [x] T6.4 — Add info_obj to interpretInfoCommand and two HANDLERS rows
    - `interpretInfoCommand.ts`: 머리 주석 끝 1~2줄, `INFO_LOCAL_REJECT` `compareNotCarried` 뒤 `appraiseNotCarried` 1줄, `InfoHandler` 유니온 줄에 `'info_obj'`, `TargetedAction` 줄에 `'appraise'`(두 줄 수정은 P-3 예외), `TARGETED_SPECS` `obj_compare` 뒤 1줄(B+6).
    - `interpretCommandLine.ts`: `import { interpretItemCommand } from './interpretItemCommand.js'` 바로 뒤 import 1줄, `['equipment', …]` 바로 뒤 `['burn', …]`, `['obj_compare', …]` 바로 뒤 `['info_obj', …]`(B+3).
  - [x] T6.5 — Write failing describeIncinerateEvent tests and implement it
    - 새 `packages/client/src/components/describeIncinerateEvent.test.ts`(< 400): §3.5 표 전 칸(행운 유무 × 본인·관찰자), 원문 옆 `// command2.c:<줄>`. 본인 "당신은 사과을(를) 태웠습니다. 당신은 약간의 상금과 경험을 받았습니다." + 행운 " 신이 당신의 정성이 갸륵해서 경험치와 돈벼락을 내립니다.", 관찰자 "철수님이 사과을(를) 태웠습니다." + 행운 " 신이 철수님에게 경험치와 돈벼락을 내립니다.".
    - 새 `describeIncinerateEvent.ts`(< 60). `describeEvent.ts`: `import { describeEquipEvent } from './describeEquipEvent'` 바로 뒤 import 1줄, `if (equipText !== undefined) return equipText` 바로 뒤 2줄(B+3).
- **Completion Criteria**:
  - [x] `pnpm --filter client exec vitest run src/commandLine/interpretIncinerateCommand.test.ts src/commandLine/interpretIncinerateCommand.property.test.ts src/commandLine/interpretInfoCommand.appraise.test.ts src/components/describeIncinerateEvent.test.ts` 통과.
  - [x] 기존 `pnpm --filter client exec vitest run src/commandLine` 통과(동결 `interpretCommandLine.property.test.ts`·`interpretInfoCommand.test.ts` 포함), `grep -rnE '태워|소각|감정' packages/client/src/commandLine --include='interpretCommandLine*.test.ts'` exit 1(passthrough 단언 없음).
  - [x] P-3 삭제 검사: `interpretCommandLine.ts`·`describeEvent.ts`는 0 출력·exit 1, `interpretInfoCommand.ts`는 2(`InfoHandler`·`TargetedAction` 줄)이고 그 두 삭제 줄이 `git diff "$MB" -- packages/client/src/commandLine/interpretInfoCommand.ts | grep -E '^-[^-]'`에서 `'obj_compare' |`와 `type TargetedAction`만 포함한다.
  - [x] 상한: `interpretCommandLine.ts` B+3, `interpretInfoCommand.ts` B+6, `describeEvent.ts` B+3 이하. 새 파일 `interpretIncinerateCommand.ts` < 50, `describeIncinerateEvent.ts` < 60, 테스트 각 < 400.
  - [x] P-4 동결 검사 두 명령 exit 0(특히 `oracleVerbTable.ts`·`argForms.ts`·`interpretItemCommand.ts`·`describeItemEvent.ts`·`describeEquipEvent.ts`·`EventLog.tsx`). P-5 검사 통과.
  - [x] `pnpm build && pnpm type-check && pnpm lint && pnpm test` 통과.
- **Done**: 2c26dc015c50c7db773e4fec38310a63b18a7496
- **Commit**: `feat(client): 태워·소각·감정 입력란 해석과 소각 문구를 더한다`
  ```
  태워·소각은 인자 없음과 서수 범위 밖만 로컬에서 거부하고, 감정은 직업 검사가
  먼저라 인자 없음도 서버로 보낸다. 첫 인자만 이름으로 접고 나머지는 버린다.
  본인·관찰자 소각 문구는 한 행에 공백으로 잇는다.

  Refs #343
  Refs #206
  ```

### [x] Story 7: 태워·감정 실소켓 통합 테스트
- **Type**: tdd
- **Goal**: 실제 WebSocket·라이브 월드·저장 flush 경로에서 본인·관찰자 이벤트, 대기 거부, 툼스톤·보상 영속, 재접속 소지품, 감정 결과와 직업 거부를 한 파일로 확인한다.
- **Tasks**:
  - [x] T7.1 — Write incinerateLiveWorld integration test with actor and observer
    - 새 `packages/server/src/ws/incinerateLiveWorld.integration.test.ts`(< 350, `getLiveWorld.save.integration.test.ts`·`giveLiveWorld.integration.test.ts` 모양): 같은 방 X(도둑)·Z(관찰자).
    - `item:incinerate{target:'사과'}` → X `inventory:removed`·`item:incinerated`·`character:stats` 순, Z `item:incinerateObserved`.
    - 같은 틱 재시도 → `error{rule_rejected, '2초동안 기다리세요.', correlationId}`.
    - 저장 flush 뒤 objects 문서 없음, 캐릭터 금화 +4·경험치 +1, X 재접속 `inventory:snapshot`에 해당 `_id` 없음.
  - [x] T7.2 — Cover appraise result and non-thief rejection over the socket
    - `info:query{action:'appraise', target:'칼'}` → X `info:result{action:'appraise'}`, Z 전송 0. Z(도둑 아님)의 감정 → "도둑만 물건을 감정할수 있습니다.".
  - [x] T7.3 — Cover jackpot path with mocked combat rng and fake Date
    - `defaultCombatRng` 모듈 mock(`autoFleeLiveWorld.integration.test.ts` 선례)과 `Date`만 가짜로 둔 시각으로 행운 1건: X·Z `jackpot: true`, 저장 뒤 금화 +100004·경험치 +11.
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/ws/incinerateLiveWorld.integration.test.ts` 통과.
  - [x] `wc -l < packages/server/src/ws/incinerateLiveWorld.integration.test.ts` < 350.
  - [x] 이 Story는 테스트 파일 1개만 추가한다: `git diff --name-only HEAD~1 HEAD`(커밋 뒤)가 그 파일 하나(계획 진행 표시 경로 제외).
  - [x] P-4 동결 검사 두 명령 exit 0. P-5 검사 통과.
  - [x] `pnpm build && pnpm type-check && pnpm lint && pnpm test` 통과.
- **Done**: f8340e2a4ee15ad3fbccae4d1ffd3dd52f83999c
- **Commit**: `test(server): 태워·감정 실소켓 통합 테스트를 더한다`
  ```
  본인·관찰자 이벤트 순서, 같은 틱 대기 거부, 저장 뒤 물건 문서 삭제와 보상,
  재접속 소지품, 감정 결과와 도둑 아닌 사람의 거부, 행운 경로를 실제 소켓으로
  확인한다.

  Refs #343
  Refs #206
  ```

### [ ] Story 8: 기준 문서 신설과 관련 문서 연결
- **Type**: config
- **Goal**: 새 기준 문서 `docs/specs/item-burn-appraise.md`를 만들고 `info-commands.md`·`transport-protocol.md`·`command-line-verbs.md`·`save-policy.md`에 스펙 D16이 정한 행만 더하거나 고친다.
- **Tasks**:
  - [ ] T8.1 — Write docs/specs/item-burn-appraise.md reference document
    - < 300줄. 절: 개요, 원본 판정 표(burn·info_obj, 줄 번호), 서버 흐름(§3.3 두 표), 마킹 순서(D6), 와이어(명령·이벤트·감정 action·결과, 버전 BASE_V + 1), 입력란 해석, 표시 문구, 원본과의 알려진 차이(§3.7), 범위 밖, 유효한 결정(D1~D18 중 구현에 남는 것).
  - [ ] T8.2 — Add four appraise lines with links to info-commands.md
    - 추가만 4줄: 개요 절에 감정 링크 1줄, 모듈 표에 `info/appraise.ts`(또는 `ws/handlers/infoAppraise.ts`) 행 1줄, 와이어 계약 요약에 `info:query { action: 'appraise', … }` 1줄, `info:result { action: 'appraise', … }` 1줄. 상세는 `item-burn-appraise.md` 링크로 넘긴다.
  - [ ] T8.3 — Update transport-protocol.md top summary and bottom bump history
    - 상단: `PROTOCOL_VERSION = 57` 줄을 BASE_V + 1로, "직전 bump" 줄을 이 토픽 내용(`item:incinerate`·두 이벤트·`info:query` appraise·`info:result` 감정, 기준 문서 링크)으로 고친다(수정 2줄).
    - 명령 목록 `item:give` 행 바로 뒤 `item:incinerate` 행 1줄 추가, 하단 bump 이력 `- 56→57:` 행 바로 뒤 `- 57→58:` 행 1줄 추가(B+4 이하).
  - [ ] T8.4 — Update command-line-verbs.md mapping rows and #343 passthrough row
    - `give` 매핑 행 바로 뒤 `burn`(태워·소각)·`info_obj`(감정) 매핑 2행, 남는 passthrough 표 `| #343 물건 명령 |` 행에서 `burn`·`info_obj`를 빼고 `trade`만 남긴다(B+3 이하, 수정 1줄).
  - [ ] T8.5 — Add incinerate mark-order row to save-policy.md
    - 마킹 순서 표 `| 상점 팔아 |` 행 바로 뒤 `| 태워·소각(#343) | markCharacterDirty(보상) → markObjectDeleted(물건, 내장 내용물 포함 1건) |` 1행(B+1).
- **Completion Criteria**:
  - [ ] `test -f docs/specs/item-burn-appraise.md` 성공, `wc -l < docs/specs/item-burn-appraise.md` < 300.
  - [ ] `grep -cE 'item-burn-appraise\.md' docs/specs/info-commands.md docs/specs/transport-protocol.md docs/specs/command-line-verbs.md`의 각 파일 수가 1 이상.
  - [ ] `grep -nE 'PROTOCOL_VERSION = [0-9]+' docs/specs/transport-protocol.md`의 숫자가 BASE_V + 1이고 `packages/shared/src/protocol/version.ts`와 같다. `grep -cE '^  - [0-9]+→[0-9]+:.*incinerate' docs/specs/transport-protocol.md`가 1.
  - [ ] `grep -nE '^\| #343 물건 명령' docs/specs/command-line-verbs.md` 행에 `trade`만 있고 `grep -nE '^\| #343 물건 명령.*(burn|info_obj)' docs/specs/command-line-verbs.md` exit 1.
  - [ ] P-3 삭제 검사: `info-commands.md`·`save-policy.md` 0 출력·exit 1, `transport-protocol.md` 2, `command-line-verbs.md` 1. 상한 `command-line-verbs.md` B+3, `transport-protocol.md` B+4, `save-policy.md` B+1, `info-commands.md` B+4 이하.
  - [ ] `docs/specs/items-equipment.md`·`docs/specs/economy.md`·`docs/specs/item-give.md` diff 0: `git diff --exit-code "$MB" -- docs/specs/items-equipment.md docs/specs/economy.md docs/specs/item-give.md` exit 0.
  - [ ] P-4 동결 검사 두 명령 exit 0. P-5 검사 통과.
  - [ ] `pnpm build && pnpm type-check && pnpm lint && pnpm test` 통과(문서만 바뀌어도 전체 게이트 확인).
- **Commit**: `docs(specs): 태워·소각·감정 기준 문서를 더하고 관련 문서를 잇는다`
  ```
  판정 표·서버 흐름·마킹 순서·와이어·알려진 차이·결정을 담은 기준 문서를
  새로 두고, 정보 명령·전송 프로토콜·입력란 동사·저장 정책 문서에 감정 행,
  버전 이력, 동사 매핑, 소각 마킹 순서를 더한다.

  Refs #343
  Refs #206
  ```
