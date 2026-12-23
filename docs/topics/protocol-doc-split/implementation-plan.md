# Implementation Plan: protocol-doc-split

## Overview

`docs/specs/transport-protocol.md`를 넷으로 나누고 버전 이력을 하나로 합친다. Story는 셋이다. 버전 이력(1) → 명령과 이벤트 목록(2) → 가리키는 곳(3). 각 Story를 혼자 커밋해도 문서의 링크가 끊기지 않는다.

## Spec Reference

> Based on: `docs/topics/protocol-doc-split/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #325

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/protocol-doc-split/`에 둔다.

```bash
git fetch origin
MB=$(git merge-base origin/develop HEAD)
OLD=a2feee2c:docs/specs/transport-protocol.md
```

### P-B develop 병합

Story 경계마다 `git log --oneline HEAD..origin/develop`을 본다. 새 커밋이 있고 작업 트리가 깨끗할 때만 `git merge --no-commit origin/develop`으로 받아 충돌을 정리하고 커밋한다. 그 뒤 `MB`를 다시 재고 P-V를 다시 돌린다. rebase는 하지 않는다. 받은 커밋이 `docs/specs/transport-protocol.md`를 고쳤으면 그 내용을 나눈 문서의 맞는 자리로 옮기고 보고한다.

### P-L 줄 수 상한

`transport-protocol.md`, `protocol-commands.md`, `protocol-events.md`, `protocol-history.md`는 마지막 Story에서 모두 800줄 이하다.

### P-F 동결

문서만 고친다. 아래 출력이 0줄이다.

```bash
git diff --name-only HEAD -- packages data legacy scripts pnpm-lock.yaml
```

### P-C 확인 스크립트

스펙 §3.4의 확인은 일회용 스크립트로 하고 로컬 폴더에만 둔다. 원래 문서는 `git show "$OLD"`로 읽는다. Story마다 스크립트의 출력과 예외 목록(줄, 고친 까닭)을 로컬 폴더에 남긴다.

### P-X 계획 밖 변경

목록의 글이 스키마와 다르거나 틀린 곳을 보면 고치지 않고 보고한다. 이력의 두 목록이 어긋나는 곳만 스펙 §3.2대로 고친다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`가 모두 exit 0이다.

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

## Story List

### [x] Story 1: 버전 이력

- **Type**: config
- **Goal**: 버전 이력이 한 문서에만 있고 두 목록의 내용이 모두 남는다(G2, G3).
- **Tasks**:
  - [x] T1.1 — Merge the two version lists into one history document
    - `docs/specs/protocol-history.md`. 스펙 §3.2를 따른다. 새 번호가 위에 오고 항목은 `83 → 84`로 시작한다. 첫머리에 담는 것과 `transport-protocol.md` 링크를 둔다.
  - [x] T1.2 — Remove both lists from the protocol document
    - `version.ts` 설명과 번호를 언제 올리는지에 관한 문장은 남기고 이력 문서로 링크한다. 낡은 "현재 `37`"을 지운다. 번호를 올릴 때 고칠 곳(`version.ts`, `version.ts` 설명의 번호, 이력 문서)을 한 문장으로 적는다.
  - [x] T1.3 — Replace relative wording in the moved entries
    - "아래 `chat:said`의 이름 금지 문자 규칙", "아래 §진입 이벤트 순서" 같은 말을 링크로 바꾼다. 이벤트 목록이 아직 옮겨 가지 않았으므로 이 Story에서는 `transport-protocol.md`를 가리킨다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] 이력 문서의 항목이 1에서 84까지 하나씩 있고 빠지거나 겹친 번호가 없다(스크립트)
  - [x] 두 목록의 번호마다 백틱으로 감싼 말과 `#숫자`가 합친 이력의 같은 번호 항목에 있거나, 예외와 근거가 기록에 있다(스크립트)
  - [x] 두 목록이 어긋난 번호마다 근거 커밋이 보고서에 있다. 없으면 없다고 적는다
  - [x] 이력 문서에서 `위`와 `아래`가 든 줄을 모두 보고, 다른 문서의 내용을 가리키는 말이 링크로 바뀌었음을 보고서에 적는다
  - [x] `grep -nE '직전 bump|그 전 bump|그보다' docs/specs/protocol-history.md` 출력 0줄(exit 1)
  - [x] `grep -nE '[0-9]+(→| → )[0-9]+: ' docs/specs/transport-protocol.md` 출력 0줄(exit 1)
  - [x] ``grep -nF '현재 `37`' docs/specs/transport-protocol.md`` 출력 0줄(exit 1)
  - [x] 두 이력 목록 밖에서 바뀐 줄이 T1.2의 문장뿐이다(`git diff HEAD -- docs/specs/transport-protocol.md`)
  - [x] P-F 통과
- **Done**: 6ac0051f8c1722fc34ee95d43ae03823f25d60a2
- **Commit**: `docs(specs): 프로토콜 버전 이력을 한 문서로 합친다`
  ```
  Refs #325
  ```

### [x] Story 2: 명령과 이벤트 목록

- **Type**: config
- **Goal**: 명령과 이벤트 목록이 각자의 문서에 있고 내용이 모두 남는다(G1, G2).
- **Tasks**:
  - [x] T2.1 — Move the command list into its own document
    - `docs/specs/protocol-commands.md`. `payloads.ts`, `session.ts`, `commands.ts`의 설명과 목록이다.
  - [x] T2.2 — Move the event list into its own document
    - `docs/specs/protocol-events.md`. `events.ts`의 설명과 목록, 오류 코드다.
  - [x] T2.3 — Point to the three documents from the protocol document
    - `프로토콜 계약` 절에 문서 셋과 담는 것을 적은 표를 둔다. 새 문서의 첫머리에는 담는 것과 돌아가는 링크를 둔다.
  - [x] T2.4 — Replace relative wording that crosses documents
    - 네 문서에서 "위", "아래"가 다른 문서로 간 내용을 가리키면 그 문서의 링크로 바꾼다. Story 1에서 `transport-protocol.md`를 가리키게 한 이력의 링크 가운데 이벤트를 말하는 것도 `protocol-events.md`로 고친다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] 원래 문서의 비어 있지 않은 줄마다 같은 줄이 네 문서 가운데 하나에 있거나, 예외와 까닭이 기록에 있다(스크립트). 이력 목록의 줄은 Story 1의 확인으로 갈음한다
  - [x] 옮긴 줄이 두 문서에 겹쳐 있지 않다(스크립트)
  - [x] 네 문서에서 `위`와 `아래`가 든 줄을 모두 보고, 다른 문서의 내용을 가리키는 말이 남지 않았음을 보고서에 적는다
  - [x] P-L 통과(`wc -l` 출력을 보고서에 적는다)
  - [x] P-F 통과
- **Done**: 4b211e97d6a4b78ab4778b2dd1a3602689d58fc9
- **Commit**: `docs(specs): 프로토콜의 명령과 이벤트 목록을 따로 둔다`
  ```
  Refs #325
  ```

### [ ] Story 3: 가리키는 곳

- **Type**: config
- **Goal**: 옮겨 간 내용을 가리키던 글이 맞는 문서로 이어진다(G4).
- **Tasks**:
  - [ ] T3.1 — Review every reference to the protocol document
    - `git grep -n 'transport-protocol' -- ':!docs/topics'`의 줄마다 고칠지 둘지 정한다. 이름 금지 문자 규칙과 프로토콜 번호의 이력을 콕 집어 가리키는 글만 새 문서로 고친다. 파일만 가리키는 글은 둔다.
  - [ ] T3.2 — List the new documents in the README
    - `README.md`의 `전송·세션` 표에 세 줄을 더하고 `transport-protocol.md`의 설명을 맞춘다.
- **Completion Criteria**:
  - [ ] P-V 다섯 명령이 모두 exit 0
  - [ ] T3.1에서 본 줄마다 고침과 둠, 그 까닭이 기록에 있다
  - [ ] 이름 금지 문자 규칙을 가리키는 `auth-session.md`와 `family-guild.md`의 링크가 `protocol-events.md`로 간다
  - [ ] 네 문서, `README.md`, 이 토픽이 고친 문서의 상대 링크가 가리키는 파일이 모두 있다(스크립트)
  - [ ] `README.md`가 새 문서 셋을 적는다
  - [ ] P-L·P-F 통과
- **Commit**: `docs: 나눈 프로토콜 문서를 가리키는 글을 고친다`
  ```
  Refs #325
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 옮기다 줄이 사라진다 | 원래 문서의 모든 줄을 스크립트로 대조하고 예외를 기록한다 |
| 두 이력을 합치다 짧은 목록에만 있던 내용이 빠진다 | 번호마다 백틱과 이슈 번호를 뽑아 대조한다 |
| 병행 토픽이 원래 문서를 고친다 | P-B에서 받은 내용을 나눈 문서로 옮긴다 |

## Overall Acceptance Criteria

- [ ] G1: 네 문서가 모두 800줄 이하다
- [ ] G2: 원래 문서의 내용이 사라지지 않았다
- [ ] G3: 버전 이력이 한 곳에만 있다
- [ ] G4: 가리키던 글이 맞는 문서로 이어진다
