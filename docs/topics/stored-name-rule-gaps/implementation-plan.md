# Implementation Plan: stored-name-rule-gaps

## Overview

이름 금지 집합에 남은 보이지 않는 문자를 더하고, 이미 저장된 줄임말과 메모 보낸이 이름이 그 규칙에 막히지 않게 한다. Story는 다섯이다. 줄임말 삭제(1) → 메모 보낸이 이름(2) → 금지 집합과 번호(3) → 남은 주석과 테스트(4) → 기준 문서(5). 집합을 넓히기 전에 저장 데이터가 빠져나갈 길을 먼저 낸다. 각 Story를 혼자 커밋해도 빌드와 전체 테스트가 통과한다.

## Spec Reference

> Based on: `docs/topics/stored-name-rule-gaps/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #392 (이 토픽이 닫는다). #386과 #304는 일부만 다루므로 닫지 않는다

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다. 줄 번호는 develop `71e98690`에서 읽은 값이다. 밀렸으면 함수 이름을 따른다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/stored-name-rule-gaps/`에 둔다.

```bash
git fetch origin
MB=$(git merge-base origin/develop HEAD)
S=packages/server/src; C=packages/client/src; H=packages/shared/src
```

### P-B develop 병합과 번호

Story 경계마다 `git log --oneline HEAD..origin/develop`을 본다. 새 커밋이 있고 작업 트리가 깨끗할 때만 `git merge --no-commit origin/develop`으로 받아 충돌을 정리하고 커밋한다. 그 뒤 `MB`를 다시 재고 P-V를 다시 돌린다. rebase는 하지 않는다. `PROTOCOL_VERSION`은 origin/develop의 값 + 1이다. develop이 앞서면 병합한 뒤 다시 매긴다.

### P-L 줄 수 상한

새 코드·테스트 파일은 400줄 미만이다. 고친 파일은 400줄을 넘지 않는다(`$H/protocol/index.ts`는 540줄까지).

### P-F 동결

각 Story 커밋 전 아래가 exit 0이다. 저장 스키마와 게시판의 이름 정리는 바꾸지 않는다. `$S/repo`는 Story 4가 주석만 고치므로 Story 1~3에서만 이 목록에 넣는다.

```bash
git diff --exit-code "$MB" -- data "$H/schema" "$S/board" "$S/vote" "$S/family" "$S/bank" "$S/save" "$S/combat" "$S/world" "$S/index.ts" "$S/ws/plugin.ts" "$S/character"
git diff --exit-code "$MB" -- "$S/repo"   # Story 1~3
```

### P-T 고치는 기존 테스트

다음만 새 규칙에 맞게 고친다. 그 밖의 기존 단언은 고치거나 지우지 않는다.

- `$H/protocol/aliasCommands.stored.test.ts` `삭제 명령은 거부한다` → 받는다
- `$H/protocol/aliasCommands.test.ts` 삭제의 `이름 금지 문자를 거부한다` → 받는다
- `$C/commandLine/interpretAliasCommand.test.ts` `a\u200Bb 줄`의 로컬 거부 → `alias:delete` 명령
- `$H/protocol/memoEvents.test.ts` `sender 금지 문자`의 기대 `true` → `false`
- `$S/memo/memoService.test.ts` 이름 정규화 표에서 금지 문자를 그대로 둔다고 적은 행이 있으면 새 결과로
- `$H/protocol/chatText.invisible.test.ts` 드리프트 테스트의 기대 집합과 새 문자 표
- `$H/protocol/version.test.ts`, `$H/protocol/index.test.ts`의 번호
- `$C/commandLine/interpretAliasCommand.property.test.ts`, `nameInvisibleChars.property.test.ts`에서 줄임말 삭제의 금지 문자 거부를 단언한 곳이 있으면 그 단언

### P-X 계획 밖 변경

P-T에 없는 기존 단언이 깨지거나, P-F 파일을 고쳐야 하거나, P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`가 모두 exit 0이다.

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

## Story List

### [x] Story 1: 금지 문자가 든 줄임말을 지운다

- **Type**: tdd
- **Goal**: 저장된 이름을 그대로 보내거나 보이는 글자만 쳐서 지울 수 있다(G2, G3, 스펙 §3.2).
- **Tasks**:
  - [x] T1.1 — Write failing tests for deleting stored aliases
    - 와이어: 금지 문자가 든 1~64자 삭제 이름을 받는다. 빈 이름과 65자는 거부한다. 정의는 여전히 거부한다.
    - 입력란: 금지 문자가 든 14바이트 이하 이름은 `alias:delete`로 나간다. 14바이트를 넘으면 로컬 거부다.
    - 서버(`$S/ws/handlers/aliases.delete.test.ts`, 새 파일): 정확히 같은 항목을 지운다. 보이는 글자만 쳐서 금지 문자가 든 항목을 지운다. 정확히 같은 항목과 보이는 글자가 같은 항목이 함께 있으면 순서와 관계없이 정확한 쪽을 먼저, 다음 요청에서 나머지를 지운다. 보이는 글자가 같은 항목이 둘이면 첫 항목 하나만 지운다. 금지 문자뿐인 요청은 정확히 같은 항목만 지우고, 없으면 원문 문구로 거부한다. 금지 문자뿐인 이름의 항목이 보통 요청에 지워지지 않는다. 거부하면 등록도 마킹도 0회다.
  - [x] T1.2 — Relax the delete path
    - `$H/protocol/aliasCommands.ts`의 `aliasDeleteCommandSchema`에서 금지 문자 검사를 뺀다. 머리 주석의 문자 위생 문장도 고친다.
    - `$C/commandLine/interpretAliasCommand.ts`의 `interpretDelete`는 바이트 폭만 본다. `isUnstorableName`은 쓰는 곳이 없어지면 지운다.
    - `$S/ws/handlers/aliases.ts`에서 지울 항목을 고르는 함수를 나눈다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `pnpm --filter server exec vitest run src/ws/handlers/aliases src/ws/aliasLiveWorld.integration.test.ts` exit 0
  - [x] 새 테스트가 고치기 전 코드에서 실패한 기록이 로컬 폴더에 있다
  - [x] P-F·P-L 통과
- **Done**: e42c7d7987b9aa09cccc3548296986b77d176f5d
- **Commit**: `fix: 보이지 않는 문자가 든 줄임말을 지울 수 있다`
  ```
  금지 문자 규칙보다 먼저 저장된 줄임말은 목록에 보이지만 입력란과 스키마가 이름을
  거부해 지울 수 없었다. 같은 이름이 없으면 보이는 글자가 같은 첫 항목을 지운다.

  Refs #392
  ```

### [x] Story 2: 메모 보낸이 이름을 정리해 보낸다

- **Type**: tdd
- **Goal**: 메모와 우편이 같은 함수로 보낸이 이름을 정리한다(G4, G5, 스펙 §3.3).
- **Tasks**:
  - [x] T2.1 — Write failing tests for the memo sender name
    - `$S/memo/memoService.senderName.test.ts`(새 파일). `mailService.senderName.test.ts`와 같은 사례를 `toMemoView`에 돌리고 결과가 `memo:delivered` 스키마를 통과하는지 본다. 이름이 깨진 메모와 정상 메모가 함께 있으면 둘 다 나간다.
    - `$H/protocol/memoEvents.test.ts`의 `sender 금지 문자`를 뒤집는다.
  - [x] T2.2 — Share the sender name projection
    - 우편의 `toSenderName`과 "누군가"를 서버의 새 파일(`$S/character/`는 P-F이므로 `$S/mail/senderName.ts`)로 옮기고 `mailService.ts`와 `memoService.ts`가 함께 쓴다. 우편의 기존 테스트는 고치지 않는다.
    - `$H/protocol/memoEvents.ts`의 `sender`에 이름 금지 문자 검사를 더하고 주석을 고친다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `pnpm --filter server exec vitest run src/memo src/mail` exit 0
  - [x] `git diff --exit-code "$MB" -- packages/server/src/mail/mailService.senderName.test.ts packages/server/src/mail/mailService.test.ts` exit 0
  - [x] P-F·P-L 통과
- **Done**: 13b312cafd45fec96df0d3522bfddac2a6e497c3
- **Commit**: `fix(server): 메모의 보낸이 이름에서 금지 문자를 지우고 보낸다`
  ```
  우편과 게시판은 보낸이 이름을 정리하는데 메모만 저장된 값을 그대로 보냈다.
  우편의 정리 함수를 함께 쓰고, 이벤트도 금지 문자를 거부한다.

  Refs #386
  ```

### [x] Story 3: 이름 금지 집합을 넓힌다

- **Type**: tdd
- **Goal**: 남은 보이지 않는 문자를 이름에서 막고 빈 말로 본다(G1, 스펙 §3.1·§3.4).
- **Tasks**:
  - [x] T3.1 — Write failing tests for the added characters
    - `$H/protocol/chatText.invisible.test.ts`의 새 문자 표에 스펙 §3.1의 각 범위 양 끝과 가운데를 더한다. 드리프트 테스트의 기대 집합에 같은 범위를 더한다. 범위 바로 밖의 문자(`U+FFFD`, `U+1342F`, `U+13441`, `U+1D158`, `U+1D15A`)와 보이는 서식 문자 `U+0600`은 이름에서 막지 않는다.
  - [x] T3.2 — Extend the forbidden set
    - `$H/protocol/chatText.ts`에 문자 모음 상수를 하나 더해 `INVISIBLE_CLASS`에 넣고 머리 주석을 고친다. 결합 문자의 배치는 ESLint `no-misleading-character-class`를 끄지 않고 통과하게 한다.
    - `$S/ws/fsm/sessionDeciders.ts`와 `$H/protocol/chatEvents.ts`의 진단용 문구가 점자 빈칸과 짝 없는 서로게이트, 이번 문자를 포함하게 고친다. 문자 이름을 길게 나열하지 말고 "보이지 않거나 거의 보이지 않는 문자"처럼 부류로 적는다.
  - [x] T3.3 — Bump the protocol version
    - P-B 규칙으로 번호를 81로 올리고 `version.ts`에 항목을 더한다: 이름 금지 집합 확장, `alias:delete` 이름의 금지 문자 검사 제거, `memo:delivered.sender`의 금지 문자 거부.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `pnpm --filter shared exec vitest run src/protocol/chatText src/protocol/version.test.ts src/protocol/index.test.ts` exit 0
  - [x] 새 테스트가 고치기 전 코드에서 실패한 기록이 로컬 폴더에 있다
  - [x] P-F·P-L 통과
- **Done**: 597110310cb95cc29ffa59d6a8e3e7f671d11d17
- **Commit**: `feat(shared): 이름 금지 집합에 거의 보이지 않는 문자를 더한다`
  ```
  행간 주석, 물체 자리, 카이티 숫자 기호, 이집트 문자 배치 기호, 음표 빈 머리가
  이름과 빈 말 판정을 지나갔다. 이름을 싣는 검사가 좁아져 프로토콜 번호를 올린다.

  Refs #392
  ```

### [x] Story 4: 남은 주석과 테스트 정리

- **Type**: tdd
- **Goal**: 길이 단위를 잘못 적은 주석과 상한을 지나지 않던 메모 property 테스트를 고친다(스펙 §3.4).
- **Tasks**:
  - [x] T4.1 — Cover the per-sender memo limit in the property test
    - `$S/memo/memoService.property.test.ts`의 가짜 저장소가 보낸이별 건수도 생성하게 하고, 두 상한의 판정 순서와 거부면 삽입 0회를 단언한다. 제품 코드는 이미 맞으므로 처음부터 통과한다. `writeMemo`의 보낸이별 상한 판정을 잠시 지우면 실패하는 것을 기록하고 되돌린다.
    - `$H/protocol/renameRememberCommands.property.test.ts`의 `expected` 식을 100자 안으로 나눈다. 판정은 바꾸지 않는다.
  - [x] T4.2 — Correct the length unit in comments
    - "UTF-16 길이" 주석을 코드 포인트로 고친다: `$S/repo/{mail,board,family}Repository.ts`, `$H/protocol/{alias,titleDescription,family,board,renameRemember}Commands.ts`. `memoCommands.ts`의 문장을 따른다. 코드는 바꾸지 않는다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `pnpm --filter server exec vitest run src/memo` exit 0
  - [x] `grep -rn 'UTF-16 길이' packages/server/src/repo packages/shared/src/protocol --include='*Repository.ts' --include='*Commands.ts'` 출력 0줄, exit 1
  - [x] `git diff HEAD -- packages/server/src/repo packages/shared/src/protocol/aliasCommands.ts packages/shared/src/protocol/titleDescriptionCommands.ts packages/shared/src/protocol/familyCommands.ts packages/shared/src/protocol/boardCommands.ts packages/shared/src/protocol/renameRememberCommands.ts`의 더하고 뺀 줄이 모두 주석이다(커밋 직전 기준)
  - [x] 상한 판정을 지웠을 때 실패한 기록이 로컬 폴더에 있다
  - [x] P-F(첫 명령)·P-L 통과
- **Done**: 8a85f8100feda560709f26a327e6d58dce77c9ea
- **Commit**: `test(server): 메모 property 테스트가 보낸이별 상한을 지난다`
  ```
  가짜 저장소가 보낸이별 건수를 늘 0으로 줘 상한 갈래를 지나지 않았다. Zod max가
  세는 단위를 UTF-16으로 잘못 적은 주석도 코드 포인트로 고친다.

  Refs #386
  Refs #392
  ```

### [ ] Story 5: 기준 문서

- **Type**: config
- **Goal**: 기준 문서가 새 규칙과 번호를 적는다.
- **Tasks**:
  - [ ] T5.1 — Update the reference documents
    - `docs/specs/transport-protocol.md`: 이름 금지 문자 규칙과 빈 판정, 번호 81과 이력, 결정 표.
    - `docs/specs/command-aliases.md`: `alias:delete`의 규칙, 입력란의 로컬 거부, 지울 항목을 고르는 순서, D18 행.
    - `docs/specs/growth-personal-commands.md` §메모: 보낸이 이름의 송출과 와이어.
    - `docs/specs/mail.md`: 이름 정리 함수의 위치. `docs/specs/auth-session.md`: 이름 금지 문자 설명.
- **Completion Criteria**:
  - [ ] P-V 다섯 명령이 모두 exit 0
  - [ ] `git diff --name-only HEAD -- docs/specs` 출력에 위 다섯 파일이 있다(커밋 직전 기준)
  - [ ] `git diff --name-only HEAD -- packages data` 출력 0줄
- **Commit**: `docs(specs): 넓힌 이름 금지 집합과 줄임말 삭제 규칙을 문서에 더한다`
  ```
  이름 정리를 함께 쓰는 자리와 프로토콜 번호를 올린 까닭을 적는다.

  Closes #392
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 보이는 글자로 고르다 엉뚱한 줄임말을 지운다 | 정확히 같은 것이 먼저다. T1.1이 함께 있는 경우를 순서를 바꿔 본다 |
| 새 문자가 이모지나 보통 글을 깨뜨린다 | 본문에서는 지우지 않는다. 기존 이모지 보존 테스트를 그대로 둔다 |
| 이미 만든 캐릭터 이름이 새 규칙에 걸린다 | 스펙 D5. 운영 중인 서버가 없고 #304가 배포 전에 다룬다 |
| 병행 토픽이 번호를 먼저 올린다 | P-B가 병합할 때마다 다시 매긴다 |

## Overall Acceptance Criteria

- [ ] G1: 스펙 §3.1의 문자를 이름에서 막고 그것뿐인 채팅은 빈 말이다
- [ ] G2: 금지 문자가 든 줄임말을 두 방법으로 지울 수 있다
- [ ] G3: 새 줄임말은 금지 문자를 거부한다
- [ ] G4: 메모 보낸이 이름이 우편과 같은 규칙으로 나간다
- [ ] G5: 저장 스키마가 바뀌지 않는다
- [ ] 모든 Story 커밋에서 P-V 다섯 명령이 exit 0이다
