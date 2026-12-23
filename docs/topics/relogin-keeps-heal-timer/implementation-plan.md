# Implementation Plan: relogin-keeps-heal-timer

## Overview

세션이 끝난 뒤 다시 로그인해도 다음 회복·주기 피해의 시각이 이어지게 한다. Story는 둘이다. 일정을 지우지 않기(1) → 기준 문서(2). 각 Story를 혼자 커밋해도 빌드와 전체 테스트가 통과한다.

## Spec Reference

> Based on: `docs/topics/relogin-keeps-heal-timer/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #429 (이 토픽이 닫는다)

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다. 줄 번호는 develop `9ad37705`에서 읽은 값이다. 밀렸으면 함수 이름을 따른다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/relogin-keeps-heal-timer/`에 둔다.

```bash
git fetch origin
MB=$(git merge-base origin/develop HEAD)
S=packages/server/src
```

### P-B develop 병합

Story 경계마다 `git log --oneline HEAD..origin/develop`을 본다. 새 커밋이 있고 작업 트리가 깨끗할 때만 `git merge --no-commit origin/develop`으로 받아 충돌을 정리하고 커밋한다. 그 뒤 `MB`를 다시 재고 P-V를 다시 돌린다. rebase는 하지 않는다.

### P-L 줄 수 상한

새 코드·테스트 파일은 400줄 미만이다. `$S/ws/healthPulseWiring.ts`(252줄)는 280줄을 넘지 않는다. `$S/ws/healthPulseWiring.test.ts`(562줄)는 이미 400줄을 넘었으므로 새 사례를 더하지 않고 P-T의 한 사례만 고친다.

### P-F 동결

각 Story 커밋 전 아래가 exit 0이다. 이 토픽이 고치는 제품 코드는 `$S/ws/healthPulseWiring.ts` 하나다.

```bash
git diff --exit-code "$MB" -- packages/client packages/shared data "$S/combat" "$S/world" "$S/save" "$S/repo" "$S/progression" "$S/ws/liveEntryWiring.ts" "$S/ws/liveWorldWiring.ts" "$S/ws/tickHandlerWiring.ts" "$S/ws/fsm" "$S/index.ts"
```

### P-T 기존 테스트

`$S/ws/healthPulseWiring.test.ts`의 `레지스트리에서 빠진 플레이어의 스케줄을 지우고, 재진입하면 그 tick부터 다시 초기화한다`만 새 규칙에 맞게 뒤집는다. 재진입해도 `FIRST_DUE`에 1회 처리되고 그 전에는 0회다. 그 밖의 기존 단언은 고치거나 지우지 않는다.

### P-X 계획 밖 변경

P-T에 없는 기존 단언이 깨지거나, P-F 파일을 고쳐야 하거나, P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`가 모두 exit 0이다.

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

## Story List

### [x] Story 1: 다시 들어와도 일정을 잇는다

- **Type**: tdd
- **Goal**: 세션이 끝나도 다음 처리 시각이 남는다(G1~G4, 스펙 §3).
- **Tasks**:
  - [x] T1.1 — Write failing tests for the kept schedule
    - P-T의 사례를 뒤집는다.
    - 새 `$S/ws/healthPulseWiring.relogin.test.ts`. 실제 라이브 레지스트리와 전투 레지스트리를 쓰고, 나가기는 두 레지스트리에서 빼는 것으로, 들어오기는 다시 등록하는 것으로 한다. 나가 있는 사이 처리기를 적어도 한 번 돌린다.
    - 중독된 사람이 피해를 한 번 받은 뒤 나갔다 오기를 6초보다 짧게 되풀이해도 다음 피해가 원래 시각에 한 번 온다.
    - 중독 피해로 간격이 길어진 뒤 해독하고 다시 들어오면 원래 시각 전에는 회복하지 않는다.
    - 나가 있는 동안 시각이 지났으면 들어온 뒤 첫 tick에 한 번 처리하고, 다음 처리는 새 간격 뒤다. 간격의 몇 배를 나가 있어도 한 번이다.
    - 나가 있는 동안에는 전투상태·문서·송신·마킹이 모두 0회다.
    - 다른 캐릭터의 일정은 영향을 받지 않는다. 처음 보는 캐릭터의 첫 처리는 6초 뒤다.
  - [x] T1.2 — Keep the schedules of players who left
    - `$S/ws/healthPulseWiring.ts`의 `dueCharacterIds`에서 레지스트리에 없는 캐릭터의 일정을 지우는 순회를 없앤다. 그 밖의 판정과 `pulsePlayer`는 바꾸지 않는다.
    - 머리 주석의 1단계("재접속하면 처음부터")와 함수 주석을 고친다. 지난 일정을 지우지 않는 까닭을 한 줄로 적는다. `INITIAL_HEAL_INTERVAL_SEC`의 주석은 서버를 시작한 뒤 처음 보는 캐릭터에게만 쓰인다는 것만 더한다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `pnpm --filter server exec vitest run src/ws/healthPulse src/ws/combatWiring.test.ts src/ws/pvpSpellLiveWorld.integration.test.ts src/ws/moveFallLiveWorld.integration.test.ts` exit 0
  - [x] `grep -n 'schedules.delete' packages/server/src/ws/healthPulseWiring.ts` 출력 0줄, exit 1
  - [x] 새 테스트가 고치기 전 코드에서 실패한 기록이 로컬 폴더에 있다
  - [x] P-F·P-L 통과
- **Done**: ea3b2c89f8f6cfddba15d05c6c30e5d246f2af60
- **Commit**: `fix(server): 다시 로그인해도 회복과 주기 피해의 일정이 이어진다`
  ```
  나갔다 들어오면 다음 회복·피해까지의 시간이 5초로 다시 잡혀, 중독 피해를 미루거나
  회복을 앞당길 수 있었다. 원본처럼 일정을 잇고, 나가 있는 동안 시각이 지났으면
  들어온 뒤 한 번만 처리한다.

  Refs #429
  ```

### [ ] Story 2: 기준 문서

- **Type**: config
- **Goal**: 기준 문서가 일정이 이어진다고 적는다.
- **Tasks**:
  - [ ] T2.1 — Update the reference documents
    - `docs/specs/combat.md` §health-pulse 라이브 연결의 "플레이어별 스케줄"(:294-296)에 일정을 지우지 않는 규칙과 까닭을 적는다. §알려진 차이·후속(#189)의 OQ1(:983-990)에 재로그인은 이어지고, 원본과 달리 나가 있는 동안에도 시각이 흐르며, 서버를 다시 시작하면 처음부터라는 것을 적는다.
    - `docs/specs/live-world-foundation.md`에서 재로그인 때 이어지는 상태를 적은 곳에 회복·주기 피해의 일정을 더한다.
    - `docs/specs/` 전체에서 재접속하면 일정이 초기화된다고 적은 다른 문장이 있으면 함께 고친다.
- **Completion Criteria**:
  - [ ] P-V 다섯 명령이 모두 exit 0
  - [ ] `git diff --name-only HEAD -- docs/specs` 출력에 `combat.md`와 `live-world-foundation.md`가 있다(커밋 직전 기준)
  - [ ] `git diff --name-only HEAD -- packages data` 출력 0줄
- **Commit**: `docs(specs): 재로그인 때 이어지는 회복 일정을 문서에 더한다`
  ```
  다음 회복·주기 피해의 시각은 세션이 끝나도 메모리에 남고, 서버를 다시 시작하면
  처음부터 잡힌다.

  Refs #429
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 오래 나가 있던 사람이 밀린 피해를 한꺼번에 받는다 | T1.1이 간격의 몇 배를 나가 있어도 한 번인지 본다 |
| 나간 사람을 처리해 오류 로그가 쌓인다 | 순회는 라이브 캐릭터만 돈다. T1.1이 나가 있는 동안 0회를 본다 |
| 기록이 끝없이 늘어난다 | 캐릭터마다 하나이고 키는 서버의 id다. 스펙 §3.2 |

## Overall Acceptance Criteria

- [ ] G1: 다시 들어와도 다음 처리 시각이 같다
- [ ] G2: 지난 일정은 첫 tick에 한 번만 처리한다
- [ ] G3: 나가 있는 동안 회복도 피해도 없다
- [ ] G4: 첫 입장·재연결·접속 중의 처리가 그대로다
- [ ] 모든 Story 커밋에서 P-V 다섯 명령이 exit 0이다
