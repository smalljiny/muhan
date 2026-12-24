# Implementation Plan: protocol-docs-followup

## Overview

틀린 문장과 링크를 고치고(Story 1), 목록에 없는 이름을 기준 문서로 잇는 표를 더한다(Story 2). 둘 다 `docs/specs`만 바꾼다.

## Spec Reference

> Based on: `docs/topics/protocol-docs-followup/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #468

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/protocol-docs-followup/`에 둔다.

```bash
git fetch origin
MB=$(git merge-base origin/develop HEAD)
```

### P-B develop 병합

Story 경계마다 `git log --oneline HEAD..origin/develop`을 본다. 새 커밋이 있고 작업 트리가 깨끗할 때만 `git merge --no-commit origin/develop`으로 받아 충돌을 정리하고 커밋한다. 그 뒤 `MB`를 다시 재고 P-V를 다시 돌린다. rebase는 하지 않는다. 프로토콜 번호는 바꾸지 않는다.

### P-F 동결

의존성을 더하지 않는다. 아래 출력이 0줄이다(exit 0).

```bash
git diff --name-only HEAD -- data legacy pnpm-lock.yaml
```

### P-T 바꿀 파일

`docs/specs`의 문서만 바꾼다. 아래 출력이 0줄이다(exit 0).

```bash
git diff --name-only HEAD -- . ':(exclude)docs/specs' ':(exclude)docs/topics'
```

### P-X 계획 밖 변경

코드나 스키마를 고쳐야 문서가 맞게 되는 곳을 찾으면 고치지 않고 멈춰 위치와 까닭을 보고한다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`가 모두 exit 0이다.

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

## Story List

### [x] Story 1: 틀린 문장과 링크

- **Type**: config
- **Goal**: 관행 문장, 이력의 한 항목, 방향 표현, 링크가 사실과 맞는다(G1, G2, G3, 스펙 §3.1).
- **Tasks**:
  - [x] T1.1 — Classify why each version bump happened
    - `protocol-history.md`의 모든 항목을 갈래로 나눠 로컬 폴더의 `bump-reasons.md`에 적는다. 갈래마다 항목 번호를 적는다.
  - [x] T1.2 — Rewrite the sentence on when the version goes up
    - `transport-protocol.md`에 스펙 §3.1의 기준과 예를 적는다.
  - [x] T1.3 — Correct the 15 to 16 entry
    - `speakerName`과 `target`을 어느 쪽이 거부하는지 그 번호의 스키마 변경(git 이력)으로 확인하고 적는다.
  - [x] T1.4 — Fix the direction words and the two links
    - `docs/specs` 전체에서 나누기 전의 문서를 가리키는 같은 종류의 링크를 찾아 함께 고친다. 명령이나 이벤트 목록의 내용을 뜻하는 링크만 고치고, 계약의 규칙을 뜻하는 링크는 둔다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `bump-reasons.md`에 이력의 모든 항목이 있고, 관행 문장의 예마다 이력의 항목 번호가 있다
  - [x] 관행 문장에 필드 추가, 변형 신설, 열거 값 추가, null 허용, 금지 문자 집합 변경, 명령 삭제가 모두 있다
  - [x] 15 → 16 항목이 거부하는 쪽을 스키마와 맞게 적고, 확인한 커밋이 로컬 기록에 있다
  - [x] `character:stats` 항목이 위쪽의 두 절을 `위`로 가리킨다
  - [x] `items-equipment.md`의 이벤트 순서 계약 링크가 `protocol-events.md`로, `command-line-verbs.md`의 와이어 명령 링크가 `protocol-commands.md`로 간다
  - [x] 고친 링크마다 대상 파일과 제목이 실제로 있다는 확인 출력이 로컬 폴더에 있다
  - [x] 함께 고친 다른 링크와 두기로 한 링크의 목록이 로컬 기록에 있다
  - [x] P-F·P-T 통과
- **Done**: c96df968cca2cded59b4b604b2c52f059fd946e2
- **Commit**: `docs(specs): 프로토콜 번호의 관행과 이력의 틀린 곳을 바로잡는다`
  ```
  Refs #468
  ```

### [ ] Story 2: 이름과 기준 문서를 잇는 표

- **Type**: config
- **Goal**: 모든 명령과 이벤트의 이름이 목록의 항목이나 표로 이어진다(G4, 스펙 §3.2, §3.3).
- **Tasks**:
  - [ ] T2.1 — List the names missing from the two documents
    - 합집합에 등록된 이름을 스키마에서 뽑는 일회용 스크립트를 로컬 폴더에 둔다. 저장소에 넣지 않는다.
  - [ ] T2.2 — Add a table of names and owning documents to each document
    - 문서마다 그 이름을 실제로 설명하는지 열어 확인한다.
  - [ ] T2.3 — Point the opening sentences to the tables
- **Completion Criteria**:
  - [ ] P-V 다섯 명령이 모두 exit 0
  - [ ] 스크립트의 결과에서 목록에도 표에도 없는 이름이 명령 0개, 이벤트 0개이고, 그 출력이 로컬 폴더에 있다
  - [ ] 목록에 항목이 있는 이름이 표에 겹쳐 있지 않다
  - [ ] 표의 링크마다 파일이 있고, 그 파일에 해당 이름이 나온다는 확인 출력이 로컬 폴더에 있다
  - [ ] 한 접두사의 이름이 모두 한 문서에 있으면 `mail:*`처럼 묶여 있고, 나뉘면 이름이 적혀 있다
  - [ ] 설명하는 문서가 없는 이름이 있으면 표에 `설명 없음`으로 적혀 있고, 그 목록이 PR 본문에 옮길 수 있게 로컬 기록에 있다
  - [ ] 두 문서의 첫머리가 표를 가리킨다
  - [ ] P-F·P-T 통과
- **Commit**: `docs(specs): 목록에 없는 명령과 이벤트를 기준 문서로 잇는다`
  ```
  Refs #468
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 표가 설명이 없는 문서를 가리킨다 | 문서에 그 이름이 나오는지 스크립트로 확인하고, 이름만 스치는 곳인지 열어 본다 |
| 병행 토픽이 같은 문서를 고친다 | 겹치는 파일은 병합 전에 P-B로 받아 합친다 |

## Overall Acceptance Criteria

- [ ] G1: 관행 문장이 이력의 올린 까닭을 모두 담는다
- [ ] G2: 15 → 16 항목이 스키마와 맞다
- [ ] G3: 방향 표현과 링크가 맞다
- [ ] G4: 모든 명령과 이벤트의 이름이 설명으로 이어진다
