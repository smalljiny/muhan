import { z } from 'zod'
import { occupantRefShape } from './occupantRef.js'

/**
 * 방 표시 필드 묶음 — world:room 스냅샷과 봐 결과(info:result{action:'look', kind:'room'})가 같은 모양을
 * 쓰도록 한 곳에서 정의한다(info-look-target 스펙 §3.3). 필드 의미·빈 값 규칙은 events.ts의 world:room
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
}

export const roomViewSchema = z.strictObject(roomViewShape)

export type RoomView = z.infer<typeof roomViewSchema>
