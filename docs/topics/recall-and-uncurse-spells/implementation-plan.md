# Implementation Plan: recall-and-uncurse-spells

## Overview

원본 주문 축지법(`teleport`)과 저주해소(`remove_curse`)를 지원 주문 표의 두 행으로 넣어 플레이어 시전, 물약·두루마리·막대, 몬스터 대화 시전에서 같은 코어로 실행한다. 와이어는 `supportEffectSchema`에 kind 둘(`uncurse`, `teleport{resisted}`)을 더하고 PROTOCOL을 1 올린다. 행을 넣기 전에 와이어와 조립을 먼저 깔고, 저주해소 → 축지법 → 대화 → 통합 테스트 → 기준 문서 순으로 나눠 각 Story가 혼자 커밋돼도 빌드와 전체 테스트가 통과하게 한다.

## Spec Reference

- 스펙: `docs/topics/recall-and-uncurse-spells/spec.md` (Issue #405)
- 결정 기록: `docs/topics/recall-and-uncurse-spells/spec-decisions.md`
- 이 계획의 줄 번호는 PROTOCOL 76 트리(`feature` 패거리 브랜치 HEAD 4de02987 무렵)에서 읽었다. "(MB 실측)"은 계획 작성 때 확인하지 못해 구현 시작 때 재는 값이다.
- 원본 문구는 스펙 §1.1의 인용을 따랐다. 계획 작성 때 원본 파일과 다시 대조하지 않았으므로 각 Story에서 문구를 옮길 때 원본 줄과 대조한다.

### 목표와 Story

| 목표 | Story |
|---|---|
| G1 축지법 | 2(목적지·이동), 4(행·실행), 6(통합) |
| G2 저주해소 | 3, 6(통합) |
| G3 아이템 7개 | 3(324), 4(143·145·165·504·602·603) |
| G4 대화 시전 | 5 |
| G5 표시 | 1(와이어·문구), 4(도착 방 화면) |
| G6 기준 문서 | 7 |

### 스펙과 달라진 점

| # | 스펙 | 계획 | 이유 |
|---|---|---|---|
| C1 | Story 1은 와이어와 클라이언트만 바꾼다 | 서버 `ws/applySupportEffect.ts`의 `nextVitals`에 두 kind 갈래를 함께 넣는다 | exhaustive switch라 union만 넓히면 서버 타입 검사가 깨진다 |
| C2 | 깨지는 테스트 표에 없음 | `packages/shared/src/protocol/events.magic.test.ts:434`의 `SupportEffect['kind']` 타입 정확 일치를 고친다(Story 1) | kind 4종으로 고정돼 있다 |
| C3 | 없음 | `talk/monsterCast.gates.test.ts` :115·:116(29종)과 :148·:149(비공격 22종)를 31·24로 고친다(Story 5) | `TALK_CAST_SPELLS` 전체를 도는 표다 |
| C4 | 없음 | `ws/talkDeps.test.ts` :59-84 키 목록에 `spellWorld`를 더한다(Story 2) | 키 정확 일치 |
| C5 | 없음 | `talkCast.property.test.ts:154`의 "`afterResponse`는 HP < 1일 때만 있다"를 고친다(Story 5) | 축지법 성공도 `afterResponse`를 싣는다(D14) |
| C6 | 실데이터 `nothing`을 0으로 | `talk/talkCast.realData.test.ts` :137·:152의 `nothing` 줄을 지운다(Story 5) | `countBy`는 없는 갈래의 키를 만들지 않아 `nothing: 0`이면 실패한다 |
| C7 | `TalkHandlerDeps`에 `spellWorld` 추가는 대화 Story | Story 2에서 조립하고 `TalkCastDeps`에는 Story 3에서 더한다 | `applySupportEffect`가 Story 3에서 `spellWorld`를 요구하고 대화 실행기도 그 함수를 부른다 |
| C8 | `executeTeleport.ts`는 커지면 뺀다 | 처음부터 빼고, 두 파일이 함께 쓰는 단계 함수를 `supportSpellSteps.ts`로 옮긴다 | `executeSupportSpell.ts`가 347줄이다. 서로 import하면 순환이라 `deps:check`가 막는다 |
| C9 | `liveWorldWiring.ts` 601줄, `describeEvent.ts` 757줄 | 604줄, 760줄 | 기준 트리 실측. 상한 800에는 여유가 있다 |
| C10 | `talk.cast.test.ts`는 :231만 | :48 `SPELLS` 상수와 :80 deps 픽스처도 고친다 | 축지법이 목록에 있고 deps를 손으로 만든다 |
| C11 | 통합 테스트와 문서가 한 Story | Story 6(tdd)과 Story 7(config)로 나눈다 | Story Type이 다르다 |

## Prerequisites

모든 Story에 적용한다. 명령은 토픽 worktree 루트의 zsh에서 실행한다. 로컬 기록은 `docs/_local/topics/recall-and-uncurse-spells/`(git-ignored)에 남긴다. 표 안 명령의 `\|`는 마크다운 이스케이프이고 실행할 때는 `|`다.

시작 조건: `family-guild-membership`(PR #410)이 develop에 병합돼 있고 토픽 브랜치가 그 뒤의 develop에서 갈라졌다. 아니면 시작하지 않고 보고한다.

### P-0 기준점과 도우미

셸 상태는 명령 사이에 남지 않으므로 검사 명령마다 앞에 붙인다.

```bash
git fetch origin
MB=$(git merge-base origin/develop HEAD)
added()   { git diff -U0 "$MB" -- "$@" | grep -E '^\+[^+]' ; }
removed() { git diff -U0 "$MB" -- "$@" | grep -E '^-[^-]' ; }
V=packages/shared/src/protocol/version.ts
BASE=$(git show "$MB:$V" | sed -n 's/^export const PROTOCOL_VERSION = //p')
NEXT=$((BASE + 1))   # develop이 76이면 77
```

### P-L 줄 수 상한

기존 파일은 800줄을 넘기지 않고 새 파일은 400줄 미만이다. 이미 800줄을 넘은 테스트 파일에는 줄을 더하지 않는다. 각 Story 커밋 전 바꾼 파일마다 `wc -l <path>`로 확인한다.

| 파일 | 기준 | 예상 증가 | Story |
|---|---|---|---|
| `packages/shared/src/protocol/magicEvents.ts` | 340 | +20 | 1 |
| `packages/shared/src/protocol/version.ts` | 123 | +4 | 1 |
| `packages/client/src/components/describeEvent.ts` | 760 | +15 이하 | 1 |
| `packages/client/src/components/describeEvent.test.ts` | 935 | 0 | 고치지 않는다. 새 케이스는 새 테스트 파일에 둔다 |
| `packages/client/src/components/itemUseMessages.ts` | 219 | +8 | 1 |
| `packages/server/src/ws/liveWorldWiring.ts` | 604 | +10 | 2 |
| `packages/server/src/magic/supportSpells.ts` | 325 | +55 | 3·4 |
| `packages/server/src/ws/handlers/executeSupportSpell.ts` | 347 | 줄어든다 | 4 |
| `packages/server/src/ws/handlers/talkCast.ts` | 349 | +50 이하 | 3·5 |
| `packages/server/src/ws/debuffCastGates.test.ts` | 720 | ±0 | 4 |

### P-F 동결

각 Story 커밋 전 아래 명령이 exit 0이고 출력이 없다.

```bash
git diff --exit-code "$MB" -- \
  packages/server/src/ws/handlers/talk.ts packages/server/src/talk/talkActions.ts \
  packages/server/src/world/tryMove.ts packages/server/src/world/recall.ts \
  packages/server/src/ws/handlers/recall.ts packages/server/src/ws/castGates.ts \
  packages/server/src/ws/handlers/itemUseCommon.ts packages/server/src/ws/handlers/itemUseExecute.ts \
  packages/server/src/magic/instantEffects.ts packages/server/src/magic/instantEffects.test.ts \
  packages/shared/src/protocol/events.ts packages/shared/src/protocol/commands.ts \
  packages/shared/src/schema packages/port data/world \
  docs/topics/recall-and-uncurse-spells/spec.md
```

스펙 §3.1이 허용한 "낡은 주석"이 `castGates.ts`·`itemUseCommon.ts`에 있으면 고치지 말고 최종 보고에 적는다.

### P-G 공유 파일 자리 (병행 `quest-completion-rewards`, #396)

겹치는 파일은 줄을 더하기만 한다. 상대 토픽이 쓰는 자리는 건드리지 않는다.

| 파일 | 이 토픽의 자리 | Story |
|---|---|---|
| `packages/server/src/ws/talkDeps.ts` | `Pick` 끝 `\| 'currentHour'`(:35) 바로 뒤 1줄, 조립의 `currentHour`(:73) 바로 뒤 1줄 | 2 |
| `packages/server/src/ws/talkDeps.test.ts` | `deps.currentHour` 단언(:47) 뒤 1줄, 키 목록 `'currentHour'`(:78) 뒤 1줄 | 2 |
| `packages/server/src/ws/handlers/talk.testutil.ts` | `currentHour: base.deps.currentHour,`(:148) 뒤 1줄 | 2 |
| `packages/server/src/ws/liveWorldWiring.ts` | `assembleCombatCommands` 호출 앞과 인자(:480-489) | 2 |
| `version.ts`·`version.test.ts`·`index.test.ts`·`transport-protocol.md` | P-B | 1·7 |
| `docs/specs/monster-talk.md`·`items-equipment.md` | 주문 행과 주문 절만. 물건 주기·임무(#396) 문장은 그대로 둔다 | 7 |

### P-T 기존 테스트 허용 목록

아래에 없는 기존 테스트 파일은 고치지 않는다. 첫 Story 전에 다음 명령을 MB에서 다시 돌려 결과를 로컬 기록에 남기고, 표에 없는 적중이 이 토픽 때문에 깨지면 P-X로 간다.

```bash
grep -rnE 'STELEP|SREMOV|축지법|저주해소' packages --include='*.test.ts' --include='*.testutil.ts' --include='*.test.tsx'
grep -rnE 'SUPPORT_SPELLS|TALK_CAST_SPELLS|UNPORTED_ITEM_SPELLS' packages/server/src --include='*.test.ts'
grep -rnE "toHaveLength\((7|8|22|23|29|43|48)\)" packages/server/src/magic packages/server/src/items packages/server/src/talk packages/server/src/ws --include='*.test.ts'
grep -rnE "SupportEffect\['kind'\]" packages --include='*.ts'
grep -rnE "toBe\(${BASE}\)" packages/shared/src/protocol --include='*.test.ts'
```

**정확 일치 가드**

| # | 파일:줄 | 현재 | Story별 값 |
|---|---|---|---|
| T1 | `shared` `version.test.ts` :5·:6, `index.test.ts` :97 | BASE | 1: NEXT(이름 1줄 + 단언 1줄, 단언 1줄) |
| T2 | `shared` `events.magic.test.ts` :433-436 | 효과 4종 | 1: 6종(이름과 타입). 새 케이스도 이 파일(444줄)에 더한다 |
| T3 | `ws/castWiring.test.ts` :10·:18·:22 | `attackDeps` 키 + `wallClockSec` | 2: `spellWorld` 추가 |
| T4 | `ws/talkDeps.test.ts` :47·:78 | 키 22개 | 2: 23개 |
| T5 | `magic/supportSpells.test.ts` fixture `ALL_SPELL_NOS` :11-20, 이름 :32·:281, `toHaveLength(7)` :283, 주석 :7·:339 | 키 8, `noTarget` 7. fixture 8행 | 3: 9·8, fixture 9행 → 4: 10·9, fixture 10행 |
| T6 | `magic/spellFamily.test.ts` :33·:41·:45 | 축지법 미분류, 48 | 3: 49 → 4: 50, 미분류 대표는 귀환(`SRECAL`) |
| T7 | `items/itemSpell.test.ts` fixture `UNPORTED` :15-24, 이름 :33·:38·:68, `(8)` :71, `(48)` :72 | fixture 8행, 8, 48 | 3: 7행·7·49(:21 삭제) → 4: 6행·6·50(:16 삭제) |
| T8 | `items/itemSpell.realData.test.ts` :31·:33·:56·:57 | 미이식 23, 지원 43 | 3: 22·44 → 4: 16·50 |
| T9 | `talk/monsterCast.test.ts` fixture `ORACLE_ROWS` :125-134, 이름 :280, 이름 목록 :282-288, `(29)` :289 | 두 주문 `unported`, 29 | 5: 두 행을 execute로, 귀환 `unported` 1행 추가, 목록 2개 추가, 31 |
| T10 | `talk/monsterCast.gates.test.ts` :115·:116·:148·:149 | 29, 22 | 5: 31, 24 |
| T11 | `talk/talkCast.realData.test.ts` :118-119·:133·:137·:148·:152·:160·:163 | 지원 2(배치 1), `nothing` 4(배치 2) | 5: 필터 삭제, 지원 6(배치 3), `nothing` 두 줄 삭제, 지원 목록에 두 주문, :163 행 삭제 |

경로에 패키지가 없으면 `packages/server/src/`다.

**대표 주문 교체** (단언의 뜻은 그대로 두고 주문만 귀환으로 바꾼다)

| 파일:줄 | Story |
|---|---|
| `ws/castGates.test.ts` :162·:169·:171·:180·:359 | 4 |
| `ws/debuffCastGates.test.ts` :616·:617 | 4 |
| `ws/handlers/cast.gates.test.ts` :317·:319, `ws/handlers/cast.test.ts` :479 | 4 |
| `ws/handlers/itemUseCommon.test.ts` :61, `itemUseDrink.test.ts` :107, `itemUseRead.test.ts` :110, `itemUseZap.test.ts` :106·:113 | 4 |
| `magic/castSupport.test.ts` :318 | 4 (표만 바꾸면 깨지지 않을 가능성이 높다. 스펙대로 바꾸고 예외 문구 `/회복 결과/`가 그대로인지 본다.) |
| `ws/handlers/talkCast.buffDebuff.test.ts` :185, `talkCast.property.test.ts` :27, `talk.cast.test.ts` :48·:231 | 5 |

**deps 픽스처** (`spellWorld` 한 줄, 필요하면 import 한 줄)

| 파일 | Story |
|---|---|
| `ws/handlers/cast.testutil.ts` :39, `castBuff.test.ts` :115, `cast.pvp.test.ts` :96, `executeSupportSpell.test.ts` :159, `itemUse.testutil.ts` :147, `talk.testutil.ts` :121, `talk.cast.test.ts` :80 | 2 |
| `ws/applySupportEffect.test.ts` 설정 함수(MB 실측), `ws/handlers/talkCast.testutil.ts` :106 | 3 |
| `ws/chatChannelDeps.test.ts` :11, `ws/mailDeps.test.ts` :11 | 2, 타입 검사가 누락을 알릴 때만 |

**이름만 낡는 테스트**: `ws/supportItemPreGates.test.ts` :93의 "나머지 7종"을 3에서 "나머지"로 고친다(숫자를 없앤다).

**고치지 않고 통과해야 하는 테스트**: `ws/buffCastGates.test.ts`(미연결 주문을 카탈로그에서 찾는다), `ws/checkItemPreGates.test.ts`, `magic/buffSpells.test.ts`·`debuffSpells.test.ts`(표가 겹치지 않음), `magic/castBuff.test.ts`, `magic/instantEffects.test.ts`, `ws/fullHealDaily.regression.test.ts`, 귀환 테스트 전부.

### P-X 계획 밖 변경

P-T 밖의 기존 테스트가 깨지거나 동결 파일·줄 상한을 넘어야 하면 커밋하지 않고 멈춘 뒤 파일·줄·원인을 보고한다. 테스트를 고쳐 맞추지 않는다.

### P-V 검증 명령

각 Story 커밋 전 다섯 명령이 모두 exit 0이다.

```bash
pnpm build
pnpm type-check
pnpm lint
pnpm test
pnpm deps:check
```

- 개별 테스트는 `pnpm build` 뒤 `pnpm --filter <shared|client|server> exec vitest run <파일…>`로 돌린다. 기대는 exit 0, 실패 0이다. 경로는 패키지 기준(`src/…`)이다.
- `pnpm knip`은 종료 코드로 판정하지 않는다. Story 2의 새 export는 Story 4까지 미사용으로 잡힐 수 있다. Story 5부터 `pnpm knip | grep -E 'world/teleport|relocateByTeleport|items/uncurse|executeTeleport|supportSpellSteps|teleportMessages'`는 출력 0줄·exit 1이다.
- 각 Story는 새 테스트를 먼저 쓰고 의도한 단언에서 실패하는 것을 본 뒤 구현한다. Story 6만 예외다(그 Story에 적음).

### P-B PROTOCOL 번호와 재번호

번호는 병합 시점의 develop + 1이다. #396이 먼저 병합되면 이 토픽이 develop을 병합한 뒤 다시 매긴다. 고칠 곳은 넷뿐이다.

- `version.ts`: 값과 이 토픽 단락의 번호. 다른 토픽 단락은 모두 남긴다.
- `version.test.ts`: 이름·단언 2줄. `index.test.ts`: 단언 1줄.
- `docs/specs/transport-protocol.md`: `PROTOCOL_VERSION =` 값(:31). 상단 목록(:33)은 기존 "직전 bump" 행의 **맨 앞 단어만** "그 전 bump"로 바꾸고 새 "직전 bump" 행을 그 위에 둔다. 아래 변경 이력(:908 뒤)은 기존 줄을 모두 남기고 새 줄을 끝에 더한다.

값 검사(Story 1부터, 재번호 뒤에도 같다. 모두 exit 0):

```bash
grep -qE "^export const PROTOCOL_VERSION = ${NEXT}$" packages/shared/src/protocol/version.ts
grep -qE "toBe\(${NEXT}\)" packages/shared/src/protocol/version.test.ts
grep -qE "toBe\(${NEXT}\)" packages/shared/src/protocol/index.test.ts
```

문서 검사(Story 7부터, 모두 exit 0):

```bash
F=docs/specs/transport-protocol.md
grep -qF "PROTOCOL_VERSION = ${NEXT}" "$F"
[ "$(grep -cE '^- (직전|그 전) bump' "$F")" -eq "$(( $(git show "$MB:$F" | grep -cE '^- (직전|그 전) bump') + 1 ))" ]
[ "$(grep -cE '^- 직전 bump' "$F")" -eq 1 ]
[ "$(grep -E '^- (직전|그 전) bump' "$F" | sed -n 2p)" = "$(git show "$MB:$F" | grep -E '^- 직전 bump' | sed 's/^- 직전 bump/- 그 전 bump/')" ]
```

develop 병합은 Story 경계에서 작업 트리가 깨끗할 때만 `git merge --no-commit origin/develop`으로 한다. 충돌은 양쪽 줄을 모두 남긴다. 병합 뒤 P-0 값과 P-L 기준을 다시 재고 P-V를 돌린 다음 병합 커밋을 만든다.

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. 메시지는 단일 따옴표 HEREDOC으로 넘긴다(`git commit -F - <<'COMMIT_MSG'`). 커밋 전 `git diff --cached --name-only`에 이 Story의 파일과 추적 토픽 폴더의 진행 표시만 있는지 본다. 커밋에는 `Refs #405`만 쓰고 `Closes`는 PR 본문에만 쓴다.

## Story List

### [x] Story 1: 와이어 효과 두 종류와 프로토콜 번호, 클라이언트 문구

- **Type**: tdd
- **Goal**: `uncurse`와 `teleport{resisted}`를 와이어 효과에 더하고 PROTOCOL을 올리며, 클라이언트가 두 효과와 저항을 표시한다(G5, 스펙 §3.6). 서버가 보내는 값은 아직 없다.
- **Tasks**:
  - [x] T1.1 — Write failing wire tests for the two new support effect kinds
    - `events.magic.test.ts`(T2). 통과: `uncurse`·`teleport{resisted:false}` × self·player, `teleport{resisted:true}` × player, `magic:received`에 세 효과.
    - 거부: 두 kind × room, `resisted:true` × self, `resisted` 누락, `uncurse`에 남는 필드.
    - 기존 `EFFECTS` 표는 room과 곱하므로 새 kind를 넣지 않고 별도 표로 쓴다. `talk:replied`의 support 결과가 두 kind를 받는 케이스도 둔다.
  - [x] T1.2 — Add uncurse and teleport kinds and the restored refine to magicEvents.ts
    - `supportEffectSchema`(:62-71)의 `cure` 뒤에 strict 객체 둘. restored(:179-189)에 기존 refine을 두고 하나를 더한다.
  - [x] T1.3 — Bump PROTOCOL_VERSION and its two test assertions
    - `version.ts` 마지막 단락 뒤(`*/` 앞)에 빈 주석 줄과 `NEXT — recall-and-uncurse-spells: …` 단락. 병합 시점 develop + 1 규칙을 적는다. T1 가드 세 줄.
  - [x] T1.4 — Keep vitals unchanged for the new kinds in applySupportEffect.ts
    - `nextVitals`의 `case 'cure'`(:48)에 두 kind를 같은 갈래로 더한다(C1). 다른 반영은 넣지 않는다.
  - [x] T1.5 — Write failing client tests for effect, resist and potion messages
    - 새 `teleportMessages.test.ts`: 스펙 §3.6 표 전부. 저항한 `magic:cast`에 "주문을 … 걸었습니다" 앞부분이 없음, `magic:received` 저항의 시전자 이름과 `actor: null`(`누군가가`), 대화의 저항 줄, 저주해소 물약 `notice: 'item'` 문구, 저항한 두루마리(`delivery: 'scroll'`)도 저항 문구.
  - [x] T1.6 — Add teleportMessages.ts and wire it into the three describers
    - 새 `teleportMessages.ts`: 이미 조사까지 붙은 주어나 이름을 받는 순수 함수 둘. `describeEvent.ts`를 import하지 않는다(순환 방지).
    - `describeEvent.ts`: restored(:523)와 `describeMagicReceived`(:665)의 첫머리에서 저항을 가른다. `describeSupportEffect`(:691)에 갈래 둘.
    - `itemUseMessages.ts` `supportItemText`(:73-87): `uncurse`는 R4 물약 문구, `teleport`는 `undefined`(기본 문구를 쓴다).
    - `describeTalkCast.ts` :23-24: 저항이면 `{몬스터}이(가) 공간이동술을 …` 한 줄만 낸다.
- **Completion Criteria**:
  - [x] `pnpm --filter shared exec vitest run src/protocol/events.magic.test.ts src/protocol/version.test.ts src/protocol/index.test.ts` → exit 0, 실패 0
  - [x] `pnpm --filter client exec vitest run src/components/teleportMessages.test.ts src/components/describeEvent.test.ts src/components/describeEvent.itemUse.test.ts src/components/describeTalkCast.test.ts` → exit 0, 실패 0
  - [x] P-B 값 검사 세 줄이 모두 exit 0
  - [x] `removed packages/shared/src/protocol/version.ts | wc -l` → 1 (값 줄만 바뀌고 이력 단락은 보존)
  - [x] `git diff --exit-code "$MB" -- packages/client/src/components/describeEvent.test.ts` → exit 0, 출력 없음
  - [x] `wc -l < packages/client/src/components/describeEvent.ts` → 800 이하
  - [x] P-F 동결 명령 exit 0, P-V 다섯 명령 exit 0
- **Done**: 507386d0032a59034f46b766119728303186e807
- **Commit**: `feat(shared): 저주 해제와 공간이동 효과를 프로토콜에 더한다`

  ```
  지원 주문 효과에 uncurse와 teleport를 더하고 PROTOCOL_VERSION을 올린다.
  공간이동은 저항 여부를 싣고, 저항은 다른 사람을 대상으로 할 때만 받는다.
  클라이언트는 두 효과와 저항 문구를 표시한다.

  Refs #405
  ```

### [x] Story 2: 목적지 추첨과 이동, `spellWorld` 조립

- **Type**: tdd
- **Goal**: 원본 목적지 규칙과 저항 판정을 순수 함수로 두고, 귀환과 같은 재배치 함수와 시전 의존 묶음 `spellWorld`를 조립한다(G1 기반, 스펙 §3.3·§3.5, D3~D6·D12). 아직 부르는 주문은 없다.
- **Tasks**:
  - [x] T2.1 — Write failing unit, property and real-data tests for world/teleport.ts
    - `teleport.test.ts`: 번호 0·1·8999·9000, 레벨 = `lolevel`·= `hilevel`·각각 한 칸 밖, `hilevel` 0, RNOTEL, 빈 후보, 굴림 1과 n. 저항은 단계 차 4·5, 시전자 레벨 127·128, 보마진 없음.
    - `teleport.property.test.ts`: 임의 월드에서 뽑힌 방은 늘 네 조건을 만족한다. 굴림 1~n이 후보 전체를 한 번씩 덮는다. 입력은 그대로다.
    - `teleport.realData.test.ts`: 후보 수 레벨 1·20 → 1545, 25 → 1544, 50 → 1546. RONFML·RONMAR·RONEPL 방이 후보에 없다.
  - [x] T2.2 — Add RNOTEL to roomFlags.ts and implement world/teleport.ts
    - `RNOTEL = 12`는 `RPOSTO`(:41)와 `RHEALR`(:44) 사이. 함수 셋은 스펙 §3.3의 이름과 인자를 따른다. 저항 식은 스펙 T9.
  - [x] T2.3 — Write failing tests for relocateByTeleport
    - `relocateByTeleport.test.ts`: 점유 이동, `currentRoom` 새 문서 등록(이전 문서 객체는 그대로), 저장 표시 1회, 도착 방 `world:room` 반환. 재배치 훅이 라이브 엔트리를 바꾸면 바뀐 엔트리 위에 쓴다. 재조회 실패면 저장 표시 없이 `undefined`. 목적지 = 출발 방도 같은 순서다.
  - [x] T2.4 — Implement ws/relocateByTeleport.ts following the recall handler
    - `handlers/recall.ts` :103-123의 재배치·재조회·등록·저장 표시·방 화면 순서. 귀환 관찰 이벤트는 보내지 않는다(D12). `world:room`을 반환하고 송신은 호출자가 한다.
  - [x] T2.5 — Write failing wiring tests for spellWorld identity
    - `castWiring.test.ts`(T3): 키 목록, `spellWorld.markObjectDirty`가 `wiring.itemDeps.markObjectDirty`와 같은 참조, `spellWorld.relocate`가 이동 묶음의 `tryMoveDeps`와 같은 참조, `spellWorld.rooms()`가 월드 그래프의 방 전부를 부를 때마다 돌려준다. 아이템 사용 묶음의 `relocate`·`markObjectDirty`와도 같은 참조다.
    - `talkDeps.test.ts`(T4).
  - [x] T2.6 — Assemble spellWorld through cast, item and talk deps
    - `combatHandlerDeps.ts` `CastHandlerDeps`(:101-107)에 `spellWorld: { relocate: RelocateDeps; rooms: () => Iterable<RoomNode>; markObjectDirty: MarkObjectDirty }`.
    - `castWiring.ts`: `createCastDeps(attackDeps, spellWorld, wallClockSec = systemWallClockSec)`. `combatCommandDeps.ts` `CombatParts`에 한 필드. `liveWorldWiring.ts`는 `itemDeps`(:439) 뒤, `assembleCombatCommands`(:480) 앞에서 `tryMoveDeps`·`() => bundle.worldGraph.values()`·`itemDeps.markObjectDirty`로 만든다.
    - `talkDeps.ts`는 P-G 자리에 두 줄.
  - [x] T2.7 — Add a spellWorld test helper and fill the hand-built deps fixtures
    - 새 `ws/handlers/spellWorld.testutil.ts`: 방 목록을 받아 `vi.fn` seam을 가진 `spellWorld`를 만든다. P-T 픽스처 표의 Story 2 행에 넣는다.
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/world/teleport.test.ts src/world/teleport.property.test.ts src/world/teleport.realData.test.ts src/ws/relocateByTeleport.test.ts src/ws/castWiring.test.ts src/ws/talkDeps.test.ts` → exit 0, 실패 0
  - [x] `grep -cE '^export const RNOTEL = 12$' packages/server/src/world/roomFlags.ts` → 1
  - [x] `removed packages/server/src/ws/talkDeps.ts packages/server/src/ws/talkDeps.test.ts packages/server/src/ws/handlers/talk.testutil.ts` → 출력 0줄·exit 1 (공유 파일은 추가만)
  - [x] `grep -nE 'recallObserved|Math\.random' packages/server/src/ws/relocateByTeleport.ts packages/server/src/world/teleport.ts` → 출력 0줄·exit 1
  - [x] P-F 동결 명령 exit 0, P-V 다섯 명령 exit 0
- **Done**: 012b438abcc9e449f4143cc28e132035103210f6
- **Commit**: `feat(server): 공간이동 목적지 규칙과 이동 처리를 더한다`

  ```
  순간이동 금지 방과 시전자 레벨로 거른 후보에서 목적지를 한 번 뽑는다.
  이동은 귀환과 같은 재배치 경로를 쓰고, 시전 의존 묶음이 이동·방 목록·
  물건 저장 표시를 기존 인스턴스 그대로 받는다.

  Refs #405
  ```

### [x] Story 3: 저주해소 시전과 아이템

- **Type**: tdd
- **Goal**: 저주해소를 자신과 같은 방 플레이어에게 시전하고 두루마리(324)로도 쓴다. 대상의 착용품 저주와 공포가 풀리고 저장된다(G2, G3 일부, 스펙 §3.2·§3.4, D8).
- **Tasks**:
  - [x] T3.1 — Write failing unit and property tests for items/uncurse.ts
    - `uncurse.test.ts`: 착용한 저주품만 새 문서가 된다. 미착용·컨테이너 안·저주 없는 물건은 같은 참조다. 바뀐 문서 목록이 정확하고, 바뀐 것이 없으면 목록이 비고 소지품도 같은 참조다.
    - `uncurse.property.test.ts`: OCURSE(22) 밖의 비트와 다른 필드는 그대로다.
  - [x] T3.2 — Implement items/uncurse.ts as a pure function
    - `OCURSE`는 `world/hexFlags.ts:228`의 상수를 쓴다.
  - [x] T3.3 — Update the support table guards and add failing SREMOV row tests
    - P-T T5~T8의 Story 3 값. 행별 값 테스트는 스펙 §3.2 표와 R1·R2·R5 문구를 리터럴로 고정한다. `supportItemPreGates.test.ts` :93 이름.
  - [x] T3.4 — Add the SREMOV row and return the uncurse effect from castSupport
    - `supportSpells.ts`: `SupportEffectKind`에 `uncurse`, ROWS 끝에 한 행. 통지는 기존 `CURE_NOTICE`(두루마리·막대 `cast`, 물약 `item`). 머리 주석의 종 수를 고친다.
    - `castSupport.ts` `cure` 조기 반환(:92-94) 옆에 한 갈래.
    - `itemSpell.ts`: `UNPORTED_ITEM_SPELLS`에서 `SREMOV`를 빼고 주석의 수를 고친다. 행과 같은 커밋이어야 `itemSpell.test.ts:44` 가드가 통과한다.
  - [x] T3.5 — Write failing reflection tests for uncurse in applySupportEffect
    - 새 `applySupportEffect.uncurse.test.ts`: 공포가 사라짐, 바뀐 물건마다 `markObjectDirty` 1회, 바뀐 것이 없으면 0회, 문서와 소지품을 한 번의 `register`로 씀, 등록 전투상태의 HP·MP가 문서 값으로 되돌아가지 않음, 전투상태의 무기 플래그에서 저주가 빠짐, 대상 = 시전자면 캐릭터 저장 표시를 하지 않음.
  - [x] T3.6 — Reflect uncurse in applySupportEffect and extend the deps picks
    - `ApplySupportEffectDeps`·`ExecuteSupportSpellDeps`·`TalkCastDeps`의 `Pick`에 `spellWorld`(C7). `clearFear`(`combat/statusEffects.ts:143`)를 쓴다. P-T 픽스처 표의 Story 3 행.
  - [x] T3.7 — Add cast, scroll and unequip scenario tests
    - 새 `castUncurse.test.ts`: 자기·타인 시전의 이벤트와 도력 18, 도력 17과 미습득 거부, 저주해소비전 성공 소비, 물약 `notice: 'item'`이고 관찰 통지 없음, 시전 전에 거부되던 벗기가 뒤에 된다. 막대는 `cast` 통지.
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/items/uncurse.test.ts src/items/uncurse.property.test.ts src/ws/applySupportEffect.uncurse.test.ts src/ws/applySupportEffect.test.ts src/ws/handlers/castUncurse.test.ts` → exit 0, 실패 0
  - [x] `pnpm --filter server exec vitest run src/magic/supportSpells.test.ts src/magic/spellFamily.test.ts src/items/itemSpell.test.ts src/items/itemSpell.realData.test.ts` → exit 0, 실패 0
  - [x] `grep -nF 'SPELL_NO.SREMOV' packages/server/src/items/itemSpell.ts` → 출력 0줄·exit 1
  - [x] `grep -cF 'SPELL_NO.STELEP' packages/server/src/items/itemSpell.ts` → 1 (축지법은 아직 미이식)
  - [x] P-F 동결 명령 exit 0, P-V 다섯 명령 exit 0
- **Done**: d6b0a84a3ead31d7c8b90084c3ed973884bb9053
- **Commit**: `feat(server): 저주해소 주문을 시전과 아이템에서 쓴다`

  ```
  착용한 물건의 저주와 공포를 풀고 바뀐 물건만 저장한다.
  저주해소비전 두루마리도 같은 경로로 동작한다.

  Refs #405
  ```

### [x] Story 4: 축지법 시전과 아이템

- **Type**: tdd
- **Goal**: 축지법을 자신과 같은 방 플레이어에게 시전하고 아이템 여섯(143·145·165·504·602·603)으로도 쓴다. 저항, 도착 방 화면, 물약 통지 방까지 맞춘다(G1, G3, G5, 스펙 §3.4·§3.7, D7·D9·D13·D15).
- **Tasks**:
  - [x] T4.1 — Move shared execution steps into supportSpellSteps.ts without behavior change
    - `executeSupportSpell.ts`의 deps·입력·결과 타입, `writeCasterVitals`(일일 카운터 함수 둘 포함), `finishCaster`, `notifySupport`를 새 `ws/handlers/supportSpellSteps.ts`로 옮긴다. 외부에서 import하던 타입은 `executeSupportSpell.ts`가 다시 내보낸다. `executeSupportSpell.test.ts`가 수정 없이 통과한 뒤 다음으로 간다.
  - [x] T4.2 — Update the table guards and swap unwired representatives to SRECAL
    - P-T T5~T8의 Story 4 값, 대표 주문 교체 표의 Story 4 행. 축지법 행별 값 테스트는 스펙 §3.2와 T1·T2·T8 문구를 리터럴로 고정한다.
  - [x] T4.3 — Write failing executeTeleport tests for order, resist and failure
    - 새 `executeTeleport.test.ts`. 케이스는 앞 게이트를 모두 통과하는 입력으로 만든다.
    - 성공(타인): `magic:received` → `magic:observed` → 재배치 → 대상 `world:room` 순서, 응답 `[magic:cast, character:stats]`. 성공(자기): 응답 끝에 `world:room`.
    - 저항: 도력 20 차감, 시전자·대상만 통지, 관찰 통지·이동 없음, `succeeded: false`, 대기시간 없음.
    - `spell_fail`: 도력만 줄고 이동 없음. 후보 없음: 도력 그대로 `error{internal}`. 목적지 레벨은 대상이 아니라 시전자로 거른다. 전투 중이던 사람의 HP·MP가 이동 뒤에도 그대로다.
  - [x] T4.4 — Add the STELEP row, the effect kind and the executeTeleport branch
    - `supportSpells.ts` 한 행(통지는 self·other 모두 `cast`), `castSupport.ts`는 `{ kind: 'teleport', resisted: false }`를 돌려준다. `executeSupportSpell`은 효과가 `teleport`면 첫머리에서 `executeTeleport`로 넘긴다.
    - 실행 순서는 스펙 §3.4. 대상 라이브 엔트리가 없으면 도력을 쓰기 전에 `error{internal}`이다. 저항 플래그는 대상의 현재 문서에서 합성한다.
    - `itemSpell.ts`에서 `STELEP`을 뺀다.
  - [x] T4.5 — Write failing item tests for consumption and the potion notice room
    - 새 `itemUseTeleport.test.ts`: 축지혼서와 힘의 지팡이 성공 소비, 저항한 두루마리는 남음, 막대 타인 시전, 축지법 물약의 "먹었습니다" 관찰 통지가 도착 방으로만 감, 소비 뒤에도 `currentRoom`이 도착 방, 회복 물약은 지금처럼 같은 방.
  - [x] T4.6 — Send the potion notice to the room resolved after the effect
    - `itemUseDrink.ts` `finishDrink` 호출(:172-175)이 넘기는 방을 `deps.resolveRoom(캐릭터 id)`로 다시 읽는다. 못 찾으면 원래 방을 쓴다. 특수 물약 경로(:98-111)는 그대로 둔다.
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/ws/handlers/executeTeleport.test.ts src/ws/handlers/executeSupportSpell.test.ts src/ws/handlers/itemUseTeleport.test.ts src/ws/handlers/itemUseDrink.test.ts src/ws/handlers/itemUseRead.test.ts src/ws/handlers/itemUseZap.test.ts src/ws/handlers/itemUseCommon.test.ts` → exit 0, 실패 0
  - [x] `pnpm --filter server exec vitest run src/magic src/items/itemSpell.test.ts src/items/itemSpell.realData.test.ts src/ws/castGates.test.ts src/ws/debuffCastGates.test.ts src/ws/buffCastGates.test.ts src/ws/handlers/cast.gates.test.ts src/ws/handlers/cast.test.ts` → exit 0, 실패 0
  - [x] T4.1 직후 `pnpm --filter server exec vitest run src/ws/handlers/executeSupportSpell.test.ts src/ws/handlers/castSupport.test.ts` → exit 0이고, 그 시점에 두 테스트 파일이 직전 커밋과 같다(`git diff --exit-code HEAD -- <두 파일>` exit 0)
  - [x] `grep -nE 'SPELL_NO\.(STELEP|SREMOV)' packages/server/src/items/itemSpell.ts` → 출력 0줄·exit 1
  - [x] `wc -l < packages/server/src/ws/handlers/executeTeleport.ts`와 `supportSpellSteps.ts` → 각각 400 미만
  - [x] P-F 동결 명령 exit 0, P-V 다섯 명령 exit 0 (`deps:check`가 두 실행기 사이의 순환이 없음을 확인)
- **Done**: eb2669128d482a0614265ec7efcae51651f4d17b
- **Commit**: `feat(server): 축지법 주문을 시전과 아이템에서 쓴다`

  ```
  자신이나 같은 방 사람을 시전자 레벨에 맞는 방으로 옮긴다.
  보마진 저항은 시전자와 대상에게만 알리고 도력만 쓴다.
  물약의 관찰 통지는 효과가 끝난 뒤의 방으로 보낸다.

  Refs #405
  ```

### [x] Story 5: 몬스터 대화의 두 주문

- **Type**: tdd
- **Goal**: 대화 시전 31종을 모두 실행한다. 축지법은 응답 줄을 보낸 뒤 옮긴다(G4, 스펙 §3.7, D14·D16). `talk.ts`는 고치지 않는다.
- **Tasks**:
  - [x] T5.1 — Update the talk spell guards and inert representatives
    - P-T T9~T11과 대표 주문 교체 표의 Story 5 행. 적대 플레이어에게 두 주문이 `castRefused`이고 도력이 그대로인 케이스를 더한다.
    - `talkCast.property.test.ts` :154는 "`afterResponse`는 HP < 1이거나 저항하지 않은 축지법일 때만 있다"로 바꾼다(C5).
  - [x] T5.2 — Write failing talk cast tests for both spells
    - 새 `talkCast.teleport.test.ts`: 성공이면 본인·관찰자 행동과 `afterResponse`가 있고 부르기 전에는 이동하지 않는다. 부르면 이동하고 `sendToCharacter`로 `world:room`을 보낸다. 저항이면 본인 행동만 `resisted: true`, 도력 20 차감, 사과 없음, 이동 없음. 후보가 없으면 도력 그대로 `error{internal}`만 있고 사과가 없다. 시전자 레벨은 몬스터 레벨이다.
    - 저주해소는 대화한 플레이어의 저주와 공포를 푼다. 침묵·실명이어도 걸린다.
    - 같은 파일에 `createTalkHandler`를 통한 순서 케이스: 관찰자 `talk:observed` → 본인 `talk:replied` → 이동 → `world:room`.
  - [x] T5.3 — Add both spells to TALK_CAST_SPELLS and the teleport run in talkCast.ts
    - `monsterCast.ts` 집합의 지원 묶음(:32-37)에 두 줄. `unported` 갈래는 남긴다(D16).
    - `runSupport`가 효과로 갈래를 나눈다. 후보 검사는 `runBranch` 앞에서 끝내고 바로 돌아간다. 도력이 그대로라 사과 판정(`shouldApologize`)까지 가면 사과가 나가기 때문이다.
    - 파일이 400줄에 가까우면 축지법 갈래를 새 `talkCastTeleport.ts`로 뺀다.
  - [x] T5.4 — Verify talk.ts and the special death path stay unchanged
    - 사망 처리의 `afterResponse` 케이스와 동결 명령으로 확인한다.
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/talk src/ws/handlers/talkCast.teleport.test.ts src/ws/handlers/talkCast.buffDebuff.test.ts src/ws/handlers/talkCast.property.test.ts src/ws/handlers/talk.cast.test.ts` → exit 0, 실패 0
  - [x] `grep -cE 'SPELL_NO\.(STELEP|SREMOV)' packages/server/src/talk/monsterCast.ts` → 2
  - [x] `git diff --exit-code "$MB" -- packages/server/src/ws/handlers/talk.ts` → exit 0, 출력 없음 (`talk.ts` 불변)
  - [x] 기존 사망 처리 `afterResponse` 케이스를 포함한 `talk.cast.test.ts`가 통과 (사망 경로 불변)
  - [x] P-V의 knip grep → 출력 0줄·exit 1
  - [x] P-F 동결 명령 exit 0, P-V 다섯 명령 exit 0
- **Done**: 9a508ecd66b44af2e7371e620e5588a483e10057
- **Commit**: `feat(server): 몬스터가 대화로 축지법과 저주해소를 건다`

  ```
  대화 주문 31종을 모두 실행한다. 축지법은 응답과 주문 줄을 보낸 뒤
  옮기고, 저항하면 본인에게만 알린다.

  Refs #405
  ```

### [x] Story 6: 실소켓 통합 테스트

- **Type**: tdd
- **Goal**: 실제 소켓과 저장소로 타인 이동과 저주 해제가 끝까지 이어지는지 확인한다(G1·G2, 스펙 §3.10). 프로덕션 코드는 바꾸지 않는다.
- **Tasks**:
  - [x] T6.1 — Add a live socket test for casting teleport on another player
    - 새 `ws/teleportUncurseLiveWorld.integration.test.ts`. `mongoSocketHarness.testutil.ts`를 쓰는 기존 통합 테스트의 조립을 따른다(MB 실측). A가 B에게 축지법 → B가 도착 방 `world:room`을 받고, flush 뒤 저장된 `currentRoom`이 도착 방이다. 후보가 하나인 월드를 심어 결과를 고정한다.
  - [x] T6.2 — Add a live socket test for uncurse surviving a reconnect
    - 저주 착용품을 심은 캐릭터: 벗기 거부 → 저주해소 → 벗기 성공 → 다시 접속해도 저장된 물건에 OCURSE가 없다.
  - [x] T6.3 — Prove each scenario can fail by breaking its precondition once
    - 구현이 이미 있어 처음부터 통과한다. 시전 명령을 뺀 채 한 번 돌려 의도한 단언에서 실패하는 것을 보고 로컬 기록에 남긴 뒤 되돌린다.
    - 결함이 드러나면 이 Story에서 고치지 않고 P-X로 보고한다.
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/ws/teleportUncurseLiveWorld.integration.test.ts` → exit 0, 실패 0, 건너뜀 0
  - [x] 로컬 기록에 두 시나리오의 실패 출력(시전 제거 시)이 한 건씩 있다
  - [x] `git diff --cached --name-only -- packages` → 새 통합 테스트 파일 한 줄뿐
  - [x] P-F 동결 명령 exit 0, P-V 다섯 명령 exit 0
- **Done**: bf436468d2021d8ba88ce574a7d6af6b8c17611a
- **Commit**: `test(server): 축지법과 저주해소를 실소켓으로 확인한다`

  ```
  다른 사람을 옮긴 뒤의 방 화면과 저장 위치, 저주를 푼 물건이
  재접속 뒤에도 풀려 있는지 본다.

  Refs #405
  ```

### [x] Story 7: 기준 문서

- **Type**: config
- **Goal**: 기준 문서 여섯이 구현과 맞는다(G6, 스펙 §3.10).
- **Tasks**:
  - [x] T7.1 — Update monster-talk.md for the 31 executed spells
    - 알려진 차이의 두 주문 행과 범위 밖 첫 항목 삭제(:266·:285), D24·D31(:314·:321)의 29종 서술, 실데이터 분류 표, 갈래 표, 이동이 응답 뒤라는 송신 순서.
  - [x] T7.2 — Update magic.md and magic-progression.md
    - `magic.md`: 지원 주문 표 두 행, "지원 8종"(:263), 아이템 분류 48종·미이식 8종(:440) → 50·6, 범위 밖(:470), 축지법 이동 순서와 스펙 §3.9의 차이 표. `magic-progression.md` :183·:220에 두 주문이 연결됐다는 한 줄.
  - [x] T7.3 — Update items-equipment.md and movement-rooms.md
    - `items-equipment.md` :128 미이식 6종, 저주를 푸는 방법. `movement-rooms.md`에 RNOTEL과 목적지 규칙.
  - [x] T7.4 — Update transport-protocol.md with the new bump rows
    - P-B 문서 규칙. 상단 새 직전 행, 이력 끝(:908 뒤)에 새 줄.
  - [x] T7.5 — Preserve every earlier bump row and the #396 sentences
- **Completion Criteria**:
  - [x] P-B 문서 검사 네 줄이 모두 exit 0
  - [x] `removed docs/specs/transport-protocol.md | wc -l` → 2 (번호 줄과 맨 앞 단어가 바뀐 직전 행만. 이전 bump 이력 보존)
  - [x] `grep -nE '29종|지원 8종|48종|미이식 8종' docs/specs/monster-talk.md docs/specs/magic.md docs/specs/items-equipment.md` → 출력 0줄·exit 1
  - [x] `grep -cF 'RNOTEL' docs/specs/movement-rooms.md` → 1 이상
  - [x] `removed docs/specs/monster-talk.md docs/specs/items-equipment.md | grep -F '#396'` → 출력 0줄·exit 1 (#396 문장 보존)
  - [x] 스펙 §3.9의 차이 7행이 `magic.md` 또는 `monster-talk.md`에 모두 있다(행마다 옮긴 위치를 로컬 기록에 적는다)
  - [x] `git diff --cached --name-only -- packages` → 출력 0줄
  - [x] P-F 동결 명령 exit 0, P-V 다섯 명령 exit 0 (문서를 읽는 테스트 포함)
- **Done**: cdb554a9d8534d69f39e03ecd2541945b162b56f
- **Commit**: `docs(specs): 축지법과 저주해소를 기준 문서에 옮긴다`

  ```
  대화 주문의 알려진 차이를 지우고 목적지 규칙, 저항, 저주 해제,
  프로토콜 번호를 구현에 맞춘다.

  Refs #405
  ```

## Risks

| 위험 | 대응 |
|---|---|
| #396이 먼저 병합돼 번호와 `talkDeps`·`monster-talk.md`가 겹친다 | P-G 자리, P-B 재번호. 병합은 Story 경계에서만 한다 |
| 자기 시전 뒤 옛 라이브 엔트리로 덮어써 위치가 되돌아간다 | 재배치 뒤 재조회(T2.3), 물약·두루마리 소비 뒤 `currentRoom` 단언(T4.5) |
| 대화 축지법의 후보 없음이 사과로 바뀐다 | 후보 검사를 사과 판정 앞에서 끝낸다(T5.3) |
| 실행기 분리가 순환을 만든다 | 공용 단계를 `supportSpellSteps.ts`에만 두고 `deps:check`로 확인한다 |
| 표에 행을 넣고 미이식 집합을 그대로 둔다 | 두 변경을 같은 Story에 묶었다. `itemSpell.test.ts:44`가 잡는다 |

## Overall Acceptance

- [ ] Story 1~7의 완료 기준을 모두 만족한다.
- [ ] P-V 다섯 명령이 마지막 커밋에서 exit 0이다. Playwright e2e는 바꾸지 않으므로 CI 결과로 확인한다.
- [ ] `git log --format=%B "$MB"..HEAD | grep -nE 'Closes|Fixes'` → 출력 0줄·exit 1
