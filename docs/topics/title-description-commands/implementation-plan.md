# Implementation Plan: title-description-commands

## Overview

이슈 #346의 갈래 D로 `칭호`(원본 `set_title`, alias.c:322-351)·`칭호삭제`(`clear_title`, alias.c:353-370)·`묘사`(`description`, command12.c:463-498)를 옮기고, 원본이 칭호를 그리던 네 화면(누구 상세·사용자검색·건강·정보)과 묘사를 그리던 두 화면(건강·봐 사람·자신)에 값을 연결한다. 캐릭터 문서에 선택 필드 `title`·`description`을 더하되 `schemaVersion`은 8 그대로 둔다(D2). 새 명령 넷(`character:showTitle`·`character:setTitle`·`character:clearTitle`·`character:setDescription`)과 이벤트 둘(`character:title`·`character:described`)을 더하고, 기존 결과 이벤트 넷(누구 접속자·사용자검색·건강·정보)에 선택 키 `title?`을 더하므로 `PROTOCOL_VERSION`을 merge-base + 1로 올린다(D16). 묘사는 기존 `description` 자리에 서버가 값을 채울 뿐 와이어를 바꾸지 않는다(D10). 입력란은 원문 줄을 받아 길이·금지 문자를 와이어 앞에서 처리해 정상 줄이 `bad_payload`를 만들지 않게 한다(D4·G5). Story 순서는 와이어(shared + 클라이언트 분류 표) → 저장 필드 → 칭호 그리기 → 서버 순수 규칙 → 핸들러 → 표시 채우기 → 등록·실소켓 → 입력란 → 표시 → 기준 문서이고, 커밋마다 build·type-check·lint·test가 통과하도록 나눴다.

## Spec Reference
> Based on: `docs/topics/title-description-commands/spec.md` (develop b0291fe9, D1~D20, Open Questions 없음)

## Prerequisites

모든 Story가 아래 정의를 쓴다. 명령은 zsh에서 그대로 돌아가게 썼다. 도구에 넘기는 glob 인자를 쓰지 않고, pathspec 마법은 작은따옴표로 감쌌다.

**P-0 merge-base**: `git fetch origin develop` 뒤 `MB=$(git merge-base HEAD origin/develop)`. 각 Story의 검사 전에 다시 계산한다. develop을 병합하면(P-M) MB가 바뀌므로 P-L 기준값 B를 새 MB에서 다시 잰다.

**P-S 삽입 자리**: 스펙 §3.8 표의 행 번호는 develop 00aafe65 기준이고, 이 계획 작성 시점(b0291fe9, 코드 변경 없음)에 실제 파일을 읽어 모두 같음을 확인했다. 자리는 **행 번호가 아니라 앵커 줄 내용**으로 찾는다. 각 Task에 앵커 줄을 그대로 적었다. 모든 자리는 병행 `offline-memo-notes`의 삽입 지점(명명·기억 항목 바로 뒤, 입력란 `chg_name` 분기 바로 뒤)과 변경되지 않은 줄 둘 이상 떨어져 있다.

**P-M develop 병합(Story 경계에서만)**: develop 병합은 Story 커밋이 끝나고 다음 Story의 첫 편집 전에만 한다. 작업 트리는 깨끗해야 한다(허용 예외: 직전 Story의 진행 표시가 남은 `docs/topics/title-description-commands/implementation-plan.md`). Story 진행 도중(첫 편집 뒤·커밋 전)에는 병합하지 않는다.
1. `git fetch origin develop`, `git rev-list --count HEAD..origin/develop`이 0이면 병합하지 않는다.
2. `git merge --no-commit origin/develop`. 충돌은 아래 규칙으로 푼다.
   - `version.ts`·`version.test.ts`·`index.test.ts`·`transport-protocol.md` — P-V 재번호 절차.
   - `command-line-verbs.md` 남는 passthrough 표 `| #346 성장·개인 설정 | …` 행: 최종 형태는 이 토픽의 세 handler(`set_title`·`clear_title`·`description`)와 develop에 이식된 다른 handler(예: `memo`)가 모두 빠진 행이다.
   - `growth-personal-commands.md`: develop 쪽 절과 행을 develop 원문대로 둔다. 이 토픽의 `## 칭호·묘사` 절은 `## 후속 자리` 바로 앞(develop이 더한 절 뒤)에 두고, §후속 표에서는 이 토픽 행(`title-description-commands`)만 이 토픽 내용으로 둔다.
   - 그 밖의 공유 파일(`commands.ts`·`events.ts`·`index.ts`·`router.ts`·`interpretCommandLine.ts`·`describeEvent.ts`·분류 표·`persistence.md`): 두 쪽 줄을 모두 남긴다.
3. **#62 전수 표 행**: `git cat-file -e origin/develop:packages/client/src/components/streamChannel.test.ts`가 exit 0이고 이 토픽 브랜치에 아직 두 행이 없으면, 그 파일의 `EXPECTED`에서 `  'progress:classChanged': 'game',` 줄 바로 뒤에 `  'character:title': 'game',`·`  'character:described': 'game',` 2행을 더한다(그 줄이 없으면 `'progress:` 항목 묶음의 마지막 줄 뒤). `streamChannel.ts`는 고치지 않는다. 이 시점부터 이 파일은 P-L(N 2)·P-A(삭제 0)·P-T(허용) 대상이다.
4. `pnpm build && pnpm type-check && pnpm lint && pnpm test` 통과를 확인한 뒤 커밋한다. 커밋 메시지는 `chore: develop을 병합한다`, 본문에 재번호(예: 프로토콜 번호를 develop + 1로 다시 매김)·#62 행 추가 여부를 한 줄씩 적고 끝에 `Refs #346`·`Refs #206`.
5. P-0으로 MB를 다시 계산하고, `line-baseline.txt`의 B 열을 새 MB에서 다시 재서 덮어쓴다(N 열은 그대로). 그 뒤 P-A·P-B(Story 10 이후)·P-F·P-G·P-L·P-N·P-T를 모두 다시 돌린다.
- **필수 병합 시점**: Story 10 시작 전에는 1단계를 반드시 실행한다(문서가 최종 번호를 적도록). Story 10 커밋 뒤에도 develop이 앞서면 같은 절차로 병합한다.

**P-V 프로토콜 번호(D16)**: `PROTOCOL_VERSION`은 `BASE_V + 1`이다. `BASE_V`는 MB의 값이다 — `git show "$MB":packages/shared/src/protocol/version.ts | grep -E 'PROTOCOL_VERSION = '`. 이 계획 시점 develop은 64이므로 지금은 65이다. 병행 `offline-memo-notes`도 65로 구현한다.
- 규칙: 나중에 병합되는 쪽이 develop을 병합(P-M)한 뒤 develop 값 + 1로 다시 매긴다(`offline-memo-notes`가 먼저 병합되면 이 토픽은 develop 65 + 1).
- 숫자를 쓰는 곳은 아래 네 파일뿐이다. 재번호 때 고칠 곳:
  - `packages/shared/src/protocol/version.ts` — `export const PROTOCOL_VERSION = NN` 1줄(b0291fe9 81행), 이 토픽이 더한 이력 항목의 머리 `NN — title-description-commands:`와 문장 안 "병합 직전 develop 값(BASE_V)". develop에서 들어온 이력 항목은 그대로 두고 이 토픽 항목을 그 **뒤**에 번호 순서로 둔다.
  - `packages/shared/src/protocol/version.test.ts` — 5행 테스트 이름 `현재 와이어 프로토콜 버전은 NN이다`, 6행 `toBe(NN)`
  - `packages/shared/src/protocol/index.test.ts` — 97행 `expect(PROTOCOL_VERSION).toBe(NN)`(98행 `COMMAND_ID_MAX`의 64는 프로토콜 번호가 아니라 고치지 않는다)
  - `docs/specs/transport-protocol.md`(Story 10 이후에만) — 31행 `` **`version.ts`** — `PROTOCOL_VERSION = NN` `` 문장, 이 토픽이 더한 상단 `- 직전 bump(NN-1 → NN, 프로토콜 vNN)` 행, 하단 bump 요약의 이 토픽 항목 `  - NN-1→NN: #346 …`
- **상단 bump 행 갱신 규칙(이력 보존)**: 기존 `- 직전 bump(…)` 행은 **덮어쓰지 않는다**. 그 행 맨 앞의 `직전` 한 단어만 `그 전`으로 바꾸고(나머지 글자는 develop 원문 그대로), 이 토픽의 새 `- 직전 bump(…)` 행을 그 **바로 위**에 더한다. 재번호 병합에서 상단이 충돌하면: develop 쪽 행을 모두 develop 원문대로 둔 뒤, develop의 `직전` 행만 `그 전`으로 단어를 바꾸고, 이 토픽 행을 새 번호(develop + 1)로 고쳐 그 위에 둔다. 하단 요약은 항목을 번호 순서로 둔다.
- **상단 bump 행 검사(P-B)** — 세 줄 모두 `OK`를 출력해야 한다:

  ```bash
  base=$(git show "$MB":docs/specs/transport-protocol.md | grep -cE '^- (직전|그 전) bump\(')
  cur=$(grep -cE '^- (직전|그 전) bump\(' docs/specs/transport-protocol.md)
  [ "$cur" -eq $((base+1)) ] && echo OK || echo "BUMP-COUNT $cur != $((base+1))"
  [ "$(grep -cE '^- 직전 bump\(' docs/specs/transport-protocol.md)" -eq 1 ] && echo OK || echo "LAST-BUMP not unique"
  prev=$(git show "$MB":docs/specs/transport-protocol.md | grep -E '^- 직전 bump\(' | sed 's/^- 직전 bump/- 그 전 bump/')
  grep -nE '^- (직전|그 전) bump\(' docs/specs/transport-protocol.md | sed -n '2p' | cut -d: -f2- | grep -Fxq -- "$prev" && echo OK || echo "PREV-BUMP lost or moved"
  ```

  (첫 줄: 행 수가 MB보다 정확히 1 많다. 둘째 줄: `직전` 행은 하나다. 셋째 줄: 둘째 bump 행이 MB의 `직전` 행에서 맨 앞 단어만 바꾼 원문이다 — 새 행이 그 바로 위에 있다.)
- 재번호 뒤에는 P-M 5단계를 따른다.
- 다른 문서, 코드 주석, `titleDescription*.ts` 주석, `growth-personal-commands.md`, `transport-protocol.md`의 명령·이벤트 줄에는 `(vNN)` 같은 번호 표기를 쓰지 않는다. 커밋 제목에도 버전 숫자를 쓰지 않는다.

**P-L 줄 수 상한 기준값**: Story 1의 첫 편집 전에 `docs/_local/topics/title-description-commands/line-baseline.txt`(git-ignored, 커밋하지 않음)에 `<경로> <B> <N>` 형식으로 아래 파일마다 한 줄씩 기록한다. B는 MB에서 실측한다 — `git show "$MB":<경로> | wc -l | tr -d ' '`. 참고 B는 이 계획 작성 때 실제 파일을 읽어 잰 값(b0291fe9, 스펙 §3.8 표와 모두 같음)이다. N은 스펙 §3.8 상한을 그대로 쓴다. 스펙 표에 없는 파일(표 끝 넷)과 `combatLogFilter.test.ts`의 N은 이 계획이 정했다(아래 "스펙과 다르게 판단한 점" 1·2).

| 경로 | 참고 B | N | N 근거 |
|---|---|---|---|
| `packages/shared/src/protocol/commands.ts` | 755 | 6 | import 1 + union 주석 1 + 4 |
| `packages/shared/src/protocol/events.ts` | 765 | 4 | import 1 + union 주석 1 + 2 |
| `packages/shared/src/protocol/index.ts` | 388 | 24 | export 블록 셋(명령·이벤트·`playerTitle`) |
| `packages/shared/src/protocol/version.ts` | 81 | 4 | ` *` 1 + 이력 3줄, 상수는 수정 |
| `packages/shared/src/protocol/version.test.ts` | 13 | 0 | 수정 2줄 |
| `packages/shared/src/protocol/index.test.ts` | 129 | 0 | 수정 1줄 |
| `packages/shared/src/protocol/infoEvents.ts` | 226 | 4 | import 1 + 필드 2 |
| `packages/shared/src/protocol/infoSheetEvents.ts` | 93 | 4 | import 1 + 필드 2, 주석 1줄 수정 |
| `packages/shared/src/schema/character.ts` | 215 | 6 | import 1 + 주석 2 + 필드 2 |
| `packages/server/src/ws/router.ts` | 538 | 8 | import 1 + 등록 블록 7 |
| `packages/server/src/ws/handlers/infoWhoCommand.ts` | 91 | 4 | import 1 + spread 2 |
| `packages/server/src/ws/handlers/infoSheetCommand.ts` | 184 | 4 | import 1 + spread 2, 수정 2줄 |
| `packages/server/src/ws/handlers/infoLook.ts` | 314 | 2 | import 1, 수정 3줄 |
| `packages/client/src/commandLine/interpretCommandLine.ts` | 167 | 3 | import 1 + 분기 2 |
| `packages/client/src/components/describeEvent.ts` | 730 | 3 | import 1 + 분기 2 |
| `packages/client/src/components/describeWhoEvent.ts` | 121 | 3 | 수정 3줄 |
| `packages/client/src/components/describeStatusSheet.ts` | 126 | 3 | 수정 3줄 |
| `packages/client/src/components/combatLogFilter.ts` | 193 | 3 | 주석 1 + 2행 |
| `packages/client/src/transport/errorLifetime.ts` | 276 | 3 | 주석 1 + 2행 |
| `packages/client/src/transport/errorLifetime.test.ts` | 243 | 2 | `CLEARING_TYPES` 2행 |
| `packages/client/src/components/combatLogFilter.test.ts` | 645 | 11 | `EXPECTED` 2 + `FIXTURES` 9(아래 산정, 스펙 B+10에서 1 늘림) |
| `docs/specs/transport-protocol.md` | 942 | 10 | 새 직전 행 1 + 명령 1 + 이벤트 1 + `info:result` 하위 줄 1 + 요약 1, 수정 2줄 |
| `docs/specs/command-line-verbs.md` | 190 | 3 | 매핑 표 3행, 수정 1줄 |
| `docs/specs/persistence.md` | 214 | 2 | 필드 표 2행 |
| `docs/specs/info-commands.md` | 401 | 4 | 값 표 1행, 수정 5줄 |
| `packages/server/src/world/markCharacterDirty.test.ts` | 658 | 2 | 계획 추가 — `EXPECTED_KEYS` 2행 |
| `docs/specs/growth-personal-commands.md` | 363 | 170 | 계획 추가 — `## 칭호·묘사` 절, 수정 1줄 |
| `docs/specs/command-aliases.md` | 231 | 0 | 계획 추가 — D16 행 수정 1줄 |
| `packages/client/src/components/streamChannel.test.ts` | MB에 있을 때만 실측 | 2 | P-M 3단계 — 있을 때만 기록 |

이벤트 전체 표 테스트 N 산정(실제 파일 확인, b0291fe9):
- `errorLifetime.test.ts`: 두 새 이벤트는 모두 해제(true)라 `CLEARING_TYPES`의 `  'progress:classChanged',`(38행) 바로 뒤 `  'character:title',`·`  'character:described',` 2행 = **2**. `NON_CLEARING_TYPES`에는 더하지 않는다.
- `combatLogFilter.test.ts`: `EXPECTED`의 `  'progress:classChanged': false,`(100행) 바로 뒤 2행. `FIXTURES`의 `  'progress:classChanged': { type: 'progress:classChanged' },`(495행) 바로 뒤 견본 2개. `character:title` 견본은 필수 키가 여섯(`type`·`change`·`name`·`class`·`level`·`title`)이라 가장 짧게 써도 한 줄이 printWidth 100을 넘어(약 107자) Prettier가 여는 줄 + 키 6줄 + 닫는 줄 = **8줄**로 펼친다. `character:described` 견본은 한 줄(약 75자) = 1. 합계 2 + 9 = **11**.

상한 검사(출력 없음이 통과):

```bash
while read p b n; do c=$(wc -l < "$p" | tr -d ' '); [ "$c" -le $((b+n)) ] || echo "OVER $p $c > $((b+n))"; done < docs/_local/topics/title-description-commands/line-baseline.txt
```

바꾼 기존 코드 파일은 모두 800줄 미만이어야 한다 — `while read p b n; do c=$(wc -l < "$p" | tr -d ' '); [ "$c" -lt 800 ] || echo "800+ $p $c"; done < docs/_local/topics/title-description-commands/line-baseline.txt`의 출력이 `docs/specs/transport-protocol.md` 한 줄뿐이다(이미 800줄 이상이라 B+N만 본다).

**P-N 새 파일 크기**: `git diff --name-only --diff-filter=A "$MB"`가 나열한 새 파일은 테스트 포함 모두 400줄 미만이고 아래 개별 상한(코드 파일은 스펙 §3.1, 테스트는 이 계획이 정함)을 따른다. 검사 전에 새 파일을 `git add`(또는 `git add -N`)로 색인에 올린다.

| 파일 | 상한 |
|---|---|
| `packages/shared/src/protocol/titleDescriptionCommands.ts` | < 120 |
| `packages/shared/src/protocol/titleDescriptionCommands.test.ts` | < 250 |
| `packages/shared/src/protocol/titleDescriptionCommands.property.test.ts` | < 150 |
| `packages/shared/src/protocol/titleDescriptionEvents.ts` | < 60 |
| `packages/shared/src/protocol/titleDescriptionEvents.test.ts` | < 120 |
| `packages/shared/src/schema/character.titleDescription.test.ts` | < 150 |
| `packages/shared/src/naming/playerTitle.ts` | < 90 |
| `packages/shared/src/naming/playerTitle.test.ts` | < 200 |
| `packages/shared/src/naming/playerTitle.property.test.ts` | < 150 |
| `packages/server/src/character/titleDescription.ts` | < 90 |
| `packages/server/src/character/titleDescription.test.ts` | < 200 |
| `packages/server/src/ws/handlers/titleDescription.ts` | < 140 |
| `packages/server/src/ws/handlers/titleDescription.test.ts` | < 300 |
| `packages/server/src/ws/handlers/titleDescription.markOrder.test.ts` | < 150 |
| `packages/server/src/ws/handlers/titleDescription.property.test.ts` | < 200 |
| `packages/server/src/ws/handlers/infoCommand.titleDescription.test.ts` | < 300 |
| `packages/server/src/ws/router.titleDescription.test.ts` | < 120 |
| `packages/server/src/ws/titleDescriptionLiveWorld.integration.test.ts` | < 390 |
| `packages/client/src/commandLine/interpretTitleDescriptionCommand.ts` | < 120 |
| `packages/client/src/commandLine/interpretTitleDescriptionCommand.test.ts` | < 300 |
| `packages/client/src/commandLine/interpretTitleDescriptionCommand.property.test.ts` | < 150 |
| `packages/client/src/components/describeTitleDescriptionEvent.ts` | < 50 |
| `packages/client/src/components/describeTitleDescriptionEvent.test.ts` | < 120 |
| `packages/client/src/components/describeWhoEvent.title.test.ts` | < 150 |
| `packages/client/src/components/describeStatusSheet.title.test.ts` | < 150 |

```bash
git diff --name-only --diff-filter=A "$MB" | while read f; do c=$(wc -l < "$f" | tr -d ' '); [ "$c" -lt 400 ] || echo "BIG $f $c"; done
```

개별 상한은 Story마다 그 Story가 만든 파일을 `wc -l`로 확인한다.

**P-A 추가 전용 검사**: 공유 파일은 P-S 자리에 항목만 더한다. `git diff --numstat "$MB" -- <파일>`의 **둘째 열(삭제 줄 수)** 로 본다. 둘째 열은 0이어야 하고, 아래 예외만 정해진 값이다.

| 파일 | 기대 삭제(=수정) 줄 수 | 내용 | Story |
|---|---|---|---|
| `packages/shared/src/protocol/version.ts` | 1 | 상수 줄 | 1 |
| `packages/shared/src/protocol/version.test.ts` | 2 | 테스트 이름·`toBe` | 1 |
| `packages/shared/src/protocol/index.test.ts` | 1 | 97행 `toBe` | 1 |
| `packages/shared/src/protocol/infoSheetEvents.ts` | 1 | 31행 건강 머리 주석 "(D6)" 문장 | 6 |
| `packages/server/src/ws/handlers/infoSheetCommand.ts` | 2 | 111행 `description: ''`, 91행 `buildHealthResult` JSDoc의 "묘사는 영속 필드가 생길 때까지 빈 문자열이다" | 6 |
| `packages/server/src/ws/handlers/infoLook.ts` | 3 | 220·241행 `description: ''`, 230행 `playerResult` JSDoc "사람 묘사는 빈 문자열이다(스펙 D4)" | 6 |
| `packages/client/src/components/describeWhoEvent.ts` | 3 | 15행 import(`levelTitle` → `displayTitle`), 62행 `wideRow` 칭호, 119행 `describeWhois` 칭호 | 9 |
| `packages/client/src/components/describeStatusSheet.ts` | 3 | 9행 import, 87행 건강 첫 줄, 102행 정보 `[칭  호]` | 9 |
| `docs/specs/transport-protocol.md` | 2 | 31행 상수 문장, 기존 `- 직전 bump(` 행의 첫 단어 | 10 |
| `docs/specs/command-line-verbs.md` | 1 | 143행 `#346 성장·개인 설정` 행에서 세 handler 제거 | 10 |
| `docs/specs/info-commands.md` | 5 | 187행 `description`(건강) 값, 306행 "사용자 지정 칭호(`ply_titles`)… 재현하지 않는다", 323행 "묘사는 빈 문자열…칭호는 늘 직업·레벨 칭호다", 367행 L-D4, 389행 H-D6 | 10 |
| `docs/specs/command-aliases.md` | 1 | 193행 D16 칭호 분리 | 10 |
| `docs/specs/growth-personal-commands.md` | 1 | §후속 표 `title-description-commands` 행 | 10 |

삭제 0이어야 하는 기존 파일: `commands.ts`·`events.ts`·`index.ts`·`infoEvents.ts`·`character.ts`·`router.ts`·`infoWhoCommand.ts`·`interpretCommandLine.ts`·`describeEvent.ts`·`combatLogFilter.ts`·`errorLifetime.ts`·`errorLifetime.test.ts`·`combatLogFilter.test.ts`·`markCharacterDirty.test.ts`·`persistence.md`·(P-M 3단계 이후) `streamChannel.test.ts`.

PostToolUse 훅의 Prettier가 기존 파일 전체를 다시 포맷하면 P-A 삭제 열이 늘어난다. 기존 파일에 `prettier --write`를 파일 단위로 돌리지 않는다. 바꾼 줄만 손으로 맞추고, 훅이 다른 줄을 바꾸었으면 `git diff "$MB" -- <파일>`로 확인해 그 줄을 MB 내용으로 되돌린다. 새 파일은 전체 포맷해도 된다.

**P-F 동결 검사(스펙 §3.8, §3.10)**: 아래 명령이 exit 0이고 출력이 없다. 디렉토리 경로(`packages/server/src/info`·`data/world`)와 pathspec 마법 세 개(작은따옴표) 말고는 파일 경로를 모두 적었다.

```bash
git diff --exit-code "$MB" -- packages/server/src/repo/characterBackfill.ts packages/server/src/repo/characterSchemas.ts packages/server/src/world/markCharacterDirty.ts packages/server/src/world/liveCharacterEntry.ts packages/server/src/ws/commandRegistryDeps.ts packages/server/src/ws/liveWorldWiring.ts packages/server/src/ws/liveWorldWiringBundle.ts packages/server/src/ws/infoDeps.ts packages/server/src/ws/handlers/options.ts packages/server/src/ws/handlers/aliases.ts packages/server/src/ws/handlers/infoCommand.ts packages/server/src/ws/handlers/renameRemember.ts packages/server/src/ws/handlers/classChange.ts packages/server/src/info packages/server/src/ws/mongoSocketHarness.testutil.ts packages/server/src/ws/wsTestClient.testutil.ts packages/server/src/world/characterFixtures.testutil.ts packages/shared/src/protocol/chatText.ts ':(glob)packages/shared/src/protocol/renameRemember*' ':(glob)packages/shared/src/protocol/classChange*' packages/shared/src/protocol/aliasCommands.ts packages/shared/src/protocol/payloads.ts packages/shared/src/naming/characterLabels.ts packages/shared/src/naming/legacyByteWidth.ts packages/client/src/App.tsx packages/client/src/components/EventLog.tsx packages/client/src/components/describeLookEvent.ts packages/client/src/components/legacyPad.ts packages/client/src/components/streamChannel.ts packages/client/src/commandLine/oracleVerbTable.ts packages/client/src/commandLine/tokenizeCommandLine.ts packages/client/src/commandLine/resolveVerb.ts ':(glob)packages/client/src/commandLine/composer*.ts' packages/client/src/commandLine/useComposer.ts packages/client/src/commandLine/interpretRenameRememberCommand.ts packages/client/src/transport/wsClient.ts data/world docs/specs/save-policy.md
```

**P-T 기존 테스트 파일 수정 허용 목록**:
- 스펙 §3.8이 허용한 것(그대로 옮김): `packages/shared/src/protocol/version.test.ts`(:5-6)·`packages/shared/src/protocol/index.test.ts`(:97, 번호 단언), `packages/client/src/transport/errorLifetime.test.ts`(`CLEARING_TYPES`), `packages/client/src/components/combatLogFilter.test.ts`(`EXPECTED`·`FIXTURES`), 병합 순서에 따라 `packages/client/src/components/streamChannel.test.ts`(`EXPECTED`에 새 이벤트마다 `'<type>': 'game'` 1행, P-M 3단계 이후에만).
- 계획 추가(확정 전 확인 필요, "스펙과 다르게 판단한 점" 1): `packages/server/src/world/markCharacterDirty.test.ts`의 `스키마 드리프트 가드` `EXPECTED_KEYS`에 `'description'`·`'title'` 2행(정렬 위치, 삭제 0).
- 그 밖의 기존 `*.test.ts`·`*.test.tsx`·`*.testutil.ts`는 diff 0이다 — `git diff --name-only --diff-filter=M "$MB" | grep -E '\.(test|testutil)\.'`의 출력이 위 경로의 부분집합이어야 한다. 칭호·묘사 표시 단언은 새 테스트 파일에 둔다. 수정한 파일과 사유는 PR 본문에 적는다(스펙 §3.8).

**P-X 목록 밖 기존 테스트가 깨질 때(정지 규칙)**: P-Q 또는 Story의 vitest 명령에서 P-T 허용 목록 밖 기존 테스트 파일의 테스트가 실패하면 —
1. 그 테스트 파일을 고치지 않는다. 테스트를 통과시키려고 운영 코드의 기존 동작(기존 픽스처의 결과·키 집합·문구)을 바꾸지 않는다.
2. Story를 커밋하지 않고 멈춘다. 사용자에게 실패한 파일 경로, 테스트 이름, 실패 메시지(기대값·실제값), 원인으로 보이는 이 Story의 변경 줄을 보고한다.
3. 사용자가 스펙·계획의 허용 목록을 고치기로 정하면(P-T·P-A·P-L 표를 함께 고친 뒤) 재개한다.
- 기대 근거: 기존 픽스처에는 `title`·`description` 키가 없으므로 `titleField`는 `{}`, `emittedDescription`은 `''`를 돌려 기존 결과·`toEqual` 단언이 그대로다(스펙 §3.5). 이 규칙이 발동하면 그 기대가 틀렸다는 뜻이다.

**P-G 추가 줄 한정 grep**: 완료 기준의 문구·번호 grep은 develop 기존 줄의 오탐을 피하려고 `git diff "$MB"`의 추가 줄(`^\+[^+]`)로 한정하고 `grep -E`를 쓴다. 새 파일은 검사 전에 색인에 올려 diff에 보이게 한다(P-N). 일치 없음이 기대인 검사는 "출력 0, exit 1"이 통과다. 번호 표기 부재 검사:

```bash
git diff "$MB" -- . ':(exclude)packages/shared/src/protocol/version.ts' ':(exclude)packages/shared/src/protocol/version.test.ts' ':(exclude)packages/shared/src/protocol/index.test.ts' ':(exclude)docs/specs/transport-protocol.md' ':(exclude)docs/topics' | grep -nE '^\+[^+].*(\(v[0-9]{2}\)|PROTOCOL_VERSION = [0-9])'
```

`transport-protocol.md`는 Story 10에서 상단 bump 행·상수 문장·하단 요약 밖의 추가 줄에 번호가 없는지 따로 본다.

**P-R 원본 대조 표 테스트 규약**: 원본 판정·문구를 고정하는 테스트 행마다 원본 줄 주석(`// alias.c:<줄>`, `// command12.c:<줄>`, `// player.c:<줄>`, `// command5.c:<줄>`, `// command4.c:<줄>`, `// command2.c:<줄>`)을 달고 `it.each` 행 이름에도 원본 줄과 스펙 행 ID(T1~T4·X1~X3·R1~R6·P1~P4·D2~D5·V1·V2)를 넣는다(스펙 §3.10 대조 표). 원문은 리터럴로 단언한다.

**P-Q 검증 공통**: 각 Story 끝에 `pnpm build && pnpm type-check && pnpm lint && pnpm test`가 통과한다. 실패가 P-T 목록 밖 기존 테스트면 P-X를 따른다.

**기타**: 클라이언트 입력 예시는 한국어 SOV 어순(`웃으며 묘사`, `{빨무한}검객 칭호`)을 쓴다. 라이브 상태 변경은 새 `Character`로 `register`한다(입력 문서를 바꾸지 않는다). 원문 문구는 띄어쓰기·마침표까지 그대로 둔다(D7). 바이트 폭은 `legacyByteWidth`(ASCII 1·그 밖 2)로만 잰다.

## Story List

### [x] Story 1: 칭호·묘사 와이어 명령·이벤트와 원문 문구 표를 추가하고 프로토콜 번호를 올린다
- **Type**: tdd
- **Goal**: 새 `titleDescriptionCommands.ts`(상한 상수·원문 문구·문자열 스키마·저장 스키마·명령 넷)와 `titleDescriptionEvents.ts`(이벤트 둘)를 두고, 기존 결과 이벤트 넷에 `title?`을 더하고, union·export·`PROTOCOL_VERSION`(BASE_V + 1)을 등록하며, 클라이언트의 `Record<ServerEvent['type'], …>` 분류 표 두 개와 그 테스트를 같은 커밋에서 갱신해 type-check를 통과시킨다.
- **Tasks**:
  - [x] T1.0 — Record merge-base line baselines in line-baseline.txt
    - P-0으로 MB를 계산하고 P-L 표의 경로(`streamChannel.test.ts`는 `git cat-file -e "$MB":packages/client/src/components/streamChannel.test.ts`가 exit 0일 때만)를 `git show "$MB":<경로> | wc -l`로 실측해 `<경로> <B> <N>`으로 기록한다(첫 편집 전)
    - `streamChannel.test.ts`가 MB에 있으면 이 Story의 T1.7에서 P-M 3단계의 2행을 함께 더한다(type-check가 그 표의 키 누락을 막는다)
  - [x] T1.1 — Write failing tests for title and description command schemas
    - 새 `packages/shared/src/protocol/titleDescriptionCommands.test.ts`(P-R 규약)
    - 상수: `TITLE_MAX_BYTES === 78`, `DESCRIPTION_LINE_MAX_BYTES === 31`, `DESCRIPTION_MAX_BYTES === 28`, `DESCRIPTION_STORE_MAX_BYTES === 79`
    - `playerTitleTextSchema`: 폭 78(한글 39자) 통과·폭 79(한글 39자 + ASCII 1) 거부, UTF-16 79자 ASCII 거부, 공백만·`''` 거부, 이름 금지 문자(제어문자·ZWJ·한글 채움 문자) 거부, `{빨무한}검객`·앞·끝 공백이 있는 값 통과
    - 명령 넷: `character:showTitle{}`·`{id}`, `character:setTitle{title}`, `character:clearTitle{}`, `character:setDescription{description:''}`·`{description:'웃으며'}` 통과, 여분 키(`name`·`raw`) 거부(strict), 묘사 몸통 폭 28 통과·29 거부, 공백만 몸통 거부, 금지 문자 몸통 거부, 정상 프레임이 `clientCommandSchema.safeParse` 성공
    - 저장 스키마: `storedTitleSchema` 폭 78 통과·79 거부, `storedDescriptionSchema` 폭 79 통과·80 거부, 금지 문자가 든 값은 **통과**(D3, #338)
    - `TITLE_DESCRIPTION_TEXT` 원문 단언: `titleTooLong` `칭호가 너무 깁니다.` // alias.c:335-337, `titleNotSet` `칭호가 설정되어 있지 않습니다.` // alias.c:359-363, `descriptionTooLong` `묘사가 너무 깁니다.` // command12.c:487-490, `descriptionCleared` `당신은 서 있습니다.` // command12.c:480-485, `titleCurrent('검객', '철수')` → `당신은 검객 철수입니다.` // alias.c:331, `titleChanged('검객', '철수')` → `당신은 이제부터 검객 철수입니다.` // alias.c:344, 같은 틀이 칭호삭제 확인에 쓰인다 // alias.c:368, `descriptionSet('웃으며 ')` → `당신은 이제부터 웃으며 서 있습니다.` // command12.c:496
  - [x] T1.2 — Implement titleDescriptionCommands.ts with limits, text and schemas
    - 새 `packages/shared/src/protocol/titleDescriptionCommands.ts`(< 120): 상한 상수 넷, `TITLE_DESCRIPTION_TEXT`(고정 문구 4 + 틀 함수 3, as const), `playerTitleTextSchema`(스펙 §3.3 — `max(78, { abort: true })` + 폭 ≤ 78 + `!containsForbiddenNameChars` + `trim() !== ''`), 묘사 몸통 스키마(`''` 또는 폭 ≤ 28 + 금지 문자 없음 + 공백 아닌 글자 하나 이상), `storedTitleSchema`·`storedDescriptionSchema`(스펙 §3.2의 길이만 보는 두 식), `showTitleCommandSchema`·`setTitleCommandSchema`·`clearTitleCommandSchema`·`setDescriptionCommandSchema`(모두 `z.strictObject`, `id: commandIdSchema.optional()`)
    - import는 `./payloads.js`·`./chatText.js`·`../naming/legacyByteWidth.js`(동결 파일은 import만). 머리말: 와이어·입력란은 이름 금지 문자를 막고 저장 스키마는 길이만 본다(D3·D4), 묘사 몸통에는 끝 공백이 없고 서버가 붙인다(D6), 거부는 `error{rule_rejected}`이고 결과는 상관 키 없는 상태 이벤트다. 번호 표기 없음
  - [x] T1.3 — Add fast-check property that wire values satisfy store schemas
    - 새 `packages/shared/src/protocol/titleDescriptionCommands.property.test.ts`: 임의 문자열(한글·ASCII·금지 문자·공백 섞음)에 대해 `playerTitleTextSchema` 통과값은 폭 ≤ 78·금지 문자 없음·`trim() !== ''`이고 `storedTitleSchema`도 통과한다. 묘사 몸통 스키마 통과값 `b`에 대해 `b === '' ? '' : b + ' '`가 `storedDescriptionSchema`를 통과한다(와이어 ⊂ 저장)
  - [x] T1.4 — Write failing tests and implement titleDescriptionEvents.ts
    - 새 `packages/shared/src/protocol/titleDescriptionEvents.test.ts`: `character:title` `change` 세 값 통과·다른 값 거부, `title: null`·`'{빨무한}검객'` 통과·금지 문자 거부, `correlationId`·여분 키 거부, `character:described{description:''}`·`{description:'웃으며 '}` 통과, 견본이 `serverEventSchema.safeParse` 성공
    - 새 `packages/shared/src/protocol/titleDescriptionEvents.ts`(< 60): `titleEventSchema`(`{ type, change: enum, name: string(min 1), class: int, level: int(min 1), title: playerTitleTextSchema.nullable() }`), `describedEventSchema`(`{ type, description: z.string() }`, D10 — 좁히지 않는다). 머리말에 응답 모양(본인 1건, 관찰자 통지 없음, D12)
  - [x] T1.5 — Add optional title key to four info result schemas
    - `infoEvents.ts`: `import { appraiseResultSchema } from './appraiseEvents.js'` 줄 바로 뒤에 `import { playerTitleTextSchema } from './titleDescriptionCommands.js'` 1줄, `whoPlayerSchema`의 `  familyId: z.int().min(1).nullable(),` 줄 바로 뒤 `  title: playerTitleTextSchema.optional(),`, `whoisResultSchema`의 `  race: z.int(),` 줄(`whoisResultSchema` 블록 안) 바로 뒤 같은 1행
    - `infoSheetEvents.ts`: `import { z } from 'zod'` 바로 뒤 import 1줄, `healthResultSchema`의 `  description: z.string(),` 바로 뒤와 `infoSheetResultSchema`의 `  effects: z.array(activeEffectSchema).max(14), // 원본 순서, 중복 없음` 바로 뒤에 같은 `title` 1행씩. 31행 주석은 이 Story에서 고치지 않는다(Story 6)
  - [x] T1.6 — Register schemas in protocol barrels and bump PROTOCOL_VERSION
    - `commands.ts`: `import * as classChangeCommands from './classChangeCommands.js'` 줄 바로 뒤 `import * as titleDescriptionCommands from './titleDescriptionCommands.js'` 1줄, union 끝 `  classChangeCommands.classChangeCommandSchema,` 줄 바로 뒤 주석 1줄(`// 칭호 보기·설정·삭제와 묘사(title-description-commands §3.3) — 규칙은 titleDescriptionCommands.ts 머리말이 담당한다.`) + 4줄
    - `events.ts`: `import * as classChangeEvents from './classChangeEvents.js'` 줄 바로 뒤 1줄, union 끝 `  classChangeEvents.classChangedEventSchema,` 줄 바로 뒤 주석 1줄 + 2줄
    - `index.ts`: 파일 끝 `} from './classChangeEvents.js'` 줄 바로 뒤에 명령 export 블록(상수 넷·`TITLE_DESCRIPTION_TEXT`·`playerTitleTextSchema`·저장 스키마 둘·명령 스키마 넷)과 이벤트 export 블록. Story 3의 `playerTitle` 블록까지 세 블록 합이 24줄 이하가 되게 쓴다(타입 export는 넣지 않는다 — 타입은 `Extract<ClientCommand|ServerEvent, …>`로 얻는다)
    - `version.ts`: 81행 상수 수정, 77-79행 `64 — class-change-command:` 항목(병합 뒤면 develop의 마지막 항목) 뒤 ` *` 1줄 + 3줄 이내 이력(`NN — title-description-commands: 칭호·묘사 명령 character:showTitle·character:setTitle·character:clearTitle·character:setDescription과 이벤트 character:title·character:described, info:result 누구 접속자·사용자검색·건강·정보의 선택 키 title. 판별 union variant 추가와 strictObject 새 키로 구버전이 거부한다. 병합 직전 develop 값(BASE_V) + 1이며, 앞서면 develop + 1로 다시 매긴다(D16).`)
    - `version.test.ts` 5·6행, `index.test.ts` 97행 번호 수정
  - [x] T1.7 — Add two event rows to client classification tables and tests
    - `errorLifetime.ts` `CLEARS_TRANSIENT_ERROR`: `  'progress:classChanged': true,`(48행) 바로 뒤 주석 1줄(`// 칭호·묘사 결과 — 요청 소켓에만 돌아가는 본인 조작 결과다(character:options 선례).`) + `'character:title': true`·`'character:described': true`
    - `combatLogFilter.ts` `COMBAT_LOG_TYPES`: `  'progress:classChanged': false,`(130행) 바로 뒤 주석 1줄 + 2행 모두 false
    - `errorLifetime.test.ts`: `CLEARING_TYPES`의 `  'progress:classChanged',`(38행) 바로 뒤 2행
    - `combatLogFilter.test.ts`: `EXPECTED`의 `  'progress:classChanged': false,`(100행) 바로 뒤 2행, `FIXTURES`의 `  'progress:classChanged': { type: 'progress:classChanged' },`(495행) 바로 뒤 견본 2개(`character:title`은 `change: 'current'`·`title: null`, P-L 산정 9줄)
    - (T1.0에서 MB에 있었을 때만) `streamChannel.test.ts` `EXPECTED`에 P-M 3단계 2행
- **Completion Criteria**:
  - [x] `docs/_local/topics/title-description-commands/line-baseline.txt`가 P-L 표의 경로(조건부 행 제외 28개, MB에 있으면 29개)를 담고, `git status --porcelain docs/_local` 출력이 비어 있다(git-ignored)
  - [x] `pnpm --filter shared exec vitest run src/protocol/titleDescriptionCommands.test.ts src/protocol/titleDescriptionCommands.property.test.ts src/protocol/titleDescriptionEvents.test.ts src/protocol/version.test.ts src/protocol/index.test.ts src/protocol/infoEvents.test.ts` 통과
  - [x] `pnpm --filter client exec vitest run src/transport/errorLifetime.test.ts src/components/combatLogFilter.test.ts` 통과(키 집합 비교·FIXTURES 스키마 통과 포함)
  - [x] `grep -nE 'PROTOCOL_VERSION = ' packages/shared/src/protocol/version.ts`의 값이 P-V의 BASE_V + 1
  - [x] `git diff "$MB" -- packages/shared/src/protocol/titleDescriptionCommands.test.ts | grep -cE '^\+[^+].*// (alias\.c:(331|335|344|359|368)|command12\.c:(480|487|496))'`가 8 이상
  - [x] `git diff "$MB" -- packages/shared/src/protocol/titleDescriptionCommands.ts | grep -cE '^\+[^+].*(칭호가 너무 깁니다\.|칭호가 설정되어 있지 않습니다\.|묘사가 너무 깁니다\.|당신은 서 있습니다\.)'`가 4 이상
  - [x] P-A: `git diff --numstat "$MB" -- packages/shared/src/protocol/commands.ts packages/shared/src/protocol/events.ts packages/shared/src/protocol/index.ts packages/shared/src/protocol/infoEvents.ts packages/shared/src/protocol/infoSheetEvents.ts packages/client/src/transport/errorLifetime.ts packages/client/src/components/combatLogFilter.ts packages/client/src/transport/errorLifetime.test.ts packages/client/src/components/combatLogFilter.test.ts`의 모든 행 둘째 열 0, `version.ts` 1, `version.test.ts` 2, `index.test.ts` 1
  - [x] P-L 상한 검사 출력 없음(`commands.ts` ≤ B+6, `events.ts` ≤ B+4, `combatLogFilter.test.ts` ≤ B+11 포함), P-N 출력 없음(`titleDescriptionCommands.ts` < 120, `titleDescriptionEvents.ts` < 60)
  - [x] P-F exit 0, P-T 허용 목록 안
  - [x] P-G 번호 표기 검사 출력 0, exit 1
  - [x] P-Q 통과
- **Done**: 4de97fd612fcda0cfae771d5c46fb4925d4a95d9
- **Commit**: `feat(shared): 칭호·묘사 와이어 명령과 이벤트를 더한다`
  ```
  칭호 보기·설정·삭제와 묘사 명령 넷, 본인 상태 이벤트 둘, 원문 문구 표와
  상한 상수를 새 파일에 두고 union에 등록한다. 와이어 문자열은 원본 바이트
  폭과 이름 금지 문자·빈칸을 보고, 저장용 스키마는 길이만 본다. 누구 접속자·
  사용자검색·건강·정보 결과에 선택 키 title을 더한다. 판별 union variant와
  strictObject 새 키로 구버전이 거부하므로 프로토콜 번호를 merge-base + 1로
  올리고, 클라이언트 오류 수명·전투 로그 분류 표에 두 이벤트를 더한다.

  Refs #346
  Refs #206
  ```

### [x] Story 2: 캐릭터 문서에 칭호·묘사 선택 필드를 추가한다
- **Type**: tdd
- **Goal**: `characterSchema`에 `title`·`description` 선택 필드를 `aliases` 바로 뒤에 더해(D2·D3, `schemaVersion` 8 유지) 키 부재·`''`·상한 경계 문서가 파싱되고 금지 문자가 든 저장값도 로드되게 하며, 스냅샷 키 인벤토리 가드를 함께 갱신한다.
- **Tasks**:
  - [x] T2.1 — Write failing schema tests for optional title and description
    - 새 `packages/shared/src/schema/character.titleDescription.test.ts`(`character.aliases.test.ts` 모양): 키 부재·`''` 통과, 칭호 폭 78 통과·79 거부, 묘사 폭 79(끝 공백 포함) 통과·80 거부, 금지 문자가 든 칭호·묘사 **통과**(#338 — 저장은 길이만), `schemaVersion: 8` 문서 그대로 파싱, `characterPatchSchema` 파생이 두 키를 선택으로 받는다(`packages/server`가 아니라 shared 범위에서 `characterSchema.partial()`로 확인)
  - [x] T2.2 — Add title and description fields after aliases in character.ts
    - `character.ts`: `import { aliasEntrySchema, ALIAS_MAX_COUNT } from '../protocol/aliasCommands.js'` 줄 바로 뒤 `import { storedDescriptionSchema, storedTitleSchema } from '../protocol/titleDescriptionCommands.js'` 1줄
    - `  aliases: z.array(aliasEntrySchema).max(ALIAS_MAX_COUNT).optional(),` 줄 바로 뒤 주석 2줄(스펙 §3.2 두 주석 — 칭호: 원본 `alias/<이름>` 칭호 구획, 키 부재·`''` = 직업·레벨 칭호, 지우기는 `''` 대입 / 묘사: 원본 `creature.description[80]`, 끝 공백까지 원본 저장값) + `  title: storedTitleSchema.optional(),`·`  description: storedDescriptionSchema.optional(),`
    - backfill·`CURRENT_CHARACTER_SCHEMA_VERSION`·`characterSchemas.ts`·`markCharacterDirty.ts`는 고치지 않는다(P-F)
  - [x] T2.3 — Add two keys to the snapshot key inventory guard
    - `packages/server/src/world/markCharacterDirty.test.ts` `스키마 드리프트 가드`의 `EXPECTED_KEYS`: `        'deletedAt',` 줄 바로 뒤 `        'description',`, `        'statusEffects',` 줄 바로 뒤 `        'title',`(정렬 순서 유지, 다른 줄은 고치지 않는다). 두 필드는 문자열(스칼라)이라 `snapshotCharacter` 복사 목록은 고치지 않는다 — 가드 주석의 "스칼라면 이 기대 목록만 갱신하라" 지시대로다(P-T 계획 추가)
- **Completion Criteria**:
  - [x] `pnpm --filter shared exec vitest run src/schema/character.titleDescription.test.ts src/schema/character.test.ts src/schema/character.aliases.test.ts` 통과
  - [x] `pnpm --filter server exec vitest run src/world/markCharacterDirty.test.ts src/world/markCharacterDirty.aliases.test.ts` 통과
  - [x] `grep -nE 'CURRENT_CHARACTER_SCHEMA_VERSION = 8' packages/server/src/repo/characterBackfill.ts` 출력 1줄(`schemaVersion` 8 유지)
  - [x] P-A: `git diff --numstat "$MB" -- packages/shared/src/schema/character.ts packages/server/src/world/markCharacterDirty.test.ts` 두 행 모두 둘째 열 0, 첫째 열 5·2
  - [x] P-L 출력 없음(`character.ts` ≤ B+6, `markCharacterDirty.test.ts` ≤ B+2), P-N 출력 없음(새 테스트 < 150), P-F exit 0(`characterBackfill.ts`·`characterSchemas.ts`·`markCharacterDirty.ts`·`liveCharacterEntry.ts` 포함), P-T 허용 목록 안
  - [x] P-Q 통과
- **Done**: 5ffcba495225ba68962be933d01f9e39a72fdbe9
- **Commit**: `feat(shared): 캐릭터 문서에 칭호·묘사 선택 필드를 더한다`
  ```
  캐릭터 문서에 선택 필드 title·description을 줄임말 뒤에 둔다. 키 부재와
  빈 문자열은 없음이고 지우기는 빈 문자열 대입이다. 저장 스키마는 원본 바이트
  폭 상한만 보고 금지 문자는 막지 않아 규칙이 넓어져도 기존 문서 로드가 깨지지
  않는다. 스키마 버전과 backfill은 바꾸지 않고, 스냅샷 키 인벤토리 가드에 두
  스칼라 키를 더한다.

  Refs #346
  Refs #206
  ```

### [x] Story 3: 원본 색 코드·절단 규칙대로 칭호를 그리는 함수를 추가한다
- **Type**: tdd
- **Goal**: shared `naming/playerTitle.ts`의 `renderPlayerTitle(raw, cut)`·`displayTitle(title, class, level, cut)`가 원본 `ansi_title`(색 설정 꺼짐)과 `title_ply` 판정(R1~R6)대로 색 코드를 지우고 35바이트에서 자르며, 원본 줄 번호 표·경계·property로 고정된다.
- **Tasks**:
  - [x] T3.1 — Write failing source-table tests for renderPlayerTitle and displayTitle
    - 새 `packages/shared/src/naming/playerTitle.test.ts`(P-R 규약): `TITLE_CUT_BYTES === 35`, `TITLE_COLOR_MARKS`가 `빨 노 파 하 보 녹 흰` 일곱
    - R3 // alias.c:402-414: 색 일곱 각각 `{빨무한` → `무한`, 예시 `{빨무한{파대전 {노만세~~}` → `무한대전 만세~~`
    - R4 // alias.c:415-419: `{x` → `{x`, 끝의 `{` → `{`, `{{빨a` → `{a`
    - R5 // alias.c:421-425: `}` 제거, `{빨}` → `''`
    - R6 // alias.c:426-429(cut): `a`×36 → `a`×35, `a`×34+`한` → `a`×34, `a`×33+`한` → `a`×33+`한`, `a`×35+`{`+`b` → `a`×35+`{`, `{`×40 → `{`×40, 비 cut은 자르지 않는다
    - R1·R2 // player.c:954-961: 칭호 있음 → 운영자(11)·관리자(12)·범위 밖 직업(99)에서도 `renderPlayerTitle` 결과(D20), `null`·`undefined`·`''` → `levelTitle(class, level)`(자르지 않음)
  - [x] T3.2 — Implement playerTitle.ts render and display functions
    - 새 `packages/shared/src/naming/playerTitle.ts`(< 90): 스펙 §3.4 의사코드대로 코드 포인트 단위로 훑는다. `legacyByteWidth`·`levelTitle`은 import만(`./legacyByteWidth.js`·`./characterLabels.js`, 동결). `displayTitle`의 `title` 인자는 `string | null | undefined`
    - `index.ts`: Story 1의 이벤트 export 블록 바로 뒤에 `export { TITLE_CUT_BYTES, TITLE_COLOR_MARKS, displayTitle, renderPlayerTitle } from '../naming/playerTitle.js'`(100자를 넘으면 Prettier 블록). Story 1·3의 세 블록 합 ≤ 24줄
  - [x] T3.3 — Add fast-check properties for cut prefix and byte bound
    - 새 `packages/shared/src/naming/playerTitle.property.test.ts`: 임의 문자열(색 표지·`{`·`}`·한글·ASCII 섞음)에 대해 ① cut 결과가 비 cut 결과의 접두다, ② 비 cut 결과가 생성기 쪽에서 원본 판정 순서로 따로 계산한 기대값과 같다(`}`가 없고, 남은 `{`는 R4 규칙의 것뿐), ③ cut 결과에서 R4로 남은 `{`를 뺀 바이트 폭 ≤ 35이고 코드 포인트를 반으로 자르지 않는다(결과 문자열이 원 코드 포인트 열의 부분열이다)
- **Completion Criteria**:
  - [x] `pnpm --filter shared exec vitest run src/naming/playerTitle.test.ts src/naming/playerTitle.property.test.ts src/naming/characterLabels.test.ts src/naming/legacyByteWidth.test.ts` 통과
  - [x] `git diff "$MB" -- packages/shared/src/naming/playerTitle.test.ts | grep -cE '^\+[^+].*// (alias\.c:(402|415|421|426)|player\.c:954)'`가 5 이상
  - [x] P-A: `git diff --numstat "$MB" -- packages/shared/src/protocol/index.ts` 둘째 열 0
  - [x] P-L 출력 없음(`index.ts` ≤ B+24), P-N 출력 없음(`playerTitle.ts` < 90, 테스트 < 200·< 150), P-F exit 0(`characterLabels.ts`·`legacyByteWidth.ts` 포함), P-T 허용 목록 안
  - [x] P-Q 통과
- **Done**: 2f9206c420762035676dadc4416d5d7968abc9be
- **Commit**: `feat(shared): 원본 색 코드·절단 규칙의 칭호 그리기 함수를 더한다`
  ```
  고른 칭호의 일곱 가지 색 표지와 닫는 괄호를 지우고, 알 수 없는 여는 괄호는
  남기되 세지 않으며, 잘라내기 자리에서는 35바이트에서 반쪽 글자 없이 멈춘다.
  칭호가 없으면 직업·레벨 칭호를 쓰고, 있으면 직업과 무관하게 덮어쓴다. 원본
  줄 번호 표와 접두·바이트 상한 property로 고정한다.

  Refs #346
  Refs #206
  ```

### [x] Story 4: 칭호·묘사 적용과 송출 정규화 순수 규칙을 추가한다
- **Type**: tdd
- **Goal**: 새 server `character/titleDescription.ts`가 `setTitle`·`clearTitle`·`setDescription`·`emittedTitle`·`emittedDescription`·`titleField`를 스펙 §3.4·§3.5대로 두고, 입력 문서를 바꾸지 않는 새 `Character`를 돌려준다.
- **Tasks**:
  - [x] T4.1 — Write failing tests for title and description pure rules
    - 새 `packages/server/src/character/titleDescription.test.ts`(P-R 규약, 픽스처는 `world/characterFixtures.testutil.ts` `makeCharacter` — 수정하지 않는다)
    - T3 // alias.c:339-342: `setTitle(char, '  {빨무한 대전 ')` → `title`이 앞·안쪽·끝 공백까지 그대로
    - X1 // alias.c:359-363: 키 부재·`''` → `{ ok: false, reason: 'not-set' }`
    - X2 // alias.c:364-366: 칭호 있음 → `{ ok: true, character: { …, title: '' } }`(키 삭제가 아니라 `''` 대입)
    - D2 // command12.c:480-485: `setDescription(char, '')` → `description: ''`
    - D4 // command12.c:492-495: `setDescription(char, '웃으며')` → `description: '웃으며 '`(끝 공백 하나)
    - `emittedTitle`: 키 부재·`''` → `undefined`, `'{빨무한}검객'` → 그대로, 금지 문자가 든 저장값 → 지운 값, 지운 뒤 공백뿐 → `undefined`. `emittedDescription`: 키 부재 → `''`, 금지 문자 지움, `'웃으며 '` 그대로
    - `titleField`: 칭호 없음 → `{}`(키 없음 — `Object.keys` 길이 0), 있음 → `{ title }`
    - 입력 문서 불변(깊은 비교), 바뀐 필드 밖은 참조까지 같다
  - [x] T4.2 — Implement titleDescription.ts pure rules and emit helpers
    - 새 `packages/server/src/character/titleDescription.ts`(< 90): `stripForbiddenNameChars`는 `shared`에서 import만. `clearTitle` 반환형은 `{ ok: true; character } | { ok: false; reason: 'not-set' }`
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/character/titleDescription.test.ts` 통과
  - [x] `git diff "$MB" -- packages/server/src/character/titleDescription.test.ts | grep -cE '^\+[^+].*// (alias\.c:(339|359|364)|command12\.c:(480|492))'`가 5 이상
  - [x] `git diff "$MB" -- packages/server/src/character/titleDescription.ts | grep -nE '^\+[^+].*delete '`가 출력 0, exit 1(키 삭제 없음, D2)
  - [x] P-N 출력 없음(`titleDescription.ts` < 90, 테스트 < 200), P-F exit 0(`chatText.ts` 포함), P-T 허용 목록 안
  - [x] P-Q 통과
- **Done**: c6a4acd6c50031568cf81e57d2ba8fdd116a464a
- **Commit**: `feat(server): 칭호·묘사 적용과 송출 정규화 순수 규칙을 더한다`
  ```
  칭호를 원문 그대로 저장하고, 칭호가 없으면 삭제를 거부하며, 지우기는 빈
  문자열을 대입한다. 묘사는 몸통 뒤에 원본처럼 공백 하나를 붙여 저장하고 빈
  몸통은 지운다. 이벤트를 만들 때 저장값에서 이름 금지 문자를 한 번 더 지우고,
  칭호가 비면 결과에 키를 싣지 않는다. 입력 문서는 바꾸지 않는다.

  Refs #346
  Refs #206
  ```

### [x] Story 5: 칭호·칭호삭제·묘사 명령 핸들러를 추가한다
- **Type**: tdd
- **Goal**: `createTitleDescriptionHandler(deps: OptionsHandlerDeps)`가 네 명령 타입을 한 팩토리에서 가르고, 스펙 §3.5 표대로 응답·거부·확정(register → `markCharacterDirty` 1회, 보기·거부는 0회)을 하며, 그 순서를 실 `DirtyTracker` 테스트와 property로 고정한다.
- **Tasks**:
  - [x] T5.1 — Write failing handler tests for four command types
    - 새 `packages/server/src/ws/handlers/titleDescription.test.ts`(P-R 규약, `handlers/aliases.test.ts` 모양, deps는 `createLiveCharacterRegistry` + `markCharacterDirty: vi.fn()`)
    - T1 // alias.c:329-334: `showTitle` → `[character:title{change:'current', name, class, level, title: null}]`(칭호 없음) / 칭호 원문(있음), register·마킹 0회
    - T3·T4 // alias.c:339-345: `setTitle{title:'{빨무한}검객'}` → register 1회·마킹 1회(같은 문서 참조), `[character:title{change:'set', …, title:'{빨무한}검객'}]`, `name`·`class`·`level`은 라이브 문서 값
    - X1 // alias.c:359-363: 칭호 없음(키 부재·`''`) `clearTitle{id:'c1'}` → `error{rule_rejected, '칭호가 설정되어 있지 않습니다.', correlationId:'c1'}` 1건, register·마킹 0회
    - X2·X3 // alias.c:364-368: 칭호 있음 → 저장 `title: ''`, `[character:title{change:'cleared', …, title: null}]`
    - D2·D4·D5 // command12.c:481-496: `setDescription{''}` → 저장 `''`·`character:described{description:''}`, `setDescription{'웃으며'}` → 저장 `'웃으며 '`·`described{'웃으며 '}`, 이미 `''`인 묘사를 또 지워도 register·마킹 1회(값이 같아도 확정)
    - 저장 문서에 금지 문자가 든 칭호가 있으면 `showTitle`의 `title`은 지운 값(송출 정규화), 지운 뒤 공백뿐이면 `null`
    - 라이브 없음 → `error{internal}`(id 반향), register·마킹 0회
    - 관찰자 통지·방 송신 없음: 응답 이벤트가 정확히 1건
  - [x] T5.2 — Implement createTitleDescriptionHandler with OptionsHandlerDeps
    - 새 `packages/server/src/ws/handlers/titleDescription.ts`(< 140): `OptionsHandlerDeps`는 `./options.js`에서 `import type`만(동결). 한 팩토리가 `command.type`으로 narrow한다. `makeErrorEvent`(`../serverEvent.js`)로 거부·내부 오류를 만든다. `now`·`rng`·방·은신·전투 레지스트리를 쓰지 않는다(D12)
  - [x] T5.3 — Add mark-order test with real DirtyTracker
    - 새 `packages/server/src/ws/handlers/titleDescription.markOrder.test.ts`(실 `DirtyTracker`, `renameRememberMarkOrder.test.ts` 모양): `setTitle`·`clearTitle`(성공)·`setDescription`에서 `register` → `markCharacterDirty`를 `invocationCallOrder`로 단언, 캐릭터 키 1개·objects 키 0개, 마킹 문서가 register 문서와 같은 참조. `showTitle`·`clearTitle` 거부는 키 0개
  - [x] T5.4 — Add fast-check property for side effects and changed field
    - 새 `packages/server/src/ws/handlers/titleDescription.property.test.ts`: 임의 캐릭터(칭호·묘사 유무·금지 문자 포함 저장값)·네 명령(와이어 스키마 통과값)에 대해 `showTitle`·거부는 register·마킹 0회, 그 밖은 각각 1회이고 마킹 문서가 register 문서와 같으며, 바뀐 필드는 `title` 또는 `description` 하나뿐(나머지 키는 참조까지 같다), 응답 이벤트가 모두 `serverEventSchema` 통과
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/ws/handlers/titleDescription.test.ts src/ws/handlers/titleDescription.markOrder.test.ts src/ws/handlers/titleDescription.property.test.ts src/ws/handlers/aliases.test.ts` 통과
  - [x] `git diff "$MB" -- packages/server/src/ws/handlers/titleDescription.test.ts | grep -cE '^\+[^+].*// (alias\.c:(329|339|359|364)|command12\.c:481)'`가 5 이상
  - [x] `git diff "$MB" -- packages/server/src/ws/handlers/titleDescription.ts | grep -nE '^\+[^+].*(markObjectDirty|releaseStealth|sendToRoom|announce|rng|combatRegistry)'`가 출력 0, exit 1
  - [x] `git diff "$MB" -- packages/server/src/ws/handlers/titleDescription.markOrder.test.ts | grep -cE '^\+[^+].*invocationCallOrder'`가 1 이상
  - [x] P-N 출력 없음(`titleDescription.ts` < 140, 테스트 < 300·< 150·< 200), P-F exit 0(`options.ts`·`aliases.ts`·`markCharacterDirty.ts` 포함), P-T 허용 목록 안
  - [x] P-Q 통과
- **Done**: c40fef35653f521f1898220ccb73963788ddbc91
- **Commit**: `feat(server): 칭호·칭호삭제·묘사 명령 핸들러를 더한다`
  ```
  설정·줄임말과 같은 의존 묶음을 받는 핸들러 하나가 칭호 보기·설정·삭제와
  묘사 명령을 가른다. 보기와 칭호 없음 거부는 상태를 바꾸지 않고, 나머지는
  새 문서로 라이브를 교체한 뒤 캐릭터를 한 번 마킹한다. 결과는 본인에게만
  가고 방 통지는 없다. 마킹 순서와 바뀐 필드 한정을 실 추적기·property로
  고정한다.

  Refs #346
  Refs #206
  ```

### [x] Story 6: 누구·사용자검색·건강·정보·봐 결과에 칭호·묘사를 싣는다
- **Type**: tdd
- **Goal**: 서버 결과 조립(`runWho`·`runWhois`·`buildHealthResult`·`buildInfoSheetResult`·봐 `selfResult`·`playerResult`)이 `titleField`·`emittedDescription`으로 칭호·묘사를 싣고(스펙 §3.5 표시 채우기), 칭호·묘사가 없는 캐릭터의 기존 결과는 그대로 둔다.
- **Tasks**:
  - [x] T6.1 — Write failing display-fill tests in a new info test file
    - 새 `packages/server/src/ws/handlers/infoCommand.titleDescription.test.ts`(P-R 규약, 기존 `infoCommand.who.test.ts`·`infoCommand.sheet.test.ts`·`infoLook.test.ts`의 픽스처 조립 방식을 따라 이 파일 안에 만든다 — 기존 테스트·testutil은 고치지 않는다)
    - P1 // command5.c:479-481: 누구 상세에 칭호 있는 사람 → `players[i].title` 원문, 없는 사람 → 키 없음. 압축(`compact`)도 같은 키를 싣는다(표시만 클라이언트가 뺀다)
    - P2 // command5.c:534: 사용자검색 → `title` / 키 없음
    - P3·P4 // command4.c:51·262: 건강·정보 → `title` / 키 없음
    - V2 // command4.c:106: 건강 `description` = 저장값(`'웃으며 '`), 없으면 `''`
    - V1 // command2.c:189-192·250-253: 봐 자신·사람 → `description: '웃으며 '`, 없으면 `''`. 몬스터 갈래는 그대로 `creature.description ?? ''`
    - 금지 문자가 든 저장 칭호 → 지운 값, 지운 뒤 공백뿐 → 키 없음
  - [x] T6.2 — Fill title and description in info result builders
    - `infoWhoCommand.ts`: `import { ruleRejected } from './itemUseCommon.js'` 줄 바로 뒤 `import { titleField } from '../../character/titleDescription.js'` 1줄, `runWho`의 `      familyId: character.family?.id ?? null,` 줄 바로 뒤 `      ...titleField(character),`, `runWhois`의 `    race: character.race,` 줄 바로 뒤 `    ...titleField(character),`
    - `infoSheetCommand.ts`: `import { ruleRejected } from './itemUseCommon.js'` 줄 바로 뒤 import 1줄(`emittedDescription`·`titleField`), 111행 `    description: '',` → `    description: emittedDescription(character),` + 바로 뒤 `    ...titleField(character),`, `buildInfoSheetResult` 반환 객체 마지막 키 줄 바로 뒤 `    ...titleField(character),`, 91행 JSDoc의 "묘사는 영속 필드가 생길 때까지 빈 문자열이다(D5·D6)" 문장을 "묘사는 캐릭터 저장값을 송출 정규화해 싣는다(title-description-commands)" 취지로 수정(1줄)
    - `infoLook.ts`: `import { ruleRejected } from './itemUseCommon.js'` 줄 바로 뒤 `import { emittedDescription } from '../../character/titleDescription.js'` 1줄, `selfResult`·`playerResult`의 `    description: '',` 두 줄을 `    description: emittedDescription(character),`로 수정, 230행 JSDoc "사람 묘사는 빈 문자열이다(스펙 D4)."를 저장 묘사를 싣는다는 문장으로 수정(1줄)
    - `infoSheetEvents.ts` 31행 주석 `/** 건강(점수) 결과 — 묘사(description)는 영속 필드가 생길 때까지 빈 문자열이다(D6). */`을 "묘사는 캐릭터 저장값(끝 공백 포함)이다" 취지 1줄로 수정
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/ws/handlers/infoCommand.titleDescription.test.ts src/ws/handlers/infoCommand.who.test.ts src/ws/handlers/infoCommand.sheet.test.ts src/ws/handlers/infoLook.test.ts src/ws/handlers/infoLook.board.test.ts` 통과(기존 세 파일은 수정 없이 통과 — 칭호·묘사 없는 결과 불변)
  - [x] `git diff "$MB" -- packages/server/src/ws/handlers/infoCommand.titleDescription.test.ts | grep -cE '^\+[^+].*// command(5\.c:(479|534)|4\.c:(51|106|262)|2\.c:(189|250))'`가 6 이상
  - [x] `git diff "$MB" -- packages/server/src/ws/handlers/infoLook.ts | grep -nE "^\+[^+].*creature\.description"`가 출력 0, exit 1(몬스터 갈래 불변)
  - [x] P-A: `git diff --numstat "$MB" -- packages/server/src/ws/handlers/infoWhoCommand.ts` 둘째 열 0, `infoSheetCommand.ts` 2, `infoLook.ts` 3, `packages/shared/src/protocol/infoSheetEvents.ts` 1
  - [x] P-L 출력 없음(`infoWhoCommand.ts` ≤ B+4, `infoSheetCommand.ts` ≤ B+4, `infoLook.ts` ≤ B+2, `infoSheetEvents.ts` ≤ B+4), P-N 출력 없음(새 테스트 < 300), P-F exit 0(`infoCommand.ts`·`infoDeps.ts`·`packages/server/src/info` 포함), P-T 허용 목록 안(기존 info 테스트 diff 0)
  - [x] P-Q 통과
- **Done**: a2ad0525dc0ac15ac3d70d41a0003a8790b10313
- **Commit**: `feat(server): 누구·사용자검색·건강·정보·봐 결과에 칭호·묘사를 싣는다`
  ```
  누구 접속자·사용자검색·건강·정보 결과에 고른 칭호 원문을 선택 키로 싣고,
  칭호가 없으면 키를 만들지 않는다. 건강과 봐(자신·사람)의 묘사 자리에는
  빈 문자열 대신 캐릭터 저장값을 싣는다. 두 값은 이름 금지 문자를 한 번 더
  지운 뒤 싣고, 몬스터 묘사와 칭호·묘사 없는 캐릭터의 결과는 그대로다.

  Refs #346
  Refs #206
  ```

### [x] Story 7: 칭호·묘사 명령을 등록하고 실소켓으로 검증한다
- **Type**: tdd
- **Goal**: `deps.options`가 있을 때만 네 명령 타입을 같은 핸들러 인스턴스로 등록하고(D14, 새 deps 필드·`commandRegistryDeps.ts` 변경 없음), 실소켓에서 설정·표시·저장·재접속·삭제·묘사 지우기를 확인한다.
- **Tasks**:
  - [x] T7.1 — Write failing router test for conditional four-type registration
    - 새 `packages/server/src/ws/router.titleDescription.test.ts`(`router.aliases.test.ts` 모양): `options` 묶음이 없으면 네 타입 모두 `rejected{unknown_type}`, 있으면 디스패치되어 결과 이벤트가 나온다. 레지스트리에서 네 타입이 같은 핸들러 참조를 가리킨다(`router.aliases.test.ts`가 쓰는 방식으로 확인)
  - [x] T7.2 — Register title description handler after class change block
    - `router.ts`: `import { createClassChangeHandler, type ClassChangeHandlerDeps } from './handlers/classChange.js'` 줄 바로 뒤 `import { createTitleDescriptionHandler } from './handlers/titleDescription.js'` 1줄
    - `if (deps?.classChange !== undefined) {` 블록의 닫는 `  }`(`    registry.set('progress:classChange', classChange)` 다음 줄) 바로 뒤 7줄 블록: `if (deps?.options !== undefined) {` / `const titleDescription = createTitleDescriptionHandler(deps.options)` / `registry.set('character:showTitle', titleDescription)` 외 3줄 / `}`. classChange 블록처럼 주석 줄은 두지 않는다(상한 B+8). 기존 `options` 블록(설정·줄임말)은 고치지 않는다
  - [x] T7.3 — Add live-socket integration test for set, show, persist and clear
    - 새 `packages/server/src/ws/titleDescriptionLiveWorld.integration.test.ts`(`aliasLiveWorld.integration.test.ts` 모양, `mongoSocketHarness.testutil.ts`·`wsTestClient.testutil.ts` 인자 변경 없음)
    - ① A가 `character:setTitle{title:'{빨무한}검객'}` → `character:title{change:'set'}`, `character:setDescription{description:'웃으며'}` → `character:described{description:'웃으며 '}`
    - ② 같은 방 B의 `info:query{action:'whois', target: A}` → `title: '{빨무한}검객'`, B의 봐 A(기존 사람 지목 형태) → `description: '웃으며 '`. A의 소켓은 B 조작에 기존 봐 통지 `info:observed` 1건 말고는 아무 프레임도 받지 않는다(칭호·묘사 통지 없음)
    - ③ A의 `info:query{action:'health'}` → `title`·`description: '웃으며 '`
    - ④ A 연결을 닫고 flush 뒤 저장 문서의 `title === '{빨무한}검객'`·`description === '웃으며 '`, `schemaVersion === 8` → 재접속 → `character:showTitle` → `change:'current'`·같은 칭호
    - ⑤ `character:clearTitle` → `change:'cleared'`·`title: null`, 다시 → `error{rule_rejected, '칭호가 설정되어 있지 않습니다.'}`
    - ⑥ `character:setDescription{description:''}` → `described{''}`, flush 뒤 저장 `description === ''`
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/ws/router.titleDescription.test.ts src/ws/router.aliases.test.ts src/ws/titleDescriptionLiveWorld.integration.test.ts src/ws/aliasLiveWorld.integration.test.ts` 통과
  - [x] `git diff "$MB" -- packages/server/src/ws/titleDescriptionLiveWorld.integration.test.ts | grep -cE "^\+[^+].*'character:(setTitle|showTitle|clearTitle|setDescription)'"`가 4 이상
  - [x] P-A: `git diff --numstat "$MB" -- packages/server/src/ws/router.ts` 첫째 열 8, 둘째 열 0
  - [x] `git diff --exit-code "$MB" -- packages/server/src/ws/commandRegistryDeps.ts packages/server/src/ws/handlers/options.ts` exit 0(새 deps 필드 없음, D14)
  - [x] P-L 출력 없음(`router.ts` ≤ B+8), P-N 출력 없음(라우터 테스트 < 120, 통합 테스트 < 390), P-F exit 0(`liveWorldWiring.ts`·`liveWorldWiringBundle.ts`·`mongoSocketHarness.testutil.ts`·`wsTestClient.testutil.ts` 포함), P-T 허용 목록 안
  - [x] P-Q 통과
- **Done**: 42cbbc14bf1724799b08a48e7be758a3e949581f
- **Commit**: `feat(server): 칭호·묘사 명령을 등록하고 실소켓 통합 테스트를 더한다`
  ```
  설정 의존 묶음이 있을 때만 칭호 보기·설정·삭제와 묘사 명령을 직업전환
  등록 뒤에 같은 핸들러로 등록한다. 새 의존 필드는 없다. 실소켓으로 설정
  결과, 다른 사람의 사용자검색·봐와 본인 건강 화면 반영, 저장과 재접속 뒤
  칭호 보기, 칭호 삭제와 재삭제 거부, 묘사 지우기 저장을 확인한다.

  Refs #346
  Refs #206
  ```

### [x] Story 8: 입력란 칭호·칭호삭제·묘사를 원문 줄 규칙대로 보낸다
- **Type**: tdd
- **Goal**: `interpretCommandLine`이 `set_title`·`clear_title`·`description` handler를 원문 줄과 함께 새 `interpretTitleDescription`에 넘기고(D15), 스펙 §3.6 판정 표대로 보기·설정·삭제·묘사 명령 또는 로컬 거부를 만들며, 어떤 줄도 `bad_payload`가 되지 않음(G5)을 property로 고정한다.
- **Tasks**:
  - [x] T8.1 — Write failing tests for the three verbs in the input line
    - 새 `packages/client/src/commandLine/interpretTitleDescriptionCommand.test.ts`(P-R 규약, `interpretCommandLine` 진입점 경유)
    - T1 // alias.c:329-334: `칭호`·`칭`(접두) → `character:showTitle{}`
    - T2 // alias.c:335-337: `<한글 39자> 칭호`(동사 앞 78바이트) → `setTitle`, `<한글 39자>a 칭호`(79) → 로컬 거부 `칭호가 너무 깁니다.`, 금지 문자를 지우기 전 폭으로 잰다(금지 문자 포함 79바이트 → 거부)
    - T3 // alias.c:339-342: `  {빨무한 대전  칭호` → `setTitle{title:'  {빨무한 대전 '}`(앞 공백 둘·끝 공백 하나 보존)
    - 포트 차이(§3.6 3단계): 금지 문자만·금지 문자 + 공백(#378 경로) 칭호 → `showTitle{}`
    - X1~X3 // alias.c:353-370: `칭호삭제`·`칭호삭`(접두)·`아무거나 칭호삭제` → `character:clearTitle{}`
    - D2 // command12.c:480-485: `묘사`·`묘` → `setDescription{description:''}`
    - D3 // command12.c:487-490: `<ASCII 26> 묘사`(31) → 송신, `<ASCII 27> 묘사`(32) → 로컬 거부 `묘사가 너무 깁니다.`, `<ASCII 28> 묘`(31) → 송신
    - D4 // command12.c:492-495: `웃으며 묘사` → `setDescription{description:'웃으며'}`(끝 공백 없음)
    - 포트 차이: 금지 문자만·공백만 묘사 몸통 → `setDescription{''}`
    - 말하기로 풀리는 줄(`웃으며 묘사.`·끝 공백)은 이 해석에 오지 않는다(`chat:` 명령)
    - 기존 동사 해석이 그대로다: `설정`·`줄임말`·`명명` 줄 결과 불변 표본 3행
  - [x] T8.2 — Implement interpretTitleDescriptionCommand.ts
    - 새 `packages/client/src/commandLine/interpretTitleDescriptionCommand.ts`(< 120): `isTitleDescriptionHandler(name: string | null)`(타입 가드), `interpretTitleDescription(handler, parsed, line)` — 스펙 §3.6 두 표의 순서대로. `TITLE_MAX_BYTES`·`DESCRIPTION_LINE_MAX_BYTES`·`TITLE_DESCRIPTION_TEXT`·`legacyByteWidth`·`stripForbiddenNameChars`는 `shared/protocol`에서 import. `command`·`reject`는 `./types.js`. composer를 쓰지 않는다(D19)
  - [x] T8.3 — Add raw-line branch before the action branch in interpretCommandLine
    - `interpretCommandLine.ts`: `import { interpretCoreVerbCommand } from './interpretCoreVerbCommand.js'` 줄 바로 뒤 `import * as titleDescription from './interpretTitleDescriptionCommand.js'` 1줄, `    return interpretSayCommand(isSpeech(line) ? line.trim() : chatHeadOf(line))` 줄 바로 뒤(`  if (entry?.handler === 'action')` 앞) 2줄 `  if (titleDescription.isTitleDescriptionHandler(handlerName))` / `    return titleDescription.interpretTitleDescription(handlerName, parsed, line)`. `HANDLERS` 행은 더하지 않는다(D15)
  - [x] T8.4 — Add fast-check property that no line yields bad_payload
    - 새 `packages/client/src/commandLine/interpretTitleDescriptionCommand.property.test.ts`: 임의 앞부분(임의 유니코드·이름 금지 문자·공백 섞음) + ` ` + 동사(`칭호`·`칭`·`칭호삭제`·`칭호삭`·`묘사`·`묘`) 줄, 동사만 있는 줄에 대해 결과가 `reject`이거나 `clientCommandSchema.safeParse` 성공인 `command`다(말하기 끝 글자로 끝나는 줄은 생성기에서 뺀다)
- **Completion Criteria**:
  - [x] `pnpm --filter client exec vitest run src/commandLine/interpretTitleDescriptionCommand.test.ts src/commandLine/interpretTitleDescriptionCommand.property.test.ts` 통과
  - [x] 기존 입력란 테스트가 수정 없이 통과(`pnpm --filter client exec vitest run src/commandLine`), P-T 출력이 허용 목록 안
  - [x] `git diff "$MB" -- packages/client/src/commandLine/interpretTitleDescriptionCommand.test.ts | grep -cE '^\+[^+].*// (alias\.c:(329|335|339|353)|command12\.c:(480|487|492))'`가 7 이상
  - [x] P-A: `git diff --numstat "$MB" -- packages/client/src/commandLine/interpretCommandLine.ts` 첫째 열 3·둘째 열 0
  - [x] `git diff "$MB" -- packages/client/src/commandLine/interpretCommandLine.ts | grep -nE "^\+[^+].*\['(set_title|clear_title|description)'"`가 출력 0, exit 1(`HANDLERS` 행 없음)
  - [x] P-L·P-N 출력 없음(`interpretCommandLine.ts` ≤ B+3, 새 파일 < 120·< 300·< 150), P-F exit 0(`oracleVerbTable.ts`·`tokenizeCommandLine.ts`·`resolveVerb.ts`·`composer*.ts`·`useComposer.ts`·`interpretRenameRememberCommand.ts` 포함)
  - [x] P-Q 통과
- **Done**: af804778026264220947a128af587ec217f34797
- **Commit**: `feat(client): 입력란 칭호·칭호삭제·묘사를 원문 규칙대로 보낸다`
  ```
  세 동사를 원문 줄을 받는 분기로 해석한다. 칭호는 인자가 없으면 보기,
  동사 앞 원문이 78바이트를 넘으면 거부, 그 밖은 공백까지 그대로 보낸다.
  칭호삭제는 인자를 읽지 않는다. 묘사는 동사만이면 지우고, 동사 포함 줄이
  31바이트를 넘으면 거부한다. 이름 금지 문자를 지운 뒤 빈칸만 남으면 칭호는
  보기, 묘사는 지우기로 보내 정상 줄이 와이어 검증에 걸리지 않게 한다.

  Refs #346
  Refs #206
  ```

### [x] Story 9: 칭호·묘사 확인 문구와 칭호 열을 표시한다
- **Type**: tdd
- **Goal**: 두 이벤트가 스펙 §3.7 다섯 문구로 그려지고, 누구 상세·사용자검색·건강·정보의 칭호 열이 `displayTitle(event.title, …)`로 바뀌며(누구 상세만 35바이트 절단), 칭호가 없는 결과의 기존 출력은 그대로다.
- **Tasks**:
  - [x] T9.1 — Write failing literal tests for describeTitleDescriptionEvent
    - 새 `packages/client/src/components/describeTitleDescriptionEvent.test.ts`(P-R 규약): T1 `change:'current'`·칭호 없음(검사 4·레벨 5) → `당신은 <levelTitle(4,5)> 철수입니다.` // alias.c:331, 칭호 40바이트 → 35바이트로 자른 칭호 // alias.c:331·:426-429, T4 `change:'set'` → `당신은 이제부터 <35바이트 절단> 철수입니다.` // alias.c:344, X3 `change:'cleared'` → `당신은 이제부터 <levelTitle> 철수입니다.`(자르지 않음) // alias.c:368, D2 `described{''}` → `당신은 서 있습니다.` // command12.c:482, D5 `described{'웃으며 '}` → `당신은 이제부터 웃으며 서 있습니다.` // command12.c:496, 색 코드 칭호 `{빨무한}검객` → `무한검객`, 그 밖 이벤트 → `undefined`
    - `describeEvent` 경유 결과가 같다
  - [x] T9.2 — Write failing title-column tests in new who and status sheet files
    - 새 `packages/client/src/components/describeWhoEvent.title.test.ts`: P1 // command5.c:479-481 상세 행 끝이 `displayTitle(title, class, level, true)`(40바이트 칭호 → 35바이트), 칭호 없는 행은 기존과 같은 `levelTitle`, 압축 누구는 칭호가 있어도 출력이 칭호 없을 때와 같다 // command5.c:390-414, P2 // command5.c:534 사용자검색 칭호 열이 자르지 않은 칭호를 `padLegacy(…, 20)`로 채움
    - 새 `packages/client/src/components/describeStatusSheet.title.test.ts`: P3 // command4.c:51 건강 첫 줄 `철수 : <칭호> (레벨 5)`, P4 // command4.c:262 정보 `[칭  호] <칭호>`(둘 다 자르지 않음), V2 // command4.c:106 건강 마지막 줄 ` 당신은 웃으며 서 있습니다.`, 칭호 없음 → 기존 출력과 같다
  - [x] T9.3 — Implement describeTitleDescriptionEvent and delegate from describeEvent
    - 새 `packages/client/src/components/describeTitleDescriptionEvent.ts`(< 50, `describeClassChangeEvent.ts` 모양, 문구는 `TITLE_DESCRIPTION_TEXT`, 칭호는 `displayTitle`)
    - `describeEvent.ts`: `import { describeClassChangeEvent } from './describeClassChangeEvent'` 줄 바로 뒤 import 1줄, `  if (classChangeText !== undefined) return classChangeText` 줄 바로 뒤 2줄(`const titleDescriptionText = describeTitleDescriptionEvent(event)` / `if (titleDescriptionText !== undefined) return titleDescriptionText`)
  - [x] T9.4 — Replace levelTitle calls with displayTitle in who and status sheet
    - `describeWhoEvent.ts`: 15행 import의 `levelTitle` → `displayTitle`, 62행 `    levelTitle(player.class, player.level)` → `    displayTitle(player.title, player.class, player.level, true)`, 119행의 `levelTitle(event.class, event.level)` → `displayTitle(event.title, event.class, event.level, false)`. `compactCell`은 고치지 않는다
    - `describeStatusSheet.ts`: 9행 import의 `levelTitle` → `displayTitle`, 87행·102행의 `levelTitle(event.class, event.level)` → `displayTitle(event.title, event.class, event.level, false)`. 90행 묘사 줄은 고치지 않는다
- **Completion Criteria**:
  - [x] `pnpm --filter client exec vitest run src/components/describeTitleDescriptionEvent.test.ts src/components/describeWhoEvent.title.test.ts src/components/describeStatusSheet.title.test.ts src/components/describeWhoEvent.test.ts src/components/describeStatusSheet.test.ts src/components/describeLookEvent.test.ts` 통과(기존 세 파일은 수정 없이 통과)
  - [x] `git diff "$MB" -- packages/client/src/components/describeTitleDescriptionEvent.test.ts | grep -cE '^\+[^+].*// (alias\.c:(331|344|368)|command12\.c:(482|496))'`가 5 이상
  - [x] `git diff "$MB" -- packages/client/src/components/describeWhoEvent.ts packages/client/src/components/describeStatusSheet.ts | grep -nE '^\+[^+].*levelTitle'`가 출력 0, exit 1
  - [x] P-A: `git diff --numstat "$MB" -- packages/client/src/components/describeEvent.ts` 첫째 열 3·둘째 열 0, `describeWhoEvent.ts` 둘째 열 3, `describeStatusSheet.ts` 둘째 열 3
  - [x] P-L·P-N 출력 없음(`describeEvent.ts` ≤ B+3, `describeWhoEvent.ts` ≤ B+3, `describeStatusSheet.ts` ≤ B+3, 새 파일 < 50·< 120·< 150·< 150), P-F exit 0(`EventLog.tsx`·`describeLookEvent.ts`·`legacyPad.ts`·`App.tsx` 포함), P-T 허용 목록 안
  - [x] P-Q 통과
- **Done**: 7a45e2f500d89e4867253523592e7b995c7e9aec
- **Commit**: `feat(client): 칭호·묘사 확인 문구와 칭호 열을 그린다`
  ```
  칭호 보기·설정·삭제와 묘사 결과를 원문 다섯 문구로 그리고, 칭호 보기·설정
  확인과 누구 상세 행에서만 35바이트에서 자른다. 누구 상세·사용자검색·건강·
  정보의 칭호 열은 고른 칭호가 있으면 색 코드를 지운 칭호를, 없으면 직업·레벨
  칭호를 그린다. 칭호가 없는 결과와 압축 누구의 출력은 그대로다.

  Refs #346
  Refs #206
  ```

### [ ] Story 10: 칭호·묘사 기준 절을 더하고 프로토콜·동사·저장·정보 문서를 갱신한다
- **Type**: config
- **Goal**: `docs/specs/growth-personal-commands.md`에 `## 칭호·묘사` 절을 두고 §후속 표 갈래 D 행을 "이식됨"으로 고치며(D18), `transport-protocol.md`(상단 bump 행 이력 보존 규칙 포함)·`command-line-verbs.md`·`persistence.md`·`info-commands.md`·`command-aliases.md`를 갱신한다.
- **Tasks**:
  - [ ] T10.0 — Merge develop if ahead and re-measure baselines before editing docs
    - P-M 1단계를 실행하고, develop이 앞서면 P-M 전체(재번호·#62 행·B 재측정)를 끝낸 뒤 시작한다
  - [ ] T10.1 — Add title and description section to growth-personal-commands.md
    - `## 칭호·묘사` 절(< 170줄)을 `## 후속 자리` 바로 앞(develop이 더한 절이 있으면 그 뒤)에 둔다: 구성 요소 표(스펙 §3.1), 원본 판정 표 T1~T5·X1~X3·R1~R6·D1~D5(원본 줄 번호), 표시 자리 표(§1.1.3·§1.1.4), 저장 필드(§3.2), 와이어 요약(§3.3, 번호 표기 없음), 순수 규칙(§3.4), 서버 흐름·표시 채우기(§3.5), 입력란(§3.6), 표시(§3.7), 원본과의 알려진 차이(§3.9), 되돌림 절차(`$unset` 스크립트), 유효한 결정(D1~D20 중 유효 항목), `### 테스트 위치`(이 토픽 새 테스트 파일 목록)
    - §후속 표의 `| 3 | \`title-description-commands\` | 칭호, 칭호삭제, 묘사 | …` 행을 `이식됨 — [§칭호·묘사](#칭호묘사)이 기준이다`로 고친다(수정 1줄). 3행 머리글("나머지 여섯 동사")과 도입 문단, 346행 목록 문장은 고치지 않는다(D18)
  - [ ] T10.2 — Update transport-protocol.md constant, bump rows and wire lists
    - 31행 `PROTOCOL_VERSION = NN` 문장(수정 1줄)
    - 상단 기존 `- 직전 bump(…)` 행: 맨 앞 `직전`만 `그 전`으로(수정 1줄). 그 행 **바로 위**에 새 행 `- 직전 bump(NN-1 → NN, 프로토콜 vNN)는 #346 \`칭호\`·\`칭호삭제\`·\`묘사\`의 명령 \`character:showTitle\`·\`character:setTitle\`·\`character:clearTitle\`·\`character:setDescription\`과 이벤트 \`character:title\`·\`character:described\` 신설, \`info:result\` 누구 접속자·사용자검색·건강·정보의 선택 키 \`title\` 추가다(\`protocol/titleDescriptionCommands.ts\`·\`protocol/titleDescriptionEvents.ts\`). 판별 union variant와 \`strictObject\` 새 키로 구버전이 거부해 올렸고, 번호는 병합 직전 develop(NN-1) + 1이며 상세는 [\`growth-personal-commands.md\`](growth-personal-commands.md)가 소유한다.` 1줄
    - 명령 목록: `` - `{ type: 'progress:classChangeOpen', id?: string }` · … `` 줄(현 136행) 바로 뒤 네 명령 형태·응답(보기·설정·삭제 성공 `character:title`, 묘사 `character:described`, 칭호 없음 삭제 `error{rule_rejected}`)·기준 문서 링크 1줄
    - `info:result` 목록: `  - health·info: \`protocol/infoSheetEvents.ts\`의 …` 줄(현 346행) 바로 뒤 `  - who 접속자·whois·health·info는 선택 키 \`title?\`(고른 칭호 원문, 없으면 키 없음, #346)을 싣는다. 건강·봐 자신·사람의 \`description\`은 캐릭터 묘사 저장값이다.` 1줄
    - 이벤트 목록: `` - `{ type: 'progress:classChangeComposing' }` · … `` 줄(현 382행) 바로 뒤 두 이벤트 형태(`correlationId` 없음, 본인 1건) 1줄
    - 하단 bump 요약의 마지막 항목(지금 `  - 63→64: #346 …`, 병합 뒤면 develop의 마지막 항목) 바로 뒤 `  - NN-1→NN: #346 …` 1줄(명령 넷·이벤트 둘·`info:result` 선택 키 `title`, 파일명)
  - [ ] T10.3 — Add three verb rows and trim the #346 row in verbs doc
    - 매핑 표 `` | `change_class` (직업전환) — 아홉 동사 밖, #346 | … `` 행(현 37행) 바로 뒤 `set_title`(칭호, `global.c:371`, `alias.c:322-351`)·`clear_title`(칭호삭제, `global.c:372`, `alias.c:353-370`)·`description`(묘사, `global.c:350`, `command12.c:463-498`) 3행. 인자 열은 "원문 줄", 결과 열은 각 명령과 로컬 거부, 기준 문서 링크
    - 남는 passthrough 표 `| #346 성장·개인 설정 | …` 행에서 `` `set_title`(칭호), `clear_title`(칭호삭제), `description`(묘사), `` 만 지운다(수정 1줄, 다른 동사 이름은 MB 그대로)
  - [ ] T10.4 — Add title and description rows after aliases in persistence.md
    - 필드 표 `` | `aliases` | … `` 행(현 53행) 바로 뒤 `title`(바이트 폭 ≤ 78, optional, 키 부재·`''` = 직업·레벨 칭호, 금지 문자 검사 없음, backfill·`schemaVersion` bump 없음, 되돌릴 때 `$unset`)·`description`(바이트 폭 ≤ 79, 끝 공백까지 원본 저장값) 2행
  - [ ] T10.5 — Update stale title and description lines in info-commands.md
    - 187행 `description`(건강) 값 칸을 캐릭터 묘사 저장값(송출 정규화)으로 고치고, 바로 뒤 `` | `title` (건강·정보) | 고른 칭호 원문(없으면 키 없음) — 그리기는 `displayTitle` | c4:51·262 | `` 1행을 더한다
    - 306행 "사용자 지정 칭호(`ply_titles`)" 구절을 지우고 칭호가 재현됨을 반영(수정 1줄), 323행 "묘사는 빈 문자열(…), 칭호는 늘 직업·레벨 칭호다" 구절 수정(1줄), 367행 L-D4 사람 묘사(결혼 문구 없음은 유지) 수정(1줄), 389행 H-D6 수정(1줄) — 각 줄은 [`growth-personal-commands.md`](growth-personal-commands.md) §칭호·묘사를 가리킨다
  - [ ] T10.6 — Update D16 row in command-aliases.md
    - 193행 `| D16 칭호 분리 | …` 행의 결정 칸을 "칭호는 `aliases`와 별개 캐릭터 필드 `title`로 이식됐다(#346, [`growth-personal-commands.md`](growth-personal-commands.md) §칭호·묘사)" 취지로 고친다(수정 1줄). 12행 범위 밖 문장은 고치지 않는다
- **Completion Criteria**:
  - [ ] `grep -nE '^## 칭호·묘사' docs/specs/growth-personal-commands.md` 출력 1줄, `grep -cE '(alias\.c:(329|335|339|359|364|402|415|421|426)|command12\.c:(470|480|487|492|496))' docs/specs/growth-personal-commands.md`가 12 이상
  - [ ] `grep -nE '나머지 여섯 동사' docs/specs/growth-personal-commands.md` 출력 1줄(3행 머리글 불변, D18)
  - [ ] P-B 상단 bump 행 검사 세 줄 모두 `OK`
  - [ ] `git diff "$MB" -- docs/specs/transport-protocol.md | grep -E '^\+[^+]' | grep -vE '^\+(- 직전 bump\(|- 그 전 bump\(|  - [0-9]+→[0-9]+: |\*\*`version\.ts`\*\*)' | grep -nE 'v[0-9]{2}|PROTOCOL_VERSION = [0-9]'`가 출력 0, exit 1
  - [ ] `grep -cE 'set_title|clear_title' docs/specs/command-line-verbs.md`가 2(매핑 표 두 행뿐), `grep -nE '^\| #346 성장·개인 설정 \|.*(set_title|clear_title|`description`)' docs/specs/command-line-verbs.md`가 출력 0, exit 1
  - [ ] `grep -nE '묘사 영속 필드가 없다' docs/specs/info-commands.md`가 출력 0, exit 1
  - [ ] P-A: `git diff --numstat "$MB" -- docs/specs/transport-protocol.md` 둘째 열 2(첫째 열 7), `docs/specs/command-line-verbs.md` 둘째 열 1(첫째 열 4), `docs/specs/persistence.md` 둘째 열 0(첫째 열 2), `docs/specs/info-commands.md` 둘째 열 5(첫째 열 6), `docs/specs/command-aliases.md` 둘째 열 1(첫째 열 1), `docs/specs/growth-personal-commands.md` 둘째 열 1
  - [ ] P-G 번호 표기 검사 출력 0, exit 1. P-L(`transport-protocol.md` ≤ B+10, `command-line-verbs.md` ≤ B+3, `persistence.md` ≤ B+2, `info-commands.md` ≤ B+4, `command-aliases.md` ≤ B+0, `growth-personal-commands.md` ≤ B+170) 출력 없음, P-F exit 0(`save-policy.md` 포함), P-T 허용 목록 안
  - [ ] P-Q 통과
- **Commit**: `docs(specs): 칭호·묘사 기준 절을 더하고 프로토콜·동사·저장 문서를 고친다`
  ```
  성장·개인 설정 기준 문서에 칭호·칭호삭제·묘사의 원본 판정 표, 저장 필드,
  서버 흐름, 입력란·표시, 원본과의 차이, 되돌림 절차를 담은 절을 두고 후속
  표의 해당 갈래를 이식됨으로 고친다. 프로토콜 문서는 기존 직전 bump 행을 그
  전으로 내리고 새 행과 명령·이벤트·결과 선택 키 줄, 요약 항목을 더한다. 동사
  매핑 세 행을 더하고 남는 passthrough 표에서 세 동사를 지우며, 저장 필드 표와
  정보 명령·줄임말 문서의 낡은 칭호·묘사 문장을 고친다.

  Refs #346
  Refs #206
  ```

## 스펙과 다르게 판단한 점

1. **기존 테스트 수정 허용 목록에 `markCharacterDirty.test.ts` 추가(확정 전 확인 필요)**: `packages/server/src/world/markCharacterDirty.test.ts` 543-591행 `스키마 드리프트 가드`가 `Object.keys(characterSchema.shape).sort()`를 고정 목록 `EXPECTED_KEYS`와 비교한다. 스키마에 `title`·`description`을 더하면 이 테스트는 반드시 실패한다(`aliases`도 이 목록에 들어 있어, 줄임말 토픽도 같은 수정을 했다). 스펙 §3.8 허용 목록에는 이 파일이 없다. 그대로 두면 Story 2가 P-X 정지 규칙에 걸려 진행할 수 없으므로, 계획은 이 파일을 별도 "계획 추가" 줄로 P-T에 넣었다(2행 추가·삭제 0·B+2). 가드 주석이 "스칼라면 이 기대 목록만 갱신하라"고 지시하는 갱신이다. 받아들이지 않으면 스펙 §3.8을 먼저 고쳐야 한다.
2. **`combatLogFilter.test.ts` 상한 B+10 → B+11**: `character:title` 견본은 필수 키가 여섯이라 가장 짧은 값으로 써도 한 줄이 약 107자다. printWidth 100(`.prettierrc.json`)에서 Prettier가 여는 줄 + 키 6줄 + 닫는 줄 = 8줄로 펼친다. `character:described` 견본 1줄과 `EXPECTED` 2행을 더하면 11줄이다. 스펙 표는 `FIXTURES`를 "최대 8줄"로 잡아 1이 모자란다. 계획은 N=11로 정했다.
3. **저장 스키마를 `titleDescriptionCommands.ts`에 둔다**: 스펙 §3.2는 `character.ts`에 `z.string().max(…).refine(…).optional()`을 바로 쓰는 모양을 보였다. 이 식은 한 줄이 100자를 넘어 Prettier가 필드마다 여러 줄로 펼치므로 상한 B+6(import 1 + 주석 2 + 필드 2)을 넘는다. 같은 식을 `storedTitleSchema`·`storedDescriptionSchema`로 shared `titleDescriptionCommands.ts`에 두고 `character.ts`는 import 1줄 + 필드 한 줄씩만 둔다(`aliasEntrySchema` 선례). 판정 내용(길이만)은 스펙 그대로다.
4. **라우터 등록 블록에 주석 없음**: 스펙 §3.8은 "주석 1 + 6줄"로 적었다. 실제 블록은 `if` + `const` + `registry.set` 4줄 + `}` = 7줄이라 주석까지 넣으면 import 1줄과 합쳐 9줄이 되어 상한 B+8을 넘는다. 바로 위 직업전환 블록처럼 주석 없이 쓴다(상한은 그대로).
5. **스펙이 적지 않은 낡은 주석·문서 줄 수정**: 묘사를 채우면 거짓이 되는 다음 줄을 함께 고치고, 그 줄 수를 P-A 기대 삭제 수에 넣었다 — `infoSheetCommand.ts` 91행 JSDoc, `infoLook.ts` 230행 JSDoc(스펙이 적은 `infoSheetEvents.ts` 31행 주석과 같은 종류), `info-commands.md` 187행(값 표 `description`)·306행("사용자 지정 칭호 … 재현하지 않는다"). 스펙이 적은 `info-commands.md` H-D6·L-D4·323행 문장과 합쳐 그 문서는 수정 5줄, 추가 1행(B+4 안)이다. `command-aliases.md` D16은 "한 줄"을 새 줄 추가가 아니라 기존 D16 행 수정으로 해석했다(B+0, 삭제 1).
6. **스펙 줄 수 표에 없는 파일의 N**: `growth-personal-commands.md` B+170(새 절 상한, 직업전환 절이 168줄), `command-aliases.md` B+0, `markCharacterDirty.test.ts` B+2, `streamChannel.test.ts` B+2(P-M 3단계 이후에만)를 이 계획이 정했다.
7. **`transport-protocol.md`의 `info:result` 하위 줄**: 스펙은 이 문서에 "bump 행"만 적었다. 선례처럼 명령·이벤트 목록 줄과 하단 요약을 더하고, 기존 who·whois 형태 줄(344·345행)을 고치는 대신 `title?`을 설명하는 하위 줄 1줄을 더해 삭제 수를 2로 유지한다(B+10 안, 추가 5줄).
8. **`index.ts` export 범위**: 스펙의 export 블록 셋을 타입 export 없이 쓴다. 상수·문구·스키마를 모두 싣고 타입까지 넣으면 B+24를 넘을 수 있어서다. 타입은 `Extract<ClientCommand|ServerEvent, …>`로 얻는다.
9. **추가 테스트 파일**: 스펙에 이름이 없는 `titleDescriptionCommands.property.test.ts`(와이어 ⊂ 저장 property를 스키마 쪽에), `playerTitle.property.test.ts`, `character/titleDescription.test.ts`(서버 순수 규칙), `handlers/titleDescription.test.ts`·`.property.test.ts`, `interpretTitleDescriptionCommand.property.test.ts`를 둔다. 모두 400줄 미만이다.
