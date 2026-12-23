# Implementation Plan: info-title-upgrade-followups

## Overview

건강·정보, 감정, 칭호·묘사, 향상의 남은 항목을 닫는다. Story는 넷이다. 상태 표지와 감정 타입(1) → 확인 줄의 공백과 묘사 사례(2) → 향상 테스트와 원본 인용(3) → 기준 문서(4). 각 Story를 혼자 커밋해도 빌드와 전체 테스트가 통과한다.

## Spec Reference

> Based on: `docs/topics/info-title-upgrade-followups/spec.md` (이 계획에서 수정하지 않는다)
> Issue: #366, #369, #384, #391

## Prerequisites

모든 Story가 공통으로 지킨다. 셸 명령은 저장소 루트에서 zsh로 실행하고, 도구에 넘기는 glob은 작은따옴표로 감싼다.

### P-0 도우미

셸을 새로 열 때마다 다시 실행한다. 새 파일은 만들자마자 `git add -N -- <path>`로 diff에 잡히게 한다. 로컬 기록은 `docs/_local/topics/info-title-upgrade-followups/`에 둔다.

```bash
git fetch origin
MB=$(git merge-base origin/develop HEAD)
S=packages/server/src
```

### P-B develop 병합

Story 경계마다 `git log --oneline HEAD..origin/develop`을 본다. 새 커밋이 있고 작업 트리가 깨끗할 때만 `git merge --no-commit origin/develop`으로 받아 충돌을 정리하고 커밋한다. 그 뒤 `MB`를 다시 재고 P-V를 다시 돌린다. rebase는 하지 않는다. 프로토콜 번호는 바꾸지 않는다.

### P-L 줄 수 상한

새 파일은 400줄 미만, 고친 파일은 800줄 이하다. 이미 800줄을 넘는 파일은 줄 수를 늘리지 않는다.

### P-F 동결

와이어 형식·저장 형식·게임 판정은 바꾸지 않는다. `packages/shared/src/protocol/version.ts`, `packages/shared/src/schema`, `data`의 diff는 0줄이다.

```bash
git diff --name-only "$MB" -- data packages/shared/src/schema packages/shared/src/protocol/version.ts
```

### P-T 기존 테스트

기존 테스트의 단언은 고치거나 지우지 않는다. 예외는 스펙이 정한 것뿐이다. `packages/server/src/info/statusSheet.property.test.ts`의 값 묶음 필드, `packages/server/src/ws/handlers/statUpgrade.property.test.ts`의 거부 문구 목록, 사례 이름과 주석의 원본 줄 번호·행 ID다.

### P-X 계획 밖 변경

기존 단언이 깨지거나, 다른 제품 코드를 고쳐야 하거나, P-L을 넘으면 커밋하지 않고 멈춰 테스트 이름·단언·원인을 보고한다.

### P-V 검증 명령

각 Story 커밋 전 `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm deps:check`가 모두 exit 0이다.

### P-M 커밋

`git add -- <path> …`로 경로를 지정한다. `git add -A`·`git commit -a`는 쓰지 않는다. 메시지는 `git commit -F - <<'COMMIT_MSG'`로 넘긴다.

## Story List

### [x] Story 1: 상태 표지와 감정 타입을 한 번만 정한다

- **Type**: refactor
- **Goal**: 표지를 한 번만 만들고 감정 검증 함수의 타입을 스키마에서 끌어낸다(G1, G3, 스펙 §3.1·§3.2). 결과와 받아들이는 값은 그대로다.
- **Tasks**:
  - [x] T1.1 — Carry the status markers in the sheet sources
    - `$S/ws/handlers/infoSheetCommand.ts`를 스펙 §3.1대로 고치고 `$S/info/statusSheet.property.test.ts`의 값 묶음을 새 필드에 맞춘다.
  - [x] T1.2 — Derive the appraise field type from the schema
    - `packages/shared/src/protocol/appraiseEvents.ts`를 스펙 §3.2대로 고친다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `grep -c 'statusMarkers(' packages/server/src/ws/handlers/infoSheetCommand.ts` 출력이 `1`이다(exit 0)
  - [x] `grep -n 'type AppraiseFields = {' packages/shared/src/protocol/appraiseEvents.ts` 출력 0줄(exit 1)
  - [x] `git diff --name-only HEAD -- packages/server/src/ws/handlers/infoCommand.sheet.test.ts packages/server/src/info/statusSheet.test.ts packages/shared/src/protocol/appraiseEvents.test.ts` 출력 0줄(exit 0)
  - [x] P-F·P-L 통과
- **Done**: c151431658b3772332b2ef1857185ca53762fb05
- **Commit**: `refactor(server): 건강 화면의 상태 표지를 한 번만 만든다`
  ```
  더미 인자로 다시 부르고 최면을 덮어쓰던 것을 없앤다. 감정 결과의 검증
  함수도 손으로 쓴 타입 대신 스키마에서 끌어낸 타입을 쓴다.

  Refs #366
  Refs #369
  ```

### [x] Story 2: 칭호·묘사 확인 줄의 공백을 보존한다

- **Type**: tdd
- **Goal**: 확인 줄이 연속 공백을 그대로 보여 주고, 비어 있지 않은 묘사의 건강 화면을 테스트가 고정한다(G2, G4, 스펙 §3.3·§3.4).
- **Tasks**:
  - [x] T2.1 — Write the failing whitespace tests for title and description rows
    - 새 파일 `packages/client/src/components/EventLog.title.test.tsx`에서 `character:title`과 `character:described` 행의 `<code>`가 `pre-wrap`이고 문구의 연속 공백이 그대로인 것을 본다.
  - [x] T2.2 — Preserve whitespace for both events
    - `packages/client/src/components/EventLog.tsx`의 `MULTILINE_EVENT_TYPES`에 두 이벤트를 까닭을 적은 주석과 함께 더한다.
  - [x] T2.3 — Cover a non-empty description on the health sheet
    - `packages/client/src/components/describeStatusSheet.test.ts`에 스펙 §3.4의 사례를 더한다(회귀 확인용).
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] T2.1의 두 사례가 T2.2 전에 실패한 기록이 로컬 폴더에 있다
  - [x] T2.3의 사례가 `describeStatusSheet.ts`에서 묘사를 `trim()`하도록 잠시 바꾼 코드에서 실패한 기록이 로컬 폴더에 있다. 바꾼 코드는 되돌렸다
  - [x] P-F·P-L 통과
- **Done**: b3fc964d69348cb04307e519312d3cd288c54357
- **Commit**: `fix(client): 칭호와 묘사 확인 줄의 연속 공백을 그대로 보여 준다`
  ```
  원본은 확인 문구를 공백까지 그대로 찍는다. 비어 있지 않은 묘사가 건강
  화면에 그대로 나오는 사례도 더한다.

  Refs #384
  Refs #366
  ```

### [x] Story 3: 향상 테스트와 원본 인용을 바로잡는다

- **Type**: refactor
- **Goal**: 거부로 인정하는 문구를 아홉 개로 좁히고, 주석의 원본 줄 번호와 설명을 실제와 맞춘다(G5, G6의 주석, 스펙 §3.4·§3.5).
- **Tasks**:
  - [x] T3.1 — Narrow the accepted reject texts to nine
    - `$S/ws/handlers/statUpgrade.property.test.ts`의 `REJECT_TEXTS`를 스펙 §3.4대로 고치고 길이가 9인 것을 확인한다.
  - [x] T3.2 — Correct the citations and comments
    - 스펙 §3.5 표의 파일을 모두 고친다. 고치기 전에 원본 줄을 `iconv -c -f euc-kr -t utf-8`로 읽어 맞는지 본다.
- **Completion Criteria**:
  - [x] P-V 다섯 명령이 모두 exit 0
  - [x] `REJECT_TEXTS`의 길이가 9인 것을 보는 단언이 property 테스트 파일에 있다
  - [x] 거부 응답이 `STAT_UPGRADE_TEXT.congrats`를 싣도록 `$S/ws/handlers/statUpgrade.ts`를 잠시 바꾼 코드에서 property 테스트가 실패한 기록이 로컬 폴더에 있다. 바꾼 코드는 되돌렸다
  - [x] `grep -rnE 'command11\.c:993-997|:998-1009|:993 U7|:998 U8|U8\(:998\)' packages/server/src packages/shared/src --include='*.ts'` 출력 0줄(exit 1)
  - [x] `grep -rn 'alias\.c:377' packages/shared/src --include='*.ts'` 출력 0줄(exit 1)
  - [x] `grep -rn 'T3 alias\.c:344' packages/shared/src --include='*.ts'` 출력 0줄(exit 1)
  - [x] `grep -n '4d4' packages/shared/src/progression/prestige.ts` 출력 0줄(exit 1)
  - [x] `infoEvents.ts`와 `infoSheetEvents.ts`의 주석이 `title`을, `$S/items/incinerate.ts`의 주석이 `noTarget`을 스펙 §3.5대로 설명한다
  - [x] 테스트가 아닌 파일의 diff는 주석뿐이다
  - [x] P-F·P-L 통과
- **Done**: d809db70ce525a9d81a03819f6a18ec5254610f4
- **Commit**: `test(server): 향상 거부 문구를 좁히고 원본 인용을 바로잡는다`
  ```
  성공 문구 둘이 거부 문구 집합에 섞여 있었다. 도력 갈래와 색 이름 배열의
  원본 줄 번호, 초인 맨손 주사위와 칭호 필드의 주석도 실제와 맞춘다.

  Refs #391
  Refs #384
  Refs #369
  ```

### [ ] Story 4: 기준 문서

- **Type**: config
- **Goal**: 기준 문서가 칭호·공백·차이·번호 표기의 실제와 맞는다(G6, 스펙 §3.6).
- **Tasks**:
  - [ ] T4.1 — Update the info command reference
    - `docs/specs/info-commands.md`를 스펙 §3.6대로 고친다.
  - [ ] T4.2 — Keep version marks in the transport document only
    - `docs/specs/`의 `bank-items.md`, `mail.md`, `bulletin-boards.md`, `family-guild.md`, `world-view.md`, `items-equipment.md`, `freechat-permission-seam.md`, `shop-commands.md`에서 스펙 §3.6대로 번호만 지우고, `docs/specs/transport-protocol.md`의 `version.ts` 설명 줄에 규칙을 더한다(줄 수는 늘리지 않는다).
  - [ ] T4.3 — Update the title and description differences
    - `docs/specs/growth-personal-commands.md`의 차이 표를 스펙 §3.6대로 고친다.
- **Completion Criteria**:
  - [ ] P-V 다섯 명령이 모두 exit 0
  - [ ] `grep -rnE '\((프로토콜 )?v[0-9]{2}([,)]| [^+]|에서)' docs/specs --include='*.md' --exclude='transport-protocol.md'` 출력 0줄(exit 1)
  - [ ] `transport-protocol.md`에 번호 표기 규칙이 있고 `magic.md`·`social-chat.md`·`class-skills.md`의 diff는 0줄이다
  - [ ] `grep -c 'displayTitle' docs/specs/info-commands.md` 출력이 3 이상이다(exit 0)
  - [ ] `grep -n '확인 문구의 공백' docs/specs/growth-personal-commands.md` 출력 0줄(exit 1)
  - [ ] 건강·정보 절의 원본과의 차이가 표이고, 문단에 있던 항목이 모두 남아 있다
  - [ ] `git diff --name-only HEAD -- packages data` 출력 0줄(exit 0)
  - [ ] P-L 통과(`transport-protocol.md`의 줄 수가 늘지 않았다)
- **Commit**: `docs(specs): 정보 화면과 칭호의 설명을 실제와 맞춘다`
  ```
  프로토콜 번호 표기는 전송 문서에만 둔다.

  Refs #366
  Refs #369
  Refs #384
  ```

## Risks and Mitigations

| 위험 | 대응 |
|---|---|
| 표지를 옮기다 최면 판정이 바뀐다 | 고치지 않는 `infoCommand.sheet.test.ts`의 최면 사례가 지킨다 |
| 감정 스키마를 나누다 받아들이는 값이 바뀐다 | 고치지 않는 `appraiseEvents.test.ts`가 지킨다 |
| 줄 번호를 다시 틀린다 | 원본 줄을 읽고 고친다 |

## Overall Acceptance Criteria

- [ ] G1: 표지를 한 번만 만들고 더미 인자가 없다
- [ ] G2: 비어 있지 않은 묘사의 사례가 있다
- [ ] G3: 감정 검증 함수가 스키마에서 끌어낸 타입을 쓴다
- [ ] G4: 칭호·묘사 확인 줄이 연속 공백을 보존한다
- [ ] G5: 거부로 인정하는 문구가 아홉 개다
- [ ] G6: 인용·주석·기준 문서가 맞고 와이어 설명의 번호는 전송 문서에만 있다
