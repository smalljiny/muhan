# Implementation Plan: peek-steal-skills

## Overview

이슈 #344의 남은 두 동사 `엿봐`(원본 `peek`, command4.c:940-1028)와 `훔쳐`(원본 `steal`, command6.c:723-884)를 옮겨 #344를 끝낸다. 엿봐는 같은 방 몬스터·사람의 미착용 소지품 이름 목록을 보고(굴림 2회, 들키면 대상·방 통지), 훔쳐는 미착용 소지품 하나를 굴림 1회로 옮긴다(몬스터 `ItemInstance` → `toOwnedObject` 새 문서, 사람 → owner 교체. 둘 다 objects 문서 한 건 write, `markObjectDirty` 1회). 실패하면 대상·방에 알리고 몬스터면 적대를 등록한다. 판정 순서·확률·대기·문구는 원본 그대로이고, 사람 대상 훔쳐는 PvP 공용 게이트가 아닌 원본 고유 게이트(`stealPlayerGate`)를 쓴다. Story는 와이어(shared) → 순수 규칙(server) → 엿봐 핸들러·deps → 훔쳐 처리(영속) → 훔쳐 판정 → 등록·실소켓 → 입력란·표시(client) → 기준 문서 순서다. 커밋마다 build·type-check·lint·test가 통과하도록 나눴다.

## Spec Reference
> Based on: `docs/topics/peek-steal-skills/spec.md` (develop 1ffd80ce, D1~D20, Open Questions 없음)

## Prerequisites

모든 Story가 아래 정의를 쓴다. 명령은 zsh에서 그대로 돌아가게 썼다(glob 인자 없음, pathspec 마법은 작은따옴표).

**P-0 merge-base**: `MB=$(git merge-base HEAD origin/develop)`. 각 Story 검사 전에 `git fetch origin develop` 뒤 다시 계산한다. develop을 토픽 브랜치에 병합하면 MB가 바뀌므로 P-L 기준값을 다시 기록한다.

**P-S 삽입 자리**: 스펙 §3.7 표의 행 번호는 develop 5d293f36 기준이고 이미 조금 어긋났다(예: `commands.ts`의 `worldTrackCommandSchema,`는 지금 345행). 자리는 **행 번호가 아니라 앵커 줄 내용**으로 찾는다. 앵커는 각 Story Task에 적었다. 모든 자리는 검색·추적 항목 바로 뒤이고, `commands.ts` import만 `import * as aliasCommands from './aliasCommands.js'` 줄 바로 뒤다(D16 — #345의 `goCommandSchema` import 자리와 떼어 놓는다).

**P-V 프로토콜 번호(D13)**: `PROTOCOL_VERSION`은 `BASE_V + 1`이다. `BASE_V`는 MB의 값이다 — `git show "$MB":packages/shared/src/protocol/version.ts | grep -E 'PROTOCOL_VERSION = '`. 이 계획 시점 develop은 59이므로 60이다. 병행 토픽 smithy-forge-commands(#345)와 help-welcome-commands(#347 일부)가 둘 다 60으로 구현 중이다.
- 규칙: 나중에 병합되는 쪽이 `git merge origin/develop`으로 develop을 병합한 뒤 develop 값 + 1로 다시 매긴다(한 토픽이 먼저 병합되면 61, 둘 다 먼저면 62). 이력 주석의 양쪽 항목을 모두 남기고 번호 순서로 둔다.
- 재번호 때 고칠 곳(이 네 파일 밖에는 번호가 없다):
  - `packages/shared/src/protocol/version.ts` — `export const PROTOCOL_VERSION = NN` 1줄(현재 63행), 맨 끝 이 토픽 이력 항목의 머리 번호 `NN — peek-steal-skills:`와 "병합 직전 develop 값(BASE_V)"
  - `packages/shared/src/protocol/version.test.ts` — 5행 테스트 이름 `현재 와이어 프로토콜 버전은 NN이다`, 6행 `toBe(NN)`
  - `packages/shared/src/protocol/index.test.ts` — 97행 `expect(PROTOCOL_VERSION).toBe(NN)`
  - `docs/specs/transport-protocol.md` — 31행 `` **`version.ts`** — `PROTOCOL_VERSION = NN` ``, 33행 "직전 bump(NN-1 → NN, 프로토콜 vNN)" 문장, 하단 bump 요약(현재 864행 `58→59` 뒤)의 이 토픽 `NN-1→NN` 항목(Story 8 이후에만 있다)
- 재번호 뒤에는 MB를 다시 계산해 P-L 기준값 B를 새 MB에서 다시 재서 `line-baseline.txt`를 덮어쓰고, build·type-check·lint·test를 다시 돌린다. `command-line-verbs.md` 남는 passthrough 표에서 #344 행 삭제와 #345 행 삭제가 이웃해 병합 충돌이 나면 두 행이 모두 없는 상태로 푼다.
- 다른 문서, 코드 주석, `events.ts`·`peekSteal*.ts` 주석, `thief-search-skills.md`, `transport-protocol.md`의 명령·이벤트 줄에는 `(vNN)` 같은 번호 표기를 쓰지 않는다.

**P-L 줄 수 상한 기준값**: Story 1 시작 때(첫 편집 전) `docs/_local/topics/peek-steal-skills/line-baseline.txt`(git-ignored, 커밋하지 않음)에 `<경로> <B> <N>` 형식으로 아래 파일마다 한 줄씩 MB에서 실측한 B를 기록한다 — `git show "$MB":<경로> | wc -l | tr -d ' '`. 참고값은 스펙 §3.7의 develop 5d293f36 값이다.

| 경로 | 참고 B | N | N 근거 |
|---|---|---|---|
| `packages/shared/src/protocol/commands.ts` | 725 | 4 | import 1 + union 주석 1 + 2 |
| `packages/shared/src/protocol/events.ts` | 742 | 8 | import 1 + union 주석 1 + 6. `'skill'` 주석은 수정 1줄(순증 0) |
| `packages/shared/src/protocol/index.ts` | 309 | 24 | export 블록 2개(명령 6줄 + 이벤트 14줄 = 20) |
| `packages/shared/src/protocol/version.ts` | 63 | 4 | 빈 줄 + 이력 3줄, 상수는 수정 |
| `packages/shared/src/protocol/version.test.ts` | 13 | 0 | 수정 2줄 |
| `packages/shared/src/protocol/index.test.ts` | 129 | 0 | 수정 1줄 |
| `packages/server/src/world/hexFlags.ts` | 302 | 2 | `/** … */` 주석 1 + 상수 1 |
| `packages/server/src/ws/router.ts` | 504 | 10 | import 3 + 필드 주석·필드 2 + 등록 블록 4 = 9 |
| `packages/server/src/ws/commandRegistryDeps.ts` | 131 | 2 | import 1 + 조립 1 |
| `packages/client/src/commandLine/interpretCommandLine.ts` | 154 | 3 | import 1 + `HANDLERS` 2행 |
| `packages/client/src/components/describeEvent.ts` | 718 | 3 | import 1 + 분기 2줄 |
| `packages/client/src/transport/errorLifetime.ts` | 256 | 8 | (주석 1 + 2행) + (주석 1 + 4행) |
| `packages/client/src/components/combatLogFilter.ts` | 174 | 7 | 주석 1 + 6행 |
| `packages/client/src/transport/errorLifetime.test.ts` | 228 | 8 | `CLEARING_TYPES` 2행 + `NON_CLEARING_TYPES` 4행 = 6(주석을 달면 각 1줄) |
| `packages/client/src/components/combatLogFilter.test.ts` | 584 | 40 | 아래 산정 |
| `docs/specs/thief-search-skills.md` | 194 | 200 | 새 절(순증), 삭제 6줄 포함 |
| `docs/specs/transport-protocol.md` | 925 | 8 | 수정 2 + 명령 줄 1 + 이벤트 줄 1 + 하단 요약 1 = 순증 3 |
| `docs/specs/command-line-verbs.md` | 184 | 1 | 매핑 표 2행 추가 − 남는 표 1행 삭제(스펙은 B − 1 — 아래 "스펙과 다르게 판단한 점") |

`combatLogFilter.test.ts` N 산정(실제 파일 확인): 이 파일은 `EXPECTED: Record<EventType, boolean>`(13-132행)과 매핑 타입 `FIXTURES: { [K in EventType]: Extract<ServerEvent, {type: K}> }`(135-566행) **두 표**를 가진다. 새 이벤트 6개마다 두 곳에 행이 필요하다. `EXPECTED`는 `'world:trackObserved': false,`(58행) 바로 뒤 주석 1 + 6행 = 7. `FIXTURES`는 `'world:trackObserved'` 견본(350-353행) 바로 뒤 6개 견본이다. printWidth 100, 한글 폭 2 기준 최악값으로 `world:peeked` 6줄(`items` 배열 포함 한 줄이 97자 안팎이라 접힐 수 있음), `world:peekNoticed` 4줄(`world:trackObserved` 모양), `world:peekObserved` 6줄, `world:stole` 6줄, `world:stealNoticed` 5줄, `world:stealObserved` 6줄 = 33. 합계 40. `errorLifetime.test.ts`는 배열 두 개(`CLEARING_TYPES`·`NON_CLEARING_TYPES`)에 한 줄씩이라 6이고, 키 집합 비교 테스트(214-227행)가 `serverEventSchema` 전체와 대조하므로 두 배열에 빠짐없이 넣어야 한다.

상한 검사(출력 없음이 통과):

```bash
while read p b n; do c=$(wc -l < "$p" | tr -d ' '); [ "$c" -le $((b+n)) ] || echo "OVER $p $c > $((b+n))"; done < docs/_local/topics/peek-steal-skills/line-baseline.txt
```

바꾼 기존 파일은 모두 800줄 미만이어야 한다. 이미 800줄 이상인 `docs/specs/transport-protocol.md`는 B+N만 본다.

**P-N 새 파일 크기**: `git diff --name-only --diff-filter=A "$MB"`가 나열한 새 파일은 테스트 포함 모두 400줄 미만이고 아래 개별 상한(스펙 §3.1·§3.8)을 따른다.

| 파일 | 상한 |
|---|---|
| `packages/shared/src/protocol/peekStealCommands.ts` | < 60 |
| `packages/shared/src/protocol/peekStealEvents.ts` | < 140 |
| `packages/shared/src/protocol/peekStealCommands.test.ts` | < 120 |
| `packages/shared/src/protocol/peekStealEvents.test.ts` | < 200 |
| `packages/server/src/world/peekSteal.ts` | < 300 |
| `packages/server/src/world/peekSteal.test.ts` | < 380 |
| `packages/server/src/world/peekSteal.property.test.ts` | < 250 |
| `packages/server/src/ws/peekStealDeps.ts` | < 120 |
| `packages/server/src/ws/peekStealDeps.test.ts` | < 150 |
| `packages/server/src/ws/handlers/peekSteal.testutil.ts` | < 400 |
| `packages/server/src/ws/handlers/peek.ts` | < 220 |
| `packages/server/src/ws/handlers/peek.test.ts` | < 380 |
| `packages/server/src/ws/handlers/peek.property.test.ts` | < 250 |
| `packages/server/src/ws/handlers/stealCommit.ts` | < 220 |
| `packages/server/src/ws/handlers/stealCommit.test.ts` | < 350 |
| `packages/server/src/ws/handlers/stealMarkOrder.test.ts` | < 200 |
| `packages/server/src/ws/handlers/steal.ts` | < 300 |
| `packages/server/src/ws/handlers/steal.test.ts` | < 380 |
| `packages/server/src/ws/handlers/steal.property.test.ts` | < 250 |
| `packages/server/src/ws/router.peekSteal.test.ts` | < 150 |
| `packages/server/src/ws/peekStealSocket.integration.test.ts` | < 380 |
| `packages/client/src/commandLine/interpretPeekStealCommand.ts` | < 70 |
| `packages/client/src/commandLine/interpretPeekStealCommand.test.ts` | < 200 |
| `packages/client/src/commandLine/interpretPeekStealCommand.property.test.ts` | < 250 |
| `packages/client/src/components/describePeekStealEvent.ts` | < 110 |
| `packages/client/src/components/describePeekStealEvent.test.ts` | < 200 |

```bash
git diff --name-only --diff-filter=A "$MB" | while read f; do c=$(wc -l < "$f" | tr -d ' '); [ "$c" -lt 400 ] || echo "BIG $f $c"; done
```

개별 상한은 Story마다 그 Story가 만든 파일을 `wc -l`로 확인한다.

**P-A 추가 전용 검사**: 공유 파일은 P-S 자리에 항목만 더한다. `git diff --numstat "$MB" -- <파일>`의 **둘째 열(삭제 줄 수)** 로 본다(`grep '^-[^-]'`는 `-`로 시작하는 마크다운 목록 줄의 삭제를 세지 못한다). 둘째 열은 0이어야 하고, 아래 예외만 정해진 값이다.

| 파일 | 허용 삭제(=수정) 줄 수 | 내용 |
|---|---|---|
| `packages/shared/src/protocol/version.ts` | 1 | 상수 줄 |
| `packages/shared/src/protocol/version.test.ts` | 2 | 테스트 이름·`toBe` |
| `packages/shared/src/protocol/index.test.ts` | 1 | `toBe` |
| `packages/shared/src/protocol/events.ts` | 1 | `unveilCauseSchema`의 `'skill'` 위 주석(훔쳐도 같은 문구) |
| `docs/specs/transport-protocol.md` | 2 | 31행 상수 문장, 33행 직전 bump 문장 |
| `docs/specs/command-line-verbs.md` | 1 | 남는 passthrough 표의 `#344 도둑·탐색` 행 제거 |
| `docs/specs/thief-search-skills.md` | 6 | 1행 제목(도둑·탐색 기술로 넓힘), 3행 머리말(후속 토픽 이름 `thief-peek-steal-skills` 문장 정정), 170-173행 `## 후속 자리` 절(제목·빈 줄·문단·빈 줄) 제거(D15) |

PostToolUse 훅의 Prettier가 기존 파일 전체를 다시 포맷하면 P-A 삭제 열이 늘어난다. 기존 파일에 `prettier --write`를 파일 단위로 돌리지 않는다. 바꾼 줄만 손으로 맞추고, 훅이 다른 줄을 바꾸었으면 `git diff "$MB" -- <파일>`로 확인해 그 줄을 MB 내용으로 되돌린다. 새 파일은 전체 포맷해도 된다.

**P-F 동결 검사(스펙 §3.7)**: 아래 명령이 exit 0(출력 없음). 경로를 모두 적어 glob을 쓰지 않는다. #371이 고칠 `handlers/search.ts`·`handlers/track.ts`·`searchTrackDeps.ts`·`world/searchTrack.ts`를 포함한다.

```bash
git diff --exit-code "$MB" -- packages/server/src/ws/plugin.ts packages/server/src/ws/liveWorldWiring.ts packages/server/src/ws/liveWorldWiringBundle.ts packages/server/src/ws/itemCommandDeps.ts packages/server/src/ws/observerBroadcast.ts packages/server/src/ws/hideCooldowns.ts packages/server/src/ws/hideWiring.ts packages/server/src/ws/stealthRelease.ts packages/server/src/ws/invisibilityRelease.ts packages/server/src/ws/searchTrackDeps.ts packages/server/src/ws/handlers/search.ts packages/server/src/ws/handlers/track.ts packages/server/src/ws/handlers/give.ts packages/server/src/ws/handlers/get.ts packages/server/src/ws/handlers/itemHandlerCommon.ts packages/server/src/world/searchTrack.ts packages/server/src/world/roomTargetResolvers.ts packages/server/src/world/worldGraph.ts packages/server/src/combat/pvp.ts packages/server/src/combat/enmity.ts packages/server/src/combat/constants.ts packages/server/src/combat/combatTick.ts packages/server/src/items/toOwnedObject.ts packages/server/src/items/flagTransitions.ts packages/server/src/items/flags.ts packages/server/src/items/carriedTargetResolver.ts packages/server/src/items/inventoryOrder.ts packages/server/src/character/flags.ts packages/shared/src/worldGraph.ts packages/shared/src/schema/object.ts packages/shared/src/protocol/searchTrackCommands.ts packages/shared/src/protocol/searchTrackEvents.ts packages/shared/src/protocol/payloads.ts packages/shared/src/protocol/occupantRef.ts packages/client/src/commandLine/oracleVerbTable.ts packages/client/src/commandLine/argForms.ts packages/client/src/commandLine/interpretSearchTrackCommand.ts packages/client/src/commandLine/composer.ts packages/client/src/components/describeSearchTrackEvent.ts packages/client/src/components/EventLog.tsx packages/client/src/transport/wsClient.ts data/world
```

**P-T 기존 테스트 파일 수정 허용 목록**: `version.test.ts`·`index.test.ts`(번호 단언), `errorLifetime.test.ts`·`combatLogFilter.test.ts`(이벤트 6개 행 추가). 그 밖의 기존 `*.test.ts`·`*.test.tsx`는 diff 0이다 — `git diff --name-only --diff-filter=M "$MB" | grep -E '\.test\.'`의 출력이 이 네 경로의 부분집합이어야 한다. 수정한 파일과 사유는 PR 본문에 적는다(스펙 §3.7).

**P-G 추가 줄 한정 grep**: 문구·번호 표기 검사는 develop 기존 줄(예: `transport-protocol.md` 177행의 `(#344, v59)`, `thief-search-skills.md` 123행)의 오탐을 피하려고 `git diff "$MB"`의 추가 줄(`^\+[^+]`)로 한정하고 `grep -E`를 쓴다. 번호 표기 부재 검사는 출력 0, exit 1이 통과다:

```bash
git diff "$MB" -- . ':(exclude)packages/shared/src/protocol/version.ts' ':(exclude)packages/shared/src/protocol/version.test.ts' ':(exclude)packages/shared/src/protocol/index.test.ts' ':(exclude)docs/specs/transport-protocol.md' | grep -nE '^\+[^+].*(\(v[0-9]{2}\)|PROTOCOL_VERSION = [0-9])'
```

`transport-protocol.md`는 추가 줄 중 31·33행과 하단 요약 항목 밖에 번호가 없는지 Story 8에서 따로 본다.

**P-R 원본 대조 표 테스트 규약**: 원본 판정·문구를 고정하는 테스트 행마다 `// command4.c:<줄>`(엿봐) 또는 `// command6.c:<줄>`(훔쳐) 주석을 단다. S16 확률식은 줄마다(:828-829, :830, :831-832, :833, :834, :836-837, :839-840, :842, :843, :844, :845-850) 최소 한 행씩이다. 원문은 리터럴로 단언한다.

**기타**: 클라이언트 입력 예시와 문구 설명은 한국어 SOV 어순(`주정뱅이 엿봐`, `소주 주정뱅이 훔쳐`)을 쓴다. 몬스터 소지품 in-place splice(D9)는 라이브 가변 필드의 예외이며 그 밖의 상태 변경은 새 객체로 `register`한다.

## Story List

### [x] Story 1: 엿봐·훔쳐 와이어 명령·이벤트를 추가하고 프로토콜 번호를 올린다
- **Type**: tdd
- **Goal**: `world:peek`·`world:steal` 명령과 이벤트 6개를 새 파일 두 개에 두고 union·export·`PROTOCOL_VERSION`(BASE_V + 1)을 등록하며, 클라이언트의 `Record<ServerEvent['type'], …>` 분류 표 두 개와 그 테스트를 같은 커밋에서 갱신해 type-check를 통과시킨다.
- **Tasks**:
  - [x] T1.0 — Record merge-base line baselines in line-baseline.txt
    - P-0으로 MB를 계산하고, P-L 표의 18개 경로를 `git show "$MB":<경로> | wc -l`로 실측해 `<경로> <B> <N>`으로 기록한다(첫 편집 전)
  - [x] T1.1 — Write failing tests for peek and steal command schemas
    - 새 `packages/shared/src/protocol/peekStealCommands.test.ts`: `world:peek{target}`·`{target, ordinal:2, id}` 통과, `ordinal` 0·100 거부, 빈 `target` 거부(출처 `targetOrdinalPayloadSchema` 규칙 그대로), 알 수 없는 키 거부. `world:steal{target, victim}`·`{target, ordinal, victim, victimOrdinal, id}` 통과, `victim` 누락·`victimOrdinal` 0·100 거부. 두 정상 프레임이 `clientCommandSchema.safeParse` 성공
  - [x] T1.2 — Implement peekStealCommands.ts from targetOrdinalPayloadSchema
    - 새 `packages/shared/src/protocol/peekStealCommands.ts`(< 60): `worldPeekCommandSchema`·`worldStealCommandSchema`(strictObject, 이름·서수 필드 규칙은 `payloads.ts` `targetOrdinalPayloadSchema`의 shape에서 가져온다 — 줘 `recipient` 선례, D2). 머리말에 응답 경계(D3: 굴림 전 거부는 `error{rule_rejected}`, 굴림 결과는 상태 이벤트)
  - [x] T1.3 — Write failing tests for six peek and steal event schemas
    - 새 `packages/shared/src/protocol/peekStealEvents.test.ts`: `world:peeked` refine(`failed` ⇔ `targetMale === null`, `failed` ⇒ `items.length === 0`, `seen`에 빈 `items` 허용, `items` 원소 빈 문자열 거부), `world:stole`·`world:stealObserved`의 `victimKind` enum, `world:peekObserved.targetKind` enum, 이름 필드 `min(1)`, `actor` occupantRef, 알 수 없는 키 거부, `correlationId` 키 거부. 여섯 정상 견본이 `serverEventSchema.safeParse` 성공
  - [x] T1.4 — Implement peekStealEvents.ts with six state event schemas
    - 새 `packages/shared/src/protocol/peekStealEvents.ts`(< 140): 스펙 §3.5 그대로(`actor`는 `occupantRefShape`). 머리말에 수신 범위(본인·대상·관찰자, D4·D12)와 `world:unveiled{cause:'skill'}`·`inventory:*` 재사용
  - [x] T1.5 — Register peek and steal schemas in protocol barrels
    - `commands.ts`: import `import * as aliasCommands from './aliasCommands.js'` 줄 바로 뒤 1줄, union `worldTrackCommandSchema,` 바로 뒤 주석 1줄 + 2줄
    - `events.ts`: import `import * as searchTrackEvents from './searchTrackEvents.js'` 줄 바로 뒤 1줄, union `searchTrackEvents.worldTrackObservedEventSchema,` 바로 뒤 주석 1줄 + 6줄, `unveilCauseSchema`의 `'skill'` 위 주석 1줄을 훔쳐 투명 해제도 포함하도록 수정(번호 표기 없이)
    - `index.ts`: `} from './searchTrackEvents.js'` 줄 바로 뒤 export 블록 2개(스키마·타입)
  - [x] T1.6 — Bump PROTOCOL_VERSION to BASE_V + 1 with history entry
    - `version.ts`: 상수 1줄 수정, 59 항목 뒤 빈 줄 + 이력 항목(`NN — peek-steal-skills: 엿봐·훔쳐 명령 world:peek·world:steal과 이벤트 6종. 판별 union variant 추가로 구버전이 거부한다. 병합 직전 develop 값(BASE_V) + 1이며, 앞서면 develop + 1로 다시 매긴다(D13).`)
    - `version.test.ts` 5·6행, `index.test.ts` 97행 번호 수정
  - [x] T1.7 — Add six event rows to client classification tables and tests
    - `errorLifetime.ts` `CLEARS_TRANSIENT_ERROR`: `'world:tracked': true,` 바로 뒤 주석 1줄 + `world:peeked`·`world:stole` true, `'world:trackObserved': false,` 바로 뒤 주석 1줄 + `world:peekNoticed`·`world:peekObserved`·`world:stealNoticed`·`world:stealObserved` false
    - `combatLogFilter.ts` `COMBAT_LOG_TYPES`: `'world:trackObserved': false,` 바로 뒤 주석 1줄 + 6행 모두 false
    - `errorLifetime.test.ts`: `CLEARING_TYPES`의 `'world:tracked',` 뒤 2행, `NON_CLEARING_TYPES`의 `'world:trackObserved',` 뒤 4행
    - `combatLogFilter.test.ts`: `EXPECTED`의 `'world:trackObserved': false,` 뒤 주석 1줄 + 6행, `FIXTURES`의 `'world:trackObserved'` 견본 뒤 6개 와이어 유효 견본(각 타입의 정확한 형태)
- **Completion Criteria**:
  - [x] `docs/_local/topics/peek-steal-skills/line-baseline.txt`가 P-L 표의 18개 경로를 모두 담고, `git status --porcelain docs/_local` 출력이 비어 있다(git-ignored)
  - [x] `pnpm --filter shared exec vitest run src/protocol/peekStealCommands.test.ts src/protocol/peekStealEvents.test.ts src/protocol/version.test.ts src/protocol/index.test.ts` 통과
  - [x] `pnpm --filter client exec vitest run src/transport/errorLifetime.test.ts src/components/combatLogFilter.test.ts` 통과(키 집합 비교·FIXTURES 스키마 통과 포함)
  - [x] `grep -nE 'PROTOCOL_VERSION = ' packages/shared/src/protocol/version.ts`의 값이 P-V의 BASE_V + 1
  - [x] P-A: `git diff --numstat "$MB" -- packages/shared/src/protocol/commands.ts packages/shared/src/protocol/index.ts packages/client/src/transport/errorLifetime.ts packages/client/src/components/combatLogFilter.ts packages/client/src/transport/errorLifetime.test.ts packages/client/src/components/combatLogFilter.test.ts`의 모든 행 둘째 열 0, `events.ts` 1, `version.ts` 1, `version.test.ts` 2, `index.test.ts` 1
  - [x] P-L 상한 검사 출력 없음, P-N 검사 출력 없음(`peekStealCommands.ts` < 60, `peekStealEvents.ts` < 140, 테스트 < 120·< 200)
  - [x] P-F 동결 검사 exit 0, P-T 수정 테스트 파일이 허용 목록 안
  - [x] P-G 번호 표기 검사가 출력 0, exit 1
  - [x] `pnpm build && pnpm type-check && pnpm lint && pnpm test` 통과
- **Done**: d7726a454b8bf602e0398b6a18ffd3750c70bf5f
- **Commit**: `feat(shared): 엿봐·훔쳐 와이어 명령과 이벤트를 더한다`
  ```
  world:peek·world:steal 명령과 본인·대상·관찰자 시점의 상태 이벤트 여섯 개를
  새 파일에 두고 union에 등록한다. 판별 union variant 추가로 구버전이
  거부하므로 프로토콜 번호를 merge-base + 1로 올리고, 클라이언트 오류 수명·
  전투 로그 분류 표에 여섯 이벤트를 더한다.

  Refs #206
  ```

### [x] Story 2: 엿봐·훔쳐 순수 판정 규칙과 확률식을 추가한다
- **Type**: tdd
- **Goal**: `MUNSTL` 상수와 새 `world/peekSteal.ts`의 클래스 게이트·확률식·보호 검사·목록·물건 해석·훔쳐 게이트를 원본 식대로 만들고, 원본 줄 번호 표 테스트와 fast-check property로 고정한다.
- **Tasks**:
  - [x] T2.1 — Write failing source-table tests for peek rules and text
    - 새 `packages/server/src/world/peekSteal.test.ts`(P-R 규약): `PEEK_STEAL_CLASS`가 `combat/constants.ts`의 THIEF·INVINCIBLE·CARETAKER·SUB_DM·DM과 같음, `PEEK_STEAL_TEXT` 원문 전부(P1~P4·P7·P8 실패·P9 두 줄·P10 두 줄, S1~S3·S8~S15·S17·S18 원문, S10 "그(그녀)는 싸우는 중이 아닙니다." 원문 그대로)
    - `canPeekOrSteal`: class 0~7 false, 8(THIEF) true, 9~12 true — P2·S3 공통 // command4.c:959, command6.c:747
    - `peekChance`: 레벨 1·4·5, 대상 레벨이 더 높아 음수 → 0, CARETAKER·SUB_DM·DM → 100 // command4.c:1001-1005
    - `peekNoticeChance`: 레벨 1 → 20, 레벨 64에서 `min(90, …)` 상한 90 // command4.c:1009
    - `isPeekProtected`: MUNSTL(15)·MTRADE(37)·MPURIT(36) 각각 거부, DM은 통과 // command4.c:996
  - [x] T2.2 — Write failing tests for flag-overlap rows and peek item listing
    - §1.1.3 겹침 표 다섯 행(D7): 사람 flags의 PRCOLD(36)만 → `isPeekProtected` true, PBRWAT(37)만 → true, 비트 15는 사람 생산자가 없어 늘 꺼짐(합성 flags에 비트 15 없음을 확인), 대명사는 사람 `gender === 1`·몬스터 MMALES(12) 비트로 고르는 헬퍼(`targetIsMale`)
    - `listPeekItems`: OHIDDN·OSCENE 늘 제외, OINVIS는 관찰자 PDINVI일 때만 포함, 같은 이름 묶음 없음(D18), 입력 순서 유지 // object.c:174-200
    - `resolveCreatureItem`: 접두·서수, OINVIS는 PDINVI만, OHIDDN은 보지 않음(숨은 물건도 지목됨) // object.c:134-163
  - [x] T2.3 — Write failing tests for steal gates and every stealChance line
    - `stealCreatureGate`: MUNKIL → S9, 적 목록에 행위자 → S10, MUNKIL이 S10보다 먼저 // command6.c:788-797
    - `stealPlayerGate`: RNOKIL → S11, 행위자 비PCHAOS && class < SUB_DM → S12, 대상 비PCHAOS → S13, SUB_DM 이상은 S12·S13 우회, 순서 S11 → S12 → S13 // command6.c:800-813
    - `stealChance` S16 줄마다: THIEF 계수 4·INVINCIBLE 계수 3(:828-829), `dexBonus * 3`(:830), 대상 레벨이 높을 때만 `15 * (c(대상) − c(본인))` 감산·같거나 낮으면 감산 없음(:831-832), 최상위 임무 0(:833), 65 상한·음수 유지(:834), 임무·대상 MUNSTL 0(:836-837), DM 100(:839-840), 대상 DM 0(:842), 최상위 ONEWEV는 DM도 0(:843), 최상위 임무를 DM은 100(:844 건너뜀), 내용물 한 단계 임무·ONEWEV는 DM 아니면 0·DM이면 유지(:845-850), `questnum <= 0`은 임무 아님
  - [x] T2.4 — Add MUNSTL constant to hexFlags after MPURIT
    - `hexFlags.ts`: `export const MPURIT = 36` 바로 뒤 `/** 훔칠 수 없음 — MUNSTL(mtype.h:426). … */` 1줄 + `export const MUNSTL = 15` 1줄(D19)
  - [x] T2.5 — Implement peekSteal.ts pure rules, gates, chance and text table
    - 새 `packages/server/src/world/peekSteal.ts`(< 300): 스펙 §3.1 목록 전부 — `PEEK_STEAL_CLASS`, `PEEK_STEAL_TEXT`, `canPeekOrSteal`, `peekChance`, `peekNoticeChance`, `isPeekProtected`, `targetIsMale`, `listPeekItems`, `resolveCreatureItem`, `stealCreatureGate`, `stealPlayerGate`, `stealChance`(입력: 행위자 class·level·`dexBonus`, 대상 class·level·flags, 물건 `{questnum, flags, contents}`), `stealTransition`(항등 전이), `PEEK_WAIT_SEC = 5`, `STEAL_WAIT_SEC = 5`
    - `combat/`을 import하지 않는다(클래스 값은 로컬 사본). `items/flags.ts`의 `ONEWEV`, `hexFlags.ts`의 상수는 import한다. 순수 함수 — 입력을 바꾸지 않는다
  - [x] T2.6 — Add property tests for chance bounds and listing subsequence
    - 새 `packages/server/src/world/peekSteal.property.test.ts`(fast-check): `peekChance` ∈ [0, 100], `peekNoticeChance` ≤ 90, `stealChance`는 DM 행위자(대상 DM 아님·최상위 ONEWEV 아님)면 100이고 그 밖에는 ≤ 65, 비DM이 임무·ONEWEV·MUNSTL·대상 DM이면 0. `listPeekItems` 결과는 입력 이름 순서의 부분열이고 입력 배열·원소가 그대로(깊은 비교)
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/world/peekSteal.test.ts src/world/peekSteal.property.test.ts` 통과
  - [x] `grep -cE '// command6\.c:(828|830|831|833|834|836|839|842|843|844|845)' packages/server/src/world/peekSteal.test.ts`가 11 이상(S16 각 줄 최소 한 행)
  - [x] `grep -nE "^import .*from '\.\./combat/" packages/server/src/world/peekSteal.ts`가 출력 0, exit 1(계층 규약)
  - [x] P-A: `git diff --numstat "$MB" -- packages/server/src/world/hexFlags.ts` 첫째 열 2, 둘째 열 0
  - [x] P-L·P-N 출력 없음(`peekSteal.ts` < 300, 테스트 < 380·< 250), P-F exit 0(`combat/constants.ts`·`items/flags.ts`·`searchTrack.ts` 포함), P-T 허용 목록 안
  - [x] `pnpm build && pnpm type-check && pnpm lint && pnpm test` 통과
- **Done**: 427c788c47c6c907ff6b4dc4caa3a3b4d1b5272a
- **Commit**: `feat(server): 엿봐·훔쳐 원본 판정 규칙과 확률식을 더한다`
  ```
  MUNSTL 몬스터 비트를 더하고 직업 게이트, 엿봐 성공·들킴 확률, 보호 비트
  검사, 소지품 목록, 몬스터 소지품 해석, 훔쳐 몬스터·사람 게이트와 확률식을
  순수 함수로 둔다. 사람 대상에서 몬스터 비트 번호가 겹쳐 읽히는 원본 동작을
  그대로 재현하고, 원본 줄 번호 표와 property로 고정한다.

  Refs #206
  ```

### [x] Story 3: 엿봐 명령 핸들러와 도둑 기술 의존 묶음을 추가한다
- **Type**: tdd
- **Goal**: `assemblePeekStealDeps`가 시전·아이템 deps 참조와 대기 저장소 두 개를 싣고, `createPeekHandler`가 스펙 §3.2의 0~9단계를 원본 순서대로 처리한다.
- **Tasks**:
  - [x] T3.1 — Write failing deps test for reference identity and cooldowns
    - 새 `packages/server/src/ws/peekStealDeps.test.ts`: 시전 deps의 `liveRegistry`·`resolveRoom`·`resolveRoomCreature`·`resolveRoomPlayer`·`now`·`rng`·`releaseStealth`·`releaseInvisibility`·`sendToRoom`·`sendToCharacter`·`resolveCharacterName`·`resolveActorFlags`·`logger`와 아이템 deps의 `markObjectDirty`·`newObjectId`·방 뷰 입력(`resolveSightTraits`·`currentHour`)이 `toBe` 동일, `peekCooldowns`와 `stealCooldowns`가 서로 다른 인스턴스이고 한쪽 `consume`이 다른 쪽 `remaining`에 영향 없음, 두 번 조립하면 저장소가 새로 생긴다
  - [x] T3.2 — Implement assemblePeekStealDeps with two cooldown stores
    - 새 `packages/server/src/ws/peekStealDeps.ts`(< 120): `PeekStealHandlerDeps`(아이템 deps는 `itemCommandDeps.ts` 타입을 import하지 않고 구조적 필드 — `giveDeps.ts` 선례), `assemblePeekStealDeps(castDeps, itemDeps)`. 라우터 모듈을 import하지 않는다(D11)
  - [x] T3.3 — Create peekSteal testutil with live room, creature and players
    - 새 `packages/server/src/ws/handlers/peekSteal.testutil.ts`: 스크립트 rng(호출 수 기록), 고정 `now`, 방·몬스터(`inventory` 포함)·사람 엔트리 조립, `releaseStealth`·`releaseInvisibility`·송신 spy. Story 4·5가 확장한다
  - [x] T3.4 — Write failing peek handler tests for step order and notices
    - 새 `packages/server/src/ws/handlers/peek.test.ts`(P-R 규약):
    - 직업 거부(P2) → 실명 거부(P3)가 대상 해석보다 먼저(대상이 없어도 P3 문구), 둘 다 대기 미기록·rng 0회
    - 대상 없음(P4) "그런 사람 없어요!"는 대기 기록 전(뒤이은 정상 엿봐가 대기 거부되지 않음)
    - 리졸버가 낸 사람의 라이브 엔트리가 없으면 `error{internal}`, 대기 미기록
    - 대기 남음(P5) → `pleaseWaitMessage`, 대기 기록(P6) 뒤 보호 거부(P7)는 대기를 남긴다(다음 시도가 P5)
    - 숨은 몬스터(MHIDDN)·숨은 사람(PHIDDN)도 지목된다, 본인 지목 허용
    - 사람 대상에 PRCOLD 또는 PBRWAT가 켜져 있으면 P7 문구(D7), 행위자 DM이면 통과
    - 첫 굴림 > chance → `[world:peeked{outcome:'failed', targetMale:null, items:[]}]`, rng 1회
    - 첫 굴림 통과 뒤 들킴 굴림은 늘 소비: CARETAKER 행위자에서도 rng 2회이고 통지 없음
    - 들킴: 사람 대상에게 `world:peekNoticed{actor}`(투명 행위자여도 이름을 싣는다, D12), 행위자·대상을 뺀 관찰자에게 `world:peekObserved`(`alsoExclude:[대상]`·`subjectIds:[대상]`), 투명 행위자면 PDINVI 없는 관찰자 생략, 몬스터 대상은 대상 통지 없음
    - 본인 엿보기에서 들키면 `world:peekNoticed`가 본인 응답에 실린다(별도 송신 없음)
    - 성공 `world:peeked{outcome:'seen', targetMale, items}`: 사람은 `equipped === false`만, 몬스터는 `creature.inventory`, 소지 순서 유지, 빈 소지품 → `items: []`
    - 은신·투명을 풀지 않는다(`releaseStealth`·`releaseInvisibility` 0회), 상태·마킹 변화 없음
  - [x] T3.5 — Implement createPeekHandler following spec steps 0 to 9
    - 새 `packages/server/src/ws/handlers/peek.ts`(< 220): `now` 1회, `composeCharacterFlags` 1회, 리졸버 몬스터 → 사람, 관찰 송신은 `broadcastToObservers` + `actorObservedFor`, 대상 송신은 `isolateCall`로 격리
  - [x] T3.6 — Add property test fixing peek rng consumption count
    - 새 `packages/server/src/ws/handlers/peek.property.test.ts`(fast-check): 임의 클래스(0~12)·레벨·대상 레벨·보호 비트·실명·대기 상태·rng 스크립트에서 rng 호출 수가 굴림 전 거부 0, 첫 굴림 실패 1, 그 밖 2이고, 응답 이벤트가 모두 `serverEventSchema`를 통과하며 라이브 엔트리 참조가 그대로다
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/ws/peekStealDeps.test.ts src/ws/handlers/peek.test.ts src/ws/handlers/peek.property.test.ts` 통과
  - [x] `peek.test.ts`가 들킴 굴림 소비를 `rng` 호출 수 2로 단언하는 CARETAKER 케이스를 가진다(`grep -nE 'CARETAKER' packages/server/src/ws/handlers/peek.test.ts` 출력 1줄 이상)
  - [x] P-L·P-N 출력 없음(`peek.ts` < 220, `peekStealDeps.ts` < 120, `peek.test.ts` < 380), P-F exit 0(`observerBroadcast.ts`·`roomTargetResolvers.ts`·`hideCooldowns.ts`·`searchTrackDeps.ts` 포함), P-T 허용 목록 안
  - [x] `pnpm build && pnpm type-check && pnpm lint && pnpm test` 통과
- **Done**: 1a5beeecfea9bc90e3697d384050f70b72d384a9
- **Commit**: `feat(server): 엿봐 명령 핸들러와 도둑 기술 의존 묶음을 더한다`
  ```
  시전·아이템 의존을 참조 그대로 싣고 엿봐·훔쳐 대기 저장소를 따로 두는
  묶음을 만든다. 엿봐는 직업·실명·대상·대기·보호 비트 순서로 거르고, 성공
  굴림 뒤 들킴 굴림을 늘 소비해 들키면 대상과 방에 알린다. 은신·투명은
  풀지 않는다.

  Refs #206
  ```

### [x] Story 4: 훔쳐 성공·실패 처리와 물건 이동 영속 경로를 추가한다
- **Type**: tdd
- **Goal**: 새 `stealCommit.ts`가 스펙 §3.4의 성공 두 갈래(몬스터 M·사람 P)와 실패를 처리하고, 두 갈래 모두 objects 문서 한 건에 `markObjectDirty` 1회임을 실 `DirtyTracker` 호출 순서 테스트로 고정한다.
- **Tasks**:
  - [x] T4.1 — Write failing tests for creature and player success branches
    - 새 `packages/server/src/ws/handlers/stealCommit.test.ts`:
    - M 성공: 새 `_id = newObjectId()`, `toOwnedObject(item, thiefId, _id, stealTransition)` 문서 owner가 행위자, `creature.inventory` 배열은 같은 참조이고 그 인스턴스만 빠짐(in-place splice), 행위자 `inventory`는 `insertByInventoryOrder` 위치, 응답 `[선두?, world:stole{outcome:'stolen', victimKind:'creature', itemName}, inventory:added{item, index}]`
    - M 변환 실패(`ok:false`): 로그 1회, `error{internal, '물건을 훔치지 못했습니다'}`, 몬스터 소지품·행위자 인벤·마킹 그대로
    - P 성공: 교체 문서 `{...object, owner:{type:'character', id: thiefId}}`, 대상 `register(withoutObject)` → 행위자 `register(insertByInventoryOrder)`, 대상에게 `inventory:removed{ids:[object._id]}`만(문구 없음), 응답 `[선두?, world:stole{…, victimKind:'player'}, inventory:added]`
    - P `isStorableObject` 실패: `error{internal}`, 두 엔트리 참조 그대로
    - 무게·개수 한도를 넘는 행위자도 성공(한도 검사 없음, D9)
    - 성향·경험치·LT_PLYKL 변화 없음, 추가 rng 호출 없음(D10)
  - [x] T4.2 — Write failing tests for failure notices and enemy registration
    - 몬스터 실패: `registerEnemy`로 `creature.enemies` 끝에 행위자 추가, 방이 RNOKIL이어도 등록(D20), 응답 `world:stole{outcome:'failed', victimKind:'creature'}`
    - 사람 실패: 대상에게 `world:stealNoticed{actor, itemName}`(격리 송신 — 송신 예외가 응답을 막지 않음), 적대 등록 없음
    - 관찰자 `world:stealObserved{actor, victimName, victimKind}`: 행위자·대상 제외, 사람 대상이면 `alsoExclude:[대상]`·`subjectIds:[대상]`
    - 실패는 상태·마킹을 바꾸지 않는다
  - [x] T4.3 — Implement stealCommit success and failure functions
    - 새 `packages/server/src/ws/handlers/stealCommit.ts`(< 220): `commitStealFromCreature`·`commitStealFromPlayer`·`commitStealFailure`. `toOwnedObject`·`insertByInventoryOrder`·`withoutObject`·`isStorableObject`·`registerEnemy`·`broadcastToObservers`·`isolateCall`은 import만 한다(동결 파일). 한 동기 블록 안에서 splice/register → `markObjectDirty` 1회
  - [x] T4.4 — Add mark-order test with real DirtyTracker for both branches
    - 새 `packages/server/src/ws/handlers/stealMarkOrder.test.ts`(< 200, `itemCommandMarkOrder.test.ts` 모양): M은 `register(행위자)` → `markObjectDirty(새 문서)`, P는 `register(대상)` → `register(행위자)` → `markObjectDirty(교체 문서)`를 `invocationCallOrder`로 단언. 실 `DirtyTracker`에 objects 키 정확히 1개(문서 `_id`), 캐릭터 키 0개, flush 때 objects write 1회
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/ws/handlers/stealCommit.test.ts src/ws/handlers/stealMarkOrder.test.ts src/ws/itemCommandMarkOrder.test.ts` 통과
  - [x] 마킹 순서 테스트가 두 갈래 모두 `markObjectDirty` 호출 수 1과 `invocationCallOrder` 순서를 단언하고, 캐릭터 마킹 호출 수 0을 단언한다
  - [x] `git diff "$MB" -- packages/server/src/ws/handlers/stealCommit.ts | grep -nE '^\+[^+].*markCharacterDirty'`가 출력 0, exit 1
  - [x] P-L·P-N 출력 없음(`stealCommit.ts` < 220, `stealCommit.test.ts` < 350, `stealMarkOrder.test.ts` < 200), P-F exit 0(`toOwnedObject.ts`·`give.ts`·`itemHandlerCommon.ts`·`enmity.ts`·`inventoryOrder.ts` 포함), P-T 허용 목록 안
  - [x] `pnpm build && pnpm type-check && pnpm lint && pnpm test` 통과
- **Done**: f7fe9186a4f0dcdaab3d09d158cfcd12a09af4ff
- **Commit**: `feat(server): 훔쳐 성공·실패 처리와 물건 이동 영속 경로를 더한다`
  ```
  몬스터 소지품은 줍기와 같은 변환으로 새 소유 문서를 만들어 몬스터 목록에서
  빼고, 사람 소지품은 줘와 같은 owner 교체로 옮긴다. 두 갈래 모두 물건 문서
  한 건만 마킹해 복제 창이 없고, 그 순서를 실 dirty 추적기로 고정한다. 실패는
  대상·방에 알리고 몬스터면 적대를 등록한다.

  Refs #206
  ```

### [x] Story 5: 훔쳐 명령 판정 순서를 원본대로 처리한다
- **Type**: tdd
- **Goal**: `createStealHandler`가 스펙 §3.3 0~10단계(은신 해제 → 대기 → 투명 해제 → 대기 기록 → 대상 → 게이트 → 실명 → 물건 → 확률 굴림)를 원본 순서대로 처리하고 Story 4의 처리 함수로 넘기며, 물건 보존 property가 통과한다.
- **Tasks**:
  - [x] T5.1 — Write failing steal handler tests for gate order and releases
    - 새 `packages/server/src/ws/handlers/steal.test.ts`(P-R 규약):
    - 직업 거부(S3): 은신 유지(`releaseStealth` 0회), 대기 미기록, rng 0회
    - 대기 거부(S5): 은신은 풀림(`releaseStealth` 1회), 투명은 유지(`releaseInvisibility` 0회) — 은신 해제(대기 전)·투명 해제(대기 뒤)
    - 투명 행위자: 대기 통과 뒤 `releaseInvisibility(id, 'skill')`, 이후 모든 응답(대상 없음·게이트 거부·물건 없음·성공·실패)에 `world:unveiled{cause:'skill'}` 선두
    - 대기 기록(S7) 뒤 거부는 대기를 남긴다(대상 없음 S8 뒤 재시도가 S5)
    - 대상 해석: 몬스터 → 사람, 숨은 몬스터 지목 가능, 본인 지목 → S8, 행위자 실명 + 사람 대상 → S8 "그런건 여기 없습니다.", 행위자 실명 + 몬스터 대상 → S14 "당신은 눈이 멀어 훔칠 수 없습니다."(실명 분기)
    - 몬스터 게이트 S9(MUNKIL)·S10(이미 적, 원문 "그(그녀)는 싸우는 중이 아닙니다." — 대명사는 MMALES), 사람 게이트 S11~S13 순서, `checkPvpGate`를 부르지 않음(D8)
    - 물건 없음(S15): 사람은 `resolveUnwornObject`(착용품·OINVIS 비감지 제외), 몬스터는 `resolveCreatureItem`(OHIDDN 물건도 지목됨), 대명사 문구
    - 확률: `rng(1,100) <= chance` 성공, `chance` 음수(예: 대상 레벨이 훨씬 높음)면 굴림 1에서도 실패, DM 행위자 100%(굴림 100 성공), 최상위 ONEWEV는 DM도 0%(굴림 1 실패), 민첩 보너스는 `bonusOf(effectiveStatsAt(character, now).dex)` 변환
    - 사람 대상 라이브 엔트리 없음 → `error{internal}`, 대기는 이미 기록
  - [x] T5.2 — Implement createStealHandler delegating to stealCommit
    - 새 `packages/server/src/ws/handlers/steal.ts`(< 300): `now` 1회, 해제 뒤 엔트리로 flags 재합성, `unveiledLead`·`withLead`, `stealCreatureGate`·`stealPlayerGate`·`stealChance`, 성공·실패는 `stealCommit.ts` 함수 호출. 대상 `class == DM`은 몬스터 `creature.class`·사람 `character.class`, 대상 MUNSTL은 몬스터 `creature.flags`·사람 `resolveActorFlags(대상)`
  - [x] T5.3 — Add property tests for item conservation and wire validity
    - 새 `packages/server/src/ws/handlers/steal.property.test.ts`(fast-check): 임의 클래스·레벨·민첩·성향(PCHAOS)·방 RNOKIL·대상 종류·rng 스크립트에서
    - (a) 사람 대상: 성공이면 두 사람 소지품 id 합집합이 이동 전과 같고 총 개수 같음(복제 없음), 그 물건 하나만 owner가 행위자로 바뀜. 아니면 두 엔트리 `inventory`가 참조까지 그대로
    - (b) 몬스터 대상: 성공이면 몬스터 소지품 −1·행위자 +1, 행위자 새 항목은 하나뿐. 실패·거부면 몬스터 소지품 배열 길이 불변
    - (c) 응답 이벤트가 모두 `serverEventSchema` 통과, (d) rng 호출 수 ≤ 1
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/ws/handlers/steal.test.ts src/ws/handlers/steal.property.test.ts src/ws/handlers/stealCommit.test.ts` 통과
  - [x] `git diff "$MB" -- packages/server/src/ws/handlers/steal.ts | grep -nE '^\+[^+].*checkPvpGate'`가 출력 0, exit 1(D8)
  - [x] `steal.test.ts`가 대기 거부 케이스에서 `releaseStealth` 1회·`releaseInvisibility` 0회를 함께 단언한다
  - [x] P-L·P-N 출력 없음(`steal.ts` < 300, `steal.test.ts` < 380, `steal.property.test.ts` < 250), P-F exit 0(`pvp.ts`·`carriedTargetResolver.ts`·`stealthRelease.ts`·`invisibilityRelease.ts` 포함), P-T 허용 목록 안
  - [x] `pnpm build && pnpm type-check && pnpm lint && pnpm test` 통과
- **Done**: 492e7a17aeffb6bb8fc860024ddf87b806c4bef3
- **Commit**: `feat(server): 훔쳐 명령 판정 순서를 원본대로 처리한다`
  ```
  은신은 대기 검사 전, 투명은 대기 통과 뒤 풀고 대기를 기록한 다음 대상·
  몬스터 게이트 또는 원본 고유의 사람 선악 게이트·실명·물건 순서로 거른다.
  확률 굴림 한 번으로 성공·실패 처리에 넘기며, PvP 공용 게이트는 쓰지 않는다.
  이동 전후 물건 총수가 보존됨을 property로 고정한다.

  Refs #206
  ```

### [x] Story 6: 엿봐·훔쳐 명령을 등록하고 실소켓으로 검증한다
- **Type**: tdd
- **Goal**: `peekSteal` 묶음이 있을 때만 두 명령을 등록하고 부팅 조립에 연결해, 실소켓에서 64번 방 `주정뱅이`의 `소주` 엿봐·훔쳐와 사람 대상 훔쳐 성공·실패를 본인·대상·관찰자 쪽에서 확인한다.
- **Tasks**:
  - [x] T6.1 — Write failing router test for conditional peekSteal registration
    - 새 `packages/server/src/ws/router.peekSteal.test.ts`(< 150, `router.searchTrack.test.ts` 모양): 묶음 없으면 `world:peek`·`world:steal` 모두 `unknown_type`, 있으면 각 핸들러로 디스패치. `buildGameCommandDeps`가 `peekSteal`을 싣고 `rng`·`liveRegistry`·`markObjectDirty`가 wiring과 `toBe` 동일
  - [x] T6.2 — Register peekSteal handlers in router and command registry deps
    - `router.ts`: `import { createTrackHandler } from './handlers/track.js'` 바로 뒤 3줄(`createPeekHandler`·`createStealHandler`·`PeekStealHandlerDeps` 타입), `readonly searchTrack?: SearchTrackHandlerDeps` 바로 뒤 주석 1줄 + `readonly peekSteal?: PeekStealHandlerDeps`, `world:track` 등록 블록(`if (deps?.searchTrack !== undefined) { … }`) 바로 뒤 `if (deps?.peekSteal !== undefined) { … }` 블록
    - `commandRegistryDeps.ts`: `import { assembleSearchTrackDeps } from './searchTrackDeps.js'` 바로 뒤 1줄, `searchTrack: assembleSearchTrackDeps(wiring.castDeps),` 바로 뒤 `peekSteal: assemblePeekStealDeps(wiring.castDeps, wiring.itemDeps),` 1줄
  - [x] T6.3 — Add live-socket integration test for room 64 and player theft
    - 새 `packages/server/src/ws/peekStealSocket.integration.test.ts`(< 380, `searchTrackSocket.integration.test.ts` 모양, `scriptedCombatRng`)
    - 64번 방(`쓰레기장`), 도둑 레벨 1 A: `world:peek{target:'주정뱅이'}` → A `world:peeked{outcome:'seen', targetMale:true, items:['소주']}`, 곧바로 다시 → 대기 `error{rule_rejected}`
    - `world:steal{target:'소주', victim:'주정뱅이'}` 성공 → A `world:stole{stolen, creature}`·`inventory:added`, 저장 flush 뒤 objects 문서 owner가 A, 몬스터 소지품 0
    - 하네스 시계가 고정이라 재시도는 다른 도둑 B로: 몬스터 소지품이 있는 상태에서 실패 → B `world:stole{failed, creature}`, 몬스터 `enemies`에 B, 관찰자 C `world:stealObserved`
    - 사람 대상: 성향 chaos 도둑 D·E와 관찰자 F. D가 E의 물건 성공 → E `inventory:removed`, flush 뒤 문서 owner 교체. 다른 도둑 G(chaos)가 E에게 실패 → E `world:stealNoticed`, F `world:stealObserved`, G 응답 `world:stole{failed, player}`
    - 들킴 경로 1건: 도둑이 사람 대상을 엿보다 들킴 → 대상 `world:peekNoticed`, 관찰자 `world:peekObserved`
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/ws/router.peekSteal.test.ts src/ws/peekStealSocket.integration.test.ts src/ws/router.searchTrack.test.ts src/ws/searchTrackSocket.integration.test.ts` 통과
  - [x] 통합 테스트가 `주정뱅이`·`소주`·`64`를 사용하고 flush 뒤 objects 문서 owner를 단언한다(`grep -nE '주정뱅이|소주' packages/server/src/ws/peekStealSocket.integration.test.ts` 출력 2줄 이상)
  - [x] P-A: `git diff --numstat "$MB" -- packages/server/src/ws/router.ts packages/server/src/ws/commandRegistryDeps.ts` 모든 행 둘째 열 0
  - [x] P-L·P-N 출력 없음(`router.ts` ≤ B+10, `commandRegistryDeps.ts` ≤ B+2), P-F exit 0(`plugin.ts`·`liveWorldWiring.ts`·`liveWorldWiringBundle.ts`·`itemCommandDeps.ts`·`data/world` 포함), P-T 허용 목록 안
  - [x] `pnpm build && pnpm type-check && pnpm lint && pnpm test` 통과
- **Done**: a717c137eb94408cb15ec78b2608edd49da32fb9
- **Commit**: `feat(server): 엿봐·훔쳐 명령을 등록하고 실소켓 통합 테스트를 더한다`
  ```
  도둑 기술 묶음이 있을 때만 world:peek·world:steal을 라우터에 등록하고 부팅
  조립에 연결한다. 실데이터 쓰레기장 방의 주정뱅이 소지품 엿보기·훔치기,
  몬스터 적대 등록, 사람 대상 훔치기 성공·실패를 본인·대상·관찰자 소켓과
  저장 뒤 문서 소유자로 확인한다.

  Refs #206
  ```

### [x] Story 7: 엿봐·훔쳐 입력란 해석과 결과 문구를 추가한다
- **Type**: tdd
- **Goal**: SOV 입력 `<대상> 엿봐`·`<물건> <대상> 훔쳐`가 스펙 §3.6 표대로 로컬 거부되거나 와이어 명령으로 가고, 이벤트 6개가 원문 문구로 그려진다.
- **Tasks**:
  - [x] T7.1 — Write failing tests for interpretPeekStealCommand table rows
    - 새 `packages/client/src/commandLine/interpretPeekStealCommand.test.ts`: `엿봐` → 로컬 거부 "누구의 소지품을 보려구요?", `100.주정뱅이 엿봐`처럼 서수 범위 밖 → "그런 사람 없어요!", `주정뱅이 엿봐` → `world:peek{target:'주정뱅이'}`, `2.주정뱅이 엿봐` → `ordinal:2`, 둘째 이후 인자 버림
    - `훔쳐` → "무엇을 훔치려구요?", `소주 훔쳐` → "누구한테서 훔치려구요?", 대상 서수 범위 밖·물건 서수 범위 밖 → "그런건 여기 없습니다.", `소주 주정뱅이 훔쳐` → `world:steal{target:'소주', victim:'주정뱅이'}`, 서수 1 생략, 셋째 이후 인자 버림, 33자 이상 이름은 32자 절단, `모두`·`모든소주`는 이름 그대로
    - `interpretCommandLine` 경유 결과가 같고 passthrough(`debug:echo`)가 아니다
  - [x] T7.2 — Implement interpretPeekStealCommand and add two HANDLERS rows
    - 새 `packages/client/src/commandLine/interpretPeekStealCommand.ts`(< 70): `toArgNameForm`(동결 `argForms.ts` import)
    - `interpretCommandLine.ts`: `import { interpretSearchTrackCommand } from './interpretSearchTrackCommand.js'` 바로 뒤 import 1줄, `['track', (parsed) => interpretSearchTrackCommand('track', parsed)],` 바로 뒤 `['peek', …]`·`['steal', …]` 2행(D17)
  - [x] T7.3 — Add property test that peek and steal lines never yield bad_payload
    - 새 `packages/client/src/commandLine/interpretPeekStealCommand.property.test.ts`(fast-check): 임의 인자 열(서수 접두·긴 이름·공백·한글 포함)의 `… 엿봐`·`… 훔쳐` 줄은 로컬 거부이거나 `clientCommandSchema.safeParse` 성공인 명령만 만든다
  - [x] T7.4 — Write failing literal tests for describePeekStealEvent
    - 새 `packages/client/src/components/describePeekStealEvent.test.ts`(§3.6 표 전 행): `world:peeked` failed `실패하였습니다!`, seen 남 `그의 소지품: 소주, 단검`, 여 `그녀의 소지품: …`, 빈 목록 `그는 아무것도 들고 있지 않습니다.`·`그녀는 …`, `world:peekNoticed` `철수님이 당신의 소지품을 슬쩍 엿봅니다.`, `world:peekObserved` 사람 대상 `철수님이 영희님의 소지품을 슬쩍 엿봅니다.`·몬스터 대상 `철수님이 주정뱅이의 소지품을 슬쩍 엿봅니다.`, `world:stole` stolen `훔쳤습니다.`, failed 사람 `실패하였습니다.`·몬스터 `실패하였습니다.\n그가 당신을 공격합니다.`(성별 무관), `world:stealNoticed` `철수님이 당신에게서 소주을(를) 훔치려고 합니다.`, `world:stealObserved` 사람·몬스터 두 형태, 그 밖 이벤트 → `undefined`
  - [x] T7.5 — Implement describePeekStealEvent and delegate from describeEvent
    - 새 `packages/client/src/components/describePeekStealEvent.ts`(< 110)
    - `describeEvent.ts`: `import { describeSearchTrackEvent } from './describeSearchTrackEvent'` 바로 뒤 import 1줄, `if (searchTrackText !== undefined) return searchTrackText` 바로 뒤 2줄
- **Completion Criteria**:
  - [x] `pnpm --filter client exec vitest run src/commandLine/interpretPeekStealCommand.test.ts src/commandLine/interpretPeekStealCommand.property.test.ts src/components/describePeekStealEvent.test.ts` 통과
  - [x] 기존 입력란 테스트가 수정 없이 통과(`pnpm --filter client exec vitest run src/commandLine`), P-T 출력에 새로 수정된 테스트 파일 없음
  - [x] P-A: `git diff --numstat "$MB" -- packages/client/src/commandLine/interpretCommandLine.ts packages/client/src/components/describeEvent.ts` 모든 행 둘째 열 0
  - [x] P-L·P-N 출력 없음(`interpretPeekStealCommand.ts` < 70, `describePeekStealEvent.ts` < 110), P-F exit 0(`oracleVerbTable.ts`·`argForms.ts`·`composer.ts`·`EventLog.tsx`·`describeSearchTrackEvent.ts` 포함)
  - [x] `pnpm build && pnpm type-check && pnpm lint && pnpm test` 통과
- **Done**: 4f5e9c5aef54145fe8a1a438422a8cef76fdec07
- **Commit**: `feat(client): 엿봐·훔쳐 입력란 해석과 결과 문구를 더한다`
  ```
  대상 엿봐와 물건 대상 훔쳐 줄을 와이어 명령으로 보내고, 원본에서 직업
  검사보다 앞서는 인자 부족과 와이어가 받지 못하는 서수만 입력란에서
  거부한다. 엿보기·훔치기 결과와 대상·관찰자 통지를 원문 문구로 그린다.

  Refs #206
  ```

### [ ] Story 8: 도둑·탐색 기준 문서에 엿봐·훔쳐 절을 추가한다
- **Type**: config
- **Goal**: `docs/specs/thief-search-skills.md`에 엿봐·훔쳐 절을 더하고 제목을 넓히며 §후속 자리를 지우고, `transport-protocol.md`·`command-line-verbs.md`를 갱신해 #344를 닫는다.
- **Tasks**:
  - [ ] T8.1 — Add peek and steal sections to thief-search-skills.md
    - 1행 제목을 `# 도둑·탐색 기술 — 검색·추적·엿봐·훔쳐 (search-track-skills, peek-steal-skills)` 형태로 넓힌다(수정 1줄). 3행 머리말의 후속 토픽 문장을 "엿봐·훔쳐는 `peek-steal-skills`가 더한 §엿봐·훔쳐 절이 담당한다"로 고친다(수정 1줄, 이름 정정 D15)
    - 170-173행 `## 후속 자리` 절을 지운다(4줄). 그 절의 `주문 추적`(`magictrack`) 문장은 새 절의 범위 문단으로 옮긴다
    - `## 검증` 절 뒤·`## 유효한 결정` 앞에 `## 엿봐·훔쳐` 절을 더한다: 구성 요소 표(§3.1), 원본 판정 표 P1~P10·S1~S18과 S16 식(원본 줄 번호), 원본 헬퍼·플래그 겹침 표(§1.1.3), 서버 흐름(§3.2·§3.3), 처리·영속 순서(§3.4, D9 마킹 1회), 와이어 요약(번호 표기 없음), 입력란·표시 표(§3.6), 원본과의 알려진 차이 표, 검증 파일 목록
    - `## 유효한 결정` 표 뒤에 엿봐·훔쳐 결정 표(스펙 D1~D20 중 유효 항목, 행 머리 `PS1`… 형태로 기존 D1~D17과 구분)
  - [ ] T8.2 — Add verb mapping rows and remove the #344 leftover row
    - `command-line-verbs.md`: 매핑 표 `track` (추적) 행 바로 뒤 `peek`(엿봐, `global.c` 위치·`command4.c:940-1028`)·`steal`(훔쳐, `command6.c:723-884`) 2행(링크 `thief-search-skills.md`), 남는 passthrough 표의 `| #344 도둑·탐색 | …` 행 제거(삭제 1줄)
  - [ ] T8.3 — Update transport-protocol.md constant, last bump and lists
    - 31행 `PROTOCOL_VERSION = NN`(수정 1줄), 33행 "직전 bump" 문장을 이 토픽 내용(엿봐·훔쳐 명령·이벤트 6종, 파일 `peekStealCommands.ts`·`peekStealEvents.ts`, 상세는 `thief-search-skills.md`)으로(수정 1줄)
    - 명령 목록 `world:search`·`world:track` 줄(현재 177행) 바로 뒤 `world:peek`·`world:steal` 1줄, 이벤트 목록의 검색·추적 이벤트 항목 바로 뒤 이벤트 6종 1줄 — 둘 다 번호 표기 없음
    - 하단 bump 요약의 `58→59` 항목 바로 뒤 `NN-1→NN` 항목 1줄
- **Completion Criteria**:
  - [ ] `grep -nE '^## (엿봐·훔쳐|후속 자리)' docs/specs/thief-search-skills.md`가 `## 엿봐·훔쳐` 1줄만 낸다
  - [ ] `grep -nE 'thief-peek-steal-skills' docs/specs/thief-search-skills.md`가 출력 0, exit 1
  - [ ] `grep -cE 'command6\.c:(828|830|831|833|834|836|839|842|843|844|845)' docs/specs/thief-search-skills.md`가 11 이상(S16 식 줄마다 기록)
  - [ ] P-A: `git diff --numstat "$MB" -- docs/specs/thief-search-skills.md` 둘째 열 6, `docs/specs/transport-protocol.md` 둘째 열 2, `docs/specs/command-line-verbs.md` 첫째·둘째 열 2·1
  - [ ] `grep -nE '#344' docs/specs/command-line-verbs.md`의 출력에 남는 passthrough 표 행이 없다(매핑 표 행만)
  - [ ] `git diff "$MB" -- docs/specs/transport-protocol.md | grep -nE '^\+[^+].*world:peek.*\(v[0-9]{2}\)'`가 출력 0, exit 1
  - [ ] P-G 번호 표기 검사 출력 0, exit 1. P-L(`thief-search-skills.md` ≤ B+200, `transport-protocol.md` ≤ B+8, `command-line-verbs.md` ≤ B+1)·P-N 출력 없음, P-F exit 0, P-T 허용 목록 안
  - [ ] `pnpm build && pnpm type-check && pnpm lint && pnpm test` 통과
- **Commit**: `docs(specs): 도둑·탐색 기준 문서에 엿봐·훔쳐 절을 더한다`
  ```
  엿봐·훔쳐의 원본 판정 표와 확률식, 플래그 번호 겹침, 서버 흐름, 물건 이동
  영속 순서, 원본과의 차이를 검색·추적 기준 문서의 새 절로 두고 후속 자리
  절을 지운다. 동사 매핑 두 행을 더하고 남는 passthrough 표에서 도둑·탐색
  행을 지우며, 프로토콜 문서에 명령·이벤트와 번호 변경을 기록한다.

  Closes #344
  Refs #206
  ```

## 스펙과 다르게 판단한 점

1. **`command-line-verbs.md` 줄 수**: 스펙 §3.7은 B − 1(#344 행 삭제만)이다. 그러나 매핑 표에는 같은 이슈의 `search`·`track`과 병행 토픽의 `give`·`burn` 등 입력란이 받는 동사가 모두 행으로 있다. 이 표에 `peek`·`steal`이 빠지면 기준 문서가 실제 `HANDLERS`와 어긋난다. 그래서 매핑 표에 2행을 더하고 상한을 B + 1로 둔다(삭제 1줄은 스펙과 같다). #345 자리(`info_obj` 행 뒤)와는 열 줄 이상 떨어져 있다.
2. **추가 테스트 파일 두 개**: 스펙 §3.8 목록에 없는 `ws/handlers/peek.property.test.ts`(엿봐 rng 소비 횟수 property)와 `client/.../interpretPeekStealCommand.property.test.ts`(입력란 `bad_payload` 없음 property — 스펙은 property 내용만 적고 파일을 정하지 않았다), 공용 `ws/handlers/peekSteal.testutil.ts`를 둔다. 모두 400줄 미만 규칙을 따른다.
3. **`thief-search-skills.md` 허용 삭제 6줄**: 스펙은 "§후속 자리를 지운다"·"제목을 넓힌다"·"이름을 고친다"만 적었다. 이를 1행·3행 수정과 170-173행 삭제로 구체화했다. 기존 `## 와이어` 절 123행의 번호 문장과 D1·D15 행은 고치지 않는다.
4. **삽입 자리 행 번호**: 스펙 §3.7의 행 번호가 develop 1ffd80ce에서 조금 어긋나 있어(예: `commands.ts`의 `worldTrackCommandSchema,`는 342행이 아니라 345행) 앵커 줄 내용으로 자리를 지정했다(P-S). 자리 자체는 스펙과 같다.
