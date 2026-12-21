# Implementation Plan: search-track-skills

## Overview

이슈 #344의 탐색 두 동사, `검색`·`찾아`(원본 `search`, command5.c:549-641)와 `추적`(원본 `track`, command4.c:881-930)을 옮긴다. 추적이 읽는 방 흔적 `RoomNode.track`도 함께 넣는다. 로더가 기준 데이터 값으로 채우고, 방향 이동·가(`moveThroughExit`)와 도망(`runFlee`)이 원본과 같은 시점에 출발 방에 기록한다. 와이어에는 명령 `world:search`·`world:track`과 이벤트 `world:searched`·`world:searchObserved`·`world:tracked`·`world:trackObserved`를 새 파일 한 쌍에 두고, `PROTOCOL_VERSION`을 BASE_V + 1(지금 develop 57 기준 58)로 올린다. 진행 순서는 와이어 계약 → 순수 규칙 → 흔적 기록 → 핸들러 → 등록 → 실소켓 통합 → 입력란·표시 → 기준 문서다. 커밋마다 build·type-check·test가 통과하도록, 이벤트를 union에 넣는 Story에서 클라이언트 `Record<ServerEvent['type'], boolean>` 표 두 개도 함께 갱신한다. 공유 파일에는 스펙이 정한 숨어(`world:hide`) 항목 바로 뒤에 항목을 더하기만 하고, 병행 토픽 item-burn-appraise가 쓰는 자리는 건드리지 않는다.

## Spec Reference

> Based on: `docs/topics/search-track-skills/spec.md` (develop 815ad349 확정, Open Questions 없음)

## Prerequisites

이 절은 모든 Story가 공유하는 변수·검사 명령·예외 목록이다. 셸은 zsh 기준이다. 도구에 넘기는 glob과 git pathspec glob은 모두 작은따옴표로 감싼다.

### P1. 공통 변수

```bash
MB=$(git merge-base origin/develop HEAD)
BASE_V=$(git show "$MB:packages/shared/src/protocol/version.ts" | grep -E '^export const PROTOCOL_VERSION' | grep -oE '[0-9]+')
echo "$MB $BASE_V"   # 계획 작성 시점 develop 기대값: BASE_V = 57 → 이 토픽 값 58
```

- 이 계획의 "58"은 모두 `BASE_V + 1`을 뜻한다. 완료 기준은 숫자 대신 `$((BASE_V + 1))`로 대조한다.
- 버전 숫자는 `version.ts`(상수·이력 주석), `version.test.ts`·`index.test.ts`, 문서(`transport-protocol.md`·`thief-search-skills.md`)에만 둔다. 다른 코드 주석(union 주석·머리말 등)에는 `v58` 같은 표기를 쓰지 않는다.

### P2. 재번호 절차 (병행 토픽 item-burn-appraise가 먼저 병합된 경우)

item-burn-appraise도 58을 예정한다. 그쪽이 먼저 develop에 병합되면, 이 브랜치에 develop을 병합한 뒤 `develop 값 + 1`로 다시 매긴다. 고칠 곳은 다음이 전부다.

| 파일 | 고칠 곳 |
|---|---|
| `packages/shared/src/protocol/version.ts` | `export const PROTOCOL_VERSION = …` 상수 줄, 이 토픽 이력 항목의 번호와 "병합 직전 develop 값(…) + 1" 숫자. item-burn-appraise 이력 항목은 그대로 보존하고 이 토픽 항목을 그 아래로 둔다 |
| `packages/shared/src/protocol/version.test.ts` | 테스트 제목의 숫자와 `toBe(…)` |
| `packages/shared/src/protocol/index.test.ts` | `expect(PROTOCOL_VERSION).toBe(…)`(현재 :97) |
| `docs/specs/transport-protocol.md` | 상단 `PROTOCOL_VERSION = …` 줄(현재 :31), "직전 bump" 문장(현재 :33), 명령·이벤트 항목의 `(v…)` 표기, 하단 버전 이력 요약의 `…→…` 행 |
| `docs/specs/thief-search-skills.md` | 와이어 버전 표기 |

- 재번호 뒤 `grep -rnE "PROTOCOL_VERSION|\(v$((BASE_V + 1))\)" packages/shared/src/protocol docs/specs` 결과로 남은 옛 번호가 없는지 확인한다.
- 병합 충돌이 나면 양쪽 항목을 모두 보존한다. 공유 파일은 두 토픽이 다른 자리를 쓰므로 충돌은 `version.ts`·`version.test.ts`·`index.test.ts`·`transport-protocol.md`에서만 예상된다.

### P3. 공유 파일 항목 추가만 검사

아래 파일은 줄을 더하기만 한다. 파일마다 다음 명령의 출력이 `0`이어야 한다. 일치하는 줄이 없으면 grep은 `0`을 출력하고 exit 1로 끝나는데, 이것이 통과다.

```bash
git diff "$MB" -- <파일> | grep -cE '^-[^-]'
```

대상(add-only): `packages/shared/src/protocol/commands.ts`, `packages/shared/src/protocol/events.ts`, `packages/shared/src/protocol/index.ts`, `packages/shared/src/worldGraph.ts`, `packages/server/src/world/roomFlags.ts`, `packages/server/src/world/worldGraph.ts`, `packages/server/src/world/worldGraph.test.ts`, `packages/server/src/world/tryMove.ts`, `packages/server/src/ws/router.ts`, `packages/server/src/ws/commandRegistryDeps.ts`, `packages/client/src/commandLine/interpretCommandLine.ts`, `packages/client/src/components/describeEvent.ts`, `packages/client/src/transport/errorLifetime.ts`, `packages/client/src/transport/errorLifetime.test.ts`, `packages/client/src/components/combatLogFilter.ts`, `packages/client/src/components/combatLogFilter.test.ts`, `docs/specs/world-view.md`, `docs/specs/class-skills.md`.

### P4. 기존 줄 변경 예외 목록 (이 목록 밖의 기존 줄은 바꾸거나 지우지 않는다)

| 파일 | 바뀌는 줄 | 근거 |
|---|---|---|
| `packages/shared/src/protocol/version.ts` | `export const PROTOCOL_VERSION = 57` 상수 줄 1개 | D13 |
| `packages/shared/src/protocol/version.test.ts` | 테스트 제목 줄과 `toBe(57)` 줄 | D13(버전 숫자 단언만) |
| `packages/shared/src/protocol/index.test.ts` | `toBe(57)` 줄(:97) | D13(버전 숫자 단언만) |
| `packages/server/src/world/flee.ts` | :37 D8 주석 1줄 교체 | 스펙 §3.7 기존 줄 변경 |
| `packages/server/src/ws/handlers/flee.ts` | :236 주석 1줄 교체 | 스펙 §3.7 |
| `packages/server/src/ws/handlers/go.ts` | :32 주석 1줄 교체 | 스펙 §3.7 |
| `docs/specs/movement-rooms.md` | :413·:424·:486 | 스펙 §3.7 |
| `docs/specs/command-line-verbs.md` | #344 행(현재 :132, 스펙 표기 :131) | 스펙 §3.7 |
| `docs/specs/transport-protocol.md` | 상단 `PROTOCOL_VERSION` 줄(:31), "직전 bump" 문장(:33) | D13 재번호 대상 문서. 스펙 표에는 없으나 버전 상수 표기라 상수 줄과 같은 취급(계획 판단) |

`worldGraph.test.ts`의 `'track'` 1줄, `errorLifetime.test.ts`·`combatLogFilter.test.ts`의 새 이벤트 행은 추가만이므로 P3 검사 대상이다.

### P5. 기존 테스트 파일 수정 허용 목록

기존 테스트 파일은 아래만 고친다. 그 밖의 기존 테스트가 새 필드·새 이벤트 때문에 실패하면 고치지 않고 멈춰 보고한다.

- `packages/server/src/world/worldGraph.test.ts` — `RoomNode` 키 목록에 `'track'` 1줄(스펙 §3.7)
- `packages/client/src/transport/errorLifetime.test.ts` — 새 이벤트 4행(본인 2·관찰 2). 이벤트 전체 표 테스트라 union 확대와 함께 갱신해야 한다(줘·게시판 선례)
- `packages/client/src/components/combatLogFilter.test.ts` — 기대표 4행 + 표본 이벤트 4개(같은 선례)
- `packages/shared/src/protocol/version.test.ts`·`index.test.ts` — 버전 숫자 단언만

### P6. 동결 파일 검사

```bash
git diff --exit-code "$MB" -- \
  packages/server/src/ws/plugin.ts packages/server/src/ws/liveWorldWiring.ts \
  packages/server/src/ws/liveWorldWiringBundle.ts packages/server/src/ws/liveEntryWiring.ts \
  packages/server/src/ws/hideCooldowns.ts packages/server/src/ws/pickCooldowns.ts \
  packages/server/src/ws/hideWiring.ts packages/server/src/ws/castGates.ts \
  packages/server/src/ws/observerBroadcast.ts packages/server/src/ws/stealthRelease.ts \
  packages/server/src/ws/roomViewSources.ts packages/server/src/ws/infoDeps.ts \
  packages/server/src/ws/handlers/hide.ts packages/server/src/ws/handlers/move.ts \
  packages/server/src/ws/handlers/doorPick.ts packages/server/src/ws/handlers/infoCommand.ts \
  packages/server/src/world/roomView.ts packages/server/src/world/roomTargetResolvers.ts \
  packages/server/src/world/occupantVisibility.ts packages/server/src/world/stealth.ts \
  packages/server/src/world/nameOrder.ts packages/server/src/world/door.ts \
  packages/server/src/world/hexFlags.ts packages/server/src/character/flags.ts \
  packages/server/src/items/ packages/server/src/ws/giveDeps.ts \
  'packages/server/src/ws/handlers/give*.ts' 'packages/shared/src/protocol/give*.ts' \
  packages/shared/src/protocol/itemEvents.ts packages/shared/src/protocol/infoEvents.ts \
  packages/client/src/commandLine/oracleVerbTable.ts packages/client/src/commandLine/tokenizeCommandLine.ts \
  packages/client/src/commandLine/resolveVerb.ts packages/client/src/commandLine/interpretCoreVerbCommand.ts \
  packages/client/src/commandLine/interpretCommandLine.property.test.ts \
  packages/client/src/components/describeMovementEvent.ts packages/client/src/components/EventLog.tsx \
  'packages/server/src/world/tryMove*.test.ts' ':(exclude)packages/server/src/world/tryMove.track.test.ts' \
  'packages/server/src/world/flee*.test.ts' 'packages/server/src/world/goGates*.test.ts' \
  'packages/server/src/world/roomView*.test.ts' \
  'packages/server/src/ws/handlers/flee*.test.ts' ':(exclude)packages/server/src/ws/handlers/flee.track.test.ts' \
  'packages/server/src/ws/handlers/go*.test.ts' 'packages/server/src/ws/handlers/move*.test.ts' \
  'packages/server/src/ws/handlers/hide*.test.ts' \
  legacy/muhan data/world packages/port
```

- exit 0, 출력 없음이 통과다.
- 스펙의 동결 glob `tryMove*.test.ts`·`flee*.test.ts`는 이 토픽이 새로 만드는 `tryMove.track.test.ts`·`handlers/flee.track.test.ts`와도 일치한다. 두 새 파일은 `:(exclude)`로 뺀다(계획 판단 — 근거는 이 절과 P4·P7에 인라인으로 적었다).

### P7. 줄 수 기준값과 상한

Story 1 시작 때(첫 편집 전) merge-base에서 실측한 B를 `docs/_local/topics/search-track-skills/line-baseline.txt`에 `<경로> <B> <N>` 형식으로 한 줄씩 기록한다. 스펙 표의 B(31de9e67 참고값)는 쓰지 않는다. 기록 예:

```bash
mkdir -p docs/_local/topics/search-track-skills
for f in packages/shared/src/protocol/commands.ts packages/shared/src/protocol/events.ts; do
  printf '%s %s\n' "$f" "$(git show "$MB:$f" | wc -l | tr -d ' ')"
done
```

(위는 형식 예시다. 아래 표의 모든 파일을 같은 방식으로 기록하고 각 줄 끝에 N을 붙인다.)

| 파일 | N |
|---|---|
| `packages/shared/src/protocol/commands.ts` | 4 |
| `packages/shared/src/protocol/events.ts` | 6 |
| `packages/shared/src/protocol/index.ts` | 16 |
| `packages/shared/src/protocol/version.ts` | 4 |
| `packages/shared/src/worldGraph.ts` | 8 |
| `packages/server/src/world/roomFlags.ts` | 3 |
| `packages/server/src/world/worldGraph.ts` | 3 |
| `packages/server/src/world/worldGraph.test.ts` | 1 |
| `packages/server/src/world/tryMove.ts` | 4 |
| `packages/server/src/world/flee.ts` | 0 |
| `packages/server/src/ws/handlers/flee.ts` | 4 |
| `packages/server/src/ws/handlers/go.ts` | 0 |
| `packages/server/src/ws/router.ts` | 8 |
| `packages/server/src/ws/commandRegistryDeps.ts` | 2 |
| `packages/client/src/commandLine/interpretCommandLine.ts` | 3 |
| `packages/client/src/components/describeEvent.ts` | 3 |
| `packages/client/src/transport/errorLifetime.ts` | 6 |
| `packages/client/src/transport/errorLifetime.test.ts` | 6 |
| `packages/client/src/components/combatLogFilter.ts` | 5 |
| `packages/client/src/components/combatLogFilter.test.ts` | 24 |
| `docs/specs/command-line-verbs.md` | 3 |
| `docs/specs/transport-protocol.md` | 4 |
| `docs/specs/movement-rooms.md` | 2 |
| `docs/specs/world-view.md` | 1 |
| `docs/specs/class-skills.md` | 1 |

상한 검사(출력이 없으면 통과):

```bash
while read -r f b lim; do n=$(wc -l < "$f" | tr -d ' '); [ "$n" -le $((b + lim)) ] || echo "OVER $f $n > $b+$lim"; done < docs/_local/topics/search-track-skills/line-baseline.txt
```

- 모든 파일은 800줄 미만이어야 한다. 이미 800줄을 넘은 파일(`transport-protocol.md`)은 B+N만 지킨다.
- 새 파일은 테스트를 포함해 모두 400줄 미만이다. 개별 상한은 스펙 §3.1·§3.10을 따른다(예: `searchTrack.ts` < 220, `search.ts` < 200, `track.ts` < 170, 통합 테스트 < 300, `thief-search-skills.md` < 300).
- `errorLifetime.test.ts`·`combatLogFilter.test.ts`의 N은 스펙에 없어 계획이 정했다(4행 + 주석, 기대표 4행 + 표본 이벤트 4개).

### P8. 작성 규칙

- 기존 파일에 prettier를 파일 전체로 돌리지 않는다. 바꾼 줄만 포맷한다(새 파일은 전체 포맷 가능).
- 원본 판정·문구를 고정하는 테스트 행에는 `// command5.c:<줄>`·`// command4.c:<줄>` 주석을 단다.
- grep 검사는 `grep -E`(또는 `-cE`·`-nE`)를 쓴다.
- 클라이언트 입력 예시는 한국어 SOV 순서(`검색`, `철수 추적` 같은 꼴)로 쓴다.
- 모든 Story 커밋 본문 끝에는 `Refs #344`와 `Refs #206` 두 줄을 둔다. `Closes`·`Fixes`는 쓰지 않는다.

## Story List

### [x] Story 1: 검색·추적 와이어 계약과 프로토콜 상향
- **Type**: tdd
- **Goal**: 명령 2개·이벤트 4개 스키마를 새 파일에 두고 union·export·클라이언트 이벤트 분류표에 등록하며 `PROTOCOL_VERSION`을 BASE_V + 1로 올린다.
- **Tasks**:
  - [x] T1.1 — Record merge-base line baselines into line-baseline.txt
    - P1의 `MB`·`BASE_V`를 구하고, P7 표의 모든 파일 B를 merge-base에서 실측해 `<경로> <B> <N>`로 기록한다. 이 파일은 git-ignored 로컬 폴더에 있다.
  - [x] T1.2 — Write failing schema tests for search/track commands and events
    - 새 `packages/shared/src/protocol/searchTrackCommands.test.ts`: `world:search{id?}`·`world:track{id?}` 통과, 알 수 없는 키 거부(strictObject).
    - 새 `packages/shared/src/protocol/searchTrackEvents.test.ts`: 빈 `name`, 알 수 없는 `kind`, 알 수 없는 키, `outcome:'found'`인데 `direction:null`, `outcome:'failed'`·`'none'`인데 direction 문자열을 모두 거부한다. `finds: []`, 네 kind 혼합, `actorMale` 두 값은 통과한다.
    - 새 `packages/shared/src/protocol/searchTrackWire.test.ts`(`boardWire.test.ts` 선례): 두 명령이 `clientCommandSchema`에, 네 이벤트가 `serverEventSchema`에 속한다.
  - [x] T1.3 — Add searchTrackCommands.ts and searchTrackEvents.ts schemas
    - 스펙 §3.2 모양 그대로. `searchTrackCommands.ts` < 40줄, `searchTrackEvents.ts` < 100줄. 머리말에 인자 없음·응답 규칙(굴림 전 거부는 `error{rule_rejected}`), 수신 범위·투명 행위자 생략 규칙을 적는다. 머리말에 버전 숫자는 쓰지 않는다.
    - `world:tracked`는 refine으로 `outcome === 'found'` ⇔ `direction !== null`을 강제한다. `actor`는 기존 `occupantRef` 스키마를 재사용한다.
  - [x] T1.4 — Register variants after world:hide entries in commands.ts and events.ts
    - `commands.ts`: import는 `import { goCommandSchema } from './movementCommands.js'` 줄 바로 뒤 1줄. union은 `world:hide` variant의 닫는 `}),` 바로 뒤(문 명령 주석 앞)에 주석 1줄 + 2줄.
    - `events.ts`: import는 `import { fellEventSchema, fellObservedEventSchema } from './fallEvents.js'` 바로 뒤 1줄. union은 `world:hideObserved` variant의 닫는 `}),` 바로 뒤(문 명령 결과 주석 앞)에 주석 1줄 + 4줄. `itemBurnedEventSchema,` 주변과 `info:*`는 건드리지 않는다.
    - `index.ts`: `export { fellEventSchema, fellObservedEventSchema } from './fallEvents.js'` 바로 뒤에 새 export 블록 2개(스키마·타입).
  - [x] T1.5 — Bump PROTOCOL_VERSION to BASE_V + 1 with history entry
    - `version.ts`: 이력 주석 끝(` */` 앞)에 이 토픽 항목을 더하고 상수 줄만 바꾼다. 항목에는 "병합 직전 develop 값(BASE_V) + 1, develop이 앞서면 develop + 1로 다시 매긴다(D13)"를 적는다.
    - `version.test.ts` 제목·`toBe`, `index.test.ts:97` `toBe`만 바꾼다.
  - [x] T1.6 — Add four event rows to errorLifetime and combatLogFilter tables
    - `errorLifetime.ts`: `'world:hid': true,` 바로 뒤에 주석 1줄 + `'world:searched': true,`·`'world:tracked': true,`. `'world:hideObserved': false,` 바로 뒤에 주석 1줄 + 관찰 이벤트 2행 `false`.
    - `combatLogFilter.ts`: `'world:hideObserved': false,` 바로 뒤에 주석 1줄 + 4행 모두 `false`.
    - 같은 커밋에서 `errorLifetime.test.ts`(목록 4행)·`combatLogFilter.test.ts`(기대표 4행 + `world:hideObserved` 표본 뒤 표본 이벤트 4개)를 갱신한다. item-burn-appraise 자리(`'item:burned'` 행 뒤)는 쓰지 않는다.
- **Completion Criteria**:
  - [x] `docs/_local/topics/search-track-skills/line-baseline.txt`가 있고 P7 표의 25개 파일이 `<경로> <B> <N>` 형식으로 한 줄씩 있다
  - [x] `pnpm --filter shared test` 통과(새 테스트 3개 포함). 새 테스트를 구현 전에 실행해 실패하는 것을 먼저 확인했다
  - [x] `pnpm turbo run build type-check lint` 통과(클라이언트 `Record<ServerEvent['type'], boolean>` 두 표 포함)
  - [x] `pnpm --filter client test -- errorLifetime combatLogFilter` 통과
  - [x] `grep -nE '^export const PROTOCOL_VERSION = ' packages/shared/src/protocol/version.ts` 출력의 숫자가 `$((BASE_V + 1))`과 같다
  - [x] `grep -nA1 "import { goCommandSchema } from './movementCommands.js'" packages/shared/src/protocol/commands.ts` 둘째 줄이 `searchTrackCommands.js` import다. `events.ts`의 `fallEvents.js` import 바로 다음 줄이 `searchTrackEvents.js` import다
  - [x] `git diff "$MB" -- packages/shared/src/protocol/commands.ts packages/shared/src/protocol/events.ts | grep -E '^\+.*info:'`가 exit 1, 출력 없음(정보 유니온 무변경)
  - [x] P3 add-only 검사: `commands.ts`·`events.ts`·`index.ts`·`errorLifetime.ts`·`errorLifetime.test.ts`·`combatLogFilter.ts`·`combatLogFilter.test.ts` 각각 `0`
  - [x] `git diff "$MB" -- packages/shared/src/protocol/version.ts | grep -E '^-[^-]'`의 출력이 `export const PROTOCOL_VERSION = <BASE_V>` 한 줄뿐이다
  - [x] `git diff "$MB" -- packages/shared/src/protocol/version.ts packages/shared/src/protocol/commands.ts packages/shared/src/protocol/events.ts packages/shared/src/protocol/searchTrackCommands.ts packages/shared/src/protocol/searchTrackEvents.ts | grep -E '^\+.*//.*v[0-9]{2}'`가 exit 1(버전 숫자를 코드 주석에 쓰지 않음, version.ts 이력 블록은 `*`로 시작해 제외됨)
  - [x] P6 동결 파일 검사 exit 0
  - [x] P7 상한 검사 출력 없음. 새 파일 `wc -l`: `searchTrackCommands.ts` < 40, `searchTrackEvents.ts` < 100, 새 테스트 각 < 400
- **Done**: 850fb9cccd90378ece4b6081c515f579607e84b7
- **Commit**: `feat(shared): 검색·추적 명령과 이벤트 와이어 계약을 더한다`
  ```
  world:search·world:track 명령과 world:searched·world:searchObserved·
  world:tracked·world:trackObserved 이벤트를 새 파일에 두고 union에
  숨어 항목 바로 뒤로 등록한다. 판별 union variant 추가로 구버전이
  거부하므로 PROTOCOL_VERSION을 merge-base develop 값 + 1로 올린다.
  클라이언트 이벤트 분류표 두 개에 새 이벤트 네 행을 함께 넣는다.

  Refs #344
  Refs #206
  ```

### [x] Story 2: 방 흔적 필드·RPTRAK·검색·추적 순수 식
- **Type**: tdd
- **Goal**: `RoomNode.track`을 로더가 기준 데이터로 채우게 하고, 확률·대기·직업·흔적 기록 순수 함수와 원문 표를 원본 줄 번호 표 테스트로 고정한다.
- **Tasks**:
  - [x] T2.1 — Write failing loader tests for RoomNode.track
    - 새 `packages/server/src/world/worldGraph.track.test.ts`: 기준 데이터 50번 방 `track === '서'`, RPTRAK 방 8034 `track === ''`, `track` 키가 없는 raw 방은 `''`.
    - `worldGraph.test.ts:195-213` 키 목록에 `'track'` 1줄만 더한다(P5).
  - [x] T2.2 — Add RoomNode.track field and loader mapping
    - shared `worldGraph.ts`: `trap?` 필드 뒤에 `track?: string`(주석: 원본 `room.track`, 라이브 가변·비영속, 리터럴 픽스처 호환 선택 필드, 소비자는 `room.track ?? ''`). 머리말은 "방 flags와 exit flags를 혼동하지 않는다" 줄 바로 뒤에 가변성 1줄.
    - server `worldGraph.ts`: `RawRoom`의 `trap?: number` 뒤에 `track?: string`, `toRoomNode`의 `trap: raw.trap ?? 0,` 뒤에 `track: raw.track ?? '',`.
  - [x] T2.3 — Add RPTRAK bit constant to roomFlags.ts
    - `RNOMAG = 17`과 `REARTH = 19` 사이에 주석 1줄 + `export const RPTRAK = 18`(mtype.h:319 "Permanent tracks in room"). 머리말은 고치지 않는다.
  - [x] T2.4 — Write failing oracle table tests for search/track formulas
    - 새 `packages/server/src/world/searchTrack.test.ts`. 행마다 `// command5.c:<줄>`·`// command4.c:<줄>` 주석과 리터럴 기대값.
    - 검색 확률(:563-573): 신앙심 보너스 −4·레벨 1 → −3, 상한 90 직전(89)·직후(91→90), 포졸 100, 실명 일반 ≤20, 실명 포졸 20, 실명 CARETAKER 100, INVINCIBLE은 식대로, DM 100.
    - 검색 대기(:585-589): 포졸 3, 도둑 7, CARETAKER 7, DM 7.
    - 추적 직업(:890-893): 포졸 통과, 도둑 거부, INVINCIBLE·CARETAKER 통과.
    - 추적 대기(:905-906): 민첩 보너스 4 → 1, 5 → 0, 7 → −2.
    - 추적 확률(:912): 민첩 −4·레벨 1 → 10, 상한 없음(100 초과 값 그대로).
    - `SEARCH_TRACK_TEXT` 두 원문(:891 직업 거부, :909 실명 거부)과 `SEARCH_TRACK_CLASS`가 `combat/constants.ts`의 `RANGER`·`INVINCIBLE`·`CARETAKER`와 같은지.
    - `recordTrack`: 일반 방은 출구 이름으로 덮어쓰고, RPTRAK 방은 바뀌지 않는다.
  - [x] T2.5 — Implement searchTrack.ts formulas, text table, and recordTrack
    - 새 `packages/server/src/world/searchTrack.ts`: `SEARCH_TRACK_CLASS`, `SEARCH_TRACK_TEXT`, `searchChance`, `searchInterval`, `canTrack`, `trackInterval`, `trackChance`, `recordTrack`(스펙 §3.5). `c(x)`는 `Math.trunc((x + 3) / 4)`. `world/`에서 `combat/`을 import하지 않는다. `recordTrack`만 입력(방 노드)을 바꾼다.
- **Completion Criteria**:
  - [x] 새 테스트를 구현 전에 실행해 실패를 확인했고, 구현 뒤 `pnpm --filter server test -- searchTrack.test worldGraph` 통과
  - [x] `pnpm turbo run build type-check lint test` 통과(서버·클라이언트 전체 회귀 포함)
  - [x] `grep -nE "from '\.\./combat/" packages/server/src/world/searchTrack.ts`가 exit 1(계층 규약)
  - [x] `grep -cE '// command(4|5)\.c:[0-9]+' packages/server/src/world/searchTrack.test.ts` 출력이 10 이상
  - [x] P3 add-only 검사: shared `worldGraph.ts`, `roomFlags.ts`, server `worldGraph.ts`, `worldGraph.test.ts` 각각 `0`
  - [x] `git diff "$MB" -- packages/server/src/world/worldGraph.test.ts | grep -cE '^\+[^+]'` 출력이 `1`
  - [x] P6 동결 파일 검사 exit 0, P7 상한 검사 출력 없음. `searchTrack.ts` 현재 줄 수 < 220
- **Done**: 2a883b0a128dc0dce59244563fe331a489df6ad2
- **Commit**: `feat(server): 방 흔적 필드와 검색·추적 판정 식을 더한다`
  ```
  RoomNode.track을 rooms.json 흔적 값으로 채우고 RPTRAK 비트를 둔다.
  검색 확률·대기, 추적 직업·확률·대기, 흔적 기록 규칙을 world 계층의
  순수 함수로 두고 원본 줄 번호를 단 표 테스트로 고정한다.

  Refs #344
  Refs #206
  ```

### [x] Story 3: 검색 후보 굴림 collectSearchFinds
- **Type**: tdd
- **Goal**: 출구 → 바닥 물건 → 사람 → 몬스터 순으로 후보마다 가시성 검사 전에 1회 굴리는 `collectSearchFinds`를 구현하고 property로 굴림 횟수·순서·불변을 고정한다.
- **Tasks**:
  - [x] T3.1 — Write failing table tests for collectSearchFinds candidates
    - `searchTrack.test.ts`에 추가(< 400줄 유지, 넘으면 `searchTrack.finds.test.ts`로 분리).
    - 출구(command5.c:591-600): XSECRT만 후보, XINVIS 비밀 출구는 PDINVI 없으면 굴림은 쓰고 결과에서 빠짐, XNOSEE 비밀 출구는 굴림을 쓰고 늘 빠짐.
    - 물건(:602-610): 바닥 1단 OHIDDN만, `contains` 속 OHIDDN은 굴리지 않음, OINVIS는 PDINVI 필요.
    - 사람(:612-621): 본인 제외, PHIDDN && !PDMINV만 굴림, PINVIS는 PDINVI 필요, 이름 미해석은 굴린 뒤 목록에서 빠짐, `orderOccupants` 순서.
    - 몬스터(:623-631): `hpcur > 0`인 MHIDDN만 굴림, MINVIS는 PDINVI 필요.
  - [x] T3.2 — Implement collectSearchFinds in searchTrack.ts
    - 입력 모양은 스펙 §3.5(`exits`, `items`, `creatures`, `occupants`, `searcherId`, `seesInvisible`, `chance`, `resolveFlags`, `resolveName`). `roll: () => number`, 조건은 `roll() <= chance`.
    - 입력 객체·배열을 바꾸지 않는다. 결과는 `{ kind, name }[]`.
  - [x] T3.3 — Add fast-check property for roll count, order, and immutability
    - 새 `packages/server/src/world/searchTrack.property.test.ts`(스펙 §3.10).
    - roll 호출 수 = XSECRT 출구 수 + OHIDDN 바닥 물건 수 + 본인 외 PHIDDN·!PDMINV 사람 수 + 살아 있는 MHIDDN 몬스터 수(XNOSEE·XINVIS 출구도 포함).
    - 결과가 후보 순서를 지킨 부분열(kind 순서 exit → item → player → creature).
    - chance ≥ 100이면 보이는 후보 전부, chance ≤ 0이면 빈 배열.
    - 입력 방 노드가 호출 전 `structuredClone`과 깊은 비교로 같다.
    - `recordTrack`: RPTRAK 방은 임의 호출열 뒤에도 그대로, 그 밖의 방은 마지막 호출의 출구 이름.
- **Completion Criteria**:
  - [x] 새 테스트를 구현 전에 실행해 실패를 확인했고, 구현 뒤 `pnpm --filter server test -- searchTrack` 통과(property 포함)
  - [x] property 테스트가 "roll 호출 수 = 후보 수" 단언을 포함한다(`grep -nE 'toHaveBeenCalledTimes|calls' packages/server/src/world/searchTrack.property.test.ts` 1건 이상)
  - [x] XNOSEE·XINVIS 비밀 출구의 굴림 소비를 확인하는 표 행이 있다(`grep -nE 'XNOSEE|XINVIS' packages/server/src/world/searchTrack*.test.ts` 1건 이상)
  - [x] `pnpm turbo run build type-check lint test` 통과
  - [x] P6 동결 파일 검사 exit 0. `searchTrack.ts` < 220줄, 각 테스트 파일 < 400줄
- **Done**: 36fd3ecccbec5ddd9f1de5807c106e9fa53eea78
- **Commit**: `feat(server): 검색 후보 굴림 순서와 가시성 판정을 구현한다`
  ```
  숨은 출구·바닥 물건·사람·몬스터를 원본 순서대로 돌며 후보마다
  가시성 검사 전에 한 번 굴린다. 굴림 횟수가 후보 수와 같고 결과가
  후보 순서의 부분열이며 방이 바뀌지 않음을 property로 확인한다.

  Refs #344
  Refs #206
  ```

### [x] Story 4: 이동·가·도망의 흔적 기록
- **Type**: tdd
- **Goal**: `moveThroughExit`의 은신 단계 뒤·목적지 게이트 앞과 `runFlee`의 은신 해제 뒤·도착 판정 앞에서 출발 방에 나간 출구 이름을 기록한다.
- **Tasks**:
  - [x] T4.1 — Write failing track-recording tests for moveThroughExit
    - 새 `packages/server/src/world/tryMove.track.test.ts`: 통과 시 출발 방 `track`이 출구 이름, 도착 방은 그대로. 목적지 레벨 거부여도 기록(command2.c:495-496). 출발 측 거부(잠김)·낙상 멈춤·공격 대기 거부는 기록 안 함. RPTRAK 출발 방은 바뀌지 않음. `go` 프로필(command6.c:239-240)로 통과 1건.
  - [x] T4.2 — Write failing track-recording tests for runFlee
    - 새 `packages/server/src/ws/handlers/flee.track.test.ts`: `fled`·`bounced`(command7.c:102-103, :115-120)는 기록, `failed`·`not-fighting`은 기록 안 함, RPTRAK 출발 방은 그대로.
  - [x] T4.3 — Call recordTrack in moveThroughExit before destination gates
    - `tryMove.ts`: `import { recordTrack } from './searchTrack.js'` 새 줄 1개, `const stealth = runStealthStep(deps, actor)` 뒤·`profile.evaluateDestination` 앞에 주석 1줄 + `recordTrack(sourceRoom, exit.name)` 1줄. 기존 줄(단계 설명 주석 포함)은 바꾸지 않는다.
  - [x] T4.4 — Call recordTrack in runFlee after stealth release
    - `handlers/flee.ts`: import 1줄, `const current = (deps.releaseStealth(characterId) ?? live).character` 뒤·`checkFleeArrival` 앞에 `recordTrack(sourceRoom, exit.name)`. `:236` 주석의 "방 추적(RPTRAK)은 기록하지 않는다(D8)"를 기록 지점 설명으로 1줄 교체.
  - [x] T4.5 — Update stale no-track comments in world/flee.ts and go.ts
    - `world/flee.ts:37`: D8 문장을 "기록 위치는 `ws/handlers/flee.ts`"로 1줄 교체(로직 무변경).
    - `handlers/go.ts:32`: "이식하지 않는 단계" 목록에서 추적 기록 항목만 뺀다(같은 줄 교체, 줄 수 B+0).
- **Completion Criteria**:
  - [x] 새 테스트 2개를 구현 전에 실행해 실패를 확인했고, 구현 뒤 `pnpm --filter server test -- tryMove flee go move` 통과
  - [x] 기존 이동·가·도망 테스트 수정 0: `git diff --exit-code "$MB" -- 'packages/server/src/world/tryMove*.test.ts' ':(exclude)packages/server/src/world/tryMove.track.test.ts' 'packages/server/src/world/flee*.test.ts' 'packages/server/src/world/goGates*.test.ts' 'packages/server/src/ws/handlers/flee*.test.ts' ':(exclude)packages/server/src/ws/handlers/flee.track.test.ts' 'packages/server/src/ws/handlers/go*.test.ts' 'packages/server/src/ws/handlers/move*.test.ts'` exit 0, 그리고 이 테스트들이 통과한다(move 동작 불변)
  - [x] `tryMove.ts`에서 `recordTrack(` 줄이 `runStealthStep(` 줄보다 뒤, `evaluateDestination(` 줄보다 앞이다(`grep -nE 'runStealthStep\(deps|recordTrack\(|profile\.evaluateDestination\(' packages/server/src/world/tryMove.ts`의 줄 번호 순서)
  - [x] `handlers/flee.ts`에서 `recordTrack(` 줄이 `deps.releaseStealth(` 줄보다 뒤, `checkFleeArrival(` 호출 줄보다 앞이다(같은 방식)
  - [x] `relocateOccupant` 본체에 `recordTrack`이 없다: `grep -rnE 'recordTrack' packages/server/src --include='*.ts'`의 비테스트 결과가 `searchTrack.ts`·`tryMove.ts`·`handlers/flee.ts`뿐이다
  - [x] P3 add-only 검사: `tryMove.ts` `0`. `world/flee.ts`·`handlers/flee.ts`·`go.ts`의 삭제 줄은 P4의 각 1줄뿐이다(`git diff "$MB" -- <파일> | grep -cE '^-[^-]'` 출력 `1`)
  - [x] `pnpm turbo run build type-check lint test` 통과. P6 exit 0, P7 출력 없음
- **Done**: 0de39beae99f4bf1cc8eb4620c0a3b0686d24778
- **Commit**: `feat(server): 이동·가·도망이 출발 방에 흔적을 남기게 한다`
  ```
  방향·이름 이동과 가는 은신 단계 뒤 목적지 게이트 앞에서, 도망은
  은신 해제 뒤 도착 판정 앞에서 출발 방에 나간 출구 이름을 쓴다.
  목적지에서 거부되거나 되돌아와도 흔적은 남고, RPTRAK 방은 쓰지
  않는다. 기록하지 않는다고 적힌 주석을 기록 위치로 고친다.

  Refs #344
  Refs #206
  ```

### [x] Story 5: 검색 핸들러와 검색·추적 deps 조립
- **Type**: tdd
- **Goal**: `assembleSearchTrackDeps`와 `createSearchHandler`를 만들어 §3.3의 7단계(확률 → 대기 → 은신 해제 → 대기 기록 → 굴림 → 관찰자 → 본인)를 처리한다.
- **Tasks**:
  - [x] T5.1 — Write failing tests for assembleSearchTrackDeps
    - 새 `packages/server/src/ws/searchTrackDeps.test.ts`: 시전 deps의 `liveRegistry`·`resolveRoom`·`now`·`rng`·`releaseStealth`·`sendToRoom`·`resolveCharacterName`·`resolveActorFlags`·`logger`를 참조 그대로 싣는다. `searchCooldowns`·`trackCooldowns`는 서로 다른 인스턴스이고 한쪽 `consume`이 다른 쪽 `remaining`에 영향을 주지 않는다.
  - [x] T5.2 — Implement searchTrackDeps.ts with two cooldown stores
    - 새 `packages/server/src/ws/searchTrackDeps.ts`(< 90): `SearchTrackHandlerDeps` 타입, `assembleSearchTrackDeps(castDeps)`가 `createHideCooldowns()`를 두 번 불러 LT_SERCH·LT_TRACK 저장소를 만든다(D6, `doorDeps.ts` 모양). 라우터 모듈을 import하지 않는다.
  - [x] T5.3 — Write failing handler tests for world:search
    - 새 `packages/server/src/ws/handlers/search.test.ts`(`doorPick.test.ts`·`hide.test.ts` 모양, < 400).
    - 대기 거부(:575-581): `error{rule_rejected, '1초만 기다리세요.' | 'N초동안 기다리세요.', correlationId}`, 은신 유지, 굴림 0회, 대기 재기록 없음.
    - 통과: 은신 해제(:583), 대기 기록 포졸 3·그 밖 7(:585-589), 굴림 횟수 = 후보 수.
    - 본인 반환 `[world:searched{finds}]`, 빈 배열 가능.
    - 관찰자(:633-637): 본인 제외, `found` = finds 비어 있지 않음, `actorMale` gender 1 → true·2·미설정 → false, 투명 행위자면 PDINVI 없는 관찰자 생략, 이름 미해석이면 보내지 않음, 송신 예외는 격리.
    - 후보: 투명한 숨은 사람(PDINVI 있음/없음), PDMINV 숨은 사람 제외, 찾아진 사람에게 별도 통지 없음, 방·대상 플래그 무변경.
    - 라이브 엔트리·방 미해석은 `error{internal}`.
  - [x] T5.4 — Implement createSearchHandler in handlers/search.ts
    - 새 `packages/server/src/ws/handlers/search.ts`(< 200). `now` 1회 읽기, `composeCharacterFlags`, `bonusOf(effectiveStatsAt(...)[StatIndex.piety])`, `pleaseWaitMessage`, `releaseStealth`, `collectSearchFinds`에 `roll = () => deps.rng(1, 100)`, `orderOccupants`, 관찰자는 `hide.ts` `notifyObservers` 모양(`isolateCall`·`actorObservedForFlags`).
    - 라우터 import 줄을 늘리지 않기 위해 `search.ts`에서 `export type { SearchTrackHandlerDeps } from '../searchTrackDeps.js'`로 타입을 다시 내보낸다.
- **Completion Criteria**:
  - [x] 새 테스트를 구현 전에 실행해 실패를 확인했고, 구현 뒤 `pnpm --filter server test -- searchTrackDeps search.test` 통과
  - [x] 대기 거부 케이스가 은신 유지와 굴림 0회를 함께 단언한다(검색 은신 해제는 대기 검사 뒤)
  - [x] 굴림 횟수 = 후보 수 단언이 XNOSEE·XINVIS 비밀 출구를 포함한 방에서 성립한다
  - [x] `pnpm turbo run build type-check lint test` 통과
  - [x] P6 동결 파일 검사 exit 0(`hideCooldowns.ts`·`observerBroadcast.ts`·`stealthRelease.ts`·`castGates.ts`·`liveWorldWiring.ts` 무변경 포함). `searchTrackDeps.ts` < 90, `search.ts` < 200, 테스트 각 < 400
- **Done**: 8fb3a70c31441096b423c0c42115bc5d59536bd7
- **Commit**: `feat(server): 검색 명령 핸들러와 탐색 기술 의존 묶음을 더한다`
  ```
  시전 의존 묶음의 참조를 그대로 싣고 검색·추적 대기 저장소 두 개를
  만드는 조립 함수를 둔다. 검색은 확률 계산, 대기 검사, 은신 해제,
  대기 기록, 후보 굴림 순으로 처리하고 본인 결과와 관찰자 통지를
  보낸다.

  Refs #344
  Refs #206
  ```

### [x] Story 6: 추적 핸들러와 라우터 등록
- **Type**: tdd
- **Goal**: `createTrackHandler`로 §3.4의 8단계를 처리하고, 라우터 `searchTrack?` 필드 하나로 두 명령을 등록해 프로덕션 조립에 연결한다.
- **Tasks**:
  - [x] T6.1 — Write failing handler tests for world:track
    - 새 `packages/server/src/ws/handlers/track.test.ts`(< 400).
    - 직업 거부(command4.c:890-893): "포졸만 쓸수 있는 명령입니다.", 은신 해제 없음·대기 기록 없음·굴림 0회.
    - 대기 거부(:897-903): 은신은 이미 풀림(:895 은신 해제가 대기 검사 앞), 굴림 0회.
    - 실명 거부(:908-911): "당신은 눈이 멀어 있습니다. 도저히 추적을 할 수 없습니다.", 대기 기록과 은신 해제는 남고 굴림 0회.
    - 대기 기록(:905-906): `5 - bonus[민첩]`, 0 이하면 다음 시도에 대기 없음.
    - 굴림 1회: `roll > chance` → `outcome:'failed'`(:914-917), 흔적 빈 값 → `'none'`(:919-922), 성공 → `'found'`·`direction = room.track`(:924-925).
    - 관찰자 `world:trackObserved`(:926)는 성공 때만, 본인 제외, 투명 행위자면 PDINVI 없는 관찰자 생략. 실패·흔적 없음에는 없다.
  - [x] T6.2 — Implement createTrackHandler in handlers/track.ts
    - 새 `packages/server/src/ws/handlers/track.ts`(< 170). 실명 판정은 은신 해제 뒤 엔트리로 합성한 flags로 한다. 흔적은 `room.track ?? ''`로 읽는다.
  - [x] T6.3 — Write failing router and registry wiring tests for searchTrack
    - 새 `packages/server/src/ws/router.searchTrack.test.ts`(`router.board.test.ts` 모양): `searchTrack` 묶음이 없으면 두 명령이 `unknown_type`, 있으면 각 핸들러로 디스패치. `buildGameCommandDeps(wiring, …)?.searchTrack`이 정의되고 `rng`·`releaseStealth`가 `wiring.castDeps`와 같은 참조.
  - [x] T6.4 — Register world:search and world:track after world:hide
    - `router.ts`: import는 `createHideHandler` import 줄 바로 뒤에 `import { createSearchHandler, type SearchTrackHandlerDeps } from './handlers/search.js'`·`import { createTrackHandler } from './handlers/track.js'` 2줄. 필드는 `readonly hide?: HideHandlerDeps` 바로 뒤에 주석 1줄 + `readonly searchTrack?: SearchTrackHandlerDeps`. 등록은 `world:hide` 등록 블록 바로 뒤에 `if (deps?.searchTrack !== undefined) { … }` 4줄. 합계 8줄.
    - `commandRegistryDeps.ts`: `assembleSelfBuffDeps` import 바로 뒤에 import 1줄, `hide: wiring.hideDeps,` 바로 뒤에 `searchTrack: assembleSearchTrackDeps(wiring.castDeps),` 1줄. `shop`·`merchant:` 주변은 건드리지 않는다.
- **Completion Criteria**:
  - [x] 새 테스트를 구현 전에 실행해 실패를 확인했고, 구현 뒤 `pnpm --filter server test -- track.test router commandRegistryDeps` 통과(기존 `router.test.ts`·`commandRegistryDeps.test.ts` 수정 0)
  - [x] 추적 테스트가 "대기 거부여도 은신이 풀린다"와 "실명 거부에도 대기 기록이 남는다"를 각각 단언한다
  - [x] 추적 대기 경계 민첩 보너스 4 → 1, 5 → 0, 7 → −2(다음 틱 통과)를 핸들러 테스트가 확인한다
  - [x] `grep -nA2 "createHideHandler, type HideHandlerDeps" packages/server/src/ws/router.ts`의 다음 두 줄이 search·track import다. `grep -nA1 'hide: wiring.hideDeps,' packages/server/src/ws/commandRegistryDeps.ts` 다음 줄이 `searchTrack:`이다
  - [x] P3 add-only 검사: `router.ts`·`commandRegistryDeps.ts` 각각 `0`
  - [x] `pnpm turbo run build type-check lint test` 통과. P6 exit 0(`plugin.ts`·`liveWorldWiring.ts` 무변경), P7 출력 없음. `track.ts` < 170
- **Done**: bff85cd0f8b72cb2ea42ec047cef4bd90f72d23f
- **Commit**: `feat(server): 추적 명령 핸들러를 더하고 검색·추적을 등록한다`
  ```
  추적은 직업 확인, 은신 해제, 대기 검사, 대기 기록, 실명 확인, 굴림,
  흔적 확인 순으로 처리하고 성공 때만 관찰자에게 알린다. 라우터의
  탐색 기술 묶음 하나로 검색·추적 두 명령을 숨어 바로 뒤에 등록한다.

  Refs #344
  Refs #206
  ```

### [x] Story 7: 검색·추적 실소켓 통합 테스트
- **Type**: tdd
- **Goal**: 실소켓으로 50번 방 숨은 물건 검색·대기 거부·흔적 추적·이동 뒤 추적을 본인과 관찰자 양쪽에서 끝까지 확인한다.
- **Tasks**:
  - [x] T7.1 — Write socket integration test for search and track end to end
    - 새 `packages/server/src/ws/searchTrackSocket.integration.test.ts`(< 300, `meleeSkillPvpSocket.integration.test.ts` 모양). `multiAccountLiveWorld.testutil.ts`와 기준 방 그래프를 쓰고 `scriptedCombatRng.testutil.ts`로 `defaultCombatRng`만 바꾼다. 시계는 하네스가 주는 테스트 시계로 진행한다.
    - 1) 계정 A(포졸)와 B를 50번 방에 둔다.
    - 2) A `world:search`, 굴림을 모두 1로 공급(후보 수만큼) → A `world:searched{finds:[{kind:'item', name:'숨겨진 돈주머니'}]}`(50번 방의 다른 숨은 후보가 있으면 실제 후보 순서대로 기대값을 적는다), B `world:searchObserved{found:true}`.
    - 3) A 곧바로 재검색 → `error{rule_rejected, '3초동안 기다리세요.', correlationId}`.
    - 4) A `world:track`, 굴림 1 → A `world:tracked{outcome:'found', direction:'서'}`, B `world:trackObserved`.
    - 5) B `world:move{direction:'동'}`로 나간 뒤 대기가 지나 A 재추적 → `direction:'동'`.
  - [x] T7.2 — Confirm the test fails without registration then passes
    - 작성 중 `searchTrack` 등록 줄을 임시로 주석 처리해 실패(unknown_type)를 확인한 뒤 되돌린다. 커밋에는 테스트 파일만 들어간다.
- **Completion Criteria**:
  - [x] `pnpm --filter server test -- searchTrackSocket` 통과
  - [x] 등록을 끈 상태에서 이 테스트가 실패하는 것을 확인했다(되돌린 뒤 `git diff --exit-code HEAD -- packages/server/src/ws/router.ts packages/server/src/ws/commandRegistryDeps.ts` exit 0)
  - [x] 테스트가 본인 이벤트와 관찰자 이벤트를 둘 다 단언한다(5단계 모두)
  - [x] `wc -l packages/server/src/ws/searchTrackSocket.integration.test.ts` < 300
  - [x] `pnpm turbo run build type-check lint test` 통과. P6 exit 0
- **Done**: 20d0b2cd8a146242c862b826ef63ba5f757aa4de
- **Commit**: `test(server): 검색·추적을 실소켓으로 관통하는 통합 테스트를 더한다`
  ```
  기준 데이터 50번 방에서 숨은 돈주머니 검색, 재시도 대기 거부, 흔적
  추적, 다른 사람이 동쪽으로 나간 뒤의 추적을 본인과 관찰자 양쪽
  소켓으로 확인한다.

  Refs #344
  Refs #206
  ```

### [x] Story 8: 입력란 해석과 이벤트 표시
- **Type**: tdd
- **Goal**: `검색`·`찾아`·`추적` 입력을 와이어 명령으로 보내고 네 이벤트를 원문 형식 문구로 그린다.
- **Tasks**:
  - [x] T8.1 — Write failing tests for interpretSearchTrackCommand
    - 새 `packages/client/src/commandLine/interpretSearchTrackCommand.test.ts`: `검색`·`찾아` → `{type:'world:search'}`, `추적` → `{type:'world:track'}`, `철수 검색`·`북 추적`처럼 인자를 붙여도 같은 명령(인자 버림).
    - 새 `interpretSearchTrackCommand.property.test.ts`: 세 동사 앞에 임의 인자를 붙인 줄(`!`로 시작하지 않음)은 passthrough가 아니고 늘 `clientCommandSchema.safeParse` 통과(bad_payload 없음).
  - [x] T8.2 — Implement interpretSearchTrackCommand and add HANDLERS rows
    - 새 `interpretSearchTrackCommand.ts`(< 40). `interpretCommandLine.ts`: import는 `interpretTurnCooldownSkillCommand` import 바로 뒤 1줄, `HANDLERS`는 `['hide', …]` 행 바로 뒤에 `['search', …]`·`['track', …]` 2행.
  - [x] T8.3 — Write failing tests for describeSearchTrackEvent
    - 새 `packages/client/src/components/describeSearchTrackEvent.test.ts`: 스펙 §3.8 표 전 칸. 네 kind가 섞인 finds의 순서와 `\n` 연결, 빈 finds → "당신은 아무것도 찾지 못했습니다.", exit "출구를 찾았습니다: <이름>.", item "당신은 <이름>을(를) 찾았습니다.", player "당신은 숨어있는 <이름>을(를) 찾아내었습니다."(`님` 없음), creature 같은 형식, 관찰 "<이름>님이 주변을 샅샅이 뒤져봅니다." + found면 "\n그가 뭘 발견한것 같군요!"/"\n그녀가 …", tracked failed "추적 실패!"·none "아무런 흔적이 남아있지 않습니다."·found "<방향>쪽으로 흔적이 나 있습니다.", 관찰 "<이름>님이 적이 지나간 흔적을 찾았습니다.". 각 행에 `// command5.c:<줄>`·`// command4.c:<줄>`.
  - [x] T8.4 — Implement describeSearchTrackEvent and add describeEvent branch
    - 새 `describeSearchTrackEvent.ts`(< 110). `describeEvent.ts`: import는 `describeMovementEvent` import 바로 뒤 1줄, 분기는 `if (movementText !== undefined) return movementText` 바로 뒤 2줄.
- **Completion Criteria**:
  - [x] 새 테스트를 구현 전에 실행해 실패를 확인했고, 구현 뒤 `pnpm --filter client test` 통과(기존 `interpretCommandLine*.test.ts` 포함)
  - [x] `grep -rnE "'(검색|찾아|추적)'" packages/client/src/commandLine --include='*.test.ts'`에서 passthrough 기대 행이 없다(새 테스트 파일의 명령 기대 행만 나온다)
  - [x] `git diff --exit-code "$MB" -- packages/client/src/commandLine/oracleVerbTable.ts packages/client/src/commandLine/interpretCoreVerbCommand.ts packages/client/src/commandLine/interpretCommandLine.property.test.ts packages/client/src/components/describeMovementEvent.ts packages/client/src/components/EventLog.tsx` exit 0
  - [x] P3 add-only 검사: `interpretCommandLine.ts`·`describeEvent.ts` 각각 `0`
  - [x] `pnpm turbo run build type-check lint test` 통과. P7 출력 없음. 새 파일: `interpretSearchTrackCommand.ts` < 40, `describeSearchTrackEvent.ts` < 110, 테스트 각 < 400
- **Done**: dad2c20076529952143c7a818d8cf844387c6bd2
- **Commit**: `feat(client): 검색·찾아·추적 입력과 결과 문구를 더한다`
  ```
  세 동사를 인자와 무관하게 검색·추적 명령으로 보내고, 본인 결과와
  관찰자 통지 네 가지를 원본 문구 형식으로 그린다.

  Refs #344
  Refs #206
  ```

### [ ] Story 9: 기준 문서
- **Type**: config
- **Goal**: 새 기준 문서 `docs/specs/thief-search-skills.md`를 만들고, 이 토픽이 병합되면 틀려지는 기존 기준 문서의 문장과 프로토콜 이력을 고친다.
- **Tasks**:
  - [ ] T9.1 — Create docs/specs/thief-search-skills.md reference document
    - 판정 표(§1.1.1·§1.1.2), 서버 흐름(§3.3·§3.4), 흔적 기록(§1.1.3·§3.6), 와이어 계약과 버전, 입력란·표시, 원본과의 알려진 차이(§3.9), 결정 D1~D17 요지, 후속 토픽(엿봐·훔쳐) 자리. 300줄 미만.
  - [ ] T9.2 — Add version history to transport-protocol.md top and bottom
    - 상단: `PROTOCOL_VERSION = <BASE_V+1>` 줄(:31)과 "직전 bump" 문장(:33)을 이 토픽으로 교체(P4 예외).
    - 명령·이벤트 항목 각 1줄 추가(`world:hide` 항목 근처).
    - 하단 버전 이력 요약에 `<BASE_V>→<BASE_V+1>` 행 1줄 추가(현재 `56→57` 행 다음).
  - [ ] T9.3 — Update command-line-verbs.md, movement-rooms.md, world-view.md, class-skills.md
    - `command-line-verbs.md`: #344 행에서 `search`·`track` 제거, 매핑 1줄 추가.
    - `movement-rooms.md` :413·:424·:486: "추적 기록 미이식"을 기록 규칙 링크(`thief-search-skills.md`)로 교체.
    - `world-view.md`: "검색은 투영을 바꾸지 않는다" 1줄 추가. `class-skills.md`: 링크 1줄 추가.
- **Completion Criteria**:
  - [ ] `test -f docs/specs/thief-search-skills.md`, `wc -l` < 300
  - [ ] `grep -nE 'PROTOCOL_VERSION = ' docs/specs/transport-protocol.md`의 숫자가 `$((BASE_V + 1))`이고, `grep -nE "^ *- $BASE_V→$((BASE_V + 1)):" docs/specs/transport-protocol.md`가 1건이다
  - [ ] `grep -nE 'world:search|world:track' docs/specs/transport-protocol.md`가 명령·이벤트 항목과 하단 이력에서 나온다
  - [ ] `grep -nE '추적 기록 미이식' docs/specs/movement-rooms.md` exit 1
  - [ ] `grep -nE '^\| #344' docs/specs/command-line-verbs.md` 행에 `search`·`track`이 없다
  - [ ] P3 add-only 검사: `world-view.md`·`class-skills.md` 각각 `0`. `transport-protocol.md`·`movement-rooms.md`·`command-line-verbs.md`의 삭제 줄은 P4에 적힌 줄뿐이다
  - [ ] P7 상한 검사 출력 없음(`transport-protocol.md` B+4, `command-line-verbs.md` B+3, `movement-rooms.md` B+2, `world-view.md`·`class-skills.md` B+1)
  - [ ] P6 동결 파일 검사 exit 0, `pnpm turbo run build type-check lint test` 통과(문서만 바뀌어도 최종 확인)
- **Commit**: `docs(specs): 검색·추적 기준 문서를 만들고 관련 문서를 고친다`
  ```
  판정 표·흐름·흔적 기록·알려진 차이를 담은 탐색 기술 기준 문서를
  새로 둔다. 프로토콜 문서에 새 명령·이벤트와 버전 이력을 더하고,
  이동 문서의 추적 기록 미이식 문장과 동사 문서의 남는 passthrough
  표를 고친다.

  Refs #344
  Refs #206
  ```
