/** 최소 logger seam — save/logger.ts·worldClock.ts 관례 미러(console 금지). */
export interface EntryLogger {
  warn(context: Record<string, unknown>, message: string): void
  /** pending 스냅샷 검증 실패처럼 **폴백으로 삼키는 이상**을 흔적으로 남긴다(무로그 삼킴 금지). */
  error(context: Record<string, unknown>, message: string): void
}
