# Implementation Plan: import-rules-enforced

## Overview

서버의 순환을 먼저 풀고(Story 1), 클라이언트의 작은 순환과 개발 의존성 import를 없애고(Story 2), composer의 순환을 풀고(Story 3), 규칙을 오류로 올려 CI에 넣는다(Story 4). `docs/specs/monorepo.md`는 구현이 끝난 뒤 문서 단계에서 고친다.

## Spec Reference

> Based on: `docs/topics/import-rules-enforced/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #177 (partial)

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/import-rules-enforced/`에 둔다.

```bash
git fetch origin
MB=$(git merge-base origin/develop HEAD)
# 순환 수. 인자를 주면 그 말이 든 것만 센다. 검사가 돌지 않았으면 0 대신 "실행 실패"를 낸다
cycles() {
  local out; out=$(pnpm -s deps:check 2>&1)
  print -r -- "$out" | grep -q 'dependencies cruised' || { echo '실행 실패'; return 2 }
  print -r -- "$out" | grep 'no-circular' | grep -c -- "${1:-.}"
}
```

### P-B develop 병합

Story 경계마다 `git log --oneline HEAD..origin/develop`을 본다. 새 커밋이 있고 작업 트리가 깨끗할 때만 `git merge --no-commit origin/develop`으로 받아 충돌을 정리하고 커밋한다. 그 뒤 `MB`를 다시 재고 P-V를 다시 돌린다. rebase는 하지 않는다. 프로토콜 번호는 바꾸지 않는다.

### P-L 줄 수 상한

`packages`의 파일에만 적용한다. 새 파일은 400줄 미만, 고친 파일은 800줄 이하다. 이미 800줄을 넘은 파일은 줄을 늘리지 않는다.

### P-F 동결

의존성을 더하지 않는다. 아래 출력이 0줄이다(exit 0).

```bash
git diff --name-only HEAD -- data packages/port packages/shared pnpm-lock.yaml
```

### P-T 바꿀 파일

옮기는 것은 타입과 그 import다. Story 2의 T2.1만 함께 쓰는 함수도 옮긴다. 함수의 본문, 실행 순서, 테스트의 단언은 바꾸지 않는다. 테스트 파일은 옮긴 타입의 import 줄만 고친다. 옛 자리에서 다시 내보내지 않는다.

- Story 1: `packages/server/src/ws`와 `packages/server/src/world`의 순환에 든 파일, 옮긴 타입을 가져오는 서버 파일, 타입만 두는 새 파일
- Story 2: `packages/client/src/transport`의 `presence.ts`와 `wsClient.ts`, `packages/client/src/components`의 `describeEvent.ts`, `describeTalkEvent.ts`, `describeTalkCast.ts`, 이들이 함께 쓰는 것을 두는 새 파일, 옮긴 것을 가져오는 파일, `ws`의 타입을 쓰는 서버의 제품 파일 다섯
- Story 3: `packages/client/src/commandLine`의 `composer*.ts`와 새 타입 파일, 옮긴 타입을 가져오는 파일
- Story 4: `.dependency-cruiser.cjs`, `tsconfig.depcruise.json`, `.github/workflows/ci.yml`

### P-X 계획 밖 변경

P-T 밖의 단언이 깨지거나, 이 계획에 없는 제품 코드를 고쳐야 하거나, P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`가 모두 exit 0이다.

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

## Story List

### [x] Story 1: 서버의 순환 의존을 푼다

- **Type**: refactor
- **Goal**: 서버에 순환이 없다(G1).
- **Tasks**:
  - [x] T1.1 — Move the command handler types out of the router
    - 스펙 §3.1의 첫 행. `ws/commandHandler.ts`는 핸들러와 조립 파일을 import하지 않는다.
  - [x] T1.2 — Break the cycles left between handlers and their dependency files
  - [x] T1.3 — Break the five small server cycles
    - 스펙 §3.1의 둘째와 셋째 행.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `cycles packages/server`가 0을 출력한다
  - [x] `git diff "$MB" -- packages/server/src`에서 바뀐 줄이 import, 옮긴 타입과 그 주석뿐이다. 그 밖의 줄이 있으면 까닭을 보고와 PR 본문에 적는다
  - [x] 서버의 테스트 수가 바꾸기 전과 같고, 테스트 파일의 바뀐 줄은 import뿐이다
  - [x] P-F·P-L·P-T 통과
- **Done**: 9d9cf781a40acc2c3c4f6c46bc2da7c28f4c49cb
- **Commit**: `refactor(server): 함께 쓰는 타입을 떼어 서버의 순환을 없앤다`
  ```
  Refs #177
  ```

### [x] Story 2: 클라이언트의 작은 순환과 개발 의존성 import를 없앤다

- **Type**: refactor
- **Goal**: 두 묶음의 순환이 없고(G1), 서버의 제품 코드가 개발 의존성을 가져오지 않는다(G2).
- **Tasks**:
  - [x] T2.1 — Break the talk description cycle that runs at load time
  - [x] T2.2 — Break the presence and socket client cycle
  - [x] T2.3 — Replace the websocket type imports in the server
    - 스펙 §3.2의 첫 항목.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `cycles packages/client/src/components`와 `cycles packages/client/src/transport`가 0을 출력한다
  - [x] `pnpm -s deps:check | grep 'not-to-dev-dep: packages/server'`가 0줄이다(exit 1)
  - [x] 두 패키지의 테스트 수가 바꾸기 전과 같고, 테스트 파일의 바뀐 줄은 import뿐이다
  - [x] P-F·P-L·P-T 통과
- **Done**: 5a33313aa9beb29660ed3d7db58d16312e458a91
- **Commit**: `refactor: 클라이언트의 순환과 서버의 개발 의존성 타입을 없앤다`
  ```
  Refs #177
  ```

### [x] Story 3: 글쓰기 갈래의 순환을 푼다

- **Type**: refactor
- **Goal**: 저장소에 순환이 없다(G1).
- **Tasks**:
  - [x] T3.1 — Merge develop after the compose box topic lands
    - `web-client-compose-box` 토픽이 같은 파일을 고친다. `origin/develop`에 그 병합이 없으면 오케스트레이터에 알리고 멈춘다. 병합되면 P-B대로 받는다.
  - [x] T3.2 — Move the types shared by the composer branches to their own file
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `cycles`가 0을 출력한다
  - [x] 클라이언트의 테스트 수가 받은 develop과 같고, 테스트 파일의 바뀐 줄은 import뿐이다
  - [x] P-F·P-L·P-T 통과
- **Done**: 79690053a224f97639a05f161675f36c318eb6d4
- **Commit**: `refactor(client): 글쓰기 갈래가 함께 쓰는 타입을 떼어 순환을 없앤다`
  ```
  Refs #177
  Refs #361
  ```

### [ ] Story 4: 규칙을 어기면 실패하게 하고 CI에 넣는다

- **Type**: infra
- **Goal**: 위반이 있으면 검사와 CI가 실패하고(G3), 풀지 못한 import가 빠지지 않는다(G4).
- **Tasks**:
  - [ ] T4.1 — Resolve package exports and forbid unresolved imports
  - [ ] T4.2 — Exempt client test support files from the dev dependency rule
    - 스펙 §3.2의 둘째 항목.
  - [ ] T4.3 — Raise every rule to an error
  - [ ] T4.4 — Run the check in CI before the build
- **Completion Criteria**:
  - [ ] P-V 다섯 명령이 모두 exit 0
  - [ ] `pnpm deps:check`가 위반 0건, exit 0이다. 패키지의 `dist`가 없는 새 복제본에서도 같다
  - [ ] 규칙 일곱마다 어기는 import를 하나씩 넣으면 그 규칙의 이름을 내며 exit가 0이 아니고, 되돌리면 0이다. 일곱 번의 결과가 로컬 폴더에 있다
  - [ ] 타입만의 import로 만든 순환과 개발 의존성 import도 실패한다
  - [ ] 서버와 클라이언트의 `shared` import가 `packages/shared/src`로 풀린다
  - [ ] `grep -n "'warn'" .dependency-cruiser.cjs`가 0줄이다(exit 1)
  - [ ] CI의 `verify`에서 `pnpm deps:check`가 빌드보다 먼저 돈다
  - [ ] P-F·P-L·P-T 통과
- **Commit**: `chore(build): 의존 규칙을 어기면 검사와 CI가 실패하게 한다`
  ```
  Refs #177
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 병행 토픽이 순환을 더하거나 같은 import 줄을 고친다 | Story 경계마다 develop을 받고 `cycles`를 다시 잰다 |
| 타입을 옮기다 동작이 바뀐다 | 함수 본문을 바꾸지 않고, 바뀐 줄이 import와 타입뿐인지 본다 |
| 캐시가 앞의 결과를 보인다 | Story 4의 확인은 `node_modules/.cache/dependency-cruiser`를 지우고 한다 |

## Overall Acceptance Criteria

- [ ] G1: 순환이 0건이다
- [ ] G2: 제품 코드의 개발 의존성 import가 0건이다
- [ ] G3: 위반에서 검사와 CI가 실패한다
- [ ] G4: 풀지 못한 import가 실패한다
