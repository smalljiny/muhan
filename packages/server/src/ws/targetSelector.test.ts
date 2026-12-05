import { describe, it, expect } from 'vitest'
import { toRoomTargetSelector } from './targetSelector.js'

/**
 * 방 대상 지목 변환 — 와이어 명령의 지목 필드(`target`·`ordinal`·`instanceId`)를 리졸버가 소비하는
 * `RoomTargetSelector` 하나로 접는다. 스키마 refine이 "정확히 하나"를 보장하므로 `undefined` 갈래는
 * 라이브에서 도달 불가한 방어선이다.
 */
describe('toRoomTargetSelector', () => {
  it('target만 있으면 이름 selector를 만든다 (ordinal 생략)', () => {
    expect(toRoomTargetSelector({ target: '고블린' })).toEqual({ kind: 'name', query: '고블린' })
  })

  it('target + ordinal이면 ordinal을 싣는다', () => {
    expect(toRoomTargetSelector({ target: '고블린', ordinal: 2 })).toEqual({
      kind: 'name',
      query: '고블린',
      ordinal: 2,
    })
  })

  it('instanceId만 있으면 instance selector를 만든다', () => {
    expect(toRoomTargetSelector({ instanceId: '64:c0' })).toEqual({
      kind: 'instance',
      instanceId: '64:c0',
    })
  })

  it('지목 필드가 모두 없으면 undefined', () => {
    expect(toRoomTargetSelector({})).toBeUndefined()
  })

  it('target·instanceId가 둘 다 있으면 undefined (스키마가 막는 조합 — 어느 쪽도 고르지 않는다)', () => {
    expect(toRoomTargetSelector({ target: '고블린', instanceId: '64:c0' })).toBeUndefined()
  })

  it('target 없이 ordinal이 실리면 undefined (스키마가 막는 조합 — ordinal을 조용히 버리지 않는다)', () => {
    expect(toRoomTargetSelector({ instanceId: '64:c0', ordinal: 2 })).toBeUndefined()
    expect(toRoomTargetSelector({ ordinal: 2 })).toBeUndefined()
  })

  it('입력 객체를 변형하지 않는다', () => {
    const input = Object.freeze({ target: '고블린', ordinal: 3 })
    expect(() => toRoomTargetSelector(input)).not.toThrow()
    expect(input).toEqual({ target: '고블린', ordinal: 3 })
  })
})
