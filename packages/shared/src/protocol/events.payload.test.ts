import { describe, it, expectTypeOf } from 'vitest'
import type { ServerEvent, ServerEventPayload } from './index.js'

type RoomPayloadOld = Omit<Extract<ServerEvent, { type: 'world:room' }>, 'type'>
type EnteredPayloadOld = Omit<Extract<ServerEvent, { type: 'session:entered' }>, 'type'>

describe('ServerEventPayload 타입', () => {
  it('단일 리터럴은 기존 Omit<Extract<...>> 표현과 같다', () => {
    expectTypeOf<ServerEventPayload<'world:room'>>().toEqualTypeOf<RoomPayloadOld>()
    expectTypeOf<ServerEventPayload<'session:entered'>>().toEqualTypeOf<EnteredPayloadOld>()
  })

  it('복수 리터럴은 각 페이로드의 유니온이다', () => {
    type U = ServerEventPayload<'world:room' | 'session:entered'>
    expectTypeOf<U>().toEqualTypeOf<
      ServerEventPayload<'world:room'> | ServerEventPayload<'session:entered'>
    >()
    expectTypeOf<U>().toEqualTypeOf<RoomPayloadOld | EnteredPayloadOld>()
  })

  it('유니온 입력에서 멤버별 필수 필드(exits·characterId)가 보존된다', () => {
    type U = ServerEventPayload<'world:room' | 'session:entered'>
    expectTypeOf<Extract<U, { exits: unknown }>>().not.toBeNever()
    expectTypeOf<Extract<U, { characterId: unknown }>>().not.toBeNever()
    expectTypeOf<Extract<U, { exits: unknown }>>().toEqualTypeOf<RoomPayloadOld>()
    expectTypeOf<Extract<U, { characterId: unknown }>>().toEqualTypeOf<EnteredPayloadOld>()
  })
})
