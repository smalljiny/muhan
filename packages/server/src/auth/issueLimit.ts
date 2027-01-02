/** 계정마다 1분에 허용하는 세션 쿠키 발급 수. */
const MAX_ISSUES = 10
const WINDOW_MS = 60_000

/** 계정마다 최근 1분 안에 허용한 발급의 시각(epoch ms). */
export type IssueRecords = ReadonlyMap<string, readonly number[]>

/**
 * 발급을 시도한 계정을 허용할지 정하고 새 기록을 돌려준다. 넘겨받은 기록은 바꾸지 않는다.
 *
 * 1분이 지난 시각은 모든 계정에서 지워, 기록에는 최근 1분에 발급한 계정만 남는다. 막힌 시도는 세지
 * 않으므로 계속 시도해도 1분 뒤에는 풀린다.
 */
export function recordIssue(
  records: IssueRecords,
  accountId: string,
  nowMs: number,
): { allowed: boolean; records: IssueRecords } {
  const live = new Map<string, readonly number[]>()
  for (const [id, issuedAt] of records) {
    const recent = issuedAt.filter((at) => nowMs - at < WINDOW_MS)
    if (recent.length > 0) live.set(id, recent)
  }
  const mine = live.get(accountId) ?? []
  if (mine.length >= MAX_ISSUES) return { allowed: false, records: live }
  live.set(accountId, [...mine, nowMs])
  return { allowed: true, records: live }
}
