# Implementation Plan: ops-scheme-spaces

## Overview

접속 문자열의 스킴을 찾을 때 글자 사이에 낀 보통 공백 아닌 공백도 건너뛴다. 제품 코드는 `findSchemes` 한 곳이라 Story 하나로 끝낸다. 기준 문서(스펙 §3.3)는 구현이 끝난 뒤 문서 단계에서 고친다.

## Spec Reference

> Based on: `docs/topics/ops-scheme-spaces/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #404 (partial)

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/ops-scheme-spaces/`에 둔다.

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

모두 `packages/server/src/ops` 아래다.

- 제품 코드: `opsOutput.ts`
- 테스트: `opsOutput.hiddenScheme.test.ts`(옛 규칙과 견주는 property의 대상만), 새 파일 `opsOutput.spaceScheme.test.ts`

### P-X 계획 밖 변경

P-T 밖의 단언이 깨지거나, 계획에 없는 제품 코드의 동작을 바꿔야 하거나, P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`가 모두 exit 0이다.

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

## Story List

### [ ] Story 1: 공백이 낀 스킴을 찾는다

- **Type**: tdd
- **Goal**: 보통 공백 아닌 공백이 낀 스킴도 가리고 거부하며(G1), 그 밖의 글의 결과는 그대로다(G2).
- **Tasks**:
  - [ ] T1.1 — Write failing tests for schemes broken by non-ASCII spaces
    - `opsOutput.spaceScheme.test.ts`에 스펙 §3.2의 항목을 둔다. 공백 문자는 이스케이프로만 적는다.
  - [ ] T1.2 — Narrow the texts compared with the previous masking rule
    - 이 공백이 스킴 글자 사이에 낀 글만 뺀다. 기준은 U+00A0과 U+3000만이 아니라 U+0020을 뺀 `Zs` 전체다. 빼는 조건은 테스트 안에서 옛 정규식으로 정하고 `findSchemes`를 부르지 않는다.
  - [ ] T1.3 — Skip non-ASCII spaces while searching for schemes
    - `findSchemes`에서만 건너뛴다. `isHiddenChar`는 고치지 않는다. 함수와 `maskConnectionStrings`의 주석을 맞춘다.
- **Completion Criteria**:
  - [ ] P-V 다섯 명령이 모두 exit 0
  - [ ] T1.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다. 구현 전에도 통과하는 사례는 회귀 확인용이라고 구분해 적는다
  - [ ] U+0020을 뺀 `Zs` 문자 전부를 두 스킴의 모든 글자 사이에 끼워 가리기와 찾기를 보는 단언이 있다
  - [ ] 문자 목록이 실행 중인 Node의 `\p{Zs}`와 어긋나면 실패하는 단언이 있다
  - [ ] 글자 사이마다 낀 경우, 숨은 문자와 섞인 경우, 안내 문구, 20만 자가 넘는 입력의 단언이 있다
  - [ ] 보통 공백이 낀 스킴을 찾지 않는다는 단언이 있다
  - [ ] 스킴 밖의 같은 공백이 코드 표기 없이 보통 공백 하나로 준다는 단언이 있다
  - [ ] 견주는 property가 스킴 밖에 이 공백이 있는 글을 실제로 견줬다는 카운터와 그 경우를 밟는 정해 둔 예시가 있고, 기존 카운터 다섯이 그대로다
  - [ ] 견주는 property를 서로 다른 seed로 스무 번 돌려 모두 통과한 기록이 로컬 폴더에 있다
  - [ ] `opsOutput.test.ts`와 `opsOutput.bom.test.ts`를 고치지 않고 통과한다
  - [ ] P-F·P-L·P-T 통과
- **Commit**: `fix(server): 공백이 낀 접속 문자열도 운영 명령의 출력에서 가린다`
  ```
  Refs #404
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 견주는 property에서 너무 많은 글을 빼 확인이 비어 버린다 | 스킴 글자 사이에 낀 글만 빼고 카운터로 도달을 확인한다 |
| 드러내는 규칙까지 넓어져 이름의 공백이 코드로 보인다 | `isHiddenChar`를 고치지 않고 스킴 밖 공백의 단언을 둔다 |

## Overall Acceptance Criteria

- [ ] G1: 보통 공백 아닌 공백이 낀 접속 문자열이 가려지고 이름 인자에서 거부된다
- [ ] G2: 그 밖의 글은 옛 규칙과 결과가 같다
