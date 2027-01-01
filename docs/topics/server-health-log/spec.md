# 서버 상태 기록 Spec

**Status**: Draft
**Date**: 2027-01-02
**Author**: @smalljiny
**Issue**: #209 (partial)

> **Scope**: 게임 서버가 1분마다 자기 상태를 로그 한 줄로 남기게 한다. 월드 틱의 지연, 접속 수, 몬스터 원장 수, 기다리는 저장 수, 메모리를 담는다. 수집 서버, 화면, 알림은 만들지 않는다.

## 1. Overview

### 1.1 Background

- 운영 구성은 서버 한 대의 Docker다(`docs/specs/production-stack.md`). 게임 서버의 로그는 JSON이고 서비스마다 10MB 파일 다섯 개까지 남는다.
- 서버가 느려지거나 메모리가 늘어도 알 방법이 없다. `docs/deploy.md`의 「아직 없는 것」과 #209의 "최소 관측" 항목이 이것이다.
- 월드는 `WorldClock`(`packages/server/src/world/worldClock.ts`) 하나가 1초마다 돌린다. 슬롯의 예외만 로그에 남기고, 늦었는지와 얼마나 걸렸는지는 재지 않는다.
- 몬스터별 원장(`combat/creatureLedgers.ts`)은 지우는 길을 빠뜨리면 가동 시간에 따라 늘어난다. #147에서 빠진 길을 막았지만 수를 볼 곳은 없다. 그 파일의 주석이 크기를 내보이지 않는 것을 #209로 미뤘다.
- 저장 큐(`save/asyncWriteQueue.ts`)에는 기다리는 수를 읽는 getter(`pendingSize`, `awaitingAcceptanceCount`)가 있고 `SaveEngine`은 그것을 내보이지 않는다. 저장 보존 토픽(`save-survives-db-outage`)이 병합되면 DB에 닿지 못하는 동안 이 수가 늘어난다.
- 바깥 요청 가운데 게임 서버로 가는 것(`/auth/session`, `/game`)은 이미 요청 로그에 접속한 쪽의 주소와 함께 남는다(PR #598).

타이머가 늦는 모양을 Node 24에서 1초 간격 콜백으로 쟀다.

| 막힌 곳 | 다음 콜백까지의 간격 |
|---|---|
| 없음 | 약 1,000ms |
| 콜백 안에서 600ms | 약 1,000ms. 간격에는 드러나지 않는다 |
| 콜백 안에서 1,700ms | 약 1,700ms |
| 콜백 밖에서 1,500ms(콜백 500ms 뒤 시작) | 약 2,000ms |

그래서 간격과 걸린 시간을 둘 다 재야 한다.

### 1.2 Purpose

운영자가 서버의 로그만으로 게임이 제때 돌고 있는지, 몇 명이 있는지, 무엇이 쌓이는지를 볼 수 있게 한다.

## 2. Goals

1. 서버가 떠 있는 동안 1분(60틱)마다 `event`가 `server.health`인 로그 한 줄이 남고, §3.2의 값이 모두 들어 있다.
2. 그 1분 동안 틱이 1초 이상 늦었거나 틱 하나가 1초 이상 걸렸으면 그 줄이 `warn`이다. 아니면 `info`다.
3. 기록하다 난 오류가 월드 틱이나 게임을 멈추지 않는다.
4. 줄에는 수와 시간만 있고, 이름, 계정, 주소, 게임 안의 글이 없다.
5. 운영 구성에서 실제로 그 줄이 남는 것을 CI의 `deploy-smoke`가 확인한다.

## 3. Architecture

### 3.1 틱 재기

`WorldClockOptions`에 선택 항목 둘을 더한다.

- `nowMs?: () => number`: 단조 시계. 기본은 `performance.now()`다.
- `onTickMeasured?: (timing: TickTiming) => void`: 틱 하나의 슬롯을 모두 부른 뒤 한 번 부른다. `TickTiming`은 `{ lagMs: number; durationMs: number }`다.

| 값 | 셈 |
|---|---|
| `lagMs` | 앞 틱이 시작한 때부터 이 틱이 시작할 때까지의 시간에서 1,000ms를 뺀 값. 음수면 0. `start()` 뒤의 첫 틱은 0 |
| `durationMs` | 이 틱의 슬롯을 모두 부르는 데 걸린 시간 |

- `onTickMeasured`가 던지면 슬롯의 예외처럼 `logger.error`로 남기고 계속한다.
- `onTickMeasured`를 주지 않으면 지금과 똑같이 동작한다. 카운터, 슬롯의 차례, 격리는 바꾸지 않는다.
- `stop()` 뒤 다시 `start()`하면 앞 틱의 시각을 잊는다. 멈춘 시간이 지연으로 잡히지 않는다.

슬롯으로 만들지 않는다. 슬롯은 자기가 도는 틱의 걸린 시간을 잴 수 없고, `registerWorldSlots`가 정한 "싸움 상태 검사는 맨 뒤" 규칙과 부딪힌다.

### 3.2 모으고 남기기

새 파일 `packages/server/src/health/serverHealthLog.ts`의 `createServerHealthLog(deps)`가 `onTickMeasured`에 줄 함수를 돌려준다. 60번 불릴 때마다 한 줄을 남기고 최댓값을 비운다. 타이머를 따로 두지 않으므로 월드 시계가 멈추면 기록도 멈춘다.

| 필드 | 값 | 읽는 때 |
|---|---|---|
| `event` | `server.health` | - |
| `uptimeSec` | 프로세스가 뜬 뒤의 초(내림) | 남길 때 |
| `tickLagMaxMs` | 지난 60틱의 가장 큰 `lagMs`(반올림) | 모은 값 |
| `tickDurationMaxMs` | 지난 60틱의 가장 큰 `durationMs`(반올림) | 모은 값 |
| `connections` | 열린 게임 소켓의 수. 로그인 뒤 캐릭터를 고르는 사람도 든다 | 남길 때 |
| `characters` | 월드에 있는 캐릭터의 수. 끊겨서 다시 붙기를 기다리는 사람도 든다 | 남길 때 |
| `creatureLedgers` | 몬스터별 원장의 수 | 남길 때 |
| `savesWaiting` | 저장 큐에서 기다리는 저장의 수. 큐에 든 것과 자리를 기다리는 것을 더한다. 다음 주기 저장을 기다리는 변경은 들지 않는다 | 남길 때 |
| `rssMb`, `heapUsedMb` | `process.memoryUsage()`의 `rss`와 `heapUsed`(MiB, 반올림) | 남길 때 |

- 문구는 `서버 상태`다. 수준은 반올림하기 전의 `lagMs`나 `durationMs`의 최댓값이 1,000 이상이면 `warn`, 아니면 `info`다.
- 값을 읽거나 로그를 남기다 던지면 밖으로 그대로 나가고 `WorldClock`의 격리가 받는다. 그때도 모은 값은 비워져 다음 1분이 새로 시작한다.
- 60틱과 1,000ms는 상수다. 환경 변수로 두지 않는다.

`deps`는 `logger`(`info`, `warn`)와 값을 읽는 함수들이다. 전역을 직접 읽지 않아 시험이 시계와 값을 정한다.

### 3.3 값을 내보이는 곳

| 값 | 바꾸는 곳 |
|---|---|
| `connections` | 이미 있는 `app.wsConnections.size` |
| `characters` | 부팅이 가진 라이브 레지스트리의 `list().length` |
| `creatureLedgers` | `CreatureLedgers`에 조회 전용 `count()`를 더한다. 라우터는 `createLiveWorldWiring` 안에서 만들어지고 반환값의 `attackDeps.ledgers`로 이미 나온다. `ws/plugin.ts`가 그것을 읽어 `app.creatureLedgerCount()`로 내보인다. 라이브 월드 묶음이 없으면 0이다 |
| `savesWaiting` | `SaveEngine`에 조회 전용 getter `waitingCount`를 더한다. 큐의 `pendingSize`와 `awaitingAcceptanceCount`를 더한 값이다 |

`creatureLedgers.ts`의 "크기·목록 같은 메트릭은 노출하지 않는다(#209 운영 트랙)" 주석을 새 동작에 맞게 고친다.

`index.ts`는 `WorldClock`을 `buildApp`보다 먼저 만든다. 그래서 기록 함수도 다른 로거처럼 `app`을 부를 때 읽는다. 월드 시계는 `buildApp` 뒤에 시작하므로 그때는 `app`이 있다.

### 3.4 운영 구성의 확인

`deploy/smoke.sh`에 확인 하나를 더한다. 서버 컨테이너의 로그에서 `server.health` 줄을 최대 75초 기다려 찾고, `event`가 그 글자이고 §3.2의 나머지 아홉 필드가 모두 수인지를 본다. 앞선 확인이 1분 넘게 서버를 켜 두었으면 기다리지 않고 끝난다. `index.ts`의 조립은 단위 시험이 덮지 않으므로 여기서 본다.

### 3.5 문서

- `docs/deploy.md`의 「로그」: 상태 줄을 골라 보는 명령, 값을 읽는 법, 어떤 값을 이상하게 볼지. 「아직 없는 것」의 "메트릭과 경보"는 "메트릭을 모아 보는 화면과 경보"로 고친다. 정적 파일의 접근 로그는 그대로 남긴다.
- `docs/specs/runtime-foundation.md`: 틱 재기와 상태 기록. 이 기능의 기준 문서다.
- `docs/specs/production-stack.md`: 스모크의 확인과 「Constraints」의 "메트릭과 경보" 문장.

`LOG_LEVEL`이 `warn`이면 늦은 1분의 줄만 남고, 더 높으면 남지 않는다는 것을 적는다.

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| 내보내는 방법 | 로그 한 줄 | 서버 한 대에 수집 서버가 없다. 포트, 패키지, 인증이 더 필요하지 않고 지금의 로그 보관을 그대로 쓴다. Prometheus 형식의 주소는 모을 곳이 생길 때 더한다 |
| 간격 | 60틱 | 하루 1,440줄이고 한 줄이 약 0.3KB라 하루 0.5MB쯤이다. 50MB 한도 안에서 다른 기록을 밀어내지 않는다 |
| 지연과 걸린 시간을 모두 잰다 | 둘 다 | 1초보다 짧은 틱 안의 일은 간격에 드러나지 않고, 틱 밖에서 막힌 것은 걸린 시간에 드러나지 않는다(§1.1의 표) |
| 최댓값만 남긴다 | 평균과 백분위를 두지 않는다 | 한 번 크게 멈춘 것을 찾는 것이 목적이다. 평균은 그것을 가린다 |
| `warn`의 기준 | 1,000ms | 1초에 한 번 도는 게임에서 틱 하나를 통째로 놓친 크기다 |
| 간격과 기준을 환경 변수로 두지 않는다 | 상수 | 바꿀 까닭이 아직 없다 |
| 기록 실패 | `WorldClock`이 격리한다 | 슬롯의 실패와 같은 규칙이다. 기록 때문에 게임이 멈추면 안 된다 |
| 정적 파일의 접근 로그 | 만들지 않는다 | 게임 서버로 가는 요청은 이미 남는다. 정적 파일은 공개된 내용이고, 기록하면 접속한 사람의 주소만 더 쌓인다 |

## 5. Non-goals

- Prometheus, OpenTelemetry, 수집 서버, 화면, 알림
- 슬롯마다의 시간, 명령마다의 시간, DB 쿼리의 시간
- 정적 파일의 접근 로그
- 게임 안에서 상태를 보는 관리 명령
- 환경 변수의 추가
- 틱의 동작 바꾸기(늦은 틱을 따라잡기 등)

## 6. Open Questions

없음.

## 7. Related Documents

- `docs/specs/runtime-foundation.md`, `docs/specs/save-policy.md`, `docs/specs/production-stack.md`, `docs/deploy.md`
- 함께 진행 중인 토픽: `essential-admin-commands`(PR #599, `ws/plugin.ts`와 `index.ts`를 고친다), `save-survives-db-outage`(`save/`, `index.ts`, `docs/deploy.md`를 고친다). 두 토픽이 병합된 뒤의 코드에서 구현한다.
- 이슈: #209, #147
