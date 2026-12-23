import { z } from 'zod'
import { marriageNameSchema } from './marriageEvents.js'

/**
 * 초대 명단 이벤트 와이어(private-house-invite 스펙 §3.4). 상태 이벤트라 correlationId를 받지 않는다(strict).
 * 이름은 결혼 이벤트의 캐릭터 이름 판정을 함께 쓴다. 문구는 클라이언트가 `HOUSE_TEXT`로 그린다.
 */

/** 한 집의 초대 명단 상한. 원본은 명단 파일의 앞 열 줄만 읽는다(command12.c:364·388). */
export const HOUSE_INVITES_MAX = 10

export const houseInviteListEventSchema = z.strictObject({
  type: z.literal('house:inviteList'),
  names: z.array(marriageNameSchema).min(1).max(HOUSE_INVITES_MAX),
})

// first는 빈 명단에 넣은 때다. 원본 문구가 added와 다르다(command12.c:383·424).
export const houseInviteChangedEventSchema = z.strictObject({
  type: z.literal('house:inviteChanged'),
  name: marriageNameSchema,
  change: z.enum(['first', 'added', 'removed']),
})

/** serverEventSchema에 펼치는 묶음. 튜플이라 판별 유니온의 타입 추론이 유지된다. */
export const HOUSE_EVENT_SCHEMAS = [
  houseInviteListEventSchema,
  houseInviteChangedEventSchema,
] as const
