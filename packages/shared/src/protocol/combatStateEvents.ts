import { z } from 'zod'

/**
 * 본인의 싸움 상태 이벤트(`combat:state`, combat-state-notice 스펙 §3.1, v96). **본인에게만** 보내는 스냅샷이다.
 *
 * - fighting — 같은 방에 나를 적으로 둔 몬스터가 있는지. 도망과 이동을 가르는 서버의 판정과 같은 답이다.
 *   사람과의 싸움은 세지 않는다.
 * - opponentIds — 그 가운데 본인에게 보이는 몬스터. `world:room`의 creatures[].instanceId와 같은 값이고 방의 몬스터
 *   차례다. 보이지 않는 상대는 싣지 않으므로 싸우는 중에도 빌 수 있다.
 *
 * 상태 이벤트라 correlationId를 싣지 않는다(character:stats 선례).
 */
export const combatStateEventSchema = z
  .strictObject({
    type: z.literal('combat:state'),
    fighting: z.boolean(),
    opponentIds: z.array(z.string().min(1)),
  })
  .refine((e) => e.fighting || e.opponentIds.length === 0, {
    message: '싸우는 중일 때만 상대가 있다',
    path: ['opponentIds'],
  })

export type CombatStateEvent = z.infer<typeof combatStateEventSchema>
