# Implementation Plan: natural-name-particles

## Overview

이름 뒤 조사를 받침에 맞게 고른다. Story는 넷이다. 공용 함수(1) → shared·서버 문구(2) → 클라이언트 문구(3) → 기준 문서(4). 각 Story를 혼자 커밋해도 빌드와 전체 테스트가 통과한다.

## Spec Reference

> Based on: `docs/topics/natural-name-particles/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #422 (이 토픽이 닫는다)

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다. 줄 번호는 develop `86d55014`에서 읽은 값이다. 밀렸으면 함수 이름을 따른다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/natural-name-particles/`에 둔다.

```bash
git fetch origin
MB=$(git merge-base origin/develop HEAD)
PAIR='이\(가\)|가\(이\)|을\(를\)|를\(을\)|은\(는\)|는\(은\)|과\(와\)|와\(과\)|으로\(로\)|\(으\)로|\(이\)라면'
```

### P-B develop 병합

Story 경계마다 `git log --oneline HEAD..origin/develop`을 본다. 새 커밋이 있고 작업 트리가 깨끗할 때만 `git merge --no-commit origin/develop`으로 받아 충돌을 정리하고 커밋한다. 그 뒤 `MB`를 다시 재고 P-V를 다시 돌린다. 병합으로 새 병기가 들어왔으면 이 토픽에서 함께 고친다. rebase는 하지 않는다.

### P-L 줄 수 상한

새 파일은 400줄 미만이다. `describeEvent.ts`(783줄)는 800줄을 넘지 않는다. 문구 줄이 길어져 나뉘어도 넘으면 P-X로 보고한다.

### P-F 동결

각 Story 커밋 전 아래가 exit 0이다. 이벤트·명령의 스키마와 저장 형식은 바꾸지 않는다.

```bash
git diff --exit-code "$MB" -- data packages/shared/src/schema packages/shared/src/protocol/version.ts packages/server/src/save packages/server/src/repo packages/server/src/ws/liveEntryWiring.ts packages/server/src/ws/liveWorldWiring.ts packages/server/src/ws/memoNoticeWiring.ts packages/server/src/ws/safeSend.ts
```

테스트 파일의 병기는 이 동결에서 뺀다. `packages/shared/src/schema/character.titleDescription.test.ts`의 병기는 사용자가 쓴 값이면 그대로 둔다.

### P-T 기존 테스트

기존 단언은 **조사만** 바꾼다. 단언을 지우거나 느슨하게(`toContain`, 정규식) 바꾸지 않는다.

- 기대 문자열은 사람이 읽는 완성된 문장으로 적는다. 기대값을 `withJosa`로 만들지 않는다. 구현이 틀려도 통과하기 때문이다. 이름이 변수인 자리는 그 값에 맞는 조사를 글자로 적고, 임의의 이름을 만드는 property 테스트만 예외로 `withJosa`를 쓴다.
- 고친 뒤 `docs/_local/topics/natural-name-particles/check-particles.py`(커밋하지 않는다)로 확인한다. `git diff "$MB"`의 지운 줄과 더한 줄을 짝지어, 지운 줄의 병기나 고정 조사를 한쪽 조사로 바꾼 것 말고 다른 차이가 있으면 출력한다. 줄바꿈 정리로 짝이 맞지 않는 줄은 눈으로 보고 보고서에 적는다.

### P-X 계획 밖 변경

조사 말고 다른 단언이 깨지거나, P-F 파일을 고쳐야 하거나, P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`가 모두 exit 0이다.

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

## Story List

### [x] Story 1: 받침으로 조사를 고르는 함수

- **Type**: tdd
- **Goal**: 앞말과 조사 쌍을 주면 맞는 조사를 고른다(G3, 스펙 §3.1·§3.2).
- **Tasks**:
  - [x] T1.1 — Write failing tests
    - 새 `packages/shared/src/naming/josa.test.ts`. 여섯 쌍을 받침 있음(`단검`)·없음(`나래`)·ㄹ 받침(`칼`)으로 모두 적는다. `칼로`, `단검으로`, `나래로`.
    - 끝 다듬기: `무적 칼(+15)`, `나래(*)`, `기쁨 -초류향-`, `눈덩이~!`, `수리점 `(끝 공백), `<<기진이보창>>`, `검 (강화)`, 괄호가 겹치거나 짝이 없는 `가)`·`(가)`·`가(나)(다)`. `hill giant`·`제2`·`ㄱ`·`***`·빈 문자열은 받침 없음이다. 목록 `단검, 방패`는 `방패`로 고른다. 앞말은 한 글자도 바뀌지 않는다.
    - 새 `josa.property.test.ts`: 한글 음절 전체에서 받침 판정이 `normalize('NFD')`의 길이(3이면 받침 있음)와 같다. 임의 문자열에서 던지지 않고, 결과가 앞말로 시작하고, 나머지가 그 쌍의 둘 중 하나다. 긴 괄호·기호 반복(1만 자)에서도 바로 끝난다.
  - [x] T1.2 — Implement and export
    - 새 `packages/shared/src/naming/josa.ts`: 조사만 주는 `josaFor(word, pair)`와 붙여 주는 `withJosa(word, pair)`. 틀 문구처럼 이름과 조사를 따로 치환하는 곳이 앞의 것을 쓴다. `JosaPair`는 닫힌 유니온이다. 끝에서부터 한 번 훑어 판정하고, 되돌아보기가 큰 정규식을 쓰지 않는다.
    - `naming/index.ts`와 루트 `index.ts`에서 내보낸다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `pnpm --filter shared exec vitest run src/naming` exit 0
  - [x] P-F·P-L 통과
- **Done**: ba65937225bf238dbc51213685c6253257f03ec5
- **Commit**: `feat(shared): 앞말의 받침으로 조사를 고르는 함수를 더한다`
  ```
  괄호와 문장부호로 끝나는 이름은 그 앞 글자로 고르고, 한글로 끝나지 않는
  이름은 받침이 없는 것으로 본다. ㄹ 받침 뒤에는 `로`를 쓴다.

  Refs #422
  ```

### [x] Story 2: shared와 서버의 문구

- **Type**: tdd
- **Goal**: 서버가 만드는 문구와 공용 문구 표에 병기와 틀린 고정 조사가 없다(G1·G2·G4, 스펙 §3.3).
- **Tasks**:
  - [x] T2.1 — Update the expectations first
    - shared·server 테스트의 병기 기대값을 완성된 문장으로 바꿔 실패를 확인한다(P-T).
    - 고정 조사 자리(아래 T2.2)는 받침이 있는 이름과 없는 이름을 하나씩 단언한다. 없던 쪽을 더한다.
  - [x] T2.2 — Replace in shared and server
    - 병기: `grep -rnE "$PAIR" packages/shared/src packages/server/src --include='*.ts'`의 테스트 아닌 줄 전부. `getMessages.ts`의 `guarded` 꼬리는 이름을 받는 함수로 바꾸고 호출부를 맞춘다.
    - 고정 조사: `combat/meleeSkillRules.ts`(:86, :100), `ws/merchantGates.ts`(:50, :51), `protocol/talkCommands.ts`(:73), `protocol/tradeCommands.ts`(:56-61), `protocol/groupText.ts`의 이름 인자(`m`·`n`·`a`·`b`). 대명사 인자 `p`와 `님` 뒤의 고정 조사는 그대로 둔다.
    - 조사를 병기한다고 적은 주석을 지금 동작으로 고친다. 원본 줄 번호와 `%j` 코드 설명은 남긴다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `grep -rnE "$PAIR" packages/shared/src packages/server/src --include='*.ts'`의 남은 줄이 0줄이거나, 사용자가 입력한 값을 흉내 낸 테스트뿐이고 보고서에 이유가 있다
  - [x] P-F·P-L·P-T 통과
- **Done**: f769c21ea085f197e6327dc47502e3c6c99cbaeb
- **Commit**: `feat(server): 거부 문구와 공용 문구의 조사를 이름에 맞춘다`
  ```
  `이(가)`처럼 두 조사를 함께 적거나 한쪽으로 고정한 자리를 앞 이름의 받침으로
  고른다. 조사 말고는 문구를 바꾸지 않는다.

  Refs #422
  ```

### [x] Story 3: 클라이언트의 문구

- **Type**: tdd
- **Goal**: 화면에 보이는 문구에 병기와 틀린 고정 조사가 없다(G1·G2·G4, 스펙 §3.3).
- **Tasks**:
  - [x] T3.1 — Update the expectations first
    - client 테스트와 `packages/client/e2e/itemUse.spec.ts:56`의 기대값을 바꿔 실패를 확인한다(P-T). `describeEvent.buff.test.ts:276`과 두 입력 해석 property 테스트처럼 이름을 만들어 쓰는 곳은 그 이름에 맞춘다.
    - 받침 없는 이름의 사례가 없는 `describe*` 모듈마다 하나씩 더한다. 물건 목록은 마지막 이름으로 고르는지 본다.
  - [x] T3.2 — Replace in the client
    - 병기: `packages/client/src`의 테스트 아닌 줄 전부. 주어를 미리 만드는 도우미는 `withJosa` 결과를 넘긴다. `누군가가`를 따로 적은 갈래는 같은 결과면 합쳐도 된다.
    - 틀 문구: `describeSocialEvent.ts`의 `JOSA` 표를 `josaFor`로 바꾸고, `describeTalkEvent.ts`에서 `{행이}`가 몬스터 이름일 때도 받침으로 고른다. 치환 오염을 막는 기존 규칙(한 번만 치환)은 지킨다.
    - 고정 조사: `describeBankEvent.ts:74`. `describeIncinerateEvent.ts:26`과 `describeTalkCast.ts:56`의 고정 조사는 앞말이 언제나 `님`으로 끝나므로 그대로 두고 병기만 고친다. `packages/client/src/components`에서 `\$\{[^}]+\}(은|는|이|가|을|를|과|와|으로|로)`를 다시 훑어 이름 뒤에 고정된 것이 더 있으면 함께 고치고, 그대로 둔 자리와 까닭을 보고서에 적는다.
    - `shared/naming`에서 import한다. 루트 `shared`는 Node 전용 코드를 끌어온다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `grep -rnE "$PAIR" packages/client/src packages/client/e2e` 출력 0줄(매치가 없으면 exit 1이 정상이다)
  - [x] P-F·P-L·P-T 통과
- **Done**: 1fc0a16a2b4b361cab288737290b129211958afe
- **Commit**: `feat(client): 화면 문구의 조사를 이름에 맞춘다`
  ```
  `나래이(가) 단검을(를)` 대신 `나래가 단검을`로 보인다. 물건 목록은 마지막
  이름으로 고른다. 조사 말고는 문구를 바꾸지 않는다.

  Refs #422
  ```

### [ ] Story 4: 기준 문서

- **Type**: config
- **Goal**: 기준 문서가 병기 대신 받침 규칙을 가리킨다.
- **Tasks**:
  - [ ] T4.1 — Write the rule once
    - `docs/specs/transport-shell.md`에 조사 규칙(함수 위치, 끝 글자 규칙, 원본과 다른 점 D1·D3·D4)을 한 절로 적는다. `docs/glossary.md`에 조사 용어가 필요하면 더한다.
  - [ ] T4.2 — Update the other documents
    - `grep -rnE "$PAIR" docs/specs`의 모든 줄에서 "병기한다"는 설명은 위 절을 가리키게, 예시 문구는 완성된 문장으로 고친다. 다른 설명은 바꾸지 않는다.
- **Completion Criteria**:
  - [ ] P-V 다섯 명령이 모두 exit 0
  - [ ] `grep -rnE "$PAIR" docs/specs`에 남은 줄은 "예전에는 병기했다"를 설명하는 줄뿐이다
  - [ ] `git diff --name-only HEAD -- packages data` 출력 0줄
- **Commit**: `docs(specs): 조사를 고르는 규칙을 문서에 더한다`
  ```
  문구의 조사는 앞 이름의 받침으로 고른다. 규칙은 한 곳에 적고 다른 문서는
  그곳을 가리킨다.

  Refs #422
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 많은 문구를 고치다 조사 말고 다른 글자가 바뀐다 | P-T의 확인 스크립트가 조사 밖의 차이를 찾는다 |
| 테스트가 구현을 따라가 틀린 조사를 놓친다 | 기대값을 완성된 문장으로 적고, 받침 판정은 `NFD`로 따로 대조한다 |
| 사용자가 정한 이름으로 판정이 느려진다 | 끝에서 한 번만 훑고, 긴 입력을 T1.1이 본다 |
| 병행 토픽이 새 병기를 들여온다 | P-B에서 병합할 때마다 다시 훑는다 |

## Overall Acceptance Criteria

- [ ] G1: 소스와 e2e에 병기가 없다
- [ ] G2: 이름 뒤에 고정한 조사가 받침에 맞다
- [ ] G3: 특수한 이름의 규칙이 테스트로 고정돼 있다
- [ ] G4: 조사 말고는 문구가 그대로다
- [ ] 모든 Story 커밋에서 P-V 다섯 명령이 exit 0이다
