import { z } from 'zod'

/**
 * 향상 이벤트(stat-upgrade-purchase 스펙 §3.3). 본인 상태 이벤트라 correlationId를 받지 않는다(strict).
 * 문구는 클라이언트가 `STAT_UPGRADE_TEXT.congrats`로 그린다.
 *
 * - `progress:statUpgraded` — 향상 성공(`command11.c:1102`). 전 서버 공지는 `chat:notice` kind
 *   `statUpgrade`, 바뀐 최대치·능력치는 `character:stats`가 따로 싣는다.
 */
export const statUpgradedEventSchema = z.strictObject({ type: z.literal('progress:statUpgraded') })
export type StatUpgradedEvent = z.infer<typeof statUpgradedEventSchema>
