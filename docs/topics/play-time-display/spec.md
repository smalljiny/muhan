# 접속시간과 나이 표시 Spec

**Status**: Draft
**Date**: 2026-12-24
**Author**: @mario
**Issue**: #478

> **Scope**: 본인의 `정보`에 누적 접속 시간 줄을, `사용자검색`에 나이 열을 원본대로 그린다. 두 결과 이벤트에 필수 값을 하나씩 더하므로 프로토콜 번호를 올린다. 누적하고 저장하는 규칙은 바꾸지 않는다.

## 1. Overview

### 1.1 Background

- 접속해 있던 시간은 `Character.playedSeconds`(초, 선택 필드)에 쌓이고 나이는 `ageFromPlayedSeconds`가 `18 + floor(초 / 86400)`으로 구한다(PR #400, `docs/specs/play-time-age.md`).
- 투표는 21세, 결혼은 25세부터 할 수 있다. 그런데 플레이어가 제 나이를 확인할 길이 없다. 원본은 `정보`의 접속시간 줄과 `사용자검색`의 나이 열로 보여 주었다.
- 두 화면을 옮길 때는 값의 출처가 없어 뺐고(`docs/specs/info-commands.md`의 W4, H-D5), 지금은 출처가 있다.

### 1.2 원본

`정보`(`command4.c:266-276`)는 직업과 성향 줄 바로 다음 줄에 찍고, 뒤에 빈 줄 하나를 둔다. `INTERVAL`은 누적 초다.

```c
print(fd, "접속시간 : ");
if(INTERVAL > 86400L)
        print(fd, "%d일 ", INTERVAL/86400L);
if(INTERVAL > 3600L)
        print(fd, "%d시간 ", (INTERVAL % 86400L)/3600L);
print(fd, "%d분\n\n", (INTERVAL % 3600L)/60L);
```

`사용자검색`(`command5.c:527-536`)은 칭호와 종족 사이에 나이 열을 둔다.

```c
"%-18s  %-4s [레벨] %-4s %-20s  %-4s  %-10s\n", "사용자", "성별", "직업", "칭호", "나이", "종족"
"%-18s  %-4s [ %02d ] %-4.4s %-20s  %-4d  "  …, 18 + interval/86400L
"%-10s", race_str[…]
```

### 1.3 Purpose

플레이어가 투표와 결혼의 조건인 나이와 접속 시간을 원본과 같은 자리에서 볼 수 있게 한다.

### 1.4 Coupling Rationale

두 표시는 같은 필드에서 나오고 둘 다 결과 이벤트의 모양을 바꾼다. 나누면 프로토콜 번호를 두 번 올리고 서버와 클라이언트를 두 번 함께 배포해야 하므로 한 PR로 묶는다.

## 2. Goals

- **G1**: `정보`가 원본 자리에 원본 형식의 접속시간 줄을 그린다.
- **G2**: `사용자검색`이 원본 자리에 나이 열을 그린다. 나이는 투표와 결혼이 판정에 쓰는 값과 같은 함수로 구한다.
- **G3**: `playedSeconds`가 없는 캐릭터는 0분과 18세로 보인다. 저장하는 값과 두 명령의 거부 판정은 그대로다.

## 3. Architecture

### 3.1 와이어 (shared)

| 이벤트 | 더하는 필수 키 | 값 |
|---|---|---|
| `info:result{action:'info'}` | `playedSeconds` | 0 이상 `PLAYED_SECONDS_MAX` 이하 정수. 본인에게만 간다 |
| `info:result{action:'whois'}` | `age` | `AGE_BASE_YEARS`(18) 이상 정수 |

- 두 상수는 `progression/playTime.ts`의 것을 쓴다. 이 파일은 다른 모듈을 import하지 않으므로 브라우저가 쓰는 `shared/protocol`에서 가져와도 된다.
- 남의 접속 시간은 보내지 않는다. `사용자검색`에는 원본이 보이던 나이만 싣는다.
- strict 스키마에 필수 키가 생겨 옛 버전과 서로 읽지 못한다. `PROTOCOL_VERSION`을 84에서 85로 올린다. 병합 직전에 develop이 앞서 있으면 develop의 값 + 1로 다시 매긴다.

### 3.2 서버

- `ws/handlers/infoSheetCommand.ts`의 `buildInfoSheetResult`가 `character.playedSeconds ?? 0`을 싣는다.
- `ws/handlers/infoWhoCommand.ts`의 `runWhois`가 찾은 캐릭터의 `ageFromPlayedSeconds(character.playedSeconds)`를 싣는다.
- 읽기 전에 누적을 정산하지 않는다. 라이브 값은 최대 20초 늦고 원본도 그렇다. 상태를 바꾸지 않는 명령이라는 성질도 그대로다.

### 3.3 클라이언트

- `components/describeStatusSheet.ts`: 직업 줄과 능력치 줄 사이의 빈 줄 앞에 접속시간 줄을 넣는다. 다른 줄은 그대로다. 문구는 §1.2의 식을 그대로 옮긴 순수 함수가 만든다.

| 누적 초 | 줄 |
|---|---|
| 0, 59 | `접속시간 : 0분` |
| 3599 | `접속시간 : 59분` |
| 3600 | `접속시간 : 0분` |
| 3601 | `접속시간 : 1시간 0분` |
| 86400 | `접속시간 : 0시간 0분` |
| 86401 | `접속시간 : 1일 0시간 0분` |
| 97925 | `접속시간 : 1일 3시간 12분` |

- `components/describeWhoEvent.ts`: 머리줄과 행의 칭호와 종족 사이에 `%-4s`와 `%-4d` 칸을 넣고 두 칸을 띄운다. 구분선 76칸은 원본과 같아 그대로다. 네 자리를 넘는 나이는 원본처럼 자르지 않는다.
- 두 파일 머리의 "나이 열은 뺀다", "접속시간 줄은 그리지 않는다" 주석을 지금 동작에 맞게 고친다.

### 3.4 테스트

- shared: 두 키의 경계와 필수임을 본다. 키가 없으면 거부한다.
- 서버: `playedSeconds`가 있을 때와 없을 때, 나이가 바뀌는 86399초와 86400초를 본다. 명령이 라이브 캐릭터를 바꾸지 않는다.
- 클라이언트: §3.3의 표 전부와 줄의 자리, `사용자검색`의 머리줄과 행을 리터럴로 고정한다.
- 라이브 월드와 명령 라우터를 지나는 기존 통합 테스트 `infoSheetLiveWorld`와 `infoWhoLiveWorld`의 기대 이벤트에 새 키를 더한다.
- 지금 있는 테스트의 기대값은 새 키, 새 줄, 새 열, 프로토콜 번호만큼만 바꾼다.

### 3.5 기준 문서

- `docs/specs/info-commands.md`: 와이어 요약, 두 문구 형식, 원본과의 차이 표의 접속시간 행, 결정 W4와 H-D5
- `docs/specs/play-time-age.md`: "나이를 읽는 곳"의 두 행을 후속에서 완료로
- `docs/specs/transport-protocol.md`의 현재 번호와 `docs/specs/protocol-history.md`의 84 → 85 항목

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| D1 싣는 값 | `정보`는 초, `사용자검색`은 나이 | 문구는 클라이언트가 만드는 지금 규칙을 따른다. 남에게는 원본이 보이던 것보다 자세한 값을 주지 않는다 |
| D2 정각의 문구 | 원본의 `>` 비교를 그대로 옮긴다 | 꼭 3600초면 "0분"으로 보이지만 누적이 다음 주기로 넘어가면 바로 풀린다. 원본 형식을 따르는 규칙을 이 줄에서만 바꿀 이유가 없다 |
| D3 필수 키 | 선택 키로 두지 않는다 | 서버가 늘 값을 안다. 없을 수 있는 키로 두면 클라이언트에 빈 갈래가 생긴다 |
| D4 나이의 출처 | 서버가 `ageFromPlayedSeconds`로 구한다 | 투표와 결혼의 판정과 화면의 나이가 어긋나지 않는다 |

## 5. Non-goals

- 접속 시간을 쌓고 저장하는 규칙, 투표와 결혼의 나이 조건
- `누구` 목록과 `건강`, 봐, `사용자정보`에 나이나 접속 시간을 더하는 일(원본에도 없다)
- 상태 패널 등 새 화면 요소

## 6. Open Questions

없음.

## 7. Related Documents

- 이슈 #478, 상위 #206
- `docs/specs/play-time-age.md`, `docs/specs/info-commands.md`, `docs/specs/protocol-history.md`
- 원본 `legacy/muhan/src/command4.c:234-311`, `command5.c:503-540`
