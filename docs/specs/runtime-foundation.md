# 런타임 기반 (월드 틱·타이머 확장 지점(seam)·shutdown 정리)

> 무한 월드 상태 엔진(E4)의 기반이 되는 순수 런타임 인프라다. 1Hz 중앙 월드 틱, 타이머 주입 seam 단일화(`util/clock.ts`), graceful shutdown 때의 세션 일괄 종료로 이루어진다. 월드 틱이 늦었는지를 재어 1분마다 서버 상태를 로그 한 줄로 남긴다. 이동·방 채널(#69)과 스폰·몬스터 AI(#68)는 이 기반에 register로 등록된다.

## 개요

E3(전송·세션 계층)는 WS 핸드셰이크, 세션 FSM, 재연결 레지스트리를 확립했다. 그다음으로 게임플레이의 기반이 되는 계층은 월드 상태 엔진(E4)이다. E4의 첫 작업은 게임 로직이 아니라 **런타임 타이밍 구조**다. 아래 세 축이 함께 런타임 타이밍 인프라를 이룬다.

- **1Hz 중앙 월드 틱** (`world/worldClock.ts`)
  - 원본 무한의 `update_game` 1Hz 게이트와 `update_*` modulo 서브시스템 구조를 재현한다(ADR D1).
  - 서버 곳곳에 개별 `setInterval`을 흩어 두지 않는다. 단일 `WorldClock`이 1초 케이던스로 단조 tick 카운터를 올리고, 등록된 슬롯을 각자의 `intervalSec`로 modulo 게이트해 호출한다.
  - 틱마다 지연과 걸린 시간을 재고, `health/serverHealthLog.ts`가 60틱마다 [서버 상태](#서버-상태-기록-healthserverhealthlogts)를 로그로 남긴다(#209).
- **타이머 seam 단일화** (`util/clock.ts`)
  - `SchedulerClock`/`IntervalHandle`/`defaultClock`을 단일 출처로 떼어 낸다(#50).
  - `save/saveScheduler`, `ws/heartbeat`, `world/worldClock`이 같은 주입 관용구와 테스트 FakeClock을 공유한다.
- **graceful shutdown 세션 일괄 종료** (`ws/shutdownConvergence.ts` + `index.ts` 연결)
  - 서버가 종료를 주도하면 월드 틱을 멈추고, live 세션 바인딩 전체를 즉시 `resolveDisconnect`로 일괄 종료한다(#56).
  - 그래서 `app.close()` 뒤에 registry 엔트리나 referenced 타이머가 남지 않는다.
  - 2초 안에 닫히지 않는 연결은 끊는다(`closeWithDeadline.ts`, #411).
  - 소켓을 닫은 뒤 직렬 레인에 남은 명령이 끝나기를 최대 5초 기다리고 저장한다(`shutdownSequence.ts`·`ws/commandLanes.ts`, #411).

세 축은 서로 의존한다. 월드 틱은 `util/clock.ts`를 clock으로 쓰고, shutdown 정리는 월드 틱을 정지 대상에 포함한다. `util/clock.ts` 통일은 월드 틱이라는 실제 소비자가 생기는 이 시점에야 의미가 있다. #50이 E4까지 미뤄진(defer) 이유가 이것이다. 또 월드 틱은 event loop를 붙잡는 referenced 타이머를 추가하므로, shutdown 정리를 함께 머지해야 hang을 막을 수 있다.

이 계층은 **순수 프레임워크**다(YAGNI). 실제 슬롯(게임시간 진행, 몬스터 큐, 출구 타이머)은 붙이지 않고, 소비자 등록 seam만 확정한다. 실제 소비는 후속 토픽(#69/#68)이 `register`로 연결한다.

## 구조 / 스키마

### `util/clock.ts` — 타이머 주입 seam 단일 출처

```ts
export type IntervalHandle = ReturnType<typeof setInterval>
export interface SchedulerClock {
  setInterval(callback: () => void, ms: number): IntervalHandle
  clearInterval(handle: IntervalHandle): void
}
export const defaultClock: SchedulerClock  // 전역 setInterval/clearInterval에 위임
```

`setInterval`/`clearInterval`의 최소 계약만 노출한다. 주기 콜백을 거는 컴포넌트(saveScheduler, heartbeat, WorldClock)는 전역 타이머를 직접 부르지 않고 이 seam을 거쳐 호출한다. 그 덕분에 (a) 테스트에서 FakeClock을 주입해 tick을 손으로 실행할 수 있고, (b) 스케줄러가 clock 구현을 바꾸거나 공유할 수 있다. 전역 싱글턴 대신 의존성을 생성자로 주입해 인스턴스끼리 격리한다. `defaultClock`은 전역 타이머에 그대로 위임하는, 상태 없는 기본값이다.

각 소비자의 seam 형태:

| 소비자 | 주입 필드 | 미주입 기본값 |
|--------|-----------|---------------|
| `save/saveScheduler` | `clock?: SchedulerClock` | `defaultClock` |
| `ws/heartbeat` | `clock?: SchedulerClock` | `defaultClock` |
| `world/worldClock` | `clock?: SchedulerClock` (`WorldClockOptions`) | `defaultClock` |

`saveScheduler`는 `SchedulerClock`과 `IntervalHandle`을 `util/clock.ts`에서 import해 다시 export한다(하위 호환). `heartbeat`는 예전의 2-함수 seam(`setIntervalFn`/`clearIntervalFn`)을 `clock` 필드 하나로 바꿨다. 소켓 생존 ping/pong 정책은 그대로이고, 타이머 주입 인터페이스만 통일했다.

### `WorldClock` — 1Hz 중앙 월드 틱

```ts
export interface WorldTickSlot {
  readonly name: string
  readonly intervalSec: number       // modulo 간격(초). 1 = 매 틱
  run(tickSec: number): void         // 슬롯 콜백. throw는 격리
}
export interface WorldTickLogger {
  error(ctx: Record<string, unknown>, msg: string): void
}
export interface TickTiming {
  readonly lagMs: number             // 앞 틱과의 간격에서 1초를 뺀 값(음수면 0)
  readonly durationMs: number        // 이 틱의 슬롯을 모두 부르는 데 걸린 시간
}
export interface WorldClockOptions {
  readonly clock?: SchedulerClock    // 기본 defaultClock
  readonly logger?: WorldTickLogger  // 슬롯과 재기 콜백의 실패 logger(기본 no-op)
  readonly initialTick?: number      // 카운터 시작값(초, 기본 0). 첫 tick = initialTick + 1
  readonly nowMs?: () => number      // 재기용 단조 시계(기본 performance.now)
  readonly onTickMeasured?: (timing: TickTiming) => void  // 틱마다 슬롯을 모두 부른 뒤 한 번
}
export function bootTickFromEpochMs(epochMs: number): number  // epoch ms → epoch 초(내림)
class WorldClock {
  constructor(options?: WorldClockOptions)
  get running(): boolean
  register(slot: WorldTickSlot): () => void  // 해제 함수 반환
  start(): void   // 1Hz interval arm(중복 arm 방지)
  stop(): void    // interval clear(정지 상태 호출 no-op)
}
```

- **케이던스**: 1초(`1000ms`)짜리 `setInterval` 1개를 쓴다. `onTick`은 단조 tick 카운터를 pre-increment(`++tickCounter`)한다. 카운터는 `initialTick`(0 이상 정수, 기본 0)에서 시작하므로 첫 tick은 `initialTick + 1`이다. 정수가 아니거나 음수인 `initialTick`은 생성자가 `RangeError`로 거부한다.
- **틱 기준**: 운영 부트(`index.ts`)는 `initialTick: bootTickFromEpochMs(Date.now())`를 넘겨 카운터를 epoch 초로 시드한다(`bootTickFromEpochMs(epochMs) = floor(epochMs / 1000)`, 순수 함수). 재시작한 프로세스의 틱이 이전 프로세스의 틱 이상이 되므로, 저장된 `until`과 같은 기준이 재시작을 건너 이어진다. 카운터는 실제 시각을 부팅 때 한 번만 읽고 매 tick에는 읽지 않는다. 틱 재기는 단조 시계를 따로 읽으며 카운터를 바꾸지 않는다. 이후 카운터는 1초마다 1씩 단조 증가한다. 매 tick에 시각을 읽으면 이벤트 루프가 늦어질 때 초가 건너뛰어 `tickSec % intervalSec === 0` 슬롯이 실행되지 않을 수 있기 때문이다. `setInterval`은 늦을 수만 있으므로 카운터는 실제 시각 이하로 남는다. 테스트는 `initialTick`을 생략해 0부터 결정적으로 돈다.
- **슬롯 첫 실행 위상**: 주기 슬롯은 `tickSec % intervalSec === 0`인 틱에 실행되므로 첫 실행이 부팅 뒤 `intervalSec`초가 아니라 epoch 배수 시각이다. 주기가 1초보다 긴 등록 슬롯은 `gameTime`(150초)과 `randomSpawn`(20초)이며, 주기는 그대로이고 첫 실행 위상만 달라진다.
- **슬롯 컬렉션**: `Set<WorldTickSlot>`. `register`는 slot을 추가하고, 그 slot만 제거하는 해제 함수를 반환한다. 해제 함수는 여러 번 호출해도 안전하다.
- **틱 재기**: `onTickMeasured`를 주면 틱마다 `{ lagMs, durationMs }`를 넘긴다. 콜백이 없으면 시계를 읽지 않는다.
  - `lagMs`는 앞 틱이 시작한 때부터 이 틱이 시작할 때까지의 시간에서 1,000ms를 뺀 값이고, 음수면 0이다. `start()` 뒤의 첫 틱은 0이라 멈춰 있던 시간이 지연으로 잡히지 않는다.
  - `durationMs`는 슬롯을 모두 부르는 데 걸린 시간이다. 1초보다 짧은 틱 안의 일은 지연에 드러나지 않고, 틱 밖에서 막힌 것은 걸린 시간에 드러나지 않아 둘 다 잰다.
  - 콜백이 던지면 슬롯의 실패처럼 logger로 기록하고 다음 틱을 계속한다.
  - 슬롯은 자기가 도는 틱의 걸린 시간을 잴 수 없어 재기를 슬롯으로 만들지 않았다.
- **logger seam**: 슬롯과 재기 콜백의 실패는 주입받은 `WorldTickLogger.error`로 기록한다. `console`은 쓰지 않는다(`save/logger.ts` 관례를 따름). 기본값은 no-op logger다.

### 서버 상태 기록 (`health/serverHealthLog.ts`)

`createServerHealthLog(deps)`가 `onTickMeasured`에 줄 함수를 돌려준다. 60번 불릴 때마다(약 1분) `서버 상태`라는 문구로 로그 한 줄을 남긴다. 줄에는 수와 시간만 있고 이름, 계정, 주소는 없다.

| 필드 | 값 |
|---|---|
| `event` | `server.health` |
| `uptimeSec` | 프로세스가 뜬 뒤의 초(내림) |
| `tickLagMaxMs` | 지난 60틱의 가장 큰 `lagMs`(반올림) |
| `tickDurationMaxMs` | 지난 60틱의 가장 큰 `durationMs`(반올림) |
| `connections` | 열린 게임 소켓의 수. 로그인 뒤 캐릭터를 고르는 사람도 든다 |
| `characters` | 월드에 있는 캐릭터의 수. 끊겨서 다시 붙기를 기다리는 사람도 든다 |
| `creatureLedgers` | 몬스터별 데미지 원장의 수([`combat.md`](./combat.md)) |
| `savesWaiting` | 저장 큐에 든 저장과 큐의 자리를 기다리는 저장의 수. 다음 주기를 기다리는 변경과 지금 쓰는 하나는 세지 않는다([`save-policy.md`](./save-policy.md)) |
| `rssMb`, `heapUsedMb` | `process.memoryUsage()`의 `rss`와 `heapUsed`(MiB, 반올림) |

- **수준**: 반올림하기 전의 `lagMs`나 `durationMs`의 최댓값이 1,000 이상이면 `warn`, 아니면 `info`다. `LOG_LEVEL`이 `warn`이면 늦은 1분의 줄만 남고, 더 높으면 남지 않는다.
- **읽는 때**: 최댓값 둘은 틱마다 모으고, 나머지는 줄을 남길 때 한 번 읽는다.
- **던질 때**: 값을 읽거나 로그를 남기다 난 오류는 그대로 나가 `WorldClock`이 받는다. 모은 값을 먼저 비우므로 다음 1분은 새로 시작한다.
- **멈출 때**: 타이머를 따로 두지 않는다. 월드 시계가 멈추면 기록도 멈춘다.

줄을 골라 보는 법과 이상하게 볼 값은 [`deploy.md`](../deploy.md#서버-상태)에 있다.

### `ShutdownConverger` — shutdown 세션 일괄 종료 헬퍼

```ts
export interface ShutdownConverger {
  isShuttingDown(): boolean
  markShuttingDown(): void
  converge(): void
}
export interface ShutdownConvergerDeps {
  readonly registry: Pick<SessionRegistry, 'listBindings'>
  readonly resolveDisconnect: TerminateCallback
  readonly logConvergeFailure?: (binding: SessionBinding, err: unknown) => void
}
export function createShutdownConverger(deps: ShutdownConvergerDeps): ShutdownConverger
```

서버 주도 종료 플래그를 들고, 등록된 모든 세션 바인딩을 한꺼번에 종결하는 순수 단위다. 상태(boolean 플래그)는 클로저 안에 감춘다(`createSessionRegistry` 관례를 따름). 일괄 종료에는 `registry.listBindings` 스냅샷과 주입받은 `resolveDisconnect`만 쓴다. 소켓, 타이머, 신호 같은 전역에 기대지 않으므로 연결 코드 밖에서 단위 테스트할 수 있다. `ws/plugin.ts`가 `registerWebsocket` 1회 안에서 이것을 조립해 `app.wsShutdown`으로 노출한다.

## 동작

### 1Hz modulo 게이트 + 슬롯 격리

`onTick`은 매초 `tickSec = ++tickCounter`로 카운터를 올린다(시작값은 `initialTick`). 그리고 슬롯 컬렉션의 스냅샷(`[...slots]`)을 돌며 `tickSec % slot.intervalSec === 0`인 슬롯만 `run(tickSec)`한다. 스냅샷을 순회하므로 슬롯이 자기 콜백 안에서 해제해도 안전하다. 각 `run`은 try/catch로 감싸서, throw가 나면 logger에 기록하고 다음 슬롯을 계속 호출한다. 서버가 오래 떠 있어야 하므로, 서브시스템 하나의 오류가 전체 틱이나 다른 슬롯을 죽이면 안 된다. `start`는 이미 arm돼 있으면 다시 arm하지 않는다. `stop`은 정지 상태에서 불러도 아무 일도 하지 않는다(no-op).

### shutdown 정리 순서 (`shutdownSequence.ts` `runShutdownSequence`)

SIGTERM/SIGINT를 받으면 `index.ts`의 `gracefulShutdown`이 각 단계를 넘겨 아래 순서로 실행한다. 캐시된 Promise를 쓰므로 idempotent하다. 신호가 중복으로 와도 같은 Promise를 반환한다. 신호 처리, 로그, `process.exit`는 `index.ts`에 있다.

1. **`app.wsShutdown.markShuttingDown()`** — 서버 주도 종료 플래그를 set한다.
   - 이후 들어오는 소켓 close는 `ws/gameSocket.ts` close 핸들러의 `isShuttingDown` 가드에 걸려 `markLinkDead`(grace)를 건너뛴다.
   - 이렇게 해서 서버 종료가 클라이언트 주도 drop으로 잘못 판정되고 referenced grace 타이머가 걸리는 일을 막는다.
2. **`worldClock.stop()`** — 월드 틱을 멈춘다. 새 게임 이벤트가 들어오지 않게 하고 referenced interval을 해제한다. 이어서 패거리 표 갱신과 소속 점검을 멈춘다. 진행 중이던 점검도 더는 거울을 바꾸지 않는다([`family-guild.md`](family-guild.md)).
3. **`app.wsShutdown.converge()`** (1차) — `listBindings` 스냅샷의 모든 바인딩을 `resolveDisconnect(binding, 'shutdown')`로 일괄 종결한다.
   - `SessionLifecyclePort.onSessionEnd`가 바인딩마다 정확히 1회 호출된다. 프로덕션 어댑터는 캐릭터를 마킹한 뒤 라이브 엔트리와 방 점유를 해제한다([`session-lifecycle.md`](./session-lifecycle.md)). 실제 쓰기는 7의 flush가 한다.
   - grace/idle 타이머도 clear한다.
4. **`await closeWithDeadline(app, …)`** — `app.close()`를 부르고, 2초(`APP_CLOSE_TIMEOUT_MS`)가 지나도 끝나지 않으면 남은 연결을 끊는다.
   - `@fastify/websocket` preClose가 남은 소켓을 닫는다. 1의 플래그 덕분에 link-dead 상태를 거치지 않고 닫힌다. 강제로 끊긴 소켓도 같다.
   - 제한 전에 닫히는 연결은 건드리지 않는다. 닫기가 먼저 끝나면 2초를 기다리지 않는다.
   - 끊는 대상은 세 부류다. 웹소켓(`websocketServer.clients`)은 `terminate()`, 업그레이드 소켓은 `destroy()`, HTTP 연결은 `server.closeAllConnections()`로 끊는다. 아무것도 보내지 않은 연결과 요청을 보내다 만 연결은 HTTP 연결에 든다.
   - 세션 쿠키 인증을 기다리는 업그레이드 소켓은 HTTP 서버의 연결 목록에서 이미 빠졌고 웹소켓 목록에는 아직 없다. 그래서 `trackUpgradeSockets`가 listen 전부터 업그레이드 소켓을 따로 담는다.
   - 끊었으면 경고를 한 번 남긴다. `websockets`는 제한 시간이 됐을 때 남아 있던 웹소켓 수다. HTTP 연결이나 인증을 기다리는 소켓만 끊었으면 0이다.
   - 끊다 난 오류는 로그로 남기고 나머지를 계속 끊는다. `app.close()`의 오류는 그대로 전달한다.
5. **`app.wsShutdown.converge()`** (2차) — late 바인딩을 한 번 더 일괄 종료한다.
   - late 바인딩은 `app.close()`를 기다리는 동안 큐에 있던 프레임이 `enterWorld`로 등록한 것으로, 1차 스냅샷 이후에 들어온 몫이다.
   - 이 소켓의 close는 shutdown 플래그 가드 때문에 close 핸들러를 건너뛰므로 스스로 정리되지 못한다.
   - `app.close()`가 끝난 시점에는 소켓이 모두 닫혔고 새 등록도 불가능하다. 그래서 이때의 2차 일괄 종료가 레지스트리를 확실하게 비운다.
6. **`await app.commandLanes.waitUntilIdle()`** — 직렬 레인에서 돌거나 기다리는 명령이 모두 끝나기를 기다린다.
   - 은행·우편·메모·게시판·투표·사용자정보·관리 명령·패거리(사람·번호)·이혼 조회·개인 집 초대 레인이 대상이다. `collectCommandLanes`가 조립된 명령 묶음에서 모은다. 새 명령의 레인이 목록에서 빠지면 `ws/commandLanes.test.ts`가 실패한다.
   - 한 레인의 작업이 다른 레인에 작업을 넣을 수 있으므로, 모든 레인이 함께 빈 것을 볼 때까지 되풀이한다.
   - 제한은 5초(`COMMAND_LANE_WAIT_MS`)다. 넘으면 남은 레인의 이름과 작업이 있는 키 수를 경고 한 번에 남기고 다음 단계로 간다.
   - 세션이 이미 종결됐으므로 남은 명령은 접속을 끊은 사람의 명령과 같은 길로 끝난다. 이미 쓰기를 시작한 명령은 그 쓰기와 되돌리기를 마친다. 쓰기 전에 라이브 캐릭터를 다시 확인하는 명령은 쓰지 않고 끝난다. 차례를 기다리던 명령은 라이브 캐릭터가 없어 아무것도 쓰지 않고 끝난다.
7. **`saveEngine.shutdown()` → `conn.close()` → `process.exit(0)`** — 남은 dirty를 force-flush하고 DB 연결을 닫는다. 6에서 명령이 마킹한 변경도 여기에 실린다. 4의 2초와 6의 5초를 더해, 저장은 늦어도 7초 남짓에 시작한다. DB에 닿지 못하면 30초까지만 기다리고 남은 저장을 로그에 남기고 버린다([`save-policy.md`](./save-policy.md) §AsyncWriteQueue). 은행 작업의 fence 해제는 5초까지, 포기 시한 뒤의 쓰기 하나는 10초까지, DB 연결 닫기(`closeDbWithDeadline.ts`)는 3초까지 기다린다. 연결 닫기가 3초를 넘으면 경고를 남기고 `process.exit(0)`으로 간다. 그래서 DB가 답하지 않아도 합은 55초(2+5+5+30+10+3)라 60초 강제 종료 전에 끝난다. DB가 느려도 쓰기가 저마다 10초 안에 끝나면 계속 쓰므로, 저장이 많이 남았으면 강제 종료가 먼저 올 수 있고 그때는 잃은 목록이 남지 않는다.

1~5가 throw해도 6을 실행하고, 7의 flush와 close는 `finally`에 둔다. 그래서 converge나 `app.close`, 레인 대기가 throw해도 `saveEngine.shutdown()` force-flush는 반드시 실행된다. 오류는 호출자에게 전달되고, 앞 단계와 레인 대기가 모두 던지면 앞 단계의 오류를 고른다. 저장이 던지면 연결을 닫지 않고 저장 오류를 전달한다. `converge`는 바인딩마다 try/catch로 격리한다(`logConvergeFailure`). 바인딩 하나의 종결이 실패해도 나머지 종료 처리나 상위 flush는 멈추지 않는다. finally와 바인딩별 격리라는 이 이중 방어가 #56 유형의 결함, 곧 shutdown 연결 코드가 flush를 건너뛰는 경로가 다시 생기지 않게 막는다.

### 정리 멱등·안전

`converge`는 플래그를 검사하지 않고 언제나 스냅샷을 일괄 종료한다. 호출 순서(플래그 set 후 converge)는 `index.ts` 연결 코드가 담당한다. `listBindings`는 라이브 뷰가 아니라 복사한 스냅샷이므로, `resolveDisconnect`가 순회 도중 registry에서 바인딩을 제거해도 안전하다. `resolveDisconnect`의 identity 가드와 선-제거가 재진입과 이중 종결을 막는다. link-dead 바인딩은 graceTimer를 clear하고 포트를 1회 호출한 뒤, teardown은 no-op으로 끝나 안전하게 종결된다. 따라서 2차 `converge`를 다시 불러도 안전하다. 세션 일괄 종료 seam 계약은 [`session-lifecycle.md`](./session-lifecycle.md)를 참조한다.

### 연결 (`index.ts` `boot`)

`boot`는 `new WorldClock({ logger, initialTick, onTickMeasured })`를 만든다. `onTickMeasured`는 `createServerHealthLog`이고, `WorldClock`이 `buildApp`보다 먼저 만들어지므로 로거와 값을 모두 불릴 때 읽는다. 이 조립은 단위 시험이 덮지 않아 `deploy/smoke.sh`가 상태 줄로 확인한다. 이어서 `registerWorldSlots`로 실제 슬롯(게임시각 `createGameTime().slot` 등)을 `register`하고, `start()`로 1Hz 틱을 시작한다. 슬롯 실패를 격리해 기록하는 logger는 `app.log.error`에 위임한다(`console` 금지). `gracefulShutdown` 클로저는 `worldClock`, `app.wsShutdown`, `app.commandLanes`를 캡처한다.

연결 코드는 기존 관례대로 커버리지에서 제외한다. 정리·정지 로직과 슬롯은 테스트할 수 있는 모듈(`worldClock.ts`·`shutdownConvergence.ts`·`shutdownSequence.ts`·`closeWithDeadline.ts`·`closeDbWithDeadline.ts`·`commandLanes.ts`·`gameTime.ts`·`serverHealthLog.ts`)에 두고, 등록 순서는 `registerWorldSlots.test.ts`가 검증한다. `SchedulerClock`, `WorldClock`, `ShutdownConverger` 모듈은 각각 단위 커버리지 100%다. 이동·방 서브시스템이 슬롯을 어떻게 쓰는지는 [`movement-rooms.md`](./movement-rooms.md)를 참조한다.

## 제약사항

- **실 슬롯 소비는 소비 토픽 담당**
  - `WorldClock`은 등록 프레임워크와 API를 확정한다.
  - E4-1b(#69)가 첫 실제 슬롯 소비자다. 게임시각(`gameTime`, `intervalSec=150`)을 boot에서 `register`한다. 출구 자동 재잠금은 처음에 1초 슬롯이었으나 #272에서 방 입장 훅으로 옮겨 슬롯이 아니다([`movement-rooms.md`](./movement-rooms.md)).
  - 나머지 실제 슬롯은 후속 소비 토픽이 붙인다. 몬스터 큐·스폰(#68), 저빈도 `update_*` 게임시간 주야, moonstone 등이 여기에 해당한다.
- **소켓 ping/pong 정책 불변** — `ws/heartbeat`는 타이머 주입 seam만 `clock`으로 통일한다. 생존 판정 로직(미스 카운터, `maxMissed`, `terminate`)은 E3에서 확정한 그대로다.
- **#51(ctx.heartbeat 타이머 단일 소유권) 범위 밖** — 이 토픽은 타이머 *주입 seam*만 통일했다. 소유권 리팩터는 별도 작업에서 끝났다. 이제 `ctx.heartbeat`는 하트비트 매니저를 담고, `cleanupConnection`은 `stop()`을 부른다([`transport-protocol.md`](./transport-protocol.md) §전송 연결·§하트비트).
- **레인 대기가 보호하지 않는 것** — 강제 종료(SIGKILL)와 크래시, 레인을 쓰지 않는 비동기 작업(로그인, 캐릭터 생성, 접속 때의 메모 전달과 패거리 소속 정리, 진행 중이던 소속 점검 등), 5초 안에 끝나지 않은 명령은 중간에서 끊길 수 있다. 5초는 6단계에만 걸린다. 4단계는 2초 뒤에 남은 연결을 끊는다. `saveEngine.shutdown()`은 fence 해제를 5초까지 기다리고, 끝나지 않은 은행 작업의 키는 쓰지 않는다. 쓰기에는 포기 시한 30초가 지난 뒤에만 하나에 10초의 제한이 있고, 전체의 제한은 없다.

## 관련 문서

- ADR: [`architecture.md`](./architecture.md) §3.3 (D1 런타임 모델 — 1Hz heartbeat + modulo 서브시스템)
- 세션 일괄 종료 seam: [`session-lifecycle.md`](./session-lifecycle.md) (`resolveDisconnect`·`DisconnectReason`·`listBindings`)
- 타이머 seam 소비자: [`save-policy.md`](./save-policy.md)(saveScheduler) · [`transport-protocol.md`](./transport-protocol.md)(heartbeat)
- 이슈: #50(타이머 seam 통일), #56(shutdown 정리), #411(명령 대기, 닫히지 않는 연결 끊기), #209(틱 재기와 서버 상태 기록), #34(부모 에픽 E4), #67(본 토픽)
- 후속: #69(E4-1b 이동·방 — 첫 실 슬롯 소비자), #68(E4-2 스폰·AI)

## Decisions

종료 때 연결을 끊고 명령을 기다리는 단계(#411)의 결정이다.

| Decision | Rationale |
|---|---|
| 범위: 레인을 쓰는 모든 명령을 기다린다 | 끊기는 까닭이 같고 고치는 곳이 하나다. 패거리만 기다리면 우편과 투표에 같은 문제가 남는다 |
| 기다리는 시간: 5초 | 한 레인에 최대 다섯 작업이고 하나가 수십 ms다. 우편과 메모의 작업은 같은 받는 사람의 앞 작업도 기다려 더 걸릴 수 있다. 흔한 종료 여유 시간 10초 안에 저장까지 끝낼 수 있게 한다 |
| 레인을 모으는 곳: 조립이 끝난 명령 묶음 | 레인을 만드는 조립 함수들의 인자를 바꾸지 않는다. 빠뜨리는 것은 묶음을 훑는 테스트가 막는다 |
| 시간이 다 됐을 때: 로그를 남기고 계속한다 | 멈춘 DB 때문에 종료가 막히면 강제 종료되어 마지막 flush까지 잃는다 |
| 새 명령 거부: 따로 두지 않는다 | 소켓을 모두 닫은 뒤에 기다리므로 들어올 명령이 없다 |
| 닫히지 않는 연결을 끊는 방법: 종료할 때만 남은 연결을 모두 끊는다 | `ws`의 `closeTimeout`을 줄이면 닫기에 답하지 않는 웹소켓만 풀리고, 평소에 느린 상대의 닫기까지 짧아진다 |
| 연결이 닫히기를 기다리는 시간: 2초 | 정상 상대는 왕복 한 번에 닫힌다. 명령 대기 5초와 더해 흔한 종료 여유 시간 10초 안에 저장할 시간을 남긴다 |
| 2초를 환경 변수로 두지 않는다: 상수다 | 명령 대기의 5초와 같다. 바꿀 까닭이 생기면 함께 정한다 |

틱을 재고 서버 상태를 남기는 것(#209)의 결정이다.

| Decision | Rationale |
|---|---|
| 내보내는 방법: 로그 한 줄 | 서버 한 대에 수집 서버가 없다. 포트, 패키지, 인증이 더 필요하지 않고 지금의 로그 보관을 그대로 쓴다. Prometheus 형식의 주소는 모을 곳이 생길 때 더한다 |
| 간격: 60틱 | 하루 1,440줄이고 한 줄이 약 0.3KB라 하루 0.5MB쯤이다. 50MB 한도 안에서 다른 기록을 밀어내지 않는다 |
| 재는 것: 지연과 걸린 시간 둘 다 | 1초보다 짧은 틱 안의 일은 간격에 드러나지 않고, 틱 밖에서 막힌 것은 걸린 시간에 드러나지 않는다 |
| 남기는 값: 최댓값만. 평균과 백분위는 두지 않는다 | 한 번 크게 멈춘 것을 찾는 것이 목적이다. 평균은 그것을 가린다 |
| `warn`의 기준: 1,000ms | 1초에 한 번 도는 게임에서 틱 하나를 통째로 놓친 크기다 |
| 간격과 기준을 환경 변수로 두지 않는다: 상수다 | 바꿀 까닭이 아직 없다 |
| 기록 실패: `WorldClock`이 격리한다 | 슬롯의 실패와 같은 규칙이다. 기록 때문에 게임이 멈추면 안 된다 |
| 정적 파일의 접근 로그: 만들지 않는다 | 게임 서버로 가는 요청은 이미 남는다. 정적 파일은 공개된 내용이고, 기록하면 접속한 사람의 주소만 더 쌓인다 |
