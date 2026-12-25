# Implementation Plan: debuff-safe-zone-gate

## Overview

대상 해석 함수 하나에 안전지대 판정을 넣는 일이라 Story 하나다. 기준 문서는 구현이 끝난 뒤 문서 단계에서 고친다.

## Spec Reference

> Based on: `docs/topics/debuff-safe-zone-gate/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #319

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/debuff-safe-zone-gate/`에 둔다.

```bash
git fetch origin
MB=$(git merge-base origin/develop HEAD)
S=packages/server/src
```

### P-B develop 병합

Story 경계마다 `git log --oneline HEAD..origin/develop`을 본다. 새 커밋이 있고 작업 트리가 깨끗할 때만 `git merge --no-commit origin/develop`으로 받아 충돌을 정리하고 커밋한다. 그 뒤 `MB`를 다시 재고 P-V를 다시 돌린다. rebase는 하지 않는다. 프로토콜 번호는 바꾸지 않는다.

### P-L 줄 수 상한

`packages`의 파일에만 적용한다. 새 파일은 400줄 미만, 고친 파일은 800줄 이하다. 이미 800줄을 넘은 파일은 줄을 늘리지 않고 새 사례를 새 파일에 둔다.

### P-F 동결

의존성을 더하지 않는다. 아래 출력이 0줄이다(exit 0).

```bash
git diff --name-only HEAD -- data packages/port packages/shared packages/client legacy pnpm-lock.yaml
```

### P-T 바꿀 파일

모두 `packages/server/src/ws` 아래다.

- 제품 코드: `debuffCastGates.ts`. `handlers/debuffAtPlayer.ts`와 `handlers/castDebuff.ts`는 게이트가 없다고 적은 주석만 고친다
- 테스트: `debuffCastGates.test.ts`, `handlers/castDebuff.pvp.test.ts`, `handlers/itemUse.pvp.test.ts`나 새 파일

### P-X 계획 밖 변경

P-T 밖의 단언이 깨지거나, 이 계획에 없는 제품 코드를 고쳐야 하거나, P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`, `pnpm knip`이 모두 exit 0이다.

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

## Story List

### [ ] Story 1: 안전지대에서 사람에게 거는 디버프를 거부한다

- **Type**: tdd
- **Goal**: 스펙 §3.1과 §3.2를 넣는다(G1).
- **Tasks**:
  - [ ] T1.1 — Write failing tests for debuffs on players in no-kill rooms
  - [ ] T1.2 — Reject a player target in a no-kill room while resolving the target
  - [ ] T1.3 — Correct the comments that say no consent gate exists
- **Completion Criteria**:
  - [ ] P-V 여섯 명령이 모두 exit 0
  - [ ] T1.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [ ] 여섯 주문마다 `RNOKIL` 방에서 다른 사람을 이름과 id로 지목하면 공격 주문의 안전지대 문구로 거부한다는 단언이 있다
  - [ ] 같은 방에서 대상을 찾지 못했을 때와 자기 자신일 때는 지금의 문구이고, 몬스터 대상은 그대로 걸린다는 단언이 있다
  - [ ] 거부된 시전은 도력, 대기시간, 피해자 문서와 전투상태를 바꾸지 않고, 피해자와 관찰자에게 아무것도 보내지 않으며, 응답에 명령의 id가 실린다는 단언이 있다
  - [ ] 두루마리와 막대로 써도 거부되고 아이템의 충전과 개수가 그대로라는 단언이 있다
  - [ ] 안전지대가 아닌 방에서는 레벨이 낮거나 선한 사람에게도 걸린다는 단언이 있다
  - [ ] 안전지대에서도 걸린다는 기존 단언만 고치고, 고친 단언은 까닭과 함께 로컬 폴더의 `changed-assertions.md`에 적는다
  - [ ] T1.3의 주석이 지금의 판정과 맞는다
  - [ ] P-F·P-L·P-T 통과
- **Commit**: `feat(server): 안전지대에서는 사람에게 디버프를 걸 수 없게 한다`
  ```
  근접 공격과 공격 주문이 막히는 방에서 디버프만 걸리던 것을 막는다.
  레벨이 낮은 사람에게 거는 것은 원본대로 허용한다.

  Refs #319
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 몬스터의 대화 주문까지 막힌다 | 대화 주문은 이 함수를 쓰지 않는다. 기존 테스트가 그대로 통과하는지 본다 |
| 거부가 부작용 뒤에 일어난다 | 도력, 대기시간, 아이템, 통지의 단언을 시전과 아이템 두 경로에 둔다 |

## Overall Acceptance Criteria

- [ ] G1: 안전지대에서 사람에게 거는 디버프는 시전과 아이템 모두 거부되고 아무것도 바뀌지 않는다
