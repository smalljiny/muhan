# Implementation Plan: memo-delivery-loss

## Overview

보내지 못한 메모를 지우지 않고, 한 사람이 남의 메모함을 다 채우지 못하게 한다. Story는 셋이다. 송신 결과 전달과 편지 조회 생략(1) → 보낸이별 상한(2) → 기준 문서(3). 각 Story를 혼자 커밋해도 빌드와 전체 테스트가 통과한다.

## Spec Reference

> Based on: `docs/topics/memo-delivery-loss/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #386 (이 토픽은 닫지 않는다. 커밋과 PR에는 `Refs #386`을 쓴다)

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다. 줄 번호는 develop `62811d16`에서 읽은 값이다. 밀렸으면 함수 이름을 따른다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/memo-delivery-loss/`에 둔다.

```bash
git fetch origin
MB=$(git merge-base origin/develop HEAD)
S=packages/server/src
P=packages/shared/src/protocol
```

### P-B develop 병합

Story 경계마다 `git log --oneline HEAD..origin/develop`을 본다. 새 커밋이 있고 작업 트리가 깨끗할 때만 `git merge --no-commit origin/develop`으로 받아 충돌을 정리하고 커밋한다. 그 뒤 `MB`를 다시 재고 P-V를 다시 돌린다. rebase는 하지 않는다.

### P-L 줄 수 상한

새 코드·테스트 파일은 400줄 미만이다. `$S/ws/plugin.ts`(749줄)는 760줄을 넘지 않는다. `$S/ws/mailNoticeWiring.test.ts`(406줄)는 480줄을 넘지 않는다.

### P-F 동결

각 Story 커밋 전 아래가 exit 0이다. 와이어와 클라이언트를 바꾸지 않고, 병행 토픽이 고치는 전투·세션 진입 파일을 건드리지 않는다.

```bash
git diff --exit-code "$MB" -- packages/client data "$P/version.ts" "$P/events.ts" "$P/commands.ts" "$P/memoEvents.ts" "$S/combat" "$S/world" "$S/save" "$S/bank" "$S/family" "$S/mail" "$S/ws/fsm" "$S/ws/combatRoundNotifier.ts" "$S/repo/mailRepository.ts"
```

### P-T 기존 테스트

기존 단언을 고치거나 지우지 않는다. 다음 셋만 허용한다.

1. `safeSend`를 흉내 낸 가짜가 `boolean`을 돌려주게 하는 것(타입 인자의 `void` → `boolean`, 구현이 `true` 반환). `$S/ws` 아래 `roomChannelPortAssembly`·`liveWorldWiring`·`mailNoticeWiring`·`memoNoticeWiring`·`itemDropContainer`·`equipLiveWorld`·`itemUseLiveWorld`·`invisibleNameMasking`·`stealthLiveWorld` 테스트와 `handlers/globalChat.test.ts` 가운데 컴파일이나 기존 단언이 깨지는 곳에만 쓴다.
2. `MemoStore`나 `MemoStoreMemos`를 손으로 만든 가짜에 새 메서드를 더하는 것(`handlers/memo.testutil.ts`, `memo/memoStore.test.ts`, `memo/memoService.property.test.ts`). 기본값은 0건이다.
3. 메모 문구·상수·메서드·저장소 오류를 나열한 기존 표에 새 항목을 더하는 것.

### P-X 계획 밖 변경

P-T의 세 경우 말고 기존 단언이 깨지거나, P-F 파일을 고쳐야 하거나, P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`가 모두 exit 0이다.

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

## Story List

### [x] Story 1: 보내지 못한 메모를 남긴다

- **Type**: tdd
- **Goal**: 서버가 버린 송신 뒤에는 메모를 지우지 않고, 끝난 배치의 편지 조회를 하지 않는다(G1·G3, 스펙 §3.1·§3.3).
- **Tasks**:
  - [x] T1.1 — Write failing tests for the send result
    - `$S/ws/safeSend.test.ts`에 새 사례를 더한다. OPEN이 아님·버퍼 상한 초과·`send`의 동기 예외는 `false`, `send`를 부르면 `true`. 콜백으로 오는 오류는 `send`를 불렀으므로 `true`이고 지금처럼 소켓을 닫고 기록한다.
    - `$S/ws/memoNoticeWiring.test.ts`: 바인딩과 소켓이 있어도 `safeSend`가 `false`면 `createSendToCharacter`가 `false`를 돌려준다. 실제 `createSafeSend`·`createSendToCharacter`·`deliverMemos`를 잇고 가짜 소켓만 바꿔, 닫히는 중인 소켓과 버퍼가 찬 소켓에서 `deleteDelivered`가 0회이고 열린 소켓에서 1회인지 본다.
    - `$S/ws/mailNoticeWiring.test.ts`: 소켓이 버려 남은 메모를 다음 새 배치가 전달하고 지운다. 메모 전달을 기다리는 사이 레지스트리에서 빠지면 `hasLetters`가 0회다. 기다리는 사이 나갔다 다시 배치되면 새 배치 몫으로만 1회다. 메모 단계가 실패해도 같은 배치면 1회다.
  - [x] T1.2 — Return the result
    - `$S/ws/plugin.ts`의 `createSafeSend`가 `boolean`을 돌려준다. 닫기 코드와 로그는 그대로다. 함수 주석에 결과의 뜻(소켓에 넘겼는지이며 도착은 아님)을 적는다.
    - `$S/ws/roomChannelPortAssembly.ts`: `RoomChannelPortDeps.safeSend`의 타입을 `boolean`으로 바꾸고 `createSendToCharacter`가 그 값을 돌려준다. `$S/ws/memoNoticeWiring.ts`는 코드를 바꾸지 않고, 두 파일의 "버린 것을 구분하지 못한다"는 주석을 고친다. 비동기 전송 오류가 남는 한계는 적어 둔다.
    - `sendToCharacter`를 `void`로 받는 다른 의존 타입은 바꾸지 않는다.
  - [x] T1.3 — Skip the letter lookup of a finished placement
    - `$S/ws/mailNoticeWiring.ts`: 메모 전달 뒤 `isCurrentBatch()`가 거짓이면 `notify`를 부르지 않는다. 조회 뒤의 확인은 남긴다. `memoStore`가 없는 갈래는 그대로다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `pnpm --filter server exec vitest run src/ws/safeSend.test.ts src/ws/memoNoticeWiring.test.ts src/ws/mailNoticeWiring.test.ts src/ws/roomChannelPortAssembly.test.ts src/ws/backpressure.test.ts` exit 0
  - [x] P-F·P-L 통과, 고친 기존 테스트의 diff가 P-T의 1번뿐이다
- **Done**: ed55b02fbaabd2eaa373e72aaacc4806dcd812bf
- **Commit**: `fix(server): 보내지 못한 메모를 지우지 않는다`
  ```
  접속 순간 소켓이 닫히거나 송신 버퍼가 차서 서버가 메모를 버려도 보낸 것으로 알고
  지웠다. 버린 것을 알려 남겨 두고 다음 접속 때 다시 보낸다. 메모를 보내는 사이 나간
  사람의 편지는 조회하지 않는다.

  Refs #386
  ```

### [x] Story 2: 한 사람이 남의 메모함을 다 채우지 못한다

- **Type**: tdd
- **Goal**: 한 보낸이가 한 받는 사람 앞에 쌓아 둘 수 있는 메모는 5건이다(G2, 스펙 §3.2).
- **Tasks**:
  - [x] T2.1 — Write failing tests for the per-sender limit
    - `$P/memoCommands.test.ts`: `MEMO_PER_SENDER_MAX`는 5이고 `MEMO_INBOX_MAX`보다 작다. `senderFull` 문구.
    - `$S/repo/memoRepository.test.ts`: 받는 사람과 보낸이가 모두 맞는 문서만 센다. 같은 보낸이가 다른 사람에게, 다른 보낸이가 같은 사람에게 남긴 것은 세지 않는다. 두 id 각각에 대해 문자열이 아니거나 빈 값은 throw한다.
    - `$S/memo/memoService.test.ts`: 4건이면 남기고 5건이면 `senderFull`로 거부하며 저장 0회. 다른 보낸이가 채운 메모함에 자기 것이 없으면 남긴다. 두 상한에 함께 걸리면 `inboxFull`이다. 앞 판정(W3·W4·W7)에 걸리면 두 건수를 세지 않는다. 자기 자신에게 남기는 메모도 5건이다. 새 조회의 오류를 그대로 던진다.
    - `$S/ws/handlers/memo.test.ts`: 같은 보낸이가 4건인 상태에서 두 명령을 잇달아 보내면 하나만 남고 하나는 `error{rule_rejected}`로 `senderFull`을 받는다. 가짜 저장소의 건수가 `insertMemo`를 따라 늘게 한다.
  - [x] T2.2 — Implement the limit
    - `$P/memoCommands.ts`에 `MEMO_PER_SENDER_MAX`와 `MEMO_TEXT.senderFull`("그 사람에게는 메모를 다섯 건까지만 남겨 둘 수 있습니다.")을 더하고 `$P/index.ts`에서 상수를 내보낸다. 포트 문구임을 주석에 적는다.
    - `$S/repo/memoRepository.ts`에 `countFromSender(recipientId, senderId)`를 더하고 두 id를 스키마로 검증한다. `$S/memo/memoStore.ts`의 `MemoStore`·`MemoStoreMemos`·`createMemoStore`가 이를 넘긴다. 인덱스는 더하지 않는다.
    - `$S/memo/memoService.ts`의 `writeMemo`가 `inboxFull` 다음에 판정한다. 머리 주석의 판정 순서와 상한 설명을 고친다.
  - [x] T2.3 — Correct the length-unit comments
    - `$P/memoCommands.ts`, `$P/mailCommands.ts`, `$S/repo/memoRepository.ts`의 "UTF-16 길이" 주석을 코드 포인트로 고친다. 코드는 바꾸지 않는다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `pnpm --filter server exec vitest run src/memo src/repo/memoRepository.test.ts src/ws/handlers/memo.test.ts` exit 0
  - [x] `git diff "$MB" -- "$P/mailCommands.ts"`의 바뀐 줄이 주석 한 줄뿐이다
  - [x] `grep -n 'UTF-16 길이는 바이트 폭' packages/shared/src/protocol/memoCommands.ts packages/shared/src/protocol/mailCommands.ts packages/server/src/repo/memoRepository.ts` 출력 0줄, exit 1 (구현 중 정정: 처음에는 `packages` 전체를 봤으나 스펙 §3.4 밖 여섯 파일에도 같은 주석이 있고 그중 `mailRepository.ts`는 P-F 동결 대상이다)
  - [x] P-F·P-L 통과
- **Done**: 5224192753a1572e6f090817938170db11741b4a
- **Commit**: `fix(server): 한 사람이 남의 메모함을 다 채우지 못하게 한다`
  ```
  한 사람이 20칸을 다 채우면 받는 사람이 접속할 때까지 아무도 메모를 남기지 못했다.
  같은 사람에게 쌓아 둘 수 있는 메모를 보낸이마다 다섯 건으로 제한한다. 원본에는 메모
  수 제한이 없다.

  Refs #386
  ```

### [ ] Story 3: 기준 문서

- **Type**: config
- **Goal**: 송신 결과와 두 상한이 기준 문서에 있다.
- **Tasks**:
  - [ ] T3.1 — Update the memo reference
    - `docs/specs/growth-personal-commands.md` §메모: 서버 흐름의 남기기 2번에 보낸이별 상한을, 전달 3번에 버려진 송신도 지우지 않는다는 것을 적는다. 저장의 상한 줄, 알려진 차이의 상한 행, 결정 표의 상한(D4)·전달(D7) 행을 고친다.
    - 알려진 한계의 "버려진 송신"을 남은 한계로 바꾼다: 비동기 전송 오류와 네트워크 유실은 여전히 지워지고, 막으려면 클라이언트의 수신 확인이 필요하다. 끊긴 세션의 재연결은 메모를 다시 보내지 않는다. 여러 캐릭터를 쓰면 메모함을 채울 수 있다.
    - `docs/specs/mail.md` §편지 알림: 메모 전달 뒤 배치가 끝났으면 조회하지 않는다.
    - `docs/specs/` 전체에서 `safeSend`가 결과를 돌려주지 않는다고 적은 다른 문장이 있으면 함께 고친다.
- **Completion Criteria**:
  - [ ] P-V 다섯 명령이 모두 exit 0
  - [ ] `grep -c 'MEMO_PER_SENDER_MAX' docs/specs/growth-personal-commands.md` 출력이 1 이상
  - [ ] `git diff --name-only HEAD -- packages data` 출력 0줄
- **Commit**: `docs(specs): 메모의 전달 조건과 보낸이별 상한을 문서에 더한다`
  ```
  보내지 못한 메모는 남겨 두고, 한 사람이 같은 사람에게 쌓아 둘 수 있는 메모는 다섯
  건이다.

  Refs #386
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 정상 송신에 `false`가 나와 메모가 접속할 때마다 다시 보인다 | T1.1이 실제 송신 함수 셋을 이어 열린 소켓에서 삭제 1회를 확인한다 |
| `safeSend`를 고치다 소켓을 닫는 규칙이 바뀐다 | `safeSend.test.ts`와 `backpressure.test.ts`의 기존 단언을 그대로 통과한다 |
| 편지 알림이 빠진다 | T1.1이 같은 배치·메모 실패·재배치에서 조회 1회를 확인한다 |
| 보낸이별 상한이 다른 사람의 메모까지 센다 | T2.1이 두 id를 엇갈려 확인한다 |

## Overall Acceptance Criteria

- [ ] G1: 서버가 버린 송신 뒤 메모가 남고 다음 새 배치가 전달한다
- [ ] G2: 한 보낸이는 5건까지만 쌓고, 다른 사람은 계속 남길 수 있다
- [ ] G3: 끝난 배치는 편지를 조회하지 않는다
- [ ] G4: 와이어·클라이언트 차이가 0이고 알림 순서가 그대로다
- [ ] 모든 Story 커밋에서 P-V 다섯 명령이 exit 0이다
