/** 최소 logger seam — save/logger.ts·worldClock.ts 관례 미러(console 금지). */
export interface EntryLogger {
  warn(context: Record<string, unknown>, message: string): void
  /** pending 스냅샷 검증 실패처럼 **폴백으로 삼키는 이상**을 흔적으로 남긴다(무로그 삼킴 금지). */
  error(context: Record<string, unknown>, message: string): void
  /** 진단용 상세 기록. 선택 필드라 없으면 남기지 않는다(`LOG_LEVEL=debug`에서만 출력된다). */
  debug?(context: Record<string, unknown>, message: string): void
}
