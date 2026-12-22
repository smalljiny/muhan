# Implementation Plan: monster-talk-cast

## Overview

원본 `talk_action` case 3(command8.c:928-968)을 옮겨, 키워드 응답 뒤 몬스터가 대화한 플레이어에게 주문을 건다. 몬스터를 `toCaster(creature)`로 세워 기존 순수 코어(`castSupport`·`castBuff`·`castDebuff`·`castOffensiveAt`)와 대상 반영기(`applySupportEffect`·`applyBuffEffect`·`applyDebuffToPlayer`·`writeBackVitals`)를 다시 쓰고, 결과는 기존 대화 이벤트(`talk:replied`·`talk:observed`)의 action variant로 보낸다. 새 이벤트 타입이 없어 이벤트 전수 표(`combatLogFilter`·`errorLifetime`·`streamChannel`)는 바뀌지 않고, variant 추가로 `PROTOCOL_VERSION`을 73 → 74로 올린다. Story는 와이어·클라이언트 문구(1) → LOW 1 은신 해제 뒤 플래그 재합성(2) → 순수 계획 모듈(3) → 몬스터 처치자 사망 통지 경로(4) → 실행기(5) → 대화 핸들러 연결·실데이터·실소켓(6) → LOW 2 입력란 property 허용 문구(7) → 기준 문서(8) 순서다. 앞 Story만으로도 빌드·테스트가 초록이다(실행기가 연결되기 전까지 `cast`는 응답 줄만 낸다). 스펙 §3.8의 "`assembleTalkDeps` 조립부는 그대로다"는 실제 코드와 다르다 — 조립 함수가 필드를 하나씩 적는 객체 리터럴이라 새 키마다 줄을 더해야 한다(Story 6, P-L·P-T G2에 반영).

## Spec Reference

> Based on: `docs/topics/monster-talk-cast/spec.md` (develop be776104 확정, 이 계획에서 수정하지 않는다)
> Issue: #401 (Refs #347 · #206)

## Open Questions 결론

### Q6 — `debuffAtPlayer.ts` 되쓰기 재사용 범위

- 되쓰기 단계 넷 중 장면 타입(`PlayerDebuffScene` — 비공개, `casterRef`·`input.casterId`를 읽음)에 묶이지 않은 두 함수만 `export`한다: `assignVictimState(deps, victimId, victimState, logError)`(:244)와 `writeBackVictimDoc(deps, victimId, character, now, logError)`(:266). 두 줄의 `function` 앞에 `export`만 붙이고 본문은 바꾸지 않는다(P-A 2).
- `applyToVictim`·`applyVictimChange`·`sendVictimStats`는 장면을 받으므로 export하지 않는다. 같은 파일 안 분리도 하지 않는다(동작·줄 수 불변).
- 대화 실행기는 다음 순서로 조립한다: `applyDebuffToPlayer(live.character, rule.effect, outcome, now)` → (`change.character` 있음, 공포) `isolateCall`로 감싼 `writeBackVictimDoc` → (`change.victimState` 있음, 혼동) `assignVictimState` → 문서가 바뀌었으면 `talk:replied` 뒤에 `character:stats`. `addCasterCharm`은 혼동·공포에서 항상 false라 읽지 않는다(실행기 테스트가 false임을 단언).
- 의존 타입 `DebuffAtPlayerDeps`(이미 export)의 키는 대화 deps가 Story 6에서 모두 갖는다.

### Q7 — EUC-KR 이름 바이트 길이 헬퍼

- `packages/server/src/world/eucKrByteLength.ts`의 `eucKrByteLength(query: string): number`(코드 포인트 단위, 0x7F 이하 1바이트, 그 밖 2바이트)를 쓴다.
- 같은 문턱을 이미 쓰는 선례: `ws/castGates.ts:361` 공격 주문 `< 2`, `ws/debuffCastGates.ts:180` 디버프 `< 3`. 대화 계획 모듈(`talk/monsterCast.ts`)은 도메인 계층이라 `ws/`를 import하지 않고 `world/eucKrByteLength.js`를 직접 import한다(새 헬퍼를 만들지 않는다).

### Q8 — 몬스터 처치 사망 경로와 송신 순서

- `notifyPlayerDeath`(ws/playerDeathNotice.ts:51)는 첫 줄에서 `deps.firePlayerDeath(state, room, now)`를 부르고, 사망 공지 처치자는 92행 `killerId === undefined ? null : { kind: 'player', … }`만 만든다. 몬스터 처치자 갈래가 없다.
- `PlayerDeathTarget`(:37-45)에 선택 필드 `readonly creatureKillerName?: string`을 더하고, 처치자 계산을 `killerId`가 있으면 `player`, 없고 `creatureKillerName`이 있으면 `{ kind: 'creature', name }`, 둘 다 없으면 `null`로 바꾼다(`sendDeathNotice`의 `DeathNoticeKiller` creature 갈래는 이미 있다 — worldNotice.ts:111, 전투 라운드 통지 combatRoundNotifier.ts:191 선례). 기존 두 갈래의 결과는 같다(`playerDeathNotice.deathNotice.test.ts` 동결로 회귀 확인).
- 사망 seam은 `offensiveAtPlayer.ts` finishKilled(:256-263)처럼 클로저로 감싸 한 번만 부른다: `notifyPlayerDeath({ ...deps.pvp, firePlayerDeath: (d, r, n) => deps.firePlayerDeath(d, r, n, creature) }, { characterId, state: dead, room, now, creatureKillerName: creature.name }, logError, 'talk-cast')`. `FirePlayerDeath`의 넷째 인자 `killer?: CreatureInstance`가 낙하 원인 `creature`와 원본 `die(플레이어, 몬스터)` 경로를 고른다(firePvpDeath가 아님).
- 실행 코어 `castOffensiveAt`에는 사망을 **기록만 하는** 클로저와 일회용 원장(`createDamageLedger()`)을 넘긴다(offensiveAtPlayer.ts:133-145 선례). 코어 안에서 사망 seam을 부르지 않는다.
- 송신 순서(사망 갈래): ① 관찰자 `talk:observed{action: cast{offensive{died:true}}}`(핸들러 안 `notifyObservers`, 대상 제외) → ② 대화한 플레이어에게 `pushThenRun`(ws/isolate.ts:56)으로 `[talk:replied{action: cast{offensive{damage, died:true}}}]`를 먼저 push → ③ `afterResponse` = 위 `notifyPlayerDeath` → seam(부활 상태 확정) → 전 서버 `chat:notice{died, killer:{kind:'creature', name}}` → 부활 이동 알림 → 사망 인벤 스냅샷 → 사망 방 `world:room` → 부활 문서 `character:stats`. 핸들러는 이 갈래에서 `undefined`를 반환한다(`castOffensive.ts:169-171` 선례).
- 생존 갈래 순서: 관찰자 `talk:observed` → 대화한 플레이어 `[talk:replied, character:stats]`(`writeBackVitals` 결과 문서, 반환 이벤트 끝에 붙인다).

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행한다. 도구에 넘기는 glob 인자는 모두 작은따옴표로 감싼다. 아래 줄 번호는 develop be776104 작업 트리에서 잰 값이다. 착수 때 `MB`에서 다시 확인한다.

### P-0 기준점과 도우미

```bash
git fetch origin
MB=$(git merge-base origin/develop HEAD)
# 추가 줄만 뽑는다(파일 머리 '+++' 제외). 경로 인자를 받는다.
added() { git diff -U0 "$MB" -- "$@" | grep -E '^\+[^+]' ; }
# 삭제 줄만 뽑는다(파일 머리 '---' 제외).
removed() { git diff -U0 "$MB" -- "$@" | grep -E '^-[^-]' ; }
```

- 새 파일은 만들자마자 `git add -N <path>`로 의도 추가해 `git diff "$MB"`·`--numstat`에 잡히게 한다.
- 로컬 기록은 `docs/_local/topics/monster-talk-cast/`(git-ignored)에 둔다.

### P-L 줄 수 상한

- 첫 Story 시작 전에 아래 표의 기존 파일마다 `MB` 시점 줄 수 B를 잰다: `git show "$MB:<path>" | wc -l` → `docs/_local/topics/monster-talk-cast/line-baseline.txt`(한 줄에 `<path> <B>`).
- 각 Story 커밋 전 `wc -l < <path>`가 B + N 이하인지 확인한다. B 열은 be776104 실측이다.
- 모든 새 파일(테스트 포함)은 400줄 미만이다. 스펙이 적은 목표(`monsterCast.ts` ≤ 300, `talkCast.ts` ≤ 350, `describeTalkCast.ts` ≤ 200)가 있으면 그 값 이하다. 기존 코드 파일은 800줄 미만을 유지한다.
- 800줄 근접 파일: `events.ts`(798)는 동결(P-F). `describeEvent.ts`(754)·`buffMessages.ts`(532)는 `export` 키워드 외에 줄을 늘리지 않는다.

| 파일 | B (be776104) | N | Story | 비고 |
|---|---|---|---|---|
| `packages/shared/src/protocol/talkEvents.ts` | 91 | +55 | 1 | 스펙 목표 ≈ 150 |
| `packages/shared/src/protocol/talkCommands.ts` | 76 | +4 | 1 | `castRefused`·`castApology` 주석 1 + 1씩 |
| `packages/shared/src/protocol/magicEvents.ts` | 340 | ±0 | 1 | `export` 키워드만 |
| `packages/shared/src/talk/talkCorpus.ts` | (MB 실측) | ±0 | 1 | `export` 키워드만 |
| `packages/shared/src/protocol/version.ts` | 112 | +4 | 1 | 값 줄 교체 + 74 단락(빈 주석 줄 1 + 3줄) |
| `packages/shared/src/protocol/version.test.ts` | 13 | ±0 | 1 | |
| `packages/shared/src/protocol/index.test.ts` | 129 | ±0 | 1 | |
| `packages/client/src/components/describeTalkEvent.ts` | 128 | +10 | 1 | import 1 + 두 switch에 위임 case |
| `packages/client/src/components/describeEvent.ts` | 754 | ±0 | 1 | `export` 키워드 2곳, 800 미만 |
| `packages/client/src/components/describePvpMagicEvent.ts` | 124 | ±0 | 1 | `export` 키워드만 |
| `packages/server/src/ws/handlers/talk.ts` | 247 | +3 / 누적 +35 | 2·6 | Story 2 +3, Story 6 누적 +35 이하(≈ 282) |
| `packages/server/src/talk/talkActions.ts` | 100 | +4 | 3 | `CreatureSightInput` 타입 JSDoc 1 + 1, `canCreatureSee` 서명 교체 |
| `packages/server/src/ws/playerDeathNotice.ts` | 100 | +10 | 4 | 필드 JSDoc 1 + 1, 처치자 계산 헬퍼 ≤ 8 |
| `packages/server/src/ws/handlers/debuffAtPlayer.ts` | 330 | ±0 | 5 | `export` 키워드 2곳 |
| `packages/server/src/ws/talkDeps.ts` | 61 | +22 | 6 | Pick 키 9 + 조립 본문 9 + JSDoc 정정. **조정**(스펙은 조립부 그대로라 적음) |
| `packages/server/src/ws/talkDeps.test.ts` | 76 | +20 | 6 | P-T G2 |
| `packages/server/src/ws/handlers/talk.testutil.ts` | 200 | +16 | 6 | P-T G5 |
| `packages/server/src/ws/handlers/talk.actions.test.ts` | 273 | −1 | 6 | P-T G3 |
| `packages/server/src/ws/talkLiveWorld.integration.test.ts` | 324 | ±0 | 6 | P-T G4 |
| `packages/client/src/commandLine/interpretCommandLine.property.test.ts` | 176 | +40 | 7 | 삽입 전용 |
| `docs/specs/transport-protocol.md` | 971 | +2 | 8 | 상단 새 "직전 bump" 행 1 + 변경 이력 `73→74` 행 1 |
| `docs/specs/monster-talk.md` | 242 | +90 | 8 | 새 `## 주문 행동` 절, 차이·범위 밖·Decisions·테스트 행 |
| `docs/specs/magic.md` | 556 | +1 | 8 | 몬스터 시전 경로 한 줄 |

### P-A 추가 전용

- 각 Story 커밋 전 `git diff --numstat "$MB"`의 삭제 열(둘째 열)이 아래 표의 파일을 빼고 모두 `0`이다. 표의 파일은 삭제 수가 기대값(또는 상한) 이하이고, 삭제된 줄이 "바뀌는 줄" 범위 안에 있다(`git diff -U0 "$MB" -- <path>`의 hunk 머리 `@@ -a,b`로 확인).
- 바꾼 줄과 새 줄만 prettier 형식(printWidth 100, 세미콜론 없음, 작은따옴표)으로 맞춘다. 기존 파일 전체 포맷(`prettier --write <기존 파일>`)은 하지 않는다 — 무관한 줄 삭제가 P-A에 잡힌다. 편집 훅이 파일 전체를 포맷해 무관한 줄이 바뀌면 그 hunk를 되돌린다.
- 삽입 위치 고정 규칙: union·객체 리터럴·배열·`Pick` 키 목록에 항목을 더할 때는 기존 줄을 고치지 않고 새 줄을 **삽입**한다.

| 파일 | 기대 삭제 | Story | 바뀌는 줄 (be776104, MB에서 다시 확인) |
|---|---|---|---|
| `packages/shared/src/protocol/version.ts` | 1 | 1 | 112행 `export const PROTOCOL_VERSION = 73` |
| `packages/shared/src/protocol/version.test.ts` | 2 | 1 | 5행 테스트 이름("…73이다"), 6행 `toBe(73)` |
| `packages/shared/src/protocol/index.test.ts` | 1 | 1 | 97행 `toBe(73)` |
| `packages/shared/src/protocol/magicEvents.ts` | 1 | 1 | 62행 `const supportEffectSchema = …` → `export const` |
| `packages/shared/src/talk/talkCorpus.ts` | 1 | 1 | 16행 `const SPELL_NAME_MAX = 20` → `export const` |
| `packages/client/src/components/describeEvent.ts` | 2 | 1 | 595행 `const DEBUFF_OBSERVED_TEXT` → `export const`, 685행 `function describeSupportEffect` → `export function` |
| `packages/client/src/components/describePvpMagicEvent.ts` | 1 | 1 | 20행 `const DEBUFF_RECEIVED_TEXT` → `export const` |
| `packages/server/src/ws/handlers/talk.ts` | ≤3 / 누적 ≤7 | 2·6 | Story 2: 211행(flags 합성), 218·219행(은신 해제·장면). Story 6: 39행 머리 주석 5단계 문장, 160행 `case 'cast': // 주문 행동은 후속 토픽 몫이다(D3).`, 207행 `talk` 반환 타입, 236행 `return [...result.changes, replied]` |
| `packages/server/src/talk/talkActions.ts` | 1 | 3 | 44행 `function canCreatureSee({ … }: SocialInput)` → `export function canCreatureSee({ … }: CreatureSightInput)` |
| `packages/server/src/ws/playerDeathNotice.ts` | ≤3 | 4 | 43행 `killerId` JSDoc, 85행 `const { killerId } = target`, 92행 `killer: …` |
| `packages/server/src/ws/handlers/debuffAtPlayer.ts` | 2 | 5 | 244행 `function assignVictimState`, 266행 `function writeBackVictimDoc` |
| `packages/server/src/ws/talkDeps.ts` | 1 | 6 | 13행 JSDoc "캐릭터 저장 표시는 은신 해제 헬퍼 안에서만 일어나 따로 싣지 않는다(D12)." |
| `packages/server/src/ws/talkDeps.test.ts` | 1 | 6 | 45행 테스트 이름 "정해진 필드만 싣는다(캐릭터 마킹·아이템 툼스톤 없음)" |
| `packages/server/src/ws/handlers/talk.actions.test.ts` | 1 | 6 | 122행 `{ name: 'A3 CAST // command8.c:928-968', keyword: '치료' },` |
| `packages/server/src/ws/talkLiveWorld.integration.test.ts` | 2 | 6 | 285행 주석 "⑦ 주문 행동 — 응답 줄까지만.", 288행 `await expectNext(replied('포졸', cure), …)` |
| `docs/specs/transport-protocol.md` | 2 | 8 | 31행 `PROTOCOL_VERSION = 73` 값, 33행 `- 직전 bump(72 → 73 …`의 맨 앞 단어 |
| `docs/specs/monster-talk.md` | ≤6 | 8 | 3행 머리말의 "주문(CAST) 행동은 응답 줄까지만 내고(D3)", 51행 A3 행, 196행 차이 행, 208행 범위 밖 줄, 218행 D3 행, 242행 와이어·클라이언트 테스트 목록 |

`talkEvents.ts`·`talkCommands.ts`·`describeTalkEvent.ts`·`talk.testutil.ts`·`interpretCommandLine.property.test.ts`·`docs/specs/magic.md`는 삭제 0이다. `describeTalkEvent.ts`의 두 switch(`actionToYou` :69-80, `seenAction` :94-107)는 기존 case 뒤에 새 case를 삽입한다. `talkEvents.ts`의 두 union은 마지막 variant 뒤 `])` 앞에 삽입한다.

### P-F 동결

각 Story 커밋 전 아래 경로마다 `git diff --exit-code "$MB" -- <path>`가 exit 0이다. 첫 Story 시작 전 경로마다 `git ls-tree -r --name-only "$MB" -- <path> | head -1`이 한 줄을 내는지 확인하고, 비면 `MISSING <path>`로 기록해 보고한 뒤 멈춘다.

- 스펙 §3.9 동결 목록 전부: `packages/shared/src/protocol/events.ts`, `packages/shared/src/protocol/commands.ts`, `packages/server/src/ws/router.ts`, `packages/server/src/ws/commandRegistryDeps.ts`, `packages/client/src/components/combatLogFilter.ts`, `packages/client/src/transport/errorLifetime.ts`, `packages/server/src/magic/castOffensive.ts`·`castSupport.ts`·`castBuff.ts`·`castDebuff.ts`·`spellFamily.ts`·`supportSpells.ts`·`buffSpells.ts`·`debuffSpells.ts`·`crtSpell.ts`, `packages/server/src/combat/combatTick.ts`.
- **계획이 더하는 동결**(재사용만 하고 바꾸지 않는 코드): `packages/server/src/magic/caster.ts`·`gate.ts`·`spellFail.ts`·`debuffPlayerEffects.ts`·`castContext.ts`, `packages/server/src/ws/handlers/offensiveAtPlayer.ts`·`attackCommon.ts`·`combatHandlerDeps.ts`·`castEvents.ts`, `packages/server/src/ws/applySupportEffect.ts`·`applyBuffEffect.ts`·`refreshCombatState.ts`·`assembleDeathSeams.ts`·`worldNotice.ts`·`isolate.ts`·`observerBroadcast.ts`·`castGates.ts`·`debuffCastGates.ts`·`buffCastGates.ts`·`pvpWiring.ts`, `packages/server/src/world/eucKrByteLength.ts`, `packages/server/src/talk/talkCorpus.ts`·`judgeTalk.ts`, `packages/shared/src/protocol/index.ts`, `packages/client/src/components/buffMessages.ts`·`streamChannel.ts`, `data/talk/`, `data/world/`.
- **계획이 더하는 동결**(P-T 검토 결과 고칠 필요가 없는 가드 테스트): `packages/shared/src/protocol/talkEvents.test.ts`, `packages/shared/src/protocol/talkWire.test.ts`, `packages/server/src/talk/talk.realData.test.ts`, `packages/server/src/talk/talkActions.test.ts`, `packages/server/src/talk/talkActions.property.test.ts`, `packages/server/src/ws/handlers/talk.test.ts`, `packages/server/src/ws/handlers/talk.property.test.ts`, `packages/server/src/ws/router.talk.test.ts`, `packages/server/src/ws/playerDeathNotice.test.ts`, `packages/server/src/ws/playerDeathNotice.deathNotice.test.ts`, `packages/server/src/ws/castWiring.test.ts`, `packages/server/src/ws/commandRegistryDeps.test.ts`, `packages/server/src/world/markCharacterDirty.test.ts`, `packages/server/src/ws/reconnectRevert.testutil.ts`, `packages/client/src/components/describeTalkEvent.test.ts`, `packages/client/src/components/combatLogFilter.test.ts`, `packages/client/src/components/streamChannel.test.ts`, `packages/client/src/transport/errorLifetime.test.ts`.
- `docs/topics/monster-talk-cast/spec.md`.

### P-G 공유 파일 삽입 자리

스펙 D13: 대화 영역(`talkEvents.ts` 두 union, `TALK_TEXT` 끝, version.ts 이력 끝, monster-talk.md 새 절)에 모은다. 병행 `family-guild-membership`(#37 패거리)은 그룹 항목 근처를 쓰므로 공유 파일에서 겹치는 곳은 version.ts 이력 끝·값 줄, version.test.ts·index.test.ts 단언, transport-protocol.md 상단 bump 행·이력 끝뿐이다(P-M). 첫 Story 전에 아래 "다시 재는 명령"으로 MB의 줄 번호를 확인해 로컬 기록에 남긴다. 줄이 달라졌으면 같은 기준 텍스트 뒤에 넣는다.

| 파일 | 기준 텍스트 (be776104 줄) | 이 토픽 자리 | Story | 다시 재는 명령 |
|---|---|---|---|---|
| `packages/shared/src/protocol/talkEvents.ts` | `const givenActionSchema` (:41), `giveRefused` variant 닫는 `}),` (:56), `givenActionSchema,` (:67) | :41 뒤 결과 스키마 둘, :56 뒤 actor variant 셋, :67 뒤 seen variant 하나 | 1 | `grep -nE 'givenActionSchema\|giveRefused' packages/shared/src/protocol/talkEvents.ts` |
| `packages/shared/src/protocol/talkCommands.ts` | `questItem: '아직 받을 수 없는 물건입니다.',` (:75) | 뒤 주석 1 + 1 × 2 | 1 | `grep -n 'questItem' packages/shared/src/protocol/talkCommands.ts` |
| `packages/shared/src/protocol/version.ts` | 73 단락 끝(:110), `*/`(:111), 값(:112) | 110행 뒤 빈 주석 줄 + 74 단락, 값 교체 | 1 | `grep -nE '^ \* 73 —\|PROTOCOL_VERSION' packages/shared/src/protocol/version.ts` |
| `packages/client/src/components/describeTalkEvent.ts` | `import { SOCIAL_ACTION_PHRASES }` (:19), `case 'social':` 블록 끝 (:79), `seenAction`의 `case 'social':` 블록 끝 (:106) | import 1, 각 switch에 case | 1 | `grep -nE "SOCIAL_ACTION_PHRASES \}\|case 'social'" packages/client/src/components/describeTalkEvent.ts` |
| `packages/server/src/ws/handlers/talk.ts` | `import { findTalkEntries }` (:19), `case 'cast':` (:160), `return [...result.changes, replied]` (:236) | import 1, case 교체, 반환 교체 | 2·6 | `grep -nE "findTalkEntries\|case 'cast'\|result\.changes, replied" packages/server/src/ws/handlers/talk.ts` |
| `packages/server/src/ws/talkDeps.ts` | `\| 'logger'` (:26), `logger: castDeps.logger,` (:55) | 각 뒤 9줄 | 6 | `grep -nE "'logger'\|logger: castDeps" packages/server/src/ws/talkDeps.ts` |
| `packages/server/src/ws/playerDeathNotice.ts` | `readonly killerId?: string` (:44), `killer:` (:92) | 필드 뒤 2줄, 92행 교체 | 4 | `grep -nE 'killerId' packages/server/src/ws/playerDeathNotice.ts` |
| `packages/client/src/commandLine/interpretCommandLine.property.test.ts` | `import { TURN_COOLDOWN_LOCAL_REJECT }` (:22), `PREFIX_VERB_REJECT_MESSAGES` 닫는 `])` (:44), `GROUP_REJECT_MESSAGES.has(result.message) \|\|` (:132) | import 뒤, 집합 뒤, OR 사슬 한 줄 | 7 | `grep -nE 'TURN_COOLDOWN_LOCAL_REJECT \}\|GROUP_REJECT_MESSAGES\.has' packages/client/src/commandLine/interpretCommandLine.property.test.ts` |
| `docs/specs/transport-protocol.md` | 31행 값, 33행 `- 직전 bump(72 → 73`, 902행 `  - 72→73:` | 33행 위 새 행, 902행 뒤 1줄 | 8 | `grep -nE 'PROTOCOL_VERSION = \|^- 직전 bump\|^  - 72→73' docs/specs/transport-protocol.md` |
| `docs/specs/monster-talk.md` | `## 입력란 해석` (:175) | 그 앞에 `## 주문 행동` 절 | 8 | `grep -nE '^## ' docs/specs/monster-talk.md` |

표 안 명령의 `\|`는 마크다운 표 이스케이프다. 실행할 때는 `|`로 쓴다. 테스트 파일 자리는 P-T 표의 "처리" 열을 따른다.

### P-T 기존 테스트 전수 표와 정확 일치 가드

**가드 전수 grep** — 계획 작성 시 develop be776104에서 아래 명령을 모두 돌렸다. 첫 Story 시작 전 MB에서 같은 명령을 다시 돌려 결과를 `docs/_local/topics/monster-talk-cast/guard-grep.txt`에 남기고, 아래 G표에 없는 새 적중이 있으면 P-X로 멈춘다.

```bash
# 이벤트·명령 타입 전수 표 — 새 이벤트 타입이 없어 적중은 있어도 영향은 없어야 한다
grep -rnE "Record<\s*(ServerEvent\['type'\]|EventType|Exclude<EventType|ClientCommand\['type'\])" packages --include='*.ts' --include='*.tsx'
# 키 목록 정확 일치
grep -rnE "(EXPECTED_KEYS|SNAPSHOT_KEYS|ALL_TYPES|FLEE_DEPS_KEYS)\b" packages --include='*.ts'
grep -rnE "Object\.keys\([^)]*\)(\.sort\(\))?\)\.toEqual" packages/server/src/ws --include='*.test.ts'
# 대화 action union 소비처(타입·스키마·전수 switch)
grep -rnE "TalkActorAction|TalkSeenAction|talkActorActionSchema|talkSeenActionSchema" packages --include='*.ts' --include='*.tsx'
# 주문 행동이 행동 없음이라는 단언(자원 action kind 'cast')
grep -rnE "kind: 'cast', spell:" packages --include='*.ts'
# 대화 deps 조립·키
grep -rnE "assembleTalkDeps|TalkHandlerDeps" packages/server/src --include='*.ts'
# 사망 통지 처치자
grep -rnE "PlayerDeathTarget|notifyPlayerDeath\(" packages/server/src --include='*.ts'
# 입력란 property 허용 거부 문구
grep -rnE "_LOCAL_REJECT\b" packages/client/src/commandLine --include='*.test.ts'
# PROTOCOL 숫자
grep -rnE "toBe\(73\)|버전은 73" packages/shared/src/protocol --include='*.test.ts'
```

**G표 — 적중과 처리**(이 표가 기존 테스트 수정 허용 목록이다. 여기 없는 기존 테스트 파일에는 줄을 더하지도 고치지도 않는다):

| # | 가드 (파일:줄, be776104) | 무엇을 정확히 비교하나 | 이 토픽 영향 | 처리 | Story |
|---|---|---|---|---|---|
| G1 | `talkEvents.test.ts:81` `{ kind: 'cast', spell: '회복' }`을 잘못된 행동으로 거부 | 자원 형태 `cast{spell}`가 와이어에 실리지 않음 | 새 `cast` variant는 `spellName`·`result` 필수 strict라 여전히 거부된다 | **고치지 않는다**(동결). 새 variant 정상·거부는 새 파일 `talkEvents.cast.test.ts` | 1 |
| G2 | `talkDeps.test.ts:23-43` 참조 동일 13키, `:45-67` `Object.keys(deps).sort()` 13키 정확 일치·이름 "(캐릭터 마킹·아이템 툼스톤 없음)" | 대화 deps 키 집합 | 키 9개 추가(`combatRegistry`·`markCharacterDirty`·`sendToCharacter`·`sendToRoom`은 이미 있음 → 실제 추가는 `combatRegistry`·`markCharacterDirty`·`sendToCharacter`·`fireCreatureDeath`·`firePlayerDeath`·`presence`·`pvp`·`resolveSightTraits`·`currentHour`) | 첫 `it`에 `toBe` 9줄 **삽입**, 키 배열에 9행 **삽입**, 45행 이름을 "정해진 필드만 싣는다(아이템 툼스톤 없음)"로 교체 | 6 |
| G3 | `talk.actions.test.ts:120-134` "행동 없는 응답" `it.each`의 122행 A3 CAST 행 | 주문 키워드가 응답 줄만이고 몬스터 불변 | 주문이 실행된다(포졸 class 0 → 회복 직업 게이트 → 사과) | 122행 1줄 삭제. 주문 갈래는 새 `talk.cast.test.ts`가 본다. 123행 G2 행과 `it.each` 본문 유지 | 6 |
| G4 | `talkLiveWorld.integration.test.ts:285-288` ⑦ 주문 행동 → `replied('포졸', cure)` | 실소켓 주문 키워드 응답 줄만 | ③에서 포졸 적 목록에 A가 들어가므로 비공격 회복은 `castRefused`가 된다(원본 956-959) | 285행 주석을 "⑦ 주문 행동 — 적대 플레이어에게 비공격 주문은 거부한다."로, 288행을 `replied('포졸', cure, { kind: 'castRefused' })`·관찰자 `observed('포졸', '치료', cure)`(행동 없음)로 교체 | 6 |
| G5 | `talk.testutil.ts:121-135` `TalkHandlerDeps` 객체 리터럴 | 타입이 모든 키를 요구(컴파일) | 키 9개 추가 | 135행 뒤 9필드 **삽입**(`combatRegistry`·`markCharacterDirty`는 `base.deps`의 것, 나머지는 `vi.fn()` 가짜·`presence: { broadcastVisibility: vi.fn() }`·`pvp` 가짜), `TalkSetupOptions`는 그대로 | 6 |
| G6 | `version.test.ts:5-6`, `index.test.ts:97` | PROTOCOL 숫자 | 73 → 74 | 2줄·1줄 교체 | 1 |
| G7 | `describeTalkEvent.ts:68-81` `actionToYou`, `:93-108` `seenAction` 반환형 `string` switch | action kind 전수(컴파일, 누락 시 "lacks ending return") | actor variant 셋·seen variant 하나 추가 | 각 switch에 위임 case **삽입**(Story 1 — 와이어와 같은 커밋이어야 type-check 초록) | 1 |
| G8 | `combatLogFilter.test.ts:13` `EXPECTED: Record<EventType,…>`·`:596-604` 대화 픽스처, `errorLifetime.test.ts:59·178`, `streamChannel.test.ts:22·88-89` | 이벤트 **타입** 전수 | 새 타입 없음, 기존 대화 픽스처는 여전히 유효 | 고치지 않는다(동결). 공격 주문 피해가 든 `talk:replied`도 전투 로그 필터 `false`(스펙 동결)로 남는다 | — |
| G9 | `markCharacterDirty.test.ts:574` `EXPECTED_KEYS`, `reconnectRevert.testutil.ts:123` `SNAPSHOT_KEYS` | 캐릭터 스냅샷 키 | 캐릭터 스키마 불변 | 고치지 않는다(동결) | — |
| G10 | `castWiring.test.ts:22` castDeps 키 = attackDeps 키 + `wallClockSec` | 시전 deps 키 | `CastHandlerDeps` 불변(대화 deps는 그 부분집합을 고른다) | 고치지 않는다(동결) | — |
| G11 | `fleeWiring.test.ts:58`, `liveWorldWiring.test.ts:297·345`, 그 밖 `*Deps.test.ts`의 `Object.keys(deps)` | 각 deps 묶음 키 | 해당 조립기 불변 | 고치지 않는다 | — |
| G12 | `talk.realData.test.ts:69-78` 도달 가능 항목 kind별 수(`cast` 54) | 자원 집계 | 자원 불변 | 고치지 않는다(동결). 새 실데이터 테스트가 같은 54건을 실행 결과로 분류 | — |
| G13 | `talk.property.test.ts:117` `actionArb`(null·attack) | 적대 중복 없음·소지품 보존 | 주문을 생성하지 않는다 | 고치지 않는다(동결) | — |
| G14 | `playerDeathNotice.deathNotice.test.ts:103-160` killer null·player 단언 | 기존 처치자 두 갈래 | `creatureKillerName` 없으면 결과 불변 | 고치지 않는다(동결). 새 갈래는 새 파일 | 4 |
| G15 | `interpretCommandLine.property.test.ts:24-44·123-135` 허용 거부 문구 집합 | 입력란 거부 문구 ⊆ 허용 집합 | LOW 2 — 집합을 넓힌다 | 삽입만(import·새 집합·OR 사슬 한 줄) | 7 |
| G16 | `router.talk.test.ts:20` `setupTalk(...).deps` | talk 묶음 등록 | G5로 타입 충족 | 고치지 않는다(동결) | — |
| G17 | `talkActions.test.ts`·`talkActions.property.test.ts` `planSocial` 표 | 사회 행동 가시성 | `canCreatureSee` 서명만 좁힌다(본문 불변) | 고치지 않는다(동결) | — |
| G18 | `commandRegistryDeps.ts:123` `assembleTalkDeps(wiring.castDeps, wiring.itemDeps, wiring.objectTemplates)` | 조립 호출 | 인자 불변(새 키는 `castDeps`에서 꺼낸다) | 고치지 않는다(동결) | — |

**행동 회귀 감시(수정하지 않고 통과해야 하는 테스트)**:
- `talk.test.ts`·`talk.actions.test.ts`(G3 제외 행)·`talk.property.test.ts` — 주문 외 갈래(기본 대화·공격·사회·주기)의 반환 이벤트가 그대로다. 사망 갈래가 아닐 때 핸들러는 여전히 배열을 반환한다.
- `cast.pvp.test.ts`·`castDebuff*.test.ts`·`executeDebuffSpell.test.ts` — `debuffAtPlayer.ts` export만 바뀌어 PvP 디버프 결과가 같다.
- `playerDeathNotice.test.ts` — 처치자 없음 경로의 다섯 송신 순서가 같다.

**새 테스트 파일 전수 표**(모두 새 파일, 400줄 미만):

| Story | 파일 |
|---|---|
| 1 | `packages/shared/src/protocol/talkEvents.cast.test.ts`, `packages/client/src/components/describeTalkCast.test.ts` |
| 2 | `packages/server/src/ws/handlers/talk.stealthFlags.test.ts` |
| 3 | `packages/server/src/talk/monsterCast.test.ts`, `monsterCast.gates.test.ts`, `monsterCast.property.test.ts` |
| 4 | `packages/server/src/ws/playerDeathNotice.creatureKiller.test.ts` |
| 5 | `packages/server/src/ws/handlers/talkCast.testutil.ts`, `talkCast.support.test.ts`, `talkCast.buffDebuff.test.ts`, `talkCast.offensive.test.ts`, `talkCast.property.test.ts` |
| 6 | `packages/server/src/ws/handlers/talk.cast.test.ts`, `packages/server/src/talk/talkCast.realData.test.ts`, `packages/server/src/ws/talkCast.integration.test.ts` |
| 7 | `packages/client/src/commandLine/interpretCommandLine.rejectSources.test.ts` |

### P-X 계획 밖 변경이 필요할 때

- P-T G표 밖의 기존 테스트가 실패하면 그 테스트를 고치지 않는다. 구현을 되돌리지도 커밋하지도 않고 멈춘 뒤, 실패한 테스트 이름·단언·원인 추정(특히 대화 핸들러 반환 형태·deps 키·사망 통지 처치자가 원인인지)을 보고한다.
- P-F 동결 파일·P-L 상한·P-A 기대 삭제를 넘어야 구현할 수 있으면 같은 방식으로 멈추고 보고한다(파일·줄·필요한 변경·사유).
- 가드 grep(P-T)에 G표에 없는 새 적중이 생기면(develop 병합 등) 멈추고 보고한다.

### P-V 검증 명령

각 Story 커밋 전 루트에서 아래 다섯이 모두 exit 0이다(실 Mongo 테스트 포함).

```bash
pnpm build
pnpm type-check
pnpm lint
pnpm test
pnpm deps:check
```

- `pnpm knip`은 `--no-exit-code`라 종료 코드로 판정하지 않는다. Story 6·7·8에서는 출력에 이 토픽 새 파일 경로가 없어야 한다: `pnpm knip | grep -E 'monsterCast|talkCast|describeTalkCast|rejectSources'` → 출력 없음, exit 1. Story 1~5에서는 뒤 Story가 쓸 export(`planTalkCast`·`executeTalkCast` 등)가 미사용으로 잡힐 수 있어 결과를 로컬 기록에만 남긴다.
- `deps:check`(dependency-cruiser `no-circular`): `talk/monsterCast.ts`는 `ws/`를 import하지 않는다. `ws/handlers/talkCast.ts`는 `router.ts`를 import하지 않는다.

### P-B PROTOCOL 세 줄 검사 (병행 `family-guild-membership`)

이 토픽은 PROTOCOL 74로 진행한다(develop 73 + 1). 고칠 곳은 다음뿐이다.

- `packages/shared/src/protocol/version.ts` — 값, 머리 주석의 이 토픽 단락("74 — monster-talk-cast …").
- `packages/shared/src/protocol/version.test.ts` — 테스트 이름·단언 2줄.
- `packages/shared/src/protocol/index.test.ts` — 번호 단언 1줄.
- `docs/specs/transport-protocol.md` — 31행 값. 상단 bump 목록: 33행 "직전 bump(72 → 73 …)" 행은 **맨 앞 단어만** "그 전 bump"로 바꾸고, 이 토픽 행을 새 "직전 bump"로 그 **위에** 둔다. 아래 변경 이력 목록은 기존 줄을 모두 보존하고 이 토픽 줄을 맨 끝에 둔다.

세 줄 검사(Story 8, 재번호 뒤에도):

```bash
F=docs/specs/transport-protocol.md
# ① 상단 bump 행 수 = MB의 행 수 + 1
[ "$(grep -cE '^- (직전|그 전) bump' "$F")" -eq "$(( $(git show "$MB:$F" | grep -cE '^- (직전|그 전) bump') + 1 ))" ]
# ② '직전' 행은 정확히 1개
[ "$(grep -cE '^- 직전 bump' "$F")" -eq 1 ]
# ③ 둘째 bump 행 = MB의 직전 행에서 맨 앞 단어만 바꾼 원문
[ "$(grep -E '^- (직전|그 전) bump' "$F" | sed -n 2p)" = "$(git show "$MB:$F" | grep -E '^- 직전 bump' | sed 's/^- 직전 bump/- 그 전 bump/')" ]
```

세 줄 모두 exit 0이다. 값 일치 검사(재번호하면 그 값으로):

```bash
grep -cE 'PROTOCOL_VERSION = 74$' packages/shared/src/protocol/version.ts          # 1
grep -cE 'toBe\(74\)' packages/shared/src/protocol/version.test.ts                 # 1
grep -cE 'toBe\(74\)' packages/shared/src/protocol/index.test.ts                   # 1
grep -c 'PROTOCOL_VERSION = 74' docs/specs/transport-protocol.md                    # 1
```

### P-M 병합 순서와 재번호

- 기준: #400 vote-booth-ballot(73)은 develop에 병합됐다(ec56fbbe). 이 토픽은 74다. 병행 `family-guild-membership`(#37 패거리)도 develop + 1 = 74를 잡을 수 있다. **나중에 병합하는 쪽**이 develop을 병합한 뒤 develop 값 + 1로 다시 매긴다.
- develop 병합은 Story 경계(작업 트리 깨끗)에서만 `git merge --no-commit origin/develop`으로 하고 충돌을 정리한 뒤 병합 커밋을 만든다. 병합 뒤 P-0의 `MB`를 다시 계산하고 P-L의 B를 다시 잰다(`line-baseline.txt` 덮어쓰기). 가드 grep(P-T)도 다시 돌린다.
- **이 토픽이 나중이면**(develop이 74인 상태에서 병합) 고칠 곳:
  - `version.ts` — 값 `PROTOCOL_VERSION = 75`. 머리 주석은 상대 토픽 74 단락을 그대로 두고, 그 **뒤에** 이 토픽 단락을 번호순으로 둔다. 이 토픽 단락의 번호 "74 — monster-talk-cast" → "75 — monster-talk-cast", "병합 직전 develop 값(73)" → "(74)".
  - `version.test.ts` — 이름 "…75이다", 단언 `toBe(75)`. `index.test.ts` — `toBe(75)`.
  - `transport-protocol.md` — 31행 값 75. 상단 bump: develop에서 온 상대 토픽의 "직전 bump(73 → 74 …)" 행은 **맨 앞 단어만** "그 전 bump"로 바꾸고, 이 토픽 행을 "직전 bump(74 → 75, 프로토콜 v75) … 병합 직전 develop(74) + 1"로 고쳐 그 **위에** 둔다(이 토픽이 먼저 "그 전"으로 바꿨던 72 → 73 행은 상대 토픽이 이미 "그 전"으로 바꿨으므로 한 번만 바뀐 상태로 남는다). 아래 변경 이력은 상대 토픽의 `73→74` 줄을 보존하고, 이 토픽 줄을 `74→75`로 고쳐 맨 끝에 둔다.
  - 그 밖 파일은 번호가 없다. 충돌은 P-G 자리 밖에서 나지 않아야 한다 — 상대 토픽은 그룹 항목 근처(`index.ts` 그룹 export 묶음, `commands.ts`·`events.ts` 그룹 등록), 이 토픽은 대화 항목 근처(`talkEvents.ts`·`TALK_TEXT`·`monster-talk.md`)를 쓴다. 공유 파일 충돌은 양쪽 줄을 모두 남긴다.
- **이 토픽이 먼저면** 아무것도 다시 매기지 않는다. 상대 토픽이 같은 규칙으로 75로 고친다.
- 재번호 뒤 P-B 세 줄 검사(MB는 병합 뒤 다시 계산한 값)와 값 일치 검사를 새 번호로 돌린다. P-V 다섯 명령도 다시 돌린다.

### P-C 커밋

- 스테이징은 경로를 지정한다: `git add -- <path> …`. `git add -A`·`git add .`·`git commit -a`는 쓰지 않는다(로컬 기록·다른 토픽 파일이 섞이지 않게).
- 커밋 메시지는 각 Story의 `**Commit**` 제목과 본문을 단일 따옴표 HEREDOC으로 넘긴다.

```bash
git commit -F - <<'COMMIT_MSG'
<제목>

<본문>
COMMIT_MSG
```

- 커밋 전 `git diff --cached --name-only`에 이 Story가 만들거나 바꾼 파일과 추적 토픽 폴더의 진행 표시만 있는지 확인한다.

## Story List

### [x] Story 1: 대화 이벤트의 주문 행동 variant와 클라이언트 문구, PROTOCOL 74

- **Type**: tdd
- **Goal**: `talk:replied`·`talk:observed`의 action union에 주문 variant(`cast`·`castRefused`·`castApology` / 관찰 `cast`)를 더해 PROTOCOL을 74로 올리고, 클라이언트가 원문 문구로 그린다(Goal 3·5, §3.6·§3.7, D6·D8).
- **Tasks**:
  - [x] T1.1 — Add cast result schemas and action variants to talkEvents.ts
    - `magicEvents.ts:62` `supportEffectSchema`에 `export`만, shared `talk/talkCorpus.ts:16` `SPELL_NAME_MAX`에 `export`만(P-A 각 1).
    - `talkEvents.ts` :41 뒤: `talkCastResultSchema` = 판별 union `support{effect: supportEffectSchema}` · `buff{effect: buffEffectKindSchema.exclude(['light'])}` · `light{}` · `debuff{effect: debuffEffectKindSchema.extract(['befuddle', 'fear'])}` · `offensive{damage: z.int().min(0), died: z.boolean()}`. `talkSeenCastResultSchema` = `support{}` · `buff{effect}` · `light{}` · `debuff{effect}` · `offensive{died}`(수치 없음, Q5). 모두 `z.strictObject`. `spellName`은 `z.string().min(1).max(SPELL_NAME_MAX)`.
    - actor union :56 뒤 `castRefused{}`·`castApology{}`·`cast{spellName, result}`, seen union :67 뒤 `cast{spellName, result: seen}`. 파일 머리 JSDoc에 "주문 행동: 거부·사과·무출력은 관찰자에게 보내지 않는다" 단락을 **삽입**(기존 줄 불변).
    - 새 테스트 `talkEvents.cast.test.ts`: result kind 다섯 각각 정상(본인·관찰자), `light`·`support` 관찰자 여분 키 거부, 관찰자 `offensive.damage` 거부, `buff.effect: 'light'` 거부, `debuff.effect: 'blind'` 거부, `damage` 음수·소수 거부, `spellName` 빈 문자열·21자 거부, `castRefused`·`castApology` 여분 키 거부, 관찰자 `castRefused`·`castApology` 거부, 자원 형태 `{kind:'cast', spell}` 거부(G1과 같은 결론을 새 파일에서도 확인).
  - [x] T1.2 — Add castRefused and castApology to TALK_TEXT and bump PROTOCOL to 74
    - `talkCommands.ts` :75 뒤: `// command8.c:957` `castRefused: (creature: string) => \`${creature}이(가) 당신에게 어떤 주문을 거는것을 거부했습니다.\``, `// command8.c:966` `castApology: (creature: string) => \`${creature}이(가) 지금은 당신에게 주문을 걸어줄 수 없다고 사과합니다.\``(원문 띄어쓰기 "거는것을" 그대로, `%j`는 `이(가)` 병기).
    - `version.ts`: 110행 뒤 ` *` + 74 단락("74 — monster-talk-cast: 대화 이벤트 talk:replied·talk:observed의 action variant(cast·castRefused·castApology, 관찰 cast) 추가로 구버전이 거부한다. 병합 직전 develop 값(73) + 1이며, 앞서면 develop + 1로 다시 매긴다(D6).") 삽입, 112행 값 74. `version.test.ts` 5·6행, `index.test.ts:97`(G6).
  - [x] T1.3 — Render cast variants with describeTalkCast and delegate from describeTalkEvent
    - `describeEvent.ts` :595 `DEBUFF_OBSERVED_TEXT`·:685 `describeSupportEffect`, `describePvpMagicEvent.ts` :20 `DEBUFF_RECEIVED_TEXT`에 `export`만(P-A 2·1). `buffMessages.ts`는 이미 export된 `describeBuffReceived`·`describeBuffObserved`를 쓴다(동결).
    - 새 `packages/client/src/components/describeTalkCast.ts`(≤ 200줄): `describeTalkCastToYou(creature, action)`와 `describeTalkCastSeen(creature, actor, action)`. 사람 이름은 `${actor}님`(TALK_TEXT 규칙). 본인 줄: 거부·사과 = `TALK_TEXT.castRefused/castApology(creature)`, 지원 = `${creature}이(가) 당신에게 ${spellName} 주문을 걸었습니다.` + `describeSupportEffect(effect)`(공백 하나), 버프 = `describeBuffReceived(effect, { name: creature })`(null이면 원시 JSON), 발광 = `describeBuffObserved('light', creature, { kind: 'self' })`, 디버프 = `DEBUFF_RECEIVED_TEXT[effect].applied(\`${creature}이(가)\`)`, 공격 = `${creature}이(가) ${spellName} 주술로 당신에게 ${damage}만큼의 피해를 주었습니다.`(magic1.c:1250, 사망 줄은 뒤이은 사망 통지가 그린다). 관찰자 줄: 지원·공격 = `${creature}이(가) ${spellName} 주문을 ${actor}님에게 외웁니다.`, 공격 `died`면 `${creature}이(가) ${actor}님을 죽여버렸습니다.`를 잇는다, 버프 = `describeBuffObserved(effect, creature, { kind: 'player', name: \`${actor}님\` })`, 발광 = 본인과 같은 줄, 디버프 = `DEBUFF_OBSERVED_TEXT[effect].applied(creature, \`${actor}님\`)`. 주문별 묘사 줄은 넣지 않는다(magic.md D9).
    - `describeTalkEvent.ts`: import 1(:19 뒤), `actionToYou`의 `case 'social'` 블록 뒤 `case 'cast': case 'castRefused': case 'castApology': return describeTalkCastToYou(creature, action)`, `seenAction`의 `case 'social'` 블록 뒤 `case 'cast': return describeTalkCastSeen(creature, actor, action)`(G7).
    - 새 테스트 `describeTalkCast.test.ts`: variant·result kind별 본인·관찰자 문구 전수(지원 heal·cure 셋, 버프 13종은 `it.each`로 `describeBuffReceived` 결과와 같음, 발광, 디버프 둘, 공격 생존·사망), 거부·사과 원문 문자 단위 대조, `describeTalkEvent`가 응답 줄 뒤에 공백 하나로 주문 줄을 잇는다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령 모두 exit 0
  - [x] P-B 값 일치 검사 중 `version.ts`·`version.test.ts`·`index.test.ts` 세 줄이 각각 1을 출력한다
  - [x] 버전 이력 보존 검증: `removed packages/shared/src/protocol/version.ts` 출력이 `-export const PROTOCOL_VERSION = 73` 한 줄뿐(71·72·73 단락 삭제 없음)
  - [x] 이벤트 타입 불변 검증: `git diff --exit-code "$MB" -- packages/shared/src/protocol/events.ts packages/client/src/components/combatLogFilter.ts packages/client/src/transport/errorLifetime.ts packages/client/src/components/streamChannel.ts` exit 0
  - [x] 자원 형태 거부 보존 검증: `git diff --exit-code "$MB" -- packages/shared/src/protocol/talkEvents.test.ts` exit 0이고 그 테스트가 통과(G1)
  - [x] 800줄 근접 파일 검증: `wc -l < packages/client/src/components/describeEvent.ts` 출력이 B(754)와 같다
  - [x] 서버는 아직 주문을 실행하지 않는다: `grep -c "case 'cast': // 주문 행동은 후속 토픽 몫이다" packages/server/src/ws/handlers/talk.ts` 출력 1
  - [x] P-A: `version.ts` 1, `version.test.ts` 2, `index.test.ts` 1, `magicEvents.ts` 1, shared `talkCorpus.ts` 1, `describeEvent.ts` 2, `describePvpMagicEvent.ts` 1, 그 밖 삭제 0
  - [x] P-L(Story 1 행)·P-F·P-G·P-T(G6·G7만)·P-X 통과
- **Done**: 867bc307faa8aa060b7de91db017fd07381e9e17
- **Commit**: `feat(shared): 대화 이벤트에 몬스터 주문 행동 variant를 더하고 문구를 그린다`
  ```
  talk:replied에 주문 결과·거부·사과, talk:observed에 주문 결과 variant를
  더한다. 결과는 지원·버프·발광·디버프·공격 다섯 갈래이고 관찰자에게는
  수치를 싣지 않는다. 판별 union variant가 늘어 구버전이 거부하므로
  프로토콜 버전을 74로 올린다. 클라이언트는 기존 주문 효과 문구를 다시
  써서 본인·관찰자 줄을 원문으로 그린다.

  Refs #401
  ```

### [x] Story 2: 대화 은신 해제 뒤 행위자 플래그 재합성 (LOW 1)

- **Type**: tdd
- **Goal**: `releaseStealth`가 새 엔트리를 돌려주면 `composeCharacterFlags(live.character, now)`를 다시 불러 장면 플래그를 은신 해제 뒤 값으로 둔다(Goal 6, D14, cast.ts `casterFlags` 선례).
- **Tasks**:
  - [x] T2.1 — Recompose actor flags after releaseStealth in the talk handler
    - `talk.ts` 211행을 `const now = deps.now()` + `const flags = composeCharacterFlags(scope.live.character, now)`로, 218·219행을 `const released = deps.releaseStealth(actorId)` / `const live = released ?? scope.live` / `const sceneFlags = released === undefined ? flags : composeCharacterFlags(live.character, now)` / `const scene: TalkScene = { actorId, live, room, creature, flags: sceneFlags }`로 바꾼다. 몬스터 해석(213행)은 해제 전 플래그를 그대로 쓴다(원본 :816-824 순서). `deps.now()`는 핸들러에서 1회만 부른다.
    - 새 테스트 `talk.stealthFlags.test.ts`: `vi.mock('../../character/flags.js', …)`로 실제 `composeCharacterFlags`를 감싼 spy를 둔다. (a) 숨은 행위자(PHIDDN)이고 `releaseStealth`가 새 엔트리를 돌려주면 합성이 2회이고 둘째 인자가 해제된 문서다, (b) `releaseStealth`가 undefined면 1회다, (c) 두 경우 모두 `deps.now` 호출 1회, (d) 사회 행동 응답 이벤트가 기존과 같다(행동 회귀).
- **Completion Criteria**:
  - [x] P-V 다섯 명령 모두 exit 0
  - [x] `grep -c 'composeCharacterFlags(' packages/server/src/ws/handlers/talk.ts` 출력 2
  - [x] 대화 핸들러 회귀 보존 검증: `git diff --exit-code "$MB" -- packages/server/src/ws/handlers/talk.test.ts packages/server/src/ws/handlers/talk.actions.test.ts packages/server/src/ws/handlers/talk.property.test.ts` exit 0이고 세 테스트가 통과
  - [x] P-A: `talk.ts` ≤3(211·218·219), 그 밖 삭제 0
  - [x] P-L(`talk.ts` +3 이하)·P-F·P-T(기존 테스트 변경 없음)·P-X 통과
- **Done**: e0ba67eaf5db3c7f751593ca51b6f7790847847f
- **Commit**: `fix(server): 대화 은신 해제 뒤 행위자 플래그를 다시 합성한다`
  ```
  대화 처리 중 은신을 풀면 해제된 문서로 플래그를 다시 합성해 이후
  판정이 은신 비트가 남은 플래그를 보지 않게 한다. 몬스터 지목은 해제
  전 플래그를 그대로 쓴다.

  Refs #401
  ```

### [x] Story 3: 대화 주문 행동의 순수 계획 모듈

- **Type**: tdd
- **Goal**: 주문 이름 조회 → 공격/비공격 분기 → 비공격 적대 거부 → 대상 가시성·이름 바이트 길이 → 시전 게이트 → 사과 규칙을 원본 순서대로 판정하는 순수 모듈을 만든다(Goal 1·2, §1.1.2·§3.2·§3.4·§3.5, D2·D3·D4·D5·D7).
- **Tasks**:
  - [x] T3.1 — Export canCreatureSee with a narrowed sight input type
    - `talkActions.ts`: 43행 위에 `/** 몬스터 시야 판정 입력 — 몬스터 flags, 합성한 플레이어 flags, 플레이어 class. */ export type CreatureSightInput = Pick<SocialInput, 'creatureFlags' | 'playerFlags' | 'playerClass'>` 삽입, 44행 서명을 `export function canCreatureSee({ creatureFlags, playerFlags, playerClass }: CreatureSightInput): boolean`로 교체(본문 불변, P-A 1). `planSocial`의 호출(:62)은 그대로 컴파일된다.
  - [x] T3.2 — Implement planTalkCast and shouldApologize in talk/monsterCast.ts
    - 새 `packages/server/src/talk/monsterCast.ts`(≤ 300줄, `ws/` import 금지). 내보내기:
      - `TALK_CAST_SPELLS: ReadonlySet<number>` — 실데이터 31종에서 축지법·저주해소를 뺀 29종 spellNo(공격 7, 지원 5, 디버프 3 = 혼동·실명·공포, 버프 14 = 발광 포함). 상수 이름은 `SPELL_NO`로 적는다.
      - `APOLOGY_EXEMPT: ReadonlySet<number>` = `{SPELL_NO.SRESTO, SPELL_NO.SSHOCK}`(D7 — 도력반, 원본 ospell 인덱스 버그로 권풍술).
      - `TalkCastBranch` = `offensive{spellNo, osp}` | `support{spell}` | `buff{rule}` | `light{rule}` | `debuff{rule}`.
      - `TalkCastPlan` = `none`(이름 미등록, 원본 947-948) | `unported{spellNo}`(카탈로그에는 있으나 `TALK_CAST_SPELLS` 밖 — 축지법·저주해소, D5) | `refused`(956-959) | `blocked{spellNo, reason: 'target' | 'gate'}`(코어 미호출, MP 불변) | `execute{spellNo, spellName, branch}`.
      - `planTalkCast(input: { spellName, creature: Pick<CreatureInstance, 'flags' | 'enemies'>, caster: Caster, playerId, playerName, playerFlags, playerClass }): TalkCastPlan`. 순서: ① `SPELL_CATALOG`에서 `koreanName === spellName` 완전 일치(원본 `strcmp`, :940) 없으면 `none` ② `TALK_CAST_SPELLS` 밖이면 `unported` ③ `ospellOf(spellNo)`가 있으면 공격 갈래(적대 검사 없음, :950-955), 아니면 `creature.enemies.includes(playerId)`면 `refused` ④ 대상: 발광은 판정하지 않는다(시전자 자신). 그 밖은 `canCreatureSee` 거짓이면 `blocked{target}`. 이름 바이트(`eucKrByteLength`)가 공격 `< 2`, 혼동·공포 `< 3`이면 `blocked{target}` ⑤ 게이트(`magic/gate.ts` 술어만 사용): 공격 = 마나(`osp.mp`)·습득, 지원 = `spell.gateOrder` 순서로 마나·`passesClassGate(class, spell.allowedClasses)`·습득, 디버프 = `rule.gateOrder` 순서로 마나·`class >= rule.minClass`·습득(`arena` 단계는 혼동·실명·공포 행에 없음 — 있으면 던진다), 버프·발광 = `BUFF_GATE_ORDER`(마나·습득). 실패면 `blocked{gate}` ⑥ `execute`.
      - `shouldApologize(spellNo, mpBefore, mpAfter): boolean` = `mpBefore === mpAfter && !APOLOGY_EXEMPT.has(spellNo)`(964-967).
    - 새 테스트 `monsterCast.test.ts`: 스펙 §1.1.2 원본 줄 번호 대조 표 행마다 1 케이스(`it.each`, 행 이름에 `// command8.c:<줄>`): 930 MP 기억(계획은 MP를 바꾸지 않는다 — 계획 전후 `caster.mpCurrent` 동일), 938-948 미등록 이름 → `none`(접두 `회`도 `none`), 950-955 공격 갈래는 적 목록에 있어도 `execute`, 956-959 비공격 + 적 → `refused`, 960-961 `execute`, 964-967 사과 판정(MP 그대로 → true, 감소 → false, 권풍술 → false, 도력반 → false). 미이식 둘 → `unported`. 대상 행: PINVIS + 몬스터 MDINVI 없음 → `blocked{target}`, MDINVI 있음 → `execute`, class ≥ CARETAKER + PDMINV → `blocked{target}`, 한글 한 글자 이름(2바이트) 혼동·공포 → `blocked{target}`, 같은 이름 공격 → `execute`, ASCII 한 글자 이름 공격 → `blocked{target}`, 발광은 투명 플레이어여도 `execute`.
  - [x] T3.3 — Pin gate parity and plan invariants with gate and property tests
    - 새 테스트 `monsterCast.gates.test.ts`: 회복·치료·개안술 class 0·1·7 → `blocked{gate}`, INVINCIBLE → `execute`, 실명 class 0·1·7 → `blocked{gate}`, 해독 class 0 → `execute`, 마나 부족·미습득 → `blocked{gate}`, 마법사 전용 3종(동설주·파천풍·태양안) class 0 → `execute`(코어가 MP 차감 뒤 막는다). 패리티: 29종 × class 0..DM × 마나(충분·부족) × 습득(있음·없음)에서 비공격 갈래 게이트 결과가 `ws/castGates.ts` `checkSupportGates`·`ws/debuffCastGates.ts` `checkDebuffGates`·`ws/buffCastGates.ts` `checkBuffGates`의 `ok`와 같다(테스트에서만 `ws/` import — `bank/bankVault.property.test.ts` 선례).
    - 새 테스트 `monsterCast.property.test.ts`(fast-check): 임의 이름·적 목록·flags·class·MP에서 ① 계획이 `caster.mpCurrent`와 입력 객체를 바꾸지 않는다 ② `refused` ⇒ 비공격이고 적 목록에 있음 ③ 공격 주문은 `refused`가 아니다 ④ `shouldApologize` ⇔ (MP 같음 ∧ 면제 아님).
- **Completion Criteria**:
  - [x] P-V 다섯 명령 모두 exit 0
  - [x] 도메인 계층 검증: `grep -nE "from '\.\./ws/" packages/server/src/talk/monsterCast.ts` exit 1, 출력 없음
  - [x] 순수성 검증: `added packages/server/src/talk/monsterCast.ts | grep -E 'Math\.random|Date\.now\(\)|mpCurrent\s*-?='` exit 1, 출력 없음
  - [x] 사회 행동 판정 보존 검증: `git diff --exit-code "$MB" -- packages/server/src/talk/talkActions.test.ts packages/server/src/talk/talkActions.property.test.ts` exit 0이고 두 테스트 통과
  - [x] P-A: `talkActions.ts` 1(44), 그 밖 삭제 0
  - [x] P-L(`talkActions.ts` +4 이하, `monsterCast.ts` ≤ 300)·P-F·P-T(기존 테스트 변경 없음)·P-X 통과
- **Done**: 929e3930d67a6a12f5d4d313c63586d02503f97e
- **Commit**: `feat(server): 대화 주문 행동의 원본 판정을 순수 계획 모듈로 옮긴다`
  ```
  주문 이름 완전 일치 조회, 공격·비공격 분기, 비공격 주문의 적대 거부,
  몬스터 시야와 이름 바이트 길이 대상 판정, 계열별 시전 게이트, 시전
  전후 도력 비교 사과 규칙을 원본 순서대로 판정한다. 도력반과 원본
  인덱스 버그로 권풍술은 사과하지 않는다. 축지법·저주해소는 미이식으로
  둔다.

  Refs #401
  ```

### [x] Story 4: 플레이어 사망 통지의 몬스터 처치자 갈래

- **Type**: tdd
- **Goal**: `PlayerDeathTarget`이 몬스터 처치자 이름을 받아 전 서버 사망 공지에 `killer: { kind: 'creature', name }`을 싣게 한다(Goal 4, Q8, D12).
- **Tasks**:
  - [x] T4.1 — Add creatureKillerName to PlayerDeathTarget and route it to sendDeathNotice
    - `playerDeathNotice.ts`: `killerId?`(:44) 뒤 JSDoc 1 + `readonly creatureKillerName?: string`(몬스터 처치자 이름 — `killerId`가 없을 때만 읽는다). 43행 `killerId` JSDoc을 "PvP 처치자 — 있으면 처치자가 플레이어(수신자별 가림), 없고 `creatureKillerName`이 있으면 몬스터, 둘 다 없으면 자기 사망"으로 교체. 85·92행을 파일 안 헬퍼 `deathNoticeKiller(target): DeathNoticeKiller`(worldNotice.ts 타입 import) 호출로 교체. 파일 머리 주석(:12-19)에 "대화 주문 사망(몬스터 처치자)" 공유자를 **삽입**.
    - 새 테스트 `playerDeathNotice.creatureKiller.test.ts`: (a) `creatureKillerName`만 있으면 모든 라이브 접속자가 `chat:notice{died, killer:{kind:'creature', name}}`를 받는다(수신자별 가림 없음), (b) `killerId`와 함께 있으면 `player` 갈래가 이긴다, (c) 대련장(RSUVIV)이면 공지 없음, (d) 다섯 송신 순서(공지 → 부활 → 인벤 → 방 → stats)가 처치자 없음과 같다, (e) 넘긴 `firePlayerDeath` 클로저가 1회 불린다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령 모두 exit 0
  - [x] 기존 처치자 갈래 보존 검증: `git diff --exit-code "$MB" -- packages/server/src/ws/playerDeathNotice.test.ts packages/server/src/ws/playerDeathNotice.deathNotice.test.ts packages/server/src/ws/worldNotice.ts` exit 0이고 두 테스트 통과(G14)
  - [x] `grep -c "kind: 'creature'" packages/server/src/ws/playerDeathNotice.ts` 출력 1 이상
  - [x] P-A: `playerDeathNotice.ts` ≤3(43·85·92), 그 밖 삭제 0
  - [x] P-L(`playerDeathNotice.ts` +10 이하)·P-F·P-T·P-X 통과
- **Done**: 6781a72af37aec22349bac3ac3184ee60b3b214f
- **Commit**: `feat(server): 플레이어 사망 통지가 몬스터 처치자 이름을 받게 한다`
  ```
  사망 통지 대상에 선택 필드로 몬스터 처치자 이름을 더해, 사람 처치자가
  없으면 전 서버 사망 공지에 몬스터 처치자를 싣는다. 처치자가 없거나
  사람인 기존 경로의 공지와 송신 순서는 그대로다.

  Refs #401
  ```

### [x] Story 5: 몬스터 시전자로 주문 코어를 실행하는 대화 주문 실행기

- **Type**: tdd
- **Goal**: 계획 결과(`execute`)를 갈래별 기존 코어와 대상 반영기로 실행하고, 시전 전후 몬스터 MP로 사과를 판정해 본인·관찰자 action과 뒤따를 이벤트·지연 사망 통지를 돌려준다(Goal 1~4, §3.2·§3.3, D1·D9·D10·D11·D12, Q6·Q8).
- **Tasks**:
  - [x] T5.1 — Export assignVictimState and writeBackVictimDoc from debuffAtPlayer.ts
    - 244·266행 `function` 앞에 `export`만(Q6, P-A 2). 본문·JSDoc 불변.
  - [x] T5.2 — Implement executeTalkCast with per-branch core calls and reflectors
    - 새 `packages/server/src/ws/handlers/talkCast.ts`(≤ 350줄, `router.ts` import 금지). 내보내기:
      - `TalkCastDeps = Pick<CastHandlerDeps, 'liveRegistry' | 'combatRegistry' | 'markCharacterDirty' | 'sendToCharacter' | 'sendToRoom' | 'resolveCharacterName' | 'resolveActorFlags' | 'resolveSightTraits' | 'currentHour' | 'rng' | 'logger' | 'fireCreatureDeath' | 'firePlayerDeath' | 'presence' | 'pvp'>`.
      - `TalkCastScene = { actorId, live: LiveCharacter(은신 해제 뒤), room, creature, flags(Story 2 재합성 값), now }`.
      - `TalkCastOutcome = { actor?: TalkActorAction; seen?: TalkSeenAction; trailing: readonly ServerEvent[]; afterResponse?: () => void }` — `trailing`은 `talk:replied` 뒤에 붙일 본인 이벤트.
      - `executeTalkCast(deps, scene, spellName): TalkCastOutcome`: `caster = toCaster(creature)`, `mpBefore = creature.mpcur`, `planTalkCast` → `none`·`unported` → 빈 결과(행동·사과·로그 없음 — logger seam은 `error`뿐이라 D5 디버그 로그는 두지 않는다) / `refused` → `actor: {kind:'castRefused'}` / `blocked` → 사과 판정만 / `execute` → 갈래 실행 → `shouldApologize(spellNo, mpBefore, creature.mpcur)`면 `actor: {kind:'castApology'}`이고 `seen` 없음.
    - 갈래(스펙 §3.3):
      - 지원: `castSupport(caster, bonusOf(creature.piety), spell, { rng, room, delivery: 'cast' }, false)` → `restored`면 `applySupportEffect(deps, actorId, effect, now, creature.instanceId)`(대상 ≠ 시전자라 마킹 + `character:stats` 즉시 송신 — 반영기 불변) → `actor/seen: cast{support}`. `failed`면 출력 없음.
      - 버프: 반영 전 `wasInvisible` 판정 → `castBuff(caster, rule, live.character, { now, delivery: 'cast', room, rng, inCombat: false })` → `applied`면 `applyBuffEffect(deps, actorId, result.target, now, creature.instanceId)`, 은둔법이고 반영했고 `!wasInvisible`면 `presence.broadcastVisibility(room, { characterId: actorId }, 'concealed', 'invisibleTo')`(executeBuffSpell.ts:205-212 선례) → `cast{buff{effect}}`.
      - 발광: `castBuff(caster, rule, live.character, …)`로 MP·`spell_fail`만 소비하고 `result.target`은 버린다. 몬스터 flags·대상 문서를 쓰지 않는다(D10) → `applied`면 `cast{light}` 본인·관찰자 모두.
      - 디버프(혼동·공포): `refreshCombatState(deps, live, now)` 없으면 로그를 남기고 `actor`·`seen` 없이 `trailing: [makeErrorEvent('internal', …)]`만 둔다. MP 불변, 사과 판정 없음. 있으면 `castDebuff(caster, rule, toCombatant(victimState), { rng, delivery: 'cast', targetExperience: live.character.experience })` → `applied`면 Q6 순서(`applyDebuffToPlayer` → `writeBackVictimDoc`(격리) → `assignVictimState`) → `cast{debuff{effect}}`, 문서가 바뀌었으면(공포) `trailing: [character:stats]`. `failed`·`resisted`는 출력 없음. 혼동의 몬스터 MINVIS 해제는 하지 않는다(D9).
      - 공격: `refreshCombatState` 없으면 디버프와 같은 내부 오류 처리. 있으면 Q8대로 `castContextOf({ rng, room, now, fireCreatureDeath, firePlayerDeath: 기록 클로저, ledger: createDamageLedger() }, 'cast')`와 `castOffensiveAt(caster, creature.instanceId, toCombatant(victimState), spellNo, osp, ctx)`. `hit`·생존 → `writeBackVitals(deps, actorId, victimState)` → `cast{offensive{damage: dmg, died:false}}`, `trailing: [character:stats]`. `hit`·사망 → `cast{offensive{damage, died:true}}`, `afterResponse` = Q8 `notifyPlayerDeath` 클로저(`creatureKillerName: creature.name`, label `'talk-cast'`). `failed`·`mageOnly` → 출력 없음(MP 차감 여부는 코어가 정함). 적대 등록·전투 시작·RNOKIL 검사 없음(D12).
    - 새 `talkCast.testutil.ts`(< 250줄): 행위자·관찰자 방, 전투상태 등록, 몬스터 픽스처(`makeCreature` + `spells` 비트·class·mp), `rng`(기본 `(lo) => lo` — spell_fail 통과·최소 굴림), 송신 기록, `firePlayerDeath` spy.
  - [x] T5.3 — Cover each branch, apology and death ordering with executor tests
    - 새 테스트 `talkCast.support.test.ts`: 해독(중독 대상) → PPOISN 해제·마킹 1·`character:stats` 송신·`cast{support{cure}}`·MP −6; 원기회복 ASSASSIN 시전자 → `spell_fail` 굴림 1회 소비 후 성공; 회복 class 0 → `castApology`·MP 불변·반영기 미호출; 대상 투명 + MDINVI 없음 → 사과; 적 목록 → `castRefused`·MP 불변·`seen` 없음.
    - 새 테스트 `talkCast.buffDebuff.test.ts`: 성현진 → 대상 `buffs` 기록·마킹·stats 없음·`cast{buff{bless}}`; 은둔법 → `concealed` 1회, 이미 투명이면 0회; 발광 → MP 차감, 몬스터 `flags` 불변(D10), 대상 문서 불변, `cast{light}`; 혼동 → 대상 `nextAttackAt = nextCastAt = now + min(9, dur)`, 문서 불변, `trailing` 없음, `addCasterCharm` false; 공포 → PFEARS·만료 시각 문서·마킹·`trailing: [character:stats]`; 공포 `spell_fail` 실패(굴림 조작) → MP 차감됨·출력 없음·사과 없음; 실명 → `castApology`; 한글 한 글자 이름 혼동 → 사과; 미이식(축지법) → 빈 결과·MP 불변.
    - 새 테스트 `talkCast.offensive.test.ts`: 뇌전 명중 생존 → 대상 HP 감소·마킹·`trailing: [character:stats]`·`cast{offensive{damage, died:false}}`·관찰 `offensive{died:false}`; 몬스터 `enemies`·`flags`(MINVIS 포함) 불변(D9·D12); 권풍술 마나 부족 → 출력·사과 모두 없음(D7); 동설주 class 0 → MP 차감·출력 없음·사과 없음; 대상 HP 1 사망 → `afterResponse` 정의, 호출 전에는 `firePlayerDeath` 0회, 호출 뒤 1회이고 넷째 인자가 그 몬스터, `chat:notice` 처치자 `{kind:'creature', name}`; 대상 전투상태 미등록 → 내부 오류·MP 불변.
    - 새 테스트 `talkCast.property.test.ts`(fast-check): 임의 29종·몬스터 MP·class·습득 비트·대상 가시성·적 목록에서 ① `actor.kind === 'castApology'` ⇔ (MP 불변 ∧ 면제 아님 ∧ `refused` 아님 ∧ `unported`·`none` 아님) ② `seen`이 있으면 `actor.kind === 'cast'`이고 대상·몬스터 중 하나 이상이 바뀌었거나 발광이다 ③ 몬스터 `mpcur`는 늘지 않는다 ④ 몬스터 `enemies`·`flags`는 그대로다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령 모두 exit 0
  - [x] 코어 재사용 검증: `added packages/server/src/ws/handlers/talkCast.ts | grep -cE 'castSupport\(|castBuff\(|castDebuff\(|castOffensiveAt\('` 출력 4 이상이고, `git diff --exit-code "$MB" -- packages/server/src/magic` exit 0
  - [x] 사망 지연 검증: `talkCast.offensive.test.ts`의 사망 케이스에 "`afterResponse` 호출 전 `firePlayerDeath` 0회" 단언이 있고 `pnpm --filter server exec vitest run src/ws/handlers/talkCast.offensive.test.ts` exit 0
  - [x] PvP 디버프 회귀 보존 검증: `removed packages/server/src/ws/handlers/debuffAtPlayer.ts` 출력이 244·266행 두 줄뿐이고 `pnpm --filter server exec vitest run src/ws/handlers/castDebuff` exit 0
  - [x] P-A: `debuffAtPlayer.ts` 2, 그 밖 삭제 0
  - [x] P-L(`talkCast.ts` ≤ 350, testutil < 250)·P-F·P-T(기존 테스트 변경 없음)·P-X 통과
- **Done**: 5d12ea3a08fb70757cd66fc0825ce66ccfe8506b
- **Commit**: `feat(server): 몬스터 시전자로 주문 코어를 실행하는 대화 주문 실행기를 더한다`
  ```
  몬스터를 시전자로 세워 지원·버프·발광·디버프·공격 주문 코어를 그대로
  부르고 기존 대상 반영기로 체력·버프·상태를 쓴다. 시전 전후 몬스터
  도력이 같으면 사과한다. 공격 주문 사망은 응답 뒤에 몬스터 처치 사망
  경로로 넘긴다. 몬스터의 투명·발광 플래그와 적대 목록은 바꾸지 않는다.

  Refs #401
  ```

### [x] Story 6: 대화 핸들러 주문 행동 연결과 실데이터·실소켓 검증

- **Type**: tdd
- **Goal**: `talk:ask`의 `cast` 행동이 실행기를 불러 본인·관찰자 이벤트와 사망 지연 통지를 순서대로 내고, 실데이터 54건 분류와 실소켓 흐름으로 확인한다(Goal 1~4, §3.1·§3.8·§3.11, D16 일부).
- **Tasks**:
  - [x] T6.1 — Extend TalkHandlerDeps and assembleTalkDeps with cast executor seams
    - `talkDeps.ts`: Pick 목록 `| 'logger'`(:26) 뒤 9키 삽입(`combatRegistry`·`markCharacterDirty`·`sendToCharacter`·`fireCreatureDeath`·`firePlayerDeath`·`presence`·`pvp`·`resolveSightTraits`·`currentHour`), 조립 본문 :55 뒤 9필드 `castDeps.<key>` 참조 그대로 삽입, 13행 JSDoc을 "캐릭터 저장 표시는 은신 해제 헬퍼와 주문 대상 반영기 안에서 일어난다(D12, monster-talk-cast D11)."로 교체. `TalkHandlerDeps`가 `TalkCastDeps`에 할당 가능해야 한다.
    - `talkDeps.test.ts` G2, `talk.testutil.ts` G5.
  - [x] T6.2 — Route the cast action through executeTalkCast in the talk handler
    - `talk.ts`: import 1(:19 뒤 `executeTalkCast`), `ActionResult`에 `readonly trailing?: readonly ServerEvent[]`·`readonly afterResponse?: () => void` 삽입, 160행을 `case 'cast': return castAction(deps, scene, action.spell)`로 교체(`castAction`은 `TalkCastOutcome` → `ActionResult` 변환, `changes: []`), 207행 반환형 `HandlerResult | undefined`, 236행을 `const events = [...result.changes, replied, ...(result.trailing ?? [])]` + `afterResponse`가 있으면 `pushThenRun(deps, actorId, events, result.afterResponse, '대화 주문 처치 응답 송신 실패')` 후 `undefined`, 없으면 `events` 반환. 39행 머리 주석 5단계를 "주문 행동은 실행기(`talkCast.ts`)가 원본 case 3 순서로 실행한다"로 교체. `notifyObservers`는 그대로 `result.seen`을 싣는다(거부·사과·무출력이면 행동 없는 관찰 이벤트).
    - `talk.actions.test.ts` G3, `talkLiveWorld.integration.test.ts` G4.
    - 새 테스트 `talk.cast.test.ts`(핸들러 수준): 갈래별 반환 순서(지원: stats는 송신 기록에 먼저, 반환 `[talk:replied]`; 공격 생존: `[talk:replied, character:stats]`; 공포: `[talk:replied, character:stats]`; 사망: 반환 undefined, 송신 기록에서 `talk:replied`가 `chat:notice`보다 앞), 관찰자 `talk:observed.action`이 효과 있을 때만 `cast`, 거부·사과는 관찰자 action 없음, MTALKS 없는 몬스터에 주문 키워드 → 기본 대화·주문 없음, `silent` 응답 몬스터에는 주문을 실행하지 않는다(원본 :826-868에서 키워드 응답이 아님).
  - [x] T6.3 — Classify all 54 CAST entries of the real talk corpus
    - 새 테스트 `packages/server/src/talk/talkCast.realData.test.ts`(테스트에서만 `ws/` import): `loadTalkCorpus()`에서 action `cast` 54건을 시전 몬스터(템플릿 302·457·460·488·611은 `fromTemplate`, 타이는 `loadWorldGraph()`의 방 1057 인스턴스)로 실행한다. 대상은 고정 플레이어(class 4, 이름 `철수`, 투명·적대 아님, 중독 아님), `rng`는 `(lo) => lo`. 단언: 서로 다른 주문 31종, 파일별 수(문주-99 23·타이-5 22·아미타불-25 4·떠돌이_검객-60 2·묘봉-71 2·포도대장-70 1), 54건 분류 집계 공격 명중 5·마법사 전용 4·직업 게이트 사과 7·지원 성공 2·버프 26·발광 2·디버프 4·미이식 4, 배치 몬스터만(문주 제외 31건) 4·3·5·1·13·1·2·2, `TALK_CAST_SPELLS`가 31종에서 축지법·저주해소를 뺀 집합과 같다, 31종 모두 `SPELL_CATALOG` 완전 일치, 실행 결과 이벤트가 `talkRepliedEventSchema`·`talkObservedEventSchema`를 통과.
  - [x] T6.4 — Add real-socket integration for support, apology, damage, refusal and death
    - 새 `packages/server/src/ws/talkCast.integration.test.ts`(`buildMongoSocketApp`, `talkLiveWorld.integration.test.ts` 선례 — `talkCorpus.js`를 `vi.mock`으로 합성 말뭉치, 하네스 동결): 몬스터 '아미타불'(class 0, 모든 주문 습득, mp 9999)·'검객'(class 0, 뇌전 습득, mp 100, MDINVI 없음, MINVIS 없음 — 지목 가능)·'포졸'(적대 픽스처). A가 말하고 B가 본다. ① A 중독 상태로 '아미타불' "독치료"(해독) → A `character:stats`(중독 해제) → `talk:replied{cast{support{cure}}}`, B `talk:observed{cast{support}}` ② "치료"(class 게이트) → A `castApology`, B 관찰 action 없음 ③ '검객' "이놈"(뇌전) → A `talk:replied{offensive{died:false}}` → `character:stats`, B `offensive{died:false}` ④ A 투명(은둔법 버프) → '검객' 사과(MDINVI 없음) ⑤ '포졸' "덤벼" 뒤 "치료" → `castRefused` ⑥ A HP 1로 '검객' "이놈" → B `talk:observed{died:true}`, A 프레임 순서 `talk:replied{died:true}` → `chat:notice{died, killer:{kind:'creature', name:'검객'}}` → 부활 `world:room`, B도 `chat:notice`를 받는다 ⑦ 저장 — 종료 뒤 A 문서의 HP가 부활 값이다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령 모두 exit 0
  - [x] 주문 행동 연결 검증: `grep -c '후속 토픽 몫' packages/server/src/ws/handlers/talk.ts` 출력 0, exit 1
  - [x] 실데이터 분류 검증: `pnpm --filter server exec vitest run src/talk/talkCast.realData.test.ts` exit 0
  - [x] 실소켓 검증: `pnpm --filter server exec vitest run src/ws/talkCast.integration.test.ts src/ws/talkLiveWorld.integration.test.ts` exit 0, ⑥에 `talk:replied` 수신 인덱스 < `chat:notice` 수신 인덱스 단언이 있다
  - [x] 조립 호출 불변 검증: `git diff --exit-code "$MB" -- packages/server/src/ws/commandRegistryDeps.ts packages/server/src/ws/router.ts packages/server/src/ws/router.talk.test.ts` exit 0(G16·G18)
  - [x] 자원 집계 보존 검증: `git diff --exit-code "$MB" -- packages/server/src/talk/talk.realData.test.ts data/talk` exit 0이고 테스트 통과(G12)
  - [x] knip 검증: P-V knip 명령이 출력 없음, exit 1
  - [x] P-A: `talk.ts` 누적 ≤7(Story 2 셋 + 39·160·207·236), `talkDeps.ts` 1(13), `talkDeps.test.ts` 1(45), `talk.actions.test.ts` 1(122), `talkLiveWorld.integration.test.ts` 2(285·288), 그 밖 이 Story 기존 파일 삭제 0
  - [x] P-L(Story 6 행)·P-F·P-G·P-T(G2~G5만)·P-X 통과
- **Done**: c30b8947f7cc17cc0dcc776614fbdb56d84aea4d
- **Commit**: `feat(server): 대화 주문 행동을 연결하고 실데이터·실소켓으로 검증한다`
  ```
  대화 응답의 주문 행동이 실행기를 불러 결과를 본인 응답과 관찰자 통지의
  행동으로 싣는다. 공격 주문으로 대상이 죽으면 응답을 먼저 보내고 몬스터
  처치 사망 통지를 잇는다. 실데이터 주문 행동 54건의 결과 분류와 지원·
  사과·피해·거부·사망 흐름을 실소켓으로 고정한다.

  Refs #401
  ```

### [x] Story 7: 입력란 property 허용 거부 문구를 모든 해석기 문구로 넓힘 (LOW 2)

- **Type**: tdd
- **Goal**: `interpretCommandLine.property.test.ts`의 허용 거부 문구 집합이 입력란 해석기의 모든 지역 거부 문구를 덮고, 새 해석기 문구가 빠지면 가드 테스트가 실패하게 한다(Goal 6, D15).
- **Tasks**:
  - [x] T7.1 — Add a guard test that every reject source is imported by the property test
    - 새 테스트 `interpretCommandLine.rejectSources.test.ts`(< 150줄, RED 먼저): `node:fs`로 `packages/client/src/commandLine/interpret*.ts`(테스트 제외) 원문을 읽어 `reject(` 호출 인자 안의 대문자 식별자(`/\b[A-Z][A-Z0-9_]*(?:_LOCAL_REJECT|_TEXT)\b/`)를 모으고, 그 집합이 `interpretCommandLine.property.test.ts` 원문의 import 식별자 집합에 모두 들었는지 단언한다. 식별자가 없는 호출(`interpretInfoCommand.ts:67` `reject(spec.notFound)`)은 파일별 명시 대응표(`INFO_LOCAL_REJECT`)로 처리하고, 대응표 항목이 그 파일에 실제로 있는지도 단언한다. 이 시점에는 `BANK_LOCAL_REJECT` 등이 없어 실패한다.
  - [x] T7.2 — Extend the allowed reject message sets in the property test
    - `interpretCommandLine.property.test.ts`: :22 뒤 import 삽입(`BANK_LOCAL_REJECT`·`BANK_VAULT_LOCAL_REJECT`·`DOOR_LOCAL_REJECT`·`ITEM_USE_LOCAL_REJECT`·`TEACH_LOCAL_REJECT`·`TRADE_LOCAL_REJECT`·`WHO_LOCAL_REJECT`·`INFO_LOCAL_REJECT`와 공유 문구 `ALIAS_TEXT`·`FINGER_TEXT`·`TITLE_DESCRIPTION_TEXT` — 이미 import된 `BOARD_TEXT`·`MEMO_TEXT`·`RENAME_REMEMBER_TEXT`는 새 import 줄에서 다시 가져오지 않는다), :44 뒤 `OTHER_REJECT_MESSAGES` 집합(위 표의 모든 값 + `BOARD_TEXT.outOfRange`·`MEMO_TEXT.noSuchUser`·`RENAME_REMEMBER_TEXT.rememberUsage`·`RENAME_REMEMBER_TEXT.noSuchObject`; 함수형 값은 그 문구가 고정 문자열이 아니면 접두·접미 판정 함수로 둔다), :132 뒤 `OTHER_REJECT_MESSAGES.has(result.message) ||` 한 줄. 기존 집합·단언·생성기는 고치지 않는다(삽입만, G15).
- **Completion Criteria**:
  - [x] P-V 다섯 명령 모두 exit 0
  - [x] 가드 RED 확인: T7.2 전 `pnpm --filter client exec vitest run src/commandLine/interpretCommandLine.rejectSources.test.ts`가 실패하고(로컬 기록에 실패 식별자 목록), T7.2 뒤 exit 0
  - [x] 삽입 전용 검증: `removed packages/client/src/commandLine/interpretCommandLine.property.test.ts` exit 1, 출력 없음
  - [x] 해석기 불변 검증: `git diff --name-only "$MB" -- packages/client/src/commandLine | grep -vE '\.test\.ts$'` exit 1, 출력 없음
  - [x] P-L(+40 이하, 새 파일 < 150)·P-F·P-T(G15만)·P-X 통과
- **Done**: b8b8be820b9803fbbdb99a094f6bb2c44ce38cc7
- **Commit**: `test(client): 입력란 property 허용 거부 문구를 모든 해석기 문구로 넓힌다`
  ```
  다글자 동사의 지역 거부 문구가 허용 집합에 없어 property 실패를
  놓치던 문제를 막는다. 은행·문·사용·가르쳐·교환·누구·정보 거부 표와
  줄임말·사용자정보·칭호 문구를 허용 집합에 더하고, 해석기의 거부
  문구 출처가 집합에서 빠지면 실패하는 가드 테스트를 둔다.

  Refs #401
  ```

### [ ] Story 8: 대화 주문 행동 기준 문서와 프로토콜 74 이력

- **Type**: config
- **Goal**: `docs/specs/monster-talk.md`에 `## 주문 행동` 절을 더하고 D3·범위 밖·알려진 차이를 구현과 맞추며, 전송 프로토콜 문서에 74 bump를, 마법 문서에 몬스터 시전 경로 한 줄을 반영한다(Goal 7, D6·D17).
- **Tasks**:
  - [ ] T8.1 — Add the PROTOCOL 74 bump rows to transport-protocol.md
    - 31행 값 74. 33행 `- 직전 bump(72 → 73 …)`의 맨 앞 단어만 `그 전`으로 바꾸고 그 위에 새 행: "- 직전 bump(73 → 74, 프로토콜 v74)는 #401 대화 주문 행동의 `talk:replied` action variant `cast`·`castRefused`·`castApology`와 `talk:observed` action variant `cast` 추가다(`protocol/talkEvents.ts`). 판별 union variant를 더하면 구버전이 거부해 올렸고, 번호는 병합 직전 develop(73) + 1이며 상세는 [`monster-talk.md`](monster-talk.md)가 소유한다."
    - 변경 이력 902행(`72→73`) 뒤 한 줄: "  - 73→74: #401 `talk:replied`·`talk:observed` action variant `cast`·`castRefused`·`castApology` 추가(`talkEvents.ts`)".
  - [ ] T8.2 — Add the spell action section and decisions to monster-talk.md and magic.md
    - `monster-talk.md`: `## 입력란 해석`(:175) 앞에 `## 주문 행동` 절 — 원본 case 3 표(§1.1.2), 몬스터 시전자 게이트 표 요약(§1.1.3), 실데이터 분류 집계(§1.1.4 두 열), 서버 흐름(`planTalkCast` → `executeTalkCast`, 갈래별 코어·반영기), 와이어 variant 표(§3.6), 송신 순서(생존·사망, Q8), 원본과의 알려진 차이(§3.10 — 권풍술 사과 면제 버그 재현 포함). 3행 머리말·51행 A3 행·196행 차이 행·208행 범위 밖 줄(→ "축지법·저주해소 대화 시전. 플레이어 시전도 미이식이다(후속 이슈)")·218행 D3 행(→ "자원에는 `cast`로 옮기고 #401에서 실행한다")을 교체. Decisions 표 끝에 D21~D30 행(스펙 D1·D3·D4·D5·D6·D7·D9·D10·D11·D12를 각 "(monster-talk-cast Dn)" 표기로). `## 테스트` 목록에 새 테스트 파일 행 추가, 242행 와이어·클라이언트 행에 `talkEvents.cast.test.ts`·`describeTalkCast.test.ts`를 더해 교체.
    - `magic.md`: `### 몬스터 시전 seam (crtSpell)`(:174) 절 끝에 "몬스터 시전 경로는 전투 AI `crtSpell`과 대화 주문 행동 `ws/handlers/talkCast.ts` 둘이다. 대화 경로는 같은 코어를 `toCaster(creature)`로 부르며 상세는 [`monster-talk.md`](monster-talk.md) §주문 행동이 소유한다." 한 줄 삽입.
    - `docs/glossary.md`는 바꾸지 않는다(사과·거부는 일반 낱말로 쓴다).
- **Completion Criteria**:
  - [ ] P-B 세 줄 검사가 모두 exit 0이고 값 일치 검사 네 줄이 각각 1을 출력한다
  - [ ] 변경 이력 보존 검증: `removed docs/specs/transport-protocol.md` 출력이 31행 값 줄과 33행 직전 행 두 줄뿐
  - [ ] 주문 절 검증: `grep -c '^## 주문 행동' docs/specs/monster-talk.md` 출력 1, `grep -c '응답 줄까지만 낸다(D3)' docs/specs/monster-talk.md` 출력 0·exit 1
  - [ ] 분류 집계 검증: `grep -cE '5.*4.*7.*2.*26.*2.*4.*4' docs/specs/monster-talk.md` 출력 1 이상
  - [ ] 마법 문서 검증: `grep -c 'talkCast' docs/specs/magic.md` 출력 1, `removed docs/specs/magic.md` exit 1, 출력 없음
  - [ ] P-A: `transport-protocol.md` 2, `monster-talk.md` ≤6, `magic.md` 0, 그 밖 삭제 0
  - [ ] P-V 다섯 명령 exit 0, knip 검증 통과
  - [ ] P-L(Story 8 행)·P-F(`docs/topics/monster-talk-cast/spec.md` 포함)·P-X 통과
- **Commit**: `docs(specs): 대화 주문 행동 절과 프로토콜 74 이력을 기준 문서에 더한다`
  ```
  대화 기준 문서에 주문 행동 절을 더해 원본 판정 표, 실데이터 분류,
  와이어 variant, 송신 순서, 알려진 차이를 적고 범위 밖·차이 표를
  구현과 맞춘다. 전송 프로토콜 문서에 이번 bump 행과 변경 이력을,
  마법 문서에 몬스터 시전 경로 한 줄을 더한다.

  Refs #401
  ```
