# Implementation Plan: vote-booth-ballot

## Overview

원본 `투표`(`vote`·`vote_cmnd`, `legacy/muhan/src/command11.c:184-388`)와 그 선행 조건인 누적 접속 시간 필드를 이식한다. 캐릭터 선택 필드 `playedSeconds`와 나이 순수 함수를 shared에 두고 특수 물약 주안과·노안과(pdice 1·3)를 연결한 뒤(Story 1), 접속 중 벽시계 초를 20초마다 라이브 캐릭터에 더하는 원장·처리기·월드 슬롯과 세션 종료 정산을 붙인다(Story 2). 이어서 와이어 명령 2·이벤트 2와 PROTOCOL 71(Story 3), 안건·투표 MongoDB 저장소와 안건 텍스트 해석기(Story 4), 저장소의 첫 운영 CLI `ops:vote`(Story 5), 서버 판정·흐름·등록과 실소켓 통합(Story 6), 입력란·composer `vote` 갈래·표시(Story 7)를 차례로 더한다. 앞 Story만 병합된 상태에서도 빌드·테스트가 초록이다(와이어만 있고 핸들러가 없으면 `unknown_type`, 핸들러만 있고 입력란이 없으면 `투표`는 passthrough). 기준 문서(`docs/specs/vote-ballot.md`·`play-time-age.md` 신설과 §3.12의 다른 문서 갱신)는 이 계획의 Story가 아니다. 단, §3.6이 와이어 bump와 함께 고칠 곳으로 지정한 `docs/specs/transport-protocol.md`의 값·bump 행은 Story 3에서 고친다.

## Spec Reference

> Based on: `docs/topics/vote-booth-ballot/spec.md` (develop 0a45e5c8에 확정 커밋, 이 계획에서 수정하지 않는다)
> Decisions: `docs/topics/vote-booth-ballot/spec-decisions.md`

### 스펙 리뷰 노트 정리 — 누적 처리기 조립 이름

스펙 §3.1 표는 `createPlayTimeHandler`·`assembleAndBindPlayTime`을, §3.2.4는 `bundle.bindPlayTime?.(() => playTime.tick())`을 적었다. 동작은 같고 이 계획은 **§3.2.4 형태 하나로 정한다**.

- `ws/playTimeWiring.ts`는 `PLAY_TIME_ACCRUAL_INTERVAL_SEC`·`PLAY_TIME_STEP_MAX_SEC`·`PlayTimeLedger`·`createPlayTimeLedger`만 내보낸다. `createPlayTimeHandler`·`assembleAndBindPlayTime`은 만들지 않는다(쓰는 곳이 하나뿐인 감싸기라 knip 미사용 export가 된다).
- 처리기 타입 `PlayTimeHandler = (tickSec: number) => void`는 `world/playTimeBinding.ts`에 둔다(`UpDmgExpiryHandler`가 `upDmgExpiryBinding.ts`에 있는 선례). `liveWorldWiringBundle.ts`가 이 타입을 world 레이어에서 import하므로 묶음 ↔ 와이어링 순환 import가 생기지 않는다.
- `liveWorldWiring.ts`는 `const playTime = createPlayTimeLedger({...})`를 수명 어댑터 생성 앞에서 1회 만들고, 어댑터에 `settlePlayTime: playTime.settle`, `assembleAndBindHealthPulse(...)` 뒤에 `bundle.bindPlayTime?.(() => playTime.tick())`를 둔다. 원장은 처리기와 어댑터가 같은 인스턴스를 쓴다.

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트(토픽 worktree)에서 zsh로 실행한다. 도구에 넘기는 glob 인자는 모두 작은따옴표로 감싼다. 로컬 기록은 `docs/_local/topics/vote-booth-ballot/`(git-ignored)에 둔다.

### P-0 기준점과 도우미

```bash
git fetch origin
MB=$(git merge-base origin/develop HEAD)
L=docs/_local/topics/vote-booth-ballot
mkdir -p "$L"
# 추가 줄만 뽑는다(파일 머리 '+++' 제외). 경로 인자를 받는다.
added() { git diff -U0 "$MB" -- "$@" | grep -E '^\+[^+]' ; }
```

- 새 파일은 만들자마자 `git add -N <path>`로 의도 추가해 `git diff "$MB"`·`git diff --numstat "$MB"`·`added`에 잡히게 한다.
- `git diff "$MB"`는 작업 트리와 비교하므로 Story 커밋 전에 돌린다. 커밋 뒤에도 같은 결과다(작업 트리가 깨끗하면 HEAD와 같다).

### P-L 줄 수 상한

- 첫 Story 시작 전에 아래 표의 기존 파일마다 `MB` 시점 줄 수 B를 잰다: `git show "$MB:<path>" | wc -l` → `$L/line-baseline.txt`(한 줄에 `<path> <B>`). 아래 B는 계획 작성 시점(develop 0a45e5c8, 코드는 0b717d9f와 같음) 값이다. 잰 값이 다르면 잰 값을 쓴다.
- 각 Story 커밋 전 `wc -l <path>`가 B + N(그 Story까지 누적) 이하인지 확인한다. N은 스펙 §3.9 표 값을 쓰고, "조정" 행만 이 계획 값(사유 병기)을 쓴다.
- 모든 새 파일(테스트 포함)은 400줄 미만, 모든 기존 파일은 800줄 미만을 유지한다. 새 파일 상한은 스펙 §3.1 표의 값을 따른다.

| 파일 | B | N | Story | 비고 |
|---|---|---|---|---|
| `packages/shared/src/schema/character.ts` | 227 | +5 | 1 | |
| `packages/shared/src/index.ts` | 144 | +3 | 1 | |
| `packages/server/src/world/markCharacterDirty.test.ts` | **625** | +1 | 1 | **조정**(B). 스펙 표는 690이지만 실측 625줄이다(`EXPECTED_KEYS` 574-622는 스펙과 같다) |
| `packages/server/src/ws/handlers/itemUseSpecialPotion.ts` | 214 | +≤16 | 1 | **조정**(스펙 +≤8). 스펙 §3.8의 `return commitCharacter(…)` 한 줄은 100자를 넘어 prettier(printWidth 100)가 `case`마다 5~6줄로 나눈다(+12), shared import 2줄(+2), 머리 표 두 행·`default` 주석은 바꾸기(±0) |
| `packages/server/src/ws/handlers/itemUseDrink.special.test.ts` | 303 | +≤40 | 1 | 순증가 기준(63-75 교체, 91 변경) |
| `packages/server/src/world/registerWorldSlots.ts` | 37 | +4 | 2 | 머리 주석은 기존 줄을 고치지 않고 1줄 더한다 |
| `packages/server/src/world/registerWorldSlots.test.ts` | 60 | +≤6 | 2 | |
| `packages/server/src/ws/liveSessionLifecycleAdapter.ts` | 148 | +≤12 | 2 | |
| `packages/server/src/ws/liveWorldWiring.ts` | 583 | +≤16 | 2·6 | **조정**(스펙 +≤14). 원장 생성 객체가 prettier로 8줄(주석 1 + 7)이라 Story 2가 +12(import 1, 원장 8, 어댑터 dep 1, 바인딩 주석 1 + 호출 1), Story 6이 +3(출력 타입 JSDoc·필드 2, 반환 1) → 598 |
| `packages/server/src/ws/liveWorldWiringBundle.ts` | 186 | +≤12 | 2·6 | **조정**(스펙 +≤10). Story 2: import 1 + `bindPlayTime?` JSDoc·필드 ≤4 + `wallNowMs?` JSDoc·필드 ≤3, Story 6: import 1 + `voteStore?` 2 |
| `packages/server/src/index.ts` | 313 | +≤14 | 2·6 | **조정**(스펙 +≤12). Story 2: import 1 + 바인딩 생성(주석 2 + 1) + `bindPlayTime`(주석 1 + 1) + 슬롯 1, Story 6: import 1 + 생성 1 + `init` 1 + `voteStore` 1~2. 커버리지 제외 파일 |
| `packages/server/src/ws/mongoSocketHarness.testutil.ts` | 291 | +≤12 | 2·6 | **조정**(스펙 +≤6). 누적 seam(Story 2)과 투표 저장소(Story 6) 두 선택 인자를 각각 더한다 |
| `packages/shared/src/protocol/commands.ts` | 773 | +4 | 3 | 800 미만 |
| `packages/shared/src/protocol/events.ts` | 783 | +4 | 3 | 800 미만 |
| `packages/shared/src/protocol/index.ts` | 442 | +≤12 | 3 | |
| `packages/shared/src/protocol/version.ts` | 102 | +3 | 3 | 값 줄 ±0, 이력 단락(빈 주석 줄 1 + 3) |
| `packages/shared/src/protocol/version.test.ts` | 13 | ±0 | 3 | |
| `packages/shared/src/protocol/index.test.ts` | 129 | ±0 | 3 | |
| `packages/client/src/components/combatLogFilter.ts` | 206 | +3 | 3 | |
| `packages/client/src/transport/errorLifetime.ts` | 289 | +3 | 3 | |
| `packages/client/src/components/combatLogFilter.test.ts` | 685 | +≤10 | 3 | **조정**(스펙 +≤6). `vote:composing` 픽스처가 prettier로 6~7줄이다 |
| `packages/client/src/components/streamChannel.test.ts` | 335 | +2 | 3 | |
| `packages/client/src/transport/errorLifetime.test.ts` | 251 | +2 | 3 | |
| `docs/specs/transport-protocol.md` | (실측) | +2 | 3 | **조정**(스펙 +1). 새 직전 bump 행 1 + 하단 변경 이력 `70→71` 줄 1(68→69·69→70 선례) |
| `packages/server/package.json` | 34 | +1 | 5 | |
| `packages/server/vitest.config.ts` | 37 | +1 | 5 | |
| `knip.json` | 34 | ±0 | 5 | 기존 `entry` 배열 한 줄에 항목을 더한다 |
| `packages/server/src/world/roomFlags.ts` | 90 | +3 | 6 | |
| `packages/server/src/ws/commandRegistryDeps.ts` | 148 | +3 | 6 | |
| `packages/server/src/ws/router.ts` | 573 | +≤10 | 6 | |
| `packages/client/src/commandLine/interpretCommandLine.ts` | 178 | +2 | 7 | |
| `packages/client/src/commandLine/composer.ts` | 122 | +≤10 | 7 | |
| `packages/client/src/commandLine/composer.test.ts` | 329 | ±0 | 7 | |
| `packages/client/src/components/describeEvent.ts` | 745 | +3 | 7 | 800 미만 |
| `packages/client/src/components/EventLog.tsx` | 104 | +1 | 7 | |

### P-A 추가 전용

- 각 Story 커밋 전 `git diff --numstat "$MB"`의 삭제 열(둘째 열)이 아래 표의 파일을 빼고 모두 `0`이다. 표의 파일은 삭제 수가 기대값(누적) 이하이고, 삭제된 줄이 "바뀌는 줄" 범위 안에 있다(`git diff -U0 "$MB" -- <path>`의 hunk 머리 `@@ -a,b`로 확인).
- 바꾼 줄만 prettier 형식으로 맞춘다. 파일 전체 포맷(`prettier --write <파일>`)은 하지 않는다 — 무관한 줄의 삭제가 이 검사에 잡힌다.

| 파일 | 기대 삭제 | Story | 바뀌는 줄 (계획 작성 시점 줄 번호, MB에서 다시 확인) |
|---|---|---|---|
| `packages/server/src/ws/handlers/itemUseSpecialPotion.ts` | 3 | 1 | 27행·29행(머리 표 pdice 1·3 행의 "효과 없음" 열), 104행(`default` 주석 "pdice 1·3(나이)은 효과 없이…" → "pdice 6은 데이터에 없다"). `case 1`·`case 3`은 `switch`(92) 안에 **삽입**한다(1은 `case 2`(93) 앞, 3은 `case 2` 블록(95) 뒤) |
| `packages/server/src/ws/handlers/itemUseDrink.special.test.ts` | 14 | 1 | 63-75행 `it.each([1, 3])` "효과 없이 소비·통지만 한다" 13줄(감소·증가·경계 단언으로 교체), 91행 기대 이벤트 열(pdice 1이 이제 `character:stats`를 먼저 낸다 — 스펙에 없던 연쇄 수정) |
| `packages/server/src/ws/liveSessionLifecycleAdapter.ts` | 1 | 2 | 129행 `const character: Character =` → `const vitals: Character =`. 130행은 그대로 두고 뒤에 `(1.5)` 주석과 `const character = deps.settlePlayTime?.(ctx.characterId, vitals) ?? vitals`를 삽입한다. 136·139행은 손대지 않는다 |
| `packages/server/src/world/registerWorldSlots.test.ts` | ≤2 | 2 | 57행 `expect(registered).toEqual([...])` 한 줄(끝에 `src.playTime`), 28행 테스트 이름(끝에 `→ playTime`, 선택) |
| `packages/shared/src/protocol/version.ts` | 1 | 3 | 102행 값 |
| `packages/shared/src/protocol/version.test.ts` | 2 | 3 | 5행 테스트 이름, 6행 단언 |
| `packages/shared/src/protocol/index.test.ts` | 1 | 3 | 97행 단언 |
| `docs/specs/transport-protocol.md` | 2 | 3 | 31행 `PROTOCOL_VERSION = 70` 값, 33행 `- 직전 bump(69 → 70 …`의 맨 앞 단어 |
| `packages/server/package.json` | 1 | 5 | 12행 `"test": "vitest run --coverage"`(끝 쉼표 추가) |
| `knip.json` | 1 | 5 | 10행 `packages/server` `"entry": ["src/index.ts"],` |
| `packages/client/src/commandLine/composer.ts` | 2 | 7 | 39행 `ComposerState` 합집합, 60행 `ComposerStartType` |
| `packages/client/src/commandLine/composer.test.ts` | 2 | 7 | 286·287행 정확 일치 키 목록 |

### P-F 동결

각 Story 커밋 전 아래 경로마다 `git diff --exit-code "$MB" -- <path>`가 exit 0이다. 첫 Story 시작 전 경로마다 `git ls-tree "$MB" -- <path>`가 한 줄을 내는지 확인하고, 비면 `MISSING <path>`를 `$L/freeze-check.txt`에 기록해 보고한 뒤 멈춘다(계획 작성 시점에 모두 develop 작업 트리에 있음을 확인했다).

- `packages/server/src/ws/fsm/sessionFsm.ts`, `packages/server/src/ws/plugin.ts`
- `packages/server/src/world/liveCharacterEntry.ts`(hydrate), `packages/server/src/world/worldClock.ts`
- `packages/server/src/world/markCharacterDirty.ts`(`snapshotCharacter` 포함 — 정수 스칼라라 복사 목록을 바꾸지 않는다)
- `packages/server/src/ws/healthPulseWiring.ts`, `packages/server/src/ws/tickHandlerWiring.ts`
- `packages/server/src/world/door.ts`(`hasFlag` import만), `packages/server/src/combat/constants.ts`(`INVINCIBLE` import만)
- `packages/server/src/config/env.ts`(`EnvSchema` import만), `packages/server/src/db/connection.ts`(`connectMongo` import만)
- `packages/server/src/ws/infoDeps.ts`(`systemWallClockMs` import만), `packages/server/src/bank/bankLane.ts`(`createBankLane` 재사용만 — 계획 추가)
- `packages/server/src/info/whoList.ts`, `packages/server/src/ws/handlers/infoCommand.ts`, `packages/client/src/components/describeStatusSheet.ts`(info 계열, D1)
- `packages/server/src/ws/reconnectRevert.testutil.ts`(`SNAPSHOT_KEYS` — P-T 근거로 바꾸지 않는다), `packages/server/src/ws/handlers/itemUseSpecialPotion.realData.test.ts`(계획 추가 — 실데이터 단언은 새 파일에 둔다)
- `packages/client/src/commandLine/oracleVerbTable.ts`(`투표` 행이 이미 있다), `packages/client/src/commandLine/useComposer.ts`, `packages/client/src/App.tsx`, `packages/client/src/components/streamChannel.ts`(희소 표 기본값 `'game'`)
- `docs/topics/vote-booth-ballot/spec.md`, `docs/topics/vote-booth-ballot/spec-decisions.md`
- `docs/specs/` 아래 `transport-protocol.md`를 뺀 모든 파일(기준 문서 갱신은 이 계획 밖): `git diff --name-only "$MB" -- docs/specs | grep -v '^docs/specs/transport-protocol.md$'` 출력 0줄(exit 1)

### P-G 공유 파일 삽입 자리

스펙 §3.9 줄 번호를 develop 0a45e5c8에서 다시 읽어 확인했다(`markCharacterDirty.test.ts`의 B만 달랐다). 첫 Story 시작 전 `MB`에서 각 앵커 줄을 `git show "$MB:<path>" | sed -n '<n>p'`로 다시 확인하고, 앵커 내용이 다르면 같은 내용의 줄을 찾아 그 뒤에 넣는다(줄 번호가 아니라 앵커 내용이 기준이다). 앵커 내용 자체가 없으면 P-X로 멈춘다.

| 파일 | 앵커(줄 번호: 내용) | 이 토픽 삽입 |
|---|---|---|
| `packages/shared/src/schema/character.ts` | 4: `import { storedDescriptionSchema, …`, 224: `lastSeenAtMs: z.int().min(0).optional(),` | 4 뒤 `PLAYED_SECONDS_MAX` import, 224 뒤 주석 2 + 필드 1 |
| `packages/shared/src/index.ts` | 105: `export { invinciblePrestige, … } from './progression/prestige.js'` | 뒤에 빈 줄·주석·`playTime.js` 재노출 |
| `packages/shared/src/protocol/commands.ts` | 33: `import { fingerLookupCommandSchema }…`, 583: `fingerLookupCommandSchema,` | 각 뒤 |
| `packages/shared/src/protocol/events.ts` | 64: `import * as fingerEvents…`, 655: `fingerEvents.fingerResultEventSchema,` | 각 뒤 |
| `packages/shared/src/protocol/index.ts` | 293: `export { fingerResultEventSchema, …} from './fingerEvents.js'` | 뒤 |
| `packages/shared/src/protocol/version.ts` | 99-100: 70 이력 단락, 102: 값 | 100 뒤 빈 주석 줄 + 71 단락, 102 값 |
| `packages/server/src/world/roomFlags.ts` | 78: `export const RPMEXT = 32`, 80: `RFORGE` 주석 | 78 뒤(빈 줄 + JSDoc + 상수) |
| `packages/server/src/world/registerWorldSlots.ts` | 12: `readonly healthPulse: WorldTickSlot`, 30: 머리 주석 끝, 36: `clock.register(sources.healthPulse)` | 각 뒤 |
| `packages/server/src/ws/liveSessionLifecycleAdapter.ts` | 111: `readonly combatRegistry: …`, 115-116: 팩토리 JSDoc, 129-130: 되쓰기 | 111 뒤 JSDoc + `settlePlayTime?`, 116 뒤 정산 한 줄 설명, 129 변경 + 130 뒤 삽입 |
| `packages/server/src/ws/handlers/itemUseSpecialPotion.ts` | 1-9: shared import, 27·29: 표, 92-105: `switch` | P-A 표 |
| `packages/server/src/world/markCharacterDirty.test.ts` | 603: `'noTells',` | 뒤에 `'playedSeconds',`(정렬 순서 `noTells` < `playedSeconds` < `race`) |
| `packages/server/src/ws/liveWorldWiringBundle.ts` | 16: `FingerStore` import, 104: `readonly fingerStore?: FingerStore`, 185: `readonly bindRoomChanged?: …` | 16 뒤 import, 104 뒤 `voteStore?`(Story 6), 185 뒤 `bindPlayTime?`·`wallNowMs?`(Story 2) |
| `packages/server/src/ws/liveWorldWiring.ts` | 47: `import { systemWallClockMs }…`, 157: `fingerStore` 출력 필드, 381-388: 수명 어댑터, 528-536: `assembleAndBindHealthPulse`, 554: `fingerStore: bundle.fingerStore,` | 47 뒤 import, 380 뒤(381 주석 앞) 원장, 387 뒤 `settlePlayTime`, 536 뒤 바인딩, 157·554 뒤 `voteStore`(Story 6) |
| `packages/server/src/ws/commandRegistryDeps.ts` | 14: `assembleFingerDeps` import, 55: `\| 'fingerStore'`, 122: `finger: …` | 각 뒤 |
| `packages/server/src/ws/router.ts` | 62 부근 finger import, 198: `readonly finger?: …`, 381-383: finger 등록 블록 | 각 뒤 |
| `packages/server/src/index.ts` | 18: `createFingerStore` import, 33: `createUpDmgExpiryBinding` import, 69: `memos` 생성, 72: `memos.init()`, 132: `roomChangedBinding` 생성, 195: `bindRoomChanged`, 201: `fingerStore`, 251: 슬롯 `healthPulse` | 33·132·195·251 뒤(Story 2), 18·69·72·201 뒤(Story 6) |
| `packages/server/src/ws/mongoSocketHarness.testutil.ts` | 13: `FingerStore` import, 125: `finger?` 인자, 163: `fingerStore` spread | 각 뒤 |
| `server/package.json` | 12: `"test": …` | 뒤에 `"ops:vote": …` |
| `server/vitest.config.ts` | 23: `'src/index.ts',` | 뒤에 `'src/ops/voteAgendaMain.ts',` |
| `knip.json` | 10: `"entry": ["src/index.ts"],` | `["src/index.ts", "src/ops/*Main.ts"]` |
| `packages/client/src/commandLine/interpretCommandLine.ts` | 23: `interpretHelpCommand` import, 92: `['welcome', …]` | 각 뒤 |
| `packages/client/src/commandLine/composer.ts` | 14: 머리 주석 끝, 32: import 블록 끝, 37: 타입 재노출 끝, 39·60: 합집합, 69·81: 표 끝 행 | 각 뒤(39·60은 변경) |
| `packages/client/src/components/describeEvent.ts` | 168: `describeFingerEvent` import, 278-279: `fingerText` 위임 | 각 뒤 |
| `packages/client/src/components/EventLog.tsx` | 55: `'finger:result',` | 뒤 |
| `packages/client/src/components/combatLogFilter.ts` | 171: `'finger:result': false,` | 뒤(주석 1 + 2) |
| `packages/client/src/transport/errorLifetime.ts` | 99: `'finger:result': true,` | 뒤(주석 1 + 2) |
| `packages/client/src/components/combatLogFilter.test.ts` | 136: `'finger:result': false,`, 604-611: `finger:result` 픽스처 | 각 뒤 |
| `packages/client/src/components/streamChannel.test.ts` | 60: `'finger:result': 'game',` | 뒤 |
| `packages/client/src/transport/errorLifetime.test.ts` | 65: `'finger:result',` | 뒤 |
| `docs/specs/transport-protocol.md` | 31: 값, 33: 직전 bump 행, 896: `  - 69→70: …` | 31 값, 33 위 새 행 + 33 첫 단어, 896 뒤 `70→71` |

병행 토픽 `monster-keyword-talk`·`follow-group-commands`와 겹치는 자리(스펙 §3.10)는 이 토픽이 `finger` 항목 **뒤**를 쓴다. develop 병합 때 같은 자리에서 충돌하면 P-D대로 양쪽 줄을 모두 남긴다.

### P-N 금지 패턴 (추가 줄 한정)

각 Story 커밋 전 실행한다. 모두 "출력 0, exit 1"이 기대값이다.

```bash
added 'packages' | grep -E 'console\.(log|debug|info|warn|error)'
added 'packages' | grep -E ':\s*any\b|as any\b|<any>'
added 'packages/server/src' ':(exclude)*.test.ts' ':(exclude)*.testutil.ts' | grep -E 'Date\.now\(\)'
added 'packages/server/src' ':(exclude)*.test.ts' ':(exclude)*.testutil.ts' | grep -E 'process\.exit\('
added 'packages/server/src/vote' 'packages/server/src/ws/handlers/vote.ts' 'packages/server/src/ws/voteDeps.ts' | grep -E 'markCharacterDirty|markDirty|saveNow|deleteOne|deleteMany'
added 'packages' | grep -E '투표시간이 아닙니다|당신은 투표할수 없습니다'
```

- 셋째 줄: 벽시계는 묶음 `wallNowMs`(기본 `systemWallClockMs`) 한 출처만 쓴다(스펙 §3.2.4).
- 넷째 줄: 운영 진입점은 `process.exitCode`만 쓴다(스펙 §3.4).
- 다섯째 줄: D21(투표는 캐릭터 dirty 없음)·D15(`y` 뒤 기존 투표 삭제 없음 — 삭제는 저장소 `replaceAgenda`·`removeAgenda`만).
- 여섯째 줄: D22(원본 주석 블록 문구 비이식).

### P-T 기존 테스트 가드 전수 조사와 수정 허용 목록

#### 조사 명령 (계획 작성 시 실행, 각 Story 시작 전 다시 실행해 결과가 아래와 같은지 확인)

```bash
grep -rnE 'EXPECTED_KEYS|SNAPSHOT_KEYS|characterSchema\.shape|Object\.keys\(characterSchema|keyof Character\b' packages --include='*.ts'
grep -rnE "'noTells'|'lastSeenTick'|lastSeenAtMs" packages --include='*.ts'
grep -rn "'finger:result'" packages --include='*.ts' --include='*.tsx'
grep -rn "'forge:composing'" packages/client/src
grep -rnE 'registerWorldSlots|bindHealthPulse|createHealthPulseBinding' packages/server/src --include='*.ts'
grep -rnE 'toBe\(70\)' packages --include='*.ts'
grep -rnE '주안과|노안과|drinkSpecial\((1|3)\b' packages --include='*.ts'
grep -rnE '투표|'"'"'vote'"'" packages --include='*.ts' --include='*.tsx'
```

#### 결과 — 정확 일치 키 목록·전수 표 가드

| 가드 | 위치 | 판정 | 조치 |
|---|---|---|---|
| 캐릭터 스키마 키 인벤토리 `EXPECTED_KEYS` | `world/markCharacterDirty.test.ts:574-622`(620: `Object.keys(characterSchema.shape).sort()`) | 필드를 더하면 반드시 깨진다 | Story 1: 603 `'noTells'` 뒤 `'playedSeconds'` 1줄 |
| 실 스냅샷 키 집합 `SNAPSHOT_KEYS` | `ws/reconnectRevert.testutil.ts:123-142`, 소비 `reconnectRevert.regression.test.ts:185·199·372` | 하니스 묶음 리터럴(testutil 390-421)에 `bindPlayTime`·`wallNowMs`가 없다 → 처리기가 바인딩되지 않아 원장 기준점이 생기지 않고 `settle`이 같은 문서를 돌려준다 → 스냅샷에 키가 생기지 않는다 | 바꾸지 않는다(P-F). Story 2 완료 기준에서 `reconnectRevert.regression.test.ts`·`reconnectRevert.settleFailure.regression.test.ts`를 단독 실행해 확인. 깨지면 P-X |
| 슬롯 이름·인스턴스 순서 | `world/registerWorldSlots.test.ts:29-35`(이름 목록), `:57`(인스턴스 목록), `sources()` 12-19 | `WorldSlotSources`에 필수 필드를 더하면 픽스처·목록이 깨진다 | Story 2 |
| composer 시작 표·갈래 표 키 | `client/.../composer.test.ts:286-287` | 행을 더하면 깨진다 | Story 7 |
| 이벤트 전수 표(Record) | `client/.../combatLogFilter.ts:171`·`errorLifetime.ts:99`(타입 강제), `combatLogFilter.test.ts:136`(EXPECTED)·`:604-611`(FIXTURES), `streamChannel.test.ts:60`, `transport/errorLifetime.test.ts:65` | 이벤트 variant를 더하면 type-check·테스트가 깨진다 | Story 3 |
| PROTOCOL 번호 단언 | `packages/shared/src/protocol/version.test.ts:5-6`, `index.test.ts:97` (다른 `toBe(70)`은 무관한 값) | bump로 깨진다 | Story 3 |
| 주안과·노안과 효과 없음 | `ws/handlers/itemUseDrink.special.test.ts:63-75`(`it.each([1,3])`), `:89-91`(pdice 1 은신 케이스의 기대 이벤트 열) | 효과가 생기면 둘 다 깨진다(91행은 스펙이 짚지 않은 연쇄) | Story 1 |
| `'vote'` 참조 | `client/.../oracleVerbTable.ts:185`(동결), `packages/shared/src/protocol/helpDocs.test.ts:77`(원본 명령 번호 표 `['vote', 79]`) | 동작 변경과 무관 | 없음 |

#### 결과 — `playedSeconds`가 닿는 키 목록·스냅샷·hydrate·저장 경로

| 경로 | 위치 | `playedSeconds` 영향 | 조치 |
|---|---|---|---|
| 스키마 정의 | `packages/shared/src/schema/character.ts:224` 뒤 | 선택 정수 `[0, PLAYED_SECONDS_MAX]` | Story 1 |
| 스냅샷 복사 | `world/markCharacterDirty.ts` `snapshotCharacter`(얕은 spread + 가변 컨테이너 명시 복사) | 정수 스칼라라 spread가 싣는다 | 동결(P-F) |
| 스냅샷 스탬프 | 같은 파일 `createMarkCharacterDirty(markDirty, now?, wallNowMs?)` | 무관(`lastSeenTick`·`lastSeenAtMs`만 찍는다). `liveWorldWiring.ts:237-243` 호출은 고치지 않는다 | 없음 |
| 저장 경계 | `repo/characterSchemas.ts:28`(`characterPatchSchema` = `characterSchema` partial 파생), `CharacterRepository.updateById` `$set` | 자동 포함, 범위 검증 | 없음 |
| hydrate overlay | `world/liveCharacterEntry.ts:242`(patch 키 루프) | 자동 포함 | 동결(P-F) |
| 세션 종료 | `ws/liveSessionLifecycleAdapter.ts` `onSessionEnd` | 정산 `(1.5)` | Story 2 |
| 누적 처리기 | 새 `ws/playTimeWiring.ts` → `liveRegistry.register` + `markCharacterDirty` | 20초마다 | Story 2 |
| 특수 물약 | `itemUseSpecialPotion.ts` `commitCharacter` → `commitRefreshedCharacter` | ∓86400 | Story 1 |
| 키 비교 테스트(전후 키 합집합) | `character/titleDescription.test.ts:32`, `progression/classChange.property.test.ts:137`, `progression/statUpgrade.property.test.ts:68` | 해당 변이가 `playedSeconds`를 바꾸지 않고 시드에 키가 없다 | 영향 없음 |
| 저장 문서 전체 `toEqual` | `reconnectRevert.regression.test.ts:417` 등 와이어링 경유 비교 | 바인딩 없는 조립은 키를 만들지 않는다(위 `SNAPSHOT_KEYS` 근거와 같다) | 영향 없음 |
| 타입 수준 키 테스트 | `packages/shared/src/schema/character.test.ts:506-508·721` | 무관 | 없음 |
| 와이어 | `character:stats` 등 | 필드를 싣지 않는다(D1) | 없음 |

#### 기존 테스트 수정 허용 목록

아래만 기존 테스트 파일의 줄을 바꾸거나 더할 수 있다. 그 밖의 기존 테스트 파일에는 줄을 더하지도 고치지도 않는다(새 테스트는 새 파일). `*.testutil.ts`는 `mongoSocketHarness.testutil.ts`만 더할 수 있다.

| 파일 | 허용 범위 | Story |
|---|---|---|
| `packages/server/src/world/markCharacterDirty.test.ts` | 603 뒤 `'playedSeconds',` 1줄 | 1 |
| `packages/server/src/ws/handlers/itemUseDrink.special.test.ts` | 63-75 교체(pdice 1·3 효과 표), 91 기대 열 변경 | 1 |
| `packages/server/src/world/registerWorldSlots.test.ts` | `sources()` 1줄, 29-35 목록 1줄, 57 변경, 28 이름 변경(선택) | 2 |
| `packages/server/src/ws/mongoSocketHarness.testutil.ts` | 선택 인자·spread 추가만 | 2·6 |
| `packages/shared/src/protocol/version.test.ts` | 5·6행 | 3 |
| `packages/shared/src/protocol/index.test.ts` | 97행 | 3 |
| `packages/client/src/components/combatLogFilter.test.ts` | EXPECTED 136 뒤 2줄, FIXTURES 611 뒤 두 픽스처 | 3 |
| `packages/client/src/components/streamChannel.test.ts` | 60 뒤 2줄 | 3 |
| `packages/client/src/transport/errorLifetime.test.ts` | 65 뒤 2줄 | 3 |
| `packages/client/src/commandLine/composer.test.ts` | 286·287행 | 7 |

### P-X 계획 밖 변경이 필요할 때

- P-T 허용 목록 밖의 기존 테스트가 실패하거나, P-F 동결 파일·P-A 표 밖의 기존 줄을 바꿔야 하거나, P-G 앵커가 없으면 그 변경을 하지 않는다. 구현을 되돌리지도 커밋하지도 않고 멈춘 뒤, 실패한 테스트 이름·단언·원인 추정(특히 `playedSeconds` 키·정산이 원인인지)과 필요한 변경을 보고한다.
- 스펙과 이 계획이 다르면 이 계획의 "조정" 표시를 따른다. 그 밖의 불일치는 멈추고 보고한다.

### P-V 검증 명령

- 첫 Story 시작 전 깨끗한 작업 트리에서 기준선을 남긴다(두 명령은 경고만 내고 exit 0이라 줄 단위로 비교한다).

```bash
pnpm -s deps:check 2>&1 | grep -E '^\s*warn ' | sort > "$L/deps-baseline.txt"
pnpm -s knip 2>&1 | grep -E 'src/' | sort > "$L/knip-baseline.txt"
```

- 각 Story 커밋 전 루트에서 아래가 모두 exit 0이다(실 Mongo 테스트 포함, 커버리지 80% 게이트 포함).

```bash
pnpm build && pnpm type-check && pnpm lint && pnpm test
pnpm -s deps:check 2>&1 | grep -E '^\s*warn ' | sort > "$L/deps-now.txt"
comm -13 "$L/deps-baseline.txt" "$L/deps-now.txt" | wc -l   # 0
pnpm -s knip 2>&1 | grep -E 'src/' | sort > "$L/knip-now.txt"
comm -13 "$L/knip-baseline.txt" "$L/knip-now.txt" | wc -l   # 0
```

- 새 knip·deps 경고가 이 토픽 파일을 가리키면 고친다. 이 토픽과 무관한 새 줄(develop 병합으로 들어온 것)이면 기준선을 다시 남기고 기록한다.

### P-B PROTOCOL 세 줄 검사와 재번호

PROTOCOL은 70 → 71이다. 병행 `monster-keyword-talk`·`follow-group-commands`도 71로 진행하고, **나중에 병합하는 쪽이 develop + 1로 다시 매긴다**(스펙 §3.6·D18).

**세 곳 동기 검사**(Story 3과 재번호 뒤, 모두 exit 0):

```bash
V=$(grep -oE 'PROTOCOL_VERSION = [0-9]+' packages/shared/src/protocol/version.ts | grep -oE '[0-9]+$')
grep -qE "버전은 ${V}이다" packages/shared/src/protocol/version.test.ts
[ "$(grep -cE "toBe\(${V}\)" packages/shared/src/protocol/version.test.ts packages/shared/src/protocol/index.test.ts | awk -F: '{s+=$2} END {print s}')" -eq 2 ]
grep -qE "PROTOCOL_VERSION = ${V}\b" docs/specs/transport-protocol.md
grep -qE "^- 직전 bump\($((V-1)) → ${V}, 프로토콜 v${V}\)는 #347 \`투표\`" docs/specs/transport-protocol.md
```

**상단 bump 행 세 줄 검사**(Story 3과 재번호 뒤, 모두 exit 0):

```bash
F=docs/specs/transport-protocol.md
# ① 상단 bump 행 수 = MB의 행 수 + 1
[ "$(grep -cE '^- (직전|그 전) bump' "$F")" -eq "$(( $(git show "$MB:$F" | grep -cE '^- (직전|그 전) bump') + 1 ))" ]
# ② '직전' 행은 정확히 1개
[ "$(grep -cE '^- 직전 bump' "$F")" -eq 1 ]
# ③ 둘째 bump 행 = MB의 직전 행에서 맨 앞 단어만 바꾼 원문
[ "$(grep -E '^- (직전|그 전) bump' "$F" | sed -n 2p)" = "$(git show "$MB:$F" | grep -E '^- 직전 bump' | sed 's/^- 직전 bump/- 그 전 bump/')" ]
```

**재번호**(이 토픽이 나중 병합 쪽일 때, develop 병합 직후):

- `version.ts` — 값을 develop + 1로, 머리 주석의 이 토픽 단락 번호("71 — vote-booth-ballot" → develop + 1)와 "병합 직전 develop 값(70)" → develop 값. develop에서 온 다른 토픽 단락은 그대로 두고 이 토픽 단락을 맨 끝에 둔다.
- `version.test.ts` 이름·단언, `index.test.ts:97` — develop + 1.
- `transport-protocol.md` — 31행 값. 상단 bump 목록에서 develop에서 온 상대 토픽의 "직전 bump(…)" 행은 **맨 앞 단어만** "그 전 bump"로 바꾸고, 이 토픽 행의 번호(`70 → 71`·`v71`·`develop(70)`)를 고쳐 그 **위**에 둔다. 하단 변경 이력은 기존 줄을 모두 보존하고 이 토픽 줄을 새 번호로 맨 끝에 둔다.
- 재번호 뒤 `MB`를 다시 계산하므로 ①~③은 새 `MB` 기준으로 돌린다(③은 새 `MB`의 직전 행 = 상대 토픽 행).

### P-D develop 병합

develop 병합이 필요하면 Story 경계(작업 트리 깨끗)에서만 `git merge --no-commit origin/develop`으로 병합하고 충돌을 정리한 뒤 병합 커밋을 만든다. 병합 뒤 P-0의 `MB`를 다시 계산하고 P-L의 B와 P-V 기준선을 다시 남긴다. 상대 토픽이 먼저 병합됐으면 P-B 재번호를 적용한다. 스펙 §3.10의 겹치는 자리(union·등록·전수 표의 `finger` 뒤, `character.ts` 끝, `EXPECTED_KEYS`, composer 표, 묶음·부팅 끝 자리)는 양쪽 줄을 모두 남긴다. `commands.ts`·`events.ts`가 800줄을 넘게 되면 P-X로 멈추고 보고한다(스펙 §3.9 — 나중 병합 쪽의 하위 모듈 재노출 정리).

### P-M 커밋

- 커밋 메시지는 각 Story의 `**Commit**` 필드(제목 + 본문)를 그대로 쓰고, 반드시 작은따옴표 HEREDOC으로 넘긴다.

```bash
git commit -F - <<'COMMIT_MSG'
<제목>

<본문>
COMMIT_MSG
```

- `git add -A`·`git add .`·`git commit -a`를 쓰지 않는다. 바꾼 경로를 명시해 `git add -- <path> …`로 올린다. 커밋 직전 `git status --porcelain`에 의도하지 않은 경로(특히 `graphify-out/`, `docs/_local/`, `docs/specs/` 아래 `transport-protocol.md` 밖)가 스테이징되지 않았는지 확인한다.

## Story List

### [x] Story 1: 누적 접속 시간 필드·나이 함수와 주안과·노안과

- **Type**: tdd
- **Goal**: 캐릭터 선택 필드 `playedSeconds`와 나이·누적 순수 함수를 shared에 더하고, 특수 물약 pdice 1(주안과)·3(노안과)이 누적 시간을 하루 줄이고 늘리게 한다(G2 필드·G5, §3.2.1·§3.8, D3·D19).
- **Tasks**:
  - [x] T1.1 — Add playTime pure module with age and saturating add functions
    - 새 `packages/shared/src/progression/playTime.ts`(< 50줄, schema를 import하지 않는다): `AGE_BASE_YEARS = 18`, `SECONDS_PER_AGE_YEAR = 86_400`, `PLAYED_SECONDS_MAX = 2_147_483_647`, `VOTING_AGE = 21`(각각 원본 줄 주석), `ageFromPlayedSeconds(seconds)` = `18 + floor(max(0, s ?? 0) / 86400)`, `addPlayedSeconds(current, delta)` = `current ?? 0`에 `delta`를 더해 `[0, MAX]`로 자른 정수.
    - 새 `playTime.test.ts`: `ageFromPlayedSeconds` 0·86399·86400·259199·259200·MAX·`undefined`·음수(0 취급) 표, `addPlayedSeconds` 86399 − 86400 = 0(원본 magic1.c:543-545), 172800 − 86400 = 86400, MAX − 1 + 86400 = MAX, `undefined` + 86400 = 86400.
    - 새 `playTime.property.test.ts`(fast-check, `docs/specs/property-testing.md` 비-vacuity 카운터): 임의 정수 `s`·`d`에 결과가 `[0, MAX]` 정수, `age`가 `s`에 단조 비감소, `0 ≤ s ≤ MAX`에서 `age(s) = 18 + floor(s/86400)`.
  - [x] T1.2 — Add optional playedSeconds to characterSchema and the shared barrel
    - `character.ts` 4행 뒤 `import { PLAYED_SECONDS_MAX } from '../progression/playTime.js'`, 224행 뒤 스펙 §3.2.1 주석 2줄 + `playedSeconds: z.int().min(0).max(PLAYED_SECONDS_MAX).optional(),`. `schemaVersion` 8 유지.
    - `packages/shared/src/index.ts` 105행 뒤 빈 줄 + 주석 + `export { AGE_BASE_YEARS, SECONDS_PER_AGE_YEAR, PLAYED_SECONDS_MAX, VOTING_AGE, ageFromPlayedSeconds, addPlayedSeconds } from './progression/playTime.js'`(prettier가 나누면 그 형태).
    - 새 `packages/shared/src/schema/character.playedSeconds.test.ts`: 키 부재 통과(키가 생기지 않음), 0·MAX 통과, −1·MAX + 1·소수·문자열 거부(issue path `['playedSeconds']`).
    - `markCharacterDirty.test.ts` 603행 뒤 `'playedSeconds',`.
  - [x] T1.3 — Apply pdice 1 and 3 special potions to playedSeconds via commitCharacter
    - `itemUseSpecialPotion.ts`: shared import에 `addPlayedSeconds`·`SECONDS_PER_AGE_YEAR`, `case 1`(:542-545 주석, `addPlayedSeconds(c.playedSeconds, -SECONDS_PER_AGE_YEAR)`)·`case 3`(:551-553, `+SECONDS_PER_AGE_YEAR`)을 `commitCharacter(deps, input, (c) => ({ ...c, playedSeconds: … }))`로. 머리 표 27·29행을 "누적 접속 시간 −1일(하한 0, `addPlayedSeconds`)"·"+1일(상한 포화)"로, 104행 주석을 "pdice 6은 데이터에 없다"로. 새 문구 없음.
    - `itemUseDrink.special.test.ts` 63-75 교체: pdice 1 — 172800 → 86400, 86399 → 0, 키 없음 → 0; pdice 3 — 키 없음 → 86400, MAX − 1 → MAX. 각각 반환 `['character:stats','item:consumed','inventory:removed']`, 마킹 `[['character', id], ['objectDeleted','sp-1']]`, 관찰 `item:observed` 1건. 라이브 없음 → `liveMissingError` 반환·소비 0(기존 pdice 2·4 라이브 없음 케이스와 같은 방식). 91행 기대 열을 `['character:stats', 'item:consumed', 'inventory:removed']`로.
    - 새 `packages/server/src/ws/handlers/itemUseSpecialPotion.ageData.test.ts`: 기준 템플릿에서 558 `주안과`가 pdice 1·950 `노안과`가 pdice 3인 OSPECI 물약임을 단언(기존 `realData.test.ts`는 동결).
- **Completion Criteria**:
  - [x] P-V 명령 전부 exit 0, 새 knip·deps 경고 0줄
  - [x] `node -e` 없이 확인: `grep -nE "playedSeconds: z\.int\(\)\.min\(0\)\.max\(PLAYED_SECONDS_MAX\)\.optional\(\)," packages/shared/src/schema/character.ts` 한 줄, `grep -n 'schemaVersion' packages/shared/src/schema/character.ts`의 기존 줄이 MB와 같다(`git diff -U0 "$MB" -- packages/shared/src/schema/character.ts | grep -cE '^-[^-]'` 출력 0)
  - [x] `EXPECTED_KEYS` 보존·갱신 검증: `git diff -U0 "$MB" -- packages/server/src/world/markCharacterDirty.test.ts | grep -E '^[-+][^-+]'` 출력이 `+        'playedSeconds',` 한 줄뿐
  - [x] `snapshotCharacter` 동결 검증: `git diff --exit-code "$MB" -- packages/server/src/world/markCharacterDirty.ts` exit 0
  - [x] 실데이터 동결 검증: `git diff --exit-code "$MB" -- packages/server/src/ws/handlers/itemUseSpecialPotion.realData.test.ts` exit 0
  - [x] `grep -cE 'case (1|3):' packages/server/src/ws/handlers/itemUseSpecialPotion.ts` 출력 2
  - [x] P-A: `itemUseSpecialPotion.ts` 삭제 3, `itemUseDrink.special.test.ts` 삭제 14, 그 밖 삭제 0
  - [x] P-L(이 Story 행)·P-F·P-N·P-T(이 Story 행만)·P-X 통과
- **Done**: e43e8f98cc21c0d71bc2151f4d1795f5f54615f7
- **Commit**: `feat(shared): 누적 접속 시간 필드와 나이 함수를 더하고 주안과·노안과에 잇는다`
  ```
  캐릭터 선택 필드 playedSeconds(초, 정수, 0 이상 32비트 상한)와 나이
  계산 18 + 누적 일수, 하한·상한 포화 덧셈을 공유 순수 모듈에 둔다.
  스키마 버전과 backfill은 바꾸지 않고 키 부재를 0으로 본다.
  특수 물약 주안과는 누적 시간을 하루 줄이고(하한 0) 노안과는 하루
  늘린다(상한 포화). 확정은 성향과와 같은 캐릭터 문서 경로다.

  Refs #347
  Refs #206
  ```

### [x] Story 2: 접속 시간 누적 원장·월드 슬롯과 세션 종료 정산

- **Type**: tdd
- **Goal**: 접속해 있는 플레이어의 벽시계 경과를 1Hz 월드 슬롯에서 플레이어별 20초 주기로 라이브 캐릭터 `playedSeconds`에 더하고, 세션 종료에서 남은 초를 정산해 마지막 스냅샷에 싣는다(G2 누적, §3.2.2~§3.2.5, D4~D7·D21).
- **Tasks**:
  - [x] T2.1 — Create playTimeBinding deferred slot with PlayTimeHandler type
    - 새 `packages/server/src/world/playTimeBinding.ts`(< 60줄): `export type PlayTimeHandler = (tickSec: number) => void`, `createPlayTimeBinding()` — `upDmgExpiryBinding.ts`와 같은 계약(슬롯 이름 `playTime`, `intervalSec: 1`, 바인딩 전 no-op, 2회 바인딩 throw, 슬롯 참조 안정).
    - 새 `playTimeBinding.test.ts`(`healthPulseBinding.test.ts` 구조): 바인딩 전 no-op, 바인딩 후 tickSec 위임, 2회 throw 뒤 첫 처리기 유지, 슬롯 참조 동일, 인스턴스 독립.
  - [x] T2.2 — Register the playTime slot after healthPulse in registerWorldSlots
    - `WorldSlotSources`에 JSDoc + `readonly playTime: WorldTickSlot`(12 뒤), 36 뒤 `clock.register(sources.playTime)`, 30 뒤 머리 주석 1줄("누적 접속 시간은 다른 슬롯이 읽지 않아 맨 뒤에 둔다").
    - `registerWorldSlots.test.ts`: `sources()`에 `playTime: slot('playTime')`, 29-35 목록 끝에 `'playTime'`, 57행 인스턴스 목록 끝에 `src.playTime`. 기존 순서 단언(38-45)은 그대로 통과해야 한다.
  - [x] T2.3 — Implement createPlayTimeLedger with tick and settle
    - 새 `packages/server/src/ws/playTimeWiring.ts`(< 160줄): `PLAY_TIME_ACCRUAL_INTERVAL_SEC = 20`, `PLAY_TIME_STEP_MAX_SEC = 300`, `PlayTimeLedger { tick(): void; settle(characterId, character): Character }`, `createPlayTimeLedger({ liveRegistry: Pick<…,'get'|'register'|'list'>, combatRegistry: Pick<…,'get'>, markCharacterDirty, wallNowMs, logger })`. 로거 타입은 묶음 `logger`를 그대로 받을 수 있는 `error` 보유 타입으로 둔다.
    - `tick()`은 스펙 §3.2.2 1~5단계(정리·등록 → 도래 판정 → 누적·기준점 이동(남는 ms 보존, 300초 상한이면 지금) → 라이브 재조회·`applyVitals`·`addPlayedSeconds`·`register`·`markCharacterDirty` → 플레이어 단위 예외 격리 `logger.error({ err, characterId }, …)`). `settle`은 기준점 없음 → 같은 참조(키 생성 없음), 있음 → 같은 규칙(음수 0, 상한 300, 20초 미만도 정산)으로 더한 새 문서 + 기준점 삭제.
    - 새 `playTimeWiring.test.ts`(가짜 벽시계, 스펙 §3.11 "누적 처리기" 목록 전부): 첫 관측 0, 19.999초 0, 20초 → 20, 20.7초 → 20(다음 기준점 +20s), 역행 → 0·재기준, 301초 걸음 → 300, 레지스트리 이탈 시 기준점 삭제(다시 나타나면 새 관측), 확정 문서가 등록 전투상태 hp를 싣는다, 한 플레이어 `register` throw에도 다른 플레이어 누적·로그 컨텍스트 `{err, characterId}`, `settle` 기준점 없음 → `toBe(같은 참조)`·`'playedSeconds' in` false, 있음 → 정산 + 다음 `tick`이 새로 관측.
    - 새 `playTimeWiring.property.test.ts`: 단조 증가 벽시계 걸음 열(**각 걸음 0~280초**, ms 단위 임의)에서 걸음마다 `tick`하고 끝에 `settle`하면 누적 합 = `floor((마지막 − 첫 관측)/1000)`(± 0). 역행 걸음이 섞이면 합 ≤ 순방향 걸음 합. 비-vacuity: 20초 이상 걸음이 실제로 누적된 실행 수 > 0.
  - [x] T2.4 — Settle play time in the lifecycle adapter before register and mark
    - `liveSessionLifecycleAdapter.ts`: deps 111 뒤 스펙 §3.2.3 JSDoc + `readonly settlePlayTime?: (characterId: string, character: Character) => Character`. 129행 `const vitals: Character =`로 바꾸고 130 뒤 `// (1.5) 누적 접속 시간 정산 — …` + `const character = deps.settlePlayTime?.(ctx.characterId, vitals) ?? vitals`. 팩토리 JSDoc(116 뒤)에 정산 한 줄.
    - 새 `liveSessionLifecycleAdapter.playTime.test.ts`: 호출 순서 되쓰기(`combatRegistry.get`) → `settlePlayTime`(되쓴 hp를 받는다) → `register`(정산 문서) → `markCharacterDirty`(같은 문서) → `release`, `settlePlayTime` 없으면 기존과 같은 문서 참조, 사유(`shutdown`·`quit`·`graceExpired`)마다 같은 경로.
  - [x] T2.5 — Wire the shared ledger into live world wiring, bundle and boot
    - `liveWorldWiringBundle.ts`: `PlayTimeHandler` import, 185 뒤 JSDoc + `readonly bindPlayTime?: (handler: PlayTimeHandler) => void`, JSDoc + `readonly wallNowMs?: () => number`(테스트 seam, 기본 `systemWallClockMs`).
    - `liveWorldWiring.ts`: 47 뒤 `createPlayTimeLedger` import, 381 앞에 원장 생성(`wallNowMs: bundle.wallNowMs ?? systemWallClockMs`), 387 뒤 `settlePlayTime: playTime.settle,`, 536 뒤 주석 + `bundle.bindPlayTime?.(() => playTime.tick())`.
    - `index.ts`: 33 뒤 `createPlayTimeBinding` import, 132 뒤 주석 2줄 + `const playTimeBinding = createPlayTimeBinding()`, 195 뒤 주석 + `bindPlayTime: (handler) => playTimeBinding.bind(handler),`, 251 뒤 `playTime: playTimeBinding.slot,`.
    - 새 `liveWorldWiring.playTime.test.ts`(`combatWiring.test.ts:427-470` 선례): `bindPlayTime`이 처리기를 정확히 1회 받는다, 없어도 throw 없이 조립, 가짜 `wallNowMs`로 처리기 관측 → +25초 처리기 → `lifecyclePort.onSessionEnd` 뒤 마지막 스냅샷 `playedSeconds`가 25 + 정산분으로 **이중 계산이 없다**(같은 원장 인스턴스), `bindPlayTime` 없는 조립의 `onSessionEnd` 스냅샷에 키가 없다.
  - [x] T2.6 — Add a real socket accrual integration test via a harness play time seam
    - `mongoSocketHarness.testutil.ts`: `buildMongoSocketApp` 끝에 선택 인자 `playTime?: { readonly wallNowMs: () => number; readonly bindPlayTime: (handler: PlayTimeHandler) => void }`와 묶음 spread(`wallNowMs`·`bindPlayTime`). 인자를 주지 않는 기존 호출은 바뀌지 않는다.
    - 새 `ws/playTimeLiveWorld.integration.test.ts`(실소켓·실 Mongo, `fingerLiveWorld.integration.test.ts` 하네스 사용 방식): 가짜 벽시계와 처리기 포획 → 접속 → 처리기 호출(관측) → 벽시계 +25초·처리기(+25) → +10초·처리기(20초 미만, 0) → +10초 뒤 소켓 종료(정산 +20) → flush 뒤 저장 문서 `playedSeconds === 45` → 재접속 hydrate 라이브 값 45.
- **Completion Criteria**:
  - [x] P-V 명령 전부 exit 0, 새 knip·deps 경고 0줄
  - [x] `SNAPSHOT_KEYS` 보존 검증: `pnpm --filter server exec vitest run src/ws/reconnectRevert.regression.test.ts src/ws/reconnectRevert.settleFailure.regression.test.ts` exit 0이고 `git diff --exit-code "$MB" -- packages/server/src/ws/reconnectRevert.testutil.ts` exit 0
  - [x] 기존 수명 어댑터 테스트 보존 검증: `git diff --exit-code "$MB" -- packages/server/src/ws/liveSessionLifecycleAdapter.test.ts` exit 0이고 `pnpm --filter server exec vitest run src/ws/liveSessionLifecycleAdapter` exit 0
  - [x] 슬롯 순서 보존 검증: `pnpm --filter server exec vitest run src/world/registerWorldSlots.test.ts` exit 0(기존 `upDmgExpiry < creatureTick < healthPulse` 단언 포함)
  - [x] 동결 검증: `git diff --exit-code "$MB" -- packages/server/src/ws/healthPulseWiring.ts packages/server/src/ws/tickHandlerWiring.ts packages/server/src/world/worldClock.ts packages/server/src/world/markCharacterDirty.ts packages/server/src/ws/fsm/sessionFsm.ts` exit 0
  - [x] 조립 이름 정리 검증: `grep -rnE 'createPlayTimeHandler|assembleAndBindPlayTime' packages/server/src --include='*.ts'` exit 1, 출력 없음. `grep -nE 'bindPlayTime\?\.\(\(\) => playTime\.tick\(\)\)' packages/server/src/ws/liveWorldWiring.ts` 한 줄
  - [x] `grep -nE 'playTime: playTimeBinding\.slot' packages/server/src/index.ts` 한 줄
  - [x] P-A: `liveSessionLifecycleAdapter.ts` 삭제 1(MB 129행), `registerWorldSlots.test.ts` 삭제 ≤2, Story 1 값 유지, 그 밖 삭제 0
  - [x] P-L·P-F·P-N·P-T(이 Story 행만)·P-X 통과
- **Done**: 531b53264c4808cf6d3def9a407218af9bcd5d0a
- **Commit**: `feat(server): 접속 중 누적 접속 시간을 20초마다 더하고 세션 종료에 정산한다`
  ```
  캐릭터별 마지막 누적 기준 시각만 갖는 원장을 두고, 1Hz 월드 슬롯에서
  벽시계 경과가 20초 이상인 플레이어의 라이브 문서에 초를 더해 등록·
  마킹한다. 처음 관측은 기준점만 세우고, 역행은 재기준, 한 번에 300초를
  넘게 더하지 않는다. 세션 종료는 전투상태 되쓰기 뒤 같은 원장으로 남은
  초를 정산해 마지막 스냅샷에 싣는다. 슬롯은 health-pulse 뒤에 등록한다.

  Refs #347
  Refs #206
  ```

### [x] Story 3: 투표 와이어 명령·이벤트와 PROTOCOL 71

- **Type**: tdd
- **Goal**: `vote:open`·`vote:cast` 명령, `vote:composing`·`vote:recorded` 이벤트, 원문 표 `VOTE_TEXT`와 한도 상수를 공유 프로토콜에 더하고 PROTOCOL을 71로 올리며, 클라이언트 이벤트 전수 표와 `transport-protocol.md` bump 행을 맞춘다(G1·G4 와이어, §3.6·§3.7 분류, D18).
- **Tasks**:
  - [x] T3.1 — Create voteCommands.ts with VOTE_TEXT, limits and command schemas
    - 새 `packages/shared/src/protocol/voteCommands.ts`(< 90줄): `VOTE_QUESTION_MAX = 79`, `VOTE_QUESTION_TEXT_MAX = 500`, `VOTE_CHOICES = 'ABCDEFG'`, `VOTE_TEXT`(스펙 §3.6 표 13개 키, 항목마다 원본 줄 번호 주석, 프롬프트 둘은 끝 공백 포함), `voteOpenCommandSchema = z.strictObject({ type: z.literal('vote:open'), id })`, `voteCastCommandSchema = z.strictObject({ type: z.literal('vote:cast'), revision: z.int().min(1), choices: z.string().regex(/^[A-G]{1,79}$/), id })`. `id` 정의는 `fingerCommands.ts`와 같다.
    - 새 `voteCommands.test.ts`: strict(모르는 키 거부), `choices` `''`·`'H'`·`'a'`·80자 거부와 79자 통과, `revision` 0·소수 거부, `id` 선택, `VOTE_TEXT` 값이 스펙 표와 문자 단위로 같다(`changePrompt`·`choicePrompt` 끝 공백 포함).
  - [x] T3.2 — Create voteEvents.ts with composing and recorded strict schemas
    - 새 `packages/shared/src/protocol/voteEvents.ts`(< 50줄): `vote:composing{ revision: int≥1, questions: string(1..500)[](1..79), alreadyVoted: boolean }`, `vote:recorded{}`. `questions`는 길이만 검증한다.
    - 새 `voteEvents.test.ts`: 통과 표, `questions` 0개·80개·501자·빈 문자열 거부, 모르는 키 거부, 금지 문자가 든 문항 통과.
  - [x] T3.3 — Register vote schemas in unions and re-export from protocol index
    - `commands.ts` 33 뒤 import 1, 583 뒤 주석 1 + 스키마 2. `events.ts` 64 뒤 `import * as voteEvents`, 655 뒤 주석 1 + 두 스키마. `protocol/index.ts` 293 뒤 `VOTE_TEXT`·상수·스키마·타입 재노출.
    - union 파싱 확인은 위 새 테스트 파일에서 `clientCommandSchema`·`serverEventSchema`로 한다(기존 union 테스트는 고치지 않는다).
  - [x] T3.4 — Bump PROTOCOL_VERSION to 71 with history and transport doc rows
    - `version.ts` 100 뒤 빈 주석 줄 + 스펙 §3.6 71 단락, 102 값 71. `version.test.ts` 5·6("…버전은 71이다", `toBe(71)`), `index.test.ts:97` `toBe(71)`.
    - `docs/specs/transport-protocol.md`: 31행 값 71, 33행 맨 앞 단어만 "그 전 bump", 그 위에 스펙 §3.6의 새 행 "- 직전 bump(70 → 71, 프로토콜 v71)는 #347 `투표`의 …", 896 뒤 `  - 70→71: #347 \`vote:open\`·\`vote:cast\` 명령, \`vote:composing\`·\`vote:recorded\` 이벤트 신설(\`voteCommands.ts\`·\`voteEvents.ts\`)`.
  - [x] T3.5 — Classify vote events in client exhaustive event tables
    - `combatLogFilter.ts` 171 뒤 주석 + `'vote:composing': false`, `'vote:recorded': false`. `errorLifetime.ts` 99 뒤 주석 + 둘 다 `true`(본인 명령 결과 — `forge:composing`·`finger:result` 선례).
    - 테스트: `combatLogFilter.test.ts` EXPECTED 136 뒤 두 줄, FIXTURES 611 뒤 유효한 `vote:composing`(2문항)·`vote:recorded` 픽스처, `streamChannel.test.ts` 60 뒤 두 줄 `'game'`, `errorLifetime.test.ts` 65 뒤 두 줄.
- **Completion Criteria**:
  - [x] P-V 명령 전부 exit 0, 새 knip·deps 경고 0줄
  - [x] P-B 세 곳 동기 검사와 상단 bump 행 세 줄 검사가 모두 exit 0
  - [x] 버전 이력 보존 검증: `git diff -U0 "$MB" -- packages/shared/src/protocol/version.ts | grep -E '^-[^-]'` 출력이 `-export const PROTOCOL_VERSION = 70` 한 줄뿐
  - [x] 변경 이력 보존 검증: `git diff -U0 "$MB" -- docs/specs/transport-protocol.md | grep -E '^-[^-]'` 출력이 31행 값 줄과 33행 직전 행 두 줄뿐
  - [x] 서버 미등록 검증: `grep -rnE "'vote:(open|cast)'" packages/server/src --include='*.ts'` exit 1, 출력 없음
  - [x] `git diff --exit-code "$MB" -- packages/client/src/components/streamChannel.ts` exit 0
  - [x] P-A: `version.ts` 1, `version.test.ts` 2, `index.test.ts` 1, `transport-protocol.md` 2, 이전 Story 값 유지, 그 밖 삭제 0
  - [x] P-L·P-F(`docs/specs/`는 `transport-protocol.md`만 변경)·P-N·P-T(이 Story 행만)·P-X 통과
- **Done**: 889f238c3b7ccac01fee3b92471a6d67911c9136
- **Commit**: `feat(shared): 투표 명령·이벤트를 와이어에 더하고 프로토콜 버전을 올린다`
  ```
  투표 열기·확정 명령 vote:open·vote:cast와 이벤트 vote:composing·
  vote:recorded, 원문 문구 표 VOTE_TEXT와 문항 한도 상수를 공유 프로토콜에
  더한다. 판별 union variant가 늘어 구버전이 거부하므로 프로토콜 버전을
  71로 올리고 전송 프로토콜 문서의 bump 행을 고친다. 클라이언트 전수
  분류 표에 두 이벤트를 비전투·오류 해제로 분류한다.

  Refs #347
  Refs #206
  ```

### [x] Story 4: 안건·투표 저장소와 안건 텍스트 해석기

- **Type**: tdd
- **Goal**: 원본 `ISSUE` 형식 텍스트를 문항 목록으로 바꾸는 순수 해석기와, `voteAgendas`(문서 1건)·`voteBallots`(캐릭터마다 1건) 두 컬렉션을 다루는 `VoteRepository`(`VoteStore` 구현)를 만든다(G3 저장, §3.3·§3.4 해석 표, D8~D10·D13·D26).
- **Tasks**:
  - [x] T4.1 — Implement parseAgendaText for the original ISSUE file format
    - 새 `packages/server/src/vote/agendaText.ts`(< 120줄): 스펙 §3.4 해석 표 그대로. 결과 `{ok: true, questions, warnings} | {ok: false, error}`, 던지지 않음, 문항 앞뒤 공백 보존. 한도는 shared `VOTE_QUESTION_MAX`·`VOTE_QUESTION_TEXT_MAX`. 오류·경고 문구는 표 원문 그대로(이름 붙은 상수).
    - 새 `agendaText.test.ts`: 표 행마다 하나 — `\r\n`, 둘째 낱말 경고, 79 초과 경고 + 79문항(T23 해석기 쪽), 줄 부족·초과 경고, 빈 문항·공백만 문항, 500·501자, 제어 문자(탭 허용), 머리 줄만, 문항 수 0·음수·숫자 아님, 파일 끝 빈 줄.
    - 새 `agendaText.property.test.ts`: 임의 문항 목록(1~79개, 각 1~500자, 제어 문자 없음, 비공백 포함)을 원본 형식으로 쓴 텍스트 왕복, 임의 문자열 입력에 던지지 않음. 비-vacuity 카운터.
  - [x] T4.2 — Implement VoteRepository with agenda and ballot collections
    - 새 `packages/server/src/repo/voteRepository.ts`(< 220줄): 스펙 §3.3의 `VoteAgenda`·`VoteBallot`·`VoteStore`와 `VoteRepository`(`readAgenda`·`readBallot`·`writeBallot`·`replaceAgenda`·`setAgendaOpen`·`removeAgenda`·`listBallots`·`init`) + **`countBallots(): Promise<number>`**(운영 미리 보기의 "지워질 투표 수" — 계획 추가). 서버 전용 Zod 경계 스키마로 읽기·쓰기 검증(`memoRepository.ts` 선례), 필터에는 검증한 값만. `replaceAgenda`는 현재 revision + 1 `replaceOne` upsert(`open: true`, `updatedAt`) 뒤 `deleteMany({revision: {$ne: 새 revision}})`.
    - 새 실 Mongo 테스트 `repo/voteRepository.test.ts`(`mongoTestDb.testutil.ts`, 400줄 넘으면 `voteRepository.ballot.test.ts`로 나눈다): 안건 없음 `null`, `replaceAgenda` revision 1 → 2와 옛 투표 삭제 수, `setAgendaOpen` 안건 없음 false·있음 true, `removeAgenda` 두 컬렉션 정리, `writeBallot` upsert 덮어쓰기('AAA' → 'BBB' 한 문서, T15), `listBallots(revision)` 필터, `countBallots`, 경계 스키마 위반 문서 읽기 throw, `init` 인덱스 `{revision:1}`, 객체 `characterId` 거부(필터 주입 방지).
- **Completion Criteria**:
  - [x] P-V 명령 전부 exit 0, 새 knip·deps 경고 0줄(이 Story의 export를 아직 쓰는 프로덕션 코드가 없어 knip이 미사용 export를 보고하면, 그 줄은 Story 5·6에서 사라질 것으로 `$L/knip-pending.txt`에 기록하고 Story 6 완료 기준에서 0줄을 확인한다)
  - [x] SaveEngine 우회 검증: `added 'packages/server/src/repo/voteRepository.ts' | grep -E 'markDirty|SaveEngine'` exit 1, 출력 없음
  - [x] `grep -cE "'voteAgendas'|'voteBallots'" packages/server/src/repo/voteRepository.ts` 출력 2 이상
  - [x] P-A: 이 Story가 바꾼 기존 파일 없음(삭제 0), 이전 Story 값 유지
  - [x] P-L(새 파일 400 미만)·P-F·P-N·P-T(기존 테스트 변경 없음)·P-X 통과
- **Done**: b5a5d1ee9eedc58e31ad05967280a0691be4b193
- **Commit**: `feat(server): 투표 안건·투표 저장소와 안건 텍스트 해석기를 더한다`
  ```
  안건은 voteAgendas 문서 한 건(revision·진행 여부·문항 목록), 투표는
  캐릭터마다 voteBallots 문서 한 건(revision·A~G 선택 문자열)으로 즉시
  저장한다. 안건 교체는 revision을 올리고 이전 revision 투표를 지운다.
  원본 ISSUE 형식(첫 줄 문항 수, 한 줄 한 문항) 텍스트를 문항 목록으로
  바꾸고 원본이 조용히 오동작하던 입력을 오류·경고로 바꾸는 해석기를 둔다.

  Refs #347
  Refs #206
  ```

### [x] Story 5: 안건 운영 CLI `ops:vote`

- **Type**: tdd
- **Goal**: 저장소의 첫 운영 CLI로 안건 등록·교체·마감·재개·삭제·조회·집계를 하는 `ops:vote`를 만들고, 패키지 스크립트·커버리지 제외·knip 진입점을 반영한다(G3 운영, §3.4, D12·D25).
- **Tasks**:
  - [x] T5.1 — Add parseOpsEnv picking only the Mongo keys from EnvSchema
    - 새 `packages/server/src/ops/opsEnv.ts`(< 40줄): `EnvSchema.pick({ MONGODB_URI: true, MONGODB_DB_NAME: true })` 파싱. 실패는 `{ok: false, fields: string[]}`(필드 이름만)로 돌려준다.
    - 새 `ops/opsEnv.test.ts`: `WS_ALLOWED_ORIGINS` 없이 통과, `MONGODB_DB_NAME` 기본값, `MONGODB_URI` 없음 → 실패이고 결과 직렬화에 입력 값(예: 비밀 문자열)이 없다.
  - [x] T5.2 — Implement runVoteAgendaCli subcommands with injected output
    - 새 `packages/server/src/ops/voteAgendaCli.ts`(< 250줄): `runVoteAgendaCli(argv, { repo, readFile, out, err }): Promise<number>`(종료 코드 반환). 하위 명령 표(스펙 §3.4) 전부: `set <파일> --yes`(해석 → `replaceAgenda` → 등록 줄 + 경고 줄들, 0), `set <파일>`(미리 보기 — 문항 목록과 `countBallots()`, 1, 쓰기 0), `show`, `close`/`open`(안건 없음 1), `tally`(집계 형식, 형식이 맞지 않는 투표 줄, 안건 없음 1), `remove --yes`/`remove`(미리 보기 1), 그 밖 사용법(stderr, 1), 해석 오류(stderr, 1), DB 오류 `DB 오류: <메시지>`(stderr, 2). 출력은 `out(line)`·`err(line)`만 쓴다.
    - 새 `ops/voteAgendaCli.test.ts`(실 Mongo + 가짜 `readFile`·출력 수집, 400줄 넘으면 `voteAgendaCli.tally.test.ts`로 나눈다): 하위 명령 표 행마다 출력 줄·종료 코드, `--yes` 없는 `set`·`remove`의 쓰기 0, `tally` 스펙 예시 형식(`안건 revision 3 (진행 중) — 투표 12명`, 문항 줄, `   A 7  B 5 …`)과 길이 불일치 투표 제외 줄, 사용법, repo reject → 2.
  - [x] T5.3 — Add voteAgendaMain entry and register the ops:vote script
    - 새 `packages/server/src/ops/voteAgendaMain.ts`(< 40줄): `parseOpsEnv(process.env)`(실패 → 필드 이름만 stderr, `process.exitCode = 2`) → `connectMongo` → `new VoteRepository(db)`·`init()` → `runVoteAgendaCli(process.argv.slice(2), { repo, readFile: (p) => readFile(p, 'utf8'), out: (l) => process.stdout.write(l + '\n'), err: … })` → `finally` 연결 닫기 → `process.exitCode`.
    - `packages/server/package.json` 12행 뒤 `"ops:vote": "tsx --env-file-if-exists=../../.secrets/dev/.env src/ops/voteAgendaMain.ts"`. `vitest.config.ts` 23 뒤 `'src/ops/voteAgendaMain.ts',`. `knip.json` `packages/server` `entry`에 `"src/ops/*Main.ts"`.
- **Completion Criteria**:
  - [x] P-V 명령 전부 exit 0, 새 knip·deps 경고 0줄(`src/ops/` 줄 없음)
  - [x] 빌드 산출물 검증: `pnpm --filter server build` 뒤 `test -f packages/server/dist/ops/voteAgendaMain.js` exit 0
  - [x] env 오류 경로 검증: `env -i PATH="$PATH" node packages/server/dist/ops/voteAgendaMain.js show; echo "exit=$?"` 출력 마지막 줄이 `exit=2`이고 stderr에 `MONGODB_URI`가 보인다
  - [x] 사용법 경로 검증(Mongo 실행 중일 때): `pnpm --filter server ops:vote nope; echo "exit=$?"`의 마지막 줄 `exit=1`. Mongo가 없는 환경이면 이 항목은 `voteAgendaCli.test.ts`의 사용법 케이스 통과로 갈음하고 `$L/story5-notes.txt`에 기록한다
  - [x] `grep -nE '"ops:vote": "tsx --env-file-if-exists=\.\./\.\./\.secrets/dev/\.env src/ops/voteAgendaMain\.ts"' packages/server/package.json` 한 줄, `grep -n "src/ops/voteAgendaMain.ts" packages/server/vitest.config.ts` 한 줄, `grep -n 'src/ops/\*Main.ts' knip.json` 한 줄
  - [x] env 스키마 동결 검증: `git diff --exit-code "$MB" -- packages/server/src/config/env.ts packages/server/src/db/connection.ts` exit 0
  - [x] P-A: `package.json` 1, `knip.json` 1, 이전 Story 값 유지, 그 밖 삭제 0
  - [x] P-L·P-F·P-N(`console.`·`process.exit(` 없음)·P-T(기존 테스트 변경 없음)·P-X 통과
- **Done**: 1656d07a027299ebb577da369562afe872dc0e41
- **Commit**: `feat(server): 안건 등록·마감·집계 운영 명령을 더한다`
  ```
  서버 패키지에 운영 CLI ops:vote를 둔다. 원본 ISSUE 형식 파일로 안건을
  등록·교체하고, 마감·재개·삭제·조회와 문항별 A~G 집계를 한다. 파괴적
  명령은 --yes가 없으면 미리 보기만 한다. 부팅 env 전체 대신 Mongo 연결
  두 키만 읽고, 분기 로직은 출력 함수를 주입받는 모듈에 두어 실 Mongo로
  검증하며 진입점은 커버리지에서 뺀다. knip 진입점에 운영 진입점을 더한다.

  Refs #347
  Refs #206
  ```

### [x] Story 6: 투표 판정·흐름과 서버 등록

- **Type**: tdd
- **Goal**: 투표소 방 상수, 순수 판정(`judgeVoteGate`·`judgeAgenda`·`judgeCast`), 열기·확정 흐름, 핸들러·전용 레인을 만들고 라이브 월드 묶음 → 라우터 → 부팅까지 연결해 `vote:open`·`vote:cast`가 원본 판정 순서·문구대로 응답한다(G1, §3.5, D2·D6·D7·D10·D11·D14·D16·D17·D24).
- **Tasks**:
  - [x] T6.1 — Add RELECT room flag constant for the voting booth
    - `roomFlags.ts` 78 뒤 JSDoc(mtype.h:335, command11.c:202-205, 기준 월드 1999 하나) + `export const RELECT = 34`.
    - 새 `world/roomFlags.relect.data.test.ts`: 기준 월드(`loadWorldGraph`)에서 RELECT 방이 정확히 `[1999]`.
  - [x] T6.2 — Implement judgeVoteGate, judgeAgenda and judgeCast
    - 새 `packages/server/src/vote/voteRules.ts`(< 90줄): 스펙 §3.5.1 그대로. `INVINCIBLE`(`combat/constants.ts`), `RELECT`, `hasFlag`(`world/door.ts`, 인자 `number[]` — 방 플래그 타입에 맞춰 넘긴다), `ageFromPlayedSeconds`·`VOTING_AGE`(shared).
    - 새 `vote/voteRules.test.ts`(원본 줄 번호를 이름에): T1~T5 판정 부분(20세/21세 경계 `3×86400 − 1`·`3×86400`, class 8·9·12, V1이 V2보다 먼저, 방 플래그 `undefined` → `notBooth`), `judgeAgenda` null·closed·open, `judgeCast` revision 불일치·길이 불일치·일치.
  - [x] T6.3 — Implement openVote and castVote service flows
    - 새 `packages/server/src/vote/voteService.ts`(< 140줄): 스펙 §3.5.2 2단계·§3.5.3 2단계. 라이브 재조회(없으면 송신 0) → `readAgenda` → `judgeAgenda` → (열기) `readBallot`·`alreadyVoted` → `vote:composing` / (확정) `judgeCast` → `writeBallot` → `vote:recorded`. 거부는 `sendToCharacter`로 `error{rule_rejected, 원문, correlationId}`, 성공 이벤트에는 `correlationId` 없음.
  - [x] T6.4 — Create vote handlers with a dedicated lane and assembleVoteDeps
    - 새 `ws/handlers/vote.ts`(< 110줄, `ws/handlers/finger.ts` 구조): `createVoteOpenHandler`·`createVoteCastHandler` — 동기 라이브 없음 `error{internal, VOTE_TEXT.internal}`, `judgeVoteGate` 거부 원문, 통과 시 레인 투입 후 `undefined`, 포화 `error{rule_rejected, VOTE_TEXT.busy}`. 저장소 오류 → `logger.error({ err, characterId, type })` + `error{internal}`(쓰기 실패면 `vote:recorded` 없음).
    - 새 `ws/voteDeps.ts`(< 50줄): `assembleVoteDeps(castDeps, store, resolveRoomById)` — `store` 없으면 `undefined`, 있으면 `createBankLane` 새 인스턴스(진행 1 + 대기 4)를 열기·확정이 공유.
    - 새 테스트 `ws/handlers/vote.test.ts`(+ 필요 시 `vote.lane.test.ts`, 각 400줄 미만): 스펙 §3.11 T1~T9·T14~T22 표(T1 저장소 호출 0, T15 덮어쓰기, T16 `y` 뒤 중단은 클라이언트 몫이라 서버는 삭제 호출 0을 저장소 스파이로 확인, T17 열기 뒤 방 이동 → 확정 `notBooth`·쓰기 0, T18 열기 rev 2 → `replaceAgenda` → 확정 rev 2 `agendaChanged`, T19 길이 불일치, T20 6번째 `busy`, T21 reject → internal·로그 키 `characterId`·`type`만, T22 레인 차례 라이브 없음 → 송신 0), 79문항 안건에 79자 확정 성공(T23 서버 쪽), 거부 `id` 반향.
  - [x] T6.5 — Wire voteStore through bundle, wiring, registry deps, router, boot
    - `liveWorldWiringBundle.ts` `VoteStore` import + 104 뒤 JSDoc + `readonly voteStore?: VoteStore`. `liveWorldWiring.ts` 157 뒤 출력 타입 필드, 554 뒤 `voteStore: bundle.voteStore,`. `commandRegistryDeps.ts` 14 뒤 import, 55 뒤 `| 'voteStore'`, 122 뒤 `vote: assembleVoteDeps(wiring.castDeps, wiring.voteStore, wiring.resolveRoomById),`. `router.ts` import + 198 뒤 `readonly vote?: VoteHandlerDeps` + 383 뒤 `if (deps?.vote !== undefined) { registry.set('vote:open', …); registry.set('vote:cast', …) }`. `index.ts` 18 뒤 `VoteRepository` import, 69 뒤 `const votes = new VoteRepository(conn.db)`, 72 뒤 `await votes.init()`, 201 뒤 `voteStore: votes,`.
    - `mongoSocketHarness.testutil.ts`: `VoteStore` import, 끝 선택 인자 `vote?: { readonly store: VoteStore }`와 spread.
    - 새 `ws/router.vote.test.ts`(`router.finger.test.ts` 선례): `voteStore` 없으면 두 타입 미등록(`unknown_type`), 있으면 두 타입 등록과 같은 레인 공유.
  - [x] T6.6 — Add real socket and Mongo integration test for voting
    - 새 `ws/voteLiveWorld.integration.test.ts`(`fingerLiveWorld.integration.test.ts` 하네스): 스펙 §3.11 실소켓 1~5 — ① 안건(rev 1, 2문항) 등록, `playedSeconds: 259200` 캐릭터를 방 1999에서 `vote:open` → `vote:composing`, `vote:cast{1,'AB'}` → `vote:recorded`, DB 문서 `{_id, revision: 1, choices: 'AB'}` ② 다시 열기 → `alreadyVoted: true` ③ `replaceAgenda` 뒤 옛 revision 확정 → `agendaChanged`, 새 열기 → `alreadyVoted: false` ④ `playedSeconds` 없는 class 0 → 나이 원문, 방 1에서 21세 → 투표소 원문 ⑤ `vote` 인자 없는 조립 → `error{unknown_type}`. (누적 시나리오 6은 Story 2의 `playTimeLiveWorld.integration.test.ts`가 맡는다.)
- **Completion Criteria**:
  - [x] P-V 명령 전부 exit 0, 새 knip·deps 경고 0줄(Story 4의 `$L/knip-pending.txt` 줄도 사라졌다)
  - [x] `grep -cE "registry\.set\('vote:(open|cast)'" packages/server/src/ws/router.ts` 출력 2, `grep -nE 'await votes\.init\(\)' packages/server/src/index.ts` 한 줄, `grep -nE 'voteStore: votes' packages/server/src/index.ts` 한 줄
  - [x] D15·D21 보존 검증: P-N 다섯째 줄 출력 0, exit 1
  - [x] D22 보존 검증: P-N 여섯째 줄 출력 0, exit 1
  - [x] 기준 월드 RELECT 방 검증: `pnpm --filter server exec vitest run src/world/roomFlags.relect.data.test.ts` exit 0
  - [x] info 계열 동결 검증(D1): `git diff --exit-code "$MB" -- packages/server/src/ws/handlers/infoCommand.ts packages/server/src/info/whoList.ts packages/client/src/components/describeStatusSheet.ts` exit 0
  - [x] P-A: 이 Story가 바꾼 기존 파일 삭제 0, 이전 Story 값 유지
  - [x] P-L·P-F·P-N·P-T(기존 테스트 변경 없음, `mongoSocketHarness.testutil.ts` 추가만)·P-X 통과
- **Done**: ea958ca14bd406547626701bbbff42bc356135d1
- **Commit**: `feat(server): 투표소 투표 명령의 원본 판정과 저장 흐름을 연결한다`
  ```
  나이(18 + 누적 일수 21세 미만, 무적 이상 제외) → 투표소 방 → 안건
  없음 → 마감 순서와 원문으로 판정하고, 열기는 문항과 이미 투표 여부를,
  확정은 같은 게이트와 revision·선택 길이를 다시 본 뒤 캐릭터별 투표
  문서를 통째로 바꾼다. 서버는 대화 상태를 갖지 않고 캐릭터별 전용
  레인으로 열기·확정을 직렬화하며 저장소가 있을 때만 명령을 등록한다.

  Refs #347
  Refs #206
  ```

### [ ] Story 7: 입력란 투표와 composer 투표 갈래·표시

- **Type**: tdd
- **Goal**: 입력란 `투표`가 `vote:open`을 보내고, composer `vote` 갈래가 원본 질문 순서(이미 투표 → y/n → 문항별 a~g)대로 줄을 받아 `vote:cast` 하나를 보내며, 두 이벤트를 원본 문구로 그린다(G4, §3.7, D14·D15·D20).
- **Tasks**:
  - [ ] T7.1 — Add interpretVoteCommand and the vote row in HANDLERS
    - 새 `packages/client/src/commandLine/interpretVoteCommand.ts`(< 20줄): 인자를 모두 버리고 `vote:open{}` 명령(`interpretForgeCommand` 선례).
    - `interpretCommandLine.ts` 23 뒤 import, 92 뒤 `['vote', () => interpretVoteCommand()],`.
    - 새 `interpretVoteCommand.test.ts`(`투표`, `아무거나 투표`, `a b 투표` → 모두 `{type: 'vote:open'}`) + `interpretCommandLine.vote.property.test.ts`(동사가 `투표`인 임의 줄은 passthrough·로컬 거부가 아니고 `clientCommandSchema`를 통과).
  - [ ] T7.2 — Implement composerVote branch for change and choose stages
    - 새 `packages/client/src/commandLine/composerVote.ts`(< 110줄): 스펙 §3.7의 `VoteComposerState`·`startVoteComposer(event)`·`voteComposerBranch`(상태 표 그대로, `prompt`는 `VOTE_TEXT.changePrompt`/`choicePrompt`, `hint`는 `''`/`questions[index]`, 선택 판정은 첫 글자를 ASCII 소문자로 바꾼 값이 `a`~`g`).
    - `composer.ts`: 14 뒤 머리 주석 1줄, 32 뒤 import, 37 뒤 타입 재노출, 39 합집합에 `| VoteComposerState`, 60에 `| 'vote:composing'`, 69 뒤 `'vote:composing': (event) => startVoteComposer(event),`, 81 뒤 `vote: voteComposerBranch,`.
    - `composer.test.ts` 286·287: 정렬 목록에 `'vote:composing'`·`'vote'`.
    - 새 `composerVote.test.ts`(원본 줄 번호를 이름에): T8·T9 시작 분기, T10(`y`·`Y`·`yes` → `choose` index 0, effect 없음), T11(`n`·`''`·` y` → idle + notice "중단합니다."), T12(`h`·`''`·` a`·`ａ`·`1` → idle + notice "잘못된 선택입니다. 중단합니다.", send 0), T13(3문항 `a`,`B`,`g` → send `vote:cast{revision, choices: 'ABG'}` 1건), T16(`y` 뒤 `z` → send 0 — 삭제 명령 없음), 79문항 전부 묻고 79자 send(T23), 프롬프트·힌트 값.
    - 새 `composerVote.property.test.ts`: 스펙 §3.11 (a)~(d)와 send 명령의 `clientCommandSchema` 통과. 비-vacuity 카운터.
  - [ ] T7.3 — Render vote events with describeVoteEvent and multiline log
    - 새 `packages/client/src/components/describeVoteEvent.ts`(< 40줄): `vote:composing{alreadyVoted: false}` → `questions[0]`, `{alreadyVoted: true}` → `VOTE_TEXT.alreadyVoted`, `vote:recorded` → `VOTE_TEXT.recorded`, 그 밖 `undefined`.
    - `describeEvent.ts` 168 뒤 import, 279 뒤 위임 2줄. `EventLog.tsx` 55 뒤 `'vote:composing',`.
    - 새 `describeVoteEvent.test.ts`(세 갈래 + 무관 이벤트), 새 `EventLog.vote.test.tsx`(`EventLog.finger.test.tsx` 선례 — 앞·사이 공백 있는 문항 행의 `code` 요소 `style.whiteSpace === 'pre-wrap'`).
- **Completion Criteria**:
  - [ ] P-V 명령 전부 exit 0, 새 knip·deps 경고 0줄
  - [ ] `grep -nE "\['vote', " packages/client/src/commandLine/interpretCommandLine.ts` 한 줄
  - [ ] 동사 표·composer 공통 구조 동결 검증: `git diff --exit-code "$MB" -- packages/client/src/commandLine/oracleVerbTable.ts packages/client/src/commandLine/useComposer.ts packages/client/src/App.tsx` exit 0
  - [ ] composer 표 구조 검증: `pnpm --filter client exec vitest run src/commandLine/composer.test.ts` exit 0
  - [ ] `wc -l < packages/client/src/components/describeEvent.ts` 출력이 800 미만
  - [ ] P-A: `composer.ts` 2, `composer.test.ts` 2, 이전 Story 값 유지, 그 밖 삭제 0
  - [ ] P-L·P-F·P-N·P-T(이 Story 행만)·P-X 통과
- **Commit**: `feat(client): 입력란 투표 줄과 문항별 선택 입력 갈래를 더한다`
  ```
  입력란 투표 동사를 인자 없이 투표 열기 명령으로 보낸다. 열기 결과로
  composer 투표 갈래가 열려 이미 투표했으면 y/n을, 아니면 문항마다
  a~g를 원본 프롬프트로 받고, 마지막 문항 뒤 확정 명령 하나를 보낸다.
  잘못된 선택과 y 외 답은 원문으로 중단하며 기존 투표를 지우지 않는다.
  첫 문항과 결과는 이벤트 로그에, 이후 문항은 입력란 힌트로 보인다.

  Refs #347
  Refs #206
  ```
