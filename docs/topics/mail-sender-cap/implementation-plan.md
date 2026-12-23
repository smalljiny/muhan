# Implementation Plan: mail-sender-cap

## Overview

한 사람이 남의 우편함을 다 채우지 못하게 하고, 보낸이 이름의 송출과 쓰기 시작의 경합을 고친다. Story는 넷이다. 보낸이별 상한(1) → 보낸이 이름 정규화(2) → 쓰기 시작의 경합(3) → 기준 문서(4). 각 Story를 혼자 커밋해도 빌드와 전체 테스트가 통과한다.

## Spec Reference

> Based on: `docs/topics/mail-sender-cap/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #356 (이 토픽은 닫지 않는다. 커밋과 PR에는 `Refs #356`을 쓴다)

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다. 줄 번호는 develop `020ac20f`에서 읽은 값이다. 밀렸으면 함수 이름을 따른다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/mail-sender-cap/`에 둔다.

```bash
git fetch origin
MB=$(git merge-base origin/develop HEAD)
S=packages/server/src
P=packages/shared/src/protocol
C=packages/client/src/commandLine
```

### P-B develop 병합

Story 경계마다 `git log --oneline HEAD..origin/develop`을 본다. 새 커밋이 있고 작업 트리가 깨끗할 때만 `git merge --no-commit origin/develop`으로 받아 충돌을 정리하고 커밋한다. 그 뒤 `MB`를 다시 재고 P-V를 다시 돌린다. rebase는 하지 않는다.

### P-L 줄 수 상한

새로 만드는 파일과 이 토픽이 고치는 코드·테스트 파일은 모두 400줄 미만이다. `$P/index.ts`(532줄)는 이미 넘은 재수출 목록이라 예외이고, 이 토픽에서는 한 줄만 더한다.

기존 테스트 파일이 400줄에 닿으면 새 사례를 새 파일로 나눈다. 이름은 `mailService.senderCap.test.ts`, `mail.senderCap.test.ts`, `mailRepository.senderCount.test.ts`처럼 짓고, 나눈 파일도 완료 기준의 테스트 명령에 넣어 돌린다. 이때 기존 사례는 옮기지 않는다.

### P-F 동결

각 Story 커밋 전 아래가 exit 0이다. 와이어의 종류와 필드를 바꾸지 않고, 병행 토픽이 고치는 전투·세션 진입 파일과 메모를 건드리지 않는다.

```bash
git diff --exit-code "$MB" -- data "$P/version.ts" "$P/events.ts" "$P/commands.ts" "$P/chatText.ts" "$P/memoCommands.ts" "$P/memoEvents.ts" "$S/combat" "$S/world" "$S/save" "$S/bank" "$S/family" "$S/memo" "$S/ws/fsm" "$S/ws/liveEntryWiring.ts" "$S/ws/liveWorldWiring.ts" "$S/repo/memoRepository.ts" "$C/useCommandQueue.ts" "$C/commandQueue.ts" "$C/composer.ts" packages/client/src/App.tsx
```

### P-T 기존 테스트

기존 단언을 고치거나 지우지 않는다. 다음 셋만 허용한다.

1. `MailStore`나 `MailStoreMails`를 손으로 만든 가짜에 `countFromSender`를 더하는 것. 편지를 배열로 쌓는 가짜는 그 배열을 세고, 그 밖의 기본값은 0이다.
2. `composeMail`을 직접 부르는 기존 테스트(`$S/mail/mailService.test.ts`)의 인자에 행위자를 더하는 것. 기대값은 그대로다.
3. 우편 문구·상수·저장소 메서드를 나열한 기존 표에 새 항목을 더하고, 그 개수를 적은 제목과 단언(`$P/mailCommands.test.ts`의 `문구 키는 원문 10개 + 포트 3개다`)을 맞추는 것.

### P-X 계획 밖 변경

P-T의 세 경우 말고 기존 단언이 깨지거나, P-F 파일을 고쳐야 하거나, P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`가 모두 exit 0이다.

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

## Story List

### [x] Story 1: 한 사람이 남의 우편함을 다 채우지 못한다

- **Type**: tdd
- **Goal**: 한 보낸이가 한 받는 사람 앞에 쌓아 둘 수 있는 편지는 5통이고, 쓰기 전에 알린다(G1·G2, 스펙 §3.1).
- **Tasks**:
  - [x] T1.1 — Write failing tests for the per-sender limit
    - `$P/mailCommands.test.ts`: `MAIL_PER_SENDER_MAX`는 5이고 `MAILBOX_MAX_LETTERS`보다 작다. `senderFull` 문구.
    - `$S/repo/mailRepository.test.ts`: `countFromSender`는 받는 사람과 보낸이가 모두 맞는 문서만 센다. 같은 보낸이가 다른 사람에게, 다른 보낸이가 같은 사람에게 보낸 것은 세지 않는다. 두 id 각각에 대해 객체이거나 빈 값이면 reject된다.
    - `$S/mail/mailService.test.ts` 확정: 4통이면 저장하고 5통이면 `senderFull`로 거부하며 저장 0회. 다른 보낸이가 19통을 채운 우편함에 자기 것이 없으면 저장한다. 두 상한에 함께 걸리면 `mailboxFull`이다. 없는 이름이거나 줄이 없으면 두 건수를 세지 않는다. 자기 자신에게 보내는 편지도 5통이다. 새 조회의 오류를 그대로 던진다.
    - 같은 파일 시작: 20통이면 `mailboxFull`, 자기 것 5통이면 `senderFull`, 둘 다면 `mailboxFull`이고 `mail:composing`이 없다. 4통이면 `mail:composing`이다. 없는 이름이면 건수를 세지 않는다. 시작은 저장하지 않는다.
    - `$S/ws/handlers/mail.test.ts`: 자기 것 5통이면 `mail:compose`에 `error{rule_rejected}`로 `senderFull`을 받는다. 같은 보낸이가 4통인 상태에서 `mail:send` 둘을 잇달아 보내면 하나만 저장되고 하나는 거부된다. 시작 뒤 확정 전에 우편함이 20통이 되면 확정이 `mailboxFull`이다.
  - [x] T1.2 — Implement the limit
    - `$P/mailCommands.ts`에 `MAIL_PER_SENDER_MAX`와 `MAIL_TEXT.senderFull`("그 사람에게는 편지를 다섯 통까지만 보내 둘 수 있습니다.")을 더하고 `$P/index.ts`에서 상수를 내보낸다. 포트 문구임을 주석에 적는다.
    - `$S/repo/mailRepository.ts`에 `countFromSender(recipientId, senderId)`를 더하고 두 id를 스키마로 검증한다. `$S/mail/mailStore.ts`의 `MailStore`·`MailStoreMails`·`createMailStore`가 이를 넘긴다. 인덱스는 더하지 않는다.
    - `$S/mail/mailService.ts`: 두 상한의 판정을 함수 하나로 두고 `composeMail`과 `sendMail`이 함께 쓴다. `composeMail`은 행위자를 받는다. 머리 주석의 판정 순서와 상한 설명을 고친다.
    - `$S/ws/handlers/mail.ts`: `mail:compose`가 보낸이를 넘긴다. 레인과 게이트는 바꾸지 않는다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `pnpm --filter server exec vitest run src/mail src/repo/mailRepository src/ws/handlers/mail src/ws/router.mail.test.ts src/ws/mailLiveWorld.integration.test.ts` exit 0
  - [x] P-F·P-L 통과, 고친 기존 테스트의 diff가 P-T 범위 안이다
- **Done**: 63d2212effd851878f9a4bcf8302c1cf89c41ea4
- **Commit**: `fix(server): 한 사람이 남의 우편함을 다 채우지 못하게 한다`
  ```
  한 사람이 20통을 다 채우면 받는 사람이 지울 때까지 아무도 편지를 보내지 못했다.
  같은 사람에게 쌓아 둘 수 있는 편지를 보낸이마다 다섯 통으로 제한한다. 다 쓴 편지를
  버리지 않도록 쓰기 시작할 때도 두 상한을 본다. 원본에는 편지 수 제한이 없다.

  Refs #356
  ```

### [x] Story 2: 보낸이 이름을 다른 이름과 같은 규칙으로 내보낸다

- **Type**: tdd
- **Goal**: `mail:letters`의 보낸이 이름에 금지 문자가 없고 보이는 글자가 있다(G3, 스펙 §3.2).
- **Tasks**:
  - [x] T2.1 — Write failing tests for the sender name
    - `$P/mailEvents.test.ts`: 제어문자, 양방향 서식 문자, ZWJ, 폭 0 문자, 짝 없는 서로게이트가 든 `sender`를 거부한다. 평범한 한글·영문 이름과 가운데 공백이 있는 이름은 통과한다. 64자는 통과하고 65자는 거부한다.
    - `$S/mail/mailService.test.ts`: 금지 문자가 섞인 저장 이름은 지워서 나간다. 금지 문자뿐이거나 지운 뒤 공백뿐인 이름은 "누군가"다. 이모지가 든 이름이 반쪽으로 잘리지 않는다. 평범한 이름은 그대로다. 이름이 깨진 편지와 정상 편지가 함께 있으면 둘 다 나간다. 모든 결과가 `mailLettersEventSchema`와 `serverEventSchema`를 통과한다.
  - [x] T2.2 — Normalize on output and check on the wire
    - `$S/mail/mailService.ts`의 `toLetterView`: `stripForbiddenNameChars` → 코드 포인트로 자르기 → 비었거나 공백뿐이면 "누군가". 머리 주석의 송출 정규화 설명을 고친다.
    - `$P/mailEvents.ts`의 `mailLetterViewSchema.sender`에 `containsForbiddenNameChars` 검사를 더한다. 저장 스키마는 바꾸지 않는다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `pnpm --filter shared exec vitest run src/protocol/mailEvents.test.ts src/protocol/mailWire.test.ts` exit 0
  - [x] `git diff "$MB" -- "$S/repo/mailRepository.ts"`에 문서 스키마(`mailLetterDocSchema`)의 변경이 없다
  - [x] P-F·P-L 통과
- **Done**: 0c89da3c51bb1fb77790456c3e30c7a7defe2dc8
- **Commit**: `fix(server): 편지의 보낸이 이름에서 금지 문자를 지운다`
  ```
  금지 문자 규칙보다 먼저 저장된 이름이 편지 목록에 그대로 나갈 수 있었다. 다른 이름
  이벤트처럼 지워서 보내고, 남는 글자가 없으면 "누군가"로 보인다.

  Refs #356
  ```

### [x] Story 3: 쓰기가 시작되면 남은 줄임말 조각을 실행하지 않는다

- **Type**: tdd
- **Goal**: 쓰기 허락이 담긴 커밋 안에서 composer가 활성이 된다(G4, 스펙 §3.3).
- **Tasks**:
  - [x] T3.1 — Write a failing test for the gap
    - 새 `$C/useComposer.queueRace.test.tsx`. `useComposer`와 `useCommandQueue`를 `App.tsx`와 같은 방식(`active: ready && !composer.active`)으로 이은 작은 컴포넌트를 쓴다.
    - 허락이 담긴 커밋의 layout 단계가 끝난 때 composer가 이미 활성임을 본다. 컴포넌트의 부모 `useLayoutEffect`나 passive effect보다 먼저 도는 관찰 지점에서 확인하고, `useEffect`로 되돌리면 실패하는 것을 기록한다.
    - 줄임말 조각이 남아 타이머가 걸린 상태에서 허락이 오면 타이머가 지나도 남은 조각이 실행되지 않는다. 허락이 오지 않으면 지금처럼 실행된다.
    - 게시판 시작 이벤트(`board:composing`)로도 같은지 한 사례를 둔다.
  - [x] T3.2 — Process the start event in a layout effect
    - `$C/useComposer.ts`의 이벤트 처리 effect를 `useLayoutEffect`로 바꾸고, 이유를 주석 한두 줄로 적는다. 커서와 초기화의 코드는 바꾸지 않는다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `pnpm --filter client exec vitest run src/commandLine` exit 0
  - [x] 새 테스트가 고치기 전 코드에서 실패한 기록이 로컬 폴더에 있다
  - [x] P-F·P-L 통과, `$C/useComposer.test.tsx`의 기존 단언이 그대로다
- **Done**: f0ed0a15c334a5b8c4016e23044307bb3d9a7c37
- **Commit**: `fix(client): 글쓰기가 시작되면 남은 줄임말을 실행하지 않는다`
  ```
  쓰기 허락이 화면에 반영된 직후 줄임말 타이머가 먼저 돌면 남은 조각이 명령으로
  실행될 수 있었다. 허락을 같은 화면 갱신 안에서 처리해 틈을 없앤다.

  Refs #356
  ```

### [ ] Story 4: 기준 문서

- **Type**: config
- **Goal**: 기준 문서가 두 상한, 이름의 송출 규칙, 시작의 순서를 적는다.
- **Tasks**:
  - [ ] T4.1 — Update the mail reference
    - `docs/specs/mail.md`: 판정 순서와 시작의 상한 판정, 포트 문구 목록(셋 → 넷), 저장의 필터 설명(`senderId`가 더해짐), 와이어 상한 표(`MAIL_PER_SENDER_MAX`), `mail:letters`의 `sender` 규칙, 훅 설명(layout effect), 제약사항, 원본과의 차이, 결정 표를 고친다. 스펙 D1~D5 가운데 남길 것을 결정 표에 옮긴다.
    - 제약사항에 남은 한계를 적는다: 여러 캐릭터를 쓰면 우편함을 채울 수 있다. 상한까지 보낸 사람은 거부가 풀리는 것으로 받는 사람이 편지를 지웠음을 알 수 있다. 쓰는 동안 우편함이 차면 확정에서 거부되고 초안은 남지 않는다.
    - `docs/specs/` 전체에서 우편에 보낸이별 상한이 없다고 적은 다른 문장이 있으면 함께 고친다.
- **Completion Criteria**:
  - [ ] P-V 다섯 명령이 모두 exit 0
  - [ ] `grep -c 'MAIL_PER_SENDER_MAX' docs/specs/mail.md` 출력이 1 이상
  - [ ] `git diff --name-only HEAD -- packages data` 출력 0줄
- **Commit**: `docs(specs): 우편의 보낸이별 상한과 이름 규칙을 문서에 더한다`
  ```
  한 사람이 같은 사람에게 쌓아 둘 수 있는 편지는 다섯 통이고, 쓰기 시작할 때도 확인한다.

  Refs #356
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 상한이 다른 사람의 편지까지 센다 | T1.1이 두 id를 엇갈려 확인한다 |
| 시작의 판정이 확정의 판정을 대신해 경합에서 넘친다 | 확정이 늘 다시 본다. T1.1이 시작 뒤 우편함이 찬 경우를 본다 |
| 스키마를 좁혀 편지 목록 전체가 버려진다 | T2.1이 깨진 이름과 정상 이름을 섞어 이벤트 스키마를 통과하는지 본다 |
| layout effect로 바꿔 시작 이벤트를 두 번 처리하거나 재생한다 | `useComposer.test.tsx`의 기존 단언(StrictMode, `resetKey`)을 그대로 통과한다 |
| 경합 테스트가 고치기 전에도 통과한다 | T3.1이 되돌렸을 때의 실패를 기록한다 |

## Overall Acceptance Criteria

- [ ] G1: 한 보낸이는 5통까지만 쌓고, 다른 사람은 계속 보낼 수 있다
- [ ] G2: 상한에 닿았으면 쓰기를 시작하기 전에 알린다
- [ ] G3: 편지의 보낸이 이름에 금지 문자가 없고 빈 이름이 없다
- [ ] G4: 쓰기가 시작된 뒤 남은 줄임말 조각이 실행되지 않는다
- [ ] G5: 와이어의 종류와 필드, 저장 스키마, 다른 판정 순서와 문구가 그대로다
- [ ] 모든 Story 커밋에서 P-V 다섯 명령이 exit 0이다
