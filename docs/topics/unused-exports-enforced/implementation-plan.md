# Implementation Plan: unused-exports-enforced

## Overview

서버의 마법, 전투, 물건부터 정리하고(Story 1), 서버의 나머지(Story 2), 클라이언트와 공유 패키지(Story 3)를 정리한 뒤, 검사를 오류로 올려 CI에 넣는다(Story 4). 기준 문서는 구현이 끝난 뒤 문서 단계에서 고친다.

## Spec Reference

> Based on: `docs/topics/unused-exports-enforced/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #177 (partial)

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/unused-exports-enforced/`에 둔다.

```bash
git fetch origin
MB=$(git merge-base origin/develop HEAD)
# 찾은 것의 수. 인자를 주면 그 경로의 것만 센다. 검사가 돌지 않았으면 0 대신 "실행 실패"를 낸다
unused() {
  local out; out=$(pnpm -s exec knip --no-exit-code --no-config-hints --exclude duplicates --reporter json 2>/dev/null)
  print -r -- "$out" | node -e '
    const p = process.argv[1] ?? ""
    let r
    try { r = JSON.parse(require("fs").readFileSync(0, "utf8")) } catch { console.log("실행 실패"); process.exit(2) }
    if (!Array.isArray(r.issues)) { console.log("실행 실패"); process.exit(2) }
    const n = r.issues.filter((i) => i.file.startsWith(p))
      .flatMap((i) => Object.values(i).filter(Array.isArray).flat())
      .length
    console.log(n)' "${1:-}"
}
```

### P-B develop 병합

Story 경계마다 `git log --oneline HEAD..origin/develop`을 본다. 새 커밋이 있고 작업 트리가 깨끗할 때만 `git merge --no-commit origin/develop`으로 받아 충돌을 정리하고 커밋한다. 그 뒤 `MB`를 다시 재고 P-V를 다시 돌린다. rebase는 하지 않는다. 프로토콜 번호는 바꾸지 않는다.

### P-L 줄 수 상한

`packages`의 파일에만 적용한다. 새 파일은 400줄 미만, 고친 파일은 800줄 이하다. 이미 800줄을 넘은 파일은 줄을 늘리지 않는다.

### P-F 동결

의존성을 더하지 않는다. 아래 출력이 0줄이다(exit 0).

```bash
git diff --name-only HEAD -- data packages/port pnpm-lock.yaml pnpm-workspace.yaml
```

### P-T 바꿀 파일

스펙 §3.1의 표대로 `export`를 떼거나, 쓰지 않는 선언과 모음 파일의 줄을 지운다. 그에 딸린 주석과 import만 함께 고친다. 함수의 본문과 실행 순서는 바꾸지 않는다.

- Story 1: `packages/server/src`의 `magic`, `combat`, `items`. 모음 파일을 지우며 import를 고쳐야 하는 서버 파일
- Story 2: `packages/server/src`의 나머지
- Story 3: `packages/client`, `packages/shared`
- Story 4: `knip.json`, 루트 `package.json`의 `knip` 스크립트, `.github/workflows/ci.yml`

### P-X 계획 밖 변경

P-T 밖의 단언이 깨지거나, 이 계획에 없는 제품 코드를 고쳐야 하거나, P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`가 모두 exit 0이다.

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

## Story List

### [x] Story 1: 마법, 전투, 물건의 쓰지 않는 export를 없앤다

- **Type**: refactor
- **Goal**: 세 폴더에 쓰지 않는 파일과 export가 없다(G1).
- **Tasks**:
  - [x] T1.1 — Remove the barrel files that nothing imports
    - `items/index.ts`, 그리고 `magic/index.ts`와 그 테스트.
  - [x] T1.2 — Drop the unused lines of the combat barrel
  - [x] T1.3 — Drop or delete the unused exports left in the three folders
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `unused packages/server/src/magic/`, `unused packages/server/src/combat/`, `unused packages/server/src/items/`가 모두 0을 출력한다
  - [x] 지운 선언의 목록(이름, 파일, 지워도 되는 까닭)이 로컬 폴더의 `removed.md`에 있다. `export`만 뗀 것은 수만 적는다
  - [x] 줄어든 테스트는 `magic/index.test.ts`의 것뿐이고, 남은 테스트의 단언은 그대로다
  - [x] P-F·P-L·P-T 통과
- **Done**: 743a32e2e7271bf4f31385de1bcf3034034ec3d1
- **Commit**: `refactor(server): 마법·전투·물건의 쓰지 않는 export를 없앤다`
  ```
  Refs #177
  ```

### [x] Story 2: 서버 나머지의 쓰지 않는 export를 없앤다

- **Type**: refactor
- **Goal**: 서버에 쓰지 않는 파일과 export가 없다(G1).
- **Tasks**:
  - [x] T2.1 — Drop or delete the unused exports in the rest of the server
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `unused packages/server/`가 0을 출력한다
  - [x] 지운 선언의 목록이 `removed.md`에 더해져 있다
  - [x] 서버의 테스트 수와 단언이 Story 1 뒤와 같다. develop을 받았으면 받은 만큼만 다르다
  - [x] P-F·P-L·P-T 통과
- **Done**: 2b5eb3986025007f98fe77b2f535504bb0ce872d
- **Commit**: `refactor(server): 서버의 쓰지 않는 export를 없앤다`
  ```
  Refs #177
  ```

### [x] Story 3: 클라이언트와 공유 패키지의 쓰지 않는 export를 없앤다

- **Type**: refactor
- **Goal**: 저장소에 쓰지 않는 파일과 export가 없다(G1).
- **Tasks**:
  - [x] T3.1 — Drop or delete the unused exports in the client and shared packages
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `unused`가 0을 출력한다
  - [x] 지운 선언의 목록이 `removed.md`에 더해져 있다
  - [x] `packages/shared`의 공개 모음 파일에서 빠진 이름이 있으면 까닭과 함께 `removed.md`에 적는다. 와이어의 스키마와 프로토콜 번호는 그대로다
  - [x] 두 패키지의 테스트 수와 단언이 받은 develop과 같다
  - [x] P-F·P-L·P-T 통과
- **Done**: 68d5a3b5d0f009e8c5f38522b3bdac26e991cee3
- **Commit**: `refactor: 클라이언트와 공유 패키지의 쓰지 않는 export를 없앤다`
  ```
  Refs #177
  ```

### [ ] Story 4: 쓰지 않는 export가 있으면 검사와 CI가 실패하게 한다

- **Type**: infra
- **Goal**: 쓰지 않는 파일, export, 의존성을 더하면 검사와 CI가 실패한다(G2).
- **Tasks**:
  - [ ] T4.1 — Clear the configuration hints and turn off the duplicate check
    - 스펙 §3.2.
  - [ ] T4.2 — Make the script fail on findings and on configuration hints
  - [ ] T4.3 — Run the check in CI after the dependency rules and before the build
- **Completion Criteria**:
  - [ ] P-V 다섯 명령이 모두 exit 0
  - [ ] `pnpm knip`이 찾은 것 0건, 설정 알림 0건, exit 0이다. 패키지의 `dist`가 없는 새 복제본에서도 같다
  - [ ] 쓰지 않는 파일, 값 export, 타입 export, 의존성을 하나씩 더하면 저마다 exit가 0이 아니고, 되돌리면 0이다. 필요 없는 진입점을 `knip.json`에 더해도 실패한다. 다섯 번의 결과가 로컬 폴더에 있다
  - [ ] `git grep -nE 'ignoreExportsUsedInFile|@public|@knipignore' -- knip.json packages`가 0줄이다(exit 1)
  - [ ] CI의 `verify`에서 `pnpm deps:check`, `pnpm knip`, 빌드의 차례로 돈다
  - [ ] P-F·P-L·P-T 통과
- **Commit**: `chore(build): 쓰지 않는 export가 있으면 검사와 CI가 실패하게 한다`
  ```
  Refs #177
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 아직 이식하지 않은 규칙을 적은 상수를 지운다 | 지우기 전에 같은 규칙이 다른 곳에 있는지 본다. 없으면 멈춰 보고한다(스펙 §3.1) |
| 병행 토픽이 새 export를 더한다 | Story 경계마다 develop을 받고 `unused`를 다시 잰다 |

## Overall Acceptance Criteria

- [ ] G1: `pnpm knip`이 0건이고 종료 코드가 0이다
- [ ] G2: 쓰지 않는 것을 더하면 검사와 CI가 실패한다
- [ ] G3: 실행되는 동작이 그대로다
