# Implementation Plan: user-finger-lookup

## Overview

원본 `사용자정보`(`pfinger`, `legacy/muhan/src/command11.c:394-467`)를 이식한다. 입력란 `<이름> 사용자정보`가 와이어 명령 `finger:lookup`을 보내면, 서버가 라이브 레지스트리(접속 중)와 캐릭터 저장소(비접속)를 원본 판정 순서(F1~F12·F14)대로 따져 `finger:result` 또는 원문 거부를 돌려주고, 클라이언트가 원본 줄 형식(머리 줄 오른쪽 맞춤, ctime)으로 그린다. 비접속 캐릭터의 "마지막 접속시간"은 새 캐릭터 선택 필드 `lastSeenAtMs`(스냅샷마다 찍는 벽시계 epoch ms)에서 읽고, 편지 줄은 우편 저장소의 가장 최근 `sentAt`에서 읽는다. 구현 Story 4개(저장 계층 → 와이어 → 서버 흐름 → 클라이언트)와 기준 문서 Story 1개로 나눈다. 의존 순서상 앞 Story만으로도 빌드·테스트가 초록인 상태를 유지한다(와이어만 있고 핸들러가 없으면 `unknown_type`, 핸들러만 있고 입력란이 없으면 passthrough).

## Spec Reference

> Based on: `docs/topics/user-finger-lookup/spec.md` (확정 커밋 342fd851, 이 계획에서 수정하지 않는다)
> Decisions: `docs/topics/user-finger-lookup/spec-decisions.md`

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행한다. glob 인자는 모두 작은따옴표로 감싼다.

### P-0 기준점과 도우미

```bash
git fetch origin
MB=$(git merge-base origin/develop HEAD)
# 추가 줄만 뽑는다(파일 머리 '+++' 제외). 경로 인자를 받는다.
added() { git diff -U0 "$MB" -- "$@" | grep -E '^\+[^+]' ; }
```

- 새 파일은 만들자마자 `git add -N <path>`로 의도 추가해 `git diff "$MB"`·`--numstat`에 잡히게 한다.
- 로컬 기록은 `docs/_local/topics/user-finger-lookup/`(git-ignored)에 둔다.

### P-L 줄 수 상한

- 첫 Story 시작 전에 아래 표의 기존 파일마다 `MB` 시점 줄 수 B를 잰다: `git show "$MB:<path>" | wc -l` → `docs/_local/topics/user-finger-lookup/line-baseline.txt`(한 줄에 `<path> <B>`).
- 각 Story 커밋 전 `wc -l <path>`가 B + N 이하인지 확인한다. N은 스펙 §3.8 표를 그대로 쓰고, 아래 "조정" 표시 행만 이 계획 값(스펙과 다른 판단 — 사유 병기)을 쓴다.
- 모든 새 파일은 400줄 미만, 기존 파일은 800줄 미만을 유지한다.

| 파일 | N | Story | 비고 |
|---|---|---|---|
| `packages/shared/src/schema/character.ts` | +3 | 1 | |
| `packages/server/src/world/markCharacterDirty.ts` | +≤6 | 1 | |
| `packages/server/src/world/markCharacterDirty.test.ts` | +≤30 | 1 | |
| `packages/server/src/repo/characterRepository.ts` | +≤30 | 1 | 순증가 기준 |
| `packages/server/src/repo/mailRepository.ts` | +≤12 | 1 | |
| `packages/server/src/ws/liveWorldWiring.ts` | +≤9 | 1·3 | **조정**(스펙 +≤5). 237행에 셋째 인자를 넣으면 102자라 prettier(printWidth 100)가 5줄로 나눈다(+4). import +1, Story 3 패스스루(필드 JSDoc+필드 2, 반환 1) +3 |
| `packages/server/src/ws/itemCommandDeps.ts` | +≤6 | 1 | **조정**(스펙 +≤2). 90행도 같은 이유로 5줄(+4), import +1 |
| `packages/shared/src/protocol/commands.ts` | +3 | 2 | |
| `packages/shared/src/protocol/events.ts` | +3 | 2 | |
| `packages/shared/src/protocol/index.ts` | +≤8 | 2 | |
| `packages/shared/src/protocol/version.ts` | +≤5 | 2 | **조정**(스펙 ±0). 값 줄은 ±0이지만 머리 주석 이력에 69 단락(4줄 + 빈 주석 줄)을 더한다 — 65~68 선례 |
| `packages/shared/src/protocol/version.test.ts` | ±0 | 2 | |
| `packages/shared/src/protocol/index.test.ts` | ±0 | 2 | |
| `packages/client/src/components/combatLogFilter.ts` | +2 | 2 | |
| `packages/client/src/transport/errorLifetime.ts` | +2 | 2 | |
| `packages/client/src/components/combatLogFilter.test.ts` | +≤10 | 2 | |
| `packages/client/src/components/streamChannel.test.ts` | +1 | 2 | |
| `packages/client/src/transport/errorLifetime.test.ts` | +1 | 2 | |
| `packages/server/src/ws/liveWorldWiringBundle.ts` | +≤6 | 3 | |
| `packages/server/src/ws/commandRegistryDeps.ts` | +3 | 3 | |
| `packages/server/src/ws/router.ts` | +≤8 | 3 | |
| `packages/server/src/index.ts` | +2 | 3 | |
| `packages/server/src/ws/mongoSocketHarness.testutil.ts` | +≤6 | 3 | |
| `packages/client/src/commandLine/interpretCommandLine.ts` | +2 | 4 | |
| `packages/client/src/components/describeEvent.ts` | +≤3 | 4 | 800 미만 유지 |
| `packages/client/src/components/legacyPad.ts` | +5 | 4 | |
| `packages/client/src/components/EventLog.tsx` | +1 | 4 | |
| `docs/specs/transport-protocol.md` | +2 | 5 | 새 직전 행 1 + 변경 이력 1 |

### P-A 추가 전용

- 각 Story 커밋 전 `git diff --numstat "$MB"`의 삭제 열(둘째 열)이 아래 표의 파일을 빼고 모두 `0`이다. 표의 파일은 삭제 수가 기대값(또는 상한) 이하이고, 삭제된 줄이 "바뀌는 줄" 범위 안에 있다(`git diff -U0 "$MB" -- <path>`의 hunk 머리 `@@ -a,b` 범위로 확인).
- 바꾼 줄만 prettier 형식으로 맞춘다. 파일 전체 포맷은 하지 않는다(무관한 줄 삭제가 P-A에 잡힌다).

| 파일 | 기대 삭제 | Story | 바뀌는 줄 (develop 342fd851 기준, MB에서 다시 확인) |
|---|---|---|---|
| `packages/server/src/world/markCharacterDirty.ts` | **0** | 1 | `createMarkCharacterDirty` 시그니처는 219행 `now?: () => number,` 뒤에 `wallNowMs?: () => number,` 한 줄을 **삽입**하고, 224행 뒤에 스탬프 한 줄을 삽입한다. 215행 JSDoc도 고치지 않고 뒤에 줄을 더한다 |
| `packages/server/src/ws/liveWorldWiring.ts` | 1 | 1 | 237행 `createMarkCharacterDirty(bundle.markDirty, bundle.now)` 호출 |
| `packages/server/src/ws/itemCommandDeps.ts` | 1 | 1 | 90행 `markCharacterDirtyRelocating: createMarkCharacterDirty(bundle.markDirtyRelocating, bundle.now),` |
| `packages/server/src/repo/characterRepository.ts` | 2~14 | 1 | `findActiveByName` 본문 106-119행만(후보 생성·조회를 비공개 도우미로 옮김). 98-105행 JSDoc·시그니처와 120행 닫는 괄호는 그대로 |
| `packages/server/src/world/markCharacterDirty.test.ts` | 0 | 1 | `EXPECTED_KEYS`는 한 줄에 한 키라 567행 뒤 삽입만 |
| `packages/shared/src/protocol/version.ts` | 1 | 2 | 96행 값 |
| `packages/shared/src/protocol/version.test.ts` | 2 | 2 | 5행 테스트 이름, 6행 단언 |
| `packages/shared/src/protocol/index.test.ts` | 1 | 2 | 97행 단언 |
| `docs/specs/transport-protocol.md` | 2 | 5 | 31행 `PROTOCOL_VERSION = 68` 값, 33행 `- 직전 bump(67 → 68 …`의 맨 앞 단어 |
| `docs/specs/help-welcome.md` | ≤3 | 5 | 3행(`사용자정보` 후속 토픽 서술), 177행(범위 밖 항목), 190행(관련 문서) |
| `docs/specs/mail.md` | 1 | 5 | 13행 예약 문장 |
| `docs/specs/command-line-verbs.md` | 2 | 5 | 148행 남는 passthrough 표 #347 행, 154행 |

### P-F 동결

각 Story 커밋 전 아래 경로마다 `git diff --exit-code "$MB" -- <path>`가 exit 0이다. 첫 Story 시작 전 경로마다 `git ls-tree "$MB" -- <path>`가 한 줄을 내는지 확인하고, 비면 `MISSING <path>`로 기록해 보고한 뒤 멈춘다(계획 작성 시점에 17개 모두 develop 작업 트리에 있음을 확인했다).

- `packages/server/src/ws/fsm/sessionFsm.ts`
- `packages/server/src/ws/plugin.ts`
- `packages/server/src/world/liveCharacterEntry.ts`
- `packages/server/src/world/worldClock.ts`
- `packages/server/src/character/timerShift.ts`
- `packages/server/src/info/whoList.ts` (import만)
- `packages/server/src/ws/handlers/infoCommand.ts`
- `packages/server/src/ws/handlers/infoWhoCommand.ts`
- `packages/server/src/ws/mailNoticeWiring.ts`
- `packages/server/src/mail/mailStore.ts`
- `packages/server/src/mail/mailService.ts`
- `packages/client/src/commandLine/oracleVerbTable.ts`
- `packages/client/src/components/describeMailEvent.ts` (`formatCtime` import만)
- `packages/server/src/ws/infoDeps.ts` (`systemWallClockMs` import만 — 계획 추가)
- `packages/server/src/bank/bankLane.ts` (`createBankLane` 재사용만 — 계획 추가)
- `packages/server/src/combat/constants.ts` (`SUB_DM`·`DM` import만 — 계획 추가)
- `packages/shared/src/naming/characterLabels.ts` (`raceLabel`·`classLabel` import만 — 계획 추가)
- `docs/topics/user-finger-lookup/spec.md`, `docs/topics/user-finger-lookup/spec-decisions.md`

### P-G 금지 패턴 (추가 줄 한정)

각 Story 커밋 전 실행한다. 모두 "출력 0, exit 1"이 기대값이다.

```bash
added 'packages' | grep -E 'console\.(log|debug)'
added 'packages' | grep -E ':\s*any\b|as any\b'
added 'packages/server/src' ':(exclude)*.test.ts' ':(exclude)*.testutil.ts' | grep -E 'Date\.now\(\)'
added 'packages/server/src/finger' 'packages/server/src/ws/handlers/finger.ts' 'packages/server/src/ws/fingerDeps.ts' | grep -E 'saveNow|peekPending'
added 'packages/server/src/repo/mailRepository.ts' | grep -E 'createIndex'
added 'packages' | grep -E '읽지 않은 편지|자살신청'
```

- 셋째 줄: 벽시계는 `systemWallClockMs` 한 출처만 쓴다(스펙 §3.2). `Date.now()`를 새로 쓰지 않는다.
- 넷째 줄: D4 — 즉시 저장·보류 스냅샷 읽기를 하지 않는다.
- 다섯째 줄: D6 — 새 인덱스 없음.
- 여섯째 줄: D7·D11 — F13·F8 문구를 이식하지 않는다.
- Story 3 추가 검사(조회 이름을 로그에 싣지 않음, §3.5-3): `added 'packages/server/src/finger' 'packages/server/src/ws/handlers/finger.ts' | grep -E 'logger\.(error|warn|info)\(.*\bname\b'` → 출력 0, exit 1.

### P-T 기존 테스트 수정 허용 목록

아래만 기존 테스트 파일의 줄을 바꾸거나 더할 수 있다. 그 밖의 기존 테스트 파일에는 줄을 더하지도 고치지도 않는다(새 테스트는 새 파일 또는 아래 "추가만" 행).

| 파일 | 허용 범위 | Story |
|---|---|---|
| `packages/server/src/world/markCharacterDirty.test.ts` | `EXPECTED_KEYS`에 `'lastSeenAtMs'` 한 줄(`'hpMaxBonus'`와 `'lastSeenTick'` 사이) + 스탬프 describe(477) 뒤 새 describe 추가만 | 1 |
| `packages/shared/src/protocol/version.test.ts` | 테스트 이름·단언 2줄 | 2 |
| `packages/shared/src/protocol/index.test.ts` | 97행 번호 단언 1줄 | 2 |
| `packages/client/src/components/combatLogFilter.test.ts` | EXPECTED 133 뒤 1줄, FIXTURES 593 뒤 `finger:result` 픽스처 1개 | 2 |
| `packages/client/src/components/streamChannel.test.ts` | EXPECTED `'forge:composing'`(60) 앞 1줄 | 2 |
| `packages/client/src/transport/errorLifetime.test.ts` | 해제 목록 `'progress:statUpgraded'`(63) 뒤 1줄 | 2 |

**스탬프 영향 분석(스펙 위험 항목)** — 프로덕션 조립 두 곳(`liveWorldWiring.ts:237`·`itemCommandDeps.ts:90`)에 `systemWallClockMs`를 직접 넘기므로 `createLiveWorldWiring`을 쓰는 모든 테스트(49개 파일)의 캐릭터 스냅샷에 `lastSeenAtMs`(실시각)가 생긴다. 계획 작성 시 grep 결과:

- 와이어링 경유 스냅샷 단언은 모두 `expect.objectContaining`·`toHaveProperty`·`toMatchObject`·필드 단위(`combatWiring.test.ts:207·234·258`, `aliasLiveWorld.integration.test.ts:152`, `liveWorldWiring.test.ts:189·210`, `itemCommandDeps.test.ts:77·83·201·209`, `liveWorldWiring.timerShift.test.ts:234-238`, `classChangeLiveWorld.integration.test.ts`의 `savedA()`는 `class·level·experience` pick)라 영향이 없다.
- 저장 문서 전체 `toEqual` 비교는 와이어링 밖(`devSeedCharacter.integration.test.ts:95·105`, `sessionAuthAssembly.integration.test.ts:182`, `characterRepository.test.ts:506`)이거나 스탬프 없는 자체 seam(`reconnectRevert.settleFailure.regression.test.ts:104`의 `createMarkCharacterDirty(…)` 1인자)이라 영향이 없다.
- 셋째 인자를 주지 않는 테스트 조립(`trainHandler.testutil.ts`·`move.test.ts`·`bankGoldCoordinator.*` 등 30여 곳)은 키를 만들지 않는다.
- **감시 1순위**: `reconnectRevert.regression.test.ts:417` `expect(live.character).toEqual({ ...h.docs.get(CHAR), lastSeenTick: 0 })`. 이 케이스는 characters write가 영구 실패로 폐기돼 저장 문서에 스탬프가 없고 hydrate도 그 문서를 쓰므로 양쪽 모두 키가 없어 통과할 것으로 본다. 같은 파일의 다른 케이스도 hydrate 원천과 비교 문서가 같다.
- 결론: 위 허용 목록에 스탬프 때문에 더할 테스트는 없다. 예상과 달리 깨지면 아래 P-X를 따른다.

### P-X 목록 밖 실패

P-T 목록 밖 기존 테스트가 실패하면 그 테스트를 고치지 않는다. 구현을 되돌리지도 커밋하지도 않고 멈춘 뒤, 실패한 테스트 이름·단언·원인 추정(특히 스탬프가 원인인지)을 보고한다.

### P-V 재번호 (병행 `item-trade-command`, #343 교환)

두 토픽 모두 PROTOCOL 69로 진행한다. 나중에 병합하는 쪽이 develop을 병합한 뒤 develop 값 + 1(70)로 다시 매긴다. 고칠 곳은 다음뿐이다.

- `packages/shared/src/protocol/version.ts` — 값, 머리 주석의 이 토픽 단락 번호("69 — user-finger-lookup" → 70, "병합 직전 develop 값(68)" → 69).
- `packages/shared/src/protocol/version.test.ts` — 테스트 이름·단언 2줄(기대 삭제 2 유지).
- `packages/shared/src/protocol/index.test.ts` — 번호 단언 1줄.
- `docs/specs/transport-protocol.md` — 31행 값. 상단 bump 목록: develop에서 온 상대 토픽의 "직전 bump(68 → 69 …)" 행은 **맨 앞 단어만** "그 전 bump"로 바꾸고, 이 토픽 행을 "직전 bump(69 → 70, 프로토콜 v70)…"으로 그 **위에** 둔다. 아래 변경 이력 목록은 기존 줄을 모두 보존하고 이 토픽 줄을 `69→70`으로 맨 끝에 둔다.

### P-B 상단 bump 세 줄 검사 (Story 5, 재번호 뒤에도)

```bash
F=docs/specs/transport-protocol.md
# ① 상단 bump 행 수 = MB의 행 수 + 1
[ "$(grep -cE '^- (직전|그 전) bump' "$F")" -eq "$(( $(git show "$MB:$F" | grep -cE '^- (직전|그 전) bump') + 1 ))" ]
# ② '직전' 행은 정확히 1개
[ "$(grep -cE '^- 직전 bump' "$F")" -eq 1 ]
# ③ 둘째 bump 행 = MB의 직전 행에서 맨 앞 단어만 바꾼 원문
[ "$(grep -E '^- (직전|그 전) bump' "$F" | sed -n 2p)" = "$(git show "$MB:$F" | grep -E '^- 직전 bump' | sed 's/^- 직전 bump/- 그 전 bump/')" ]
```

세 줄 모두 exit 0이다.

### P-M develop 병합

develop 병합이 필요하면 Story 경계(작업 트리 깨끗)에서만 `git merge --no-commit origin/develop`으로 병합하고 충돌을 정리한 뒤 병합 커밋을 만든다. 병합 뒤 P-0의 `MB`를 다시 계산하고 P-L의 B를 다시 잰다(`line-baseline.txt` 덮어쓰기). 상대 토픽이 먼저 병합됐으면 P-V를 적용한다. 스펙 §3.9의 겹치는 자리(`character.ts` 끝, `EXPECTED_KEYS`, union·등록 끝, 이벤트 전수 표)는 양쪽 줄을 모두 남긴다.

### 검증 명령

각 Story 커밋 전 루트에서 `pnpm type-check`, `pnpm lint`, `pnpm test`가 모두 exit 0이다(실 Mongo 테스트 포함).

## Story List

### [x] Story 1: 마지막 접속 벽시계 필드·스냅샷 스탬프와 사용자정보 조회 저장소

- **Type**: tdd
- **Goal**: 캐릭터 스냅샷마다 벽시계 `lastSeenAtMs`를 찍어 저장하고, 이름으로 조회 프로필을 찾는 캐릭터 저장소 메서드와 가장 최근 편지 시각 조회, 둘을 묶은 `FingerStore`를 만든다(G2, §3.2·§3.3, D2~D4·D6).
- **Tasks**:
  - [x] T1.1 — Add optional lastSeenAtMs field to characterSchema after lastSeenTick
    - `packages/shared/src/schema/character.ts` 221행 뒤에 스펙 §3.2 주석 2줄 + `lastSeenAtMs: z.int().min(0).optional(),`(+3). `schemaVersion` 8 유지.
    - 새 테스트 `packages/shared/src/schema/character.lastSeenAtMs.test.ts`: 키 부재 통과(키가 생기지 않음), 0·양의 정수 통과, 음수·소수·문자열·`NaN` 거부, `characterPatchSchema`(서버 `repo/characterSchemas.ts`는 `partial()` 파생)에서도 같은 범위 — 서버 쪽 검증은 Story 1의 서버 테스트 파일에서 한다.
  - [x] T1.2 — Stamp lastSeenAtMs in createMarkCharacterDirty via optional wallNowMs
    - `packages/server/src/world/markCharacterDirty.ts`: 219행 뒤 `wallNowMs?: () => number,` 삽입, 224행 뒤 `if (wallNowMs !== undefined) snapshot.lastSeenAtMs = wallNowMs()` 삽입, JSDoc에 한 줄 추가. 기존 줄 삭제 0.
    - `markCharacterDirty.test.ts`: `EXPECTED_KEYS`에 `'lastSeenAtMs'`(567행 뒤), 스탬프 describe 뒤 새 describe — 주입 시 스냅샷마다 호출 시점 값, 라이브 객체에 키를 만들지 않음, 라이브 기존 값 유지·스냅샷만 덮음, 미주입이면 키 없음, `now`와 함께 주입하면 두 키가 모두 실림, 스탬프된 스냅샷이 `characterPatchSchema` 통과.
  - [x] T1.3 — Pass systemWallClockMs to the two production createMarkCharacterDirty calls
    - `ws/liveWorldWiring.ts:237`과 `ws/itemCommandDeps.ts:90`에 셋째 인자 `systemWallClockMs`(`./infoDeps.js`에서 import). 두 파일 모두 바꾼 줄만 prettier 형식.
    - 새 테스트 `packages/server/src/ws/lastSeenAtStamp.test.ts`: `createLiveWorldWiring`의 `markCharacterDirty`·`lifecyclePort.onSessionEnd` 스냅샷과 `assembleItemCommandDeps(...).markCharacterDirtyRelocating` 스냅샷이 `lastSeenAtMs`를 싣고 값이 호출 전후 `Date.now()` 사이(경계 포함)다. 기존 `liveWorldWiring.test.ts`·`itemCommandDeps.test.ts`는 고치지 않는다.
  - [x] T1.4 — Extract name-candidate lookup and add findFingerProfileByName
    - `repo/characterRepository.ts`: 후보 [첫 ASCII 대문자화, 원문, ASCII 소문자화] 생성·`$in` 조회·우선순위 선택을 비공개 `findByNameCandidates(name, projection)`로 옮기고 `findActiveByName`이 쓴다(반환은 바이트 단위로 같다). 새 `findFingerProfileByName(name)`은 프로젝션 `{_id, name, class, race, lastSeenAtMs, lastSeenTick}`을 쓰고 결과를 `characterSchema.pick({_id, name, class, race, lastSeenAtMs, lastSeenTick})` 경계 스키마로 검증한다. 반환 타입은 저장소 파일 안에서 `z.infer`로 정의한다(`finger/`를 import하지 않는다).
    - 새 실 Mongo 테스트 `packages/server/src/repo/characterRepository.finger.test.ts`(기존 `characterRepository.test.ts` 설정 선례): 후보 우선순위(`Kim`·`kim` 공존), 삭제 캐릭터 제외, 반환 키 집합이 정확히 6개 이하(없는 선택 키는 키 부재), `lastSeenAtMs` 없는 구버전 문서, 빈 이름 거부, `findActiveByName` 회귀 없음(같은 입력에 대해 `{_id, name}` 결과가 리팩터 전과 같은 표).
  - [x] T1.5 — Add MailRepository.latestSentAt using the existing index in reverse
    - `repo/mailRepository.ts` `hasLetters`(125-130) 뒤: `this.filterFor(recipientId)`로 검증 후 `findOne(filter, { sort: { sentAt: -1, _id: -1 }, projection: { sentAt: 1 } })`, 없으면 `null`, 있으면 `sentAt.getTime()`. 새 인덱스 없음.
    - 새 실 Mongo 테스트 `packages/server/src/repo/mailRepository.latestSentAt.test.ts`: 빈 우편함 `null`, 셋 중 가장 큰 `sentAt`, 같은 `sentAt` 두 통이면 `_id` 큰 쪽의 시각, 다른 받는 사람 편지 무시, 빈 `recipientId` 거부, `explain`의 승자 계획이 `{recipientId:1, sentAt:1, _id:1}` 인덱스 스캔(`IXSCAN`)이다.
  - [x] T1.6 — Create FingerStore bundling profile and latest mail lookups
    - 새 `packages/server/src/finger/fingerStore.ts`(< 50줄): 스펙 §3.3의 `FingerProfile`·`FingerStore` 인터페이스와 `createFingerStore(characters, mails)` — `findProfileByName` → `findFingerProfileByName`, `latestMailAt` → `latestSentAt` 위임. 생성자 인자는 두 저장소의 필요한 메서드만 `Pick`한 타입.
    - 새 테스트 `finger/fingerStore.test.ts`: 위임·반환 그대로, 저장소 reject 전파.
- **Completion Criteria**:
  - [x] `pnpm type-check`, `pnpm lint`, `pnpm test` 모두 exit 0
  - [x] T1.1~T1.6의 새 테스트 파일이 모두 존재하고 통과한다(`git diff --name-only --diff-filter=A "$MB"`에 6개 새 테스트·`fingerStore.ts`가 보인다)
  - [x] P-A: `markCharacterDirty.ts`·`markCharacterDirty.test.ts`·`mailRepository.ts`·`character.ts` 삭제 0, `liveWorldWiring.ts`·`itemCommandDeps.ts` 삭제 1, `characterRepository.ts` 삭제 2~14이고 모두 MB 기준 106-119행 범위, 그 밖 파일 삭제 0
  - [x] `findActiveByName` 동작 보존 검증: 기존 `characterRepository.test.ts`가 수정 없이 통과(`git diff --exit-code "$MB" -- packages/server/src/repo/characterRepository.test.ts` exit 0)
  - [x] 스냅샷 스탬프 미주입 조립 보존 검증: `git diff --exit-code "$MB" -- packages/server/src/ws/liveWorldWiring.test.ts packages/server/src/ws/itemCommandDeps.test.ts packages/server/src/ws/handlers/trainHandler.testutil.ts` exit 0이고 테스트가 통과
  - [x] `added 'packages/server/src/ws/liveWorldWiring.ts' 'packages/server/src/ws/itemCommandDeps.ts' | grep -cE 'systemWallClockMs'` 출력이 4(각 파일 import 1 + 호출 인자 1)
  - [x] P-L(해당 행)·P-F·P-G·P-T(이 Story 행만)·P-X 통과
- **Done**: 9fe7d44c80af5eaf72c0f294d46537b3e553433a
- **Commit**: `feat(server): 마지막 접속 벽시계 시각을 저장하고 사용자정보 조회 저장소를 더한다`
  ```
  캐릭터 스냅샷마다 벽시계 epoch ms를 선택 필드 lastSeenAtMs로 찍는다.
  lastSeenTick과 같은 소유 규칙이며 스키마 버전과 backfill은 바꾸지 않는다.
  이름으로 조회 프로필을 찾는 캐릭터 저장소 메서드와 받는 사람 앞
  가장 최근 편지 시각 조회를 더하고 FingerStore로 묶는다.

  Refs #347
  Refs #206
  ```

### [x] Story 2: 사용자정보 와이어 명령·이벤트와 클라이언트 전수 분류

- **Type**: tdd
- **Goal**: `finger:lookup` 명령·`finger:result` 이벤트·원문 문구 표 `FINGER_TEXT`를 공유 프로토콜에 더하고 PROTOCOL을 69로 올리며, 이벤트 전수 표(클라이언트 `combatLogFilter`·`errorLifetime`과 그 테스트, `streamChannel` 테스트)에 분류 행을 넣어 type-check를 지킨다(G3 와이어, §3.6, D14·D15).
- **Tasks**:
  - [x] T2.1 — Create fingerCommands.ts with FINGER_TEXT and finger:lookup schema
    - 새 `packages/shared/src/protocol/fingerCommands.ts`(< 60줄): `FINGER_TEXT`(스펙 §3.6 표 10개 키, 항목마다 원본 줄 번호 주석; `internal`은 `'사용자 정보를 처리할 수 없습니다'`, `busy`는 `'사용자 정보를 찾고 있습니다. 잠시 후 다시 하세요.'`), `fingerLookupCommandSchema = z.strictObject({ type: z.literal('finger:lookup'), name: z.string().max(CHARACTER_NAME_MAX).refine(t => !containsForbiddenNameChars(t)), id: z.string().optional() })` — 빈 문자열 허용(서버 F1). `id` 형식은 메모 명령 스키마의 `id` 정의를 그대로 따른다.
    - 새 테스트 `fingerCommands.test.ts`: 빈 이름·40자 통과, 41자·금지 문자·모르는 키 거부, `id` 선택, `FINGER_TEXT` 값이 스펙 표와 문자 단위로 같음(표 테스트).
  - [x] T2.2 — Create fingerEvents.ts with the finger:result strict schema
    - 새 `packages/shared/src/protocol/fingerEvents.ts`(< 50줄): 스펙 §3.6 형태. `name` 1~40자 길이만(금지 문자 검사 없음 — `mail:letters.sender` 선례), `race`·`class` 정수, `presence`는 `kind` 판별 union(`online` | `offline{lastSeenAt: int>=0 | null}`), `mail`은 `none` | `arrived{at: int>=0}` | `null`.
    - 새 테스트 `fingerEvents.test.ts`: 세 갈래 조합 통과, 모르는 키·음수 시각·소수·`presence` 누락·`mail` 누락 거부, 금지 문자가 든 저장 이름도 통과(#338 선례).
  - [x] T2.3 — Register finger schemas in command and event unions and re-export
    - `commands.ts`: import(31 뒤) 1 + union `statUpgradeCommandSchema`(577) 뒤 주석 1 + 항목 1. `events.ts`: import(62 뒤) + union(648 뒤) 같은 방식. `index.ts` 280 뒤 재노출(`FINGER_TEXT`·스키마·타입).
    - `clientCommandSchema`·`serverEventSchema` 파싱 확인은 위 새 테스트 파일에서 한다(기존 union 테스트는 고치지 않는다).
  - [x] T2.4 — Bump PROTOCOL_VERSION to 69 with the history paragraph
    - `version.ts`: 95행(`*/`) 앞에 빈 주석 줄 + 69 단락("user-finger-lookup: 사용자정보 명령 finger:lookup과 이벤트 finger:result. 판별 union variant 추가로 구버전이 거부한다. 병합 직전 develop 값(68) + 1이며, 앞서면 develop + 1로 다시 매긴다(D15).") 삽입, 96행 값 69.
    - `version.test.ts` 5·6행(이름 "…버전은 69이다", `toBe(69)`), `index.test.ts:97` `toBe(69)`.
  - [x] T2.5 — Classify finger:result in client exhaustive event tables
    - `combatLogFilter.ts` 166 뒤 `'finger:result': false`(+주석 1), `errorLifetime.ts` 94 뒤 `'finger:result': true`(+주석 1). `streamChannel.ts`는 희소 표 기본값 `'game'`이라 고치지 않는다.
    - 테스트: `combatLogFilter.test.ts` EXPECTED 133 뒤 `'finger:result': false`, FIXTURES 593 뒤 유효한 `finger:result` 픽스처 1개(`presence: {kind:'online'}`, `mail: {kind:'none'}`); `streamChannel.test.ts` 60행 앞 `'finger:result': 'game'`; `errorLifetime.test.ts` 63 뒤 `'finger:result'`.
- **Completion Criteria**:
  - [x] `pnpm type-check`, `pnpm lint`, `pnpm test` 모두 exit 0
  - [x] `grep -nE 'PROTOCOL_VERSION = 69$' packages/shared/src/protocol/version.ts` 한 줄, `grep -nE 'toBe\(69\)' packages/shared/src/protocol/version.test.ts packages/shared/src/protocol/index.test.ts` 두 줄
  - [x] 버전 이력 보존 검증: `git diff -U0 "$MB" -- packages/shared/src/protocol/version.ts | grep -E '^-[^-]'` 출력이 `-export const PROTOCOL_VERSION = 68` 한 줄뿐(67·68 단락 삭제 없음)
  - [x] P-A: `version.ts` 1, `version.test.ts` 2, `index.test.ts` 1, 그 밖 삭제 0
  - [x] `git diff --exit-code "$MB" -- packages/client/src/components/streamChannel.ts` exit 0
  - [x] `finger:lookup`은 서버에 아직 등록되지 않는다: `grep -rn "'finger:lookup'" packages/server/src --include='*.ts'` exit 1, 출력 없음
  - [x] P-L·P-F·P-G·P-T(이 Story 행만)·P-X 통과
- **Done**: e901bfbd80a178e8b37486de58b436aa139fac36
- **Commit**: `feat(shared): 사용자정보 조회 명령과 결과 이벤트를 와이어에 더한다`
  ```
  finger:lookup 명령과 finger:result 이벤트, 원문 문구 표 FINGER_TEXT를
  공유 프로토콜에 더한다. 판별 union variant가 늘어 구버전이 거부하므로
  프로토콜 버전을 한 단계 올린다. 클라이언트 이벤트 전수 분류 표에
  결과 이벤트를 비전투·오류 해제로 분류한다.

  Refs #347
  Refs #206
  ```

### [x] Story 3: 사용자정보 원본 판정·조회 흐름과 서버 등록

- **Type**: tdd
- **Goal**: 순수 판정(`fingerRules`), 조회 흐름(`fingerService`), 핸들러·deps·레인을 만들고 라이브 월드 묶음 → 라우터 → 부팅 조립까지 연결해 `finger:lookup`이 원본 판정 순서·문구대로 응답한다(G1, §3.4·§3.5, D1·D3·D5·D7~D11·D16).
- **Tasks**:
  - [x] T3.1 — Implement judgeFingerOnline, judgeFingerOffline, resolveLastSeenAt
    - 새 `packages/server/src/finger/fingerRules.ts`(< 90줄): 스펙 §3.4 그대로. `SUB_DM`·`DM`은 `combat/constants.ts`. `resolveLastSeenAt` 하한 상수 `1_765_000_000`(D5)을 이름 붙은 상수로 둔다.
    - 새 테스트 `finger/fingerRules.test.ts`: T3~T5·T7~T12 행(원본 줄 번호를 이름에), 전수 대조 — 원본 C 조건식을 그대로 옮긴 오라클과 관찰자 class 0~12 × 대상 class 0~12 × `dmInvisible`(없음·false·true) 507조합(online), 169조합(offline) 비교. `resolveLastSeenAt` 경계: `lastSeenAtMs` 0·있음, 없고 `lastSeenTick` 1_764_999_999·1_765_000_000·그 이상, 둘 다 없음 → `null`.
  - [x] T3.2 — Implement lookupFinger service following spec section 3.5 step 2
    - 새 `packages/server/src/finger/fingerService.ts`(< 110줄): 관찰자 라이브 재확인(없으면 송신 0) → `findWhoTarget(liveRegistry.list(), name, e => e.character.name)` → 못 찾으면 `store.findProfileByName` → `null`이면 `noSuchUser` → 찾았는데 `_id`가 레지스트리에 있으면 접속 갈래(D10) → 접속: `forbidden`/`disguise`(`mail: null`, 편지 조회 없음)/`show` → 비접속: `forbidden`/`show` → 편지 줄 `latestMailAt` → `sendToCharacter`로 `finger:result`. 거부는 `error{rule_rejected, 원문}` + 명령 `id` 반향.
    - 결과의 `name`·`race`·`class`는 접속 갈래는 라이브 캐릭터, 비접속 갈래는 프로필에서 읽는다.
  - [x] T3.3 — Create finger handler with dedicated lane and assembleFingerDeps
    - 새 `ws/handlers/finger.ts`(< 80줄, `ws/handlers/memo.ts` 구조): 동기 — 라이브 없음 `error{internal, FINGER_TEXT.internal}`, `name === ''` → `error{rule_rejected, FINGER_TEXT.needName}`(레인 미사용), 그 밖 레인 투입 후 `undefined`, 포화 → `error{rule_rejected, FINGER_TEXT.busy}`. 저장소 오류 → `logger.error({ err, characterId, type })`(조회 이름 미포함) + `error{internal, FINGER_TEXT.internal}`.
    - 새 `ws/fingerDeps.ts`(< 50줄): `assembleFingerDeps(castDeps, store)` — `store`가 없으면 `undefined`, 있으면 `createBankLane` 새 인스턴스(진행 1 + 대기 4)와 `liveRegistry`·`sendToCharacter`·`logger`를 시전 deps 참조 그대로.
    - 새 테스트 `ws/handlers/finger.test.ts`(400줄 넘으면 `finger.lane.test.ts`로 나눈다): 스펙 §3.10 T1~T16 표(T1 저장소 호출 0, T7 편지 조회 0, T15 `kim`→`Kim` online, T16 비접속 조회 대기 중 대상 레지스트리 등록 → online 판정), 레인 포화(진행 1 + 대기 4 뒤 6번째 `busy`), 레인 차례에 관찰자 라이브 없음 → 송신 0, 저장소 reject → `error{internal}` + 로그 컨텍스트에 조회 이름 없음, 거부 `id` 반향, 결과 이벤트에 `correlationId` 없음.
  - [x] T3.4 — Wire fingerStore through bundle, wiring, registry deps, router, boot
    - `liveWorldWiringBundle.ts` `memoStore?`(101) 뒤 JSDoc + `readonly fingerStore?: FingerStore`. `liveWorldWiring.ts` 154 뒤 패스스루 필드, 546 뒤 `fingerStore: bundle.fingerStore`. `commandRegistryDeps.ts` import + Pick `'fingerStore'` + `finger: assembleFingerDeps(wiring.castDeps, wiring.fingerStore)`(117 뒤). `router.ts` import + 선택 묶음 `finger?: FingerHandlerDeps` + `if (deps?.finger !== undefined) registry.set('finger:lookup', createFingerHandler(deps.finger))`(memo·statUpgrade 등록 뒤). `index.ts` import + `fingerStore: createFingerStore(characters, mails)`(199 뒤).
    - `mongoSocketHarness.testutil.ts`: `buildMongoSocketApp` 마지막 인자 `finger?: { readonly store: FingerStore }`와 묶음 spread 1줄(memo 선례).
    - 새 테스트 `ws/router.finger.test.ts`(`router.memo.test.ts` 선례): 묶음에 `fingerStore`가 없으면 `finger`가 `undefined`이고 `finger:lookup` 미등록, 있으면 참조 그대로 등록.
  - [x] T3.5 — Add real socket and Mongo integration test for finger lookup
    - 새 `ws/fingerLiveWorld.integration.test.ts`(`memoLiveWorld.integration.test.ts` 하네스): ① A·B 접속 → A `finger:lookup{name: B}` → `presence.online`, `mail.none` ② B가 `session:quit`로 종료(link-dead 유예가 아닌 레지스트리 해제 — D10) → 하네스 저장 flush 대기 → A 조회 → `offline`, `lastSeenAt`이 종료 직전·직후 `Date.now()` 사이 ③ A가 B에게 편지를 보낸 뒤 조회 → `arrived.at` = 저장된 편지 `sentAt.getTime()` ④ `lastSeenAtMs` 없이 `lastSeenTick: 1_765_000_123`만 있는 문서 직접 삽입 → `lastSeenAt` = `1_765_000_123_000` ⑤ `finger` 인자 없는 조립 → `error{unknown_type}`.
- **Completion Criteria**:
  - [x] `pnpm type-check`, `pnpm lint`, `pnpm test` 모두 exit 0
  - [x] 전수 대조 테스트가 507개·169개 조합을 실제로 돈다(테스트 안에서 조합 수를 `expect(count).toBe(507)`·`toBe(169)`로 단언)
  - [x] `grep -nE "registry\.set\('finger:lookup'" packages/server/src/ws/router.ts` 한 줄, `grep -nE 'createFingerStore\(characters, mails\)' packages/server/src/index.ts` 한 줄
  - [x] D4 보존 검증: P-G 넷째 줄(`saveNow|peekPending`) 출력 0, exit 1
  - [x] D14 보존 검증: `git diff --exit-code "$MB" -- packages/server/src/ws/handlers/infoCommand.ts packages/server/src/ws/handlers/infoWhoCommand.ts` exit 0
  - [x] 조회 이름 로그 금지 검증: P-G Story 3 추가 검사 출력 0, exit 1
  - [x] P-A: 이 Story가 바꾼 기존 파일 삭제 0(`liveWorldWiring.ts`는 Story 1의 1을 넘지 않음)
  - [x] P-L·P-F·P-T(이 Story에서 기존 테스트 파일 변경 없음)·P-X 통과
- **Done**: 6b6885d29549c2776b827835e0a7e9167b79a3c8
- **Commit**: `feat(server): 사용자정보 명령의 원본 판정과 조회 흐름을 연결한다`
  ```
  접속 중이면 라이브 레지스트리, 아니면 캐릭터 저장소에서 대상을 찾아
  원본 판정 순서와 문구대로 결과나 거부를 보낸다. 투명 SUB_DM 위장은
  직전 접속 시각만 보이고 편지 줄을 생략한다. 캐릭터별 전용 레인으로
  조회 적체를 막고 저장소가 있을 때만 명령을 등록한다.

  Refs #347
  Refs #206
  ```

### [x] Story 4: 입력란 사용자정보 해석과 결과 표시

- **Type**: tdd
- **Goal**: 입력란 `<이름> 사용자정보`를 `finger:lookup`으로 보내고(정상 줄은 `bad_payload`를 만들지 않음), `finger:result`를 원본 줄 형식으로 그린다(G3, §3.7, D12·D13·D17).
- **Tasks**:
  - [x] T4.1 — Add interpretFingerCommand and hook pfinger in interpretCommandLine
    - 새 `packages/client/src/commandLine/interpretFingerCommand.ts`(< 40줄): 인자 없음 → `finger:lookup{name: ''}`; 첫 인자(`parsed.args[0].word`)에 `stripForbiddenNameChars` → 비거나 40자 초과면 로컬 거부 `FINGER_TEXT.noSuchUser`, 아니면 `finger:lookup{name}`. 서수·뒤 인자 버림.
    - `interpretCommandLine.ts`: import 1 + 170행 뒤 `if (handlerName === 'pfinger') return interpretFingerCommand(parsed)`.
    - 새 테스트 `interpretFingerCommand.test.ts`(스펙 §3.7 표, 40·41자, 금지 문자만 있는 인자, 서수·두 인자) + `interpretFingerCommand.property.test.ts`(동사가 `사용자정보`인 임의 줄은 passthrough가 아니고, 명령이면 `clientCommandSchema`를 통과).
  - [x] T4.2 — Add padLegacyStart right-aligned byte-width padding
    - `components/legacyPad.ts` 끝에 `padLegacyStart(text, width)`(+5): 원본 바이트 폭으로 왼쪽 공백, 넘치면 자르지 않음.
    - 새 테스트 `components/legacyPad.start.test.ts`: `Unknown`(7바이트) → 공백 18 + 원문, `땅귀신족`(8바이트) → 공백 17, 25바이트 초과 원문 그대로.
  - [x] T4.3 — Render finger:result lines with describeFingerEvent
    - 새 `components/describeFingerEvent.ts`(< 50줄): 머리 줄 `${name} ${padLegacyStart(raceLabel(race), 25)} ${classLabel(class)}`, 둘째 줄 `FINGER_TEXT.online` 또는 `` `${FINGER_TEXT.lastSeenPrefix} ` `` + (`null` → `FINGER_TEXT.lastSeenUnknown`, 값 → `formatCtime`), 셋째 줄 `mail === null` 없음 / `none` → `noMail` / `arrived` → `newMailPrefix` + ` ` + `formatCtime(at)`. `\n`으로 잇는다. 접두 뒤 공백 1칸은 원본 `"마지막 접속시간: %s"` 형식을 따른다.
    - `describeEvent.ts`: import 1 + 272-273(`statUpgradeText`) 뒤 연결 2줄. `EventLog.tsx` `MULTILINE_EVENT_TYPES` 끝(`'world:room'` 뒤)에 `'finger:result'`.
    - 새 테스트 `describeFingerEvent.test.ts`: 세 갈래(online+none, offline 값+arrived, offline null+mail null) 전체 문자열 비교(`formatCtime`은 `Asia/Seoul`, 고정 epoch), 다른 이벤트에 `undefined`. 머리 줄 공백 보존은 새 테스트 `EventLog.finger.test.tsx`에서 `finger:result` 행의 `code` 요소 `style.whiteSpace === 'pre-wrap'`으로 확인.
- **Completion Criteria**:
  - [x] `pnpm type-check`, `pnpm lint`, `pnpm test` 모두 exit 0
  - [x] `grep -nE "handlerName === 'pfinger'" packages/client/src/commandLine/interpretCommandLine.ts` 한 줄
  - [x] 동사 표 보존 검증: `git diff --exit-code "$MB" -- packages/client/src/commandLine/oracleVerbTable.ts packages/client/src/components/describeMailEvent.ts` exit 0
  - [x] `wc -l packages/client/src/components/describeEvent.ts` 800 미만
  - [x] P-A: 이 Story가 바꾼 기존 파일 삭제 0
  - [x] P-L·P-F·P-G·P-T(이 Story에서 기존 테스트 파일 변경 없음)·P-X 통과
- **Done**: eafd0d2d01dc86a226bf5a5c49a5aa82b86fe0ca
- **Commit**: `feat(client): 입력란 사용자정보 줄을 보내고 결과를 원본 형식으로 그린다`
  ```
  입력란의 사용자정보 동사를 조회 명령으로 해석하고, 금지 문자를 지운
  이름이 비거나 너무 길면 원문으로 로컬 거부한다. 결과는 원본처럼
  종족을 바이트 폭 25칸 오른쪽 맞춤한 머리 줄과 서울 시각 ctime 줄로
  그리고, 정렬 공백이 접히지 않게 여러 줄 이벤트로 표시한다.

  Refs #347
  Refs #206
  ```

### [ ] Story 5: 사용자정보 기준 문서와 관련 문서 갱신

- **Type**: config
- **Goal**: 새 기준 문서 `docs/specs/user-finger.md`를 만들고 D18의 관련 문서와 `transport-protocol.md` bump 행을 고친다(D18, §3.6 번호 규칙).
- **Tasks**:
  - [ ] T5.1 — Write docs/specs/user-finger.md as the reference document
    - 구현 결과 기준으로: 원본 판정 표(F1~F14와 이식 여부), 저장 필드 `lastSeenAtMs`(스탬프 시점·write-behind·되돌림 전 `$unset` 절차), `FingerStore`·저장소 메서드, 판정·흐름·레인, 와이어 형태와 `FINGER_TEXT`, 입력란·표시, 결정 D1~D19(유효한 것), 범위 밖. 다른 기준 문서와 같은 형식.
  - [ ] T5.2 — Update help-welcome, mail, command-line-verbs, persistence docs
    - `help-welcome.md` 3행 후속 토픽 목록에서 `사용자정보`를 빼고 `user-finger.md` 링크, 177행 범위 밖 항목을 "`user-finger.md`가 다룬다"로, 190행 관련 문서를 `user-finger.md`로.
    - `mail.md` 13행: "`MailStore`가 아니라 `FingerStore`가 `MailRepository.latestSentAt`을 쓴다([`user-finger.md`](user-finger.md))"로. 237행 결정 기록(D1 당시 근거)은 고치지 않는다.
    - `command-line-verbs.md` 148행 #347 행에서 `pfinger`(사용자정보)를 빼고, 154행에 `pfinger`가 `user-finger.md`로 더해졌음을 적는다.
    - `persistence.md` 캐릭터 필드 표 49행(`lastSeenTick`) 뒤에 `lastSeenAtMs` 행(`int().min(0).optional()`, 마지막 접속 벽시계 epoch ms, 스냅샷마다 찍힘, 사용자정보가 읽음, 키 부재 = 기록 없음).
  - [ ] T5.3 — Add the PROTOCOL 69 bump rows to transport-protocol.md
    - 31행 값 69. 33행 `- 직전 bump(67 → 68 …)`의 맨 앞 단어만 `그 전`으로 바꾸고 그 위에 새 행 "- 직전 bump(68 → 69, 프로토콜 v69)는 #347 `사용자정보`의 명령 `finger:lookup`과 이벤트 `finger:result` 신설이다(`protocol/fingerCommands.ts`·`protocol/fingerEvents.ts`). 판별 union variant를 더하면 구버전이 거부해 올렸고, 번호는 병합 직전 develop(68) + 1이며 상세는 [`user-finger.md`](user-finger.md)가 소유한다." 변경 이력 892행 뒤에 `  - 68→69: #347 \`finger:lookup\` 명령, \`finger:result\` 이벤트 신설(\`fingerCommands.ts\`·\`fingerEvents.ts\`)`.
- **Completion Criteria**:
  - [ ] `docs/specs/user-finger.md`가 존재하고 `grep -cE 'lastSeenAtMs|finger:lookup|finger:result|FingerStore' docs/specs/user-finger.md` 출력이 4 이상
  - [ ] P-B 세 줄 검사가 모두 exit 0
  - [ ] 변경 이력 보존 검증: `git diff -U0 "$MB" -- docs/specs/transport-protocol.md | grep -E '^-[^-]'` 출력이 31행 값 줄과 33행 직전 행 두 줄뿐
  - [ ] 남는 passthrough 표의 `#347` 행에 `pfinger`가 없다: `grep -nE '^\| #347.*pfinger' docs/specs/command-line-verbs.md` 출력 0, exit 1(줄 번호 대신 내용으로 찾는다 — 병행 토픽이 위 #343 행을 지울 수 있다)
  - [ ] `grep -nE '^\| `lastSeenAtMs`' docs/specs/persistence.md` 한 줄
  - [ ] P-A: 표의 문서 파일 삭제 수가 기대값 이하, 그 밖 삭제 0
  - [ ] `pnpm lint`, `pnpm test` exit 0(문서 링크·교차 검사 테스트가 있으면 통과)
  - [ ] P-F(`docs/topics/user-finger-lookup/` 포함)·P-X 통과
- **Commit**: `docs(specs): 사용자정보 기준 문서를 더하고 관련 문서를 고친다`
  ```
  사용자정보 판정·저장 필드·와이어·표시를 담은 기준 문서를 새로 둔다.
  도움말·우편·명령 줄 동사 문서의 예약과 남는 passthrough 표를 정리하고,
  캐릭터 필드 표에 마지막 접속 벽시계 필드를, 전송 프로토콜 문서에
  이번 bump 행과 변경 이력을 더한다.

  Refs #347
  Refs #206
  ```
