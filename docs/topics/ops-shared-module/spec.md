# 운영 명령 공용 모듈과 접속 문자열 가리기 Spec

**Status**: Draft
**Date**: 2026-12-24
**Author**: @mario
**Issue**: #465

> **Scope**: 운영 명령(`ops:*`)이 함께 쓰는 함수를 패거리 파일에서 중립 모듈로 옮기고, 숨은 문자가 낀 접속 문자열도 가리고 거부하게 한다. 안건 문항의 숨은 문자를 드러내고, 개인 집에서 미룬 정리 두 건을 끝낸다. #404에 남은 가리기 항목 세 개도 여기서 처리한다. 게임 규칙과 와이어 프로토콜은 바꾸지 않는다.

## 1. Overview

### 1.1 Background

- `ops:house`가 `familyArgs.ts`와 `familyCli.ts`에서 패거리와 무관한 함수 아홉 개를 가져다 쓴다. `ops:vote`는 같은 출력 함수와 상수를 따로 갖고 있다. 패거리 명령을 고치다 집 명령을 깨뜨릴 수 있다.
- 오류 줄은 접속 문자열을 가리고, `ops:family`와 `ops:house`의 이름 인자는 접속 문자열이면 되비추지 않고 거부한다. 둘 다 스킴(`mongodb://`)의 글자가 이어져 있을 때만 알아본다. 복사하다 폭 없는 공백 같은 숨은 문자가 끼면 비밀번호까지 화면에 찍힌다.
- JavaScript의 `\s`는 BOM(U+FEFF)도 공백으로 본다. 그래서 `mongodb://ops:my<BOM>pw`처럼 `@` 없이 잘린 문자열은 BOM 앞에서 가리기가 끝나 뒤가 남고, 오류 줄의 BOM은 코드 표기가 아니라 공백으로 나온다.
- 안건 문항은 U+202E(글자 방향 뒤집기)나 U+009B 같은 문자를 담을 수 있는데 `ops:vote`의 미리 보기, `show`, `tally`가 그대로 찍는다. 운영자가 보는 문항과 저장된 문항이 다르게 보일 수 있다.
- 집 명단의 메모리 표는 빈 명단을 지우지 않고 빈 배열로 남긴다. 테스트 이름은 "빈 명단이면 지운다"이다. 동작 차이는 없다.
- `moveGates.family.test.ts`의 결혼 게이트 묶음은 옛 용어("결혼 번호")를 쓰고, 일부가 `moveGates.house.test.ts`와 겹친다.

### 1.2 Purpose

운영 명령이 비밀번호를 찍지 않고 저장된 글자를 있는 그대로 알리며, 한 명령을 고쳐도 다른 명령이 엮이지 않는다.

### 1.3 Coupling Rationale

가리기와 거부는 옮기는 함수(`parseCharacterName`)와 그 함수가 부르는 `containsConnectionScheme`에 걸쳐 있다. 따로 고치면 같은 줄을 두 번 고친다. 집 쪽 정리 두 건은 #465의 나머지이고 한 커밋씩이다.

## 2. Goals

- **G1**: 운영 명령이 함께 쓰는 함수와 상수가 중립 모듈 하나에 있고, `house*`와 `voteAgenda*`가 `family*`를 가져오지 않는다.
- **G2**: 스킴 글자 사이에 숨은 문자가 끼어도 오류 줄에서 가리고, 이름 인자에서 거부한다.
- **G3**: BOM이 가리는 범위를 끊지 않고, 오류 줄에서 `\ufeff`로 보인다.
- **G4**: `ops:vote`가 찍는 문항의 숨은 문자가 `\uXXXX`로 보인다.
- **G5**: 빈 초대 명단은 메모리 표에서 지워지고, 게이트 테스트에 옛 용어와 겹치는 사례가 없다.

## 3. Architecture

### 3.1 중립 모듈 `ops/opsCommand.ts` (G1)

아래를 동작을 바꾸지 않고 옮긴다.

| 지금 있는 곳 | 옮기는 것 |
|---|---|
| `familyArgs.ts` | `CONFIRM_FLAG`, `Rejection`, `reject`, `rejectConnectionString`, `parseCharacterName` |
| `familyCli.ts` | `EXIT_OK`, `EXIT_REJECTED`, `printLines`, `preview`, `selectCommand`, `reportRejection`, `requireCharacterId` |

- 모듈은 `opsOutput.ts`와 저장소 타입만 가져온다. `family*`, `house*`, `vote*`를 가져오지 않는다.
- `selectCommand`의 제약은 패거리의 `Command` 대신 `operands`와 `writes`만 적은 작은 타입이다.
- `ops:vote`는 자기 `EXIT_OK`, `EXIT_REJECTED`, `CONFIRM_FLAG`, `printLines` 대신 이 모듈의 것을 쓴다. 인자 해석은 명령 모양이 달라 그대로 둔다.
- `ops:names`는 바꾸지 않는다. 공용으로 쓸 것이 종료 코드 0 하나뿐이다.
- 옛 자리에서 다시 내보내지 않는다. 쓰는 곳이 모두 이 저장소 안에 있다.
- 새 파일은 순환 의존을 만들지 않아야 하고 `deps:check`가 확인한다.

### 3.2 숨은 문자가 낀 스킴 (G2)

스킴을 찾을 때만 숨은 문자를 무시한다. 숨은 문자의 뜻은 `escapeHiddenChars`가 드러내는 문자와 같고 판정 함수 하나를 함께 쓴다.

- 원문에서 숨은 문자를 뺀 글을 만들고, 남은 글자마다 원문의 자리를 기억한다. 뺀 글에서 스킴을 찾고 시작과 끝을 원문의 자리로 되돌린다.
- 조각 나누기, 범위, `@` 규칙, 공백 규칙은 원문에 지금처럼 적용한다. 숨은 문자가 없는 글의 결과는 BOM 말고는 지금과 같다.
- `containsConnectionScheme`도 같은 찾기를 쓴다. `ops:family`의 이름과 두목 자리, `ops:house`의 이름 자리가 함께 고쳐진다. 거부 문구는 그대로이고 넣은 값을 찍지 않는다.
- 줄바꿈과 탭도 숨은 문자(제어 문자)라서 스킴 글자 사이에 끼면 함께 무시한다.

### 3.3 BOM (G3)

가리기와 공백 줄이기에서 BOM을 공백으로 보지 않는다. 다른 공백류는 지금과 같다.

- 가리는 범위의 끝을 정할 때 BOM은 이어진 글자다. `mongodb://ops:my<BOM>pw`는 통째로 가려진다.
- 스킴 바로 뒤가 BOM이면 안내 문구로 보지 않고 가린다.
- 공백 줄이기를 지난 BOM은 `escapeHiddenChars`가 `\ufeff`로 바꾼다.

### 3.4 안건 문항 (G4)

`voteAgendaCli.ts`의 `questionLine`이 문항에 `escapeHiddenChars`를 씌운다. 미리 보기, `show`, `tally`가 모두 이 함수를 쓴다.

- 탭은 그대로 찍는다. 안건 파일이 허용하는 문자이고 선택지를 맞추는 데 쓴다. `escapeHiddenChars`는 탭도 바꾸므로 `questionLine`이 탭을 기준으로 나눠 씌운다. 스킴을 찾을 때의 숨은 문자에는 탭이 그대로 들어간다(§3.2).
- 역슬래시는 늘리지 않는다. 글자 그대로의 `\u202e`와 구분되지 않지만, 문항을 원래 모양으로 읽는 쪽이 낫다.
- 저장하는 문항과 게임 화면으로 보내는 문항은 바꾸지 않는다.

### 3.5 개인 집 정리 (G5)

- `houseDirectory.ts`의 `replaceInvites`는 빈 명단이면 그 번호의 항목을 지운다. `invitesOf`와 `isInvited`의 결과는 같다. 밖에서 볼 수 있는 차이가 없으므로 새 단언은 두지 않고 기존 테스트로 지킨다.
- `moveGates.family.test.ts`의 결혼 게이트 묶음에서 `moveGates.house.test.ts`가 이미 확인하는 사례는 지우고, 없는 사례는 용어를 "집 번호"로 고쳐 그 파일로 옮긴다. 확인하는 입력과 결과의 짝은 하나도 사라지지 않는다.

### 3.6 검증

- 옮기기: 기존 `ops:family`, `ops:house`, `ops:vote` 테스트가 단언을 바꾸지 않고 통과한다. 고칠 수 있는 것은 import뿐이다.
- 가리기: 스킴의 글자 사이마다 숨은 문자를 끼운 접속 문자열을 넣고, 비밀번호가 결과에 남지 않는다는 property 테스트. 폭 없는 공백, BOM, U+202E, 변이 선택자(U+FE0F), 서로게이트 두 개로 된 숨은 문자(U+E0001)를 고정 예로 둔다.
- 거부: 같은 값을 `ops:family create`·`boss`와 `ops:house assign`·`release`에 넣으면 1로 끝나고, 연결하지 않으며, 출력에 넣은 값이 없다.
- 문항: U+202E와 U+009B가 든 문항이 미리 보기, `show`, `tally`에서 코드 표기로 나오고 탭은 그대로다. 저장된 문항은 원문이다.

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| D1 공용 함수는 새 파일에 둔다 | `opsOutput.ts`에 합치지 않는다 | 출력 가리기와 명령 고르기는 다른 일이고, `opsOutput.ts`는 저장소를 모른다 |
| D2 숨은 문자를 무시하는 것은 스킴을 찾을 때뿐이다 | 원문의 숨은 문자를 지우고 처리하지 않는다 | 오류 줄은 숨은 문자가 있었다는 사실을 보여 줘야 한다 |
| D3 넓게 가린다 | 우연히 숨은 문자가 낀 안내 문구를 가릴 수 있다 | 문구를 조금 잃는 편이 비밀번호가 남는 것보다 낫다(기존 규칙과 같은 판단) |
| D4 줄을 바꾸는 U+2028, U+2029는 지금처럼 공백으로 줄인다 | BOM만 바꾼다 | 두 문자는 줄바꿈이고 오류는 한 줄로 찍는다. BOM은 줄도 공백도 아니다 |
| D5 `ops:names`는 공용 모듈로 옮기지 않는다 | 상수 하나를 위해 엮지 않는다 | 얻는 것이 없다 |

## 5. Non-goals

- 사람이 보기에만 비슷한 글자(전각 문자, 키릴 문자)로 쓴 스킴
- 스킴이 없는 비밀번호 조각, `pnpm`이 스스로 찍는 인자
- 저장된 이름과 문항에 든 접속 문자열 가리기
- 안건 파일이 받는 문자를 줄이는 것
- #404의 후속 후보(정보 화면 접속 시간 줄, composer 공용 타입 등)

## 6. Open Questions

없음.

## 7. Related Documents

- 이슈 #465, #404
- `docs/specs/vote-ballot.md`, `docs/specs/family-guild.md`, `docs/specs/private-house.md`
