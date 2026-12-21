# Implementation Plan: item-rename-stone-memory

## Overview

이슈 #346의 첫 갈래로 `명명`(원본 `chg_name`, command8.c:1021-1103)과 `기억`(원본 `moon_set`, command8.c:1105-1147)을 옮긴다. 명명은 OCNAME(43)이 켜진 미착용 소지품의 이름을 바꾸고 OCNAME을 끄고 ONAMED(47)를 켠다. 기억은 `value === 1001`인 물건에 지금 방의 번호·이름을 새겨(`value`·`description`·`keys[1]`) 기존 `마셔` 초인의 돌 경로가 그 방으로 옮기게 한다. 두 명령 모두 저장 스키마를 바꾸지 않고, 영속은 제자리 교체(`replaceById`)와 `markObjectDirty` 1회다. Story 순서는 이름 금지 문자 지우기(shared), 와이어(shared + 클라이언트 분류 표), 순수 판정·새김(server), 핸들러·deps, 등록·실소켓, 입력란(client), 표시(client), 기준 문서다. 커밋마다 build·type-check·lint·test가 통과하도록 나눴다.

## Spec Reference
> Based on: `docs/topics/item-rename-stone-memory/spec.md` (develop b22bf353, D1~D17, Open Questions 없음)

## Prerequisites

모든 Story가 아래 정의를 쓴다. 명령은 zsh에서 그대로 돌아가게 썼다. glob 인자를 쓰지 않고, pathspec 마법은 작은따옴표로 감쌌다.

**P-0 merge-base**: `git fetch origin develop` 뒤 `MB=$(git merge-base HEAD origin/develop)`. 각 Story의 검사 전에 다시 계산한다. develop을 토픽 브랜치에 병합하면 MB가 바뀌므로 P-L 기준값을 새 MB에서 다시 기록한다.

**P-S 삽입 자리**: 스펙 §3.8 표의 행 번호는 develop f608bb4e 기준이다. 자리는 **행 번호가 아니라 앵커 줄 내용**으로 찾는다. 모든 자리는 제련(#345) 항목 바로 뒤이고, 입력란만 `ply_aliases` 분기 바로 뒤와 `HANDLERS` 맨 끝(`del_board` 행 바로 뒤)이다(D16). 각 Story Task에 앵커 줄을 그대로 적었다.

**P-V 프로토콜 번호(D13)**: `PROTOCOL_VERSION`은 `BASE_V + 1`이다. `BASE_V`는 MB의 값이다 — `git show "$MB":packages/shared/src/protocol/version.ts | grep -E 'PROTOCOL_VERSION = '`. 이 계획 시점 develop은 61이므로 62다. 병행 토픽 peek-steal-skills(#344 나머지)가 62로 구현 중이다.
- 규칙: 나중에 병합되는 쪽이 `git merge origin/develop`으로 develop을 병합한 뒤 develop 값 + 1로 다시 매긴다(peek-steal-skills가 먼저 병합되면 이 토픽은 63). 이력 주석과 하단 bump 요약의 양쪽 항목을 모두 남기고 번호 순서로 둔다.
- 재번호 때 고칠 곳(이 네 파일 밖에는 번호가 없다):
  - `packages/shared/src/protocol/version.ts` — `export const PROTOCOL_VERSION = NN` 1줄(현재 70행), 맨 끝에 이 토픽이 더한 이력 항목의 머리 번호 `NN — item-rename-stone-memory:`와 문장 안 "병합 직전 develop 값(BASE_V)"
  - `packages/shared/src/protocol/version.test.ts` — 5행 테스트 이름 `현재 와이어 프로토콜 버전은 NN이다`, 6행 `toBe(NN)`
  - `packages/shared/src/protocol/index.test.ts` — 97행 `expect(PROTOCOL_VERSION).toBe(NN)`
  - `docs/specs/transport-protocol.md` — 31행 `` **`version.ts`** — `PROTOCOL_VERSION = NN` ``, 33행 "직전 bump(NN-1 → NN, 프로토콜 vNN)" 문장, 하단 bump 요약(현재 870행 `60→61` 뒤)에 이 토픽이 더한 `NN-1→NN` 항목(Story 8 이후에만 있다)
- 재번호 뒤에는 P-0으로 MB를 다시 계산하고, P-L 기준값 B를 새 MB에서 다시 재서 `line-baseline.txt`를 덮어쓴 뒤 build·type-check·lint·test를 다시 돌린다.
- 병합 충돌 해소 규칙: `transport-protocol.md` 33행은 나중에 병합하는 쪽 내용으로 둔다. 하단 요약은 두 항목을 번호 순서로 둔다. `command-line-verbs.md` 남는 passthrough 표에서 #344 행 삭제와 #346 행 수정이 이웃해 충돌하면 #344 행은 없고 #346 행은 이 토픽이 고친 형태로 둔다.
- 다른 문서, 코드 주석, `events.ts`·`renameRemember*.ts` 주석, `growth-personal-commands.md`, `transport-protocol.md`의 명령·이벤트 줄에는 `(vNN)` 같은 번호 표기를 쓰지 않는다.

**P-L 줄 수 상한 기준값**: Story 1의 첫 편집 전에 `docs/_local/topics/item-rename-stone-memory/line-baseline.txt`(git-ignored, 커밋하지 않음)에 `<경로> <B> <N>` 형식으로 아래 파일마다 한 줄씩 기록한다. B는 MB에서 실측한다 — `git show "$MB":<경로> | wc -l | tr -d ' '`. 참고 B는 스펙 §3.8의 develop f608bb4e 값이다.

| 경로 | 참고 B | N | N 근거 |
|---|---|---|---|
| `packages/shared/src/protocol/commands.ts` | 743 | 4 | import 1 + union 주석 1 + 2 |
| `packages/shared/src/protocol/events.ts` | 747 | 6 | import 1 + union 주석 1 + 4 |
| `packages/shared/src/protocol/index.ts` | 336 | 24 | 명령 export 블록 8 + 이벤트 export 블록 10 + `stripForbiddenNameChars` export 1 = 19(스펙 상한 24 유지) |
| `packages/shared/src/protocol/version.ts` | 70 | 4 | 빈 줄 1 + 이력 3줄, 상수는 수정 |
| `packages/shared/src/protocol/version.test.ts` | 13 | 0 | 수정 2줄 |
| `packages/shared/src/protocol/index.test.ts` | 129 | 0 | 수정 1줄 |
| `packages/shared/src/protocol/chatText.ts` | 62 | 10 | 전역 정규식 1 + 주석·함수 |
| `packages/shared/src/protocol/chatText.test.ts` | 196 | 30 | 새 `describe` 블록 |
| `packages/server/src/ws/router.ts` | 513 | 10 | import 2 + 필드 주석·필드 2 + 등록 블록 5 = 9 |
| `packages/server/src/ws/commandRegistryDeps.ts` | 133 | 2 | import 1 + 조립 1 |
| `packages/client/src/commandLine/interpretCommandLine.ts` | 160 | 3 | import 1 + 분기 1 + `HANDLERS` 1행 |
| `packages/client/src/components/describeEvent.ts` | 721 | 3 | import 1 + 분기 2줄 |
| `packages/client/src/transport/errorLifetime.ts` | 260 | 5 | 주석 1 + 4행 |
| `packages/client/src/components/combatLogFilter.ts` | 178 | 5 | 주석 1 + 4행 |
| `packages/client/src/transport/errorLifetime.test.ts` | 231 | 4 | 아래 산정 |
| `packages/client/src/components/combatLogFilter.test.ts` | 591 | 15 | 아래 산정 |
| `docs/specs/transport-protocol.md` | 931 | 8 | 수정 2 + 명령·이벤트 줄 1 + 하단 요약 1 = 순증 2 |
| `docs/specs/command-line-verbs.md` | 186 | 3 | 매핑 표 2행 추가, #346 행 수정 = 순증 2 |
| `docs/specs/save-policy.md` | 326 | 1 | 마킹 순서 표 1행 |

이벤트 전체 표 테스트 N 산정(실제 파일 확인):
- `errorLifetime.test.ts`: `CLEARING_TYPES`(29-98행)와 `NON_CLEARING_TYPES`(100-154행) 배열 두 개가 있고, 217-230행 테스트가 키 집합을 `serverEventSchema` 전체와 대조하며 두 배열 합이 키 전체와 같아야 한다. `CLEARING_TYPES`의 `'forge:made',` 바로 뒤 `'item:renamed',`·`'item:remembered',` 2행, `NON_CLEARING_TYPES`의 `'forge:observed',` 바로 뒤 `'item:renameObserved',`·`'item:rememberObserved',` 2행 = 4. 두 배열에는 주석 줄이 없어 주석을 달지 않는다.
- `combatLogFilter.test.ts`: `EXPECTED: Readonly<Record<EventType, boolean>>`(13행~)와 매핑 타입 `FIXTURES`(각 타입의 와이어 유효 견본, 575행 앞에서 끝남) **두 표**가 있고, 578-582행이 모든 견본을 `serverEventSchema.safeParse`로 확인한다. `EXPECTED`는 `'forge:observed': false,`(112행) 바로 뒤 주석 1 + 4행 = 5. `FIXTURES`는 `'forge:observed'` 견본(517행, 한 줄 약 95자) 바로 뒤 4개다. `item:renamed`·`item:remembered`는 `{ type: … }` 한 줄씩 2, 관찰 이벤트 둘은 키 이름이 `forge:observed`보다 길어 printWidth 100을 넘으므로 Prettier가 4줄씩 접는다(최악값 8). 합계 5 + 2 + 8 = 15.

상한 검사(출력 없음이 통과):

```bash
while read p b n; do c=$(wc -l < "$p" | tr -d ' '); [ "$c" -le $((b+n)) ] || echo "OVER $p $c > $((b+n))"; done < docs/_local/topics/item-rename-stone-memory/line-baseline.txt
```

바꾼 기존 코드 파일은 모두 800줄 미만이어야 한다. 이미 800줄 이상인 `docs/specs/transport-protocol.md`는 B+N만 본다.

**P-N 새 파일 크기**: `git diff --name-only --diff-filter=A "$MB"`가 나열한 새 파일은 테스트 포함 모두 400줄 미만이고 아래 개별 상한(스펙 §3.1, 테스트는 이 계획이 정함)을 따른다.

| 파일 | 상한 |
|---|---|
| `packages/shared/src/protocol/renameRememberCommands.ts` | < 110 |
| `packages/shared/src/protocol/renameRememberEvents.ts` | < 70 |
| `packages/shared/src/protocol/renameRememberCommands.test.ts` | < 200 |
| `packages/shared/src/protocol/renameRememberCommands.property.test.ts` | < 120 |
| `packages/shared/src/protocol/renameRememberEvents.test.ts` | < 120 |
| `packages/server/src/items/renameRemember.ts` | < 170 |
| `packages/server/src/items/renameRemember.test.ts` | < 350 |
| `packages/server/src/items/renameRemember.realData.test.ts` | < 150 |
| `packages/server/src/ws/renameRememberDeps.ts` | < 70 |
| `packages/server/src/ws/renameRememberDeps.test.ts` | < 100 |
| `packages/server/src/ws/handlers/renameRemember.ts` | < 220 |
| `packages/server/src/ws/handlers/renameRemember.testutil.ts` | < 250 |
| `packages/server/src/ws/handlers/renameRemember.test.ts` | < 390 |
| `packages/server/src/ws/handlers/renameRemember.property.test.ts` | < 250 |
| `packages/server/src/ws/handlers/renameRememberMarkOrder.test.ts` | < 200 |
| `packages/server/src/ws/router.renameRemember.test.ts` | < 150 |
| `packages/server/src/ws/renameRememberLiveWorld.integration.test.ts` | < 390 |
| `packages/client/src/commandLine/interpretRenameRememberCommand.ts` | < 130 |
| `packages/client/src/commandLine/interpretRenameRememberCommand.test.ts` | < 250 |
| `packages/client/src/commandLine/interpretRenameRememberCommand.property.test.ts` | < 200 |
| `packages/client/src/components/describeRenameRememberEvent.ts` | < 60 |
| `packages/client/src/components/describeRenameRememberEvent.test.ts` | < 100 |
| `docs/specs/growth-personal-commands.md` | < 260 |

```bash
git diff --name-only --diff-filter=A "$MB" | while read f; do c=$(wc -l < "$f" | tr -d ' '); [ "$c" -lt 400 ] || echo "BIG $f $c"; done
```

개별 상한은 Story마다 그 Story가 만든 파일을 `wc -l`로 확인한다.

**P-A 추가 전용 검사**: 공유 파일은 P-S 자리에 항목만 더한다. `git diff --numstat "$MB" -- <파일>`의 **둘째 열(삭제 줄 수)** 로 본다. 둘째 열은 0이어야 하고, 아래 예외(스펙이 허용한 기존 줄 수정)만 정해진 값이다.

| 파일 | 기대 삭제(=수정) 줄 수 | 내용 |
|---|---|---|
| `packages/shared/src/protocol/version.ts` | 1 | 상수 줄 |
| `packages/shared/src/protocol/version.test.ts` | 2 | 테스트 이름·`toBe` |
| `packages/shared/src/protocol/index.test.ts` | 1 | `toBe` |
| `docs/specs/transport-protocol.md` | 2 | 31행 상수 문장, 33행 #344 직전 bump 문장을 "그 전 bump"로(정정 8) |
| `docs/specs/command-line-verbs.md` | 1 | 남는 passthrough 표의 `#346 성장·개인 설정` 행에서 `chg_name`(명명)·`moon_set`(기억) 제거 |

삭제 0이어야 하는 공유 파일: `commands.ts`·`events.ts`·`index.ts`·`chatText.ts`·`chatText.test.ts`·`router.ts`·`commandRegistryDeps.ts`·`interpretCommandLine.ts`·`describeEvent.ts`·`errorLifetime.ts`·`combatLogFilter.ts`·`errorLifetime.test.ts`·`combatLogFilter.test.ts`·`docs/specs/save-policy.md`.

PostToolUse 훅의 Prettier가 기존 파일 전체를 다시 포맷하면 P-A 삭제 열이 늘어난다. 기존 파일에 `prettier --write`를 파일 단위로 돌리지 않는다. 바꾼 줄만 손으로 맞추고, 훅이 다른 줄을 바꾸었으면 `git diff "$MB" -- <파일>`로 확인해 그 줄을 MB 내용으로 되돌린다. 새 파일은 전체 포맷해도 된다.

**P-F 동결 검사(스펙 §3.8, §3.10)**: 아래 명령이 exit 0이고 출력이 없다. 경로를 모두 적어 glob을 쓰지 않는다. `packages/server/src/save`·`data/world`는 디렉토리 경로다.

```bash
git diff --exit-code "$MB" -- packages/shared/src/schema/character.ts packages/shared/src/schema/object.ts packages/server/src/repo/characterBackfill.ts packages/server/src/items/flags.ts packages/server/src/items/drop.ts packages/server/src/items/containerContents.ts packages/server/src/items/get.ts packages/server/src/items/inventoryOrder.ts packages/server/src/items/toOwnedObject.ts packages/server/src/world/hexFlags.ts packages/server/src/world/recall.ts packages/server/src/world/tryMove.ts packages/server/src/world/roomTargetResolvers.ts packages/server/src/ws/handlers/itemUseSpecialPotion.ts packages/server/src/ws/handlers/itemUseSpecialPotion.realData.test.ts packages/server/src/ws/handlers/itemHandlerCommon.ts packages/server/src/ws/handlers/shopTrade.ts packages/server/src/ws/inventoryView.ts packages/server/src/ws/observerBroadcast.ts packages/server/src/ws/itemCommandDeps.ts packages/server/src/ws/liveWorldWiring.ts packages/server/src/ws/liveWorldWiringBundle.ts packages/server/src/ws/plugin.ts packages/server/src/ws/mongoSocketHarness.testutil.ts packages/server/src/save packages/shared/src/naming/legacyByteWidth.ts packages/shared/src/protocol/payloads.ts packages/shared/src/protocol/occupantRef.ts packages/shared/src/protocol/inventoryItemView.ts packages/client/src/commandLine/oracleVerbTable.ts packages/client/src/commandLine/argForms.ts packages/client/src/commandLine/tokenizeCommandLine.ts packages/client/src/commandLine/composer.ts packages/client/src/commandLine/composerMail.ts packages/client/src/commandLine/composerBoard.ts packages/client/src/commandLine/composerForge.ts packages/client/src/commandLine/useComposer.ts packages/client/src/transport/wsClient.ts packages/client/src/transport/inventoryState.ts packages/client/src/components/EventLog.tsx data/world
```

#344의 새 파일(`peekSteal*`, `handlers/peek*`·`handlers/steal*`)은 MB에 없을 수 있어 경로 대신 이름으로 본다 — 아래 명령이 출력 0, exit 1이다.

```bash
git diff --name-only "$MB" | grep -E '(peekSteal|handlers/(peek|steal)[A-Za-z]*\.)'
```

**P-T 기존 테스트 파일 수정 허용 목록**: `version.test.ts`·`index.test.ts`(번호 단언), `errorLifetime.test.ts`·`combatLogFilter.test.ts`(이벤트 4개 행 추가), `chatText.test.ts`(새 함수 `describe` 블록 추가). 그 밖의 기존 `*.test.ts`·`*.test.tsx`·`*.testutil.ts`는 diff 0이다 — `git diff --name-only --diff-filter=M "$MB" | grep -E '\.(test|testutil)\.'`의 출력이 이 다섯 경로의 부분집합이어야 한다. 수정한 파일과 사유는 PR 본문에 적는다(스펙 §3.8).

**P-G 추가 줄 한정 grep**: 문구·번호 표기 검사는 develop 기존 줄(예: `events.ts`의 `(v28, #205)`, `errorLifetime.ts`의 `(v57, …)`)의 오탐을 피하려고 `git diff "$MB"`의 추가 줄(`^\+[^+]`)로 한정하고 `grep -E`를 쓴다. 번호 표기 부재 검사는 출력 0, exit 1이 통과다:

```bash
git diff "$MB" -- . ':(exclude)packages/shared/src/protocol/version.ts' ':(exclude)packages/shared/src/protocol/version.test.ts' ':(exclude)packages/shared/src/protocol/index.test.ts' ':(exclude)docs/specs/transport-protocol.md' | grep -nE '^\+[^+].*(\(v[0-9]{2}\)|PROTOCOL_VERSION = [0-9])'
```

`transport-protocol.md`는 31·33행과 하단 요약 항목 밖의 추가 줄에 번호가 없는지 Story 8에서 따로 본다.

**P-R 원본 대조 표 테스트 규약**: 원본 판정·문구를 고정하는 테스트 행마다 `// command8.c:<줄>` 주석을 달고 `it.each` 행 이름에도 원본 줄을 넣는다(스펙 §3.10 원본 줄 번호 대조 표의 N1·N3·N4·N6·N8·N9·N10·N11·N12·M1·M2·M3·M4·M5·M6·M7 행). 원문은 리터럴로 단언한다.

**P-Q 검증 공통**: 각 Story 끝에 `pnpm build && pnpm type-check && pnpm lint && pnpm test`가 통과한다.

**기타**: 클라이언트 입력 예시와 문구 설명은 한국어 SOV 어순(`검 새이름 명명`, `초인 기억`)을 쓴다. 라이브 상태 변경은 새 객체로 `register`한다(제자리 교체는 새 소지품 배열). 원본 관찰 문구의 붙은 이름(`<이름>님초인의 돌이…`)과 사용법의 `<이름>`은 원문 그대로 둔다(D12).

## Story List

### [x] Story 1: 이름 금지 문자 지우기 함수를 추가한다
- **Type**: tdd
- **Goal**: `chatText.ts`에 이름 금지 집합(본문 금지 집합 + ZWNJ·ZWJ)의 문자를 지우기만 하는 `stripForbiddenNameChars`를 더하고, 결과에 금지 문자가 없고 멱등임을 표 테스트와 fast-check로 고정한다.
- **Tasks**:
  - [x] T1.0 — Record merge-base line baselines in line-baseline.txt
    - P-0으로 MB를 계산하고 P-L 표의 19개 경로를 `git show "$MB":<경로> | wc -l`로 실측해 `<경로> <B> <N>`으로 기록한다(첫 편집 전)
  - [x] T1.1 — Write failing tests for stripForbiddenNameChars in chatText.test.ts
    - `chatText.test.ts` 끝에 `describe('stripForbiddenNameChars', …)` 블록만 더한다: ZWNJ(U+200C)·ZWJ(U+200D)·`\p{Cc}`·양방향 서식·U+2028·U+2029·폭 0 문자·한글 채움 문자를 지움, 앞뒤·안쪽 공백과 괄호·`{빨`·`}` 같은 색 코드 문자는 그대로, 금지 문자만 있던 문자열은 `''`
    - 같은 블록의 fast-check property: 임의 유니코드 문자열 `s`에 대해 `containsForbiddenNameChars(stripForbiddenNameChars(s)) === false`, `strip(strip(s)) === strip(s)`(멱등), 금지 문자가 없는 `s`는 그대로
  - [x] T1.2 — Implement stripForbiddenNameChars after containsForbiddenNameChars
    - `chatText.ts` 파일 끝 `containsForbiddenNameChars`(`return FORBIDDEN_NAME_RE.test(text)` 함수) 뒤에 전역 정규식 1줄(`FORBIDDEN_NAME_GLOBAL_RE`, `replace` 전용 — `test()`와 섞지 않는다)과 `/** … */` 주석 + 함수를 더한다. 기존 줄은 바꾸지 않는다
- **Completion Criteria**:
  - [x] `docs/_local/topics/item-rename-stone-memory/line-baseline.txt`가 P-L 표의 19개 경로를 모두 담고, `git status --porcelain docs/_local` 출력이 비어 있다(git-ignored)
  - [x] `pnpm --filter shared exec vitest run src/protocol/chatText.test.ts src/protocol/chatText.strip.test.ts` 통과
  - [x] P-A: `git diff --numstat "$MB" -- packages/shared/src/protocol/chatText.ts packages/shared/src/protocol/chatText.test.ts`의 두 행 둘째 열 0
  - [x] P-L 상한 검사 출력 없음(`chatText.ts` ≤ B+10, `chatText.test.ts` ≤ B+30)
  - [x] P-F 동결 검사 exit 0, P-T 수정 테스트 파일이 허용 목록 안
  - [x] P-Q 통과
- **Done**: 1524a5429cf99a06aa745c510640058ecce06ae0
- **Commit**: `feat(shared): 이름 금지 문자를 지우는 함수를 더한다`
  ```
  이름 금지 집합(본문 금지 집합과 ZWNJ·ZWJ)의 문자를 지우기만 하는
  stripForbiddenNameChars를 더한다. 공백·괄호는 그대로 두고, 결과에 금지
  문자가 남지 않으며 두 번 적용해도 같다는 것을 property로 고정한다.

  Refs #346
  Refs #206
  ```

### [x] Story 2: 명명·기억 와이어 명령과 이벤트를 추가하고 프로토콜 번호를 올린다
- **Type**: tdd
- **Goal**: `item:rename`·`item:remember` 명령과 이벤트 4개, 원문 문구 표 `RENAME_REMEMBER_TEXT`를 새 파일 두 개에 두고 union·export·`PROTOCOL_VERSION`(BASE_V + 1)을 등록하며, 클라이언트의 `Record<ServerEvent['type'], …>` 분류 표 두 개와 그 테스트를 같은 커밋에서 갱신해 type-check를 통과시킨다.
- **Tasks**:
  - [x] T2.1 — Write failing tests for rename and remember command schemas
    - 새 `packages/shared/src/protocol/renameRememberCommands.test.ts`: `item:rename{target, name}`·`{target, ordinal:2, name, id}` 통과, `name: ''` 통과(D6), 폭 79 통과·80 거부(ASCII 79자/80자, 한글 39자 + ASCII 1자/한글 40자), `name`에 ZWJ·U+200E·`\n` 있으면 거부, 괄호·색 코드 `{빨` 통과(D5), `name` 누락 거부, `ordinal` 0·100 거부, 빈 `target` 거부, 알 수 없는 키 거부. `item:remember{target}`·`{target, ordinal, id}` 통과, `name` 키 거부(strict). 두 정상 프레임이 `clientCommandSchema.safeParse` 성공
    - `RENAME_REMEMBER_TEXT` 원문 단언(P-R): 사용법 두 개(`어떤 물건을 무슨 이름으로 바꾸고 싶으세요? <물건> [#] <이름> 명명` // command8.c:1036-1040, `무엇에 이곳의 위치를 기억시키실껀가요? <물건> [#] <이름> 기억` // command8.c:1114-1118), `그런 물건은 없어요.`, `명명 할수 있는 물건이 아닙니다.`, `광장에선 기억을 시킬 수 없습니다.`, `그것은 이미 어떤 장소를 기억하고 있습니다.`, `이름 명명 되었습니다.`, 기억 본인 두 줄, 관찰 문구 고정 부분
  - [x] T2.2 — Implement renameRememberCommands.ts with ITEM_RENAME_MAX_BYTES
    - 새 `packages/shared/src/protocol/renameRememberCommands.ts`(< 110): `ITEM_RENAME_MAX_BYTES = 79`(D7), `RENAME_REMEMBER_TEXT`(as const), `itemRenameCommandSchema`(`...targetOrdinalPayloadSchema.shape`, `name: z.string().max(ITEM_RENAME_MAX_BYTES, { abort: true }).refine(n => legacyByteWidth(n) <= ITEM_RENAME_MAX_BYTES && !containsForbiddenNameChars(n))` — UTF-16 길이 ≤ 폭이라 `max`가 먼저 거대 입력을 끊는다), `itemRememberCommandSchema`, 타입 2개
    - 머리말: 응답 경계(거부는 `error{rule_rejected}`, 결과는 상관 키 없는 상태 이벤트), 서수·이름은 입력란이 원문에서 다시 읽음(D4), 저장 스키마는 바꾸지 않음(D2·D5)
  - [x] T2.3 — Add fast-check property for rename name acceptance rule
    - 새 `packages/shared/src/protocol/renameRememberCommands.property.test.ts`: 임의 유니코드 문자열 `name`(유효 `target`)에 대해 `itemRenameCommandSchema`가 `legacyByteWidth(name) ≤ 79 ∧ ¬containsForbiddenNameChars(name)`일 때만 통과
  - [x] T2.4 — Write failing tests for four rename and remember event schemas
    - 새 `packages/shared/src/protocol/renameRememberEvents.test.ts`: `item:renamed{}`·`item:remembered{}` 통과·추가 키 거부·`correlationId` 거부, `item:renameObserved{actor}`·`item:rememberObserved{actor}`는 `actor` occupantRef(빈 이름 거부), 네 정상 견본이 `serverEventSchema.safeParse` 성공
  - [x] T2.5 — Implement renameRememberEvents.ts with four state event schemas
    - 새 `packages/shared/src/protocol/renameRememberEvents.ts`(< 70): `forgeEvents.ts` 모양(`actor: z.strictObject(occupantRefShape)`), 머리말에 응답 순서(본인 `inventory:updated` → 결과, 관찰자는 본인 반환 전, 빈 이름은 무응답)
  - [x] T2.6 — Register rename and remember schemas in protocol barrels
    - `commands.ts`: import `import { forgeMakeCommandSchema, forgeOpenCommandSchema } from './forgeCommands.js'` 줄 바로 뒤 1줄, union `  forgeMakeCommandSchema,` 줄 바로 뒤 주석 1줄 + 2줄
    - `events.ts`: import `import * as forgeEvents from './forgeEvents.js'` 줄 바로 뒤 1줄, union `  forgeEvents.forgeObservedEventSchema,` 줄 바로 뒤 주석 1줄 + 4줄
    - `index.ts`: `} from './forgeEvents.js'` 줄 바로 뒤에 명령 export 블록, 이벤트 export 블록, `export { stripForbiddenNameChars } from './chatText.js'` 1줄(클라이언트가 `shared/protocol`에서 가져오도록, 기존 `chatText.js` export 블록은 고치지 않는다)
  - [x] T2.7 — Bump PROTOCOL_VERSION to BASE_V + 1 with history entry
    - `version.ts`: 상수 1줄 수정, 61 항목 뒤 빈 줄 + 이력 항목(`NN — item-rename-stone-memory: 명명·기억 명령 item:rename·item:remember와 이벤트 item:renamed·item:renameObserved·item:remembered·item:rememberObserved. 판별 union variant 추가로 구버전이 거부한다. 병합 직전 develop 값(BASE_V) + 1이며, 앞서면 다시 매긴다(D13).`)
    - `version.test.ts` 5·6행, `index.test.ts` 97행 번호 수정
  - [x] T2.8 — Add four event rows to client classification tables and tests
    - `errorLifetime.ts` `CLEARS_TRANSIENT_ERROR`: `  'forge:observed': false,` 줄 바로 뒤 주석 1줄 + `'item:renamed': true`·`'item:renameObserved': false`·`'item:remembered': true`·`'item:rememberObserved': false`
    - `combatLogFilter.ts` `COMBAT_LOG_TYPES`: `  'forge:observed': false,` 줄 바로 뒤 주석 1줄 + 4행 모두 false
    - `errorLifetime.test.ts`: `CLEARING_TYPES`의 `  'forge:made',` 바로 뒤 2행, `NON_CLEARING_TYPES`의 `  'forge:observed',` 바로 뒤 2행(P-L 산정)
    - `combatLogFilter.test.ts`: `EXPECTED`의 `  'forge:observed': false,` 바로 뒤 주석 1줄 + 4행, `FIXTURES`의 `  'forge:observed': { … },` 견본 바로 뒤 와이어 유효 견본 4개(`actor: { characterId: 'c2', name: '개발전사' }`)
- **Completion Criteria**:
  - [x] `pnpm --filter shared exec vitest run src/protocol/renameRememberCommands.test.ts src/protocol/renameRememberCommands.property.test.ts src/protocol/renameRememberEvents.test.ts src/protocol/version.test.ts src/protocol/index.test.ts` 통과
  - [x] `pnpm --filter client exec vitest run src/transport/errorLifetime.test.ts src/components/combatLogFilter.test.ts` 통과(키 집합 비교·FIXTURES 스키마 통과 포함)
  - [x] `grep -nE 'PROTOCOL_VERSION = ' packages/shared/src/protocol/version.ts`의 값이 P-V의 BASE_V + 1
  - [x] P-A: `git diff --numstat "$MB" -- packages/shared/src/protocol/commands.ts packages/shared/src/protocol/events.ts packages/shared/src/protocol/index.ts packages/client/src/transport/errorLifetime.ts packages/client/src/components/combatLogFilter.ts packages/client/src/transport/errorLifetime.test.ts packages/client/src/components/combatLogFilter.test.ts`의 모든 행 둘째 열 0, `version.ts` 1, `version.test.ts` 2, `index.test.ts` 1
  - [x] P-L 상한 검사 출력 없음(`errorLifetime.test.ts` ≤ B+4, `combatLogFilter.test.ts` ≤ B+15 포함), P-N 출력 없음(`renameRememberCommands.ts` < 110, `renameRememberEvents.ts` < 70)
  - [x] P-F exit 0(`payloads.ts`·`occupantRef.ts`·`legacyByteWidth.ts` 포함), P-T 허용 목록 안
  - [x] P-G 번호 표기 검사가 출력 0, exit 1
  - [x] P-Q 통과
- **Done**: 6485f4b04cb6449030df291555aea496dd85866b
- **Commit**: `feat(shared): 명명·기억 와이어 명령과 이벤트를 더한다`
  ```
  item:rename·item:remember 명령과 본인·관찰자 상태 이벤트 네 개, 원문 문구
  표를 새 파일에 두고 union에 등록한다. 이름은 원본 바이트 폭 79 안이고
  이름 금지 문자가 없어야 하며 빈 이름은 받는다. 판별 union variant 추가로
  구버전이 거부하므로 프로토콜 번호를 merge-base + 1로 올리고, 클라이언트
  오류 수명·전투 로그 분류 표에 네 이벤트를 더한다.

  Refs #346
  Refs #206
  ```

### [x] Story 3: 명명·기억 원본 판정과 물건 새김 순수 규칙을 추가한다
- **Type**: tdd
- **Goal**: 새 `items/renameRemember.ts`가 비트·값 상수와 `judgeRename`·`renameObject`·`judgeRemember`·`rememberRoom`을 원본 판정 순서대로 두고, 원본 줄 번호 표 테스트와 실데이터 테스트(OCNAME 템플릿 14개, 값 1001 템플릿, 광장, 보관함의 기억된 돌 6개)로 고정한다.
- **Tasks**:
  - [x] T3.1 — Write failing source-table tests for judgeRename and renameObject
    - 새 `packages/server/src/items/renameRemember.test.ts`(P-R 규약): 상수 `OCNAME === 43`·`ONAMED === 47`(mtype.h:519·523), `STONE_BLANK_VALUE === 1001`, `PLAZA_ROOM_ID === 1001`
    - `judgeRename`: OCNAME 없음 → `not-nameable` // command8.c:1073-1077, OCNAME 있고 `name === ''` → `silent` // command8.c:1086-1089, 그 밖 → `rename`
    - `renameObject` // command8.c:1093-1099: 이름 교체, OCNAME 0·ONAMED 1, 다른 비트(예: 0·22·44·48·50) 불변, 원래 ONAMED가 켜져 있어도 1, 입력 객체 불변(깊은 비교), 이름 안쪽·끝 공백 보존(서버는 다듬지 않는다)
  - [x] T3.2 — Write failing source-table tests for judgeRemember and rememberRoom
    - `judgeRemember`: 방 1001 + 빈 돌 → `plaza`(광장 판정이 빈 돌 판정보다 먼저) // command8.c:1127-1130, 방 1001이 아니고 `value !== 1001`(기억된 돌 3630, 일반 물건 0) → `already` // command8.c:1132-1135, 그 밖 → `remember`. 종류·OSPECI·이름을 보지 않음(value 1001인 일반 물건도 `remember`, D9)
    - `rememberRoom` // command8.c:1142-1144: 방 3630 "갈림길" → `value 3630`, `description '갈림길의 광경이 어른거립니다.'`, `keys ['초인','갈림길']`
    - 경계: 방 이름 19·20·57바이트(57바이트 이름을 자르지 않음, D10), `keys` 길이 0 → `['', 방이름]`, 1 → `[k0, 방이름]`, 2, 3 → `[k0, 방이름, k2]`(`keys[2]` 이후 불변), 입력 객체 불변
  - [x] T3.3 — Implement renameRemember.ts pure rules and constants
    - 새 `packages/server/src/items/renameRemember.ts`(< 170): `OCNAME`·`ONAMED`·`STONE_BLANK_VALUE`·`PLAZA_ROOM_ID`, `judgeRename(object, name)`, `renameObject(object, name)`(`F_SET(F_CLR(flags, OCNAME), ONAMED)`, `world/hexFlags.ts`의 `F_ISSET`·`F_SET`·`F_CLR` import만), `judgeRemember(object, roomId)`, `rememberRoom(object, room)`. 동결 파일(`items/flags.ts`·`hexFlags.ts`·`get.ts`·`recall.ts`)은 import만 하거나 건드리지 않는다
  - [x] T3.4 — Add real-data tests for OCNAME templates and remembered stones
    - 새 `packages/server/src/items/renameRemember.realData.test.ts`(`loadObjectTemplates`·`loadWorldGraph`, `itemUseSpecialPotion.realData.test.ts` 모양)
    - OCNAME 템플릿 id 목록이 정확히 `[531, 599, 600, 850, 905, 906, 907, 908, 909, 910, 911, 912, 913, 914]`(14개), ONAMED 템플릿 0개
    - `value === 1001` 템플릿이 640 하나이고 keys `['초인','돌']`
    - 방 1001이 있고 이름이 `광장`
    - 방 `items`를 `contains`까지 재귀로 훑어 `value !== 1001`이고 `description`이 `의 광경이 어른거립니다.`로 끝나는 돌을 모은다 → 6개(3200 사물함 3630 갈림길·8102 라작의 방, 3217 황금보관함 3173 감옥 안 ×3, 3446 신발장 2527 `은 행`). 현재 방 이름과 일치하는 5개(3630·8102·3173 ×3)는 각각 `rememberRoom(빈 돌, graph.get(stone.value))`의 `value`·`description`·`keys`와 같다. 2527은 방 이름이 `선희방`으로 바뀐 옛 새김이라 형식만 대조한다(`description === keys[1] + '의 광경이 어른거립니다.'`, `keys[1] === '은 행'`, `value === 2527`) — 실데이터 사실 정정(hub 승인, 계획 정정 목록 7)
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/items/renameRemember.test.ts src/items/renameRemember.realData.test.ts` 통과
  - [x] `grep -cE '// command8\.c:(1073|1086|1093|1095|1127|1132|1142)' packages/server/src/items/renameRemember.test.ts`가 7 이상
  - [x] 실데이터 테스트가 기억된 돌 6개와 현재 방 이름과 일치하는 5개를 단언한다(`grep -nE 'toHaveLength\(5\)|toBe\(5\)' packages/server/src/items/renameRemember.realData.test.ts`와 `grep -nE 'toHaveLength\(6\)|toBe\(6\)' packages/server/src/items/renameRemember.realData.test.ts` 출력이 각각 1줄 이상)
  - [x] P-L·P-N 출력 없음(`renameRemember.ts` < 170, 테스트 < 350·< 150), P-F exit 0(`hexFlags.ts`·`items/flags.ts`·`get.ts`·`recall.ts`·`data/world` 포함), P-T 허용 목록 안
  - [x] P-Q 통과
- **Done**: 41d029eace7c2c7f60bc523d6ee69f770017cf49
- **Commit**: `feat(server): 명명·기억 원본 판정과 물건 새김 규칙을 더한다`
  ```
  OCNAME·ONAMED 비트와 빈 돌 값, 광장 번호를 두고 명명 판정·이름 교체와
  기억 판정·장소 새김을 순수 함수로 만든다. 기억은 값만 보고 방 이름과
  설명을 자르지 않는다. 원본 줄 번호 표와 실데이터(명명 가능 템플릿 14개,
  보관함의 기억된 돌 6개)로 고정한다.

  Refs #346
  Refs #206
  ```

### [x] Story 4: 명명·기억 명령 핸들러와 의존 묶음을 추가한다
- **Type**: tdd
- **Goal**: `assembleRenameRememberDeps(itemDeps)`가 아이템 명령 seam 참조를 그대로 싣고, `createRenameRememberHandler`가 스펙 §3.3·§3.4의 0~7단계를 처리하며, 등록 → `markObjectDirty` 1회 순서를 실 `DirtyTracker` 테스트로 고정한다.
- **Tasks**:
  - [x] T4.1 — Write failing deps test for reference identity
    - 새 `packages/server/src/ws/renameRememberDeps.test.ts`: `liveRegistry`·`resolveRoom`·`now`·`logger`·`resolveCharacterName`·`resolveActorFlags`·`sendToRoom`·`markObjectDirty`가 `itemDeps`와 `toBe` 동일, `rng`·`releaseStealth` 키가 없다(D11)
  - [x] T4.2 — Implement assembleRenameRememberDeps from item command seam
    - 새 `packages/server/src/ws/renameRememberDeps.ts`(< 70): `RenameRememberHandlerDeps`(구조적 필드 — `itemCommandDeps.ts` 타입을 import하지 않는다, `forgeDeps.ts` 선례), 라우터 모듈을 import하지 않는다
  - [x] T4.3 — Create renameRemember testutil with live room and observers
    - 새 `packages/server/src/ws/handlers/renameRemember.testutil.ts`: 고정 `now`, 방(1001 광장·3630 갈림길·일반 방), 행위자·관찰자 라이브 엔트리, OCNAME 물건·빈 돌·기억된 돌 견본, `register`·`markObjectDirty`·`sendToRoom` spy
  - [x] T4.4 — Write failing handler tests for rename steps and responses
    - 새 `packages/server/src/ws/handlers/renameRemember.test.ts`(P-R 규약):
    - 대상 없음·착용 중인 물건·서수 초과 → `error{rule_rejected, '그런 물건은 없어요.', correlationId: id}` // command8.c:1055-1063
    - OCNAME 없음 → `명명 할수 있는 물건이 아닙니다.`, register·마킹·방 전송 0회 // command8.c:1073-1077
    - `name: ''` + OCNAME 있음 → `undefined`(응답 없음), register·마킹·방 전송 0회 // command8.c:1086-1089. 없는 물건 + `name: ''`는 `그런 물건은 없어요.`(대상 판정이 먼저)
    - 같은 이름 물건 여럿 중 `ordinal`로 고르기, 위치는 그대로(`replaceById`)
    - 성공: 본인 `[inventory:updated{items:[view]}, item:renamed]` 순서 // command8.c:1096-1098, 관찰자 1건 `item:renameObserved{actor}`(본인 제외) // command8.c:1100, 관찰자 송신이 본인 반환보다 먼저
    - 투명 행위자를 못 보는 관찰자 건너뜀, DM 투명 관찰자 처리(`actorObservedFor`), 이름이 해석되지 않으면 관찰 통지 생략, 관찰 송신 예외가 본인 응답을 막지 않음(`isolateCall`)
    - 은신(PHIDDN) 행위자: 은신 유지, `world:room` 미송신, 관찰자 통지는 보냄(D14)
    - `isStorableObject` 실패(저장 스키마 밖 문서를 소지품에 심어 재현) → 로그 1회 + `error{internal, '이름을 바꾼 물건을 저장할 수 없습니다'}`, 상태 불변
    - 라이브·방 없음 → `error{internal}`
  - [x] T4.5 — Write failing handler tests for remember steps and responses
    - 대상 없음 → `그런 물건은 없어요.` // command8.c:1120-1125, 방 1001 → `광장에선 기억을 시킬 수 없습니다.` // command8.c:1127-1130, value ≠ 1001 → `그것은 이미 어떤 장소를 기억하고 있습니다.` // command8.c:1132-1135, 거부는 상태·마킹·방 전송 0회
    - 성공 // command8.c:1137-1144: 문서 `value`·`description`·`keys[1]`만 바뀜, 본인 `[inventory:updated, item:remembered]`, 관찰자 `item:rememberObserved{actor}`, 순간이동 금지(RNOTEL) 방에서도 성공(D9)
  - [x] T4.6 — Implement createRenameRememberHandler for both command types
    - 새 `packages/server/src/ws/handlers/renameRemember.ts`(< 220): 한 팩토리가 `item:rename`·`item:remember`를 가른다(forge 선례). 반환 타입은 `CommandHandler`의 `HandlerResult | undefined`(D6). `now` 1회, `resolveLiveScope` → `resolveUnwornTarget(inventory, {kind:'name', query: target, ordinal}, composeCharacterFlags(character, now))` → Story 3 판정 → `isStorableObject` → 한 동기 블록에서 `register({...live, inventory: replaceById(inventory, updated)})` → `markObjectDirty(updated)` → 관찰자(`actorObservedFor` + `isolateCall`) → 본인 응답. 문구는 `RENAME_REMEMBER_TEXT`
  - [x] T4.7 — Add mark-order test with real DirtyTracker for both commands
    - 새 `packages/server/src/ws/handlers/renameRememberMarkOrder.test.ts`(`incinerateMarkOrder.test.ts` 모양): 두 명령 모두 `register` 다음 `markObjectDirty`를 `invocationCallOrder`로 단언, `markObjectDirty` 1회, 실 `DirtyTracker`에 objects 키 정확히 1개(문서 `_id`), 캐릭터 키 0개
  - [x] T4.8 — Add property test for changed fields and rejection side effects
    - 새 `packages/server/src/ws/handlers/renameRemember.property.test.ts`(fast-check): 임의 소지품(OCNAME·value 임의)·지목·이름·방 번호에서 성공이면 대상 문서 하나만 바뀌고(명명: `name`과 비트 43·47만, 기억: `value`·`description`·`keys[1]`만) 다른 문서는 참조까지 같으며 `markObjectDirty` 1회. 거부·무응답이면 register·마킹·방 전송 0회. 응답 이벤트가 모두 `serverEventSchema` 통과
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/ws/renameRememberDeps.test.ts src/ws/handlers/renameRemember.test.ts src/ws/handlers/renameRememberMarkOrder.test.ts src/ws/handlers/renameRemember.property.test.ts` 통과
  - [x] `grep -cE '// command8\.c:(1055|1073|1086|1096|1100|1120|1127|1132|1137)' packages/server/src/ws/handlers/renameRemember.test.ts`가 9 이상
  - [x] `git diff "$MB" -- packages/server/src/ws/handlers/renameRemember.ts packages/server/src/ws/renameRememberDeps.ts | grep -nE '^\+[^+].*(markCharacterDirty|releaseStealth|rng)'`가 출력 0, exit 1
  - [x] 마킹 순서 테스트가 두 명령 모두 `markObjectDirty` 호출 수 1·`invocationCallOrder` 순서·캐릭터 키 0을 단언한다
  - [x] P-L·P-N 출력 없음(`renameRemember.ts` < 220, `renameRememberDeps.ts` < 70, `renameRemember.test.ts` < 390), P-F exit 0(`itemHandlerCommon.ts`·`drop.ts`·`containerContents.ts`·`observerBroadcast.ts`·`inventoryView.ts`·`itemCommandDeps.ts`·`save` 포함), P-T 허용 목록 안
  - [x] P-Q 통과
- **Done**: 8ad3b54ce1e7d88b7a87d30747c7aa57057543b8
- **Commit**: `feat(server): 명명·기억 명령 핸들러와 의존 묶음을 더한다`
  ```
  아이템 명령 의존을 참조 그대로 싣는 묶음과 두 명령을 가르는 핸들러를
  만든다. 미착용 소지품을 찾고 원본 순서로 판정한 뒤 바뀐 물건을 제자리에
  교체하고 물건 문서 한 건만 마킹한다. 빈 이름은 대상·명명 가능 판정 뒤
  응답 없이 끝내고, 같은 방 관찰자에게 알린다.

  Refs #346
  Refs #206
  ```

### [x] Story 5: 명명·기억 명령을 등록하고 실소켓으로 검증한다
- **Type**: tdd
- **Goal**: `renameRemember` 묶음이 있을 때만 두 명령을 등록하고 부팅 조립에 연결해, 실소켓에서 명명(본인·관찰자·저장·재접속)과 기억(저장·`마셔`로 이동)과 광장 거부를 확인한다.
- **Tasks**:
  - [x] T5.1 — Write failing router test for conditional renameRemember registration
    - 새 `packages/server/src/ws/router.renameRemember.test.ts`(`router.forge.test.ts` 모양): 묶음 없으면 `item:rename`·`item:remember` 모두 `unknown_type`, 있으면 핸들러로 디스패치. 빈 이름 명명은 `handled`·`events: []`. `buildGameCommandDeps`가 `renameRemember`를 싣고 `liveRegistry`·`markObjectDirty`가 `wiring.itemDeps`와 `toBe` 동일
  - [x] T5.2 — Register renameRemember handler in router and command registry deps
    - `router.ts`: `import type { ForgeHandlerDeps } from './forgeDeps.js'` 줄 바로 뒤 2줄(`createRenameRememberHandler`·`RenameRememberHandlerDeps` 타입), `  readonly forge?: ForgeHandlerDeps` 줄 바로 뒤 주석 1줄 + `readonly renameRemember?: RenameRememberHandlerDeps`, `forge:make` 등록 블록(`if (deps?.forge !== undefined) { … }`의 닫는 `}`) 바로 뒤 `if (deps?.renameRemember !== undefined) { … }` 블록(한 인스턴스를 두 타입에 등록)
    - `commandRegistryDeps.ts`: `import { assembleForgeDeps } from './forgeDeps.js'` 줄 바로 뒤 1줄, `    forge: assembleForgeDeps(wiring.castDeps, wiring.itemDeps, wiring.objectTemplates),` 줄 바로 뒤 `    renameRemember: assembleRenameRememberDeps(wiring.itemDeps),` 1줄
  - [x] T5.3 — Add live-socket integration test for rename, remember and plaza
    - 새 `packages/server/src/ws/renameRememberLiveWorld.integration.test.ts`(`incinerateLiveWorld.integration.test.ts` 모양, `mongoSocketHarness.testutil.ts` 인자 변경 없음)
    - ① 실템플릿 599(칵테일)의 이름·flags(OCNAME)·keys를 실은 소유 문서를 A에게 시딩 → A `item:rename{target:'칵테일', name:'축배'}` → A 소켓 `inventory:updated` → `item:renamed` 순서, 같은 방 B `item:renameObserved{actor.name: A}` → 연결을 닫고 저장 문서의 `name '축배'`·비트 43 꺼짐·47 켜짐 → 재접속 `inventory:snapshot`의 이름 `축배`
    - ② 실템플릿 640의 필드로 빈 돌을 시딩하고 방 3630(이름 `갈림길`, 실데이터와 같은 번호·이름의 픽스처 방)에서 `item:remember{target:'돌'}` → B `item:rememberObserved` → flush 뒤 저장 문서 `value`·`description`·`keys`가 `loadWorldGraph()` 사물함의 기억된 돌(value 3630)과 같다 → 다른 방으로 옮긴 뒤 `item:drink{target:'초인'}` → `world:room` roomId 3630
    - ③ 방 1001(광장)에서 빈 돌 `item:remember` → `error{rule_rejected, '광장에선 기억을 시킬 수 없습니다.'}`, flush 뒤 저장 문서 value 1001 그대로
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/ws/router.renameRemember.test.ts src/ws/renameRememberLiveWorld.integration.test.ts src/ws/router.forge.test.ts src/ws/forgeLiveWorld.integration.test.ts` 통과
  - [x] 통합 테스트가 `599`·`640`·`3630`을 쓰고 저장 문서를 단언한다(`grep -cE '599|640|3630' packages/server/src/ws/renameRememberLiveWorld.integration.test.ts`가 3 이상)
  - [x] P-A: `git diff --numstat "$MB" -- packages/server/src/ws/router.ts packages/server/src/ws/commandRegistryDeps.ts` 모든 행 둘째 열 0
  - [x] P-L·P-N 출력 없음(`router.ts` ≤ B+10, `commandRegistryDeps.ts` ≤ B+2, 통합 테스트 < 390), P-F exit 0(`plugin.ts`·`liveWorldWiring.ts`·`liveWorldWiringBundle.ts`·`mongoSocketHarness.testutil.ts`·`itemUseSpecialPotion.ts`·`data/world` 포함), P-T 허용 목록 안
  - [x] P-Q 통과
- **Done**: 8d178d588feab0dddc18dfc2bfdbcd5c8bfa6dcd
- **Commit**: `feat(server): 명명·기억 명령을 등록하고 실소켓 통합 테스트를 더한다`
  ```
  명명·기억 묶음이 있을 때만 item:rename·item:remember를 라우터에 등록하고
  부팅 조립에 연결한다. 칵테일 명명의 본인·관찰자 통지와 저장·재접속,
  빈 돌 기억의 저장 값이 사물함의 기억된 돌과 같고 마셔로 그 방에 가는지,
  광장 거부가 문서를 바꾸지 않는지를 실소켓으로 확인한다.

  Refs #346
  Refs #206
  ```

### [x] Story 6: 명명·기억 입력란 해석을 추가한다
- **Type**: tdd
- **Goal**: SOV 입력 `<물건> [#] <이름> 명명`·`<물건> [#] 기억`이 스펙 §3.6 표대로 로컬 거부되거나 와이어 명령으로 가고, 명명은 원문 줄을 원본(:1043-1083)대로 다시 읽어 서수·이름을 정한다.
- **Tasks**:
  - [x] T6.1 — Write failing table tests for interpretRenameCommand
    - 새 `packages/client/src/commandLine/interpretRenameRememberCommand.test.ts`(P-R 규약), 모두 `interpretCommandLine(line)` 경유:
    - N1 // command8.c:1036-1040: `명명`, `검 명명`, `검 2 명명` → 로컬 거부 `어떤 물건을 무슨 이름으로 바꾸고 싶으세요? <물건> [#] <이름> 명명`
    - N3 // command8.c:1051-1053: `검 2 새이름 명명` → `{target:'검', ordinal:2, name:'새이름'}`, `검#2 새이름 명명` → 서수 생략(1)·이름 `새이름`, `검 3검 명명` → 서수 3·이름 `검`, `검 007 x 명명` → 서수 7·이름 `x`
    - N7 // command8.c:1080-1083: `검 3  새 이름  명명` → 이름 `새 이름 `(숫자·공백 건너뜀, 안쪽·끝 공백 보존 — 마지막 공백 앞 공백만), 앞 공백 줄 `  검 x 명명`도 같은 해석
    - 서수 0·100 이상(`검 0 x 명명`, `검 100 x 명명`) → 로컬 거부 `그런 물건은 없어요.`
    - N9 // command8.c:1093-1094: 폭 78·79·80바이트 이름(ASCII·한글·혼합)은 79 안으로 글자 통째 절단
    - 이름이 원문 대소문자 보존(`검 NewName 명명` → `NewName`), 대상은 소문자화된 첫 인자·32자 절단
    - 금지 문자(ZWJ·U+200E)만 있던 이름 → `name: ''`로 송신(D6)
  - [x] T6.2 — Write failing table tests for interpretRememberCommand
    - M1 // command8.c:1114-1118: `기억` → 로컬 거부 `무엇에 이곳의 위치를 기억시키실껀가요? <물건> [#] <이름> 기억`
    - `초인 기억` → `{type:'item:remember', target:'초인'}`, `돌 2 기억` → `ordinal:2`, `돌 100 기억`·`돌 0 기억`처럼 서수 범위 밖 → `그런 물건은 없어요.`(정정 9), 둘째 이후 인자(`돌 새이름 기억`)는 버림
    - 두 동사 결과가 passthrough(`debug:echo`)가 아니다
  - [x] T6.3 — Implement interpretRenameRememberCommand with parseRenameLine
    - 새 `packages/client/src/commandLine/interpretRenameRememberCommand.ts`(< 130): `RENAME_REMEMBER_TEXT`(shared)에서 문구를 가져오고, `parseRenameLine(line)`(마지막 `' '` 앞부분에서 C `isspace` 공백 → 첫 단어 → 공백 건너뛰기, ASCII 숫자면 숫자 열을 서수로 읽고 숫자·공백을 건너뛴 나머지가 이름), 이름 = `truncateLegacyBytes(stripForbiddenNameChars(rawName), ITEM_RENAME_MAX_BYTES)`, 대상 = `truncateTarget(args[0].word)`, 서수 1 생략(`toNameForm`)
    - 동결 `argForms.ts`·`tokenizeCommandLine.ts`는 import만 한다
  - [x] T6.4 — Wire rename branch and moon_set HANDLERS row in interpretCommandLine
    - `interpretCommandLine.ts`: `import { interpretTeachCommand } from './interpretTeachCommand.js'` 줄 바로 뒤 import 1줄, `  if (handlerName === 'ply_aliases') return interpretAliasCommand(parsed, chatHeadOf(line))` 줄 바로 뒤 `  if (handlerName === 'chg_name') return interpretRenameCommand(parsed, line)` 1줄(원문 줄 그대로 넘긴다 — `chatHeadOf`는 끝 공백을 잘라 쓰지 않는다), `  ['del_board', (parsed) => interpretBoardCommand('del_board', parsed)],` 줄 바로 뒤 `  ['moon_set', interpretRememberCommand],` 1행
  - [x] T6.5 — Add property test that rename and remember lines never yield bad_payload
    - 새 `packages/client/src/commandLine/interpretRenameRememberCommand.property.test.ts`(fast-check): 임의 `<단어> [숫자] <이름> 명명` 줄(한글·공백·금지 문자·긴 이름·0·100 이상 숫자 포함)의 결과는 허용 거부 문구 집합(사용법·`그런 물건은 없어요.`) 안이거나 `clientCommandSchema.safeParse`를 통과하는 `item:rename`이고, 그 `name`·`ordinal`이 테스트 안 참조 모델(원문 재해석)과 같다. 이름 정규화(`truncateLegacyBytes(stripForbiddenNameChars(x), 79)`)를 두 번 적용해도 같다. `<단어> [숫자] 기억` 줄도 같은 형태로
- **Completion Criteria**:
  - [x] `pnpm --filter client exec vitest run src/commandLine/interpretRenameRememberCommand.test.ts src/commandLine/interpretRenameRememberCommand.property.test.ts` 통과
  - [x] 기존 입력란 테스트가 수정 없이 통과(`pnpm --filter client exec vitest run src/commandLine`), P-T 출력에 새로 수정된 테스트 파일 없음
  - [x] `grep -cE '// command8\.c:(1036|1051|1080|1093|1114)' packages/client/src/commandLine/interpretRenameRememberCommand.test.ts`가 5 이상
  - [x] P-A: `git diff --numstat "$MB" -- packages/client/src/commandLine/interpretCommandLine.ts` 첫째 열 3, 둘째 열 0
  - [x] P-L·P-N 출력 없음(`interpretRenameRememberCommand.ts` < 130, 테스트 < 250·< 200), P-F exit 0(`oracleVerbTable.ts`·`argForms.ts`·`tokenizeCommandLine.ts`·`composer.ts`·`useComposer.ts` 포함)
  - [x] P-Q 통과
- **Done**: 46c83f71043784c9e461275bb00f5f03aef603fd
- **Commit**: `feat(client): 명명·기억 입력란 해석을 더한다`
  ```
  명명 줄은 원본처럼 원문을 다시 읽어 둘째 단어의 숫자를 서수로, 나머지를
  이름으로 삼고, 이름 금지 문자를 지운 뒤 바이트 폭 79 안으로 자른다. 빈
  이름도 보낸다. 기억 줄은 첫 인자를 지목으로 보낸다. 인자 부족과 와이어가
  받지 못하는 서수만 입력란에서 원문으로 거부한다.

  Refs #346
  Refs #206
  ```

### [x] Story 7: 명명·기억 결과 문구를 표시한다
- **Type**: tdd
- **Goal**: 이벤트 4개가 스펙 §3.7 표의 원문 문구(두 줄은 공백 하나로 잇고, 관찰 둘째 줄의 붙은 이름은 그대로)로 그려진다.
- **Tasks**:
  - [x] T7.1 — Write failing literal tests for describeRenameRememberEvent
    - 새 `packages/client/src/components/describeRenameRememberEvent.test.ts`: `item:renamed` → `이름 명명 되었습니다.` // command8.c:1096-1098, `item:renameObserved` → `철수님이 자신의 물건에 이름을 명명합니다.` // command8.c:1100, `item:remembered` → `당신은 초인의 돌에 이곳의 장소를 기억시킵니다. 초인의 돌이 갑자기 밝은 빛을 내다 다시 투명해 집니다.` // command8.c:1139-1140, `item:rememberObserved` → `철수님이 초인의 돌에 이곳의 장소를 기억시킵니다. 철수님초인의 돌이 갑자기 밝은 빛을 내다 다시 투명해 집니다.` // command8.c:1137-1138, 그 밖 이벤트 → `undefined`
    - `describeEvent` 경유 결과가 같다
  - [x] T7.2 — Implement describeRenameRememberEvent and delegate from describeEvent
    - 새 `packages/client/src/components/describeRenameRememberEvent.ts`(< 60, `describeForgeEvent.ts` 모양, 문구는 `RENAME_REMEMBER_TEXT`)
    - `describeEvent.ts`: `import { describeForgeEvent } from './describeForgeEvent'` 줄 바로 뒤 import 1줄, `  if (forgeText !== undefined) return forgeText` 줄 바로 뒤 2줄
- **Completion Criteria**:
  - [x] `pnpm --filter client exec vitest run src/components/describeRenameRememberEvent.test.ts src/components/describeForgeEvent.test.ts` 통과
  - [x] `grep -nE '철수님초인의 돌이' packages/client/src/components/describeRenameRememberEvent.test.ts` 출력 1줄 이상(D12 붙은 이름 고정)
  - [x] P-A: `git diff --numstat "$MB" -- packages/client/src/components/describeEvent.ts` 첫째 열 3, 둘째 열 0
  - [x] P-L·P-N 출력 없음(`describeEvent.ts` ≤ B+3, `describeRenameRememberEvent.ts` < 60), P-F exit 0(`EventLog.tsx`·`inventoryState.ts`·`wsClient.ts` 포함), P-T 허용 목록 안
  - [x] P-Q 통과
- **Done**: 2f898a3666c90ef41e3ba82d4f703948f7900f5a
- **Commit**: `feat(client): 명명·기억 결과와 관찰 통지 문구를 그린다`
  ```
  명명·기억의 본인 결과와 같은 방 관찰자 통지를 원문 문구로 그린다. 한
  이벤트의 두 줄은 공백 하나로 잇고, 기억 관찰 둘째 줄의 이름에 조사 없이
  붙는 원문은 그대로 둔다.

  Refs #346
  Refs #206
  ```

### [ ] Story 8: 성장·개인 설정 기준 문서를 만들고 프로토콜·동사·저장 문서를 갱신한다
- **Type**: config
- **Goal**: 새 `docs/specs/growth-personal-commands.md`에 명명·기억 절과 §후속 자리를 두고, `transport-protocol.md`·`command-line-verbs.md`·`save-policy.md`를 갱신한다.
- **Tasks**:
  - [ ] T8.1 — Create growth-personal-commands.md with rename and remember sections
    - 새 `docs/specs/growth-personal-commands.md`(< 260): 머리말(이슈 #346 전체의 기준 문서, D15), 구성 요소 표(§3.1), 원본 판정 표 N1~N12·M1~M7(원본 줄 번호), 실데이터 요약(§1.1.3, 단 기억된 돌은 정정한 사실대로 6개이고 2527은 방 이름이 `선희방`으로 바뀐 옛 새김 `은 행`이라고 적는다), 와이어 요약(번호 표기 없음), 서버 흐름(§3.3·§3.4), 마킹 순서(§3.5), 입력란·표시 표(§3.6·§3.7), 원본과의 알려진 차이(§3.9), 검증 파일 목록, 유효한 결정(D1~D17 중 유효 항목)
    - `## 후속 자리` 절: §1.3 후속 토픽 표(직업전환·칭호/칭호삭제/묘사·메모·향상, 먼저 정할 점)와 ONAMED 소비처 `교환`(`command10.c:709-712`) 이식 때 ONAMED 거부를 넣는다는 문장
  - [ ] T8.2 — Update transport-protocol.md constant, last bump and command list
    - 31행 상수 값을 63으로(수정 1줄). 기존 33행 #344 "직전 bump(61 → 62)" 문장은 덮어쓰지 않고 머리만 "그 전 bump"로 고쳐 내려 보존하고(수정 1줄), 그 위에 이 토픽의 "직전 bump(62 → 63, 프로토콜 v63)" 문장(명명·기억 명령·이벤트 4종, 파일 `renameRememberCommands.ts`·`renameRememberEvents.ts`, 상세는 `growth-personal-commands.md`)을 1줄 더한다(정정 8)
    - 명령 목록의 `` - `{ type: 'forge:open', … }` `` 줄(현재 153행) 바로 뒤 `item:rename`·`item:remember` 형태·결과 이벤트·응답 순서·기준 문서 링크 1줄(번호 표기 없음)
    - 하단 bump 요약의 `  - 60→61: #345 …` 줄 바로 뒤 `  - NN-1→NN: #346 …` 1줄
  - [ ] T8.3 — Add verb rows and trim the #346 leftover row in command-line-verbs.md
    - 매핑 표 `` | `newforge` (무기만들기) … `` 행 바로 뒤 `chg_name`(명명, `global.c:384`, `command8.c:1021-1103`)·`moon_set`(기억, `global.c:436`, `command8.c:1105-1147`) 2행(인자 규칙·로컬 거부·와이어 명령, 링크 `growth-personal-commands.md`)
    - 남는 passthrough 표 `| #346 성장·개인 설정 | …` 행에서 `` `chg_name`(명명), `` 와 `` , `moon_set`(기억) `` 만 지운다(수정 1줄)
  - [ ] T8.4 — Add rename and remember row to save-policy mark order table
    - 마킹 순서 표의 `| 대장간 제련·무기만들기(#345) | …` 행 바로 뒤 `| 명명·기억(#346) | markObjectDirty(바뀐 문서) 1회. 캐릭터 마킹·툼스톤 없음(제자리 교체, 문서 한 건 write라 중간 상태가 없다, growth-personal-commands.md §마킹 순서) |` 1행
- **Completion Criteria**:
  - [ ] `grep -nE '^## (명명|기억|후속 자리)' docs/specs/growth-personal-commands.md` 출력에 명명·기억 절과 `## 후속 자리`가 있다
  - [ ] `grep -cE 'command8\.c:(1036|1055|1073|1086|1093|1100|1114|1120|1127|1132|1137|1142)' docs/specs/growth-personal-commands.md`가 12 이상
  - [ ] `grep -nE 'chg_name|moon_set' docs/specs/command-line-verbs.md` 출력이 매핑 표 2행뿐이다(남는 passthrough 표 행에 없음)
  - [ ] `grep -nE '명명·기억\(#346\)' docs/specs/save-policy.md` 출력 1줄
  - [ ] P-A: `git diff --numstat "$MB" -- docs/specs/transport-protocol.md` 첫째·둘째 열 5·2(정정 8), `docs/specs/command-line-verbs.md` 3·1, `docs/specs/save-policy.md` 1·0
  - [ ] `git diff "$MB" -- docs/specs/transport-protocol.md | grep -nE '^\+[^+].*item:rename.*\(v[0-9]{2}\)'`가 출력 0, exit 1
  - [ ] P-G 번호 표기 검사 출력 0, exit 1. P-L(`transport-protocol.md` ≤ B+8, `command-line-verbs.md` ≤ B+3, `save-policy.md` ≤ B+1)·P-N(`growth-personal-commands.md` < 260) 출력 없음, P-F exit 0, P-T 허용 목록 안
  - [ ] P-Q 통과
- **Commit**: `docs(specs): 성장·개인 설정 기준 문서를 만들고 명명·기억을 기록한다`
  ```
  이슈 전체가 쓸 새 기준 문서에 명명·기억의 원본 판정 표, 서버 흐름, 마킹
  순서, 입력란·표시, 원본과의 차이와 후속 갈래 표를 둔다. 동사 매핑 두 행을
  더하고 남는 passthrough 표에서 두 동사를 지우며, 프로토콜 문서에 명령·
  이벤트와 번호 변경을, 저장 정책 마킹 순서 표에 한 행을 더한다.

  Refs #346
  Refs #206
  ```

## 스펙과 다르게 판단한 점

1. **`stripForbiddenNameChars` export 자리**: 스펙 §3.8의 `index.ts` 자리는 `forgeEvents.js` 블록 뒤 "새 export 블록 2개"다. 클라이언트가 `shared/protocol`에서 이 함수를 가져오려면 export가 하나 더 필요하다. 기존 `chatText.js` export 블록(21-26행)을 고치면 P-A 예외가 생기므로, 같은 스펙 자리에 `export { stripForbiddenNameChars } from './chatText.js'` 1줄을 더한다. 줄 수는 스펙 상한 B+24 안이다.
2. **이벤트 전체 표 테스트의 N을 스펙보다 좁게 잡음**: 실제 파일을 보고 `errorLifetime.test.ts`는 B+4(스펙 B+6), `combatLogFilter.test.ts`는 B+15(스펙 B+30)로 산정했다. 두 배열에 주석을 달지 않고, FIXTURES 관찰 견본은 Prettier가 4줄로 접는 최악값으로 셌다. 나머지 파일은 스펙 상한을 그대로 쓴다.
3. **동결 목록 보강**: 스펙 §3.10이 동결이라고 적은 `mongoSocketHarness.testutil.ts`를 P-F 경로 목록에 넣었다. #344의 새 파일은 MB에 없을 수 있어 `git diff --exit-code` 경로 대신 이름 grep으로 본다.
4. **실소켓 통합 ②의 방 R**: 스펙은 "방 R"이라고만 적었다. 실데이터 대조가 되도록 실데이터와 같은 번호·이름(3630 `갈림길`)의 픽스처 방을 쓰고, 저장 문서를 `loadWorldGraph()` 사물함의 기억된 돌(value 3630)과 비교한다. 대상 지목은 기억 전 `돌`, 기억 뒤 `초인`이다(§1.1.2 끝 주).
5. **추가 테스트 파일**: 스펙 §3.10에 이름이 없는 `renameRememberCommands.property.test.ts`(shared 스키마 property), `handlers/renameRemember.testutil.ts`(공용 픽스처), `handlers/renameRemember.property.test.ts`(server property), `interpretRenameRememberCommand.property.test.ts`(client property)를 둔다. shared의 `stripForbiddenNameChars` 멱등 property는 스펙대로 `chatText.test.ts`의 새 `describe` 블록에 둔다. 모두 400줄 미만이다.
6. **명명 분기에 넘기는 원문**: 스펙은 "원문 줄과 함께 부른다"고만 적었다. 기존 `chatHeadOf`는 동사 앞부분을 trim해 이름 끝 공백(원본은 마지막 공백 앞 공백을 남긴다)을 지우므로, 분기는 `line` 자체를 넘기고 `parseRenameLine`이 마지막 `' '`로 직접 나눈다.
7. **실데이터 기억된 돌 정정(구현 중 발견, hub 승인)**: 스펙 §1.1.3·§3.10·D10과 이 계획 초안은 기억된 돌을 5개로 적었으나 실제 `data/world`는 6개다(3200 사물함 3630·8102, 3217 황금보관함 3173 ×3, 3446 신발장 2527). 2527 돌은 `은 행`을 새겼지만 현재 방 2527 이름은 `선희방`이라 `rememberRoom` 대조가 성립하지 않는다. T3.4는 6개를 단언하고, 현재 방 이름과 일치하는 5개만 `rememberRoom`과 대조하며, 2527은 형식만 대조한다. 스펙은 고치지 않고 기준 문서(Story 8)와 PR 본문의 계획 정정 목록에 사실대로 적는다.
8. **develop 병합과 재번호(구현 중, hub 지시)**: Story 5 뒤 peek-steal-skills(#376, PROTOCOL 62)가 develop에 먼저 병합되어 `git merge origin/develop`으로 병합하고 63으로 다시 매겼다(병합 커밋에서 version.ts 이력 62·63 두 항목 보존, version.test.ts·index.test.ts 63). MB는 c51d316d로 바뀌었고 `line-baseline.txt`의 B를 새 MB에서 다시 쟀다. `transport-protocol.md`는 #344의 62 "직전 bump" 문장을 덮어쓰지 않고 "그 전 bump"로 내려 보존한 뒤 63 "직전 bump" 문장을 1줄 더하므로 P-A 기대값이 첫째 열 5·둘째 열 2다.
9. **T6.2 서수 범위 밖 예시(구현 중 발견)**: 초안의 `100.돌 기억`은 토크나이저(원본 parse와 같다)가 서수 없는 한 단어로 읽어 거부 사례가 아니다. 같은 의도(서수 범위 밖 거부)를 `돌 100 기억`·`돌 0 기억`으로 단언한다. 또 `interpretCommandLine.ts`의 import는 함수 이름을 나열하면 printWidth 100을 넘어 Prettier가 여러 줄로 접으므로 `import * as renameRemember from './interpretRenameRememberCommand.js'` 한 줄로 두어 추가 3줄을 지킨다.
