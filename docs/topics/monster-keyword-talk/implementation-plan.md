# Implementation Plan: monster-keyword-talk

## Overview

원본 `대화`(`talk`, `legacy/muhan/src/command8.c:798-869`)와 대화 행동(`talk_action`, :883-1010) 가운데 공격(ATTACK)·행동(ACTION)·주기(GIVE)를 이식한다. 한글 내용 대화 파일 61개를 새 변환기 `packages/port/convertTalk.js`로 `data/talk/talk.json`에 옮기고(주문 갈래 데이터 포함), 서버가 조립 때 한 번 읽어 몬스터를 `이름 공백→_ + '-' + 레벨`로 찾는다. 몬스터 인스턴스에 기본 대화 문구 `talk` 선택 필드를 싣고, 와이어 명령 `talk:ask`와 이벤트 `talk:replied`·`talk:observed`를 더해 PROTOCOL을 71로 올린다. 순수 판정(K1~K8·A1·A2·G2~G7), 핸들러·deps·등록, 입력란·표시를 원본 판정 순서·문구대로 만든다. 주문(CAST) 행동은 응답 줄까지만 내고 후속 토픽 `monster-talk-cast`로 넘기며(D3), 임무 아이템 주기는 포트 문구로 거부한다(D11). 구현 Story 6개(변환기·자원 → 자원 경계·인스턴스 필드 → 와이어 → 순수 판정 → 서버 흐름 → 클라이언트)로 나누고, 앞 Story만으로도 빌드·테스트가 초록이다(자원만 있으면 읽는 코드가 실데이터 테스트뿐, 와이어만 있으면 `unknown_type`, 핸들러만 있으면 입력란은 passthrough). 기준 문서 `docs/specs/monster-talk.md`와 `save-policy.md`·`creature-spawn.md`·`social-chat.md`·`glossary.md` 갱신은 문서 단계가 맡고 Story로 두지 않는다. 스펙 §3.9 줄 수 표에 오른 와이어·동사 표 문서(`transport-protocol.md` 번호 행, `command-line-verbs.md` #347 행)는 그 변경을 만드는 Story가 함께 고친다.

## Spec Reference

> Based on: `docs/topics/monster-keyword-talk/spec.md` (확정 커밋 a5da4fdc, 이 계획에서 수정하지 않는다)
> Decisions: `docs/topics/monster-keyword-talk/spec-decisions.md`

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행한다. 도구에 넘기는 glob 인자와 git pathspec 와일드카드는 모두 작은따옴표로 감싼다. 아래 줄 번호는 develop a5da4fdc 작업 트리에서 계획 작성 때 Read·Grep으로 확인한 값이고, 착수 때 MB에서 다시 확인한다(P-G).

### P-0 기준점과 도우미

```bash
git fetch origin
MB=$(git merge-base origin/develop HEAD)
# 추가 줄만 뽑는다(파일 머리 '+++' 제외). 경로 인자를 받는다.
added() { git diff -U0 "$MB" -- "$@" | grep -E '^\+[^+]' ; }
# 삭제 줄만 뽑는다(파일 머리 '---' 제외).
removed() { git diff -U0 "$MB" -- "$@" | grep -E '^-[^-]' ; }
```

- 새 파일은 만들자마자 `git add -N <path>`로 의도 추가해 `git diff "$MB"`·`--numstat`에 잡히게 한다(`data/talk/talk.json` 포함).
- 로컬 기록은 `docs/_local/topics/monster-keyword-talk/`(git-ignored)에 둔다.

### P-L 줄 수 상한

- 첫 Story 시작 전에 아래 표의 기존 파일마다 MB 시점 줄 수 B를 잰다: `git show "$MB:<path>" | wc -l` → `docs/_local/topics/monster-keyword-talk/line-baseline.txt`(한 줄에 `<path> <B>`). B가 표의 "스펙 B"와 다르면 표의 N(증가분)은 그대로 쓰고 B만 새 값으로 바꾼다.
- 각 Story 커밋 전 `wc -l <path>`가 B + N 이하인지 확인한다. N은 스펙 §3.9 표를 그대로 쓰고, "조정" 행만 이 계획 값을 쓴다(사유 병기).
- 새 코드·테스트 파일은 모두 400줄 미만(스펙 §3.1의 파일별 상한이 더 작으면 그 값), 기존 파일은 800줄 미만을 유지한다. **예외**: 생성물 `data/talk/talk.json`은 줄 수 상한 대상이 아니다(조정 — 스펙 §3.9 "새 파일은 모두 400줄 미만"은 코드·테스트 기준이며, 항목 393개를 `JSON.stringify(…, 2)`로 쓰면 수천 줄이 된다. `data/help/help.json` 선례).

| 파일 | 스펙 B | N | Story | 비고 |
|---|---|---|---|---|
| `packages/shared/src/worldGraph.ts` | 329 | +8 | 2 | |
| `packages/shared/src/index.ts` | 145 | +≤8 | 2 | **조정**(스펙 표에 없음). 자원 스키마 export 블록(주석 1 + export 블록)을 24행 `getDirectionHints` export 뒤에 둔다 — 스펙 §3.1 표 "packages/shared/src/index.ts(또는 talk 배럴)" |
| `packages/server/src/world/creatureFactory.ts` | 239 | +6 | 2 | |
| `packages/server/src/world/spawn.ts` | 194 | +4 | 2 | raw 타입은 `SpawnTemplate & { id }`라 Pick에 `talk`를 더하면 따라온다 — 매핑 줄(주석 + 1)만 더한다 |
| `packages/server/src/world/hexFlags.ts` | 304 | +4 | 2 | |
| `packages/shared/src/protocol/commands.ts` | 773 | +3 | 3 | |
| `packages/shared/src/protocol/events.ts` | 783 | +4 | 3 | 병행 두 토픽 합산 800 위험 — P-B "800 규칙" |
| `packages/shared/src/protocol/index.ts` | 442 | +18 | 3 | |
| `packages/shared/src/protocol/version.ts` | 102 | +4 | 3 | 값 줄 ±0, 71 단락(빈 주석 줄 + 2~3줄) |
| `packages/shared/src/protocol/version.test.ts` | 13 | +0 | 3 | |
| `packages/shared/src/protocol/index.test.ts` | 129 | +0 | 3 | |
| `packages/client/src/components/combatLogFilter.ts` | 206 | +3 | 3 | |
| `packages/client/src/components/combatLogFilter.test.ts` | 685 | +24 | 3 | |
| `packages/client/src/components/streamChannel.test.ts` | 335 | +2 | 3 | |
| `packages/client/src/transport/errorLifetime.ts` | 289 | +3 | 3 | |
| `packages/client/src/transport/errorLifetime.test.ts` | 251 | +2 | 3 | |
| `docs/specs/transport-protocol.md` | 965 | +2 | 3 | 새 직전 행 1 + 변경 이력 1 |
| `packages/server/src/ws/router.ts` | 573 | +7 | 5 | |
| `packages/server/src/ws/commandRegistryDeps.ts` | 148 | +3 | 5 | 실제 +2 예정 — 아래 P-J 4 |
| `packages/client/src/commandLine/interpretCommandLine.ts` | 178 | +2 | 6 | |
| `packages/client/src/components/describeEvent.ts` | 745 | +3 | 6 | 800 미만 유지 |
| `docs/specs/command-line-verbs.md` | 195 | +0 | 6 | 행·문장 수정 |
| `docs/specs/save-policy.md`·`creature-spawn.md`·`social-chat.md`·`docs/glossary.md` | 330·182·193·174 | +0 | — | Story에서 고치지 않는다(문서 단계, P-F) |

### P-A 추가 전용

- 각 Story 커밋 전 `git diff --numstat "$MB"`의 삭제 열(둘째 열)이 아래 표의 파일을 빼고 모두 `0`이다. 표의 파일은 삭제 수가 기대값과 같고, 삭제된 줄이 "바뀌는 줄" 범위 안에 있다(`git diff -U0 "$MB" -- <path>`의 hunk 머리 `@@ -a,b` 범위로 확인).
- 바꾼 줄만 prettier 형식으로 맞춘다. 파일 전체 포맷은 하지 않는다(무관한 줄 삭제가 P-A에 잡힌다).
- 기존 파일의 삽입은 모두 앵커 줄 **뒤에 새 줄을 넣는** 방식이다. 앵커 줄 자체(쉼표·주석 포함)를 고치지 않는다.

| 파일 | 기대 삭제 | Story | 바뀌는 줄 (a5da4fdc 기준, MB에서 다시 확인) |
|---|---|---|---|
| `packages/shared/src/protocol/version.ts` | 1 | 3 | 102행 `export const PROTOCOL_VERSION = 70` |
| `packages/shared/src/protocol/version.test.ts` | 2 | 3 | 5행 테스트 이름, 6행 `toBe(70)` |
| `packages/shared/src/protocol/index.test.ts` | 1 | 3 | 97행 `toBe(70)` |
| `docs/specs/transport-protocol.md` | 2 | 3 | 31행 `PROTOCOL_VERSION = 70` 값, 33행 `- 직전 bump(69 → 70 …`의 맨 앞 단어 |
| `docs/specs/command-line-verbs.md` | 2 | 6 | 149행 #347 남는 passthrough 행, 155행 "남는다" 문장 |

그 밖의 모든 기존 파일(위 P-L 표의 코드 파일 전부, `combatLogFilter.test.ts`·`streamChannel.test.ts`·`errorLifetime.test.ts` 포함)은 삭제 0이다.

### P-F 동결 파일

각 Story 커밋 전 아래 경로마다 `git diff --exit-code "$MB" -- '<path>'`가 exit 0이다. 첫 Story 시작 전 경로마다(와일드카드 행은 그 패턴으로) `git ls-tree -r --name-only "$MB" -- '<path>' | head -1`이 한 줄을 내는지 확인하고, 비면 `MISSING <path>`로 기록해 보고한 뒤 멈춘다.

- 스펙 §3.9 동결 목록 전부: `packages/shared/src/schema/`, `packages/shared/src/economy/`, `packages/shared/src/protocol/socialActions.ts`·`chatEvents.ts`·`magicEvents.ts`·`tradeCommands.ts`·`tradeEvents.ts`, `packages/shared/src/magic/`, `packages/server/src/world/markCharacterDirty.ts`·`markCharacterDirty.test.ts`·`roomTargetResolvers.ts`·`worldGraph.ts`(서버 쪽)·`randomSpawn.ts`, `packages/server/src/repo/`, `packages/server/src/save/`, `packages/server/src/combat/`, `packages/server/src/magic/`, `packages/server/src/chat/`, `packages/server/src/items/`, `packages/server/src/ws/liveWorldWiring.ts`·`liveWorldWiringBundle.ts`·`itemCommandDeps.ts`·`stealthRelease.ts`·`observerBroadcast.ts`·`tradeDeps.ts`·`merchantGates.ts`·`mongoSocketHarness.testutil.ts`·`wsTestClient.testutil.ts`, `packages/server/src/ws/handlers/trade.ts`·`socialAction.ts`·`'cast*.ts'`·`itemHandlerCommon.ts`, `packages/server/src/help/`, `data/world/`, `data/help/`, `packages/client/src/commandLine/oracleVerbTable.ts`·`tokenizeCommandLine.ts`·`resolveVerb.ts`·`argForms.ts`·`interpretTradeCommand.ts`·`interpretSocialAction.ts`, `packages/client/src/components/socialActionPhrases.ts`·`describeSocialEvent.ts`·`streamChannel.ts`·`EventLog.tsx`, `packages/client/src/transport/wsClient.ts`, `docs/specs/persistence.md`, `legacy/`.
- `packages/port/` 기존 파일 전부: `convertWorld.js`·`templates.js`·`parseRoom.js`·`roomFilesSync.js`·`convertHelp.js`·`ksx1001Table.js`·`package.json`과 그 테스트 7개(`convertWorld.test.js`·`convertWorld.carry.test.js`·`templates.test.js`·`templates.carry.test.js`·`parseRoom.test.js`·`roomFilesSync.test.js`·`convertHelp.test.js`). **조정**: 스펙 목록에 없는 `ksx1001Table.js`·`package.json`을 더했다(작업 트리에 있는 기존 파일).
- 문서 단계 몫(Story에서 고치지 않음): `docs/specs/save-policy.md`, `docs/specs/creature-spawn.md`, `docs/specs/social-chat.md`, `docs/glossary.md`. 새 `docs/specs/monster-talk.md`는 Story에서 만들지 않는다(각 Story 커밋에 이 경로가 없어야 한다).
- `docs/topics/monster-keyword-talk/spec.md`, `docs/topics/monster-keyword-talk/spec-decisions.md`.

### P-G 공유 파일 삽입 자리

스펙 §3.9 자리(교환 항목 바로 뒤, D18)를 따른다. 착수 때 각 행의 확인 명령을 MB에서 돌려 "앵커 줄"이 그 줄 번호에 그대로 있는지 본다. 줄 번호만 다르면 앵커 기준으로 넣고 `line-baseline.txt`에 새 번호를 적는다. 앵커 문자열이 없으면 P-X로 멈춘다.

확인 명령 틀: `git show "$MB:<path>" | grep -nF '<앵커>'` → 기대 `<줄>:<앵커 줄>` 한 줄.

| 파일 | 앵커(줄) | 넣는 것 | Story |
|---|---|---|---|
| `packages/shared/src/worldGraph.ts` | `  description?: string`(204) | 뒤에 JSDoc + `talk?: string` | 2 |
| `packages/shared/src/index.ts` | `export { getDirectionHints } from './worldGraph.js'`(24) | 뒤에 주석 1 + `talkCorpusSchema`·`talkEntrySchema`·`talkActionSchema`·`TALK_RESPONSE_MAX`·타입 export 블록 | 2 |
| `packages/server/src/world/creatureFactory.ts` | `  \| 'description'`(60), `    description: src.description ?? '',`(184) | 각 뒤에 주석 + `\| 'talk'` / 주석 + `talk: src.talk ?? '',` | 2 |
| `packages/server/src/world/spawn.ts` | `      description: c.description,`(75) | 뒤에 주석 + `talk: c.talk,` | 2 |
| `packages/server/src/world/hexFlags.ts` | `export const MPURIT = 36`(56) | 뒤에 JSDoc + `MTALKS = 23`, JSDoc + `MTLKAG = 26` | 2 |
| `packages/shared/src/protocol/commands.ts` | `import { itemTradeCommandSchema } from './tradeCommands.js'`(24), `  itemTradeCommandSchema,`(571) | import 1줄 / 주석 1 + `talkAskCommandSchema,` | 3 |
| `packages/shared/src/protocol/events.ts` | `import * as tradeEvents from './tradeEvents.js'`(41), `  tradeEvents.itemTradeObservedEventSchema,`(639) | `import * as talkEvents …` / 주석 1 + 두 스키마 2줄 | 3 |
| `packages/shared/src/protocol/index.ts` | `} from './tradeEvents.js'`(229) | export 블록 둘(명령·`TALK_TEXT`, 이벤트·타입) | 3 |
| `packages/shared/src/protocol/version.ts` | ` * 추가로 구버전이 거부한다. 병합 직전 develop 값(69) + 1이며, 앞서면 develop + 1로 다시 매긴다(D11).`(100) | 뒤에 ` *` + 71 단락, 102행 값 71 | 3 |
| `packages/client/src/components/combatLogFilter.ts` | `  'item:tradeObserved': false,`(155) | 주석 1 + `'talk:replied': false`·`'talk:observed': false` | 3 |
| `packages/client/src/transport/errorLifetime.ts` | `  'item:tradeObserved': false,`(83) | 주석 1 + `'talk:replied': true`·`'talk:observed': false` | 3 |
| `packages/client/src/components/combatLogFilter.test.ts` | EXPECTED `  'item:tradeObserved': false,`(121), FIXTURES `'item:tradeObserved'` 객체 닫는 `  },`(584) | 2행 / 두 픽스처 객체 | 3 |
| `packages/client/src/components/streamChannel.test.ts` | `  'item:tradeObserved': 'game',`(84) | 2행 `'game'` | 3 |
| `packages/client/src/transport/errorLifetime.test.ts` | 갱신 목록 `  'item:traded',`(58), 비갱신 목록 `  'item:tradeObserved',`(169) | `'talk:replied',` / `'talk:observed',` | 3 |
| `docs/specs/transport-protocol.md` | 31행 값, 33행 `- 직전 bump(69 → 70`, 896행 `  - 69→70: #343` | 값 71, 33행 위 새 직전 행 + 33행 맨 앞 단어 `그 전`, 896행 뒤 이력 1줄 | 3 |
| `packages/server/src/ws/router.ts` | `import type { TradeHandlerDeps } from './tradeDeps.js'`(53), `  readonly trade?: TradeHandlerDeps`(188), `trade` 등록 블록 닫는 `  }`(364) | import 2줄 / 주석 1 + `readonly talk?: TalkHandlerDeps` / `if (deps?.talk !== undefined) { registry.set('talk:ask', …) }` 3줄 | 5 |
| `packages/server/src/ws/commandRegistryDeps.ts` | `import { assembleTradeDeps } from './tradeDeps.js'`(10), `    trade: assembleTradeDeps(…),`(117) | import 1줄 / `talk: assembleTalkDeps(wiring.castDeps, wiring.itemDeps, wiring.objectTemplates),` | 5 |
| `packages/client/src/commandLine/interpretCommandLine.ts` | `import { interpretTradeCommand } from './interpretTradeCommand.js'`(26), `  ['trade', interpretTradeCommand],`(62) | import 1줄 / `['talk', interpretTalkCommand],` | 6 |
| `packages/client/src/components/describeEvent.ts` | `import { describeTradeEvent } from './describeTradeEvent'`(163), `  if (tradeText !== undefined) return tradeText`(269) | import 1줄 / 분기 2줄 | 6 |
| `docs/specs/command-line-verbs.md` | 149행 `\| #347 안내·공동체 \|`, 155행 `#347 가운데` | 149행에서 `` `talk`(대화), `` 삭제, 155행 문장 수정 | 6 |

병행 `vote-booth-ballot`은 finger 항목 뒤(각 union·export 끝)와 `packages/shared/src/index.ts` 105행 뒤를, `follow-group-commands`는 우편 뒤·게시판 앞을 쓴다고 각 스펙에 적혀 있다 — 이 토픽 자리(교환 뒤, `index.ts` 24행 뒤)와 변경되지 않는 줄 둘 이상 떨어진다. 병합 충돌이 나면 두 쪽 줄을 모두 남긴다.

### P-T 기존 테스트 전수 가드

**전수 grep 결과(a5da4fdc, 계획 작성 때 실행)** — 첫 Story 시작 전 아래 명령을 다시 돌려 hit 목록이 이 표와 같은지 확인한다. 새 hit가 있으면(develop 병합으로 생긴 가드 등) 그 가드가 이 토픽 변경(`CreatureInstance.talk`, 새 이벤트 타입 둘, 새 명령 타입 하나, PROTOCOL 71, 명령 deps 새 키 `talk`)에 걸리는지 판단하고, 걸리는데 아래 허용 목록에 없으면 P-X로 멈춘다.

| # | 명령 | hit | 이 토픽 영향 |
|---|---|---|---|
| 1 | `grep -rnE 'EXPECTED_KEYS\|SNAPSHOT_KEYS' packages --include='*.ts'` | `markCharacterDirty.test.ts:574·622`, `reconnectRevert.testutil.ts:123`, `reconnectRevert.regression.test.ts:22·185·199·372` | 없음 — 둘 다 캐릭터 스키마·스냅샷 키 집합이다. 이 토픽은 캐릭터 스키마를 바꾸지 않는다(`schema/` 동결) |
| 2 | `grep -rnE 'Object\.keys\([^)]*\)\.sort\(\)' packages --include='*.ts' --include='*.js'` | 약 50건: deps 키 집합(`tradeDeps.test.ts:43`·`giveDeps.test.ts:65`·`merchantDeps.test.ts:47` 등 deps 파일별, `liveWorldWiring.test.ts:297·345`, `itemCommandDeps.test.ts:146`, `castWiring.test.ts:22`, `fleeWiring.test.ts:31·58`), 방·아이템 키(`worldGraph.test.ts:195·218`), 문구 표 키(`tradeWire.test.ts:72`, `classChangeCommands.test.ts:80`), `caster.test.ts:75·87`, `errorLifetime.test.ts:182·243·248`, `composer.test.ts:268·286·287` 등 | `errorLifetime.test.ts:243·248`만 걸린다 — `CLEARS_TRANSIENT_ERROR` 키 = `serverEventSchema` 타입 집합이므로 `errorLifetime.ts`에 2행, 테스트의 갱신·비갱신 목록에 각 1행(허용 목록). 나머지는 이 토픽이 바꾸지 않는 객체다(`worldGraph.test.ts:195`는 `RoomNode` 키, `:218`은 아이템 키 — `CreatureInstance` 아님). 새 `talkDeps.ts` 키 집합은 새 `talkDeps.test.ts`가 정한다 |
| 3 | `grep -rnE "Record<(ServerEvent\['type'\]\|EventType)" packages/client/src --include='*.ts'` | `combatLogFilter.ts:16`, `errorLifetime.ts:29`, `combatLogFilter.test.ts:13`(EXPECTED), `streamChannel.test.ts:22`(EXPECTED) | 네 표 모두 type-check가 새 이벤트 두 타입 행을 요구한다 → 두 소스 표(Story 3 코드)와 두 테스트 표(허용 목록). `combatLogFilter.test.ts` FIXTURES도 같은 키 집합이라 두 객체를 더한다. `streamChannel.ts`는 희소 표 기본값 `'game'`이라 고치지 않는다 |
| 4 | `grep -rnE '(fromEmbedded\|fromTemplate)\([^)]*\)\)\.(toEqual\|toStrictEqual)' packages/server/src --include='*.ts'` | `creatureFactory.test.ts:135`(같은 입력 두 결과 비교) | 없음 — 양쪽 모두 `talk`를 갖는다 |
| 5 | `grep -rnE "creatures(\[[0-9]\])?\)\.(toEqual\|toStrictEqual)\(" packages/server/src --include='*.ts'` | `roomView.visibility.test.ts:111`, `liveWorldBinding.test.ts:133`, `liveWorldWiring.test.ts:440` | 없음 — 방 뷰 투영(`instanceId·name·level`)이라 인스턴스 필드가 늘어도 같다 |
| 6 | `grep -rnE 'toBe\(70\)\|PROTOCOL_VERSION = 70' packages docs/specs --include='*.ts' --include='*.md'` | `version.ts:102`, `version.test.ts:6`, `index.test.ts:97`, `transport-protocol.md:31` | 넷 모두 71로 바꾼다(허용 목록, P-B) |
| 7 | `grep -rnE "'talk:\|talk\?:" packages --include='*.ts' --include='*.tsx'` | 0건 | 이름 충돌 없음. `'talk'` 문자열은 `oracleVerbTable.ts:154`(동결)와 `helpDocs.ts:94`(도움말 번호 표 키, 무관)뿐 |
| 8 | `grep -rnE 'toEqual\(\{ chat:' packages/server/src/ws/commandRegistryDeps.test.ts` | `:258` | 묶음 없는 갈래의 정확 일치다. `talk:`는 묶음 있는 갈래 반환 객체(`trade:` 뒤)에만 넣어야 깨지지 않는다(Story 5 완료 기준) |
| 9 | `grep -rnE 'ORACLE_VERB_TABLE\.length' packages/client/src --include='*.ts'` | `oracleVerbTable.test.ts:7`(`toBe(345)`) | 없음 — 동사 표는 동결 |
| 10 | `grep -rln 'buildGameCommandDeps' packages/server/src` | 53개 파일(통합 테스트 다수) | `buildGameCommandDeps`가 `assembleTalkDeps` 기본 인자로 `data/talk/talk.json`을 읽는다 — Story 1이 자원을 커밋하므로 Story 5 이후 모든 조립 경로에서 파일이 있다. 경로 기준이 모듈 위치라 테스트 cwd와 무관하다(`helpCorpus.ts:16` 선례) |

**기존 테스트 수정 허용 목록** — 아래만 기존 테스트 파일의 줄을 바꾸거나 더한다. 그 밖의 기존 테스트 파일은 줄을 더하지도 고치지도 않는다(새 테스트는 새 파일). 몬스터 픽스처 리터럴은 `talk`가 선택 필드라 그대로 컴파일된다.

| 파일 | 허용 범위 | Story |
|---|---|---|
| `packages/shared/src/protocol/version.test.ts` | 5행 이름("…버전은 71이다")·6행 `toBe(71)` | 3 |
| `packages/shared/src/protocol/index.test.ts` | 97행 `toBe(71)` | 3 |
| `packages/client/src/components/combatLogFilter.test.ts` | EXPECTED 121 뒤 `'talk:replied': false`·`'talk:observed': false`(주석 1 허용), FIXTURES 584 뒤 유효한 `talk:replied`·`talk:observed` 픽스처 객체 둘 | 3 |
| `packages/client/src/components/streamChannel.test.ts` | EXPECTED 84 뒤 `'talk:replied': 'game'`·`'talk:observed': 'game'` | 3 |
| `packages/client/src/transport/errorLifetime.test.ts` | 갱신 목록 58 뒤 `'talk:replied',`, 비갱신 목록 169 뒤 `'talk:observed',` | 3 |

확인 명령(각 Story 커밋 전): `git diff --name-only "$MB" -- 'packages/**/*.test.ts' 'packages/**/*.test.tsx' 'packages/**/*.test.js' 'packages/**/*.testutil.ts'`에서 `git diff --name-only --diff-filter=A "$MB"`(새 파일)를 뺀 목록이 위 표의 그 Story까지 행 파일만이다.

### P-X 계획 밖 변경이 필요하면 멈춤

- P-T 허용 목록 밖 기존 테스트가 실패하면 그 테스트를 고치지 않는다. 구현을 되돌리지도 커밋하지도 않고 멈춘 뒤, 실패한 테스트 이름·단언·원인 추정을 보고한다.
- P-F 동결 파일, P-G 표 밖 기존 파일, P-L 상한을 넘는 변경이 필요해지면 같은 방식으로 멈추고 보고한다(파일·필요한 변경·사유).
- 스펙 실측값(61·393·294·8·23·54·14, 유령 49, 빈 키 22, 맞는 파일 57, 도달 가능 56·356·258·7·23·54·14, 임무 {337, 346})과 실행 결과가 다르면 기대값을 고치지 않고 멈춰 차이를 보고한다.

### P-V 검증 명령

각 Story 커밋 전 루트에서 아래가 모두 기대대로다.

```bash
pnpm build          # exit 0
pnpm type-check     # exit 0
pnpm lint           # exit 0
pnpm test           # exit 0 (실 Mongo 테스트, packages/port node --test 포함)
pnpm deps:check 2>&1 | grep -nE 'talk'   # 경고 모드라 exit 0으로 끝난다. talk 경로가 든 위반 줄 0 → grep exit 1, 출력 없음
pnpm knip 2>&1 | grep -nE 'talk'         # --no-exit-code. talk 경로가 든 미사용 보고 0 → grep exit 1, 출력 없음
```

**금지 패턴(추가 줄 한정)** — 모두 "출력 0, exit 1"이 기대값이다.

```bash
added 'packages/server' 'packages/shared' 'packages/client' | grep -E 'console\.(log|debug)'
added 'packages' | grep -E ':\s*any\b|as any\b'
added 'packages/server/src/talk' 'packages/server/src/ws/handlers/talk.ts' 'packages/server/src/ws/talkDeps.ts' | grep -E 'Date\.now\(\)|Math\.random\(\)'
added 'packages/server/src/talk' 'packages/server/src/ws/handlers/talk.ts' | grep -E 'markCharacterDirty|saveNow|peekPending'
added 'packages/port/convertTalk.js' | grep -E "require\('(shared|server|client|zod)"
```

- 셋째 줄: 판정은 rng seam만 쓴다(§3.5).
- 넷째 줄: 캐릭터 마킹은 기존 `releaseStealth` seam 안에서만 일어난다(D12).
- 다섯째 줄: `port`는 다른 워크스페이스·npm 패키지에 의존하지 않는다(`port-isolated`).
- 변환기 CLI 진입부의 `console.log`(`convertHelp.js` 선례)는 첫 줄 검사 범위(`packages/port` 제외) 밖이다.

### P-B PROTOCOL 세 줄 검사와 재번호

**값 검사(Story 3, 재번호 뒤에도)** — `N`은 그 시점 이 토픽 번호(기본 71).

```bash
N=71
grep -cE "^export const PROTOCOL_VERSION = $N\$" packages/shared/src/protocol/version.ts            # 1
grep -cE "버전은 $N이다|toBe\($N\)" packages/shared/src/protocol/version.test.ts                     # 2
grep -cE "toBe\($N\)" packages/shared/src/protocol/index.test.ts                                     # 1
grep -cE "PROTOCOL_VERSION = $N\`" docs/specs/transport-protocol.md                                  # 1
```

**상단 bump 세 줄 검사** — 세 줄 모두 exit 0.

```bash
F=docs/specs/transport-protocol.md
# ① 상단 bump 행 수 = MB의 행 수 + 1
[ "$(grep -cE '^- (직전|그 전) bump' "$F")" -eq "$(( $(git show "$MB:$F" | grep -cE '^- (직전|그 전) bump') + 1 ))" ]
# ② '직전' 행은 정확히 1개
[ "$(grep -cE '^- 직전 bump' "$F")" -eq 1 ]
# ③ 둘째 bump 행 = MB의 직전 행에서 맨 앞 단어만 바꾼 원문
[ "$(grep -E '^- (직전|그 전) bump' "$F" | sed -n 2p)" = "$(git show "$MB:$F" | grep -E '^- 직전 bump' | sed 's/^- 직전 bump/- 그 전 bump/')" ]
```

**재번호 규칙** — 병행 `vote-booth-ballot`(#347 투표)·`follow-group-commands`(#37)도 70 → 71로 진행한다. **나중에 병합하는 쪽**이 develop을 병합한 뒤 develop 값 + 1로 다시 매긴다(둘 다 먼저 병합되면 73). develop 병합은 Story 경계(작업 트리 깨끗)에서만 `git merge --no-commit origin/develop`으로 하고, 충돌을 정리한 뒤 병합 커밋을 만든다. 병합 뒤 P-0의 `MB`를 다시 계산하고 P-L의 B를 다시 잰다(`line-baseline.txt` 덮어쓰기). 재번호 때 고칠 곳은 다음뿐이다.

- `version.ts` — 값, 이 토픽 단락의 번호("71 — monster-keyword-talk" → 새 번호, "병합 직전 develop 값(70)" → develop 값). develop에서 온 다른 토픽 단락은 모두 남긴다.
- `version.test.ts` — 이름·단언 2줄. `index.test.ts` — 1줄.
- `transport-protocol.md` — 31행 값. 상단 bump 목록: develop에서 온 상대 토픽의 "직전 bump" 행은 **맨 앞 단어만** "그 전 bump"로 바꾸고, 이 토픽 행을 새 번호의 "직전 bump(… → N, 프로토콜 vN)…"으로 그 **위에** 둔다. 아래 변경 이력은 기존 줄을 모두 보존하고 이 토픽 줄을 새 번호로 맨 끝에 둔다.
- 재번호 뒤 위 값 검사(`N`=새 번호)와 세 줄 검사를 다시 돌린다.
- **800 규칙**: 병합 뒤 `events.ts`·`commands.ts`가 800줄 이상이면, 나중 병합 쪽인 이 토픽이 자기 union 항목을 `talkEvents.ts`의 묶음 배열(`TALK_EVENT_SCHEMAS`, 스프레드 1줄)로 옮겨 줄을 줄인다(스펙 §3.9). 이 경우만 P-L의 해당 행을 "병합 뒤 B + 실제 증가"로 다시 적는다.
- **같은 줄 충돌**: `command-line-verbs.md` 149·155행은 투표 토픽과 같은 줄이다. 나중 병합 쪽이 두 삭제를 모두 반영하고, `talk`·`vote`가 모두 빠지면 #347 행 전체와 155행 "남는다" 문장을 지우고 "#347의 다섯 동사가 모두 더해졌다"로 바꾼다(스펙 §3.9). 그 밖의 공유 파일 충돌은 두 쪽 줄을 모두 남긴다.

### P-M 커밋 메시지와 스테이징

- 커밋 메시지는 계획의 `**Commit**` 제목과 본문 그대로 HEREDOC로 넘긴다: `git commit -F - <<'COMMIT_MSG'` … `COMMIT_MSG`(작은따옴표 delimiter). `-m "$VAR"` 형태는 쓰지 않는다.
- 스테이징은 경로를 하나씩 지정한다(`git add <path> …`). `git add -A`·`git add .`·`git commit -a`는 쓰지 않는다. 커밋 직전 `git diff --cached --name-only`가 그 Story의 새 파일·P-G 표 행 파일·허용 목록 테스트 파일(+ 계획 진행 표시가 있으면 `docs/topics/monster-keyword-talk/implementation-plan.md`)뿐인지 확인한다.

### P-J 스펙과 다르게 정한 점

1. **문서 갱신 범위**: 스펙 D19의 기준 문서 `docs/specs/monster-talk.md`와 `save-policy.md`·`creature-spawn.md`·`social-chat.md`·`glossary.md` 갱신은 문서 단계가 맡는다(Story 없음, P-F에 동결로 둠). 스펙 §3.9 줄 수 표에 오른 `transport-protocol.md` 번호 행은 PROTOCOL bump와 같은 Story 3, `command-line-verbs.md` #347 행은 입력란 연결과 같은 Story 6이 고친다. Story 3의 새 직전 행과 Story 6의 155행 문장은 `monster-talk.md` 링크를 미리 건다(문서 단계 커밋에서 파일이 생긴다).
2. **`data/talk/talk.json` 줄 수**: 생성물이라 400줄 상한에서 뺀다(P-L).
3. **`packages/shared/src/index.ts` 행 추가**: 스펙 §3.9 줄 수 표에 없어 B+≤8로 더했다.
4. **`commandRegistryDeps.ts` 호출 형태**: `assembleTalkDeps(castDeps, itemDeps, objectTemplates, corpus = loadTalkCorpus())`의 기본 인자로 시동 적재하고, 등록 줄은 말뭉치 인자를 넘기지 않는다. 넷째 인자를 넘기면 줄이 100자를 넘어 prettier가 6줄로 나눠 B+3을 넘는다. 시동 1회 적재(D6)는 그대로다 — 기본 인자는 `buildGameCommandDeps` 호출(서버 조립) 때 평가된다. import는 `assembleTalkDeps` 1줄이다.
5. **실소켓 통합 테스트의 합성 말뭉치**: 스펙은 "`assembleTalkDeps` 주입"이라 적었지만 하네스(`mongoSocketHarness.testutil.ts`)가 동결이고 조립이 `buildApp → buildGameCommandDeps`를 지나므로 테스트가 인자를 넣을 자리가 없다. 통합 테스트는 `vi.mock('../talk/talkCorpus.js', …)`로 파일 I/O 함수 `loadTalkCorpus`만 합성 말뭉치를 돌려주게 바꾼다(외부 I/O만 mock하는 규칙 안). 실자원 적재는 실데이터 테스트가 따로 본다.
6. **본인·관찰자 문구 잇기**: `talk:replied`·`talk:observed`가 여러 원문 줄(응답 + 행동)을 내면 한 행에 공백 하나로 잇는다. `EventLog.tsx`가 동결이라 pre-wrap 대상이 아니다(`describeTradeEvent.ts` 선례).
7. **`judgeGive` 입력**: 스펙 의사코드의 `carrier`는 핸들러가 `carryState(live, flags)`로 만든 `CarrierState`를 넘긴다(판정 순수성 유지). 템플릿은 핸들러가 `objectTemplates.get(objectId)`로 찾아 `template: ObjectTemplate | undefined`로 넘긴다.
8. **K5 표시**: `describeTalkEvent`는 `string | null | undefined`를 돌려준다. `silent`만 있는 `talk:replied`는 `null`이고, `describeEvent`가 그대로 `null`을 돌려 `EventLog.tsx:81`이 행을 그리지 않는다(기존 규약, `describeInventorySnapshot` 선례). `undefined`는 대화 이벤트가 아님을 뜻한다.

## Story List

### [x] Story 1: 대화 파일 변환기와 talk.json 자원

- **Type**: tdd
- **Goal**: `packages/port/convertTalk.js`가 한글 내용 대화 파일 61개를 원본 적재 결과와 같은 항목·순서로 `data/talk/talk.json`에 결정적으로 옮기고, 커밋본이 재생성 결과와 바이트 단위로 같다(G1, §3.2, D2·D4·D5).
- **Tasks**:
  - [x] T1.1 — Write convertTalk tests with synthetic fixtures for byte loader and key split
    - 새 `packages/port/convertTalk.test.js`(`node:test`, < 400줄, `convertHelp.test.js` 구조): 임시 디렉터리 픽스처로 — 유령 항목(마지막 응답 줄이 LF로 끝남 → 한 바이트 더 잘린 덧항목을 버림), 빈 키(파일 끝 빈 줄·`[아니]`·`  `) 버림, 키 분해 표(`누가?`→`누가`, `[아니]`→빈 키, `예 attack`→`action null`, `사랑 ACTION 뽀뽀 PLAYER `→`{kind:'social', verb:'뽀뽀', targetPlayer:true}`, `안녕 ACTION 울어 `→`targetPlayer:false`, `치료 CAST 회복`→`{kind:'cast', spell:'회복'}`, `GIVE 0`·`GIVE abc`→`null`, `GIVE 867`→`{kind:'give', objectId:867}`, 5단어 이상 키 줄은 4단어까지만), 한글 음절 없는 파일 제외, 파일 키 코드 포인트 오름차순, 가드 4종 throw(키 줄 79바이트 이상, 응답 줄 1023바이트 이상, LF로 끝나지 않음, CR 포함), 예외 목록 밖 잘못된 EUC-KR 바이트 throw.
    - 실데이터: 파일 61, 항목 393, 종류별 `null` 294·`attack` 8·`social` 23·`cast` 54·`give` 14, 버린 유령 49·빈 키 22(변환기가 내보내는 진단 카운트 또는 내부 함수로 확인), 응답·키에 U+FFFD 없음, `아파트_수위_아저씨-127` 6행에서만 바이트 1개 삭제, 출력이 `JSON.stringify(value, null, 2) + '\n'`, 최상위 키 순서 `generatedFrom`·`encoding`·`files`, 결정성(두 번 변환 동일), 커밋본 `data/talk/talk.json`과 같음.
  - [x] T1.2 — Implement convertTalk.js mirroring fgets loop and talk_crt_act split
    - 새 `packages/port/convertTalk.js`(CommonJS, 의존성 없음, < 200줄): 스펙 §3.2 표 그대로 — 대상 선택(관대 디코드에 한글 음절 1개 이상, 파일 이름 NFC), 바이트 단위 `while(!feof)`·`fgets(80)`·`fgets(1024)` 흉내(유령 표시 후 버림), 가드 throw, `talk_crt_act` 바이트 분해(단어 문자 = 바이트 > 127 또는 영숫자 또는 `-`, 최대 4단어, 대소문자 구분), 행동 매핑, EUC-KR fatal 디코드 + `KNOWN_BAD_BYTES = [{ file: '아파트_수위_아저씨-127', line: 6 }]`, 출력 형식. 사용: `node packages/port/convertTalk.js [talkDir] [outFile]`, 기본 `legacy/muhan/objmon/talk` → `data/talk/talk.json`. `module.exports = { convertTalk }` + `require.main === module` CLI(`convertHelp.js` 선례).
    - 변환기는 `creatures.json`을 읽지 않는다(D4).
  - [x] T1.3 — Generate and commit data/talk/talk.json
    - `node packages/port/convertTalk.js` 실행 → `git add -N data/talk/talk.json`.
- **Completion Criteria**:
  - [x] `pnpm --filter @muhan/port test` exit 0, `pnpm type-check`·`pnpm lint`·`pnpm test` exit 0
  - [x] 집계: `node -e "const t=require('./data/talk/talk.json');const e=Object.values(t.files).flat();const k=x=>e.filter(y=>(y.action===null?null:y.action.kind)===x).length;console.log(Object.keys(t.files).length,e.length,k(null),k('attack'),k('social'),k('cast'),k('give'))"` 출력이 `61 393 294 8 23 54 14`
  - [x] U+FFFD·빈 키 없음: `node -e "const t=require('./data/talk/talk.json');const e=Object.values(t.files).flat();console.log(e.filter(y=>y.key===''||(y.key+y.response).includes('\uFFFD')).length)"` 출력 `0`
  - [x] 결정성·커밋본 일치: `node packages/port/convertTalk.js && git diff --exit-code -- data/talk/talk.json` exit 0
  - [x] port 격리 보존 검증: P-V 금지 패턴 다섯째 줄 출력 0, exit 1, 그리고 P-F의 `packages/port/` 기존 파일 14개 `git diff --exit-code "$MB" -- <path>` 모두 exit 0
  - [x] `wc -l packages/port/convertTalk.js` 200 미만, `wc -l packages/port/convertTalk.test.js` 400 미만
  - [x] `data/world/` 보존 검증: `git diff --exit-code "$MB" -- data/world` exit 0
  - [x] P-L·P-A(이 Story 기존 파일 변경 없음)·P-F·P-T(기존 테스트 변경 없음)·P-V·P-X 통과
- **Done**: 5c24dfd34fba24234d2608a2946d8c33ea98b716
- **Commit**: `feat(port): 몬스터 키워드 대화 파일을 talk.json으로 옮기는 변환기를 더한다`
  ```
  한글 내용 대화 파일 61개를 원본 적재 루프와 키 분해 규칙대로 바이트
  단위로 읽어 키·응답·행동 393항목을 결정적 JSON으로 옮긴다. 도달할 수
  없는 유령 항목과 빈 키는 버리고, 주문 갈래도 데이터로 함께 옮긴다.

  Refs #347
  Refs #206
  ```

### [x] Story 2: 대화 자원 경계 스키마·서버 로더와 몬스터 기본 대화 필드

- **Type**: tdd
- **Goal**: 자원 경계 스키마를 shared에 두고 서버 로더가 `talk.json`을 검증해 이름-레벨 키로 찾게 하며, 몬스터 인스턴스에 기본 대화 문구 `talk`와 비트 `MTALKS`·`MTLKAG`를 싣고 실데이터 전수 테스트로 매칭 수를 고정한다(G1 소비, G2 준비, §3.3·§3.4, D4·D6·D9·D15).
- **Tasks**:
  - [x] T2.1 — Create talkCorpus schema in shared with action union and limits
    - 새 `packages/shared/src/talk/talkCorpus.ts`(< 120줄): `TALK_RESPONSE_MAX = 1024`, `TALK_KEY_MAX = 20`, `talkActionSchema`(판별 union `attack`·`social{verb: socialActionSchema, targetPlayer}`·`cast{spell 1..20}`·`give{objectId int > 0}`), `talkEntrySchema`(strict), `talkCorpusSchema`(strict, `files: record(string 1..80, array(entry).max(64))`), `z.infer` 타입 `TalkAction`·`TalkEntry`·`TalkCorpus`. `socialActionSchema`는 `../protocol/socialActions.js`에서 import(동결 파일 import만).
    - `packages/shared/src/index.ts` 24행 뒤 export 블록.
    - 새 테스트 `packages/shared/src/talk/talkCorpus.test.ts`: 갈래별 통과, strict 여분 키 거부, `SOCIAL_ACTION_VERBS` 밖 행동 거부, 키 21자·응답 1025자·항목 65개 거부, `objectId` 0·음수·소수 거부, `action: null` 통과.
  - [x] T2.2 — Add server loadTalkCorpus, talkFileKey and findTalkEntries
    - 새 `packages/server/src/talk/talkCorpus.ts`(< 120줄): `DEFAULT_TALK_PATH = resolve(HERE, '../../../../data/talk/talk.json')`, `loadTalkCorpus(path = DEFAULT_TALK_PATH): ReadonlyMap<string, readonly TalkEntry[]>`(`readFileSync` → `JSON.parse` → `talkCorpusSchema.parse` → Map, 실패 throw), `talkFileKey(creature) = name.replaceAll(' ', '_') + '-' + String(level)`, `findTalkEntries(corpus, creature)`.
    - 새 테스트 `packages/server/src/talk/talkCorpus.test.ts`: 임시 파일로 정상 적재, 파일 없음·JSON 오류·스키마 위반 throw, `talkFileKey`(공백 여러 개, 레벨 0·127), 없는 키 `undefined`.
  - [x] T2.3 — Add optional talk field to CreatureInstance and copy it in factory and spawn
    - `packages/shared/src/worldGraph.ts` 204행 뒤 JSDoc(원본 `char talk[80]`, 선택 필드 이유 — `description` 선례) + `talk?: string`.
    - `creatureFactory.ts` Pick 60행 뒤 주석 + `| 'talk'`, materialize 184행 뒤 주석 + `talk: src.talk ?? '',`. `spawn.ts` 75행 뒤 주석 + `talk: c.talk,`.
    - 새 테스트 `packages/server/src/world/creatureFactory.talk.test.ts`(embedded·template 모두 소스 값 복사, 소스에 없으면 `''`)와 `packages/server/src/world/spawn.talk.test.ts`(`buildSpawnTemplateIndex`가 `talk`를 옮기고 `fromTemplate` 인스턴스에 실림 — `spawn.description.test.ts` 선례).
  - [x] T2.4 — Add MTALKS and MTLKAG bit constants
    - `hexFlags.ts` 56행 뒤 JSDoc(`mtype.h` 줄 번호) + `export const MTALKS = 23`, JSDoc + `export const MTLKAG = 26`.
  - [x] T2.5 — Add real-data talk corpus test against world monsters and objects
    - 새 `packages/server/src/talk/talk.realData.test.ts`(< 400줄): `loadTalkCorpus()` 성공, `creatures.json` 템플릿과 `rooms.json` 방 내장 몬스터의 `talkFileKey` 집합과 매칭 → 맞는 파일 57, 그중 MTALKS 몬스터가 있는 도달 가능 파일 56, 맞지 않는 파일 이름이 정확히 [`1`, `마도승-80`, `화무결-80`, `파수병-68`], MTALKS 없는 맞는 파일이 정확히 [`아파트_수위_아저씨-127`]. 도달 가능 항목 356·종류별 258·7·23·54·14. 모든 `give.objectId`가 `objects.json`에 있고 `questnum > 0`인 것이 정확히 {337, 346}, 그 템플릿 중 ORENCH 0. `social` 항목 23개가 모두 스키마를 통과(적재 성공으로 보장, 개수 단언).
    - 인스턴스 `talk` 값: `loadWorldGraph`의 모든 방 내장 몬스터 인스턴스 `talk`가 `rooms.json` 원천 값(없으면 `''`)과 같고, `loadSpawnTemplates()` + `fromTemplate` 인스턴스가 `creatures.json` 값과 같다(전수).
- **Completion Criteria**:
  - [x] `pnpm type-check`, `pnpm lint`, `pnpm test` 모두 exit 0
  - [x] `grep -nE "^export const (MTALKS = 23|MTLKAG = 26)$" packages/server/src/world/hexFlags.ts` 두 줄
  - [x] `grep -nF "talk: src.talk ?? ''," packages/server/src/world/creatureFactory.ts` 한 줄, `grep -nF 'talk: c.talk,' packages/server/src/world/spawn.ts` 한 줄
  - [x] 기존 몬스터 픽스처 보존 검증: 이 Story에서 기존 테스트 파일 변경 0(P-T 확인 명령 출력 없음)이고 `pnpm test` 통과
  - [x] 기존 `description` 매핑 보존 검증: `removed 'packages/server/src/world/creatureFactory.ts' 'packages/server/src/world/spawn.ts' 'packages/shared/src/worldGraph.ts' 'packages/shared/src/index.ts' 'packages/server/src/world/hexFlags.ts'` 출력 0, exit 1
  - [x] `talk.realData.test.ts`가 57·56·356 단언을 포함한다: `grep -cE 'toBe\((57|56|356)\)' packages/server/src/talk/talk.realData.test.ts` 3 이상
  - [x] P-L(해당 행)·P-A(삭제 0)·P-F·P-G·P-T·P-V·P-X 통과
- **Done**: e8e1391ec01c5e156a3c984c59955f60d421417f
- **Commit**: `feat(server): 대화 자원을 검증해 읽고 몬스터 기본 대화 문구를 싣는다`
  ```
  대화 자원 경계 스키마를 공유 패키지에 두고, 서버 로더가 자원을 검증해
  몬스터 이름의 공백을 밑줄로 바꾼 이름과 레벨로 대화 목록을 찾는다.
  몬스터 인스턴스에 원본 기본 대화 문구를 선택 필드로 싣고 대화 가능·
  대화 시 적대 비트를 더한다. 실데이터로 도달 가능 파일 56개를 고정한다.

  Refs #347
  Refs #206
  ```

### [x] Story 3: 대화 와이어 명령·이벤트와 프로토콜 번호

- **Type**: tdd
- **Goal**: `talk:ask` 명령·`talk:replied`·`talk:observed` 이벤트·원문 표 `TALK_TEXT`를 공유 프로토콜에 더하고 PROTOCOL을 71로 올리며, 클라이언트 이벤트 전수 표와 `transport-protocol.md` 번호 행을 맞춘다(G5 와이어, §3.6, D13).
- **Tasks**:
  - [x] T3.1 — Create talkCommands.ts with talk:ask schema and TALK_TEXT
    - 새 `packages/shared/src/protocol/talkCommands.ts`(< 110줄): `talkAskCommandSchema = z.strictObject({ type: z.literal('talk:ask'), target: string(1..32), ordinal?: int(1..99), keyword?: string(1..32), id? })`(`id`는 교환 명령 정의와 같게), `TALK_TEXT`(스펙 §3.6 표 15개 키, 항목마다 원본 줄 번호 주석, 조사 병기 — `givesYou`는 마침표 없음, `nothingToGive`는 고정 조사 `는`, `questItem` = "아직 받을 수 없는 물건입니다.").
    - 새 테스트 `talkCommands.test.ts`: 경계(0·33자, 서수 0·100), strict, `keyword` 없음 통과, `TALK_TEXT` 값이 스펙 표와 문자 단위로 같음(표 테스트, 키 집합 정확 일치).
  - [x] T3.2 — Create talkEvents.ts with replied and observed strict schemas
    - 새 `packages/shared/src/protocol/talkEvents.ts`(< 120줄): 스펙 §3.6 형태 — `TalkReply`(`said{text ≤ TALK_RESPONSE_MAX}`·`stare`·`shrug`·`silent`), `TalkSeenReply`(silent 없음), `TalkActorAction`(`attack`·`social{verb, perspective, modifier? 1..20}`·`given{itemName}`·`giveRefused{reason: noTemplate|full|questItem}`), `TalkSeenAction`(`attack`·`social{verb, targeted, modifier?}`·`given{itemName}`), `talkRepliedEventSchema{creatureName, reply, action?}`, `talkObservedEventSchema{actor: occupantRef, creatureName, keyword: string|null, reply, action?}`. 이름은 `z.string().min(1)`. `TALK_RESPONSE_MAX`는 `../talk/talkCorpus.js`에서 import.
    - 새 테스트 `talkEvents.test.ts`: 갈래 조합 통과, `talk:observed`의 `silent` 거부, `giveRefused` 관찰 갈래 거부, 여분 키·`modifier` 21자·`text` 1025자 거부.
  - [x] T3.3 — Register talk schemas in unions and re-export from protocol index
    - `commands.ts` 24행 뒤 import, 571행 뒤 주석 1 + `talkAskCommandSchema,`. `events.ts` 41행 뒤 `import * as talkEvents from './talkEvents.js'`, 639행 뒤 주석 1 + 두 스키마. `protocol/index.ts` 229행 뒤 export 블록 둘.
    - 새 테스트 `talkWire.test.ts`(`tradeWire.test.ts` 선례): `clientCommandSchema`·`serverEventSchema`가 새 타입을 파싱한다(기존 union 테스트는 고치지 않는다).
  - [x] T3.4 — Bump PROTOCOL_VERSION to 71 with history paragraph and spec rows
    - `version.ts` 100행 뒤 ` *` + 71 단락("71 — monster-keyword-talk: 대화 명령 talk:ask와 이벤트 talk:replied·talk:observed. 판별 union variant 셋 추가로 구버전이 거부한다. 병합 직전 develop 값(70) + 1이며, 앞서면 develop + 1로 다시 매긴다(D13)."), 102행 값 71. `version.test.ts` 5·6행, `index.test.ts:97`.
    - `docs/specs/transport-protocol.md`: 31행 값 71. 33행 `- 직전 bump(69 → 70 …`의 맨 앞 단어만 `그 전`으로 바꾸고 그 위에 "- 직전 bump(70 → 71, 프로토콜 v71)는 #347 `대화`의 명령 `talk:ask`와 이벤트 `talk:replied`·`talk:observed` 신설이다(`protocol/talkCommands.ts`·`protocol/talkEvents.ts`). 판별 union variant를 더하면 구버전이 거부해 올렸고, 번호는 병합 직전 develop(70) + 1이며 상세는 [`monster-talk.md`](monster-talk.md)가 소유한다." 896행 뒤 `  - 70→71: #347 \`talk:ask\` 명령, \`talk:replied\`·\`talk:observed\` 이벤트 신설(\`talkCommands.ts\`·\`talkEvents.ts\`)`.
  - [x] T3.5 — Classify talk events in client exhaustive event tables
    - `combatLogFilter.ts` 155행 뒤 주석 1 + 두 행 `false`. `errorLifetime.ts` 83행 뒤 주석 1 + `'talk:replied': true`·`'talk:observed': false`. `streamChannel.ts`는 고치지 않는다.
    - 테스트(P-T 허용 목록 행 그대로): `combatLogFilter.test.ts` EXPECTED 2행·FIXTURES 두 객체(`talk:replied{creatureName:'포졸', reply:{kind:'said', text:'안녕'}}`, `talk:observed{actor, creatureName:'포졸', keyword:null, reply:{kind:'stare'}}`), `streamChannel.test.ts` 2행, `errorLifetime.test.ts` 두 목록 각 1행.
- **Completion Criteria**:
  - [x] `pnpm type-check`, `pnpm lint`, `pnpm test` 모두 exit 0
  - [x] P-B 값 검사 4줄(`N=71`)과 상단 bump 세 줄 검사 모두 기대대로
  - [x] 버전 이력 보존 검증: `removed 'packages/shared/src/protocol/version.ts'` 출력이 `-export const PROTOCOL_VERSION = 70` 한 줄뿐
  - [x] 변경 이력 보존 검증: `removed 'docs/specs/transport-protocol.md'` 출력이 31행 값 줄과 33행 직전 행 두 줄뿐
  - [x] `git diff --exit-code "$MB" -- packages/client/src/components/streamChannel.ts` exit 0
  - [x] 아직 서버 미등록: `grep -rn "'talk:ask'" packages/server/src --include='*.ts'` exit 1, 출력 없음
  - [x] `wc -l packages/shared/src/protocol/events.ts packages/shared/src/protocol/commands.ts` 각각 800 미만
  - [x] P-A: `version.ts` 1, `version.test.ts` 2, `index.test.ts` 1, `transport-protocol.md` 2, 그 밖 삭제 0
  - [x] P-L·P-F·P-G·P-T(이 Story 행)·P-V·P-X 통과
- **Done**: 6a4fc7e364215be2a7c2479d145eb88dcf81b1b9
- **Commit**: `feat(shared): 몬스터 대화 명령과 응답·관찰 이벤트를 와이어에 더한다`
  ```
  talk:ask 명령과 talk:replied·talk:observed 이벤트, 원문 문구 표
  TALK_TEXT를 공유 프로토콜에 더한다. 판별 union variant가 늘어 구버전이
  거부하므로 프로토콜 버전을 71로 올리고 전송 프로토콜 문서에 번호 행을
  더한다. 클라이언트 이벤트 전수 분류 표에 두 이벤트를 분류한다.

  Refs #347
  Refs #206
  ```

### [x] Story 4: 대화 원본 판정과 공격·행동·주기 계획

- **Type**: tdd
- **Goal**: 순수 함수 `judgeTalk`·`matchKeyword`(K4~K8)와 `planSocial`·`judgeGive`(A2·G3~G6)를 원본 줄 번호 대조 표와 property로 고정한다(G2·G3·G4 판정, §3.5, D5·D7·D10·D11).
- **Tasks**:
  - [x] T4.1 — Implement judgeTalk and matchKeyword with oracle line table tests
    - 새 `packages/server/src/talk/judgeTalk.ts`(< 150줄): 스펙 §3.5 결과 union(`base{text|null, hostile}`·`silent`·`reply{entry}`·`shrug{hostile}`). `keyword === null` 또는 `!MTALKS` → `base`(text = `creature.talk ?? ''`가 비면 `null`, hostile = MTLKAG), entries 없음·빈 배열 → `silent`(MTLKAG 무시), 첫 `key === keyword` → `reply`, 그 밖 → `shrug{hostile: MTLKAG}`. 입력을 바꾸지 않는다.
    - 새 테스트 `talk/judgeTalk.test.ts`(`it.each`, 행 이름에 `// command8.c:<줄>`): K4a·K4b·K4c·K5(키 없음·빈 배열·MTLKAG여도 적대 없음)·K7(첫 일치, 같은 키 두 항목 중 첫째, `누가?` 키 파일에 `누가` 입력은 일치)·K8(불일치, `누가?` 입력, MTLKAG 적대).
    - 새 `talk/judgeTalk.property.test.ts`: `matchKeyword`가 참조 구현(`entries.find(e => e.key === k)`)과 같고, 항목 키에 없는 문자열이면 `undefined`. 입력 배열 불변.
  - [x] T4.2 — Implement planSocial with monster visibility of the player
    - 새 `packages/server/src/talk/talkActions.ts`(< 180줄) `planSocial({ creatureFlags, verb, targetPlayer, playerFlags, playerClass })`: MNOCIR(44) → `none`, `targetPlayer`이고 보임 → `targeted{verb}`, `targetPlayer`인데 못 봄 → `untargeted{verb, modifier: verb}`, 대상 없음 → `untargeted{verb}`(modifier 없음). 보임 = `!(PINVIS && !MDINVI) && !(playerClass >= CARETAKER && PDMINV)`(`creature.c:41-47`).
    - 테스트 `talk/talkActions.test.ts` A2 행(`// action.c:<줄>`): 대상 보임, PINVIS + MDINVI 없음, PINVIS + MDINVI, CARETAKER·SUB_DM·DM + PDMINV, class 9 + PDMINV(보임), 대상 없음, MNOCIR.
  - [x] T4.3 — Implement judgeGive in G3 to G6 order with rng seam
    - `judgeGive({ template, carrier, rng })`: 템플릿 없음 → `no-template`(G3), `instantiateObjectTemplate` → `needsRandEnchant`면 `applyRandEnchant(props, rng)`(G4), `canCarry(carrier, toWeightNode(item), 'give')` 실패 → `full`(G5), `questnum > 0` → `quest-item`(G6), 아니면 `give{item}`. objectId ≤ 0은 변환기가 `null`로 만들어 이 함수에 오지 않는다(G2 — 핸들러 테스트가 본다).
    - 테스트 G 행: G3, G4(ORENCH 템플릿 + 고정 rng, ORENCH 없으면 rng 호출 0), G5(개수 150 통과·151 `full`, 무게 `=` 통과·`+1` `full`), G6(`questnum` 6), 정상.
    - 새 `talk/talkActions.property.test.ts`: 임의 소지 상태·템플릿에 대해 결과가 위 순서의 첫 실패 갈래와 같고(참조 구현), 입력 템플릿·carrier 불변, ORENCH 없는 템플릿이면 rng 호출 0.
- **Completion Criteria**:
  - [x] `pnpm type-check`, `pnpm lint`, `pnpm test` 모두 exit 0
  - [x] 원본 줄 번호 표 존재: `grep -cE '// command8\.c:' packages/server/src/talk/judgeTalk.test.ts` 8 이상, `grep -cE '// (command8|action)\.c:' packages/server/src/talk/talkActions.test.ts` 10 이상
  - [x] 순수성 검증: P-V 금지 패턴 셋째·넷째 줄 출력 0, exit 1
  - [x] `wc -l packages/server/src/talk/judgeTalk.ts` 150 미만, `wc -l packages/server/src/talk/talkActions.ts` 180 미만
  - [x] P-L·P-A(기존 파일 변경 없음)·P-F·P-T(기존 테스트 변경 없음)·P-V·P-X 통과
- **Done**: 013475af5516b93fea98d3880d14fda35c56340b
- **Commit**: `feat(server): 몬스터 대화의 원본 판정과 행동·주기 계획을 더한다`
  ```
  기본 대화·무응답·키워드 응답·으쓱 갈래를 원본 판정 순서대로 고르고,
  사회 행동은 몬스터가 플레이어를 볼 수 있는지와 말 못하는 몬스터 비트로
  대상·부사 갈래를 정한다. 주기는 템플릿·인챈트·소지 한도·임무 아이템
  순서로 판정한다. 모두 상태를 바꾸지 않는 순수 함수다.

  Refs #347
  Refs #206
  ```

### [x] Story 5: 대화 명령 처리와 서버 등록

- **Type**: tdd
- **Goal**: `createTalkHandler`·`assembleTalkDeps`를 만들고 라우터·명령 deps 조립에 연결해 `talk:ask`가 K2~K8·A1·A2·G3~G7 순서대로 적대 등록·사회 행동·아이템 생성(마킹 1회)을 하고 본인·관찰자에게 이벤트를 보낸다(G2~G4 집행, §3.7, D6·D8·D12·D14·D17).
- **Tasks**:
  - [x] T5.1 — Create assembleTalkDeps with startup corpus default
    - 새 `packages/server/src/ws/talkDeps.ts`(< 80줄): `TalkHandlerDeps = Pick<CastHandlerDeps, 'liveRegistry' | 'resolveRoom' | 'now' | 'sendToRoom' | 'resolveCharacterName' | 'resolveActorFlags' | 'releaseStealth' | 'rng' | 'logger'> & Pick<TradeItemDeps, 'markObjectDirty' | 'newObjectId'> & { objectTemplates, corpus }`, `assembleTalkDeps(castDeps, itemDeps, objectTemplates, corpus = loadTalkCorpus())` — 참조 그대로 싣는다(`tradeDeps.ts` 선례, 동결 파일은 type import만).
    - 새 테스트 `ws/talkDeps.test.ts`: 키 집합 정확 일치, 참조 동일성, 넷째 인자 주입 시 그 말뭉치, 생략 시 실자원(`size` 61).
  - [x] T5.2 — Implement createTalkHandler following spec section 3.7 steps
    - 새 `packages/server/src/ws/handlers/talk.ts`(< 260줄): 단계 0(narrow → `resolveLiveScope` → 행위자 flags 1회) → 1(`resolveRoomCreature` 없음 → `error{rule_rejected, notHere, id}`) → 2(`releaseStealth(actorId)`) → 3(`judgeTalk`) → 4(`base`·`shrug` hostile → `registerEnemy`) → 5(`reply` 행동: `attack` → `registerEnemy`, `social` → `planSocial`, `give` → 템플릿 조회 + `judgeGive`, `cast`·`null` → 없음) → 6(주기 성공: `toOwnedObject({...item, contains: []}, actorId, newObjectId(), purchaseTransition)` 실패면 로그 + `error{internal}` 상태 불변, 성공이면 한 동기 블록 `register({...live, inventory})` → `markObjectDirty(doc)`) → 7(관찰자 `talk:observed`, `silent` 제외, `actorObservedFor` 격리 전송, 본인 제외) → 8(본인 `[inventory:added?, talk:replied]`). 사회 행동 원근·관찰 갈래·GIVE 거부의 본인 전용 표시는 스펙 §3.7 그대로. `world:room`은 보내지 않는다.
    - 새 테스트 `ws/handlers/talk.test.ts`(+ 필요하면 `talk.actions.test.ts`·`talk.testutil.ts`, 각 < 400줄): 스펙 §3.11 대조 표 전 행 — K2(몬스터 없음·같은 이름 사람만·MINVIS + PDINVI 없음 → `notHere`, 은신 유지), K3(`revealed` 1건, 캐릭터 dirty), K4a·K4b·K4c(두 번 대화해도 `enemies`에 1회), K5(`silent` 1건, 관찰 0, 적대 없음), K7·K8, A1, A2 세 갈래·MNOCIR(action 필드 없음), A3(CAST 응답 줄만, 몬스터 `mpcur` 불변), G2(`action null` → 응답 줄만), G3·G5·G6(`giveRefused`, 소지품 참조 동일·register 0·마킹 0, 관찰자에게 행동 없음), G7(`[inventory:added, talk:replied{given}]`, 관찰 `given`, `markObjectDirty` 1회), 투명 행위자를 못 보는 관찰자는 이벤트 0, 라이브 없음 → `error{internal}`, 문서 변환 실패 → 로그 + `error{internal}`·상태 불변.
    - 새 `ws/handlers/talk.property.test.ts`: 임의 소지품·템플릿·무게에 대해 거부면 소지품 참조 동일·register 0·마킹 0, 성공이면 새 소지품 = 이전 + 1건·다른 항목 참조 동일·`_id` 중복 없음·`markObjectDirty` 1회·캐릭터 마킹 0(은신 해제 제외). 임의 횟수 대화 뒤 `enemies`에 행위자 최대 1회.
  - [x] T5.3 — Register talk:ask in router and build talk deps in registry assembly
    - `router.ts` 53행 뒤 import 2줄(`createTalkHandler`·`TalkHandlerDeps`), 188행 뒤 주석 1 + `readonly talk?: TalkHandlerDeps`, 364행 뒤 `if (deps?.talk !== undefined) { registry.set('talk:ask', createTalkHandler(deps.talk)) }`(3줄).
    - `commandRegistryDeps.ts` 10행 뒤 `import { assembleTalkDeps } from './talkDeps.js'`, 117행 뒤 `talk: assembleTalkDeps(wiring.castDeps, wiring.itemDeps, wiring.objectTemplates),`(묶음 있는 갈래 반환 객체 안).
    - 새 테스트 `ws/router.talk.test.ts`(`router.trade.test.ts` 선례): 묶음이 있을 때만 `talk:ask` 등록, 없으면 `unknown_type`.
  - [x] T5.4 — Add real socket integration test with synthetic corpus via loader mock
    - 새 `ws/talkLiveWorld.integration.test.ts`(< 400줄, `tradeLiveWorld.integration.test.ts` 선례, `buildMongoSocketApp`의 `rooms`·`objectTemplates` 인자): `vi.mock('../talk/talkCorpus.js', …)`로 `loadTalkCorpus`만 합성 말뭉치를 돌려주게 한다(`포졸-57`: `안녕` 응답만, `덤벼 ATTACK`, `사랑 ACTION 뽀뽀 PLAYER`, `열쇠 GIVE R`, `비급 GIVE Q(questnum 5)`, `치료 CAST 회복`). 방에 MTALKS '포졸'(레벨 57), MTALKS 없는 '행인'(talk 문구 있음), MTLKAG '도깨비'(talk `''`). 스펙 §3.11 시나리오 ①~⑨ 그대로(⑨: A 연결 종료 후 objects 컬렉션의 R 문서 owner = A, 재접속 소지품에 R).
- **Completion Criteria**:
  - [x] `pnpm type-check`, `pnpm lint`, `pnpm test` 모두 exit 0
  - [x] `grep -nF "registry.set('talk:ask'" packages/server/src/ws/router.ts` 한 줄, `grep -nF 'talk: assembleTalkDeps(wiring.castDeps, wiring.itemDeps, wiring.objectTemplates),' packages/server/src/ws/commandRegistryDeps.ts` 한 줄
  - [x] 묶음 없는 갈래 보존 검증: 기존 `commandRegistryDeps.test.ts`가 수정 없이 통과(`git diff --exit-code "$MB" -- packages/server/src/ws/commandRegistryDeps.test.ts` exit 0)
  - [x] 하네스·동결 seam 보존 검증: `git diff --exit-code "$MB" -- packages/server/src/ws/mongoSocketHarness.testutil.ts packages/server/src/ws/stealthRelease.ts packages/server/src/ws/observerBroadcast.ts packages/server/src/combat/enmity.ts` exit 0
  - [x] 마킹 원자성 검증: P-V 금지 패턴 넷째 줄 출력 0, exit 1, 그리고 `grep -c 'markObjectDirty' packages/server/src/ws/handlers/talk.ts` 1
  - [x] `wc -l packages/server/src/ws/handlers/talk.ts` 260 미만, `wc -l packages/server/src/ws/talkDeps.ts` 80 미만
  - [x] P-A: 이 Story가 바꾼 기존 파일(`router.ts`·`commandRegistryDeps.ts`) 삭제 0
  - [x] P-L·P-F·P-G·P-T(이 Story에서 기존 테스트 변경 없음)·P-V·P-X 통과
- **Done**: 3de93d10b9d21b4b5c4244e4a41208e9f70d6bcf
- **Commit**: `feat(server): 몬스터 대화 명령을 처리하고 본인·관찰자에게 결과를 보낸다`
  ```
  같은 방 몬스터를 찾아 은신을 풀고 기본 대화·키워드 응답을 원본 순서로
  판정한다. 공격 행동과 대화 시 적대 몬스터는 적 목록에 행위자를 넣고,
  사회 행동은 원본 문구 갈래로, 주기는 새 아이템을 소지품에 넣고 한 번
  저장 표시한다. 대화 자원은 서버 조립 때 한 번 읽는다.

  Refs #347
  Refs #206
  ```

### [ ] Story 6: 입력란 대화 해석과 결과 표시

- **Type**: tdd
- **Goal**: 입력란 `<몬스터> [키워드] 대화`를 `talk:ask`로 보내고(정상 줄은 `bad_payload` 없음), `talk:replied`·`talk:observed`를 원문 문구로 그리며, 동사 문서의 남는 passthrough 표에서 `talk`를 뺀다(G5, §3.8, D16·D17).
- **Tasks**:
  - [ ] T6.1 — Add interpretTalkCommand and hook talk handler in interpretCommandLine
    - 새 `packages/client/src/commandLine/interpretTalkCommand.ts`(< 60줄): `TALK_LOCAL_REJECT = { noArgs: TALK_TEXT.noArgs, notHere: TALK_TEXT.notHere }`. 인자 0개 → `noArgs`, 첫 인자 `toArgNameForm` 실패(서수 범위 밖) → `notHere`, 인자 1개 → `talk:ask{target, ordinal?}`, 2개 이상 → `keyword` = 둘째 인자의 이름 부분 32자 절단(서수 버림), 셋째 이후 버림.
    - `interpretCommandLine.ts` 26행 뒤 import, 62행 뒤 `['talk', interpretTalkCommand],`.
    - 새 테스트 `interpretTalkCommand.test.ts`(인자 0·1·2·3개, `포졸 2 대화`는 기본 대화 서수 2, 서수 0·100, 둘째 인자 서수 버림, 33자 키워드 절단, `대` 접두 동사) + `interpretTalkCommand.property.test.ts`(동사가 `대화`인 임의 줄 — 임의 유니코드·공백·서수 섞음, `!` 시작 제외 — 은 passthrough가 아니고, 로컬 거부이거나 `clientCommandSchema`를 통과하는 `talk:ask`).
  - [ ] T6.2 — Render talk events with describeTalkEvent and delegate from describeEvent
    - 새 `packages/client/src/components/describeTalkEvent.ts`(< 160줄, 반환 `string | null | undefined`): 스펙 §3.8 표 — `talk:replied`(reply `said`→`saysToYou`, `stare`→`stares`, `shrug`→`shrugs`, `silent`→줄 없음; action `attack`→`attacksYou`, `given`→`givesYou`, `giveRefused`→`nothingToGive`·`cannotCarry`·`questItem`, `social`→`SOCIAL_ACTION_PHRASES`의 target/observer 줄을 `{행이}`=`${몬스터}이`, `{대}`=원문 target 줄 그대로·observer 줄은 대상 없음, `{s}`=`modifier` 있으면 `${modifier} ` 아니면 `defaultModifier`로 이 파일 안에서 치환), `talk:observed`(keyword null→`talksWith`, 있으면 `asks` → reply → action, 관찰 사회 행동 `{대}`=`${행위자}님`·`{j}` 플레이어 조사). 여러 줄은 공백 하나로 잇고 원문 앞뒤 `\n`은 버린다(P-J 6). `silent`만 있는 `talk:replied`는 `null`(P-J 8).
    - `describeEvent.ts` 163행 뒤 import, 269행 뒤 `const talkText = describeTalkEvent(event)` + `if (talkText !== undefined) return talkText`.
    - 새 테스트 `describeTalkEvent.test.ts`: 모든 reply·action 갈래 전체 문자열 비교(`TALK_TEXT`·`SOCIAL_ACTION_PHRASES`에서 기대값 조립), `givesYou` 마침표 없음, `stares` 관찰자도 "단지 당신을" 원문, 사회 행동 3갈래(대상·대상 없음·부사가 행동 이름) × 본인·관찰, `silent`만 있으면 `null`(`describeEvent` 경유도 `null`), 다른 이벤트 `undefined`.
  - [ ] T6.3 — Remove talk from the remaining passthrough row in command-line-verbs.md
    - 149행 `` `talk`(대화), `` 삭제. 155행 "…`finger:lookup` 명령으로 더했고, `talk`(대화)·`vote`(투표)가 남는다." → "…`finger:lookup` 명령으로, `talk`(대화)는 [`monster-talk.md`](monster-talk.md)가 `talk:ask` 명령으로 더했고(주문 행동은 후속), `vote`(투표)가 남는다." 줄 수 불변.
- **Completion Criteria**:
  - [ ] `pnpm type-check`, `pnpm lint`, `pnpm test` 모두 exit 0
  - [ ] `grep -nF "['talk', interpretTalkCommand]," packages/client/src/commandLine/interpretCommandLine.ts` 한 줄
  - [ ] 동사 표·문구 표 보존 검증: `git diff --exit-code "$MB" -- packages/client/src/commandLine/oracleVerbTable.ts packages/client/src/components/socialActionPhrases.ts packages/client/src/components/describeSocialEvent.ts packages/client/src/components/EventLog.tsx packages/client/src/commandLine/tokenizeCommandLine.ts packages/client/src/commandLine/argForms.ts` exit 0
  - [ ] `sed -n 149p docs/specs/command-line-verbs.md | grep -c 'talk'` 출력 0·exit 1, `wc -l docs/specs/command-line-verbs.md`가 B와 같다
  - [ ] `wc -l packages/client/src/components/describeEvent.ts` 800 미만
  - [ ] P-A: `command-line-verbs.md` 2, 그 밖 이 Story가 바꾼 기존 파일 삭제 0
  - [ ] P-L·P-F·P-G·P-T(이 Story에서 기존 테스트 변경 없음)·P-V·P-X 통과
- **Commit**: `feat(client): 입력란 대화 줄을 보내고 대화 결과를 원문 문구로 그린다`
  ```
  입력란의 대화 동사를 talk:ask로 해석하고 인자가 없거나 서수가 범위를
  벗어나면 원문으로 로컬 거부한다. 본인·관찰자 이벤트는 원본 대화·공격·
  주기 문구와 기존 사회 행동 문구 표로 그린다. 명령 줄 동사 문서의 남는
  passthrough 표에서 대화를 뺀다.

  Refs #347
  Refs #206
  ```
