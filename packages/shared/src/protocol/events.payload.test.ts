import { describe, it, expect, expectTypeOf } from 'vitest'
import type { ServerEvent, ServerEventPayload } from './index.js'

type RoomPayloadOld = Omit<Extract<ServerEvent, { type: 'world:room' }>, 'type'>
type PromptPayloadOld = Omit<Extract<ServerEvent, { type: 'session:prompt' }>, 'type'>

describe('ServerEventPayload 타입', () => {
  it('단일 리터럴은 기존 Omit<Extract<...>> 표현과 같다', () => {
    expectTypeOf<ServerEventPayload<'world:room'>>().toEqualTypeOf<RoomPayloadOld>()
    expectTypeOf<ServerEventPayload<'session:prompt'>>().toEqualTypeOf<PromptPayloadOld>()
  })

  it('복수 리터럴은 각 페이로드의 유니온이다', () => {
    type U = ServerEventPayload<'world:room' | 'session:prompt'>
    expectTypeOf<U>().toEqualTypeOf<
      ServerEventPayload<'world:room'> | ServerEventPayload<'session:prompt'>
    >()
    expectTypeOf<U>().toEqualTypeOf<RoomPayloadOld | PromptPayloadOld>()
  })

  it('유니온 입력에서 멤버별 필수 필드(exits·promptId)가 보존된다', () => {
    type U = ServerEventPayload<'world:room' | 'session:prompt'>
    expectTypeOf<Extract<U, { exits: unknown }>>().not.toBeNever()
    expectTypeOf<Extract<U, { promptId: unknown }>>().not.toBeNever()
    expectTypeOf<Extract<U, { exits: unknown }>>().toEqualTypeOf<RoomPayloadOld>()
    expectTypeOf<Extract<U, { promptId: unknown }>>().toEqualTypeOf<PromptPayloadOld>()
    expect(true).toBe(true)
  })
})
