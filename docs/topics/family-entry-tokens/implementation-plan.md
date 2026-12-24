# Implementation Plan: family-entry-tokens

## Overview

접속 패거리 정리의 번호 표를 이미 있는 접속 토큰 표로 바꾸고, 정리와 공지가 끝나면 지운다. 제품 코드는 한 파일이라 Story 하나로 끝낸다. 기준 문서(스펙 §3.3)는 구현이 끝난 뒤 문서 단계에서 고친다.

## Spec Reference

> Based on: `docs/topics/family-entry-tokens/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #356 (partial)

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/family-entry-tokens/`에 둔다.

```bash
git fetch origin
MB=$(git merge-base origin/develop HEAD)
S=packages/server/src
```

### P-B develop 병합

Story 경계마다 `git log --oneline HEAD..origin/develop`을 본다. 새 커밋이 있고 작업 트리가 깨끗할 때만 `git merge --no-commit origin/develop`으로 받아 충돌을 정리하고 커밋한다. 그 뒤 `MB`를 다시 재고 P-V를 다시 돌린다. rebase는 하지 않는다. 프로토콜 번호는 바꾸지 않는다.

### P-L 줄 수 상한

새 파일은 400줄 미만, 고친 파일은 800줄 이하다. `packages`의 파일에만 적용한다.

### P-F 동결

의존성을 더하지 않는다. 아래 출력이 0줄이다.

```bash
git diff --name-only HEAD -- data packages/port legacy pnpm-lock.yaml packages/shared packages/client
```

### P-T 바꿀 파일

모두 `packages/server/src/ws` 아래다.

- 제품 코드: `familyEntryWiring.ts`. `placementTokens.ts`는 머리 주석에 쓰는 곳을 더하는 것만 된다
- 테스트: 새 파일 `familyEntryWiring.tokens.test.ts`

### P-X 계획 밖 변경

P-T 밖의 단언이 깨지거나, 계획에 없는 제품 코드의 동작을 바꿔야 하거나, P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`가 모두 exit 0이다.

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

## Story List

### [ ] Story 1: 끝난 접속의 항목을 표에서 지운다

- **Type**: tdd
- **Goal**: 정리와 공지가 끝나면 항목이 남지 않고(G1), 앞 접속의 늦은 결과가 쓰이지 않으며(G2), 그 밖의 동작은 그대로다(G3).
- **Tasks**:
  - [ ] T1.1 — Write failing tests for entries left after each entry finishes
    - `familyEntryWiring.tokens.test.ts`: `withFamilyEntry`의 선택 인자로 표를 넣어 스펙 §3.1의 끝나는 경우마다 남은 수를 본다. 앞 접속이 먼저 끝나는 순서와 새 접속이 먼저 끝나는 순서를 나눈다.
  - [ ] T1.2 — Replace the per-character counter with the token table
    - 표는 `withFamilyEntry`가 기본으로 따로 만든다. 주석을 맞춘다.
- **Completion Criteria**:
  - [ ] P-V 다섯 명령이 모두 exit 0
  - [ ] T1.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다. 구현 전에도 통과하는 사례는 회귀 확인용이라고 구분해 적는다
  - [ ] 정리 성공(패거리원, 패거리원 아님), 정리 실패, 정리 중에 나감, 공지 성공, 공지 실패의 각 경우에 끝난 뒤 남은 항목이 0이라는 단언이 있다
  - [ ] 공지를 읽는 동안에는 항목이 남아 있다는 단언이 있다
  - [ ] 나갔다 다시 들어온 두 순서 모두에서 공지가 새 접속의 몫으로 한 번이고, 둘 다 끝난 뒤 항목이 0이라는 단언이 있다. 앞 접속만 끝났을 때 새 접속의 항목이 남아 있다는 단언이 있다
  - [ ] 새 접속의 일이 모두 끝난 뒤 앞 접속의 정리가 풀려도 소속 거울을 바꾸지 않고 공지를 보내지 않는다는 단언이 있다
  - [ ] 내부 `place`가 던지면 항목은 생기지 않고 미확인 표시는 남는다는 단언이 있다
  - [ ] `familyEntryWiring.test.ts`, `familyEntryWiring.news.test.ts`, `familyUnconfirmed.test.ts`를 고치지 않고 통과한다
  - [ ] `grep -n 'generation' "$S/ws/familyEntryWiring.ts"`의 출력이 0줄이다(종료 코드 1)
  - [ ] P-F·P-L·P-T 통과
- **Commit**: `fix(server): 접속 패거리 정리가 끝나면 접속 표시를 지운다`
  ```
  Refs #356
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 정리가 끝난 때 지워 공지가 나가지 않는다 | 공지까지 끝난 뒤 지우고, 읽는 동안 남아 있다는 단언을 둔다 |
| 미확인 표시의 동작이 함께 바뀐다 | 기존 테스트 셋을 고치지 않는다 |

## Overall Acceptance Criteria

- [ ] G1: 접속의 일이 끝나면 표에 항목이 남지 않는다
- [ ] G2: 앞 접속의 늦은 결과가 새 접속에 쓰이지 않는다
- [ ] G3: 정리, 미확인 표시, 공지, 오류 기록이 그대로다
