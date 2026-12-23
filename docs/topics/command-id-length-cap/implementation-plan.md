# Implementation Plan: command-id-length-cap

## Overview

명령의 상관 키에 공통 상한을 두고 서버가 상한을 넘는 값을 되돌려 싣지 않게 한다. Story는 둘이다. 코드(1) → 기준 문서(2). 각 Story를 혼자 커밋해도 빌드와 전체 테스트가 통과한다.

## Spec Reference

> Based on: `docs/topics/command-id-length-cap/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #338 (일부), #314 (일부), #340 (일부). 세 이슈 모두 닫지 않는다

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/command-id-length-cap/`에 둔다.

```bash
git fetch origin
MB=$(git merge-base origin/develop HEAD)
S=packages/server/src
```

### P-B develop 병합

Story 경계마다 `git log --oneline HEAD..origin/develop`을 본다. 새 커밋이 있고 작업 트리가 깨끗할 때만 `git merge --no-commit origin/develop`으로 받아 충돌을 정리하고 커밋한다. 그 뒤 `MB`를 다시 재고 P-V를 다시 돌린다. rebase는 하지 않는다. 프로토콜 번호는 바꾸지 않는다.

### P-L 줄 수 상한

새 코드·테스트 파일은 400줄 미만, 고친 파일은 800줄 이하다.

### P-F 동결

각 Story 커밋 전 아래가 exit 0이다.

```bash
git diff --exit-code "$MB" -- packages/client data packages/shared/src/protocol/version.ts packages/shared/src/protocol/systemEvents.ts "$S/ops" "$S/world" "$S/bank" "$S/repo" "$S/family" "$S/combat" "$S/db" "$S/ws/handlers" "$S/ws/serverEvent.ts" "$S/ws/handshake.ts"
```

### P-T 기존 테스트

기존 테스트의 단언은 고치거나 지우지 않는다.

### P-X 계획 밖 변경

기존 단언이 깨지거나, P-F 파일을 고쳐야 하거나, P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`가 모두 exit 0이다.

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

## Story List

### [x] Story 1: 상관 키에 상한을 두고 넘는 값을 되돌려 싣지 않는다

- **Type**: tdd
- **Goal**: 모든 명령의 `id`가 공통 스키마를 쓰고 64자를 넘으면 거부된다. 서버는 넘는 `id`와 미등록 `type`을 응답에 싣지 않는다(G1~G4, 스펙 §3.1, §3.2).
- **Tasks**:
  - [x] T1.1 — Write a failing exhaustive test over every client command
    - 새 파일 `packages/shared/src/protocol/correlationId.test.ts`: `clientCommandSchema`에서 모든 명령 스키마를 열거한다(중첩된 union과 refine으로 감싼 것도 푼다). 알지 못하는 스키마 종류를 만나면 건너뛰지 않고 실패하게 해 빠진 갈래가 없음을 보인다. 같은 `type`이 갈래로 나뉘면 갈래마다 따로 본다. `id`가 있는 명령마다 `id` 필드가 생략, 빈 문자열, 64자는 받고 65자는 거부한다. `id`가 없는 명령은 이름을 나열해 고정한다.
  - [x] T1.2 — Write failing tests for the router echo
    - 새 파일 `packages/server/src/ws/router.correlationId.test.ts`: 65자 `id`는 `correlationId` 키가 없는 `bad_payload` 하나이고 핸들러를 부르지 않는다. 64자와 빈 문자열은 거부 응답에 그대로 실린다. 다른 필드가 틀린 명령에 65자 `id`가 있어도 실리지 않는다. 미등록 `type`은 64자면 문구에 있고 65자면 없다. 모든 응답이 `serverEventSchema`를 통과한다. 캐릭터를 고르기 전 단계에서 65자 `id`를 실은 명령은 `correlationId` 없는 `session_state`로 거부된다(이 사례는 `sessionDeciders`의 테스트 파일이나 새 파일에 둔다).
  - [x] T1.3 — Add the shared schema and use it in every command
    - `packages/shared/src/protocol/payloads.ts`에 `CORRELATION_ID_MAX`와 선택 필드 스키마를 두고 `index.ts`로 내보낸다. 명령 파일의 `id`를 모두 바꾼다. 필드의 순서와 다른 필드는 그대로 둔다.
    - `$S/ws/router.ts`에서 되돌려 싣는 두 값을 스펙 §3.2대로 고친다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `pnpm --filter shared exec vitest run src/protocol` exit 0
  - [x] `pnpm --filter server exec vitest run src/ws/router` exit 0
  - [x] `grep -rnE '\bid: z\.string\(\)\.optional\(\)' packages/shared/src/protocol --include='*.ts'` 출력 0줄(exit 1)
  - [x] 새 테스트가 고치기 전 코드에서 실패한 기록이 로컬 폴더에 있다. 회귀 확인용 사례는 구분해 적었다
  - [x] P-F·P-L 통과
- **Done**: b726ea0a1ab711d714e74338a2db6212a1f01a62
- **Commit**: `fix(shared): 명령 상관 키에 길이 상한을 둔다`
  ```
  다른 문자열 필드와 달리 id에만 상한이 없었고, 검증에서 거부한 값도 응답에
  그대로 실렸다. 클라이언트는 id를 쓰지 않아 프로토콜 번호는 그대로다.

  Refs #338
  Refs #314
  Refs #340
  ```

### [ ] Story 2: 기준 문서

- **Type**: config
- **Goal**: 기준 문서가 상관 키의 상한과 넘었을 때의 응답을 적는다(스펙 §3.3).
- **Tasks**:
  - [ ] T2.1 — Update the reference document
    - `docs/specs/transport-protocol.md`: 상한 64자, 넘으면 `correlationId` 없는 `bad_payload`, 미등록 `type`의 문구, 새 명령이 쓸 공통 스키마와 전수 테스트, 프로토콜 번호를 올리지 않은 까닭.
- **Completion Criteria**:
  - [ ] P-V 다섯 명령이 모두 exit 0
  - [ ] `git diff --name-only HEAD -- docs/specs` 출력에 `docs/specs/transport-protocol.md`가 있다(커밋 직전 기준, exit 0)
  - [ ] 그 diff에 T2.1의 다섯 내용이 모두 있다
  - [ ] `git diff --name-only HEAD -- packages data` 출력 0줄(exit 0)
- **Commit**: `docs(specs): 명령 상관 키의 상한과 거부 응답을 적는다`
  ```
  Refs #338
  Refs #314
  Refs #340
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 명령 하나를 빠뜨린다 | T1.1이 스키마에서 전부 열거하고, 완료 기준의 grep이 옛 표기를 찾는다 |
| 긴 `id`를 보낸 쪽이 실패를 짝짓지 못한다 | 스펙 §3.2의 결정이다. 문서에 적는다 |
| 병행 토픽이 새 명령을 더한다 | develop을 병합한 뒤 전수 테스트가 잡는다 |

## Overall Acceptance Criteria

- [ ] G1: 모든 명령이 64자를 넘는 `id`를 거부한다
- [ ] G2: 상관 키 스키마가 하나이고 전수 테스트가 지킨다
- [ ] G3: 상한을 넘는 값이 응답에 실리지 않는다
- [ ] G4: 상한 안의 응답은 그대로다
