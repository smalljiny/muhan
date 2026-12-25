# Implementation Plan: tell-sound

## Overview

소리와 설정의 저장을 먼저 만들고(Story 1), 안 본 이야기의 판정과 화면에 잇는다(Story 2). 기준 문서는 구현이 끝난 뒤 문서 단계에서 고친다.

## Spec Reference

> Based on: `docs/topics/tell-sound/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #62

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/tell-sound/`에 둔다.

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

- Story 1: `src/components`의 새 모듈(소리, 저장, 상태 훅)과 그 테스트
- Story 2: `src/components`의 `useUnseenTells.ts`, `GameLog.tsx`, `GameScreen.tsx`, `InputArea.tsx`, 새 체크박스 컴포넌트, `forms.module.css`, `src/App.tsx`와 테스트, 새 e2e 파일 하나

`src/transport`와 `src/commandLine`은 고치지 않는다.

### P-X 계획 밖 변경

P-T 밖의 단언이 깨지거나, 이 계획에 없는 제품 코드를 고쳐야 하거나, P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`, `pnpm knip`이 모두 exit 0이다. 다만 Story 1의 새 모듈은 Story 2가 쓰기 전이라, 그 모듈을 가리키는 `pnpm knip`의 지적은 Story 1에서만 허용한다. Story 2는 새 e2e와 `e2e/unseenTells.spec.ts`, `e2e/textSize.spec.ts` 가운데 compose 없이 도는 것도 통과한다. 시작 전에 5173 포트를 다른 프로세스가 쓰지 않는지 본다.

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

## Story List

### [x] Story 1: 소리와 켜고 끄는 상태를 만든다

- **Type**: tdd
- **Goal**: 스펙 §3.2와 §3.3의 저장을 넣는다(G1의 저장, G3).
- **Tasks**:
  - [x] T1.1 — Write failing tests for the sound player and the stored setting
  - [x] T1.2 — Add the sound player on the Web Audio API
  - [x] T1.3 — Add the stored on and off state
- **Completion Criteria**:
  - [x] P-V에서 `pnpm knip`을 뺀 다섯 명령이 모두 exit 0이고, `pnpm knip`의 지적은 Story 2가 쓸 이 Story의 새 모듈뿐이다
  - [x] T1.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [x] 꺼져 있으면 `AudioContext`를 만들지 않고, 켜져 있으면 여러 번 내도 하나만 만든다는 단언이 있다
  - [x] 마지막으로 낸 때부터 5초 안에는 내지 않고 5초가 지나면 다시 낸다는 단언이 있다
  - [x] 켤 때 들려주는 소리는 5초 제한을 받지 않고, 바로 뒤에 온 이야기의 소리를 막지도 않는다는 단언이 있다
  - [x] 소리의 전체 길이가 0.4초 이하이고 음량이 0.2 이하라는 단언이 있다
  - [x] API가 없을 때, 생성이 던질 때, `resume`이 거부될 때 오류가 새지 않고 처리되지 않은 Promise 거부도 없다는 단언이 있다
  - [x] 막혀 있던 동안의 소리가 풀린 뒤에 나지 않는다는 단언이 있다
  - [x] 저장된 값이 없음, `on`, `off`, 모르는 값, 읽기 예외, 쓰기 예외인 경우의 단언이 있다
  - [x] P-F·P-L·P-T 통과
- **Done**: 64b1f4defe37fa89c55f772c3f891a6633a8fde0
- **Commit**: `feat(client): 이야기가 온 것을 알리는 짧은 소리를 만든다`
  ```
  Refs #62
  ```

### [ ] Story 2: 안 보는 사이에 온 이야기에 소리를 낸다

- **Type**: tdd
- **Goal**: 스펙 §3.1과 §3.3의 화면을 넣는다(G1, G2).
- **Tasks**:
  - [ ] T2.1 — Write failing tests for when a tell makes a sound
  - [ ] T2.2 — Report newly unseen tells and play the sound
  - [ ] T2.3 — Add the checkbox under the text size setting
  - [ ] T2.4 — Add a browser test for the setting and the sound
- **Completion Criteria**:
  - [ ] P-V의 명령이 모두 exit 0
  - [ ] T2.1의 테스트가 구현 전에 실패한 기록이 로컬 폴더에 있고 지금 통과한다
  - [ ] 켜 둔 채로 `전투` 탭을 볼 때, 올려 읽을 때, 문서가 가려졌을 때 온 이야기에 각각 한 번 난다는 단언이 있다
  - [ ] 보는 중에 온 이야기, 내가 보낸 이야기, 이야기 채널을 끈 동안 온 이야기, 마운트할 때 있던 이야기, 다른 채널의 말에는 나지 않는다는 단언이 있다
  - [ ] 이야기 채널을 끈 동안 온 이야기가 있어도 채널을 다시 켤 때 나지 않는다는 단언이 있다
  - [ ] 꺼져 있으면 어느 경우에도 나지 않는다는 단언이 있다
  - [ ] 안 본 이야기가 상한에 밀려나 빠질 때와 `대화` 탭에서 보아 지워질 때 나지 않는다는 단언이 있다
  - [ ] 켜면 바로 한 번 나고 끄면 나지 않으며, 새로 고친 뒤에도 고른 값이 남는다는 단언이 있다
  - [ ] 켜진 채로 새로 연 페이지에서 첫 누름이나 첫 키에 `resume`을 부른다는 단언이 있다
  - [ ] 브라우저 테스트: 켜고 `전투` 탭에서 이야기를 받으면 소리가 시작되고, 폭 320px의 `더 크게`에서 체크박스가 가로로 넘치지 않는다
  - [ ] 폭 390px과 글자 크기 `더 크게`에서 `추가 입력`을 펼친 화면을 찍어 눈으로 확인한 기록이 로컬 폴더에 있다
  - [ ] P-F·P-L·P-T 통과
- **Commit**: `feat(client): 안 보는 사이에 이야기가 오면 소리를 낼 수 있게 한다`
  ```
  기본은 끔이고 추가 입력에서 켠다.

  Refs #62
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 브라우저가 소리를 막아 켜 두고도 나지 않는다 | 켜는 조작과 첫 조작에서 `resume`을 부르고, 켤 때 바로 한 번 내어 확인하게 한다 |
| 판정이 커밋마다 돌아 같은 이야기에 두 번 난다 | 안 본 것에 새로 더해질 때만 알리고, StrictMode에서 한 번만 나는 것을 테스트한다 |

## Overall Acceptance Criteria

- [ ] G1: `추가 입력`에서 켜고 끌 수 있고 기본은 끔이며 저장된다
- [ ] G2: 켜 두면 안 보는 사이에 온 이야기에 5초에 한 번까지 소리가 난다
- [ ] G3: 소리를 낼 수 없는 환경에서도 오류 없이 돈다
