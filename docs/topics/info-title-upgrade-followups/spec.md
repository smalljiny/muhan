# 정보 화면·칭호·향상의 남은 정리 Spec

**Status**: Draft
**Date**: 2026-12-23
**Author**: @mario
**Issue**: #366

> **Scope**: 건강·정보, 감정, 칭호·묘사, 향상 네 기능의 리뷰에서 미룬 작은 항목을 닫는다. 보이는 변화는 하나다. 칭호·묘사 확인 줄이 연속 공백을 그대로 보여 준다.

## 1. Overview

### 1.1 Background

- `ws/handlers/infoSheetCommand.ts`는 상태 표지를 두 번 만든다. 값을 모을 때 최면만 꺼내고, 결과를 만들 때 더미 인자(`undefined, 0`)로 다시 부른 뒤 최면을 덮어쓴다.
- `describeStatusSheet.test.ts`에는 묘사가 비어 있는 사례만 있다. 지금은 묘사가 저장되므로 비어 있지 않은 값이 실제로 온다.
- `protocol/appraiseEvents.ts`의 `AppraiseFields`는 손으로 쓴 타입이다. 기준 문서는 와이어 타입을 `z.infer`로만 만들라고 한다.
- `items/incinerate.ts`의 `INCINERATE_TEXT.noTarget`은 테스트만 읽는데 까닭이 적혀 있지 않다.
- 와이어 설명 뒤의 프로토콜 번호 표기(`(v56)`, `(v52 …)`, `(프로토콜 v27)` 등)가 `transport-protocol.md` 밖의 기준 문서 아홉 곳(열다섯 줄)에 남아 있다. 번호를 다시 매길 때 함께 고칠 목록에 없어 틀리기 쉽다.
- 원본은 칭호·묘사 확인 문구를 공백까지 그대로 찍는다(`alias.c:344`, `command12.c:496`). 포트의 이벤트 로그는 이 두 이벤트의 연속 공백을 하나로 접는다.
- 원본 인용과 주석 몇 곳이 틀렸다. 색 이름 배열은 `alias.c:376`이고, 도력 갈래는 `command11.c:992-1008`이며, 칭호 확인 문구의 행 ID는 T4다. `prestige.ts`는 초인의 맨손 주사위를 4d4+4라고 적었지만 포트가 쓰는 값은 `class_stats`의 5·5·5다.
- 향상 property 테스트의 `REJECT_TEXTS`에 성공 문구 둘(`notice`, `congrats`)이 섞여 있다.

### 1.2 Purpose

#366, #369, #384, #391에 남은 항목을 처리하거나 하지 않기로 정하고 네 이슈를 닫는다.

### 1.3 Coupling Rationale

항목마다 몇 줄이고 네 이슈가 같은 기준 문서 두 개(`info-commands.md`, `growth-personal-commands.md`)를 고친다. 따로 나누면 문서가 충돌한다. 주제마다 커밋을 나누어 따로 되돌릴 수 있게 한다.

## 2. Goals

- **G1**: 건강 결과를 만드는 경로에서 `statusMarkers`를 한 번만 부르고 더미 인자가 없다. 결과는 그대로다.
- **G2**: 비어 있지 않은 묘사가 건강 화면 넷째 줄에 끝 공백까지 그대로 나오는 것을 테스트가 확인한다.
- **G3**: 감정 결과의 검증 함수가 스키마에서 끌어낸 타입을 쓴다. 받아들이는 값의 범위는 그대로다.
- **G4**: 칭호·묘사 확인 줄이 연속 공백을 그대로 보여 준다.
- **G5**: 향상 property 테스트는 거부 문구 아홉 개만 거부로 인정한다.
- **G6**: 원본 인용, 주석, 기준 문서가 실제 원본·코드와 맞는다. 와이어 설명 뒤의 번호 표기는 `transport-protocol.md`에만 있다.

## 3. Architecture

### 3.1 상태 표지 (G1)

`StatusSheetSources`의 `charmed: boolean`을 `markers: StatusMarkers`로 바꾼다. `gatherSheetSources`가 `statusMarkers(flags, charmedUntil, now)`를 한 번 불러 싣고, `buildHealthResult`는 그 값을 그대로 결과에 넣는다. `statusMarkers`의 시그니처와 판정은 바꾸지 않는다. 값 묶음을 직접 만드는 `info/statusSheet.property.test.ts`는 새 필드에 맞춘다.

### 3.2 감정 스키마 (G3)

`appraiseResultSchema`의 `z.strictObject({...})` 부분을 파일 안의 상수 `appraiseResultBaseSchema`로 떼고, 두 검증 함수의 인자 타입을 `z.infer<typeof appraiseResultBaseSchema>`로 바꾼다. `appraiseResultSchema`는 그 상수에 같은 `refine` 둘을 붙인 것이다. 밖으로 내보내는 이름과 타입은 그대로다.

### 3.3 확인 줄의 공백 (G4)

`components/EventLog.tsx`의 `MULTILINE_EVENT_TYPES`에 `character:title`과 `character:described`를 더한다. 두 이벤트의 문구 함수는 바꾸지 않는다.

### 3.4 테스트 (G2, G5)

- `describeStatusSheet.test.ts`에 묘사 `'웃으며  '`(끝 공백 둘)의 사례를 더한다. 넷째 줄은 ` 당신은 웃으며  서 있습니다.`다.
- `packages/server/src/ws/handlers/statUpgrade.property.test.ts`의 `REJECT_TEXTS`에서 `notice`와 `congrats`를 뺀다. 문구 표에 새 키가 생기면 거부로 볼지 정하지 않고 넘어가지 못하게, 목록의 길이가 9인 것을 함께 확인한다.

### 3.5 주석과 원본 인용 (G6)

| 파일(`packages/`) | 바꾸는 것 |
|---|---|
| `server/src/items/incinerate.ts` | `noTarget`은 서버가 보내지 않는다고 적는다. 빈 대상은 입력란(`interpretIncinerateCommand.ts`)이 같은 문구로 막고 와이어도 거부하며, 이 값은 원문 대조용이다 |
| `shared/src/protocol/infoEvents.ts`, `infoSheetEvents.ts` | `title?`은 고른 칭호 원문이고, 고르지 않았으면 키가 없으며, 그리기는 `displayTitle`이 한다고 적는다 |
| `shared/src/naming/playerTitle.ts`, `playerTitle.test.ts` | `alias.c:377` → `alias.c:376` |
| `shared/src/protocol/titleDescriptionCommands.test.ts` | 행 ID `T3 alias.c:344` → `T4 alias.c:344` |
| `shared/src/protocol/statUpgradeCommands.ts`, `server/src/progression/statUpgrade.ts` | 도력 상한 `:993-997` → `:992-996`, 도력 구입 `:998-1009` → `:997-1008` |
| `server/src/progression/statUpgrade.test.ts` | 사례 이름의 `:993 U7` → `:992 U7`, `:998` → `:997` |
| `shared/src/progression/prestige.ts` | 원본은 승급 때 주사위를 4·4·4로 대입하지만 포트는 저장 필드가 없고 전투가 `class_stats`의 5·5·5를 쓴다고 적는다 |

### 3.6 기준 문서 (G6)

- `info-commands.md`: 칭호를 `levelTitle`로 고른다는 두 설명(누구·사용자검색, 건강·정보)을 `displayTitle`(고른 칭호 우선, 없으면 직업·레벨 칭호)로 고친다. 건강·정보 절 끝의 "원본과의 차이" 문단을 표로 바꾼다. 내용은 그대로다. `(vNN)` 셋을 지운다.
- `bank-items.md`, `mail.md`, `bulletin-boards.md`(각각 머리 인용구와 관련 문서 절), `family-guild.md`, `world-view.md`, `items-equipment.md`, `freechat-permission-seam.md`, `shop-commands.md`(제목 두 곳): 와이어 설명 뒤의 번호만 지우고 괄호 안의 다른 내용은 남긴다. 이슈·PR과 함께 적은 병합 이력(`magic.md`, `social-chat.md`, `class-skills.md`, `mail.md`의 재번호 문장)은 그대로 둔다.
- `transport-protocol.md`: `version.ts` 설명에 "다른 기준 문서는 와이어 설명에 번호를 붙이지 않는다. 병합 이력을 적을 때만 예외다"를 더한다.
- `growth-personal-commands.md`: 칭호·묘사 차이 표에서 "확인 문구의 공백" 행을 지우고, 색 표지만 넣은 칭호가 빈칸으로 보이는 것은 원본과 같다고 적는다.

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| D1 상태 표지 | 최면 판정 함수를 따로 떼지 않고 표지 묶음을 한 번 만들어 넘긴다 | 두 번 부르는 까닭이 사라지고 함수가 늘지 않는다 |
| D2 확인 줄의 공백 | 보존한다 | 원본이 그대로 찍고, 누구·건강·정보·봐 표시는 이미 보존한다 |
| D3 색 표지만 넣은 칭호 | 바꾸지 않는다 | 원본과 같은 동작이다 |
| D4 칭호의 긴 공백 | 바꾸지 않는다 | PR #390에서 원본대로 두기로 정했다 |
| D5 `describeAppraise.ts`의 `??` 대체값 | 바꾸지 않는다 | 스키마 검증을 지난 값에서는 쓰이지 않는다. 없애려면 와이어 타입을 종류별 유니온으로 바꿔야 하는데 얻는 것이 없다 |
| D6 향상의 2000 상한 | 구입 전에만 본다 | 원본과 같은 동작이고 기준 문서에 적혀 있다 |
| D7 `id` 길이 상한(#366) | 다루지 않는다 | PR #445가 처리했다 |
| D8 프로토콜 번호 | 올리지 않는다 | 와이어가 바뀌지 않는다 |

## 5. Non-goals

- 와이어, 저장 형식, 게임 판정의 변경
- 초인 맨손 주사위 값의 변경
- 다른 이벤트의 공백 보존과 이름·칭호의 허용 문자

## 6. Open Questions

없음.

## 7. Related Documents

- 이슈 #366, #369, #384, #391
- `docs/specs/info-commands.md`, `docs/specs/growth-personal-commands.md`, `docs/specs/transport-protocol.md`
