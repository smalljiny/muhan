import { z } from 'zod'
import { occupantRefShape } from './occupantRef.js'

/**
 * 방 표시 필드 묶음 — world:room 스냅샷과 봐 결과(info:result{action:'look', kind:'room'})가 같은 모양을
 * 쓰도록 한 곳에서 정의한다(info-look-target 스펙 §3.3). 필드 의미·빈 값 규칙은 worldEvents.ts의 world:room
 * 주석을 따른다.
 */
export const roomViewShape = {
  roomId: z.int().min(0),
  name: z.string(),
  longDesc: z.string(),
  exits: z.array(z.string()),
  occupants: z.array(z.strictObject(occupantRefShape)),
  items: z.array(z.strictObject({ instanceId: z.string().min(1), name: z.string() })),
  creatures: z.array(
    z.strictObject({
      instanceId: z.string().min(1),
      name: z.string(),
      level: z.int().min(0),
    }),
  ),
  /**
   * 가림 표지 — 어둠('dark')이나 관찰자 실명('blind')으로 방을 볼 수 없을 때만 싣는다. 있으면 서버가
   * 내용 필드(name·longDesc·exits·occupants·items·creatures)를 비운다(불변식은 서버 생성 함수가 보장하며
   * 스키마 refine은 두지 않는다). 생략하면 일반 방 표시다.
   */
  obscured: z.enum(['dark', 'blind']).optional(),
}

export const roomViewSchema = z.strictObject(roomViewShape)

export type RoomView = z.infer<typeof roomViewSchema>
