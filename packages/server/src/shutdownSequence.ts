/**
 * 서버를 끄는 순서(shutdown-waits-for-commands 스펙 §3.3).
 *
 * 단계 함수를 주입받아 순서와 오류 처리만 맡는다. 신호 중복 방지·로그·`process.exit`는 `index.ts`에 있다.
 */
export interface ShutdownSteps {
  /** 종료를 표시해 뒤늦은 close가 link-dead 처리로 새지 않게 하고, 월드 틱과 주기 작업을 멈춘다. */
  stopIntake(): void
  /** 등록된 세션을 일괄 종결한다. 두 번 불린다. */
  convergeSessions(): void
  /** 남은 소켓과 리스너를 닫는다. */
  closeApp(): Promise<void>
  /** 이미 받은 명령이 끝나기를 제한 시간까지 기다린다. */
  waitForCommands(): Promise<void>
  /** 남은 변경을 저장한다. 유일한 force-flush 지점이다. */
  flushSaves(): Promise<void>
  closeDb(): Promise<void>
}

/** 새 명령이 들어오지 않게 세션과 소켓을 모두 닫는다. */
async function closeSessions(steps: ShutdownSteps): Promise<void> {
  steps.stopIntake()
  steps.convergeSessions()
  await steps.closeApp()
  // 2차 일괄 종료 — 1차 스냅샷 이후 app.close 대기 중 큐잉 프레임이 enterWorld로 등록한 late 바인딩을
  // 종결한다. app.close 완료 시점엔 소켓이 모두 닫혀 신규 등록이 불가하므로 이 일괄 종료가 레지스트리를
  // 확정적으로 비운다(늦은 등록 레이스 방어 — 그 소켓의 close는 isShuttingDown 가드로 handleClose를
  // 건너뛰어 스스로 종결되지 못한다). converge는 idempotent·바인딩별 격리라 재호출이 안전하다.
  steps.convergeSessions()
}

/** 단계를 끝까지 돌리고 던진 오류를 돌려준다. 동기로 던져도 잡는다. */
async function attempt(
  step: () => Promise<void>,
): Promise<{ readonly error: unknown } | undefined> {
  try {
    await step()
    return undefined
  } catch (error) {
    return { error }
  }
}

/**
 * 세션과 소켓을 닫고, 받은 명령을 기다린 뒤, 저장하고 DB 연결을 닫는다.
 *
 * 저장과 연결 닫기는 finally에 둔다 — 앞 단계나 명령 대기가 던져도 잔여 dirty를 flush한다. 스킵되면 미저장
 * 상태가 소실된다(#56 결함 클래스). 명령 대기도 앞 단계가 던졌을 때 건너뛰지 않는다.
 *
 * 오류는 호출자에게 전달한다. 앞 단계와 명령 대기가 모두 던지면 원인에 가까운 앞 단계의 오류를 고른다.
 * 저장이 던지면 연결을 닫지 않고 그 오류가 앞의 오류를 덮는다.
 */
export async function runShutdownSequence(steps: ShutdownSteps): Promise<void> {
  try {
    const closeFailure = await attempt(() => closeSessions(steps))
    const waitFailure = await attempt(() => steps.waitForCommands())
    const failure = closeFailure ?? waitFailure
    if (failure !== undefined) throw failure.error
  } finally {
    await steps.flushSaves()
    await steps.closeDb()
  }
}
