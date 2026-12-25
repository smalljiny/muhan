# Implementation Plan: chat-log-retention

## Overview

밀려난 대화를 두는 일(Story 1)과 그것을 보이는 일(Story 2)로 나눈다. Story 1만으로는 화면이 바뀌지 않는다. 기준 문서는 구현이 끝난 뒤 문서 단계에서 고친다.

## Spec Reference

> Based on: `docs/topics/chat-log-retention/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #62

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/chat-log-retention/`에 둔다.

```bash
git fetch origin
MB=$(git merge-base origin/develop HEAD)
S=packages/client/src
```

### P-B develop 병합

Story 경계마다 `git log --oneline HEAD..origin/develop`을 본다. 새 커밋이 있고 작업 트리가 깨끗할 때만 `git merge --no-commit origin/develop`으로 받아 충돌을 정리하고 커밋한다. 그 뒤 `MB`를 다시 재고 P-V를 다시 돌린다. rebase는 하지 않는다. 프로토콜 번호는 바꾸지 않는다.

### P-L 줄 수 상한

`packages`의 파일에만 적용한다. 새 파일은 400줄 미만, 고친 파일은 800줄 이하다. 이미 800줄을 넘은 파일은 줄을 늘리지 않고 새 사례를 새 파일에 둔다.

### P-F 동결

의존성을 더하지 않는다. 아래 출력이 0줄이다(exit 0).

```bash
git diff --name-only HEAD -- data packages/port packages/shared packages/server legacy pnpm-lock.yaml
```

### P-T 바꿀 파일

모두 `packages/client` 아래다.

- Story 1: `src/transport/wsClient.ts`와 `src/transport`의 새 모듈, `src/transport`의 테스트. 스냅샷을 손으로 만드는 테스트 도우미가 새 필드를 요구하면 그 파일
- Story 2: `src/components`의 `gameLogRows.ts`, `GameLog.tsx`, `GameScreen.tsx`, `unseenTells.ts`, `useUnseenTells.ts`, 스냅샷을 화면에 넘기는 `src/App.tsx`와 그 테스트, `e2e/unseenTells.spec.ts`나 새 e2e 파일

### P-X 계획 밖 변경

P-T 밖의 단언이 깨지거나, 이 계획에 없는 제품 코드를 고쳐야 하거나, P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`, `pnpm knip`이 모두 exit 0이다. Story 2는 고치거나 더한 가짜 서버 e2e와 `e2e/unseenTells.spec.ts`, `e2e/channelFilter.spec.ts` 가운데 compose 없이 도는 것도 통과한다. 시작 전에 5173 포트를 다른 프로세스가 쓰지 않는지 본다.

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

## Story List

### [x] Story 1: 상한에 밀려난 사람의 말을 따로 둔다

- **Type**: tdd
- **Goal**: 스펙 §3.1을 넣는다(G1의 저장).
- **Tasks**:
  - [x] T1.1 — Write failing tests for chat lines pushed out of the event log
  - [x] T1.2 — Keep the latest chat lines that leave the event log
  - [x] T1.3 — Check the chat test against the stream channel table
- **Completion Criteria**:
  - [x] P-V 여섯 명령이 모두 exit 0
  - [x] T1.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [x] 사람의 말이 `events`에서 빠지면 번호와 참조가 같은 채 `olderChat`에 들어가고, 그 전에는 비어 있다는 단언이 있다
  - [x] 101번째가 들어가면 가장 오래된 것이 빠져 100건이라는 단언이 있다
  - [x] 공지와 게임 이벤트가 빠질 때는 `olderChat`의 참조가 그대로라는 단언이 있다
  - [x] 재접속과 다른 캐릭터의 입장 뒤에도 남는다는 단언이 있다
  - [x] 모든 이벤트 타입과 `chat:said`의 모든 채널에서 사람의 말의 판정이 `streamChannelOf`가 `game`도 `notice`도 아닌 것과 같다는 단언이 있다
  - [x] `events`와 `commands`의 상한과 순서를 보는 기존 단언이 그대로 통과한다
  - [x] `src/transport`의 제품 코드가 `src/components`를 가져다 쓰지 않는다
  - [x] P-F·P-L·P-T 통과
- **Done**: ec14d45dd806fdc50f75e04c63d61b539c492989
- **Commit**: `feat(client): 로그의 상한에 밀려난 대화를 따로 둔다`
  ```
  Refs #62
  ```

### [ ] Story 2: 밀려난 대화를 대화 탭에 보인다

- **Type**: tdd
- **Goal**: 스펙 §3.2와 §3.3을 넣는다(G1의 표시, G2).
- **Tasks**:
  - [ ] T2.1 — Write failing tests for older chat in the chat tab and the unseen mark
  - [ ] T2.2 — Show the older chat lines before the log in the chat tab
  - [ ] T2.3 — Keep the unseen mark while the tell can still be read
  - [ ] T2.4 — Add a browser test for a tell followed by a long fight
- **Completion Criteria**:
  - [ ] P-V의 명령이 모두 exit 0
  - [ ] T2.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [ ] `대화` 탭이 밀려난 대화와 남은 대화를 번호 순서로 보이고, `전체`와 `전투` 탭의 항목은 밀려난 대화가 있을 때와 없을 때가 같다는 단언이 있다
  - [ ] 끈 채널의 밀려난 말은 숨고 다시 켜면 돌아오며, 본인이 보낸 말은 꺼도 보인다는 단언이 있다
  - [ ] `대화` 탭을 보는 동안 줄이 `events`에서 `olderChat`으로 옮겨 가도 DOM 노드가 그대로라는 단언이 있다
  - [ ] 안 본 이야기가 `events`에서 빠져도 점과 문서 제목의 수가 남고, `olderChat`에서도 빠지면 줄어든다는 단언이 있다
  - [ ] 올려 읽는 동안의 새 글 수가 밀려난 대화 때문에 늘거나 줄지 않는다는 단언이 있다
  - [ ] 브라우저 테스트: `전투` 탭에서 이야기를 받은 뒤 전투 이벤트 200건이 넘게 와도 점이 남고, `대화` 탭에서 그 이야기가 보인다
  - [ ] 폭 390px과 글자 크기 `더 크게`에서 밀려난 대화가 있는 `대화` 탭의 화면을 찍어 눈으로 확인한 기록이 로컬 폴더에 있다
  - [ ] P-F·P-L·P-T 통과
- **Commit**: `feat(client): 긴 전투 뒤에도 앞서 나눈 대화를 대화 탭에 보인다`
  ```
  안 본 이야기의 점도 그 이야기를 볼 수 있는 동안 남는다.

  Refs #62
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 사람의 말의 판정이 두 곳에 있어 채널이 늘 때 어긋난다 | 모든 타입과 채널을 견주는 테스트가 실패한다 |
| 이벤트가 올 때마다 `대화` 탭 전체를 다시 그린다 | 밀려난 것이 없으면 `olderChat`의 참조를 그대로 두고, 줄의 메모를 보는 기존 테스트를 지킨다 |

## Overall Acceptance Criteria

- [ ] G1: 전투가 200건을 넘게 쌓여도 그 전에 나눈 대화를 `대화` 탭에서 100건까지 읽을 수 있다
- [ ] G2: 안 본 이야기의 점은 그 이야기를 읽을 수 있는 동안 꺼지지 않는다
