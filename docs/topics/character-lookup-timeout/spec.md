# 캐릭터 이름 조회의 시간 제한 Spec

**Status**: Draft
**Date**: 2026-12-24
**Author**: @mario
**Issue**: #411 (partial)

> **Scope**: `CharacterRepository`의 조회 셋(`findActiveByName`, `findFingerProfileByName`, `findActiveRosterEntries`)에 요청 단위로 30초 제한을 건다. 패거리 읽기에 건 제한(PR #476)과 같은 방법이며 두 저장소가 한 곳의 값을 쓴다. 접속, 계정, 캐릭터 생성의 조회와 모든 쓰기는 다루지 않는다.

## 1. Overview

### 1.1 Background

- PR #476이 `FamilyRepository`의 읽기 여덟에 30초 제한을 걸었다. 그러나 `패거리원`과 추방은 소속 행을 읽은 뒤 캐릭터 저장소도 읽는다(`family/familyStore.ts`의 `readMembers`, `findActiveCharacter`). 이 조회에는 제한이 없다.
- 추방은 패거리 대기열 안에서 조회한다. 연결은 살아 있는데 응답이 오지 않으면 그 패거리의 뒤 명령이 끝없이 기다리고 연결 하나가 잡힌다. #411에 남은 항목이다.
- 같은 메서드를 우편, 메모, 이혼, 사용자정보, 운영 명령도 쓴다. 메서드에 제한을 걸면 이 길들도 함께 풀린다. 이혼의 조회도 대기열 안에서 돈다(`ws/handlers/marriageDivorce.ts`의 `lookupThenRetry`).

### 1.2 미리 확인한 것

조회 셋을 부르는 곳을 모두 따라갔다. 모두 쓰기보다 앞에서 읽고, 실패를 이미 저장소 오류로 다룬다.

| 부르는 곳 | 조회 | 실패하면 |
|---|---|---|
| `mail/mailService.ts`의 `composeMail`, `sendMail` | `findActiveByName` | 저장하기 전이다. 명령이 오류로 끝난다 |
| `memo/memoService.ts`의 `writeMemo` | `findActiveByName` | 저장하기 전이다 |
| `ws/handlers/marriageDivorce.ts`의 `lookupThenRetry` | `findActiveByName` | 잡아서 기록하고 상태를 바꾸지 않은 채 내부 오류를 알린다 |
| `ws/handlers/familyLeave.ts`의 `readExpelTarget` | `findActiveRosterEntries`, `findActiveByName` | `removeMember`보다 앞이다 |
| `ws/handlers/familyInfo.ts`의 `패거리원` | `findActiveRosterEntries` | 읽기만 한다 |
| `finger/fingerStore.ts` | `findFingerProfileByName` | 읽기만 한다 |
| `ops/opsCommand.ts`의 `requireCharacterId`, `ops/houseCli.ts`의 `residentLines` | `findActiveByName`, `findActiveRosterEntries` | 다른 DB 오류와 같이 오류 한 줄과 종료 코드로 끝난다 |

드라이버의 동작은 PR #476에서 확인했다. 요청마다 넘긴 `AbortSignal.timeout`은 연결을 기다릴 때와 응답을 읽을 때 모두 듣고, 끊긴 연결 하나만 버린다. 커서의 첫 명령에만 들고 다음 묶음을 받는 `getMore`에는 넘어가지 않는다.

### 1.3 Purpose

응답하지 않는 이름 조회 하나가 패거리나 이혼 대기열을 끝없이 막고 연결을 잡는 일을 없앤다.

## 2. Goals

- **G1**: 조회 셋은 저마다 30초 안에 결과를 주거나 오류로 끝나고 연결을 돌려준다.
- **G2**: 정상으로 끝나는 조회의 결과, 이름 후보 규칙, 호출자의 코드는 그대로다.
- **G3**: 제한 값과 신호를 만드는 코드는 두 저장소가 한 곳에서 쓴다.

## 3. Architecture

### 3.1 공용 모듈 (G3)

새 파일 `packages/server/src/repo/readLimit.ts`에 다음을 둔다. 지금 `familyRepository.ts`에 있는 것을 옮긴 것이다.

- `READ_TIMEOUT_MS = 30_000`. 지금의 `FAMILY_READ_TIMEOUT_MS`를 대신한다. 이름을 두 개 두지 않는다.
- `SINGLE_BATCH_SIZE = 10_000`. 지금의 `MEMBER_READ_BATCH_SIZE`를 대신한다.
- `readLimit(timeoutMs)`. 부를 때마다 새 `AbortSignal.timeout`을 담은 `{ signal }`을 돌려준다.
- `timeoutMS`를 쓰지 않는 까닭, 쓰기에 걸지 않는 까닭, `getMore`에 신호가 가지 않아 한 묶음으로 끝내야 하는 까닭을 적은 주석도 함께 옮긴다.

`FamilyRepository`의 동작은 바뀌지 않는다. `family/familyDirectory.ts`의 갱신 간격과 견주는 테스트와 그 상수의 주석은 새 이름을 쓴다.

### 3.2 캐릭터 저장소 (G1, G2)

- 생성자에 셋째 선택 인자 `readTimeoutMs`(기본값 `READ_TIMEOUT_MS`)를 더한다. 지금의 생성자 호출은 바꾸지 않는다.
- `findByNameCandidates`와 `findActiveRosterEntries`의 `find`에 신호를 넘긴다. 앞의 것은 `findActiveByName`과 `findFingerProfileByName`이 함께 쓴다.
- `findActiveRosterEntries`에는 `SINGLE_BATCH_SIZE`를 함께 넘긴다. 이름 후보는 많아야 셋이고 `name`이 유일하므로 `findByNameCandidates`에는 필요 없다.
- 나머지 메서드에는 신호를 넘기지 않는다.

### 3.3 테스트

실제 Mongo의 응답을 `failCommand`로 막아 다음을 본다. PR #476의 테스트가 쓴 방법을 따르고, 두 테스트 파일이 같은 도우미를 필요로 하면 테스트 도우미로 뽑아 함께 쓴다.

- 조회 셋이 저마다 제한 시간 뒤, 막은 시간보다 먼저 오류로 끝나고 연결을 모두 돌려준다.
- 명부가 101건보다 길어도 `getMore` 없이 읽는다.
- 기본 제한이 30초다.
- 제한을 걸지 않은 메서드(`findById`, `findByAccount`, `isNameTaken`, `listNameOverlaps`와 쓰기)는 신호를 만들지 않는다.
- 연결을 맺는 시간이 제한 시간에 들지 않게 하고 하한 비교에는 여유를 두어, 느린 CI에서 흔들리지 않게 한다.

지금 있는 `familyRepository.timeout.test.ts`의 단언은 상수 이름 말고는 바꾸지 않는다. 도우미를 뽑으면 그만큼만 옮긴다.

### 3.4 기준 문서

- `docs/specs/family-guild.md`: 읽기 제한 설명의 상수 이름을 고치고, 명부와 추방의 캐릭터 조회에도 제한이 있다고 적는다. 알려진 한계에서 이 조회를 빼고 쓰기의 한계만 남긴다.
- `docs/specs/persistence.md`: 조회 셋의 설명에 30초 제한을 적고, 제한이 없는 메서드가 남았음을 밝힌다.

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| D1 범위 | 이름과 명부 조회 셋 | 게임 명령과 운영 명령이 쓰는 읽기이고 호출자가 모두 쓰기 앞에서 부르는 것을 확인했다. 접속의 `findById`는 실패했을 때의 화면과 재시도를 함께 봐야 한다 |
| D2 값 | 30초, 패거리 읽기와 같다 | 추방 한 번이 두 저장소를 잇달아 읽는다. 값을 달리할 근거가 없다 |
| D3 공용 모듈 | 두 저장소가 함께 쓴다 | 드라이버의 두 함정(`timeoutMS`, `getMore`)을 적은 설명이 두 벌이 되면 한쪽이 낡는다 |
| D4 메서드에 건다 | 패거리에서 부를 때만 걸지 않는다 | 같은 메서드에 제한이 있는 길과 없는 길을 만들지 않는다 |

## 5. Non-goals

- 접속, 계정, 캐릭터 생성과 삭제의 조회(`findById`, `findByAccount`, `isNameTaken`, `hasLegacyName`, `listNameOverlaps`)
- 우편, 메모, 게시판, 은행 등 다른 저장소의 읽기
- 쓰기의 시간 제한
- 오류 문구의 변경

## 6. Open Questions

없음.

## 7. Related Documents

- 이슈 #411, PR #476
- `docs/specs/family-guild.md`, `docs/specs/persistence.md`
