# Implementation Plan: hide-room-object

## Overview

와이어와 로그 문구(Story 1), 서버(Story 2), 입력란(Story 3) 순서로 만든다. 입력란이 마지막이라 서버가 답하지 못하는 명령을 화면이 보내는 때가 없다. 기준 문서(스펙 §3.6)는 구현이 끝난 뒤 문서 단계에서 고친다.

## Spec Reference

> Based on: `docs/topics/hide-room-object/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #206 (partial)

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/hide-room-object/`에 둔다.

```bash
git fetch origin
MB=$(git merge-base origin/develop HEAD)
```

### P-B develop 병합

Story 경계마다 `git log --oneline HEAD..origin/develop`을 본다. 새 커밋이 있고 작업 트리가 깨끗할 때만 `git merge --no-commit origin/develop`으로 받아 충돌을 정리하고 커밋한다. 그 뒤 `MB`를 다시 재고 P-V를 다시 돌린다. rebase는 하지 않는다. develop이 `PROTOCOL_VERSION`을 올렸으면 develop 값 + 1로 다시 매기고 이력도 고친다.

### P-L 줄 수 상한

새 파일은 400줄 미만, 고친 파일은 800줄 이하다. `packages`의 파일에만 적용한다.

### P-F 동결

의존성을 더하지 않는다. 아래 출력이 0줄이다.

```bash
git diff --name-only HEAD -- data packages/port legacy pnpm-lock.yaml
```

### P-T 바꿀 파일

새 파일은 `packages` 안에 자유롭게 둔다. 고치는 파일은 아래와 그 테스트다. 기존 단언은 새 규칙 때문에 깨지는 것만 바꾸고 파일과 까닭을 로컬 폴더의 `changed-assertions.md`에 적는다.

- Story 1: `packages/shared/src/protocol`의 `commands.ts`, `events.ts`, `index.ts`, `version.ts`와 숨기 확률의 대조 자료(`packages/shared/src/oracle` 아래), `packages/client/src`의 `components/logCategory.ts`, `components/combatLogFilter.ts`, `components/describeEvent.ts`, `components/describeSearchTrackEvent.ts`, `transport/errorLifetime.ts`, `test`의 이벤트 견본, 버전 번호를 단언하는 테스트
- Story 2: `packages/server/src`의 `world/stealth.ts`, `ws/hideWiring.ts`, `ws/liveWorldWiring.ts`, `ws/commandRegistryDeps.ts`, `ws/router.ts`, `ws/handlers/hide.ts`(주석만), 배선 견본을 쓰는 테스트
- Story 3: `packages/client/src/commandLine`의 `interpretCoreVerbCommand.ts`, `interpretCommandLine.ts`와 그 테스트, `App.coreVerbs.test.tsx`

`commands.ts`, `describeEvent.ts`, `router.ts`, `assembleDeathSeams.ts`는 상한에 가깝다. 스키마와 문구는 새 파일이나 자리가 남은 파일에 두고 등록만 더한다.

### P-X 계획 밖 변경

P-T 밖의 단언이 깨지거나, 계획에 없는 제품 코드의 동작을 바꿔야 하거나, P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`가 모두 exit 0이다.

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

## Story List

### [x] Story 1: 물건 숨기기의 와이어와 로그 문구

- **Type**: tdd
- **Goal**: 새 명령과 두 이벤트가 검증되고(스펙 §3.1), 두 이벤트가 원본 문구의 한 줄로 보인다(§3.4, G3의 표시).
- **Tasks**:
  - [x] T1.1 — Write failing tests for the command, the two events, and their log lines
  - [x] T1.2 — Add the schemas in a new file and raise the protocol version
  - [x] T1.3 — Describe and classify the two events in the client log
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] T1.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [x] 명령이 이름과 id 중 하나만 받고, 둘 다 있거나 없으면 거부하며, 상한이 줍기 명령과 같다는 단언이 있다
  - [x] `PROTOCOL_VERSION`이 `origin/develop` 값 + 1이고 이력 주석이 있다
  - [x] 본인과 관찰자의 성공, 실패 네 문구와 받침에 따른 조사를 단언한다
  - [x] 두 이벤트가 전투 줄이 아니고, 분류가 `world:hid`, `world:hideObserved`와 같으며, 관찰 통지가 오류 배너를 지우지 않는다는 단언이 있다
  - [x] P-F·P-L·P-T 통과
- **Done**: 12ce73ab3982000e9321203084a760cb64983132
- **Commit**: `feat(shared): 물건 숨기기의 와이어와 로그 문구를 더한다`
  ```
  Refs #206
  ```

### [x] Story 2: 서버가 방 바닥의 물건을 숨긴다

- **Type**: tdd
- **Goal**: 원본의 순서와 확률대로 숨기고(G1), 방 목록과 통지가 맞으며(G2, G3), 자기 은신과 대기를 함께 쓴다(G4).
- **Tasks**:
  - [x] T2.1 — Write failing tests for the chance formula and the handler order
  - [x] T2.2 — Add the item hide chance next to the self hide chance
  - [x] T2.3 — Add the handler and wire it to the shared cooldown and dice
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] T2.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [x] 확률이 도둑, 자객, 포졸, 초인, 그 밖의 직업에서 상한과 몫의 경계까지 원본 식으로 만든 대조 자료와 같다
  - [x] 대기 → 대기 소모 → 못 찾음 → 숨길 수 없음 → 굴림의 순서를 단언한다. 못 찾음, 숨길 수 없음, 실패에서도 대기가 줄고, 방이나 캐릭터가 없으면 줄지 않는다
  - [x] 자기 은신 뒤의 물건 숨기기와 그 반대가 서로의 대기에 걸린다는 단언이 있다
  - [x] 이름과 서수, id 지목, 투명한 물건의 감지, 이미 숨긴 물건의 지목을 단언한다
  - [x] 성공은 `OHIDDN`만 켜고, 숨긴 물건에 실패하면 끄며, 순서와 `instanceId`, 내용물, 다른 비트와 월드의 원형 자료가 그대로라는 단언이 있다
  - [x] 표시가 바뀐 때만 방의 모두가 `world:room`을 받고, 본인과 관찰자의 순서가 스펙 §3.3과 같다는 단언이 있다
  - [x] 투명한 사람의 통지는 감지하지 못하는 관찰자에게 가지 않고 방 목록은 간다. 관찰자 전송이 던져도 본인의 응답이 온다는 단언이 있다
  - [x] 자신의 은신, 실명, 침묵, 전투가 결과를 바꾸지 않고 은신이 풀리지 않는다는 단언이 있다
  - [x] 실제 배선으로 숨기기 → 방 목록에서 빠짐 → `모두` 줍기가 건너뜀 → 검색으로 찾음 → 이름으로 줍기를 잇는 테스트가 있다
  - [ ] P-F·P-L·P-T 통과
- **Done**: 3543591c5c82bcece79de73139ea175857a82762
- **Commit**: `feat(server): 방 바닥의 물건을 숨긴다`
  ```
  Refs #206
  ```

### [ ] Story 3: 입력란에서 물건을 숨긴다

- **Type**: tdd
- **Goal**: `사과 숨겨`가 물건 숨기기로 나간다(G1, 스펙 §3.5).
- **Tasks**:
  - [ ] T3.1 — Write failing tests for the hide verb with an argument
  - [ ] T3.2 — Send the item hide command when the verb has an argument
- **Completion Criteria**:
  - [ ] P-V 다섯 명령이 모두 exit 0
  - [ ] T3.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [ ] `사과 숨겨`, `사과 숨어`, `사과 2 숨겨`, 인자 둘 이상, 긴 이름의 프레임을 단언하고, 서수 0과 100은 보내지 않고 `그런것은 여기 없어요.`가 나온다
  - [ ] 인자 없는 `숨어`, `숨겨`, `3 숨어`가 지금처럼 `world:hide`라는 단언이 있다
  - [ ] 입력란 property 테스트가 인자 있는 숨기를 새 명령으로 판정한다
  - [ ] P-F·P-L·P-T 통과
- **Commit**: `feat(client): 입력란에서 방 바닥의 물건을 숨긴다`
  ```
  Refs #206
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 물건의 `flags`를 고치다 콘텐츠의 원형까지 바뀐다 | 원형 자료가 그대로라는 단언을 둔다 |
| 새 저장소를 만들어 대기가 갈라진다 | `hideWiring.ts`의 저장소 하나를 넘기고 서로 걸리는지 단언한다 |
| 다른 토픽이 프로토콜 번호를 먼저 올린다 | P-B에서 다시 매긴다 |

## Overall Acceptance Criteria

- [ ] G1: `<물건> 숨겨`가 원본의 순서, 확률, 문구대로 동작한다
- [ ] G2: 방의 모두가 바뀐 물건 목록을 받는다
- [ ] G3: 관찰자가 시도와 성공을 본다
- [ ] G4: 자기 은신은 그대로이고 대기를 함께 쓴다
