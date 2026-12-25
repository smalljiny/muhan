# Implementation Plan: say-line-send-label

## Overview

판정 함수와 버튼은 함께 있어야 뜻이 있어 한 Story로 묶는다. 기준 문서는 구현이 끝난 뒤 문서 단계에서 고친다.

## Spec Reference

> Based on: `docs/topics/say-line-send-label/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #62

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/say-line-send-label/`에 둔다.

```bash
git fetch origin
MB=$(git merge-base origin/develop HEAD)
S=packages/client/src
```

### P-B develop 병합

Story 경계마다 `git log --oneline HEAD..origin/develop`을 본다. 새 커밋이 있고 작업 트리가 깨끗할 때만 `git merge --no-commit origin/develop`으로 받아 충돌을 정리하고 커밋한다. 그 뒤 `MB`를 다시 재고 P-V를 다시 돌린다. rebase는 하지 않는다. 프로토콜 번호는 바꾸지 않는다.

### P-L 줄 수 상한

`packages`의 파일에만 적용한다. 새 파일은 400줄 미만, 고친 파일은 800줄 이하다. 이미 800줄을 넘은 파일은 줄을 늘리지 않고 새 사례를 새 파일에 둔다.

### P-F 동결

의존성을 더하지 않는다. 아래 출력이 0줄이다(exit 0).

```bash
git diff --name-only HEAD -- data packages/port packages/shared packages/server legacy pnpm-lock.yaml
```

### P-T 바꿀 파일

모두 `packages/client` 아래다.

- `src/commandLine`의 새 판정 모듈과 그 테스트
- `src/components`의 `InputArea.tsx`, `CommandInput.tsx`, `CommandInput.module.css`와 테스트
- `src/App.tsx`와 그 테스트
- 이 버튼을 보는 새 e2e 파일 하나

`src/commandLine`의 기존 해석 모듈, `src/transport`, `src/components/GameLog.tsx`는 고치지 않는다.

### P-X 계획 밖 변경

P-T 밖의 단언이 깨지거나, 이 계획에 없는 제품 코드를 고쳐야 하거나, P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`, `pnpm knip`이 모두 exit 0이다. 새 e2e와 `e2e/suggestions.spec.ts`, `e2e/composeBox.spec.ts`, `e2e/tightScreens.spec.ts` 가운데 compose 없이 도는 것도 통과한다. 시작 전에 5173 포트를 다른 프로세스가 쓰지 않는지 본다.

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

## Story List

### [ ] Story 1: 말하기로 나가는 줄에서 보내는 버튼을 바꾼다

- **Type**: tdd
- **Goal**: 스펙 §3.1과 §3.2를 넣는다(G1, G2).
- **Tasks**:
  - [ ] T1.1 — Write failing tests for lines that go out as room speech
  - [ ] T1.2 — Add the check that reuses the command interpreter
  - [ ] T1.3 — Show the speech label and color on the send button
  - [ ] T1.4 — Add a browser test for the button size and label
- **Completion Criteria**:
  - [ ] P-V의 명령이 모두 exit 0
  - [ ] T1.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [ ] 판정: `북 `, `쥐 공격 `, `안녕.`, `안녕!`, `안녕?`, `안녕 말`은 참이고 `북`, `쥐 공격`, 빈 줄, 공백뿐인 줄, `!`로 시작하는 줄, 말하기의 상한을 넘은 줄은 거짓이라는 단언이 있다
  - [ ] 판정: 이름이 `말`인 줄임말이 있으면 `안녕.`이 거짓이라는 단언이 있다
  - [ ] 아무 줄에서나 판정이 참인 것과 줄임말 표가 비었을 때 `interpretCommandLine`이 방 말하기를 돌려주는 것이 같다는 property 테스트가 있다
  - [ ] 화면: 끝 공백을 치면 버튼의 이름이 `말하기`가 되고 지우면 `보내기`로 돌아오며, 버튼이 같은 DOM 노드라는 단언이 있다
  - [ ] 화면: 글쓰기나 한 줄 대화 중과 이름 버튼으로 채운 직후에는 `보내기`라는 단언이 있다
  - [ ] 화면: `말하기`를 누르거나 Enter를 쳤을 때 나가는 와이어 명령이 지금과 같다는 단언이 있다
  - [ ] 브라우저 테스트: 폭 320px, 390px, 1440px과 글자 크기 `더 크게`에서 이름이 바뀌기 전후로 입력란과 버튼의 자리와 크기가 같다
  - [ ] 브라우저 테스트: 연결이 끊긴 동안에는 말하기 줄이어도 버튼이 지금처럼 흐린 모양이다. `styles/base.css`의 `button:disabled`를 새 선택자가 이기지 않는다
  - [ ] 폭 390px과 글자 크기 `더 크게`의 화면을 찍어 눈으로 확인한 기록이 로컬 폴더에 있다
  - [ ] P-F·P-L·P-T 통과
- **Commit**: `feat(client): 말하기로 나가는 줄이면 보내는 버튼을 말하기로 바꾼다`
  ```
  끝 공백이 남은 명령이 방 말하기로 나가는 것을 보내기 전에 알 수 있다.

  Refs #62
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 판정이 실제로 보내는 결과와 어긋난다 | 보낼 때와 같은 해석 함수를 쓰고 property 테스트로 견준다 |
| `보내기`라는 이름으로 버튼을 찾는 기존 테스트가 깨진다 | 말하기 줄을 보내는 테스트만 이름을 고치고, 고친 곳을 보고에 적는다 |

## Overall Acceptance Criteria

- [ ] G1: 방 말하기로 나가는 줄이면 보내기 전에 버튼의 이름과 색으로 알 수 있다
- [ ] G2: 보내지는 명령과 입력 영역의 배치가 바뀌지 않았다
