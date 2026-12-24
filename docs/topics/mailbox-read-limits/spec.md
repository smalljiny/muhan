# 우편·메모·게시판·투표·집 읽기의 시간 제한 Spec

**Status**: Draft
**Date**: 2026-12-24
**Author**: @mario
**Issue**: #411 (partial)

> **Scope**: 다섯 저장소의 읽기에 패거리 읽기와 같은 30초 제한을 건다. 읽기 제한과 직렬 레인을 설명하는 기준 문서의 빈 곳을 함께 채운다. 서버만 바꾼다.

## 1. Overview

### 1.1 Background

- 패거리 저장소의 읽기와 캐릭터 조회 셋은 30초 안에 끝난다(`repo/readLimit.ts`). 우편, 메모, 게시판, 투표, 집 저장소의 읽기에는 제한이 없다.
- 이 명령들은 캐릭터나 집마다 하나씩 도는 직렬 레인에서 읽는다. 응답이 오지 않으면 그 레인의 다음 명령 넷이 기다리고, 그 뒤로는 가득 찼다고 거부된다. 다시 접속해도 레인이 남아 풀리지 않는다.
- 접속 때의 편지 알림과 메모 전달도 끝나지 않고 연결을 하나씩 잡는다.

### 1.2 Purpose

DB가 답하지 않는 읽기 하나가 한 사람의 명령을 끝없이 막지 않게 한다.

### 1.3 Coupling Rationale

문서 두 곳(레인 목록, 와이어 버전)은 이 변경이 고치는 기준 문서와 같은 파일이거나 같은 명령의 문서다. 코드 없이 한두 문장이라 따로 병합할 크기가 아니다.

## 2. Goals

- **G1**: 다섯 저장소의 읽기 메서드가 저마다 30초 안에 결과를 주거나 오류로 끝나고 연결을 돌려준다.
- **G2**: 쓰기에는 제한을 걸지 않는다. 읽으면서 바꾸는 호출도 쓰기다.
- **G3**: 끊긴 읽기를 호출자는 지금의 다른 저장소 오류와 같게 처리한다.
- **G4**: 기준 문서가 제한의 범위와 남은 한계, 레인 목록, 와이어 버전을 지금 코드대로 설명한다.

## 3. Architecture

### 3.1 대상

| 저장소 | 제한을 거는 읽기 | 걸지 않는 것 |
|---|---|---|
| `MailRepository` | `listForRecipient`, `hasLetters`, `latestSentAt`, `countForRecipient`, `countFromSender` | 넣기, 지우기 |
| `MemoRepository` | `listForRecipient`, `countForRecipient`, `countFromSender` | 넣기, 지우기 |
| `BoardRepository` | `listPosts`, `findPost` | `allocateNumber`, `insertPost`, `readAndCount`, `toggleDeleted` |
| `VoteRepository` | `readAgenda`, `readBallot`, `listBallots`, `countBallots`와 내부 읽기 둘(`readLastRevision`, `keepRevision`의 조회) | 나머지 쓰기 |
| `HouseRepository` | `listResidents`, `listInvites` | 배정, 회수, 명단 저장 |

- 제한 값, 신호, 묶음 크기는 `readLimit.ts`의 것을 쓴다. 새 도구를 만들지 않는다.
- 생성자의 마지막 선택 인자로 제한 값을 바꿀 수 있다(`FamilyRepository`와 같다). 만드는 쪽은 넘기지 않는다.
- 101건을 넘을 수 있는 `listBallots`, `listResidents`(상한 없음), `listInvites`(많아야 127건)는 묶음 크기를 `SINGLE_BATCH_SIZE`로 정한다. 나머지 목록 읽기는 많아야 100건이라 드라이버의 첫 묶음(101건)에 다 들어온다.
- 운영 명령도 같은 저장소를 쓰므로 같은 제한을 받는다.

### 3.2 끊긴 뒤

- 드라이버의 시간 초과 오류를 그대로 던진다. 명령은 지금 DB 오류에 답하는 문구로 답하고 레인은 다음 작업으로 간다. 새 문구를 만들지 않는다.
- 접속 때의 편지 알림과 메모 전달은 지금의 실패 경로를 탄다. 메모는 지우기 전에 실패하므로 다음 접속에 다시 전한다.
- 집의 표는 첫 읽기가 실패하면 지금처럼 부팅이 실패하고, 주기 읽기의 실패는 앞의 표를 둔다. 5분 대기 한도(`PENDING_READ_LIMIT_MS`)는 그대로 둔다.

### 3.3 테스트

`familyRepository.timeout.test.ts`의 방식(실제 mongod의 응답을 막는 `blockedReplies.testutil.ts`)을 따른다. 다섯 저장소를 한 파일에서 보아 mongod를 한 번만 띄운다.

- 읽기마다 제한 뒤 시간 초과로 끝나고 연결을 돌려준다.
- 묶음 크기를 정한 셋은 101건이 넘어도 다음 묶음을 부르지 않는다.
- 쓰기는 제한보다 오래 걸려도 끝나고 신호를 만들지 않는다. `readAndCount`, `toggleDeleted`, `allocateNumber`도 본다. 안에서 먼저 읽는 `replaceAgenda`와 `removeAgenda`는 읽기의 신호를 만들므로, 쓰기 명령이 늦어도 끊기지 않는 것만 본다.
- 제한 값을 넘기지 않으면 30초다.
- 우편 명령 하나로, 읽기가 끊기면 DB 오류의 답이 가고 같은 캐릭터의 다음 명령이 도는 것을 본다.

### 3.4 기준 문서

| 문서 | 고칠 것 |
|---|---|
| `persistence.md` | 제한이 있는 저장소와 없는 읽기. 10,000건을 넘으면 다음 묶음에는 제한이 없다는 한계 |
| `family-guild.md` | 같은 10,000건 한계. 제한 코드를 쓰는 저장소가 둘이라는 설명 |
| `mail.md` | 접속 때의 조회에 제한이 없다는 한계와 결정 |
| `runtime-foundation.md` | 종료가 기다리는 레인에 개인 집 초대 레인을 더한다 |
| `bulletin-boards.md` | 와이어 버전을 지금 값처럼 적은 문장. 값은 `transport-protocol.md`가 정한다고 가리킨다 |

구현할 때 다섯 저장소의 다른 기준 문서에서도 읽기에 제한이 없다고 적은 곳을 찾아 고친다.

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| D1 값 | 30초 | 이미 쓰는 값이다. 달리할 근거가 없다 |
| D2 쓰기 | 걸지 않는다 | 끊긴 쓰기는 반영됐는지 알 수 없다. 편지가 두 번 가거나 조회수가 두 번 오를 수 있다 |
| D3 접속의 읽기 | 이번에 하지 않는다 | 실패했을 때의 화면과 재시도를 함께 정해야 한다(#411) |
| D4 은행과 물건 | 이번에 하지 않는다 | 읽기가 접속과 계좌 만들기의 쓰기에 섞여 있어 D3과 함께 정한다 |

## 5. Non-goals

- 접속, 계정, 캐릭터 생성의 조회(`findById`, `findByAccount`, `isNameTaken`)
- 은행, 물건, 방 상태 저장소
- 쓰기의 시간 제한
- 프로토콜과 클라이언트

## 6. Open Questions

없음.

## 7. Related Documents

- 이슈 #411, #386
- `docs/specs/persistence.md`, `docs/specs/family-guild.md`
