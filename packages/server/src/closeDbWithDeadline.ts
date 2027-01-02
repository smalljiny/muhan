import type { EntryLogger } from './world/entryLogger.js'

/**
 * 서버를 끌 때 DB 연결이 닫히기를 제한 시간까지만 기다린다(shutdown-save-limit 스펙 §3.3).
 *
 * DB가 답하지 않으면 연결 닫기가 끝나지 않아 종료가 강제 종료까지 이어진다.
 */

/** 종료가 DB 연결이 닫히기를 기다리는 최대 시간(ms). */
export const DB_CLOSE_TIMEOUT_MS = 3_000

/**
 * DB 연결을 닫고, `timeoutMs`가 지나도 끝나지 않으면 경고를 한 번 남기고 정상으로 끝난다.
 * 남은 연결은 이어지는 `process.exit`가 끊는다.
 *
 * 시간 안에 난 `close`의 오류는 그대로 전달한다. 그 뒤의 오류와 경고의 오류는 전달하지 않는다.
 */
export async function closeDbWithDeadline(
  close: () => Promise<void>,
  timeoutMs: number,
  logger: Pick<EntryLogger, 'warn'>,
): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const expired = new Promise<void>((resolve) => {
    timer = setTimeout(() => {
      resolve()
      try {
        logger.warn({ timeoutMs }, '제한 시간 안에 DB 연결이 닫히지 않아 기다리지 않고 끝낸다')
      } catch {
        // 의도적으로 무시 — 로그 실패가 종료를 막지 않는다.
      }
    }, timeoutMs)
  })
  try {
    // race가 진 쪽의 거부도 처리하므로 늦은 오류는 여기서 사라진다.
    await Promise.race([close(), expired])
  } finally {
    clearTimeout(timer)
  }
}
