import { describe, it, expectTypeOf } from 'vitest'
import type { ServerEvent } from 'shared'
import type { RoomState } from './roomState.js'
import type { StatsState, WsClientSnapshot } from './wsClient.js'

describe('RoomState 타입', () => {
  it('world:room 페이로드에서 type·refresh를 뺀 것과 같다', () => {
    expectTypeOf<RoomState>().toEqualTypeOf<
      Omit<Extract<ServerEvent, { type: 'world:room' }>, 'type' | 'refresh'>
    >()
  })
})

describe('StatsState 타입', () => {
  it('character:stats 페이로드에서 type만 뺀 것과 같다', () => {
    expectTypeOf<StatsState>().toEqualTypeOf<
      Omit<Extract<ServerEvent, { type: 'character:stats' }>, 'type'>
    >()
  })
})

describe('WsClientSnapshot inventory 타입', () => {
  it('inventory:snapshot items 원소의 읽기 전용 배열 또는 null과 같다', () => {
    expectTypeOf<WsClientSnapshot['inventory']>().toEqualTypeOf<
      readonly Extract<ServerEvent, { type: 'inventory:snapshot' }>['items'][number][] | null
    >()
  })
})
