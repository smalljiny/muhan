# Implementation Plan: server-health-log

## Overview

게임 서버가 60틱(약 1분)마다 자기 상태를 로그 한 줄로 남기게 한다. `WorldClock`이 틱마다 지연과 걸린 시간을 재고, 새 모듈 `health/serverHealthLog.ts`가 최댓값을 모아 접속 수, 캐릭터 수, 몬스터 원장 수, 기다리는 저장 수, 메모리와 함께 남긴다. 운영 구성에서 실제로 그 줄이 남는지는 `deploy/smoke.sh`가 확인한다.

Story는 다섯이다. 재기(1), 값 내보이기(2), 모아 남기기와 조립(3), 운영 구성의 확인(4), 문서(5) 순서다. 3은 1과 2가 필요하고, 4는 3이, 5는 3과 4가 필요하다. 1과 2는 서로 기대지 않는다.

## Spec Reference

> Based on: `docs/topics/server-health-log/spec.md`

## 시작 조건

`essential-admin-commands`(PR #599)와 `save-survives-db-outage`가 **모두 develop에 병합된 뒤** 그 develop에서 토픽 브랜치를 만든다. 두 토픽이 `ws/plugin.ts`, `save/`, `index.ts`, `docs/deploy.md`, `docs/specs/production-stack.md`, `docs/specs/runtime-foundation.md`, `docs/specs/save-policy.md`를 고친다. 시작하기 전에 다음을 본다.

- `ls packages/server/src/save/saveEngine.outage.test.ts packages/server/src/admin/adminStore.ts`가 두 파일을 모두 찍는다.
- `git status --short`에 이 토픽과 관계없는 변경이 없다.

이 계획은 줄 번호를 적지 않는다. 고칠 곳은 이름과 문장으로 찾는다.

## 공통 규칙

- 명령은 모두 저장소 루트에서 돌린다. 처음 한 번 `pnpm build`를 돌려 `shared`의 `dist`를 만든다.
- 시험을 먼저 쓰고, 구현하기 전에 돌려 **적은 까닭으로 실패하는 것**을 본다. 고치기 전에도 통과하는 시험은 아래에 「회귀 방지」라고 적었다.
- Vitest는 적은 파일 가운데 없는 것이 있어도 나머지만 돌리고 통과할 수 있다. 완료 기준의 `Test Files  N passed (N)`에서 N까지 맞아야 한다.
- 「전체 검사」는 다음 다섯이 모두 exit 0인 것이다: `pnpm type-check`, `pnpm lint`, `pnpm deps:check`, `pnpm knip`, `pnpm --filter server test`.
- 쓰는 곳이 없는 것을 `export`하지 않는다. 시험이 가져다 쓰는 것은 쓰는 곳으로 친다.
- 환경 변수, 새 패키지, 프로토콜, 클라이언트, `compose.prod.yml`은 고치지 않는다. 틱의 차례와 격리도 바꾸지 않는다.

## Story List

### [x] Story 1: 월드 틱의 지연과 걸린 시간을 잰다

- **Type**: tdd
- **Goal**: `WorldClock`이 틱마다 지연과 걸린 시간을 재어 선택 콜백으로 넘긴다.
- **Tasks**:
  - [x] T1.1 — 틱 재기의 실패하는 시험을 쓴다
    - 파일: `packages/server/src/world/worldClock.test.ts`에 `describe('틱 재기')`를 더한다.
    - `FakeClock`은 시각을 갖지 않는다. 시험이 `let now = 0`을 두고 `nowMs: () => now`를 넘긴 뒤, `now`를 옮기고 `clock.tick()`을 부른다. 틱 안에서 걸린 시간은 슬롯의 `run`이 `now`를 늘려 흉내 낸다.
    - 받은 값은 `const timings: TickTiming[] = []`에 모아 배열 전체를 견준다(`TickTiming`을 가져다 쓴다).

    | 경우 | 입력 | 기대 |
    |---|---|---|
    | 첫 틱 | `start()` 뒤 5,000ms가 지나 첫 틱 | `lagMs` 0 |
    | 틱 안에서 오래 걸림 | 1,000에 첫 틱, 2,000에 시작한 틱의 슬롯이 1,700ms, 다음 틱은 3,700에 시작 | `{0, 0}`, `{0, 1700}`, `{700, 0}` |
    | 1초보다 짧은 틱 안의 일 | 1,000에 첫 틱, 2,000에 시작한 틱의 슬롯이 600ms, 다음 틱은 3,000에 시작 | `{0, 0}`, `{0, 600}`, `{0, 0}` |
    | 틱 밖에서 막힘 | 1,000에 첫 틱, 다음 틱은 3,000에 시작 | 둘째가 `{1000, 0}` |
    | 간격이 1초보다 짧음 | 1,000, 1,990에 시작 | 둘째의 `lagMs`가 0 |
    | 멈췄다 다시 시작 | 틱, `stop()`, 60,000ms 뒤 `start()`, 틱 | 다시 시작한 첫 틱의 `lagMs`가 0 |
    | 도는 중에 `start()`를 또 부름 | 1,000에 틱, `start()`, 3,000에 틱 | 둘째의 `lagMs`가 1,000(앞 틱을 잊지 않는다) |
    | 차례와 횟수 | 슬롯 둘 | 두 슬롯이 모두 불린 뒤 콜백이 한 번 |
    | 슬롯이 던짐 | 첫 슬롯이 던지고 둘째 슬롯이 300ms | 콜백이 한 번이고 `durationMs`가 300 |
    | 콜백이 던짐 | 첫 틱의 콜백만 던짐 | `logger.error`가 그 오류를 `err`로 담아 한 번. 다음 틱의 슬롯과 콜백이 모두 불린다 |
    | `nowMs`를 주지 않음 | 콜백만 줌 | 두 값이 0 이상의 유한한 수 |
    | 콜백을 주지 않음(회귀 방지) | `nowMs`만 줌 | 슬롯이 전과 같이 불리고 `nowMs`는 불리지 않는다 |
  - [x] T1.2 — WorldClock에 nowMs와 onTickMeasured를 더한다
    - 파일: `packages/server/src/world/worldClock.ts`
    - `export interface TickTiming { readonly lagMs: number; readonly durationMs: number }`를 더하고, `WorldClockOptions`에 선택 항목 `nowMs`(기본 `() => performance.now()`)와 `onTickMeasured`를 더한다.
    - 앞 틱이 시작한 때를 담는 칸(없으면 `null`)을 둔다. **슬롯을 부르기 전에** 이번 틱의 시각으로 바꾼다. 슬롯이 `stop()`과 `start()`를 부르면 `start()`가 비운 값이 남아야 하기 때문이다.
    - 이 칸은 `start()`에서 "이미 돌고 있으면 그만둔다"는 검사 **뒤에** 비운다.
    - `durationMs`는 콜백을 부르기 전에 잰다. 콜백은 `try/catch`로 감싸고, 던지면 `logger.error({ err }, '월드 틱 재기 콜백 실행 실패')`를 남긴다.
    - `onTickMeasured`가 없으면 시계를 읽지 않는다.
    - 슬롯을 도는 부분은 메서드로 떼어 내되 카운터, 스냅샷 순회, modulo 게이트, 오류 문구를 그대로 둔다.
  - [x] T1.3 — 파일 머리의 시각 설명을 새 동작에 맞춘다
    - "실제 시각은 부팅 때 한 번만 읽고 매 tick에는 읽지 않는다"는 카운터의 이야기로 남기고, 재기용 단조 시계는 콜백이 있을 때 틱마다 읽으며 카운터에는 쓰지 않는다고 적는다.
    - 재기를 슬롯으로 만들지 않은 까닭(슬롯은 자기가 도는 틱의 걸린 시간을 잴 수 없다)을 한 문장으로 적는다.
- **Completion Criteria**:
  - [x] 구현 전에 돌린 `pnpm --filter server exec vitest run src/world/worldClock.test.ts`에서 회귀 방지를 뺀 새 시험이 모두 실패한다.
  - [x] 구현 뒤 같은 명령이 exit 0이고 `Test Files  1 passed (1)`을 찍는다.
  - [x] 전부터 있던 `worldClock.test.ts`의 시험을 고치지 않았다: `git diff develop -- packages/server/src/world/worldClock.test.ts`에 지운 줄은 import 줄뿐이다.
  - [x] 전체 검사가 통과한다.
- **Done**: c5ec6192b4f250394c8a1991c86fe961a195fa52
- **Commit**: `feat(server): 월드 틱의 지연과 걸린 시간을 잰다`
  ```
  틱 사이의 간격만 재면 1초보다 짧은 틱 안의 일이 드러나지 않고,
  걸린 시간만 재면 틱 밖에서 막힌 것이 드러나지 않아 둘 다 잰다.
  콜백을 주지 않으면 전과 똑같이 동작한다.
  ```

### [x] Story 2: 몬스터 원장과 기다리는 저장의 수를 내보인다

- **Type**: tdd
- **Goal**: 상태 기록이 읽을 원장 수와 기다리는 저장 수를 조회 전용으로 내보인다.
- **Tasks**:
  - [x] T2.1 — 손으로 흉내 낸 대역이 깨지지 않는지 찾는다
    - `grep -rnE 'as( unknown as)? (SaveEngine|CreatureLedgers|FastifyInstance)\b|ledgers(: | = )\{' packages/server/src --include='*.ts'`
    - 계획을 쓸 때 본 것은 `ledgers: { for: … }` 꼴뿐이고, 받는 쪽이 `Pick<CreatureLedgers, 'for'>`라 `count()`를 더해도 깨지지 않는다. 병합 뒤에 새로 생긴 대역이 있으면 이 Story에서 `count`를 더한다. 놓친 것은 `pnpm type-check`가 잡는다.
  - [x] T2.2 — 세 값의 실패하는 시험을 쓴다
    - `packages/server/src/combat/creatureLedgers.test.ts`: `count()`가 처음에 0, `for('a')`와 `for('b')` 뒤에 2, 같은 id를 다시 불러도 2, `discard('a')` 뒤에 1, 마지막 공격자를 `forget`한 뒤에 0이다. `has`와 `count`를 불러도 수가 늘지 않는다.
    - `packages/server/src/save/saveEngine.outage.test.ts`: `capacity`가 1인 지금의 준비를 쓴다. `c1`, `c2`, `c3`을 마킹한 직후 `waitingCount`가 0이다(다음 주기를 기다리는 변경은 세지 않는다). `clock.tick()`과 `barrier()` 뒤에 3이다. 큐에 든 수나 자리를 기다리는 수 하나만으로는 3이 되지 않는다. `charUpdate.mockResolvedValue(undefined)`로 DB를 살리고 `timers.advance(1_000)`과 `barrier()` 뒤에 0이다.
    - `packages/server/src/ws/pluginLiveWorld.test.ts`: 묶음 없이 만든 `buildApp()`에서 `app.creatureLedgerCount()`가 0이다.
    - `packages/server/src/ws/attackLiveWorld.e2e.test.ts`: 살아남는 몬스터를 때리는 시험에 "때리기 전 0, `combat:attacked`를 받은 뒤 1"을, 처치하는 시험에 "죽은 몬스터가 빠진 `world:room`을 받은 뒤 0"을 더한다. 원장은 플러그인이 조립한 묶음 안에 있어, 같은 원장을 읽는지는 실제 공격으로만 볼 수 있다.
  - [x] T2.3 — CreatureLedgers에 count()를 더한다
    - 파일: `packages/server/src/combat/creatureLedgers.ts`. 안의 `Map`의 `size`를 돌려준다.
    - `has`의 주석에서 "크기·목록 같은 메트릭은 노출하지 않는다(#209 운영 트랙)"를 지운다. `count`의 주석에 조회 전용이며 상태 기록이 읽는다는 것과, 이 수가 늘기만 하면 원장을 지우는 길이 빠진 것일 수 있다는 것을 적는다. 몬스터의 목록은 여전히 내보이지 않는다.
  - [x] T2.4 — SaveEngine에 waitingCount getter를 더한다
    - 파일: `packages/server/src/save/saveEngine.ts`. `queue.pendingSize + queue.awaitingAcceptanceCount`를 돌려준다.
    - 주석에 세지 않는 것 둘을 적는다: 다음 주기 저장을 기다리는 변경, 지금 쓰고 있는 하나(in-flight).
    - 파일 머리의 "SaveEngine seam(…)만 노출한다" 목록에 `waitingCount`를 더한다.
    - `packages/server/src/save/asyncWriteQueue.ts`의 `pendingSize`와 `awaitingAcceptanceCount` 주석에 있는 "(테스트·검사용)"을 `SaveEngine.waitingCount`도 쓴다는 말로 고친다. 동작은 고치지 않는다.
  - [x] T2.5 — plugin.ts가 creatureLedgerCount를 내보인다
    - 파일: `packages/server/src/ws/plugin.ts`. `declare module 'fastify'`의 `FastifyInstance`에 `creatureLedgerCount(): number`를 더하고, `app.decorate('wsConnections', …)` 가까이에서 `app.decorate('creatureLedgerCount', () => wiring?.attackDeps.ledgers.count() ?? 0)`을 부른다.
    - 부를 때마다 읽는다. 조립할 때의 수를 담아 두지 않는다.
- **Completion Criteria**:
  - [x] 구현 전에 돌린 `pnpm --filter server exec vitest run src/combat/creatureLedgers.test.ts src/save/saveEngine.outage.test.ts src/ws/pluginLiveWorld.test.ts src/ws/attackLiveWorld.e2e.test.ts`에서 네 파일이 모두 새 단언 때문에 실패한다.
  - [x] 구현 뒤 같은 명령이 exit 0이고 `Test Files  4 passed (4)`를 찍는다.
  - [x] `grep -n '메트릭은' packages/server/src/combat/creatureLedgers.ts`가 exit 1이고 아무것도 찍지 않는다.
  - [x] 전체 검사가 통과한다.
- **Done**: 42ea1017fc95718398c8ece5db9c53ebdf3045c9
- **Commit**: `feat(server): 몬스터 원장과 기다리는 저장의 수를 내보인다`
  ```
  서버 상태를 로그에 남기려고 조회 전용으로 연다. 기다리는 저장은
  큐에 든 것과 자리를 기다리는 것을 더한 수다. 지금 쓰는 하나와
  다음 주기를 기다리는 변경은 세지 않는다.
  ```

### [x] Story 3: 1분마다 서버 상태를 로그 한 줄로 남긴다

- **Type**: tdd
- **Goal**: 60틱마다 스펙 §3.2의 열 필드를 담은 로그 한 줄을 남기고, 부팅이 그것을 월드 시계에 잇는다.
- **Tasks**:
  - [x] T3.1 — 모으고 남기는 규칙의 실패하는 시험을 쓴다
    - 새 파일: `packages/server/src/health/serverHealthLog.test.ts`. `deps`를 만드는 도우미를 두고 경우마다 필요한 값만 바꾼다.
    - **필드**: 60번째에 남긴 줄의 첫 인자를 아래와 `toStrictEqual`로 견준다. 이름이 틀리거나 필드가 더 있어도 실패해야 한다. 둘째 인자는 `'서버 상태'`다.

      ```ts
      {
        event: 'server.health',
        uptimeSec: 61,         // 61.9를 준다(내림)
        tickLagMaxMs: 12,      // 12.4(반올림)
        tickDurationMaxMs: 35, // 34.5(반올림)
        connections: 3,
        characters: 2,
        creatureLedgers: 7,
        savesWaiting: 4,
        rssMb: 151,            // 150.5 * 1024 * 1024
        heapUsedMb: 80,        // 80.4 * 1024 * 1024
      }
      ```
    - **간격**: 59번까지 아무것도 남기지 않는다. 60번째에 한 줄, 120번째에 둘째 줄이다. 값을 읽는 함수는 줄마다 한 번만 불리고, 남길 때의 값이 담긴다.
    - **최댓값**: 가장 큰 값이 창의 처음, 가운데, 끝 어디에 있어도 담긴다. `lagMs`와 `durationMs`의 최댓값이 서로 다른 틱에서 나와도 된다. 둘째 창에는 첫째 창의 값이 남지 않는다.
    - **수준**: `it.each`로 `lagMs`와 `durationMs` 각각에 본다.

      | 최댓값 | 수준 | 남는 값 |
      |---|---|---|
      | 999.4 | `info` | 999 |
      | 999.6 | `info` | 1000 |
      | 1,000 | `warn` | 1000 |
      | 1,700 | `warn` | 1700 |
    - **던질 때**: 값을 읽는 함수가 던지는 경우, `info`가 던지는 경우, `warn`이 던지는 경우마다 60번째 호출이 그 오류를 그대로 던진다. 이어서 59번은 아무것도 남기지 않고 60번째에 한 줄이 남으며, 그 줄에 앞 창의 최댓값이 없다.
    - **월드 시계와 함께**: `FakeClock`을 준 `WorldClock`에 잇고 첫 줄을 남길 때 값 읽기가 던지게 한다. `worldClock`의 `logger.error`가 한 번 불리고, 매초 도는 슬롯은 120번 모두 불리며, 120번째 틱에 한 줄이 남는다.
  - [x] T3.2 — createServerHealthLog를 만든다
    - 새 파일: `packages/server/src/health/serverHealthLog.ts`. `createServerHealthLog(deps): (timing: TickTiming) => void`만 `export`한다.
    - `deps`: `logger`(`info`, `warn`), `uptimeSec`, `connections`, `characters`, `creatureLedgers`, `savesWaiting`(모두 `() => number`), `memoryUsage`(`() => { rss: number; heapUsed: number }`). 이 모듈은 `process`나 `performance`를 직접 읽지 않는다.
    - 60과 1,000은 이름 붙인 상수다.
    - 60번째에는 모은 최댓값을 지역 변수로 옮기고 **먼저 비운 뒤** 값을 읽고 남긴다. 그래야 읽기나 로그가 던져도 다음 창이 새로 시작한다. 여기서 오류를 잡지 않는다.
    - 수준은 반올림하기 전의 최댓값으로 정한다.
  - [x] T3.3 — index.ts가 상태 기록을 월드 시계에 잇는다
    - 파일: `packages/server/src/index.ts`. `new WorldClock({ … })`에 `onTickMeasured: createServerHealthLog({ … })`를 더한다.

      | 항목 | 값 |
      |---|---|
      | `logger` | `app.log.info`와 `app.log.warn`에 위임하는 화살표 함수 |
      | `uptimeSec` | `() => process.uptime()` |
      | `connections` | `() => app.wsConnections.size` |
      | `characters` | `() => liveRegistry.list().length` |
      | `creatureLedgers` | `() => app.creatureLedgerCount()` |
      | `savesWaiting` | `() => saveEngine.waitingCount` |
      | `memoryUsage` | `() => process.memoryUsage()` |
    - `WorldClock`이 `buildApp`보다 먼저 만들어지므로 모두 부를 때 읽는 함수다. 기존 로거 위임의 주석에 상태 기록도 같다는 것을 한 구절로 더한다. 슬롯 등록, 시작, 종료의 차례는 그대로 둔다.
- **Completion Criteria**:
  - [x] 구현 전에 돌린 `pnpm --filter server exec vitest run src/health/serverHealthLog.test.ts`가 실패한다. 모듈이 없어 실패하는 것만으로 끝내지 않고, 아무것도 하지 않는 함수를 둔 상태에서 단언으로 실패하는 것도 본다.
  - [x] 구현 뒤 같은 명령이 exit 0이고 `Test Files  1 passed (1)`을 찍는다.
  - [x] 최댓값을 비우는 줄을 로그를 남긴 뒤로 잠시 옮기면 「던질 때」의 시험이 실패한다. 확인하고 되돌린다.
  - [x] `grep -nE 'process\.|performance\.' packages/server/src/health/serverHealthLog.ts`가 exit 1이고 아무것도 찍지 않는다.
  - [x] `grep -c 'onTickMeasured: createServerHealthLog(' packages/server/src/index.ts`가 1을 찍는다.
  - [x] `pnpm build`가 exit 0이고 전체 검사가 통과한다.
- **Done**: dfa9da9dd1434a0448de24ba911359c062e59067
- **Commit**: `feat(server): 1분마다 서버 상태를 로그 한 줄로 남긴다`
  ```
  틱의 지연과 걸린 시간의 최댓값, 접속 수, 캐릭터 수, 몬스터 원장 수,
  기다리는 저장 수, 메모리를 담는다. 틱이 1초 이상 늦거나 걸렸으면
  경고로 남긴다. 기록하다 난 오류는 월드 시계가 받아 게임은 계속 돈다.
  ```

### [x] Story 4: 운영 구성 검사가 상태 줄을 확인한다

- **Type**: infra
- **Goal**: 실제 이미지와 compose로 띄운 서버가 상태 줄을 남기고 값이 모두 수인지 `deploy/smoke.sh`가 본다.
- **Tasks**:
  - [x] T4.1 — smoke.sh에 check_health_log를 더하고 부를 곳을 정한다
    - 파일: `deploy/smoke.sh`. 맨 아래 차례에서 `check_sockets` 바로 뒤, `check_server_stop` 바로 앞에서 부른다.
    - 이 자리의 까닭을 함수 위 주석에 적는다. 서버는 여기까지 한 번만 떴고 소켓 확인의 15초가 이미 지나 덜 기다린다. 맨 끝에 두면 `check_persistence`가 컨테이너를 새로 만든 뒤라 거의 1분을 다시 기다린다.
    - 이 자리에서는 로그에 기동 한 번의 기록만 있다. 마지막으로 뜬 때를 가려내는 `--since`나 시각 견주기를 두지 않는다.
  - [x] T4.2 — 서비스 이름 앞머리를 떼고 한 줄 JSON을 읽는다
    - `dc logs --no-color --no-log-prefix server >"$WORK/server.log"`로 받는다. `--no-log-prefix`가 `server-1  | `를 떼어 pino의 한 줄 JSON만 남긴다. `--timestamps`는 시각이 앞에 붙으므로 쓰지 않는다.
    - 로그를 `node`에 바로 잇지 않고 파일로 받는다. 읽는 쪽이 먼저 끝나면 `pipefail` 때문에 검사가 까닭 없이 실패할 수 있다.
    - 읽는 코드는 `FIND_UNWANTED`처럼 작은따옴표 변수에 두고 `node -e "$변수" "$WORK/server.log"`로 돌린다. 줄마다 `JSON.parse`하고 JSON이 아닌 줄은 건너뛴다. `event`가 정확히 `server.health`인 첫 줄에서 아홉 필드(`uptimeSec`, `tickLagMaxMs`, `tickDurationMaxMs`, `connections`, `characters`, `creatureLedgers`, `savesWaiting`, `rssMb`, `heapUsedMb`)의 `typeof`가 `number`인지 본다.
    - 찍는 것은 셋이다: 줄이 없으면 빈 값, 모두 수이면 `ok`, 아니면 수가 아닌 필드의 이름.
    - `SECONDS`로 75초 기한을 두고 2초마다 다시 본다. 빈 값이면 계속 기다리고, 값이 나오면 `expect_equal '서버 상태 줄의 값이 모두 수다' ok "$result"`로 판정한다. 기한이 지나면 `fail '서버가 상태를 로그에 남긴다' '75초 안에 남기지 않았다'`로 끝낸다.
    - 수준(`info`, `warn`)과 값의 크기는 보지 않는다. CI가 느리면 `warn`이 될 수 있다.
    - bash 3.2에서 도는 문법만 쓴다. `fail`을 `$( … )` 안에서 부르지 않는다.
  - [x] T4.3 — 검사가 실패할 수 있는지 두 가지로 확인한다
    - `serverHealthLog.ts`의 `event` 값을 잠시 다른 글자로 바꾸고 돌리면 75초 뒤 `not ok - 서버가 상태를 로그에 남긴다`로 끝난다.
    - 읽는 코드의 필드 이름 하나를 잠시 없는 이름으로 바꾸고 돌리면 그 이름을 적은 `not ok`로 끝난다.
    - 둘 다 되돌린 뒤 `git diff --name-only -- packages deploy`가 `deploy/smoke.sh`만 찍는지 본다.
- **Completion Criteria**:
  - [x] `bash -n deploy/smoke.sh`가 exit 0이다.
  - [x] T4.3의 두 실행이 적은 문구로 실패하고 exit 1이다.
  - [x] `bash deploy/smoke.sh`가 exit 0이고 `ok - 서버 상태 줄의 값이 모두 수다`와 `모두 통과했다.`를 찍는다. 늘어난 시간을 재어 Story 보고에 적는다(기다림은 길어도 75초쯤이다).
  - [x] 끝난 뒤 `docker ps -a --filter 'name=muhan-smoke-' -q`가 아무것도 찍지 않는다.
  - [x] `git diff --quiet develop -- compose.prod.yml deploy/compose.smoke.yml .github`가 exit 0이다.
  - [x] Docker를 쓸 수 없어 로컬에서 돌리지 못했으면 그렇게 보고하고, PR의 `deploy-smoke` job이 통과한 것을 대신 확인한다.
- **Done**: 8a912e15935d20a11157a1b1f71cc6965fcde77c
- **Commit**: `test(build): 운영 구성 검사가 서버 상태 줄을 확인한다`
  ```
  부팅의 조립은 단위 시험이 덮지 않는다. 실제 이미지로 띄운 서버의
  로그에서 상태 줄을 75초까지 기다려 찾고 값이 모두 수인지 본다.
  ```

### [ ] Story 5: 상태 기록을 기준 문서와 배포 안내에 적는다

- **Type**: config
- **Goal**: 운영자가 상태 줄을 골라 읽을 수 있고, 기준 문서가 새 동작과 맞는다.
- **Tasks**:
  - [ ] T5.1 — runtime-foundation.md에 틱 재기와 상태 기록을 적는다
    - 머리의 요약과 「개요」의 1Hz 중앙 월드 틱 항목에 재기와 상태 기록을 한 구절씩 더한다.
    - `WorldClock` 절의 `WorldClockOptions` 코드에 `nowMs`, `onTickMeasured`를, 그 위에 `TickTiming`을 더한다. 아래 목록에 두 값의 셈, 첫 틱과 다시 시작한 뒤의 0, 콜백의 격리, 콜백이 없으면 시계를 읽지 않는 것을 적는다.
    - 「틱 기준」의 "매 tick에는 읽지 않는다"는 카운터의 이야기임을 밝힌다. 재기는 단조 시계를 따로 읽고 카운터를 바꾸지 않는다.
    - 「서버 상태 기록」 절을 더한다: `health/serverHealthLog.ts`, 60틱, 필드 열 개의 표, 수준의 기준(반올림하기 전의 값), 던질 때의 동작, 월드 시계가 멈추면 기록도 멈추는 것, `LOG_LEVEL`이 `warn`이면 늦은 1분의 줄만 남고 더 높으면 남지 않는 것. `savesWaiting`이 세지 않는 것 둘(다음 주기를 기다리는 변경, 지금 쓰는 하나)도 적는다.
    - 「연결」 절에 `onTickMeasured`의 조립과, 이 조립은 `deploy/smoke.sh`가 확인한다는 것을 적는다. 시험할 수 있는 모듈의 목록에 `serverHealthLog.ts`를 더한다.
  - [ ] T5.2 — deploy.md의 「로그」에 상태 줄을 읽는 법을 적는다
    - 골라 보는 명령 둘. 앞은 모두, 뒤는 늦은 1분만이다(pino의 `warn`은 40이다).

      ```bash
      docker compose -f compose.prod.yml logs --no-log-prefix server | grep '"event":"server.health"'
      docker compose -f compose.prod.yml logs --no-log-prefix server | grep '"event":"server.health"' | grep '"level":40'
      ```
    - 필드의 뜻과 이상하게 볼 때를 표로 적는다.

      | 볼 것 | 뜻 |
      |---|---|
      | 새 줄이 2분 넘게 생기지 않는다 | 월드가 멈췄거나 서버가 막혔다. 뜬 뒤 첫 줄은 1분쯤 지나 나온다 |
      | `tickDurationMaxMs`가 1000 이상 | 틱 안의 일이 오래 걸렸다 |
      | `tickLagMaxMs`만 1000 이상 | 틱 밖에서 막혔다 |
      | `savesWaiting`이 몇 분째 0이 아니다 | 저장이 밀린다. DB에 닿는지 본다. 지금 쓰는 하나는 세지 않으므로 0이라고 DB가 멀쩡하다는 뜻은 아니다 |
      | `creatureLedgers`가 사람 수와 상관없이 며칠째 늘기만 한다 | 지우지 않는 원장이 쌓일 수 있다 |
      | `rssMb`, `heapUsedMb`가 며칠째 늘기만 한다 | 메모리가 샐 수 있다 |
    - `connections`와 `characters`가 다를 수 있는 까닭(캐릭터를 고르는 사람, 끊겨서 다시 붙기를 기다리는 사람)과 `LOG_LEVEL`의 영향을 적는다.
    - 「아직 없는 것」의 "메트릭과 경보"를 "메트릭을 모아 보는 화면과 경보"로 고친다. 접근 로그 항목은 그대로 둔다.
  - [ ] T5.3 — production-stack.md의 검사 목록과 제약을 고친다
    - 「검사」의 목록에 서버 상태 줄의 확인을 더한다.
    - 「Constraints」의 "메트릭과 경보"를 "메트릭을 모아 보는 화면과 경보"로 고친다. 같은 문장의 나머지는 그대로 둔다.
  - [ ] T5.4 — 내보인 조회를 적은 세 문서를 맞춘다
    - `docs/specs/combat.md`의 모듈 표에서 `creatureLedgers.ts` 행에 `count`(조회 전용, 상태 기록이 읽는다)를 더한다.
    - `docs/specs/save-policy.md`의 모듈 표에서 `save/saveEngine.ts` 행의 확장 지점 목록에 `waitingCount`를 더하고, 세는 것과 세지 않는 것을 한 문장으로 적는다.
    - `README.md`의 문서 표에서 `runtime-foundation.md` 행에 서버 상태 기록을 더한다.
  - [ ] T5.5 — 틱과 1초 주기를 설명하는 다른 문서를 다시 찾는다
    - `grep -rnE '월드 틱|1Hz|WorldClock|메트릭' docs/specs docs/deploy.md README.md --include='*.md'`
    - 계획을 쓸 때 위의 것 말고는 바뀌는 문장을 찾지 못했다. `architecture.md`, `movement-rooms.md`, `creature-spawn.md`, `live-world-foundation.md`는 카운터와 슬롯의 이야기라 그대로다. 두 토픽이 더한 문장을 새로 본다.
- **Completion Criteria**:
  - [ ] `grep -nE '^- 메트릭과 경보$' docs/deploy.md`가 exit 1이고 아무것도 찍지 않는다(고치기 전에는 한 줄을 찍는다).
  - [ ] `grep -n '접근 로그, 메트릭과 경보' docs/specs/production-stack.md`가 exit 1이고 아무것도 찍지 않는다(고치기 전에는 한 줄을 찍는다).
  - [ ] `grep -l '메트릭을 모아 보는 화면과 경보' docs/deploy.md docs/specs/production-stack.md`가 두 파일을 모두 찍는다.
  - [ ] `for field in uptimeSec tickLagMaxMs tickDurationMaxMs connections characters creatureLedgers savesWaiting rssMb heapUsedMb; do grep -qw "$field" docs/specs/runtime-foundation.md || echo "$field"; done`가 아무것도 찍지 않는다.
  - [ ] `grep -l 'server\.health' docs/deploy.md docs/specs/runtime-foundation.md`가 두 파일을 모두 찍는다.
  - [ ] `grep -n 'waitingCount' docs/specs/save-policy.md`가 한 줄 이상을 찍고, `grep 'creatureLedgers.ts' docs/specs/combat.md | grep -c 'count'`가 1 이상을 찍는다.
  - [ ] deploy.md의 `grep '"event":"server.health"'`를 로컬에서 띄운 서버의 로그에 돌려 상태 줄이 골라지는 것을 본다.
  - [ ] `git diff --name-only`가 찍는 파일이 `docs/`와 `README.md`뿐이다.
- **Commit**: `docs(specs): 서버 상태 기록과 읽는 법을 적는다`
  ```
  틱을 재는 규칙과 상태 줄의 필드를 런타임 기반 문서에 두고, 배포
  안내에는 줄을 골라 보는 명령과 이상하게 볼 값을 적는다.
  ```

## 스펙 목표와 Story

| 스펙의 목표 | Story |
|---|---|
| 1. 60틱마다 한 줄, 모든 필드 | 1, 2, 3 |
| 2. 1초 이상이면 `warn` | 1, 3 |
| 3. 기록의 오류가 게임을 멈추지 않는다 | 1(격리), 3(함께 돌리는 시험) |
| 4. 수와 시간만 담는다 | 3(`toStrictEqual`로 필드를 고정) |
| 5. CI가 운영 구성에서 확인한다 | 4 |

## Risks and Mitigations

- **두 토픽의 병합으로 이름이나 문장이 달라진다**: 시작 조건을 확인하고, 계획의 이름이 없으면 grep으로 옮겨 간 곳을 찾는다. `AsyncWriteQueue`의 두 getter나 `attackDeps.ledgers`가 없어졌으면 멈추고 알린다.
- **`index.ts`의 조립 실수는 단위 시험이 잡지 못한다**: Story 4가 실제 서버에서 본다. 다만 스모크는 값이 수인지만 보므로, 두 수를 바꿔 이은 실수는 Story 3의 리뷰에서 표와 견준다.
- **스모크가 길어진다**: 소켓 확인 뒤에 두어 기다림을 줄인다. CI의 그 단계는 상한이 20분이라 고치지 않는다.
- **늦은 서버에서 `warn`이 남아 스모크가 흔들린다**: 수준과 값의 크기를 보지 않는다.
