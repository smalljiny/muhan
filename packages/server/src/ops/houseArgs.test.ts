import { describe, expect, it } from 'vitest'
import { RONMAR } from '../world/moveGates.js'
import { loadWorldGraph } from '../world/worldGraph.js'
import { privateHouseRooms } from './houseArgs.js'

const PRIVATE = Array.from({ length: 8 }, (_, byte) =>
  byte === RONMAR >> 3 ? 1 << (RONMAR & 7) : 0,
)
const PUBLIC = Array.from({ length: 8 }, () => 0)

describe('privateHouseRooms', () => {
  it('사유지이면서 번호가 있는 방만 싣는다', () => {
    const rooms = [
      { roomId: 1, name: '광장', flags: PUBLIC, special: 5 },
      { roomId: 2, name: '번호 0', flags: PRIVATE, special: 0 },
      { roomId: 3, name: '번호 없음', flags: PRIVATE },
      { roomId: 4, name: '집', flags: PRIVATE, special: 5 },
    ]

    expect(privateHouseRooms(rooms)).toEqual([{ houseId: 5, roomId: 4, name: '집' }])
  })

  it('기준 월드의 사유지 107개 가운데 번호 0인 둘을 뺀 105개다', () => {
    const rooms = privateHouseRooms(loadWorldGraph().values())

    expect(rooms).toHaveLength(105)
    expect(rooms.every(({ houseId }) => houseId >= 1 && houseId <= 127)).toBe(true)
  })

  it('기준 월드에서 한 번호를 여러 방이 쓴다', () => {
    const rooms = privateHouseRooms(loadWorldGraph().values())

    expect(rooms.filter(({ houseId }) => houseId === 104)).toEqual([
      { houseId: 104, roomId: 3410, name: '퇴마기의 오피스텔' },
      { houseId: 104, roomId: 3427, name: '무의 공간' },
      { houseId: 104, roomId: 3437, name: '침실' },
    ])
  })
})
