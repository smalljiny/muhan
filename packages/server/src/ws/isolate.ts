import type { EntryLogger } from '../world/entryLogger.js'

/**
 * 예외 격리 헬퍼 — 던지면 안 되는 경로(presence 방송·라운드 통지·tick 래퍼·사망 seam 등)가 공유한다.
 * 특정 송신기에 묶이지 않도록 별도 모듈로 둔다.
 */

/** error 로거 seam — 진입 코어의 `EntryLogger` 관례를 그대로 쓴다(라이브 월드 묶음 logger와 호환). */
export type IsolateLogger = Pick<EntryLogger, 'error'>

/** 절대 던지지 않는 error 로거 — `safeLogError`가 만든다. */
export type SafeLogError = (fields: Record<string, unknown>, msg: string) => void

/**
 * 로깅 자체의 실패도 호출자로 새지 않게 삼키는 error 로거를 만든다. "절대 던지지 않는다" 계약을 진
 * 전송 경로(presence 방송기·라운드 통지기)와 전투 tick 래퍼(몬스터 단위 격리 로그)가 공유한다.
 */
export function safeLogError(logger: IsolateLogger): SafeLogError {
  return (fields, msg) => {
    try {
      logger.error(fields, msg)
    } catch {
      // 의도적으로 무시 — 호출자는 어떤 경우에도 던지지 않는다.
    }
  }
}

/** 절대 던지지 않는 debug 로거 — `safeLogDebug`가 만든다. 필드는 함수로 받아 조립 실패까지 삼킨다. */
type SafeLogDebug = (fields: () => Record<string, unknown>, msg: string) => void

/** 절대 던지지 않는 debug 로거를 만든다. `debug`가 없는 로거면 필드도 조립하지 않는다. */
export function safeLogDebug(logger: Pick<EntryLogger, 'debug'>): SafeLogDebug {
  return (fields, msg) => {
    try {
      logger.debug?.(fields(), msg)
    } catch {
      // 의도적으로 무시 — 진단 로그 실패가 게임 진행을 막지 않는다.
    }
  }
}

/**
 * 외부 호출 하나를 격리한다 — 던지면 `{ err, ...fields }` 로그 1건을 남기고 삼켜 호출자의 다음 단계가
 * 계속 실행되게 한다. `logError`가 `safeLogError`로 만든 것이므로 이 함수는 어떤 경우에도 던지지 않는다.
 *
 * `ws/healthPulseWiring.ts`·`ws/combatRoundNotifier.ts`의 파일 로컬 `isolate`와 같은 패턴이다. 그 둘은
 * 자기 컨텍스트 객체에 묶여 있어 그대로 두었고, 새로 격리가 필요한 곳은 이 함수를 쓴다.
 *
 * @returns `work`가 끝까지 실행됐으면 `true`, 던져서 삼켰으면 `false`.
 */
export function isolateCall(
  logError: SafeLogError,
  fields: Record<string, unknown>,
  msg: string,
  work: () => void,
): boolean {
  try {
    work()
    return true
  } catch (err) {
    logError({ err, ...fields }, msg)
    return false
  }
}

/**
 * 응답 뒤 처리 — 시전자에게 이벤트를 순서대로 push(각각 격리)한 뒤 `afterResponse`(지연 사망, 대화 축지법의 이동)를
 * 실행한다(D11, #248 D18 — 송신 실패와 무관하게 실행한다).
 */
export function pushThenRun<E>(
  deps: {
    readonly logger: IsolateLogger
    readonly sendToCharacter: (characterId: string, event: E) => void
  },
  casterId: string,
  events: readonly E[],
  afterResponse: () => void,
  logMessage: string,
): void {
  const logError = safeLogError(deps.logger)
  for (const event of events) {
    isolateCall(logError, { casterId, step: 'caster-send' }, logMessage, () =>
      deps.sendToCharacter(casterId, event),
    )
  }
  afterResponse()
}
